package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.indicator.PillPosition
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Locale

/**
 * Nearby terminal, Appearance and Language (13-08; D-17, D-18, D-19, D-28, D-30, D-38): the facts each state shows, no
 * secret read, Unpair only through its confirm and as it always ran, every choice saved on tap through the writes, the
 * language read again after each choice, and the pill pictures as the design draws them. TestWords supplies the English.
 */
class SettingsPagesTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val file = "$shell/SettingsPages.kt"

    /** D-17 and D-38: the rows of each form, and the page closing itself once no binding is left. */
    @Test fun theFactsFollowTheState() {
        val watched = listOf(Fact.RoundTrip, Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires)
        assertEquals(watched, terminalFacts(CardState.Bound))
        assertEquals(watched, terminalFacts(CardState.Reconnecting))
        // Disconnected: no Round trip, and Reconnect last (`SettingsTerminalLost.html`).
        assertEquals(listOf(Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires, Fact.Reconnect),
            terminalFacts(CardState.Disconnected))
        // FSB off: no Round trip and no Reconnect (`SettingsUnpairOff.html`).
        assertEquals(listOf(Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires), terminalFacts(CardState.FsbOff))
        assertEquals(emptyList<Fact>(), terminalFacts(CardState.NotPaired))
        // Round trip only while there is a connection to time, and Reconnect only while a drop waits for the owner.
        for (state in CardState.entries) {
            assertEquals("$state", state == CardState.Bound || state == CardState.Reconnecting, Fact.RoundTrip in terminalFacts(state))
            assertEquals("$state", state == CardState.Disconnected, Fact.Reconnect in terminalFacts(state))
        }
        // Round trip reads as the home card's right side: empty before the first answer (UD-2), "No answer yet" while
        // reconnecting.
        assertNull(cardRight(CardState.Bound, null))
        assertEquals("24 ms", cardRight(CardState.Bound, 24L))
        assertEquals(SettingsCopy.NO_ANSWER, cardRight(CardState.Reconnecting, 24L))

        val source = repoFile(file)
        val page = body(source, "internal fun TerminalPage(")
        assertTrue(page.contains("SettingsPage(status, SettingsCopy.NEARBY_TERMINAL, back, scroll) {"))
        assertTrue(page.contains("val closes = terminalCloses(state, binding != null)"))
        assertTrue(page.contains("LaunchedEffect(closes) { if (closes) back() }"))
        assertFalse(page.contains("if (state == CardState.NotPaired) back()"))
        assertTrue(page.contains("val facts = terminalFacts(state)"))
        assertTrue(page.contains("val roundTrip by HandsetState.roundTrip.collectAsState()"))
        assertTrue(body(source, "private fun RoundTrip(").contains("val words = cardRight(state, roundTrip) ?: return"))
        assertTrue(body(source, "private fun RoundTrip(").contains("fontFeatureSettings = \"tnum\""))
        // The address and this phone's name in the mono, kept left to right (T-13-28).
        assertTrue(page.contains("FactValue(if (read) leftToRight(SettingsCopy.address(dial)) else \"\", FACT_MONO)"))
        assertTrue(page.contains("FactValue(if (read) leftToRight(SettingsCopy.terminalName(deviceId)) else \"\", FACT_MONO)"))
        assertTrue(source.contains("private val FACT_MONO = settingsText(14.sp, 21.sp, spacing = (-.22).sp, family = mono)"))
        assertTrue(page.contains("SettingsCopy.bindingExpires(binding?.first, true, now, ZoneId.systemDefault())"))
        // Overview's Reconnect, and Reconnect automatically saved on tap through the one launcher (D-28).
        assertTrue(page.contains("Fact.Reconnect -> AccentRow(OverviewCopy.RECONNECT) { PhoneAccessibilityService.active?.reconnectNow() }"))
        assertTrue(page.contains("SwitchRow(SettingsCopy.RECONNECT, reconnect) { on ->"))
        assertTrue(page.contains("scope.settingsWrite { SettingsWrites.phone(app) { it.copy(reconnect = on) } }"))
        assertTrue(page.contains("val reconnect = phoneSettings().reconnect"))
        // The design's order: facts, Reconnect automatically and its note, Unpair.
        val steps = listOf("FactsRow(SettingsCopy.ROUND_TRIP)", "SwitchRow(SettingsCopy.RECONNECT", "CardNote(SettingsCopy.RECONNECT_HINT)",
            "DangerRow(SettingsCopy.UNPAIR)")
        val at = steps.map { page.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        assertEquals("Nearby terminal", SettingsCopy.NEARBY_TERMINAL)
        assertEquals("Round trip", SettingsCopy.ROUND_TRIP)
        assertEquals("This phone", SettingsCopy.THIS_PHONE)
        assertEquals("Reconnect automatically", SettingsCopy.RECONNECT)
        assertEquals("Reconnect", OverviewCopy.RECONNECT)
        assertEquals("No answer yet", SettingsCopy.NO_ANSWER)
    }

    /**
     * Review WR-02: the activity made again with Nearby terminal open and FSB off. The panel's read of the binding has not
     * landed on the first frames, so the state maps to Not paired; the page stays until the read says no binding is left.
     */
    @Test fun theTerminalPageDoesNotCloseBeforeTheBindingIsRead() {
        val now = 1_000_000L
        val later = now + 55L * 24 * 60 * 60 * 1000
        fun state(binding: Pair<Long?, Boolean>?, bound: Boolean = false, serviceOn: Boolean = false): CardState {
            val pairedButOff = OverviewCopy.pairedButOff(bound, serviceOn, binding?.first, binding?.second == true, now)
            return connectionCard(bound, reconnecting = false, waiting = false, pairedButOff = pairedButOff)
        }
        // The first frames: nothing read yet, which looks like no pairing, and the page stays.
        assertEquals(CardState.NotPaired, state(null))
        assertFalse(terminalCloses(state(null), bindingRead = false))
        // The read lands with a binding: FSB off, the page's own form, and it still stays.
        val stored: Pair<Long?, Boolean> = later to true
        assertEquals(CardState.FsbOff, state(stored))
        assertFalse(terminalCloses(state(stored), bindingRead = true))
        // The read lands with no binding, or an expired one: the page closes.
        assertTrue(terminalCloses(state(null to false), bindingRead = true))
        assertTrue(terminalCloses(state((now - 1L) to true), bindingRead = true))
        // A binding forgotten from the terminal's side while FSB is on: Not paired, read, and the page closes as before.
        assertTrue(terminalCloses(state(stored, serviceOn = true), bindingRead = true))
        // Only Not paired closes it, read or not.
        for (form in CardState.entries) {
            assertFalse("$form", terminalCloses(form, bindingRead = false))
            assertEquals("$form", form == CardState.NotPaired, terminalCloses(form, bindingRead = true))
        }
    }

    /** T-13-26: the page takes the dial, the device id and the expiry from the host, and reads no secret or unlock. */
    @Test fun nearbyTerminalReadsNoSecret() {
        val source = repoFile(file)
        for (word in listOf("readSecret", "readFingerprint", "TokenStore", "BuildConfig", "autoUnlock", "DevicePin")) {
            assertFalse(word, source.contains(word))
        }
        assertTrue(source.contains("internal fun TerminalPage(\n    status: String,\n    scroll: ScrollState,\n    back: () -> Unit,\n" +
            "    state: CardState,\n    dial: String?,\n    deviceId: String?,\n    binding: Pair<Long?, Boolean>?,\n    now: Long,\n" +
            "    serviceOn: Boolean,\n    bound: Boolean,\n    unpaired: () -> Unit,\n)"))
        // The panel's one clock is passed in; no page here reads its own.
        assertFalse(source.contains("System.currentTimeMillis()"))
        assertFalse(source.contains("startActivity("))
    }

    /** T-13-27: Unpair runs once, only from its confirm, on the main thread as before, then says so and goes on. */
    @Test fun unpairAsksFirstAndRunsAsToday() {
        val source = repoFile(file)
        val call = "SettingsActions.unpair(context)"
        assertEquals(1, Regex(Regex.escape("SettingsActions.unpair(")).findAll(source).count())
        val at = source.indexOf(call)
        assertTrue(at >= 0)
        val confirm = blocks(source, "cancel = { asking = false }) {").filter { at in it }
        assertEquals(1, confirm.size)
        val action = source.substring(confirm.single())
        // The confirm closes, Unpair runs, the toast shows on the application's context, and the host moves on.
        val order = listOf("asking = false", call, "Toast.makeText(app, SettingsCopy.UNPAIRED, Toast.LENGTH_SHORT).show()", "unpaired()")
        val steps = order.map { action.indexOf(it) }
        assertTrue("$steps", steps.all { it >= 0 })
        assertEquals(steps.sorted(), steps)
        // On the main thread, straight from the tap, as SettingsActions.unpair asks.
        for (word in listOf("withContext", "launch", "settingsWrite", "Dispatchers")) assertFalse(word, action.contains(word))
        // The row only asks; the confirm is the design's, with the body for FSB on or off and bound or not.
        assertTrue(source.contains("DangerRow(SettingsCopy.UNPAIR) { asking = true }"))
        assertTrue(source.contains(
            "ConfirmPanel(SettingsCopy.UNPAIR_TITLE, SettingsCopy.unpairBody(SettingsCopy.terminalName(deviceId), serviceOn, bound),"))
        assertTrue(source.contains("SettingsCopy.UNPAIR_CONFIRM, cancel = { asking = false }) {"))
        // Offered, and asked, only while the record is read with a secret in it.
        assertTrue(source.contains("val unpairable = binding?.second == true && deviceId != null"))
        val offered = blocks(source, "if (unpairable) SettingsSection {")
        assertEquals(1, offered.size)
        assertTrue(source.indexOf("DangerRow(SettingsCopy.UNPAIR)") in offered.single())
        assertTrue(source.contains("if (asking && unpairable) {"))
        assertTrue(source.contains("var asking by rememberSaveable { mutableStateOf(false) }"))
        assertEquals("Unpair this agent", SettingsCopy.UNPAIR)
        assertEquals("Unpair this agent?", SettingsCopy.UNPAIR_TITLE)
        assertEquals("Unpair", SettingsCopy.UNPAIR_CONFIRM)
        assertEquals("Agent unpaired", SettingsCopy.UNPAIRED)
    }

    /**
     * D-19 and Pitfall 5: the choice is read with the two lines the Save bar's draft used, so it is read again after
     * every choice and after the screen is made again; and a tap applies on the main thread, straight from the click.
     */
    @Test fun theLanguageIsReadAgainAfterEveryChoice() {
        val source = repoFile(file)
        val page = body(source, "internal fun LanguagePage(")
        assertTrue(page.contains("val choices by Languages.choices.collectAsState()"))
        assertTrue(page.contains("remember(LocalConfiguration.current, choices) { Languages.chosen(context) }"))
        assertTrue(page.contains("SettingsPage(status, SettingsCopy.LANGUAGE, back, scroll) {"))
        // Two taps apply a language: the phone's own and each of the 15. Both are on this page and nowhere else here.
        val chooses = Regex(Regex.escape("Languages.choose(context,")).findAll(source).map { it.range.first }.toList()
        assertEquals(2, chooses.size)
        val start = source.indexOf("internal fun LanguagePage(")
        assertTrue(chooses.all { it in start until start + page.length })
        assertTrue(page.contains("Languages.choose(context, Languages.PHONE)"))
        assertTrue(page.contains("Languages.choose(context, language.tag)"))
        // Never off the main thread: it makes the screen again (activity.recreate() before Android 13).
        val offMain = blocks(source, "settingsWrite {") +
            Regex("withContext\\([^)]*\\) \\{").findAll(source).map { it.value }.distinct().flatMap { blocks(source, it) }
        for (at in chooses) assertTrue("Languages.choose at $at is on the main thread", offMain.none { at in it })
        for (word in listOf("launch", "settingsWrite", "withContext", "Dispatchers")) assertFalse(word, page.contains(word))
        // Languages.choose still says a choice was made, last and always, so the page reads it again.
        val choose = repoFile("$shell/Languages.kt").substringAfter("fun choose(").substringBefore("\n    }\n")
        assertTrue(choose.trimEnd().endsWith("made.value++"))
        assertFalse(choose.contains("return"))
        // Same as phone is chosen while no app language is.
        assertTrue(page.contains("selected = chosen == Languages.PHONE"))
        assertEquals("Language", SettingsCopy.LANGUAGE)
        assertEquals("Same as phone", SettingsCopy.SAME_AS_PHONE)
        assertEquals("All languages", SettingsCopy.ALL_LANGUAGES)
    }

    /** D-19 and UD-13: the 15 in the design's order, each in its own language, and the phone's own under its own name. */
    @Test fun everyLanguageIsListedInItsOwnOrder() {
        assertEquals(15, Languages.all.size)
        assertEquals(listOf("English", "Español", "Deutsch", "Français", "Norsk bokmål", "Português (Brasil)", "Bahasa Indonesia", "Tiếng Việt",
            "Русский", "עברית", "العربية", "日本語", "한국어", "简体中文", "繁體中文"), Languages.all.map { it.name })
        val page = body(repoFile(file), "internal fun LanguagePage(")
        assertTrue(page.contains("Languages.all.forEachIndexed { i, language ->"))
        assertTrue(page.contains("if (i > 0) CardDivider()"))
        assertTrue(page.contains("RadioRow(language.name, selected = chosen == language.tag,"))
        assertTrue(page.contains("textStyle = TextStyle(localeList = LocaleList(language.tag))"))
        // Same as phone, then the heading over the 15, all one radio group.
        val steps = listOf("Column(Modifier.fillMaxWidth().selectableGroup()", "RadioRow(SettingsCopy.SAME_AS_PHONE",
            "GroupHeading(SettingsCopy.ALL_LANGUAGES)", "Languages.all.forEachIndexed")
        val at = steps.map { page.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        assertTrue(page.contains("val phone = remember(LocalConfiguration.current) { phoneLanguage(context) }"))
        // The note: the app's name for the phone's language where it has words in it, else the platform's, in itself.
        assertEquals("English", phoneLanguageName(Locale.US))
        assertEquals("Español", phoneLanguageName(Locale.forLanguageTag("es-MX")))
        assertEquals("Português (Brasil)", phoneLanguageName(Locale.forLanguageTag("pt-BR")))
        assertEquals("繁體中文", phoneLanguageName(Locale.forLanguageTag("zh-HK")))
        assertEquals("简体中文", phoneLanguageName(Locale.forLanguageTag("zh-Hans-SG")))
        val swedish = Locale.forLanguageTag("sv-SE")
        assertEquals(swedish.getDisplayName(swedish), phoneLanguageName(swedish))
        assertNotEquals(SettingsCopy.SAME_AS_PHONE, phoneLanguageName(swedish))
    }

    /** D-18, D-28 and T-13-29: every Appearance choice saves on tap through the look's fresh write, and nothing else. */
    @Test fun appearanceSavesThroughTheLook() {
        val source = repoFile(file)
        val page = body(source, "internal fun AppearancePage(")
        assertTrue(page.contains("SettingsPage(status, SettingsCopy.APPEARANCE, back, scroll) {"))
        assertTrue(Regex(Regex.escape("SettingsWrites.look(")).findAll(page).count() >= 4)
        assertFalse(page.contains(".save(context)"))
        assertFalse(page.contains(".save("))
        for (change in listOf("theme = theme", "pillPosition = position.key", "highlights = on", "ripples = on")) {
            assertTrue(change, page.contains("scope.settingsWrite { SettingsWrites.look(app) { it.copy($change) } }"))
        }
        // The store, read back through its listener, so an agent's write shows at once.
        assertTrue(page.contains("val look = appearance()"))
        val steps = listOf("GroupHeading(SettingsCopy.THEME)", "ThemeSegments(look.theme) { theme ->", "GroupHeading(SettingsCopy.PILL)",
            "PillPictures(PillPosition.of(look.pillPosition)) { position ->", "CardNote(SettingsCopy.PILL_HINT)",
            "SwitchRow(SettingsCopy.HIGHLIGHTS, look.highlights)", "CardDivider()", "SwitchRow(SettingsCopy.RIPPLES, look.ripples)")
        val at = steps.map { page.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        // The theme's keys are the ones the theme and the agent's settings tool read; an unknown one is the phone's.
        assertEquals(listOf("System", "Dark", "Light"), THEMES)
        assertTrue(repoFile("$shell/AgentSettings.kt").contains("listOf(\"System\", \"Dark\", \"Light\")"))
        assertEquals(listOf(0, 1, 2, 0), listOf("System", "Dark", "Light", "Sepia").map(::themeIndex))
        // D-18: a segmented control, its thumb sliding to the start's side in right to left.
        val segments = body(source, "internal fun ThemeSegments(")
        assertTrue(segments.contains("SettingsMotion.THEME_THUMB.drive(thumb, at.toFloat(), now, calm)"))
        assertTrue(segments.contains("val x = if (layoutDirection == LayoutDirection.Rtl) size.width - third - moved else moved"))
        assertTrue(segments.contains(".selectableGroup()"))
        assertTrue(segments.contains("Segment(ShellCopy.theme(theme), i == at, calm, Modifier.weight(1f).fillMaxHeight()) { choose(theme) }"))
        assertTrue(source.contains("SettingsMotion.LABEL.drive(ink, target, now, calm)"))
        // Radio buttons with no wash and no ripple: the segments and the pictures.
        val selectables = Regex(Regex.escape(".selectable(")).findAll(source)
            .map { source.substring(it.range.first, source.indexOf('\n', it.range.first)) }.toList()
        assertEquals(2, selectables.size)
        for (line in selectables) {
            assertTrue(line, line.contains("indication = null"))
            assertTrue(line, line.contains("role = Role.RadioButton"))
        }
        assertFalse(source.contains("ripple("))
        assertEquals("Appearance", SettingsCopy.APPEARANCE)
        assertEquals("Theme", SettingsCopy.THEME)
        assertEquals(listOf("System", "Dark", "Light"), THEMES.map(ShellCopy::theme))
        assertEquals("Animated action highlights", SettingsCopy.HIGHLIGHTS)
        assertEquals("Tap ripples", SettingsCopy.RIPPLES)
    }

    /** D-18: the two pictures are the design's drawing, number for number, and the older picker is not used. */
    @Test fun thePillPicturesAreTheDesigns() {
        val source = repoFile(file)
        val picture = body(source, "private fun PillPicture(")
        val drawn = listOf(
            "Modifier.size(88.dp, 112.dp)",
            "Canvas(Modifier.size(85.dp, 109.dp)) {",
            "drawCircle(palette.pictureMarks, 2f, Offset(42.5f, 7f))",
            "drawRoundRect(palette.pictureMarks, Offset(30.5f, 103f), Size(24f, 2.5f), CornerRadius(1.25f))",
            "translate(14.5f, if (position.top) 15f else 74f) {",
            "drawRoundRect(palette.pillFill, Offset(.5f, .5f), Size(55f, 22f), CornerRadius(10f))",
            "drawRoundRect(palette.pictureSelected, Offset(.5f, .5f), Size(55f, 22f), CornerRadius(10f), style = Stroke(1f))",
            "drawRoundRect(palette.pillBarLight, Offset(8f, 6f), Size(16f, 2.6f), CornerRadius(1.3f))",
            "drawRoundRect(palette.pillBarDark, Offset(8f, 14f), Size(20f, 2f), CornerRadius(1f))",
            "drawCircle(palette.pictureSelected, 2.2f, Offset(46f, 7.5f))",
        )
        for (line in drawn) assertTrue(line, picture.contains(line))
        for (n in listOf("88", "112", "85", "109", "14.5", "15", "74", "55", "22", "46", "7.5", "2.2")) {
            assertTrue(n, Regex("(?<![0-9.])${Regex.escape(n)}(?![0-9])").containsMatchIn(picture))
        }
        assertTrue(source.contains("private val PICTURE_BORDER = 1.5.dp"))
        assertTrue(source.contains("private val PICTURE_RADIUS = 15.dp"))
        // The design draws the same numbers.
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val html = File(root, "android/design/settings/html/SettingsAppearance.html").readText()
        for (svg in listOf(
            "width:88px;height:112px;border-radius:15px;border:1.5px solid",
            "width=\"85\" height=\"109\" viewBox=\"0 0 85 109\"",
            "<circle cx=\"42.5\" cy=\"7\" r=\"2\"",
            "<rect x=\"30.5\" y=\"103\" width=\"24\" height=\"2.5\" rx=\"1.25\"",
            "transform=\"translate(14.500 15)\"",
            "transform=\"translate(14.500 74)\"",
            "<rect x=\"0.5\" y=\"0.5\" width=\"55\" height=\"22\" rx=\"10\"",
            "<rect x=\"8\" y=\"6\" width=\"16\" height=\"2.6\" rx=\"1.3\"",
            "<rect x=\"8\" y=\"14\" width=\"20\" height=\"2\" rx=\"1\"",
            "<circle cx=\"46\" cy=\"7.5\" r=\"2.2\"",
            ".ph .in{opacity:.38;transition:opacity .2s}",
        )) assertTrue(svg, html.contains(svg))
        // The pill's opacity is the group's, .38 to 1, over the design's 200 ms; the border's colour moves with it.
        assertTrue(picture.contains("val group = CssMotion.lerp(SettingsMotion.PICTURE_OFF_ALPHA, 1f, lit())"))
        assertTrue(picture.contains("drawContext.canvas.saveLayer(Rect(0f, 0f, 56f, 23f), Paint().apply { alpha = group })"))
        assertTrue(picture.contains("Color(CssMotion.mix(off, chosen, lit()))"))
        assertTrue(source.contains("SettingsMotion.PICTURE.drive(lit, target, now, calm)"))
        assertEquals(.38f, SettingsMotion.PICTURE_OFF_ALPHA, 0f)
        // TalkBack: a group named Pill position, a radio button per edge named by its word, the drawing hidden.
        assertTrue(picture.contains(".clearAndSetSemantics {}"))
        val pictures = body(source, "internal fun PillPictures(")
        assertTrue(pictures.contains("val name = SettingsCopy.PILL"))
        assertTrue(pictures.contains(".selectableGroup()\n                .semantics { contentDescription = name }"))
        assertTrue(pictures.contains("horizontalArrangement = Arrangement.spacedBy(28.dp, Alignment.CenterHorizontally)"))
        assertTrue(pictures.contains(".padding(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 10.dp)"))
        assertTrue(body(source, "private fun PillChoice(").contains("BasicText(SettingsCopy.edge(position), style = CHOICE_TEXT, color = labelInk(on, calm))"))
        assertFalse(source.contains("PillPositionPicker("))
        assertEquals("Pill position", SettingsCopy.PILL)
        assertEquals("Choose an edge, or drag the pill during a run.", SettingsCopy.PILL_HINT)
        assertEquals("Top", SettingsCopy.edge(PillPosition.TOP))
        assertEquals("Bottom", SettingsCopy.edge(PillPosition.BOTTOM))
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
