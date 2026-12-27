package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.DeviceSocket
import com.fullselfbrowsing.phone.bridge.SocketEvents
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import okhttp3.Request
import okhttp3.WebSocket
import okio.ByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** Quick task 261216-9nc, D-01: the app opens on the control panel when bound, and the panel opens unpaired. */
class ShellScreenTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    @Test
    fun everyStateRoutesToItsScreen() {
        // Phase 12, D-18: stopped, onboarded (or bound), onboarding opened, panel requested -> screen. An opened
        // onboarding comes first, then Stopped, then the panel; anything else is a first run's onboarding.
        val rows = listOf(
            listOf(false, false, false, false) to ShellScreen.Onboarding,
            listOf(false, false, false, true) to ShellScreen.Panel,
            listOf(false, false, true, false) to ShellScreen.Onboarding,
            listOf(false, false, true, true) to ShellScreen.Onboarding,
            listOf(false, true, false, false) to ShellScreen.Panel,
            listOf(false, true, false, true) to ShellScreen.Panel,
            listOf(false, true, true, false) to ShellScreen.Onboarding,
            listOf(false, true, true, true) to ShellScreen.Onboarding,
            listOf(true, false, false, false) to ShellScreen.Stopped,
            listOf(true, false, false, true) to ShellScreen.Stopped,
            listOf(true, false, true, false) to ShellScreen.Onboarding,
            listOf(true, false, true, true) to ShellScreen.Onboarding,
            listOf(true, true, false, false) to ShellScreen.Stopped,
            listOf(true, true, false, true) to ShellScreen.Stopped,
            listOf(true, true, true, false) to ShellScreen.Onboarding,
            listOf(true, true, true, true) to ShellScreen.Onboarding,
        )
        assertEquals(16, rows.map { it.first }.toSet().size)
        for ((state, screen) in rows) {
            val (stopped, onboarded, opened, panel) = state
            assertEquals(state.toString(), screen, shellScreen(stopped, onboarded, opened, panel))
        }
        assertEquals(setOf(ShellScreen.Stopped, ShellScreen.Onboarding, ShellScreen.Panel), ShellScreen.entries.toSet())
    }

    @Test
    fun theRulesTabIsReachableWithoutAPairing() {
        // 600's deferred IN-01: a Safeguard request opens the panel even on a phone never paired nor onboarded.
        assertEquals(ShellScreen.Panel, shellScreen(stopped = false, onboarded = false, opened = false, panelRequested = true))
        // An onboarding an entry point opened still shows until it closes; the panel then opens on Safeguard.
        assertEquals(ShellScreen.Onboarding, shellScreen(stopped = false, onboarded = false, opened = true, panelRequested = true))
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
        // Quick task 261225-x79: once its reconnects have stalled, a phone that dials on reads "Away". Nothing else does.
        for (bound in listOf(false, true)) for (reconnecting in listOf(false, true)) for (paused in listOf(false, true)) for (waiting in listOf(false, true)) {
            val before = overviewStatus(bound, reconnecting, paused, waiting = waiting)
            assertEquals(if (before == "Reconnecting") "Away" else before, overviewStatus(bound, reconnecting, paused, waiting = waiting, away = true))
        }
    }

    @Test
    fun theShellRoutesThroughShellScreenAndKeepsTheRulesRequest() {
        val consent = repoFile("$shell/ConsentActivity.kt")
        for (expression in listOf(
            // A bound phone never sees the onboarding, even before the onboarded flag's migration has run (D-02).
            "val screen = shellScreen(stopped.isNotEmpty(), onboarded || bound, opened, panel)",
            "when (screen) {",
            // A Safeguard request opens the panel (review B-WR-06).
            "LaunchedEffect(rulesRequest) { if (rulesRequest > 0) panel = true }",
            // So does the updater's notification, on Updates.
            "LaunchedEffect(updatesRequest) { if (updatesRequest > 0) panel = true }",
            // The onboarding is FSB's own screen and not the panel (D-20).
            "SideEffect { panelShown = screen == ShellScreen.Panel }",
            "OnboardingPages(entry, onboarding, actions, focusReady = !splashOn, backLeaves = fromPanel)",
            // The panel keeps its place under the onboarding; Explore FSB starts it afresh, on Overview (D-03).
            "panelState.SaveableStateProvider(\"panel\")",
            "panelState.removeState(\"panel\")",
            // The Unpair counter goes to the panel, which keeps the last count it took in (D-02).
            "val unpairs by HandsetState.unpairs.collectAsState()",
            "ControlPanel(scan, stop, rulesRequest, unpairs, updatesRequest) { open(ObStep.Welcome, panelBehind = true) }",
            "HandsetState.dismiss(this@ConsentActivity)",
            "val stop = { PhoneAccessibilityService.active?.stopAgent(); Unit }",
            "AppAccess.EXTRA_OPEN_RULES",
        )) assertTrue(expression, consent.contains(expression))
        // Shell() keeps no parameters, and none of the shell's old Unpair bookkeeping. The old class's name is split, so
        // no file under src names it.
        assertTrue(consent.contains("private fun Shell() {"))
        val shellBody = consent.substringAfter("private fun Shell() {").substringBefore("\n    }\n")
        for (gone in listOf("unpairsSeen", "Panel" + "Hold")) assertFalse(gone, shellBody.contains(gone))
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
            "val status = overviewStatus(bound, reconnecting, paused, pairedButOff, waiting, away)",
            "val away by HandsetState.away.collectAsState()",
            "Header(status)",
            "val pairedButOff = OverviewCopy.pairedButOff(bound, serviceOn, binding?.first, binding?.second == true, now)",
        )) assertTrue(expression, panel.contains(expression))
        for (expression in listOf(
            "produceState(UsageMeter.current) { value = withContext(Dispatchers.IO) { UsageMeter.install(context) } }",
            "value = withContext(Dispatchers.IO) { RecordingStore(File(context.filesDir, RecordingStore.DIRECTORY)).totalBytes() }",
            "Text(if (pairedButOff) OverviewCopy.PAIRED_BUT_OFF else OverviewCopy.NOT_PAIRED)",
        )) assertTrue(expression, overview.contains(expression))
        // Phase 12: a pairing started from the unpaired Overview reports on the onboarding's Allow step, not there.
        assertFalse(overview.contains("pairingStatus"))
        assertFalse(panel.contains("pairingStatus"))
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
        // paired() also sets the process-wide onboarded flag (D-18), which the shell routes on. It is put back, so no
        // test's outcome depends on the order the tests run in.
        val onboarded = HandsetState.onboarded.value
        try {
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
        } finally {
            HandsetState.onboarded.value = onboarded
        }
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

    @Test
    fun anUnpairLandsOnOverviewFromAnyTab() {
        // D-02: an Unpair from Settings, or from the computer while the phone is connected (review VG-01), moves the
        // count, and the panel takes in a count above the last one it saw by returning to Overview. A new process starts
        // the count again from zero, which moves nothing.
        assertTrue(unpairedSince(1, 0))
        assertTrue(unpairedSince(4, 3))
        assertFalse(unpairedSince(3, 3))
        assertFalse(unpairedSince(0, 5))
        val panel = repoFile("$shell/ControlPanel.kt")
        // Saved with the panel, from the count it was first drawn with, so an Unpair from before does not move it.
        assertTrue(panel.contains("var unpairsSeen by rememberSaveable { mutableStateOf(unpairs) }"))
        assertTrue(panel.contains("LaunchedEffect(unpairs)"))
        assertTrue(panel.contains("unpairedSince(unpairs, unpairsSeen)"))
        val unpaired = panel.substringAfter("unpairedSince(unpairs, unpairsSeen)").substringBefore("unpairsSeen = unpairs")
        // The Settings pages go back to their home too, so a removed pairing's Nearby terminal page cannot come back.
        for (step in listOf("watching = null", "settings = settingsPages.settle(settings, SettingsStack.home())", "tab = \"Overview\"")) {
            assertTrue(step, unpaired.contains(step))
        }
        // It never opens the onboarding, and Help is a Settings page now, with no flag of its own.
        assertFalse(unpaired.contains("guide"))
        assertFalse(unpaired.contains("helping"))
        // The stack it sends home is declared above both effects.
        assertTrue(panel.indexOf("val settingsPages = rememberSaveableStateHolder()") in 0 until panel.indexOf("LaunchedEffect(rulesRequest)"))
        // Every count is taken in, whether it moved the panel or not.
        val effect = panel.substringAfter("LaunchedEffect(unpairs) {").substringBefore("\n    }\n")
        assertTrue(effect.trimEnd().endsWith("unpairsSeen = unpairs"))
        // Above the player's early return, so an Unpair while a recording plays lands on Overview too.
        assertTrue(panel.indexOf("LaunchedEffect(unpairs)") in 0 until panel.indexOf("RecordingPlayer(open)"))
        // Every Unpair ends in unpaired(), which moves the count in one atomic update (review IN-53).
        val unpairedCall = repoFile("$shell/HandsetState.kt").substringAfter("fun unpaired() {").substringBefore("\n    }\n")
        assertTrue(unpairedCall.contains("unpairs.update { it + 1 }"))
        // Two places call it: the service's Unpair, and Settings' own while the service is off (review IN-52).
        val root = File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"), "android/app/src/main/java")
        val callers = root.walk().filter { it.isFile && it.readText().contains("HandsetState.unpaired()") }.map { it.name }.toSet()
        assertEquals(setOf("PhoneAccessibilityService.kt", "SettingsActions.kt"), callers)
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt")
        assertEquals(1, Regex("HandsetState\\.unpaired\\(\\)").findAll(service).count())
        assertTrue(service.substringAfter("internal fun unpair() {").substringBefore("\n    }\n").contains("HandsetState.unpaired()"))
        // The service's Unpair is run by Settings, by a pairing withdrawn as it landed (cancelPair), and by the
        // computer ending the binding while the phone is connected (onBindingEnded, review VG-01). Nothing else does.
        assertTrue(repoFile("$shell/SettingsActions.kt").contains("service.unpair()"))
        val runs = service.lines().filter { Regex("""(?<![\w.])unpair\(\)""").containsMatchIn(it) && !it.contains("fun unpair()") }
        assertEquals(runs.joinToString("\n"), 2, runs.size)
        assertTrue(runs.joinToString("\n"), runs.any { it.contains("bridge.cancelPair()") })
        assertTrue(service.substringAfter("client.onBindingEnded = {", "").substringBefore("\n            }\n").contains("unpair()"))
    }

    /**
     * Review VG-01: the computer ending the binding while the phone is connected moves the count, so the panel lands on
     * Overview from any tab. `pair --phone --forget`, or a binding that ran out, closes the binding's socket with 1008,
     * "Pairing ended", at the computer's next send to the phone. The bridge reports that once, and the service runs its
     * own Unpair, which ends in HandsetState.unpaired(). The service cannot be built in a JVM test, so those two links
     * are pinned as text at the end. The rest runs here: the real bridge, the real count and the panel's rule.
     */
    @Test
    fun theComputerEndingTheBindingMovesTheCount() {
        // HandsetState is one object for the process, so what unpaired() changes is put back afterwards.
        val flows = listOf(HandsetState.bound, HandsetState.reconnecting, HandsetState.unreachable, HandsetState.away, HandsetState.pairFailed,
            HandsetState.pairRefused, HandsetState.waiting, HandsetState.onboarded)
        val was = flows.map { it.value }
        val version = HandsetState.bindingVersion.value
        val unpairs = HandsetState.unpairs.value
        val dir = Files.createTempDirectory("fsb-computer-unpair").toFile()
        TokenStore(dir).write("stored-secret", "device-1", Long.MAX_VALUE)
        val sockets = Sockets()
        // Where the service's Unpair ends for the panel, as pinned below.
        val client = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets).apply { onBindingEnded = { HandsetState.unpaired() } }
        try {
            HandsetState.bound.value = true
            HandsetState.onboarded.value = true
            // A secret the computer does not take is closed with the same code and another reason: a drop, which is
            // retried and moves nothing.
            val refused = client.openAuth("device-1", "stored-secret")!!
            sockets.events().onOpen(refused)
            sockets.events().onClosed(refused, BridgeClient.BINDING_ENDED_CODE, "authentication failed")
            assertEquals(unpairs, HandsetState.unpairs.value)
            assertTrue(client.reconnectScheduled)
            // Connected again, the computer ends the binding: one Unpair, and the panel returns to Overview.
            assertTrue(client.reconnectNow())
            val connected = sockets.last()
            sockets.events().onOpen(connected)
            sockets.events().onClosed(connected, BridgeClient.BINDING_ENDED_CODE, BridgeClient.BINDING_ENDED_REASON)
            assertEquals(unpairs + 1, HandsetState.unpairs.value)
            assertTrue(unpairedSince(HandsetState.unpairs.value, unpairs))
            assertFalse(HandsetState.bound.value)
            assertFalse(client.reconnectScheduled)
            // It never opens the onboarding: the phone stays onboarded, and the app opens on the panel (D-02).
            assertTrue(HandsetState.onboarded.value)
            assertEquals(ShellScreen.Panel, shellScreen(stopped = false, onboarded = HandsetState.onboarded.value, opened = false,
                panelRequested = false))
        } finally {
            client.shutDown()
            flows.zip(was).forEach { (flow, value) -> flow.value = value }
            HandsetState.bindingVersion.value = version
            HandsetState.unpairs.value = unpairs
            dir.deleteRecursively()
        }
        // The two links in the service: the bridge's report runs the service's Unpair, which moves the count.
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt")
        val ended = service.substringAfter("client.onBindingEnded = {", "").substringBefore("\n            }\n")
        assertTrue(ended, ended.trimEnd().endsWith("unpair()"))
        assertTrue(service.substringAfter("internal fun unpair() {").substringBefore("\n    }\n").contains("HandsetState.unpaired()"))
    }

    @Test
    fun theShellOpensTheOnboardingFromEveryEntryAndHoldsAFirstRunOpen() {
        val consent = repoFile("$shell/ConsentActivity.kt")
        val shellBody = consent.substringAfter("private fun Shell() {").substringBefore("\n    }\n")
        // D-01: Overview's Pair and the unpaired scan button open it over the panel at Pair, or at Access while FSB is
        // off; the stop screen's Pair again does the same with no panel behind it; Guided setup opens it at Welcome.
        assertTrue(shellBody.contains("val scan = { open(OnboardingFlow.entry(false, fsbOn(this@ConsentActivity)), panelBehind = true) }"))
        assertTrue(shellBody.contains("open(OnboardingFlow.entry(false, fsbOn(this@ConsentActivity)), panelBehind = false)"))
        // Opening and closing drop all the onboarding held, so the next opening starts at its own entry.
        val open = shellBody.substringAfter("fun open(at: ObStep, panelBehind: Boolean) {").substringBefore("\n        }\n")
        assertTrue(open.trimStart().startsWith("onboarding.reset()"))
        for (step in listOf("entry = at", "fromPanel = panelBehind", "opened = true")) assertTrue(step, open.contains(step))
        val close = shellBody.substringAfter("fun close() {").substringBefore("\n        }\n")
        assertTrue(close.trimStart().startsWith("onboarding.reset()"))
        assertTrue(close.contains("opened = false"))
        // Skip with a binding returns to the panel (UD-25), Back from Welcome only when opened from it (D-19), and the
        // camera's question and App info are the activity's (D-20).
        for (action in listOf("skip = ::close", "leave = ::close", "explore = { panelState.removeState(\"panel\"); close() }",
            "askCamera = ::requestCamera", "cameraSettings = ::openCameraSettings")) {
            assertTrue(action, shellBody.contains(action))
        }
        // A first run is held open until Done, after the Safeguard request's effect, which opens the panel instead.
        val hold = shellBody.substringAfter("LaunchedEffect(screen) {").substringBefore("\n        }\n")
        assertTrue(hold.contains("if (screen == ShellScreen.Onboarding && !opened && !panel) {"))
        for (step in listOf("entry = ObStep.Welcome", "fromPanel = false", "opened = true")) assertTrue(step, hold.contains(step))
        assertTrue(shellBody.indexOf("LaunchedEffect(rulesRequest)") in 0 until shellBody.indexOf("LaunchedEffect(screen)"))
        // What the shell routes on is saved with the screen. The code never is: it lives in the onboarding's model.
        for (value in listOf("panel", "opened", "entry", "fromPanel")) {
            assertTrue(value, Regex("var $value by rememberSaveable \\{").containsMatchIn(shellBody))
        }
        assertTrue(consent.contains("private val onboarding by viewModels<OnboardingModel>()"))
        // The onboarding takes key focus only once the splash has gone, from the first frame (Pitfall 11).
        assertTrue(consent.contains("SideEffect { splashOn = splashing }"))
        assertTrue(consent.indexOf("        splashOn = splash\n") in 0 until consent.indexOf("setContent {"))
    }

    /**
     * D-29: the Settings pages are a stack the panel keeps beside its tab, with a holder for each page's place. Back
     * pops one page in the host; tapping Settings on a Settings page returns to the home; another tab keeps the page.
     * A request for Safeguard leaves the player and keeps the Settings page that was open. Help is a page of the stack,
     * and its Guided setup, as the not-paired card's Pair, opens the onboarding through the panel's own callbacks
     * (Phase 12 D-01): nothing is drawn over the panel, since the onboarding is not the panel (Phase 12 D-20).
     */
    @Test
    fun settingsPagesStackInThePanelAndTheTabReturnsHome() {
        val panel = repoFile("$shell/ControlPanel.kt")
        assertTrue(panel.contains("var settings by rememberSaveable(stateSaver = SettingsStack.Saver) { mutableStateOf(SettingsStack.home()) }"))
        assertTrue(panel.contains("val settingsPages = rememberSaveableStateHolder()"))
        assertTrue(panel.contains("if (name == \"Settings\" && tab == \"Settings\") settings = settingsPages.settle(settings, SettingsStack.home())"))
        assertTrue(panel.contains("SettingsHost(settings, settingsPages, { settings = it }, status, binding, now, pairedButOff, scan,\n"))
        assertTrue(panel.contains("guide: () -> Unit = {}"))
        assertFalse(panel.contains("guided"))
        // Each tab keeps its own place on its page.
        assertTrue(panel.contains("val places = TABS.filter { it != \"Settings\" }.associateWith { rememberScrollState() }"))
        // Review IN-07: Settings keeps no place in the panel, and nothing asks for one.
        assertFalse(panel.contains("places.getValue(\"Settings\")"))
        val asked = panel.substringAfter("handledRulesRequests[owner] = rulesRequest").substringBefore("tab = \"Safeguard\"")
        assertTrue(asked.contains("watching = null"))
        assertFalse(asked.contains("helping"))
        assertFalse(asked.contains("settings ="))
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

    /** The sockets a bridge opens, each kept with its events. Nothing leaves the test. */
    private class Sockets : DeviceSocket {
        private val opened = ArrayList<Pair<WebSocket, SocketEvents>>()

        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket =
            Socket().also { opened += it to events }

        fun last(): WebSocket = opened.last().first

        fun events(): SocketEvents = opened.last().second
    }

    private class Socket : WebSocket {
        override fun request(): Request = Request.Builder().url("ws://127.0.0.1:7225").build()
        override fun queueSize(): Long = 0
        override fun send(text: String): Boolean = true
        override fun send(bytes: ByteString): Boolean = true
        override fun close(code: Int, reason: String?): Boolean = true
        override fun cancel() = Unit
    }
}
