package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Agent and safety, Session replay and Price as (13-09; D-02, D-03, D-20, D-21, D-22, D-28): each page's rows in the
 * owner's order, the Screenshot detail menu kept in pixels, Delete all only through its confirm and on IO, and nothing
 * of the secrets or the unlock on these pages. TestWords supplies the English.
 */
class AgentPagesTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    /** D-20 in order, with D-02's Screenshot detail after the Calls note and the accent row last. */
    @Test fun agentAndSafetyHasEveryChoiceInOrder() {
        val agent = body(repoFile("$shell/AgentPages.kt"), "internal fun AgentPage(")
        val steps = listOf(
            "GroupHeading(SettingsCopy.KILL)",
            "SwitchRow(SettingsCopy.VOLUME",
            "GroupHeading(SettingsCopy.APPROVALS)",
            "MenuRow(SettingsCopy.APPROVAL",
            "GroupHeading(SettingsCopy.LOCKED_PHONE)",
            "SwitchRow(SettingsCopy.WAKE",
            "CardNote(SettingsCopy.WAKE_HINT)",
            "GroupHeading(SettingsCopy.CALLS)",
            "SwitchRow(SettingsCopy.CHANGES",
            "CardNote(SettingsCopy.CHANGES_HINT)",
            "MenuRow(SettingsCopy.SCREENSHOT",
            "CardNote(SettingsCopy.SCREENSHOT_HINT)",
            "ValueRow(SettingsCopy.PRICE_AS",
            "AccentRow(SettingsCopy.OPEN_ACCESSIBILITY)",
        )
        val at = steps.map { agent.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        // Each step once: no row is drawn twice.
        for (step in steps) assertEquals(step, agent.indexOf(step), agent.lastIndexOf(step))
        // The page is titled Agent and safety, and each choice saves through the one launcher (D-28).
        assertTrue(agent.contains("SettingsPage(status, SettingsCopy.AGENT, back, scroll) {"))
        for (field in listOf("volumeKill", "approvalSeconds", "wakeForAgent", "changeReports", "screenshotPx")) {
            assertTrue(field, agent.contains("scope.settingsWrite { SettingsWrites.phone(app) { it.copy($field = "))
        }
        assertTrue(agent.contains("PhoneSettings.APPROVAL_CHOICES, SettingsCopy::approvalLabel"))
        assertTrue(agent.contains("PhoneSettings.SCREENSHOT_CHOICES, SettingsCopy::detailLabel"))
        // Price as: the one shared read, the model's name or each agent's default, and a page that opens only once read.
        assertTrue(agent.contains("val (read, model) = savedPriceAs()"))
        assertTrue(agent.contains("model == null -> SettingsCopy.EACH_AGENT_DEFAULT"))
        assertTrue(agent.contains("else -> OverviewCopy.modelName(model)"))
        assertTrue(agent.contains("ValueRow(SettingsCopy.PRICE_AS, value, onClick = if (read) priceAs else null)"))
        assertTrue(agent.contains("CardNote(SettingsCopy.PRICE_AS_HINT)"))
        // The system page opens through the guarded opener, never a bare startActivity (review B-IN-05).
        assertTrue(agent.contains(
            "openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))"))
        assertEquals("Open accessibility settings", SettingsCopy.OPEN_ACCESSIBILITY)
        assertEquals("Kill", SettingsCopy.KILL)
    }

    /** The note names the notification's Kill only while it can show, and warns when Overview's Kill is the last one. */
    @Test fun theKillNoteWarnsAsToday() {
        val source = repoFile("$shell/AgentPages.kt")
        val agent = body(source, "internal fun AgentPage(")
        assertTrue(Regex("!(\\w+\\.)?volumeKill && notificationShows == false").containsMatchIn(agent))
        assertTrue(agent.contains("CardNote(SettingsCopy.volumeHint(notificationShows),"))
        assertTrue(agent.contains("val notificationShows = agentNotificationShows()"))
        assertFalse(agent.contains("SettingsCopy.VOLUME_HINT"))
        // Dark is the warning hue; light is the HTML's #a14f04, not the warning hue's #d97706.
        val warning = body(source, "private fun killWarning(")
        assertTrue(warning.contains("if (settingsPalette() === SettingsPalette.Dark) warningHue() else SettingsPalette.KILL_WARN_LIGHT"))
        assertEquals("#a14f04", SettingsPalette.KILL_WARN_LIGHT_CSS)
        assertEquals("Kill on Overview always works. Notifications are off, so the notification shows no Kill.",
            SettingsCopy.volumeHint(false))
        assertTrue(SettingsCopy.volumeHint(true).contains("Kill in the notification works"))
    }

    /** D-02: a screenshot costs tokens, not storage, so only Session replay's Detail says "more storage". */
    @Test fun screenshotDetailSaysPixelsNotStorage() {
        val source = repoFile("$shell/AgentPages.kt")
        val agent = body(source, "internal fun AgentPage(")
        val screenshot = agent.substringAfter("MenuRow(SettingsCopy.SCREENSHOT").substringBefore("CardNote(")
        assertTrue(screenshot.contains("note = { SettingsCopy.pxWide(it) }"))
        assertFalse(screenshot.contains("more ="))
        assertFalse(agent.contains("more = true"))
        val replay = body(source, "internal fun ReplayPage(")
        val detail = replay.substringAfter("MenuRow(SettingsCopy.DETAIL").substringBefore("CardDivider()")
        assertTrue(detail.contains("SettingsCopy.pxWide(it, more = it > PhoneSettings.REPLAY_CHOICES.first())"))
        // The words both menus show.
        assertEquals("720 px wide", SettingsCopy.pxWide(720))
        assertEquals("1080 px wide", SettingsCopy.pxWide(1080))
        assertEquals("1080 px wide, more storage", SettingsCopy.pxWide(1080, more = true))
        assertEquals("Standard", SettingsCopy.detailLabel(720))
        assertEquals("Sharper", SettingsCopy.detailLabel(1080))
        assertEquals(listOf(720, 1080), PhoneSettings.SCREENSHOT_CHOICES)
        assertEquals(listOf(720, 1080), PhoneSettings.REPLAY_CHOICES)
        assertEquals("Screenshot detail", SettingsCopy.SCREENSHOT)
    }

    /** D-22: Record sessions, the three menus and their one note, and Delete all once, behind its confirm, on IO. */
    @Test fun replayHasItsMenusAndOneDeleteAll() {
        val source = repoFile("$shell/AgentPages.kt")
        val replay = body(source, "internal fun ReplayPage(")
        assertTrue(replay.contains("SettingsPage(status, SettingsCopy.SESSIONS, back, scroll) {"))
        val steps = listOf("SwitchRow(SettingsCopy.RECORD, look.recording)", "GroupHeading(SettingsCopy.RECORDINGS)",
            "MenuRow(SettingsCopy.DETAIL", "MenuRow(SettingsCopy.KEEP", "MenuRow(SettingsCopy.STORAGE",
            "CardNote(sentences(SettingsCopy.KEEP_HINT, SettingsCopy.STORAGE_HINT))", "DangerRow(SettingsCopy.DELETE_ALL)")
        val at = steps.map { replay.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        assertTrue(replay.contains("scope.settingsWrite { SettingsWrites.look(app) { it.copy(recording = on) } }"))
        for (field in listOf("replayPx", "retentionDays", "storageMb")) {
            assertTrue(field, replay.contains("scope.settingsWrite { SettingsWrites.phone(app) { it.copy($field = "))
        }
        assertTrue(replay.contains("PhoneSettings.RETENTION_CHOICES, SettingsCopy::retentionLabel"))
        assertTrue(replay.contains("PhoneSettings.STORAGE_CHOICES, SettingsCopy::storageLabel"))
        assertEquals("At most 30 sessions are kept. The oldest recordings go first.",
            sentences(SettingsCopy.KEEP_HINT, SettingsCopy.STORAGE_HINT))
        // The danger row only asks; the confirm's action is the one place the delete runs (T-13-30).
        assertTrue(replay.contains("DangerRow(SettingsCopy.DELETE_ALL) { asking = true }"))
        val calls = Regex(Regex.escape("SettingsActions.deleteAllRecordings(")).findAll(source).map { it.range.first }.toList()
        assertEquals(1, calls.size)
        val delete = calls.single()
        assertTrue(source.contains("SettingsActions.deleteAllRecordings(app)"))
        val confirm = blocks(source, "cancel = { asking = false }) {")
        assertTrue("the delete is in the confirm's action", confirm.any { delete in it })
        assertTrue(source.indexOf("ConfirmPanel(SettingsCopy.DELETE_ALL_TITLE, SettingsCopy.DELETE_ALL_BODY, SettingsCopy.DELETE_ALL_CONFIRM,") in
            0 until delete)
        val io = blocks(source, "withContext(Dispatchers.IO) {").filter { delete in it }
        assertEquals(1, io.size)
        val kept = blocks(source, "withContext(NonCancellable) {").filter { block -> io.single().first in block }
        assertEquals(1, kept.size)
        assertTrue("the outcome is said", source.substring(kept.single()).contains("toast(SettingsCopy.deletedRecordings(removed))"))
        // Started before the tap's frame ends, so a page that leaves at once cannot cancel it.
        val launched = blocks(source, "scope.launch(start = CoroutineStart.UNDISPATCHED) {").filter { kept.single().first in it }
        assertEquals(1, launched.size)
        assertTrue(source.contains("fun toast(text: String) = Toast.makeText(app, text, Toast.LENGTH_SHORT).show()"))
        assertEquals("Deleted 2 saved sessions", SettingsCopy.deletedRecordings(2))
        assertEquals("Nothing to delete", SettingsCopy.deletedRecordings(0))
    }

    /** D-03 and Phase 11's rule: nothing left out comes back, and no secret, unlock or bare activity start is here. */
    @Test fun noBackgroundAgentsAndNoSecrets() {
        val source = repoFile("$shell/AgentPages.kt")
        for (word in listOf("Background", "readSecret", "BuildConfig", "autoUnlock", "DevicePin", "startActivity(")) {
            assertFalse(word, source.contains(word))
        }
    }

    /** The text of [signature]'s function, from the signature to the closing brace at the start of a line. */
    private fun body(source: String, signature: String): String {
        val at = source.indexOf(signature)
        assertTrue("$signature is there", at >= 0)
        assertEquals("$signature once", -1, source.indexOf(signature, at + 1))
        val end = source.indexOf("\n}\n", at)
        assertTrue("$signature is closed", end > at)
        return source.substring(at, end + 2)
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
