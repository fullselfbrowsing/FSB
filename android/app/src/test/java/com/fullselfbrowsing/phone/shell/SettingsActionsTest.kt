package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.fullselfbrowsing.phone.bridge.PendingPair
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.indicator.KillSwitch
import com.fullselfbrowsing.phone.record.PackageMemory
import com.fullselfbrowsing.phone.record.Pricing
import com.fullselfbrowsing.phone.record.PrefsUsageStore
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.record.SessionJournal
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.record.UsageRange
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.vault.VaultFile
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.UUID

/**
 * Quick task 261216-hhy (D-02, D-05): Settings' four actions with FSB off in Accessibility, when they work on the
 * files. Each touches only what it names.
 */
class SettingsActionsTest {
    private val dir: File = Files.createTempDirectory("fsb-settings-actions").toFile()
    private val prefs = MemoryPrefs()
    private val context = object : ContextWrapper(null) {
        override fun getFilesDir(): File = dir
        override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = prefs
    }
    private val recording = UUID.randomUUID().toString()
    // The meter's store is held, so a test can read what reset leaves in it.
    private val usagePrefs = MemoryPrefs()
    private val meter = UsageMeter(PrefsUsageStore(usagePrefs), Pricing.parse("{}"))

    // HandsetState is one object for the process, so each flow is put back as it was found.
    private val bound = HandsetState.bound.value
    private val reconnecting = HandsetState.reconnecting.value
    private val pairFailed = HandsetState.pairFailed.value
    private val unreachable = HandsetState.unreachable.value
    private val away = HandsetState.away.value
    private val bindingVersion = HandsetState.bindingVersion.value
    private val waiting = HandsetState.waiting.value
    private val unpairs = HandsetState.unpairs.value
    private val defaultOffMain = SettingsActions.offMain

    init {
        TokenStore(dir).write("stored-secret", "device-1", Long.MAX_VALUE)
        PendingPair.save(dir, "pending-token", PairingPayload.LOOPBACK, PairingPayload.PURPOSE)
        File(dir, VaultFile.NAME).writeBytes(byteArrayOf(3, 1, 4, 1, 5))
        File(dir, "${RecordingStore.DIRECTORY}/$recording").mkdirs()
        File(dir, "${RecordingStore.DIRECTORY}/$recording/timeline.json").writeText("{}")
        val journal = SessionJournal(File(dir, SessionJournal.FILE))
        repeat(2) {
            journal.session()
            journal.record("com.example.app", "click", Effect.Ordinary, null)
            journal.finish("completed")
        }
        File(dir, PackageMemory.FILE).writeText("com.example.app\tclick\n")
        File(dir, "${PackageMemory.FILE}.new").writeText("com.example.app\tclick\n")
        UsageMeter.use(meter)
        // Unpair's file work runs off the main thread; here it runs in place, so the test reads its result at once.
        SettingsActions.offMain = { it.run() }
    }

    @After fun restore() {
        SettingsActions.offMain = defaultOffMain
        UsageMeter.use(null)
        HandsetState.bound.value = bound
        HandsetState.reconnecting.value = reconnecting
        HandsetState.pairFailed.value = pairFailed
        HandsetState.unreachable.value = unreachable
        HandsetState.away.value = away
        HandsetState.bindingVersion.value = bindingVersion
        HandsetState.waiting.value = waiting
        HandsetState.unpairs.value = unpairs
        dir.deleteRecursively()
    }

    /** Every file under the files directory, by its path there, with its bytes. */
    private fun files(): Map<String, List<Byte>> =
        dir.walkTopDown().filter { it.isFile }.associate { it.relativeTo(dir).path to it.readBytes().toList() }

    private val session = KillSwitch.SESSION_FILE
    private val journalRows get() = SessionJournal(File(dir, SessionJournal.FILE)).ids().size
    private val recordingFile = "${RecordingStore.DIRECTORY}/$recording/timeline.json"

    @Test
    fun theSeedIsWhatTheTestsExpect() {
        assertEquals(2, journalRows)
        assertTrue(File(dir, PendingPair.FILE).isFile)
        assertTrue(File(dir, recordingFile).isFile)
        assertTrue(File(dir, session).readText().contains("secret="))
    }

    @Test
    fun unpairStripsTheSecretAndThePendingPairAndKeepsEverythingElse() {
        HandsetState.bound.value = true
        HandsetState.reconnecting.value = true
        HandsetState.unreachable.value = true
        HandsetState.away.value = true
        HandsetState.pairFailed.value = true
        HandsetState.waiting.value = true
        val version = HandsetState.bindingVersion.value
        val count = HandsetState.unpairs.value
        val before = files()

        SettingsActions.unpair(context)

        val text = File(dir, session).readText()
        assertFalse(text.contains("secret="))
        assertTrue(text.contains("deviceId=device-1"))
        assertFalse(File(dir, PendingPair.FILE).exists())
        val after = files()
        assertEquals(before - session - PendingPair.FILE, after - session)
        assertEquals(2, journalRows)

        assertFalse(HandsetState.bound.value)
        assertFalse(HandsetState.reconnecting.value)
        assertFalse(HandsetState.unreachable.value)
        assertFalse(HandsetState.away.value)
        assertFalse(HandsetState.pairFailed.value)
        assertFalse(HandsetState.waiting.value)
        assertEquals(version + 1, HandsetState.bindingVersion.value)
        assertEquals(count + 1, HandsetState.unpairs.value)
    }

    @Test
    fun unpairWritesItsFilesOffTheCallersThread() {
        // Review B-IN-11: the confirm's click runs on the main thread, and Unpair's file work does not.
        val ran = java.util.concurrent.atomic.AtomicReference<Thread>()
        val done = java.util.concurrent.CountDownLatch(1)
        defaultOffMain(Runnable {
            ran.set(Thread.currentThread())
            done.countDown()
        })
        assertTrue(done.await(2, java.util.concurrent.TimeUnit.SECONDS))
        assertTrue(ran.get() !== Thread.currentThread())
        // And Unpair goes through it.
        var handed = 0
        SettingsActions.offMain = { work ->
            handed++
            work.run()
        }
        SettingsActions.unpair(context)
        assertEquals(1, handed)
        assertFalse(File(dir, session).readText().contains("secret="))
    }

    @Test
    fun deleteAllRecordingsRemovesTheRowsAndRecordingsAndNothingElse() {
        val before = files()

        assertEquals(2, SettingsActions.deleteAllRecordings(context))

        assertEquals(0, journalRows)
        assertFalse(File(dir, "${RecordingStore.DIRECTORY}/$recording").exists())
        val after = files()
        assertEquals(before - SessionJournal.FILE - recordingFile, after - SessionJournal.FILE)
        for (kept in listOf(session, VaultFile.NAME, PackageMemory.FILE, "${PackageMemory.FILE}.new", PendingPair.FILE)) {
            assertEquals(kept, before[kept], after[kept])
        }
        // Nothing left to delete.
        assertEquals(0, SettingsActions.deleteAllRecordings(context))
    }

    @Test
    fun recordingsWithNoRowStillCountAsDeleted() {
        File(dir, SessionJournal.FILE).delete()
        val more = UUID.randomUUID().toString()
        File(dir, "${RecordingStore.DIRECTORY}/$more").mkdirs()
        File(dir, "${RecordingStore.DIRECTORY}/$more/timeline.json").writeText("{}")

        // Review B-IN-02: two recordings went, so the toast must not say there was nothing to delete.
        assertEquals(2, SettingsActions.deleteAllRecordings(context))

        assertEquals(emptyList<String>(), File(dir, RecordingStore.DIRECTORY).list()!!.toList())
    }

    @Test
    fun aJournalThatCannotBeWrittenKeepsItsRowsAndTheirRecordings() {
        val ids = SessionJournal(File(dir, SessionJournal.FILE)).ids()
        val listed = ids.first()
        File(dir, "${RecordingStore.DIRECTORY}/$listed").mkdirs()
        File(dir, "${RecordingStore.DIRECTORY}/$listed/timeline.json").writeText("{}")
        // The temporary copy's name is taken by a directory, so the journal's write fails.
        File(dir, "${SessionJournal.FILE}.new").mkdirs()

        // Review A-IN-08: the rows go first, and a failed write is said, not reported as "Nothing to delete".
        assertEquals(-1, SettingsActions.deleteAllRecordings(context))

        assertEquals(ids, SessionJournal(File(dir, SessionJournal.FILE)).ids())
        assertTrue(File(dir, "${RecordingStore.DIRECTORY}/$listed/timeline.json").isFile)
        // A recording no row points at goes all the same.
        assertFalse(File(dir, recordingFile).exists())
    }

    @Test
    fun clearAppMemoryDeletesOnlyTheMemoryFileAndItsTemporaryCopy() {
        val before = files()

        SettingsActions.clearAppMemory(context)

        assertFalse(File(dir, PackageMemory.FILE).exists())
        assertFalse(File(dir, "${PackageMemory.FILE}.new").exists())
        assertEquals(before - PackageMemory.FILE - "${PackageMemory.FILE}.new", files())
    }

    @Test
    fun resetUsageZeroesTheCountsAndKeepsPriceAs() {
        meter.setPriceAs("claude-opus-5-5")
        meter.inbound("call-1", "mcp:read-page", 400, null)
        meter.resultSent("call-1", true, "{\"success\":true}", null)
        assertEquals(1L, meter.totals(UsageRange.Today).requests)
        val buckets = { usagePrefs.all.keys.filter { it.startsWith("d/") } }
        assertTrue(buckets().isNotEmpty())
        val before = files()

        SettingsActions.resetUsage(context)

        val totals = meter.totals(UsageRange.Today)
        assertEquals(0L, totals.requests)
        assertEquals(0L, totals.tokens)
        // Review A-IN-10: the store itself, not the meter's field. Every count is gone and Price as stays, so a meter
        // that reads the store again prices as before.
        assertEquals(emptyList<String>(), buckets())
        assertEquals(setOf(UsageMeter.PRICE_AS), usagePrefs.all.keys)
        assertEquals("claude-opus-5-5", UsageMeter(PrefsUsageStore(usagePrefs), Pricing.parse("{}")).priceAs())
        // Nothing under the files directory changes: the pairing, the vault, recordings and memory stay.
        assertEquals(before, files())
    }
}
