package com.fullselfbrowsing.phone.safety

import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.concurrent.Executor

/** Quick task 261216-600 (D-05, D-07): the phone's audit log, a redacted ring of 200 rows kept on this phone. */
class AuditLogTest {
    @get:Rule val tmp = TemporaryFolder()

    private var now = 1_765_000_000_000L
    private val direct = Executor { it.run() }

    private fun log(dir: File = tmp.root) = AuditLog(dir, direct) { now }

    private val file get() = File(tmp.root, AuditLog.FILE)

    @After
    fun reset() {
        AuditLog.use(null)
        AppAccess.use(null)
    }

    @Test
    fun theRingKeepsTheLastTwoHundredInOrder() {
        val log = log()
        for (i in 0..200) {
            now += 1
            log.record("com.example.app$i", "click", "ordinary", "auto", "ok")
        }
        val rows = log.entries()
        assertEquals(AuditLog.MAX_ENTRIES, rows.size)
        assertEquals((1..200).map { "com.example.app$it" }, rows.map { it.pkg })
        assertEquals(rows.reversed().take(20), log.recent(20))
        assertEquals(AuditLog.MAX_ENTRIES, JSONArray(file.readText()).length())
    }

    @Test
    fun everyFieldIsCheckedAndNothingTypedOrReadIsKept() {
        val log = log()
        log.record("not a package", "hunter2", "secret", "sure", "Password is hunter2")
        now += AuditLog.REPEAT_MS
        log.record("com.example.mail", "type_text hunter2", "send", "approved", "confirmation_denied")
        val rows = log.entries()
        assertEquals(AuditLog.Entry(rows[0].time, "", "other", "unsure", "other", "error"), rows[0])
        assertEquals(AuditLog.Entry(now, "com.example.mail", "other", "send", "approved", "confirmation_denied"), rows[1])
        assertFalse(file.readText().contains("hunter2"))
        assertFalse(log.exportJson(now).contains("hunter2"))
        assertFalse(file.readText().contains("Password"))
    }

    @Test
    fun aPlantedValueOfLettersOnlyNeverReachesTheFileOrTheExport() {
        // Review WR-07: the tool field takes only a known phone tool, or a capability's slug on a capability row.
        val log = log()
        log.record("com.example.mail", "hunterpassword", "send", "approved", "confirmation_denied")
        now += 1
        log.record("com.example.mail", "hunterpassword", "unsure", "approved", "ok", capability = true)
        now += 1
        log.record("com.example.mail", "hunter", "ordinary", "auto", "ok")
        assertEquals(listOf("other", "other", "other"), log.entries().map { it.tool })
        for (text in listOf(file.readText(), log.exportJson(now))) {
            assertFalse(text.contains("hunter"))
        }
        // A planted row read back from the file is checked the same way.
        file.writeText(
            """[{"time":1,"package":"com.example.mail","tool":"hunterpassword","effect":"ordinary","consent":"auto","outcome":"ok"},""" +
                """{"time":2,"package":"com.example.mail","tool":"click","effect":"ordinary","consent":"auto","outcome":"ok"},""" +
                """{"time":3,"package":"com.example.mail","tool":"android.settings.wifi","effect":"unsure","consent":"auto","outcome":"ok"}]""",
        )
        assertEquals(listOf("other", "click", "android.settings.wifi"), log(tmp.root).entries().map { it.tool })
    }

    @Test
    fun everyToolTheExecutorHandlesIsAKnownTool() {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val executor = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt").readText()
            .substringAfter("private fun dispatch(").substringAfter("): ActionResult {")
            .substringBefore("\n    }\n")
        val arms = Regex("""^\s+((?:"\w+"(?:, )?)+) ->""", RegexOption.MULTILINE).findAll(executor)
            .flatMap { arm -> Regex(""""(\w+)"""").findAll(arm.groupValues[1]).map { it.groupValues[1] } }
            .toSet()
        assertTrue(arms.size > 25)
        assertEquals(emptySet<String>(), arms - AuditLog.TOOLS)
    }

    @Test
    fun aCapabilityKeepsItsStaticSlugAndNothingOfAShortcutOrAReply() {
        val log = log()
        log.record("com.android.settings", "android.settings.wifi", "unsure", "approved", "ok", capability = true)
        assertEquals("android.settings.wifi", log.entries().single().tool)
        // The same slug as a plain tool is not a tool name.
        now += 1
        log.record("com.android.settings", "android.settings.wifi", "unsure", "declined", "ok")
        assertEquals("other", log.entries().last().tool)
        assertEquals("shortcut", AuditLog.capabilityTool("shortcut.com.example.chat.15551234567"))
        assertEquals("remote-input", AuditLog.capabilityTool("remote-input.abc"))
        assertEquals("android.settings.wifi", AuditLog.capabilityTool("android.settings.wifi"))
        now += 1
        log.record("com.example.chat", AuditLog.capabilityTool("shortcut.com.example.chat.15551234567"), "unsure", "approved", "ok", capability = true)
        assertFalse(file.readText().contains("15551234567"))
    }

    @Test
    fun theFileAndTheExportHoldExactlySixKeysPerRow() {
        val log = log()
        log.record("com.example.mail", "click", "ordinary", "auto", "ok")
        now += 1
        log.record("com.example.shop", "invoke_capability", "purchase", "ask", AppAccess.APP_ASK)
        val keys = setOf("time", "package", "tool", "effect", "consent", "outcome")
        val stored = JSONArray(file.readText())
        assertEquals(2, stored.length())
        for (i in 0 until stored.length()) assertEquals(keys, stored.getJSONObject(i).keys().asSequence().toSet())
        val export = JSONObject(log.exportJson(now))
        assertEquals(setOf("exportedAt", "entries"), export.keys().asSequence().toSet())
        assertEquals(now, export.getLong("exportedAt"))
        val entries = export.getJSONArray("entries")
        assertEquals(2, entries.length())
        for (i in 0 until entries.length()) assertEquals(keys, entries.getJSONObject(i).keys().asSequence().toSet())
        // Oldest first, and the six values as stored.
        val first = entries.getJSONObject(0)
        assertEquals("com.example.mail", first.getString("package"))
        assertEquals("ok", first.getString("outcome"))
        assertEquals(AppAccess.APP_ASK, entries.getJSONObject(1).getString("outcome"))
    }

    @Test
    fun anActionThatRanUnaskedKeepsAWordOfItsOwn() {
        // Quick task 261228-03e: neither the owner's yes nor an action that never needed one.
        val log = log()
        log.record("com.example.mail", "click", "send", AuditLog.BYPASSED, "ok")
        assertEquals("bypassed", log.entries().single().consent)
        assertEquals("bypassed", AuditLog(tmp.root, direct) { now }.entries().single().consent)
    }

    @Test
    fun aPromptNoOneAnsweredExportsAsTimeoutOrCancelledNotDeclined() {
        // Review IN-04: a timeout or a dropped socket is not the owner's no, and the export says which it was.
        val log = log()
        log.record("com.example.mail", "click", "send", ConfirmationGate.TIMEOUT, "confirmation_denied")
        now += 1
        log.record("com.example.mail", "click", "send", ConfirmationGate.CANCELLED, "confirmation_denied")
        now += 1
        log.record("com.example.mail", "click", "send", "shrugged", "confirmation_denied")
        val entries = JSONObject(log.exportJson(now)).getJSONArray("entries")
        val words = (0 until entries.length()).map { entries.getJSONObject(it).getString("consent") }
        assertEquals(listOf("timeout", "cancelled", "other"), words)
        assertEquals(words, AuditLog(tmp.root, direct) { now }.entries().map { it.consent })
    }

    @Test
    fun theSameRowWithinTenSecondsIsDroppedWhateverCameBetween() {
        val log = log()
        log.record("com.example.a", "click", "ordinary", "off", AppAccess.APP_OFF)
        now += 1_000
        log.record("com.example.b", "click", "ordinary", "off", AppAccess.APP_OFF)
        now += 1_000
        log.record("com.example.a", "click", "ordinary", "off", AppAccess.APP_OFF)
        assertEquals(listOf("com.example.a", "com.example.b"), log.entries().map { it.pkg })
        now += AuditLog.REPEAT_MS
        log.record("com.example.a", "click", "ordinary", "off", AppAccess.APP_OFF)
        assertEquals(listOf("com.example.a", "com.example.b", "com.example.a"), log.entries().map { it.pkg })
    }

    @Test
    fun aNewLogOverTheSameDirectoryReadsTheRowsBack() {
        val first = log()
        first.record("com.example.mail", "click", "ordinary", "auto", "ok")
        now += 1
        first.record("com.example.mail", "fill_credential", "ordinary", "auto", "vault_update_pending")
        val again = log()
        assertEquals(first.entries(), again.entries())
        assertEquals(2, again.entries().size)
    }

    @Test
    fun aFileTooLargeOrMalformedReadsAsEmpty() {
        file.writeText("[" + "x".repeat(AuditLog.MAX_BYTES) + "]")
        assertTrue(log().entries().isEmpty())
        file.writeText("{not json")
        assertTrue(log().entries().isEmpty())
        // A row missing a key is dropped, and a row is checked again when it is read.
        file.writeText(
            """[{"time":1,"package":"com.example.mail","tool":"click","effect":"ordinary","consent":"auto"},""" +
                """{"time":2,"package":"com.example.mail","tool":"type hunter2","effect":"ordinary","consent":"auto","outcome":"ok"}]""",
        )
        val rows = log().entries()
        assertEquals(1, rows.size)
        assertEquals("other", rows.single().tool)
    }

    @Test
    fun noTempFileRemainsAfterAWrite() {
        val log = log()
        log.record("com.example.mail", "click", "ordinary", "auto", "ok")
        assertTrue(file.isFile)
        assertFalse(File(tmp.root, AuditLog.TEMP).exists())
    }

    @Test
    fun clearEmptiesTheLogRemovesTheFileAndBumpsTheRevision() {
        val log = log()
        log.record("com.example.mail", "click", "ordinary", "auto", "ok")
        val before = log.revision.value
        log.clear()
        assertTrue(log.entries().isEmpty())
        assertFalse(file.exists())
        assertFalse(File(tmp.root, AuditLog.TEMP).exists())
        assertTrue(log.revision.value > before)
        // A cleared row is not held back as a repeat.
        log.record("com.example.mail", "click", "ordinary", "auto", "ok")
        assertEquals(1, log.entries().size)
    }

    @Test
    fun aRecordNeverReadsTheFileOnTheCallersThread() {
        // Review IN-02: the first record can come from the main thread. The file is read by the persist thread.
        log().record("com.example.old", "click", "ordinary", "auto", "ok")
        val queued = ArrayList<Runnable>()
        val later = AuditLog(tmp.root, { queued += it }) { now }
        now += 1
        later.record("com.example.mail", "open_tab", "ordinary", "off", AppAccess.APP_OFF)
        assertEquals(1, queued.size)
        // What the file holds when the persist thread runs is what is read, so nothing was read before it.
        file.writeText(
            """[{"time":5,"package":"com.example.newer","tool":"click","effect":"ordinary","consent":"auto","outcome":"ok"}]""",
        )
        queued.toList().forEach { it.run() }
        assertEquals(listOf("com.example.newer", "com.example.mail"), later.entries().map { it.pkg })
        assertEquals(2, JSONArray(file.readText()).length())
    }

    @Test
    fun warmingReadsTheFileOnThePersistThreadAndWritesNothing() {
        log().record("com.example.old", "click", "ordinary", "auto", "ok")
        val before = file.readText()
        val queued = ArrayList<Runnable>()
        val warmed = AuditLog(tmp.root, { queued += it }) { now }
        warmed.warm()
        file.writeText("[]")
        queued.toList().forEach { it.run() }
        assertTrue(warmed.entries().isEmpty())
        assertEquals("[]", file.readText())
        assertTrue(before.contains("com.example.old"))
        // An early row and a clear before the file is read: the clear wins.
        val queuedAgain = ArrayList<Runnable>()
        val cleared = AuditLog(tmp.root, { queuedAgain += it }) { now }
        cleared.record("com.example.mail", "click", "ordinary", "auto", "ok")
        cleared.clear()
        queuedAgain.toList().forEach { it.run() }
        assertTrue(cleared.entries().isEmpty())
        assertFalse(file.exists())
    }

    @Test
    fun theProcessLogIsOneInstance() {
        val first = AuditLog.install(tmp.root)
        assertTrue(first === AuditLog.install(tmp.newFolder("other")))
        assertTrue(first === AuditLog.current)
    }
}
