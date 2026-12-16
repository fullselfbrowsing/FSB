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
        // 600's deferred IN-01: a Rules request opens the panel even when the phone is not bound.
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
            "LaunchedEffect(rulesRequest) { if (rulesRequest > 0) panel = true }",
            // The pairing status goes to the panel too, which shows it while unpaired (review WR-03).
            "ShellScreen.Panel -> ControlPanel(scan, stop, rulesRequest, pairingStatus)",
            "ShellScreen.Review -> PairingPage(qr, pairFailed, scan) { panel = true }",
            "ShellScreen.Pairing ->",
            "Secondary(\"Control panel\", Modifier.weight(1f), openPanel)",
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
    fun theOverviewKeepsTheKillSwitchTheMeterOffTheMainThreadAndTheSavedLogins() {
        val panel = repoFile("$shell/ControlPanel.kt")
        assertTrue(panel.contains("fun KillSwitchButton("))
        val button = panel.substringAfter("fun KillSwitchButton(").substringBefore("\n}\n")
        assertTrue(button.contains("Button(stop,"))
        assertTrue(button.contains("OverviewCopy.KILL_SWITCH"))
        assertTrue(button.contains("OverviewCopy.KILL_SWITCH_CAPTION"))
        // The Kill red is named once, in KillSwitch, and is the light danger token's hue in both themes (IN-04).
        assertTrue(button.contains("containerColor = Color(KillSwitch.RED)"))
        assertFalse(panel.contains("0xFFDC2626"))
        assertEquals(0xFF000000 or FsbTokens.danger.toLong(16), com.fullselfbrowsing.phone.indicator.KillSwitch.RED)
        assertNotEquals(FsbTokens.danger, FsbTokens.darkDanger)
        for (expression in listOf(
            // Collected from the service's own state, so it follows the service while the panel is open (WR-01).
            "val serviceOn = PhoneAccessibilityService.activeState.collectAsState().value != null",
            "if (serviceOn) KillSwitchButton(stop)",
            "produceState(UsageMeter.current) { value = withContext(Dispatchers.IO) { UsageMeter.install(context) } }",
            "Header(overviewStatus(bound, reconnecting, paused, pairedButOff, waiting))",
            "val pairedButOff = OverviewCopy.pairedButOff(bound, serviceOn, binding?.first, binding?.second == true, now)",
            "Text(if (pairedButOff) OverviewCopy.PAIRED_BUT_OFF else OverviewCopy.NOT_PAIRED)",
            "OverviewCopy.SAVED_LOGINS",
            // The saved-logins row switches to the Vault tab.
            "Secondary(OverviewCopy.SAVED_LOGINS, onClick = openVault)",
            "val openVault = { tab = \"Vault\" }",
            "\"Kept from the agent\" to blockedSummary",
            ".totals(range)",
            // A pairing started from the unpaired Overview reports back there (review WR-03).
            "val status = ConsentCopy.pairingStatus(pairingStatus, pairFailed)",
        )) assertTrue(expression, panel.contains(expression))
        val unpaired = panel.substringAfter("OverviewCopy.NOT_PAIRED)").substringBefore("\n        }\n")
        assertTrue(unpaired.contains("ConsentCopy.pairingStatus(pairingStatus, pairFailed)"))
        assertTrue(unpaired.contains("if (status.isNotBlank()) Text(status)"))
        assertFalse(panel.contains("remember { UsageMeter.install("))
        // Not a snapshot that only a resume refreshes.
        assertFalse(panel.contains("{ serviceOn = "))
        for (gone in listOf("\"Agent controls\"", "\"Phone vault\"", "\"App access\"", "\"Vol − ×3\"", "StopButton")) {
            assertFalse(gone, panel.contains(gone))
        }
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
        val panel = repoFile("$shell/ControlPanel.kt")
        val sessions = panel.substringAfter("private fun Sessions(watch: (String) -> Unit) {").substringBefore("\n}\n")
        assertTrue(sessions.contains("val service = PhoneAccessibilityService.activeState.collectAsState().value"))
        assertTrue(sessions.contains("service?.sessionRows().orEmpty()"))
        val off = sessions.indexOf("if (service == null) {")
        assertTrue(off >= 0)
        assertTrue(sessions.indexOf("Panel { Text(SESSIONS_NEED_SERVICE) }") > off)
        // Before the empty list's line, which is only true with the service there to list them.
        assertTrue(off < sessions.indexOf("No recorded sessions yet."))
    }

    @Test
    fun theUsageFiguresShrinkToFitRatherThanEndInAnEllipsis() {
        // Review WR-07: the figure is the content. It shrinks from 24 sp, or 16 sp in the breakdown row, to 10 sp.
        val panel = repoFile("$shell/ControlPanel.kt")
        val metric = panel.substringAfter("private fun Metric(").substringBefore("\n}\n")
        assertTrue(metric.contains("autoSize = TextAutoSize.StepBased(minFontSize = metricMinSize, maxFontSize = if (small) 16.sp else 24.sp)"))
        assertTrue(panel.contains("private val metricMinSize = 10.sp"))
        // With autoSize the size comes from it alone; a fixed fontSize on the value would be ignored.
        assertFalse(metric.contains("Text(value, fontSize"))
    }

    @Test
    fun theTotalsAndTheBindingMoveWithTheClockWhileThePanelStaysOpen() {
        // Review IN-03: Today rolls over at midnight and the binding counts down without a write or a resume.
        val panel = repoFile("$shell/ControlPanel.kt")
        val tick = panel.substringAfter("val now by produceState(System.currentTimeMillis()) {").substringBefore("\n    }\n")
        assertTrue(tick.contains("while (true) {"))
        assertTrue(tick.contains("delay(60_000L)"))
        assertTrue(tick.contains("value = System.currentTimeMillis()"))
        assertTrue(panel.contains("val totals = remember(changes, range, now) { meter.totals(range) }"))
        assertTrue(panel.contains("OverviewCopy.bindingValue(expiresAt, hasSecret, now)"))
        // One clock for the panel: no other read of the time in composition.
        assertEquals(2, Regex("System\\.currentTimeMillis\\(\\)").findAll(panel.substringBefore("private fun Sessions(")).count())
    }

    @Test
    fun everyUnpairLandsOnThePairingPageAndTheSettingsTabSitsInThePanel() {
        // Quick task 261216-hhy, answer 12 and amendment 16.
        val consent = repoFile("$shell/ConsentActivity.kt")
        val shellBody = consent.substringAfter("private fun Shell() {").substringBefore("\n    }\n")
        // A panel opened before pairing is let go once the phone binds.
        assertTrue(shellBody.contains("LaunchedEffect(bound) { if (bound) panel = false }"))
        // Each Unpair lets go of the panel too, even after a Rules request while bound, and with FSB off.
        assertTrue(shellBody.contains("val unpairs by HandsetState.unpairs.collectAsState()"))
        assertTrue(shellBody.contains("var unpairsSeen by rememberSaveable { mutableStateOf(HandsetState.unpairs.value) }"))
        val effect = shellBody.substringAfter("LaunchedEffect(unpairs) {").substringBefore("\n        }\n")
        val route = effect.indexOf("if (unpairs > unpairsSeen) panel = false")
        assertTrue(route >= 0)
        // Taken in every time, so a counter that started again with a new process does not route.
        assertTrue(effect.indexOf("unpairsSeen = unpairs") > route)
        assertFalse(effect.contains("if (unpairs > unpairsSeen) {"))
        // After the Rules request's effect, which it may undo, and before the routing it feeds.
        assertTrue(shellBody.indexOf("LaunchedEffect(rulesRequest)") < shellBody.indexOf("LaunchedEffect(bound)"))
        assertTrue(shellBody.indexOf("LaunchedEffect(unpairs)") < shellBody.indexOf("when (shellScreen("))
        // Shell() keeps no parameters.
        assertTrue(consent.contains("private fun Shell() {"))

        val panel = repoFile("$shell/ControlPanel.kt")
        // One draft for the Settings tab, under the unchanged Save bar.
        assertTrue(panel.contains("val saved = savedSettings()"))
        assertTrue(panel.contains("var draft by remember(saved) { mutableStateOf(saved) }"))
        assertTrue(panel.contains("                    else -> {\n                        SettingsTab(draft, binding, now) { draft = it }\n                    }\n"))
        assertTrue(panel.contains("if (draft != saved)"))
        assertTrue(panel.contains("draft.save(context); Toast.makeText(context, \"Settings saved\", Toast.LENGTH_SHORT).show()"))
        // The Overview: Disconnected and Reconnect while a drop waits for the owner.
        val overview = panel.substringAfter("private fun Overview(").substringBefore("\n}\n")
        assertTrue(overview.contains("val waiting by HandsetState.waiting.collectAsState()"))
        assertTrue(overview.contains("if (reconnecting && waiting) OverviewCopy.DISCONNECTED else"))
        assertTrue(overview.contains("if (reconnecting && waiting) Primary(OverviewCopy.RECONNECT) { PhoneAccessibilityService.active?.reconnectNow() }"))
        // The Kill Switch caption names the volume chord only while it is held.
        val button = panel.substringAfter("fun KillSwitchButton(").substringBefore("\n}\n")
        assertTrue(button.contains("if (phoneSettings().volumeKill) OverviewCopy.KILL_SWITCH_CAPTION else OverviewCopy.KILL_SWITCH_CAPTION_NO_CHORD"))
        // The Settings tab's link went with the move; the Rules tab's pending card keeps its own.
        assertEquals(1, Regex("Enable agent notifications").findAll(panel).count())
        assertTrue(panel.substringAfter("private fun PendingCard(").contains("Enable agent notifications"))
        assertTrue(panel.contains("internal fun Toggle(label: String, checked: Boolean, change: (Boolean) -> Unit)"))
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
