package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Privacy and data, Developer and Legal (13-10; D-02, D-03, D-23, D-24, D-26, D-37, D-38, D-39): each page's rows in the
 * owner's order, the Install ID only read, the two actions on this phone only through their confirms and on IO, and
 * nothing the owner left out drawn. TestWords supplies the English.
 */
class PrivacyPagesTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val file = "$shell/PrivacyPages.kt"

    /** D-23 in order: Sharing's two switches and the Install ID, then On this phone's two danger rows. */
    @Test fun privacyIsInTheDesignsOrder() {
        val privacy = body(repoFile(file), "internal fun PrivacyPage(")
        val steps = listOf(
            "GroupHeading(SettingsCopy.SHARING)",
            "SwitchRow(SettingsCopy.USAGE_REPORTS",
            "CardNote(SettingsCopy.USAGE_REPORTS_HINT)",
            "SwitchRow(SettingsCopy.FAILURE_REPORTS",
            "FAILURE_REPORTS_OFF",
            "InstallIdCard()",
            "GroupHeading(SettingsCopy.ON_THIS_PHONE)",
            "DangerRow(SettingsCopy.RESET_USAGE",
            "DangerRow(SettingsCopy.CLEAR_MEMORY",
        )
        val at = steps.map { privacy.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        // Each step once: no row is drawn twice.
        for (step in steps) assertEquals(step, privacy.indexOf(step), privacy.lastIndexOf(step))
        assertTrue(privacy.contains("SettingsPage(status, SettingsCopy.PRIVACY_DATA, back, scroll) {"))
        // D-38: off and disabled while usage is off, its own choice kept under it, and the note saying why (UD-6).
        assertTrue(privacy.contains("val usage = phone.usageReports"))
        assertTrue(privacy.contains("SwitchRow(SettingsCopy.FAILURE_REPORTS, usage && phone.failureReports, enabled = usage)"))
        assertTrue(privacy.contains("CardNote(if (usage) SettingsCopy.FAILURE_REPORTS_HINT else SettingsCopy.FAILURE_REPORTS_OFF)"))
        // Each switch saves on tap through the one launcher (D-28).
        for (field in listOf("usageReports", "failureReports")) {
            assertTrue(field, privacy.contains("scope.settingsWrite { SettingsWrites.phone(app) { it.copy($field = on) } }"))
        }
        // The danger rows only ask; each opens its own confirm.
        assertTrue(privacy.contains("DangerRow(SettingsCopy.RESET_USAGE) { resetting = true }"))
        assertTrue(privacy.contains("DangerRow(SettingsCopy.CLEAR_MEMORY) { clearing = true }"))
        assertTrue(privacy.contains("ConfirmPanel(SettingsCopy.RESET_TITLE, SettingsCopy.RESET_BODY, SettingsCopy.RESET_CONFIRM,"))
        assertTrue(privacy.contains(
            "ConfirmPanel(SettingsCopy.CLEAR_MEMORY_TITLE, SettingsCopy.CLEAR_MEMORY_BODY, SettingsCopy.CLEAR_MEMORY_CONFIRM,"))
        // The two rows on this phone are divided 16 to 16, the default inset.
        val phoneCard = privacy.substringAfter("GroupHeading(SettingsCopy.ON_THIS_PHONE)").substringBefore("DangerRow(SettingsCopy.CLEAR_MEMORY")
        assertTrue(phoneCard.contains("CardDivider()"))
        assertEquals("Privacy and data", SettingsCopy.PRIVACY_DATA)
        assertEquals("Sharing", SettingsCopy.SHARING)
        assertEquals("On this phone", SettingsCopy.ON_THIS_PHONE)
        assertEquals("Reset usage metrics", SettingsCopy.RESET_USAGE)
        assertEquals("Clear app memory", SettingsCopy.CLEAR_MEMORY)
        assertEquals("Disabled while usage reporting is off", SettingsCopy.FAILURE_REPORTS_OFF)
    }

    /** D-02 and T-13-34: the id is read off the main thread and on resume, copied only on a tap, never made here. */
    @Test fun theInstallIdIsOnlyRead() {
        val source = repoFile(file)
        val card = body(source, "private fun InstallIdCard(")
        assertTrue(card.contains("InstallIdentity(TelemetryGate.storeOf(context)).stored()"))
        assertTrue(card.contains("value = withContext(Dispatchers.IO) { InstallIdentity(TelemetryGate.storeOf(context)).stored() }"))
        assertTrue(card.contains("produceState<String?>(null, resumes) {"))
        assertTrue(card.contains("LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }"))
        // With no id yet there is no card at all.
        assertTrue(card.contains("val id = stored ?: return"))
        // A copy row: the id as its mono note, a button for TalkBack, then its hint as the card's note (UD-5).
        assertTrue(card.contains("SettingsRow(SettingsCopy.INSTALL_ID, note = id, noteMono = true, role = Role.Button, onClick = {"))
        assertTrue(card.contains("ClipData.newPlainText(SettingsCopy.INSTALL_ID, id)"))
        assertTrue(card.contains("if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {"))
        assertTrue(card.contains("SettingsCopy.INSTALL_ID_COPIED"))
        assertTrue(card.indexOf("SettingsRow(SettingsCopy.INSTALL_ID") < card.indexOf("CardNote(SettingsCopy.INSTALL_ID_HINT)"))
        assertFalse(source.contains("getOrCreate"))
        // The agent's settings tool never sees it.
        assertFalse(repoFile("$shell/AgentSettings.kt").contains("nstallId"))
        assertEquals("Install ID", SettingsCopy.INSTALL_ID)
        assertTrue(SettingsCopy.INSTALL_ID_HINT.endsWith("Tap to copy."))
    }

    /** T-13-38: Reset and Clear each run once, from their confirm, on IO, NonCancellable, and say how it went. */
    @Test fun resetAndClearRunOffMainAndAreNotCancelled() {
        val source = repoFile(file)
        val io = blocks(source, "withContext(Dispatchers.IO) {")
        val kept = blocks(source, "withContext(NonCancellable) {")
        val launched = blocks(source, "scope.launch(start = CoroutineStart.UNDISPATCHED) {")
        for ((call, cancel, said) in listOf(
            Triple("SettingsActions.resetUsage(app)", "cancel = { resetting = false }) {", "toast(SettingsCopy.USAGE_RESET)"),
            Triple("SettingsActions.clearAppMemory(app)", "cancel = { clearing = false }) {", "toast(SettingsCopy.MEMORY_CLEARED)"),
        )) {
            val name = call.substringBefore("(")
            val calls = Regex(Regex.escape("$name(")).findAll(source).map { it.range.first }.toList()
            assertEquals(call, 1, calls.size)
            val at = calls.single()
            assertEquals(call, at, source.indexOf(call))
            val inIo = io.filter { at in it }
            assertEquals(call, 1, inIo.size)
            val inKept = kept.filter { inIo.single().first in it }
            assertEquals(call, 1, inKept.size)
            assertTrue("$call says how it went", source.substring(inKept.single()).contains(said))
            assertTrue("$call is in its confirm's action", blocks(source, cancel).any { at in it })
            assertTrue("$call starts before the tap's frame ends", launched.any { inKept.single().first in it })
        }
        assertTrue(source.contains("fun toast(text: String) = Toast.makeText(app, text, Toast.LENGTH_SHORT).show()"))
    }

    /** D-24, D-37 and D-03: one switch, Export logs only while the log exists, one note in both states, nothing more. */
    @Test fun debugModeHasOneNoteAndExportsOnlyWhenOn() {
        val source = repoFile(file)
        val developer = body(source, "internal fun DeveloperPage(")
        assertTrue(developer.contains("SettingsPage(status, SettingsCopy.DEVELOPER, back, scroll) {"))
        // The stored value, so the row shows only once the log exists; the switch saves through the one launcher.
        assertTrue(developer.contains("val debug = phoneSettings().debugMode"))
        assertTrue(developer.contains("SwitchRow(SettingsCopy.DEBUG, debug) { on ->"))
        assertTrue(developer.contains("scope.settingsWrite { SettingsWrites.phone(app) { it.copy(debugMode = on) } }"))
        // Export logs, after a divider, only while debug mode is on.
        val on = blocks(developer, "if (debug) {")
        assertEquals(1, on.size)
        val exports = Regex(Regex.escape("ExportLogsRow()")).findAll(developer).map { it.range.first }.toList()
        assertEquals(1, exports.size)
        assertTrue(exports.single() in on.single())
        assertTrue(developer.indexOf("CardDivider()") in on.single())
        assertTrue(developer.indexOf("SwitchRow(SettingsCopy.DEBUG") < on.single().first)
        // The one note, after the card and outside any condition (D-37).
        val note = developer.indexOf("CardNote(SettingsCopy.DEBUG_HINT)")
        assertTrue(note > on.single().last)
        assertEquals(note, developer.lastIndexOf("CardNote("))
        assertEquals(1, Regex(Regex.escape("if (")).findAll(developer).count())
        // Turning it off deletes the log through the writes' follower, with no confirm of its own.
        assertFalse(developer.contains("ConfirmPanel("))
        assertTrue(repoFile("$shell/SettingsWrites.kt").contains("runCatching { DebugLog.of(context).follow(next.debugMode) }"))
        for (word in listOf("DEBUG_HINT_ON", "Experimental", "Background")) assertFalse(word, source.contains(word))
        assertTrue(source.contains("AccentRow(SettingsCopy.EXPORT_LOGS) {"))
        assertEquals("Developer", SettingsCopy.DEVELOPER)
        assertEquals("Debug mode", SettingsCopy.DEBUG)
        assertEquals("Writes detailed logs for troubleshooting.", SettingsCopy.DEBUG_HINT)
        assertEquals("Export logs", SettingsCopy.EXPORT_LOGS)
    }

    /** T-13-36: the log is written off the main thread into the file the owner picks, and the outcome is always said. */
    @Test fun exportRunsOffMainAndIsNotCancelled() {
        val source = repoFile(file)
        val row = body(source, "private fun ExportLogsRow(")
        assertTrue(row.contains("rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(\"text/plain\")) { uri ->"))
        val write = "DebugLog.of(app)::export"
        assertEquals(1, Regex(Regex.escape(write)).findAll(source).count())
        val at = source.indexOf(write)
        val io = blocks(source, "withContext(Dispatchers.IO) {").filter { at in it }
        assertEquals(1, io.size)
        val kept = blocks(source, "withContext(NonCancellable) {").filter { io.single().first in it }
        assertEquals(1, kept.size)
        assertTrue(source.substring(kept.single()).contains("toast(if (ok) SettingsCopy.LOGS_EXPORTED else SettingsCopy.LOGS_EXPORT_FAILED)"))
        val launched = blocks(source, "if (uri != null) scope.launch(start = CoroutineStart.UNDISPATCHED) {").filter { kept.single().first in it }
        assertEquals(1, launched.size)
        assertTrue(row.contains("checkNotNull(app.contentResolver.openOutputStream(uri, \"wt\")).use($write)"))
        // Review IN-06: the copy runs on after the page, so it holds only the application's context.
        val copy = source.substring(kept.single())
        assertTrue(row.contains("val app = context.applicationContext"))
        assertFalse(copy, Regex("""(?<![A-Za-z.])context\.""").containsMatchIn(copy))
        assertFalse(copy, copy.contains("(context)"))
        assertTrue(row.contains(".getOrDefault(false)"))
        // The file's name asks for the day: the one clock read in these pages. A phone with no picker says so.
        assertEquals(1, Regex(Regex.escape("System.currentTimeMillis()")).findAll(source).count())
        assertTrue(row.contains("runCatching { export.launch(DebugLog.fileName(System.currentTimeMillis())) }.onFailure {"))
        assertTrue(row.substringAfter(".onFailure {").contains("toast(SettingsCopy.LOGS_EXPORT_FAILED)"))
        assertTrue(row.contains("fun toast(text: String) = Toast.makeText(app, text, Toast.LENGTH_SHORT).show()"))
    }

    /** D-26 and T-13-37: the two policies through the guarded opener, the licences in the app, and nothing left out drawn. */
    @Test fun legalOpensThePoliciesAndTheLicences() {
        val source = repoFile(file)
        val legal = body(source, "internal fun LegalPage(")
        assertTrue(legal.contains("internal fun LegalPage(status: String, scroll: ScrollState, back: () -> Unit, licences: () -> Unit) {"))
        assertTrue(legal.contains("SettingsPage(status, SettingsCopy.LEGAL_TITLE, back, scroll) {"))
        val steps = listOf(
            "OutsideRow(SettingsCopy.LEGAL, note = SettingsCopy.LEGAL_CAPTION) { openLink(context, HelpLinks.LEGAL) }",
            "OutsideRow(HelpCopy.PRIVACY, note = HelpCopy.PRIVACY_CAPTION) { openLink(context, HelpLinks.PRIVACY) }",
            // A page link with no chevron: no trailing part.
            "SettingsRow(OpenSourceLicences.TITLE, note = OpenSourceLicences.CAPTION, onClick = licences)\n",
        )
        val at = steps.map { legal.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        // One card, no icons, divided 16 to 16 between its three rows.
        assertEquals(1, Regex(Regex.escape("SettingsCard {")).findAll(legal).count())
        assertEquals(2, Regex(Regex.escape("CardDivider()")).findAll(legal).count())
        assertFalse(legal.contains("icon ="))
        assertFalse(legal.contains("R.drawable."))
        // Each policy opens from here once, and only through the guarded opener.
        for (link in listOf("HelpLinks.LEGAL", "HelpLinks.PRIVACY")) {
            assertEquals(link, 1, Regex(Regex.escape(link) + "\\b").findAll(source).count())
        }
        assertEquals(2, Regex(Regex.escape("openLink(context, ")).findAll(source).count())
        // D-03: the left-out row is not drawn, and no word for it or for the left-out switch is shipped.
        assertFalse(source.contains("Blocked"))
        for (absent in listOf("Blocked services", "Background agents")) {
            assertFalse(absent, TestWords.english.every().any { it.contains(absent) })
        }
        assertEquals("Legal", SettingsCopy.LEGAL_TITLE)
        assertEquals("Legal posture", SettingsCopy.LEGAL)
        assertEquals("Automation, audit retention and consent", SettingsCopy.LEGAL_CAPTION)
        assertEquals("Privacy policy", HelpCopy.PRIVACY)
        assertEquals("How FSB handles data", HelpCopy.PRIVACY_CAPTION)
        assertEquals("Open-source licences", OpenSourceLicences.TITLE)
        assertEquals("What FSB is built with", OpenSourceLicences.CAPTION)
        assertTrue(HelpLinks.LEGAL.endsWith("/legal"))
        assertTrue(HelpLinks.PRIVACY.endsWith("/privacy"))
    }

    /** Phase 11's rule: no secret, unlock, device PIN or bare activity start on these pages. */
    @Test fun noSecretsHere() {
        val source = repoFile(file)
        for (word in listOf("readSecret", "readFingerprint", "BuildConfig", "autoUnlock", "DevicePin", "startActivity(")) {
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
