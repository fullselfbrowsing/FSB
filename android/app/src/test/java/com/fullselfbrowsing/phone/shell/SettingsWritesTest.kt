package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.telemetry.TelemetryGate
import com.fullselfbrowsing.phone.telemetry.TelemetryStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** A Settings choice is written on tap: fresh, under one lock, off the main thread and uncancellable (D-28). */
class SettingsWritesTest {
    private val files = HashMap<String?, MemoryPrefs>()
    private val context = object : ContextWrapper(null) {
        override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = files.getOrPut(name) { MemoryPrefs() }
    }

    @Test fun aWriteReadsFreshSoAnAgentsChangeStays() {
        // The agent's settings tool, or another page, saves between two taps.
        PhoneSettings(approvalSeconds = 10).save(context)
        SettingsWrites.phone(context) { it.copy(volumeKill = false) }
        val phone = PhoneSettings.read(context)
        assertEquals(10, phone.approvalSeconds)
        assertFalse(phone.volumeKill)
        assertEquals(PhoneSettings(approvalSeconds = 10, volumeKill = false), phone)

        PhoneAppearance(theme = "Dark").save(context)
        SettingsWrites.look(context) { it.copy(highlights = false) }
        val look = PhoneAppearance.read(context)
        assertEquals("Dark", look.theme)
        assertFalse(look.highlights)
        assertEquals(PhoneAppearance(theme = "Dark", highlights = false), look)
    }

    @Test fun turningUsageOffClearsWhatWasCounted() {
        val telemetry = TelemetryGate.storeOf(context)
        assertTrue("usage is on until the owner turns it off", TelemetryGate.of(context).check().usage)
        telemetry.put(mapOf(TelemetryStore.USAGE_QUEUE to "[]", TelemetryStore.USAGE_PENDING to "[]"))

        SettingsWrites.phone(context) { it.copy(usageReports = false) }

        // The gate ran after the save: it saw the switch off, so the flip cleared what was counted before it.
        assertNull(telemetry.get(TelemetryStore.USAGE_QUEUE))
        assertNull(telemetry.get(TelemetryStore.USAGE_PENDING))
        assertEquals("false", telemetry.get(TelemetryStore.APPLIED_USAGE))

        // Another choice saved after it clears nothing.
        telemetry.put(mapOf(TelemetryStore.USAGE_QUEUE to "[]"))
        SettingsWrites.phone(context) { it.copy(reconnect = false) }
        assertEquals("[]", telemetry.get(TelemetryStore.USAGE_QUEUE))
        assertFalse(PhoneSettings.read(context).usageReports)
    }

    @Test fun theFollowersRunInTodaysOrder() {
        val phone = body(writes, "fun phone(")
        val saved = phone.indexOf(".save(context)")
        val gate = phone.indexOf("TelemetryGate.of(context).check()")
        val log = phone.indexOf("DebugLog.of(context).follow(next.debugMode)")
        assertTrue("phone saves", saved >= 0)
        assertTrue("save, then the gate", gate > saved)
        assertTrue("the gate, then the log", log > gate)
        val updates = phone.indexOf("Updates.follow(context)")
        assertTrue("the log, then the updater", updates > log)
        val caught = blocks(phone, "runCatching {")
        assertEquals(3, caught.size)
        assertTrue("the gate cannot undo the save", caught.any { gate in it })
        assertTrue("the log cannot undo the save", caught.any { log in it })
        assertTrue("the updater cannot undo the save", caught.any { updates in it })
        assertFalse("the save itself is not swallowed", caught.any { saved in it })
        // Read fresh, under the lock, before the change.
        assertTrue(phone.contains("val next = change(PhoneSettings.read(context))"))

        val look = body(writes, "fun look(")
        assertTrue(look.contains("change(PhoneAppearance.read(context)).save(context)"))
        for ((name, source) in listOf("phone" to phone, "look" to look)) {
            val locked = blocks(source, "synchronized(lock) {")
            assertEquals(name, 1, locked.size)
            assertTrue("$name saves under the lock", locked.single().let { source.indexOf(".save(context)") in it })
        }
        // One lock for both stores, and nothing else in the object takes another.
        assertEquals(1, Regex("""internal val lock = Any\(\)""").findAll(writes).count())
        assertEquals(2, Regex("""synchronized\(""").findAll(writes).count())
    }

    @Test fun aWriteIsUndispatchedAndNonCancellable() {
        val launcher = writes.substringAfter("internal fun CoroutineScope.settingsWrite(block: () -> Unit): Job =")
        assertNotEquals(writes, launcher)
        assertTrue(launcher.contains("launch(start = CoroutineStart.UNDISPATCHED)"))
        assertTrue(launcher.contains("withContext(NonCancellable + Dispatchers.IO) { block() }"))
        assertEquals(1, Regex("""CoroutineStart\.UNDISPATCHED""").findAll(writes).count())
    }

    @Test fun aWriteFinishesWhenItsPageHasAlreadyLeft() {
        val scope = CoroutineScope(Job())
        scope.cancel()
        val caller = Thread.currentThread()
        var ranOn: Thread? = null
        val job = scope.settingsWrite {
            ranOn = Thread.currentThread()
            SettingsWrites.phone(context) { it.copy(wakeForAgent = true) }
        }
        runBlocking { job.join() }
        assertTrue("the write ran though its scope was gone", PhoneSettings.read(context).wakeForAgent)
        assertNotEquals("off the caller's thread", caller, ranOn)
    }

    /**
     * Review IN-01: the agent's `settings` tool reads and saves under the pages' own lock. An owner's write that has read
     * the store and not saved it yet holds the agent's write back, and both choices stay.
     */
    @Test fun anAgentWriteWaitsForAnOwnersWriteAndBothStay() {
        // Every store made up front, so the two threads never add to the test's map at once.
        PhoneSettings().save(context)
        PhoneAppearance().save(context)
        TelemetryGate.storeOf(context)
        val agent = AgentSettings(context, { emptyMap() })
        val read = CountDownLatch(1)
        val release = CountDownLatch(1)
        val owner = Thread {
            SettingsWrites.phone(context) { fresh ->
                read.countDown()
                check(release.await(5, TimeUnit.SECONDS))
                fresh.copy(usageReports = false)
            }
        }.apply { start() }
        val answer = AtomicReference<HandleResult>()
        val writer = Thread {
            answer.set(agent.handle(AgentSettings.WRITE, JSONObject().put("key", "screenshotPx").put("value", "1080")))
        }
        try {
            assertTrue(read.await(2, TimeUnit.SECONDS))
            writer.start()
            writer.join(300)
            assertTrue("the agent's write waits for the owner's", writer.isAlive)
        } finally {
            release.countDown()
            owner.join(2_000)
            writer.join(2_000)
        }
        assertTrue(answer.get().success)
        val phone = PhoneSettings.read(context)
        assertFalse("the owner's choice stays", phone.usageReports)
        assertEquals("the agent's choice stays", 1080, phone.screenshotPx)
        // The read and the save are both inside the one lock.
        val tool = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/AgentSettings.kt")
        val locked = blocks(tool, "synchronized(SettingsWrites.lock) {")
        assertEquals(1, locked.size)
        assertTrue(tool.indexOf("val now = stored()", locked.single().first) in locked.single())
        assertTrue(tool.indexOf("if (changed) save(now, value)") in locked.single())
    }

    private val writes = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsWrites.kt")

    /** The brace block of the function that [opener] starts: its signature holds no brace. */
    private fun body(source: String, opener: String): String {
        val at = source.indexOf(opener)
        assertTrue(opener, at >= 0)
        assertEquals(opener, -1, source.indexOf(opener, at + 1))
        val open = source.indexOf('{', at)
        var depth = 0
        var end = open
        while (end < source.length) {
            if (source[end] == '{') depth++
            if (source[end] == '}' && --depth == 0) break
            end++
        }
        assertTrue("$opener is closed", end < source.length)
        return source.substring(at, end + 1)
    }

    /** The ranges of the brace blocks that each [opener], which ends in `{`, starts, as SettingsCopyTest finds them. */
    private fun blocks(source: String, opener: String): List<IntRange> {
        val found = ArrayList<IntRange>()
        var from = 0
        while (true) {
            val at = source.indexOf(opener, from)
            if (at < 0) break
            val open = at + opener.length - 1
            var depth = 0
            var end = open
            while (end < source.length) {
                if (source[end] == '{') depth++
                if (source[end] == '}' && --depth == 0) break
                end++
            }
            found += open..end
            from = open + 1
        }
        return found
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
