package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Quick task 261216-9nc, D-01: the app opens on the control panel when bound, and the panel opens unpaired. */
class ShellScreenTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    @Test
    fun everyStateRoutesToItsScreen() {
        // stopped, QR under review, bound, panel requested -> screen
        val rows = listOf(
            listOf(false, false, false, false) to ShellScreen.Pairing,
            listOf(false, false, false, true) to ShellScreen.Panel,
            listOf(false, false, true, false) to ShellScreen.Panel,
            listOf(false, false, true, true) to ShellScreen.Panel,
            listOf(false, true, false, false) to ShellScreen.Review,
            listOf(false, true, false, true) to ShellScreen.Review,
            listOf(false, true, true, false) to ShellScreen.Review,
            listOf(false, true, true, true) to ShellScreen.Review,
            listOf(true, false, false, false) to ShellScreen.Stopped,
            listOf(true, false, false, true) to ShellScreen.Stopped,
            listOf(true, false, true, false) to ShellScreen.Stopped,
            listOf(true, false, true, true) to ShellScreen.Stopped,
            listOf(true, true, false, false) to ShellScreen.Review,
            listOf(true, true, false, true) to ShellScreen.Review,
            listOf(true, true, true, false) to ShellScreen.Review,
            listOf(true, true, true, true) to ShellScreen.Review,
        )
        assertEquals(16, rows.map { it.first }.toSet().size)
        for ((state, screen) in rows) {
            val (stopped, qr, bound, panel) = state
            assertEquals(state.toString(), screen, shellScreen(stopped, qr, bound, panel))
        }
    }

    @Test
    fun theRulesTabIsReachableWithoutAPairing() {
        // 600's deferred IN-01: a Safeguard request opens the panel even when the phone is not bound.
        assertEquals(ShellScreen.Panel, shellScreen(stopped = false, qrUnderReview = false, bound = false, panelRequested = true))
    }

    @Test
    fun backReturnsToPairingOnlyWhileUnbound() {
        // QR under review, panel requested, bound -> Back stays in the app
        val rows = listOf(
            Triple(false, false, false) to false,
            Triple(false, false, true) to false,
            Triple(false, true, false) to true,
            Triple(false, true, true) to false,
            Triple(true, false, false) to true,
            Triple(true, false, true) to true,
            Triple(true, true, false) to true,
            Triple(true, true, true) to true,
        )
        for ((state, stays) in rows) assertEquals(state.toString(), stays, backReturns(state.first, state.second, state.third))
    }

    @Test
    fun theHeaderNamesTheBindingsState() {
        for (reconnecting in listOf(false, true)) for (paused in listOf(false, true)) {
            assertEquals("Not paired", overviewStatus(bound = false, reconnecting = reconnecting, paused = paused))
        }
        assertEquals("Reconnecting", overviewStatus(bound = true, reconnecting = true, paused = false))
        assertEquals("Reconnecting", overviewStatus(bound = true, reconnecting = true, paused = true))
        assertEquals("Paused", overviewStatus(bound = true, reconnecting = false, paused = true))
        assertEquals("Bound", overviewStatus(bound = true, reconnecting = false, paused = false))
        // Review IN-01: a stored binding with time left while FSB is off in Accessibility.
        for (reconnecting in listOf(false, true)) for (paused in listOf(false, true)) {
            assertEquals("FSB off", overviewStatus(bound = false, reconnecting = reconnecting, paused = paused, pairedButOff = true))
        }
        // Bound wins: the flag only ever names an unbound phone.
        assertEquals("Bound", overviewStatus(bound = true, reconnecting = false, paused = false, pairedButOff = true))
        // Quick task 261216-hhy, answer 8: with Reconnect automatically off a drop waits for the owner, so nothing
        // is reconnecting. Unbound, FSB off and not reconnecting read as they did.
        for (paused in listOf(false, true)) {
            assertEquals("Disconnected", overviewStatus(bound = true, reconnecting = true, paused = paused, waiting = true))
        }
        for (reconnecting in listOf(false, true)) {
            assertEquals("Not paired", overviewStatus(bound = false, reconnecting = reconnecting, paused = false, waiting = true))
            assertEquals("FSB off", overviewStatus(bound = false, reconnecting = reconnecting, paused = false, pairedButOff = true,
                waiting = true))
        }
        assertEquals("Bound", overviewStatus(bound = true, reconnecting = false, paused = false, waiting = true))
        assertEquals("Paused", overviewStatus(bound = true, reconnecting = false, paused = true, waiting = true))
        assertEquals("Reconnecting", overviewStatus(bound = true, reconnecting = true, paused = false, waiting = false))
    }

    @Test
    fun theShellRoutesThroughShellScreenAndKeepsTheRulesRequest() {
        val consent = repoFile("$shell/ConsentActivity.kt")
        for (expression in listOf(
            "when (shellScreen(stopped.isNotEmpty(), qr != null, bound, panel))",
            "BackHandler(backReturns(qr != null, panel, bound))",
            // A Rules request opens the panel through PanelHold (review B-WR-06), tested below.
            "LaunchedEffect(rulesRequest) { hold { onRulesRequest(rulesRequest) } }",
            // The pairing status goes to the panel too, which shows it while unpaired (review WR-03).
            "ShellScreen.Panel -> ControlPanel(scan, stop, rulesRequest, pairingStatus)",
            "ShellScreen.Review -> PairingPage(qr, pairFailed, scan) { panel = true }",
            "ShellScreen.Pairing ->",
            "Secondary(ConsentCopy.OVERVIEW, half, onClick = openPanel)",
            "val stop = { PhoneAccessibilityService.active?.stopAgent(); Unit }",
            "AppAccess.EXTRA_OPEN_RULES",
        )) assertTrue(expression, consent.contains(expression))
        assertFalse(consent.contains("\"Phone vault\""))
        assertFalse(consent.contains("StopButton"))
        // The Bound page is gone: nothing but the panel shows a bound phone.
        assertFalse(consent.contains("Secondary(\"Control panel\") { panel = true }"))
        assertFalse(consent.contains("\"Kill switch\" to"))
    }

    @Test
    fun theOverviewKeepsKillTheMeterOffTheMainThreadAndThePairingsOutcome() {
        val panel = repoFile("$shell/ControlPanel.kt")
        val overview = repoFile("$shell/OverviewTab.kt")
        val controls = overview.substringAfter("private fun Controls(").substringBefore("\n}\n")
        assertTrue(controls.contains("Button(stop,"))
        assertTrue(controls.contains("OverviewCopy.KILL_CAPTION"))
        // The Kill red is named once, in KillSwitch, and is the light danger token's hue in both themes (IN-04).
        assertTrue(controls.contains("containerColor = Color(KillSwitch.RED)"))
        assertFalse(overview.contains("0xFFDC2626"))
        assertEquals(0xFF000000 or FsbTokens.danger.toLong(16), com.fullselfbrowsing.phone.indicator.KillSwitch.RED)
        assertNotEquals(FsbTokens.danger, FsbTokens.darkDanger)
        // The button has room for one word; TalkBack says the rest.
        assertTrue(controls.contains("contentDescription = OverviewCopy.PAIR_SAID"))
        for (expression in listOf(
            // Collected from the service's own state, so it follows the service while the panel is open (WR-01).
            "val serviceOn = PhoneAccessibilityService.activeState.collectAsState().value != null",
            "val status = overviewStatus(bound, reconnecting, paused, pairedButOff, waiting)",
            "Header(status)",
            "val pairedButOff = OverviewCopy.pairedButOff(bound, serviceOn, binding?.first, binding?.second == true, now)",
        )) assertTrue(expression, panel.contains(expression))
        for (expression in listOf(
            "produceState(UsageMeter.current) { value = withContext(Dispatchers.IO) { UsageMeter.install(context) } }",
            "value = withContext(Dispatchers.IO) { RecordingStore(File(context.filesDir, RecordingStore.DIRECTORY)).totalBytes() }",
            "Text(if (pairedButOff) OverviewCopy.PAIRED_BUT_OFF else OverviewCopy.NOT_PAIRED)",
        )) assertTrue(expression, overview.contains(expression))
        // A pairing started from the unpaired Overview reports back there (review WR-03).
        val unpaired = overview.substringAfter("OverviewCopy.NOT_PAIRED)").substringBefore("\n            }\n")
        assertTrue(unpaired.contains("ConsentCopy.pairingStatus(pairingStatus, pairFailed)"))
        assertTrue(unpaired.contains("if (status.isNotBlank()) Text(status)"))
        assertFalse(overview.contains("remember { UsageMeter.install("))
        // Not a snapshot that only a resume refreshes.
        assertFalse(panel.contains("{ serviceOn = "))
    }

    @Test
    fun everyPairingMovesTheBindingVersionEvenWhileBound() {
        // Review WR-05: a re-pair while bound leaves bound true, so the Binding tile reads the binding on this.
        val prefs = MemoryPrefs()
        val context = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = prefs
        }
        val before = HandsetState.bindingVersion.value
        HandsetState.paired(context, ConsentCopy.agentLabel)
        assertTrue(HandsetState.bound.value)
        assertEquals(before + 1, HandsetState.bindingVersion.value)
        HandsetState.paired(context, ConsentCopy.agentLabel)
        assertTrue(HandsetState.bound.value)
        assertEquals(before + 2, HandsetState.bindingVersion.value)
        HandsetState.stop(context, "Test stop.")
        HandsetState.dismiss(context)
        assertFalse(HandsetState.bound.value)
        assertEquals("", HandsetState.stopped.value)
        val panel = repoFile("$shell/ControlPanel.kt")
        assertTrue(panel.contains("produceState<Pair<Long?, Boolean>?>(null, bound, bindingVersion)"))
    }

    @Test
    fun theSessionsTabSaysFsbIsOffRatherThanThatThereAreNoRecordings() {
        // Review WR-06: the panel opens with the service off, after a Kill for one, and the recordings are still kept.
        assertEquals("Turn FSB on in Accessibility to list recorded sessions.", SESSIONS_NEED_SERVICE)
        val sessions = repoFile("$shell/SessionsTab.kt").substringAfter("internal fun Sessions(bin: SessionBin, watch: (String) -> Unit) {").substringBefore("\n}\n")
        assertTrue(sessions.contains("val service = PhoneAccessibilityService.activeState.collectAsState().value"))
        assertTrue(sessions.contains("service?.sessionRows().orEmpty()"))
        val off = sessions.indexOf("if (service == null) {")
        assertTrue(off >= 0)
        assertTrue(sessions.indexOf("Panel { Text(SESSIONS_NEED_SERVICE) }") > off)
        // Before the empty list's line, which is only true with the service there to list them.
        assertTrue(off < sessions.indexOf("words(R.string.sessions_none)"))
    }

    @Test
    fun theTabNamesAndTheWordmarkFitAtEveryTextSize() {
        // Phase 11, step 12: at the largest text size the names were cut off, and the wordmark's S outgrew its B, which
        // is a picture. Both are sized in dp, and a tab's name follows the text size up to 14 dp.
        val panel = repoFile("$shell/ControlPanel.kt")
        assertTrue(panel.contains("minOf(12.sp.toDp(), 14.dp)"))
        assertTrue(panel.contains("TextAutoSize.StepBased(minOf(9.dp, largest).asText(), largest.asText(), .5.sp)"))
        val wordmark = repoFile("$shell/ProductUi.kt").substringAfter("internal fun Wordmark()").substringBefore("\n}\n")
        assertTrue(wordmark.contains("fontSize = 24.dp.asText()"))
        assertFalse(wordmark.contains(".sp"))
    }

    @Test
    fun theUsageFiguresShrinkToFitRatherThanEndInAnEllipsis() {
        // Review WR-07: the figure is the content. Three columns only where every figure fits; else two to a row, and
        // a figure shrinks from 24 sp to 10 sp. OneScreenTest holds the columns.
        val overview = repoFile("$shell/OverviewTab.kt")
        val cell = overview.substringAfter("private fun FigureCell(").substringBefore("\n}\n")
        assertTrue(cell.contains("autoSize = TextAutoSize.StepBased(minFontSize = figureMinSize, maxFontSize = 24.sp)"))
        assertTrue(overview.contains("private val figureMinSize = 10.sp"))
        assertTrue(overview.contains("for (figure in listOf(tokens, cost, success, bindingLeft, replay)) FigureCell(figure)"))
    }

    @Test
    fun theOverviewIsTheOneTabThatDoesNotScroll() {
        // Quick task 261221-i94: the owner wants all of it, Kill included, in view at once on any phone.
        val panel = repoFile("$shell/ControlPanel.kt")
        val overview = "if (tab == \"Overview\") OneScreen(places.getValue(tab), { Header(status) }) {"
        val column = "else Column(Modifier.fillMaxSize().verticalScroll(places.getValue(tab)).padding(24.dp),"
        assertTrue(panel.contains(overview))
        assertTrue(panel.contains(column))
        // Settings scrolls in its own page, between the two, and is not nested in the other tabs' column (D-29).
        val settings = panel.indexOf("else if (tab == \"Settings\") SettingsHost(")
        assertTrue(settings in panel.indexOf(overview) until panel.indexOf(column))
        // A message, which can stay for as long as a video takes to save, goes under it and not over Kill. It is the same one on every tab.
        assertTrue(panel.contains("val message = remember(bin) { movableContentOf { at: Modifier ->"))
        assertTrue(panel.contains("if (tab != \"Overview\") message(Modifier.align(Alignment.BottomCenter))\n            }\n            if (tab == \"Overview\") message(Modifier)\n"))
        // The page asks its parts how high they would be. The first four throw when they are asked. The others can answer
        // for another width than the one they are then given, and a label or a chip then runs into what is under it.
        for (file in listOf("OverviewTab.kt", "UsageGraphCard.kt")) for (name in listOf("BoxWithConstraints", "LazyColumn", "LazyRow", "SubcomposeLayout",
            "FlowRow", "Choice(", ".weight(")) assertFalse("$file: $name", repoFile("$shell/$file").contains(name))
    }

    @Test
    fun theTotalsAndTheBindingMoveWithTheClockWhileThePanelStaysOpen() {
        // Review IN-03: Today rolls over at midnight and the binding counts down without a write or a resume.
        val panel = repoFile("$shell/ControlPanel.kt")
        val overview = repoFile("$shell/OverviewTab.kt")
        val tick = panel.substringAfter("val now by produceState(System.currentTimeMillis()) {").substringBefore("\n    }\n")
        assertTrue(tick.contains("while (true) {"))
        assertTrue(tick.contains("delay(60_000L)"))
        assertTrue(tick.contains("value = System.currentTimeMillis()"))
        assertTrue(overview.contains("val totals = remember(meter, changes, range, now) { meter?.totals(range) }"))
        assertTrue(overview.contains("val series = remember(meter, changes, range, now) { meter?.series(range) }"))
        assertTrue(overview.contains("OverviewCopy.bindingValue(expiresAt, hasSecret, now)"))
        // One clock for the panel: no other read of the time in composition.
        assertEquals(2, Regex("System\\.currentTimeMillis\\(\\)").findAll(panel).count())
        assertFalse(overview.contains("currentTimeMillis"))
    }

    /** The shell's three effects on one composition, in the order Shell() declares them. */
    private fun PanelHold.compose(rulesRequest: Int, bound: Boolean, unpairs: Long) =
        onRulesRequest(rulesRequest).onBound(bound).onUnpairs(unpairs)

    /** The screen the shell shows for [hold], with no stop reason and no QR under review. */
    private fun screen(hold: PanelHold, bound: Boolean) = shellScreen(false, false, bound, hold.panel)

    @Test
    fun anUnpairWhileBoundLandsOnThePairingPage() {
        // Quick task 261216-hhy, answer 12. unpaired() drops bound and moves the counter on together, so the next
        // composition runs the binding's effect and then the counter's.
        var hold = PanelHold(panel = false, unpairsSeen = 0).compose(rulesRequest = 0, bound = true, unpairs = 0)
        assertEquals(ShellScreen.Panel, screen(hold, bound = true))
        hold = hold.onBound(false).onUnpairs(1)
        assertEquals(PanelHold(panel = false, unpairsSeen = 1), hold)
        assertEquals(ShellScreen.Pairing, screen(hold, bound = false))
    }

    @Test
    fun anUnpairAfterARulesRequestLandsOnThePairingPage() {
        // Amendment 16: a Safeguard request while bound holds the panel open, and bound going false alone keeps it.
        var hold = PanelHold(panel = false, unpairsSeen = 0).compose(rulesRequest = 0, bound = true, unpairs = 0)
        hold = hold.onRulesRequest(1)
        assertTrue(hold.panel)
        assertTrue("without the counter, the panel would stay", hold.onBound(false).panel)
        hold = hold.onBound(false).onUnpairs(1)
        assertEquals(ShellScreen.Pairing, screen(hold, bound = false))
    }

    @Test
    fun anUnpairWithFsbOffLandsOnThePairingPage() {
        // Amendment 16: with FSB off in Accessibility the phone is never bound, so only the counter moves.
        var hold = PanelHold(panel = false, unpairsSeen = 0).compose(rulesRequest = 0, bound = false, unpairs = 0)
        assertEquals(ShellScreen.Pairing, screen(hold, bound = false))
        // The pairing page opens the panel, as its Rules link does.
        hold = hold.copy(panel = true)
        assertEquals(ShellScreen.Panel, screen(hold, bound = false))
        hold = hold.onUnpairs(1)
        assertEquals(PanelHold(panel = false, unpairsSeen = 1), hold)
        assertEquals(ShellScreen.Pairing, screen(hold, bound = false))
        // A later Rules request still opens the panel.
        assertTrue(hold.onRulesRequest(2).panel)
    }

    @Test
    fun aCounterThatStartedAgainWithANewProcessIsTakenInWithoutRouting() {
        // The last count seen is saved with the screen; the counter lives as long as the process. After process
        // death the saved 5 meets a counter back at 0: nothing routes, and 0 becomes the count seen.
        var hold = PanelHold(panel = true, unpairsSeen = 5).compose(rulesRequest = 0, bound = false, unpairs = 0)
        assertEquals(PanelHold(panel = true, unpairsSeen = 0), hold)
        assertEquals(ShellScreen.Panel, screen(hold, bound = false))
        // So the next Unpair, the counter's first, routes.
        hold = hold.onUnpairs(1)
        assertEquals(ShellScreen.Pairing, screen(hold, bound = false))
        // A configuration change brings back the same count, and nothing routes.
        assertEquals(PanelHold(panel = true, unpairsSeen = 3), PanelHold(panel = true, unpairsSeen = 3).compose(0, false, 3))
    }

    @Test
    fun aBindingLetsGoOfAPanelOpenedBeforePairing() {
        // Bound and Rules-requested on the first composition: the request's effect runs first and the binding's
        // lets go of it, and the panel shows because the phone is bound; ControlPanel opens its Safeguard tab itself.
        val first = PanelHold(panel = false, unpairsSeen = 0).compose(rulesRequest = 1, bound = true, unpairs = 0)
        assertEquals(PanelHold(panel = false, unpairsSeen = 0), first)
        assertEquals(ShellScreen.Panel, screen(first, bound = true))
        // So losing the binding, as a Kill or an expiry does, lands on the pairing page.
        assertEquals(ShellScreen.Pairing, screen(first.onBound(false), bound = false))
        // A panel opened on the pairing page before pairing is let go once the phone binds.
        assertFalse(PanelHold(panel = true, unpairsSeen = 0).onBound(true).panel)
        // An unbound phone keeps a panel the owner opened.
        assertTrue(PanelHold(panel = true, unpairsSeen = 0).onBound(false).panel)
    }

    @Test
    fun theShellRunsItsPanelDecisionsThroughPanelHold() {
        // One pin that Shell() feeds its three effects, in this order, through PanelHold and keeps what it returns.
        val consent = repoFile("$shell/ConsentActivity.kt")
        val shellBody = consent.substringAfter("private fun Shell() {").substringBefore("\n    }\n")
        val effects = Regex("""LaunchedEffect\(rulesRequest\) \{ hold \{ onRulesRequest\(rulesRequest\) \} \}\s+""" +
            """LaunchedEffect\(bound\) \{ hold \{ onBound\(bound\) \} \}\s+""" +
            """LaunchedEffect\(unpairs\) \{ hold \{ onUnpairs\(unpairs\) \} \}""")
        assertTrue(effects.containsMatchIn(shellBody))
        assertTrue(shellBody.contains("var unpairsSeen by rememberSaveable { mutableStateOf(HandsetState.unpairs.value) }"))
        assertTrue(Regex("""val next = PanelHold\(panel, unpairsSeen\)\.change\(\)\s+panel = next\.panel\s+unpairsSeen = next\.unpairsSeen""")
            .containsMatchIn(shellBody))
        assertTrue(shellBody.indexOf("LaunchedEffect(unpairs)") < shellBody.indexOf("when (shellScreen("))
        // Shell() keeps no parameters.
        assertTrue(consent.contains("private fun Shell() {"))
    }

    /**
     * D-29: the Settings pages are a stack the panel keeps beside its tab, with a holder for each page's place. Back
     * pops one page in the host; tapping Settings on a Settings page returns to the home; another tab keeps the page.
     * A request for Safeguard leaves the player and the pairing page, and keeps the Settings page that was open.
     */
    @Test
    fun settingsPagesStackInThePanelAndTheTabReturnsHome() {
        val panel = repoFile("$shell/ControlPanel.kt")
        assertTrue(panel.contains("var settings by rememberSaveable(stateSaver = SettingsStack.Saver) { mutableStateOf(SettingsStack.home()) }"))
        assertTrue(panel.contains("val settingsPages = rememberSaveableStateHolder()"))
        assertTrue(panel.contains("BackHandler(guided) { guided = false }"))
        assertTrue(panel.contains("if (name == \"Settings\" && tab == \"Settings\") settings = settingsPages.settle(settings, SettingsStack.home())"))
        // Each tab keeps its own place on its page.
        assertTrue(panel.contains("val places = TABS.filter { it != \"Settings\" }.associateWith { rememberScrollState() }"))
        // Review IN-07: Settings keeps no place in the panel, and nothing asks for one.
        assertFalse(panel.contains("places.getValue(\"Settings\")"))
        val asked = panel.substringAfter("handledRulesRequests[owner] = rulesRequest").substringBefore("tab = \"Safeguard\"")
        for (step in listOf("watching = null", "guided = false")) assertTrue(step, asked.contains(step))
        assertFalse(asked.contains("helping"))
        // Help is a page of the stack now, so the panel has no Help flag or place of its own (D-25).
        assertFalse(panel.contains("helping"))
        assertFalse(Regex("\\bHELP\\b").containsMatchIn(panel))
        assertTrue(repoFile("$shell/SettingsHost.kt").contains("BackHandler(stack.size > 1)"))
    }

    @Test
    fun theSettingsTabSavesAsItIsTapped() {
        // D-28: no draft and no Save bar. Each page writes its choice as it is tapped (SettingsWrites).
        val panel = repoFile("$shell/ControlPanel.kt")
        for (gone in listOf("savedSettings", "draft", "ShellCopy.UNSAVED", "ShellCopy.DISCARD", "ShellCopy.SAVED", "ShellCopy.SAVE",
            "saving.save(context)")) {
            assertFalse(gone, panel.contains(gone))
        }
        // The Overview: Disconnected and Reconnect while a drop waits for the owner.
        val overview = repoFile("$shell/OverviewTab.kt")
        assertTrue(overview.contains("val waiting by HandsetState.waiting.collectAsState()"))
        assertTrue(overview.substringAfter("OverviewCard.Disconnected -> {")
            .contains("Primary(OverviewCopy.RECONNECT) { PhoneAccessibilityService.active?.reconnectNow() }"))
        // The Settings tab's link went with the move; the Safeguard tab's pending card keeps its own.
        assertFalse(panel.contains("RulesCopy.NOTIFICATIONS"))
        assertTrue(repoFile("$shell/SafeguardTab.kt").substringAfter("private fun PendingCard(").contains("Secondary(RulesCopy.NOTIFICATIONS)"))
        assertTrue(panel.contains("internal fun Toggle(label: String, checked: Boolean, enabled: Boolean = true, change: (Boolean) -> Unit)"))
    }

    /**
     * There is no Save: a language applies as it is tapped, and the Language page reads the choice again after the
     * activity is made again, and after a choice Android 13 and later say nothing to the app about, one that is the
     * language it is already in. A JVM test has no LocaleManager: this holds the wiring, android/DEVICE-GAP.md the check.
     */
    @Test
    fun theSavedLanguageIsReadAgainAfterEveryChoice() {
        val pages = repoFile("$shell/SettingsPages.kt")
        assertTrue(pages.contains("internal fun LanguagePage("))
        val saved = pages.substringAfter("internal fun LanguagePage(").substringBefore("\n}\n")
        assertTrue(saved.contains("val choices by Languages.choices.collectAsState()"))
        assertTrue(saved.contains("remember(LocalConfiguration.current, choices) { Languages.chosen(context) }"))
        val choose = repoFile("$shell/Languages.kt").substringAfter("fun choose(").substringBefore("\n    }\n")
        assertTrue(choose.trimEnd().endsWith("made.value++"))
        // No way out before it, also for a choice that was already stored.
        assertFalse(choose.contains("return"))
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
