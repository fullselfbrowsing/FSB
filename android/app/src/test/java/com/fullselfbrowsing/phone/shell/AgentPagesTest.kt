package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.session.WakeReady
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
            "SwitchRow(SettingsCopy.BYPASS,",
            "MenuRow(SettingsCopy.APPROVAL,",
            "CardNote(SettingsCopy.APPROVAL_HINT)",
            "GroupHeading(SettingsCopy.LOCKED_PHONE)",
            "SwitchRow(SettingsCopy.WAKE",
            "SwitchRow(SettingsCopy.COVER",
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
        for (field in listOf("volumeKill", "approvalSeconds", "wakeForAgent", "privacyScreen", "changeReports", "screenshotPx")) {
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

    /**
     * Quick task 261228-03e: Bypass permissions is turned on only by its question's own button, and off at once. What it
     * leaves blocked is always under it, and what it lets through is said before it is on and for as long as it is.
     */
    @Test fun bypassPermissionsIsTurnedOnOnlyThroughItsQuestion() {
        val agent = body(repoFile("$shell/AgentPages.kt"), "internal fun AgentPage(")
        val row = agent.substringAfter("SwitchRow(SettingsCopy.BYPASS, phone.bypassPermissions, note = SettingsCopy.BYPASS_NOTE) { on ->")
            .substringBefore("CardDivider()")
        assertTrue(row, row.contains("if (on) askingBypass = true"))
        assertTrue(row, row.contains("else scope.settingsWrite { SettingsWrites.phone(app) { it.copy(bypassPermissions = false) } }"))
        val asked = agent.substringAfter("if (askingBypass) {")
        assertTrue(asked, asked.contains(
            "ConfirmPanel(SettingsCopy.BYPASS_ASK, SettingsCopy.BYPASS_HINT, SettingsCopy.BYPASS_ON, cancel = { askingBypass = false }) {"))
        assertTrue(asked, asked.contains("scope.settingsWrite { SettingsWrites.phone(app) { it.copy(bypassPermissions = true) } }"))
        // Nothing else in the app turns it on: no other screen, no tool and no notification.
        val sources = File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"), "android/app/src/main/java")
            .walkTopDown().filter { it.extension == "kt" }
        assertEquals(listOf("AgentPages.kt"), sources.filter { it.readText().contains("bypassPermissions = true") }.map { it.name }.toList())
        assertEquals(1, agent.split("bypassPermissions = true").size - 1)
        // With nothing to approve the timeout waits, faded, and the note is what runs unasked, in the warning's colour.
        assertTrue(agent.contains("note = { null }, enabled = !phone.bypassPermissions, waits = true) { seconds ->"))
        assertTrue(agent.contains(
            "if (phone.bypassPermissions) CardNote(SettingsCopy.BYPASS_HINT, killWarning()) else CardNote(SettingsCopy.APPROVAL_HINT)"))
    }

    /**
     * Quick task 261223-30e: waking is drawn on only while FSB can unlock the phone, with why not under it, and turning it
     * on asks for the PIN first. The switch itself never changes before the PIN is there.
     */
    @Test fun turningWakingOnAsksForThePin() {
        val agent = body(repoFile("$shell/AgentPages.kt"), "internal fun AgentPage(")
        val row = agent.substring(agent.indexOf("SwitchRow(SettingsCopy.WAKE, waking.on, note = waking.note) { on ->"), agent.indexOf("CardDivider()", agent.indexOf("SettingsCopy.WAKE,")))
        val steps = listOf("!on -> WakeSwitch.turnOff(app)", "WakeSwitch.needsPin(app) -> asking = true",
            "else -> scope.settingsWrite { SettingsWrites.phone(app) { it.copy(wakeForAgent = true) } }").map(row::indexOf)
        assertTrue("$steps", steps.all { it >= 0 })
        assertEquals(steps.sorted(), steps)
        assertTrue(agent.contains("ConfirmPanel(SettingsCopy.WAKE_ASK_TITLE, waking.question, waking.action, tone = colors.primary,"))
        assertTrue(agent.contains("refusal = SettingsCopy.WAKE_NOT_NOW, cancel = { asking = false }) {\n            asking = false\n            addPin()"))

        val drawn = WakeReady.entries.associateWith { WakeState(it) }
        assertEquals(listOf(WakeReady.On), drawn.filterValues { it.on }.keys.toList())
        assertEquals(mapOf(WakeReady.On to null, WakeReady.Off to null, WakeReady.NeedsPin to SettingsCopy.WAKE_NO_PIN,
            WakeReady.PinFailed to SettingsCopy.WAKE_PIN_FAILED), drawn.mapValues { it.value.note })
        // No PIN yet, one in the vault, and one that failed: the question says which, and its button where it leads.
        assertEquals(SettingsCopy.WAKE_ASK to "Add PIN", WakeState(WakeReady.Off).let { it.question to it.action })
        assertEquals(SettingsCopy.WAKE_ASK_SAVED to "Open vault", WakeState(WakeReady.NeedsPin, saved = true).let { it.question to it.action })
        assertEquals(SettingsCopy.WAKE_ASK_FAILED to "Open vault", WakeState(WakeReady.PinFailed, saved = true).let { it.question to it.action })
        // It reads no PIN: the vault's index says whether one is saved, off the main thread.
        val switch = repoFile("$shell/WakeSwitch.kt")
        assertTrue(switch.contains("VaultStore.index(context).devicePins.isNotEmpty()"))
        assertTrue(switch.contains("withContext(Dispatchers.IO) { WakeSwitch.read(context) }"))
        assertTrue(switch.contains("fun turnOff(context: Context) = VaultStore.stopUnlocking(context) {}"))
        for (never in listOf("LockPinVault", "allowUnlocking(", "saveAutoUnlock(", "Log.")) assertFalse(never, switch.contains(never))
    }

    /** Quick task 261222-me6: shown off and not pressable while waking is off, and the stored choice is not lost by it. */
    @Test fun thePrivacyScreenWaitsForWaking() {
        val agent = body(repoFile("$shell/AgentPages.kt"), "internal fun AgentPage(")
        val card = agent.substring(agent.indexOf("GroupHeading(SettingsCopy.LOCKED_PHONE)"), agent.indexOf("CardNote(SettingsCopy.WAKE_HINT)"))
        assertTrue(card.contains("SwitchRow(SettingsCopy.COVER, waking.on && phone.privacyScreen, enabled = waking.on, note = SettingsCopy.COVER_NOTE, waits = true) { on ->"))
        assertEquals(1, Regex(Regex.escape("CardDivider()")).findAll(card).count())
        assertEquals("Privacy screen", SettingsCopy.COVER)
        assertEquals("Hides the app while the agent works", SettingsCopy.COVER_NOTE)
        // The design's own row: the words, off with waking, and its look and fade.
        for (page in listOf("SettingsAgent", "SettingsAgentLight", "SettingsAgentLocked", "SettingsAgentLockedLight")) {
            val html = repoFile("android/design/settings/html/$page.html")
            assertTrue(page, html.contains(">${SettingsCopy.COVER}<") && html.contains(">${SettingsCopy.COVER_NOTE}<"))
            assertTrue(page, html.contains("dim[k] = s[n] ? 1 : 0.45; is[k] = String(s[k] && s[n]);"))
            assertTrue(page, html.contains("opacity: {{ dim.cover }}; transition: opacity .2s"))
        }
        assertEquals(.45f, SettingsMotion.WAITING_ALPHA)
        assertEquals(200L, SettingsMotion.WAITING.durationMs)
        // The row's own fade stands in for the usual .5, and it is still announced as disabled.
        val row = body(repoFile("$shell/SettingsParts.kt"), "internal fun SwitchRow(")
        assertTrue(row.contains("if (waits) Modifier.waiting(enabled, calm).then(input) else input, enabled || waits,"))
        assertTrue(row.contains("enabled = enabled, role = Role.Switch"))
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
        val warning = body(source, "internal fun killWarning(")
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

    /** D-21: the default first, a stored model the table does not price next (UD-12), then the table; found by name or id. */
    @Test fun priceAsFiltersByNameAndId() {
        val models = listOf("claude-opus-4", "gpt-5")
        val names = mapOf("claude-opus-4" to "Claude Opus 4", "gpt-5" to "GPT-5")
        fun rows(query: String, stored: String? = "old-model") =
            priceAsRows(models, stored, query, names::getValue, SettingsCopy.EACH_AGENT_DEFAULT)
        val all = rows("")
        assertEquals(listOf(SettingsCopy.EACH_AGENT_DEFAULT, "old-model", "Claude Opus 4", "GPT-5"), all.map { it.title })
        assertEquals(listOf(null, "old-model", "claude-opus-4", "gpt-5"), all.map { it.id })
        // Only a priced model carries its id as the note.
        assertEquals(listOf(null, null, "claude-opus-4", "gpt-5"), all.map { it.note })
        assertEquals(all, rows("   "))
        assertEquals(listOf("Claude Opus 4"), rows("opus").map { it.title })
        assertEquals(listOf("Claude Opus 4"), rows("OPUS-4").map { it.title })
        assertEquals(listOf("GPT-5"), rows(" GPT ").map { it.title })
        assertEquals(listOf(SettingsCopy.EACH_AGENT_DEFAULT), rows("each agent").map { it.title })
        assertEquals(listOf("old-model"), rows("old").map { it.id })
        assertTrue(rows("zzz").isEmpty())
        // A stored model the table prices, or none, adds no row.
        assertEquals(listOf(null, "claude-opus-4", "gpt-5"), rows("", stored = "gpt-5").map { it.id })
        assertEquals(listOf(null, "claude-opus-4", "gpt-5"), rows("", stored = null).map { it.id })
        assertEquals("Each agent’s default model", SettingsCopy.EACH_AGENT_DEFAULT)
        assertEquals("No matching models", SettingsCopy.NO_MATCHING_MODELS)
        assertEquals("Search models", SettingsCopy.SEARCH_MODELS)
    }

    /** T-13-31 and T-13-33: the meter installs and the choice saves only off the main thread, and the page goes back after. */
    @Test fun priceAsSavesOffTheMainThreadAndGoesBack() {
        val source = repoFile("$shell/PriceAsPage.kt")
        assertTrue(source.contains("withContext(Dispatchers.IO) { UsageMeter.install(context) }"))
        assertTrue(source.contains("produceState(UsageMeter.current) {"))
        val io = blocks(source, "withContext(Dispatchers.IO) {")
        val installs = Regex(Regex.escape("UsageMeter.install(")).findAll(source).map { it.range.first }.toList()
        assertEquals(1, installs.size)
        for (install in installs) assertTrue("the install at $install is on IO", io.any { install in it })
        // The usage file is read once, by savedPriceAs, not here.
        assertFalse(source.contains("getSharedPreferences("))
        assertTrue(source.contains("val (read, stored) = savedPriceAs()"))
        // The save: once, NonCancellable on IO, then back, in one launch started before the tap's frame ends.
        val saves = Regex(Regex.escape("UsageMeter.savePriceAs(app")).findAll(source).map { it.range.first }.toList()
        assertEquals(1, saves.size)
        val save = saves.single()
        val kept = blocks(source, "withContext(NonCancellable + Dispatchers.IO) {").filter { save in it }
        assertEquals(1, kept.size)
        val launched = blocks(source, "scope.launch(start = CoroutineStart.UNDISPATCHED) {").filter { save in it }
        assertEquals(1, launched.size)
        assertTrue("back() follows the save", source.substring(kept.single().last, launched.single().last).contains("back()"))
        // The skeleton until the meter and the stored model are in; the field waits with it.
        assertTrue(source.contains("if (meter == null || !read) {"))
        assertTrue(source.contains("SearchField(search, enabled = meter != null && read)"))
        assertTrue(source.contains("val search = rememberTextFieldState()"))
        assertTrue(source.contains("priceAsRows(models, stored, query, OverviewCopy::modelName, SettingsCopy.EACH_AGENT_DEFAULT)"))
        assertTrue(source.contains("RadioRow(row.title, row.note, selected = row.id == stored, noteMono = true)"))
        assertTrue(source.contains("if (rows.isEmpty()) EmptyRow(SettingsCopy.NO_MATCHING_MODELS)"))
        assertTrue(source.contains("SettingsCard(Modifier.selectableGroup())"))
        // The field: one line, the Search key, named for TalkBack, the ring at any focus, and nothing focuses it (UD-21).
        assertTrue(source.contains("ImeAction.Search"))
        assertTrue(source.contains("lineLimits = TextFieldLineLimits.SingleLine"))
        assertTrue(source.contains("semantics { contentDescription = label }"))
        assertTrue(source.contains("enabled: Boolean, label: String = SettingsCopy.SEARCH_MODELS)"))
        assertTrue(source.contains("settingsFocusRing(source, corner, always = true)"))
        assertFalse(source.contains("requestFocus("))
        // The skeleton is a polite live region named "Loading models", with its bars hidden.
        assertTrue(source.contains("liveRegion = LiveRegionMode.Polite"))
        assertTrue(source.contains("contentDescription = SettingsCopy.LOADING_MODELS"))
        assertTrue(source.contains("SettingsCard(Modifier.clearAndSetSemantics {"))
        assertFalse(source.contains("AlertDialog"))
        assertFalse(source.contains("System.currentTimeMillis()"))
        assertEquals(listOf(140 to 96, 118 to 104, 126 to 112, 118 to 104, 132 to 104, 118 to 104, 118 to 104, 126 to 112),
            PRICE_SKELETON)
    }

    /** `hush 1.4s ease-in-out`, `50%{opacity:.45}`, each row 0.12 s ahead of the row above; at 1 under reduced motion. */
    @Test fun theSkeletonBreathesAsDrawn() {
        assertEquals(1f, hushAlpha(0, 0), 1e-4f)
        assertEquals(.45f, hushAlpha(0, 700), 1e-4f)
        assertEquals(1f, hushAlpha(0, 1_400), 1e-4f)
        // Row n is n x 120 ms ahead: it reaches the low point that much sooner.
        assertEquals(.45f, hushAlpha(1, 580), 1e-4f)
        assertEquals(.45f, hushAlpha(7, 700 - 7 * 120), 1e-4f)
        // Ease-in-out on each half: a quarter of the way in, the fade is half done.
        assertEquals((1f + .45f) / 2f, hushAlpha(0, 350), 1e-3f)
        // Eased in: a tenth of the way down the first half, it has faded less than a straight line would have.
        assertTrue(hushAlpha(0, 70) > 1f - .55f * .1f)
        for (ms in 0L..2_800L step 50) assertTrue(hushAlpha(3, ms) in .45f..1f)
        val source = repoFile("$shell/PriceAsPage.kt")
        assertTrue(source.contains("alpha = if (calm) 1f else hushAlpha(row, since.longValue)"))
        assertTrue(source.contains("val calm = rememberCalm()"))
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
