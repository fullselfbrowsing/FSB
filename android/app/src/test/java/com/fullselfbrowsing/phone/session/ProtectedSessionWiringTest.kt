package com.fullselfbrowsing.phone.session

import android.view.WindowManager
import com.fullselfbrowsing.phone.shell.NoticeCopy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-j18, Task 2: how the protected session is wired into the service, the gesture sink, the bridge,
 * the captures, the recorder and the Overview, read from the sources as the other wiring tests do. The session's own
 * behaviour is ProtectedSessionControllerTest's.
 */
class ProtectedSessionWiringTest {
    private val service by lazy { main("PhoneAccessibilityService.kt") }
    private val adapter by lazy { main("session/AndroidProtectedSession.kt") }
    private val layer by lazy { main("session/TouchToLockLayer.kt") }
    private val wake by lazy { main("session/WakeActivity.kt") }

    // Row "Settings disabled": with waking off, a call on a locked phone is refused, and the agent and its pairing stay
    // (quick task 261223-30e). Until then a lock stopped the agent, revoked the pairing and turned FSB off.

    @Test
    fun withWakingOffALockRefusesTheCallAndStopsNothing() {
        assertTrue(body("private fun lockedOut(").contains("if (!locked() || protectedSession.enabled) return null"))
        assertTrue(between(service, "val bridge: BridgeClient by lazy {", "\n    val executor: ActionExecutor by lazy {")
            .contains("client.lockedOut = ::lockedOut"))
        // Quick task 261223-4ut: waking on or off, the guard asks for the keyguard itself.
        assertTrue(service.contains("client.keyguardUp = ::locked\n"))
        assertTrue(body("private fun actionContext(").contains("locked = lockedOut() != null,"))
        val environment = between(service, "environment = {", "windowPackage = ::packageForWindow")
        assertTrue(environment.contains("ActionEnvironment("))
        assertTrue(environment.contains("locked = lockedOut() != null,"))
        val observation = body("private fun dispatchObservation(")
        assertTrue(observation.contains("lockedOut()?.let { return HandleResult(false, \"locked\", ResultWords.fieldsOf(it)) }"))
        assertEquals("only a lost pairing stops it here", listOf("KillSwitch.LOST"),
            Regex("""stopAgent\(([^)]*)\)""").findAll(observation).map { it.groupValues[1] }.toList())
        // With waking on, the observation answers phone_asleep first.
        assertTrue(
            observation.indexOf("if (locked() && protectedSession.enabled) return HandleResult(false, ProtectedSessionController.PHONE_ASLEEP)") in
                0 until observation.indexOf("lockedOut()?.let"),
        )
        // Nothing stops the agent for a lock any more. The two stops a refusal still makes, and the stop itself, are as they were.
        assertFalse(service.contains("KillSwitch.LOCKED"))
        assertTrue(service.contains("if (code == \"pairing_lost\" || code == \"advanced_protection\") {"))
        assertTrue(body("internal fun stopAgent(").contains("KillSwitch.revoke(filesDir) {\n"))
        assertTrue(body("internal fun stopAgent(").contains("else disableSelf()"))
        val supervisor = main("safety/SafetySupervisor.kt")
        assertEquals(2, Regex("""return Decision\.refuse\("locked"\)""").findAll(supervisor).count())
        assertEquals(2, Regex("""locked = lockedOut\(\) != null,""").findAll(service).count())
        assertFalse(service.contains("locked = locked(),"))
        // list_tabs answers phone_asleep with the switch on, and its own refusal otherwise.
        val tabs = body("private fun listAppWindows(")
        assertTrue(
            tabs.indexOf("if (locked() && protectedSession.enabled) return HandleResult(false, ProtectedSessionController.PHONE_ASLEEP)") in
                0 until tabs.indexOf("if (recordingBlocked(ownUi = ownUiHolds())) return HandleResult(false, \"observation_unavailable\")"),
        )
    }

    @Test
    fun stopAgentLocksOnceAndKeepsItsOrder() {
        val stop = body("internal fun stopAgent(")
        val cancel = stop.indexOf("gestureSink.cancelInFlight()")
        val lock = stop.indexOf("if (protectedSessionLazy.isInitialized()) protectedSession.stop()")
        val halt = stop.indexOf("stills.halt()")
        assertTrue(cancel >= 0 && lock > cancel && halt > lock)
        assertEquals(1, Regex("""protectedSession\.stop\(\)""").findAll(stop).count())
        // The pins of SessionJournalTest, SessionRecordingTest and IndicatorTest.
        assertTrue(halt < stop.indexOf("bridge.shutDown(PairingEnd.ofStop(reason))"))
        assertTrue(stop.indexOf("bridge.shutDown(PairingEnd.ofStop(reason))") < stop.indexOf("closeSession()"))
        assertTrue(stop.indexOf("synchronized(notificationLock) { supervisor.selfDisabled = true }") < stop.indexOf("stopForeground(STOP_FOREGROUND_REMOVE)"))
        assertTrue(stop.indexOf("KillSwitch.revoke(filesDir) {") in 0 until stop.indexOf("stopForeground(STOP_FOREGROUND_REMOVE)"))
        // Quick task 261222-me6: turning itself off takes the layer down at once, so with one up it waits for the dark. With
        // none it does not wait, and the wait has an end, so a stop always turns FSB off.
        assertTrue(stop.contains("if (protectedSessionLazy.isInitialized()) protectedSession.whenDark(::disableSelf) else disableSelf()"))
        assertTrue(adapter.contains("fun whenDark(then: () -> Unit) = if (layer.shown) untilDark(then) else then()"))
        assertTrue(between(adapter, "private fun untilDark(", "\n    }\n")
            .contains("if (layer.shown && displayOn() && SystemClock.uptimeMillis() < deadline) main.postDelayed(this, DARK_POLL_MS) else then()"))
        // The stop's lock is asked for on the stopping thread, before FSB turns itself off: a post would come too late.
        val requestLock = between(adapter, "override fun requestLock() {", "\n            }\n")
        assertTrue(requestLock.contains("service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN)"))
        assertFalse(requestLock.contains("main.post"))
    }

    // The bridge.

    @Test
    fun theBridgeHooksAreSetInTheBridgeLazy() {
        val lazy = between(service, "val bridge: BridgeClient by lazy {", "\n    val executor: ActionExecutor by lazy {")
        assertTrue(lazy.contains("client.callFilter = { raw, type, generation, arrivedAt -> protectedSession.before(raw, type, generation, arrivedAt) }"))
        assertTrue(lazy.contains("client.resultFilter = { id, result -> protectedSession.after(id, result) }"))
        val opened = between(lazy, "client.onAuthSocketOpened = {", "\n            }\n")
        assertTrue(opened.trimEnd().endsWith("protectedSession.authSocketOpened()"))
        val dropped = between(lazy, "client.onDisconnected = {", "\n            }\n")
        assertTrue(dropped.trimEnd().endsWith("protectedSession.connectionLost()"))
        // The session's own answers skip the result filter, and its replays and frames go through the bridge.
        assertTrue(adapter.contains("service.bridge.sendResult(id, result, generation, filtered = false)"))
        assertTrue(adapter.contains("service.bridge.replay(call.raw, call.generation, call.arrivedAt, wanted = wanted)"))
        // A call run again on a phone the owner unlocked is any other call: the session is asked about it, and it is not.
        assertTrue(between(adapter, "override fun rerun(call: HeldCall) {", "\n            }\n")
            .contains("service.bridge.replay(call.raw, call.generation, call.arrivedAt, filtered = true)"))
        assertTrue(adapter.contains("service.bridge.sendFrame(json)"))
        assertTrue(adapter.contains("service.bridge.serializeRequest { service.refs.clear() }"))
    }

    @Test
    fun recoveryRunsBeforeTheFirstDial() {
        val connected = between(service, "override fun onServiceConnected() {", "\n    }\n")
        val thread = connected.indexOf("observationThread.start()")
        val recover = connected.indexOf("protectedSession.recover(TokenStore(filesDir).let { it.readDeviceId() != null && it.readSecret() != null })")
        val probe = connected.indexOf("AdvancedProtectionProbe.enabled(")
        val dial = connected.indexOf("client.openAuth(id, secret)")
        assertTrue(thread >= 0 && recover > thread && probe > recover && dial > probe)
        assertEquals(1, Regex("""protectedSession\.recover\(""").findAll(service).count())
        // Review A-IN-06: a binding this build does not dial is gone before the recovery asks whether one is left.
        val forget = connected.indexOf("TokenStore(filesDir).forgetDisallowed()")
        assertTrue(forget in thread until recover)
        assertEquals(1, Regex("""forgetDisallowed\(\)""").findAll(service).count())
    }

    // Gestures, approvals and touches.

    @Test
    fun gesturesAskTheSessionFirst() {
        val sink = main("act/PlatformGestureSink.kt")
        assertTrue(sink.contains("var beforeGesture: () -> Boolean = { true }"))
        val dispatch = between(sink, "fun dispatch(gesture: GestureDescription", "\n    }\n")
        val asked = dispatch.indexOf("if (!mayGesture()) return false")
        assertTrue(sink.contains("private fun mayGesture(): Boolean = beforeGesture().also { if (!it) refused = true }"))
        assertTrue(asked >= 0 && asked < dispatch.indexOf("hold(gesture, durationMs)"))
        assertTrue(dispatch.indexOf("if (surfaceProtected() ||") in 0 until asked)
        assertTrue(service.contains("platformSink.beforeGesture = { !protectedSession.gestureRefused() }"))
        // Quick task 261221-5vr: a gesture is refused and nothing raises gesture_required any more.
        for (file in repoFile("android/app/src/main/java").walkTopDown().filter { it.extension == "kt" && it.name != "SessionEnd.kt" }) {
            val code = file.readLines().filterNot { it.trimStart().startsWith("*") }
            assertFalse(file.name, code.any { it.contains("GESTURE_REQUIRED") })
        }
        // Leaving meets every check but the control panel's.
        val leave = between(service, "platformSink.leaveProtected = {", "\n        }\n")
        for (check in listOf("supervisor.selfDisabled || ownUiHolds()", "protectedSession.screenUnsafe()", "|| lockHolds()")) {
            assertTrue(check, leave.contains(check))
        }
        val surface = between(service, "platformSink.surfaceProtected = {", "\n        }\n")
        assertTrue(surface.contains("supervisor.selfDisabled || deviceUiVisible()"))
        assertTrue(surface.contains("protectedSession.screenUnsafe()"))
        // RESEARCH Finding 1's safety net: nothing acts on a locked screen, nor on a dark one FSB may wake.
        assertTrue(surface.contains("|| lockHolds()"))
        assertTrue(service.contains("private fun lockHolds(): Boolean = locked() || (asleepOrLocked() && protectedSession.enabled)"))
        // A power manager that cannot be read counts as asleep, the safe side (plan check W-D).
        assertTrue(service.contains("private fun asleepOrLocked(): Boolean = locked() || getSystemService(PowerManager::class.java)?.isInteractive != true"))
        // Node actions and scrolls read the same check.
        assertTrue(service.contains("platformSink.performOn = { ref, action -> !platformSink.surfaceProtected() && liveTree.perform(ref, action) }"))
    }

    @Test
    fun approvalLocksBeforeAnyGate() {
        val gate = body("private fun showGate(")
        val locked = gate.indexOf("if (protectedSession.approvalRequired()) { pendingAction = null; supervisor.gate.cancel(); return }")
        val visible = gate.indexOf("gateVisible = true")
        val shown = gate.indexOf("startActivity(intent)")
        assertTrue(locked >= 0 && visible > locked && shown > visible)
        assertTrue(locked < gate.indexOf("if (gateVisible) return"))
        // The held call is forgotten before the gate is cancelled, so the cancel sends no decline for it.
        assertTrue(gate.indexOf("pendingAction = null") < gate.indexOf("supervisor.gate.cancel()"))
    }

    @Test
    fun pauseOnTouchIsUnchangedOutsideASession() {
        val event = between(service, "override fun onAccessibilityEvent(event: AccessibilityEvent?) {", "if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {")
        assertTrue(event.contains("if (type == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START && !protectedSession.active) {"))
        assertTrue(event.contains("if (!tabPrompt && !localApproval && !onPill) {"))
        assertTrue(event.contains("PhoneEventWiring.onAccessibilityEvent(type, gestureSink, pauseLatch)"))
        // OQ1: an interruption never trips the pause latch, so the triggers stop watching through the session instead
        // (review A-IN-01): nothing observes the screen while it wakes, relocks or is interrupted.
        val observe = between(service, "private fun canObserveScreen(): Boolean =", "\n\n")
        assertTrue(observe.trimEnd().endsWith("&& !locked() && !protectedSession.screenUnsafe()"))
        for ((name, source) in listOf("TouchToLockLayer.kt" to layer, "AndroidProtectedSession.kt" to adapter)) {
            assertFalse(name, source.contains("pauseLatch"))
            assertFalse(name, source.contains("PauseLatch"))
        }
    }

    // The layer and the wake screen.

    @Test
    fun theLayerIsTouchableFullScreenAndInOverlayTokens() {
        assertEquals(WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, TouchToLockLayer.TYPE)
        val flags = TouchToLockLayer.FLAGS
        for (flag in listOf(
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
        )) {
            assertEquals(flag, flags and flag)
        }
        assertEquals(0, flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
        assertEquals("Agent working · Touch to lock", NoticeCopy.TOUCH_TO_LOCK)
        assertTrue(layer.contains("WindowManager.LayoutParams.MATCH_PARENT,\n        WindowManager.LayoutParams.MATCH_PARENT,"))
        assertTrue(layer.contains("PixelFormat.TRANSLUCENT"))
        // The design's own overlay colours, never the product accent (decision 0003).
        val drawn = listOf(layer, main("session/LockFrameViews.kt"), main("session/PrivacyPainter.kt"), main("session/PrivacyPixels.kt"))
        for (source in drawn) {
            assertFalse(source.contains("productAccent"))
            assertFalse(source.lowercase().contains("ff6b35"))
        }
        // A touch is its kind only, never its place.
        assertTrue(layer.contains("if (event.actionMasked == MotionEvent.ACTION_DOWN) touched()"))
        for (coordinate in listOf(".rawX", ".rawY", "getX(", "getY(", "event.x", "event.y", "getRaw")) {
            assertFalse(coordinate, drawn.any { it.contains(coordinate) })
        }
        assertFalse("no other view of the layer takes a touch", drawn.drop(1).any { it.contains("onTouchEvent") || it.contains("MotionEvent") })
        // A layer taken down by anything but hide() is lost; hide() clears shown before it removes the view.
        assertTrue(layer.contains("if (shown && root === v) lost()"))
        val hide = between(layer, "fun hide() {", "\n    }\n")
        assertTrue(hide.indexOf("shown = false") in 0 until hide.indexOf("removeView(view)"))
        // The adapter's callbacks: a touch and a lost layer each lock.
        assertTrue(adapter.contains("touched = { interrupt(Reason.UNEXPECTED_TOUCH) },"))
        assertTrue(adapter.contains("lost = { interrupt(Reason.PROTECTION_UNAVAILABLE) },"))
        assertTrue(adapter.contains("ContextCompat.registerReceiver(service, screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)"))
        // Review A-WR-03: the controller decides, with the screen read again, never the broadcast alone. So does the
        // overlay, which leaves with the screen (quick task 261223-jov).
        val receiver = between(adapter, "override fun onReceive(context: Context?, intent: Intent?) {", "\n        }\n")
        val lines = receiver.lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }
        assertEquals(listOf("controller.screenOff()", "if (power?.isInteractive == false) service.screenWentOff()"), lines)
        // With the overlay goes the voice autopilot (Phase 14, D-07).
        val dark = between(service, "internal fun screenWentOff() {", "\n    }\n")
        assertTrue(dark.contains("badge.rest()") && dark.contains("voice.cut()"))
        assertFalse(adapter.contains("interrupt(Reason.SCREEN_OFF)"))
        assertTrue(adapter.contains("GLOBAL_ACTION_LOCK_SCREEN"))
    }

    @Test
    fun theWakeScreenShowsOverTheLockAndAsksForTheUnlock() {
        assertTrue(wake.contains("setShowWhenLocked(true)"))
        assertTrue(wake.contains("setTurnScreenOn(true)"))
        assertTrue(wake.contains("requestDismissKeyguard("))
        // Stock Android 15 drops the first request, so it is made again: a few times, only over a locked phone, only while
        // this screen has the focus (a PIN screen that is up holds it), and never after the screen left.
        val ask = between(wake, "private fun ask() {", "\n    }\n")
        assertTrue(ask.contains("if (!wanted || isFinishing || !keyguard.isKeyguardLocked) return"))
        assertTrue(ask.contains("if (asks == 0 || hasWindowFocus()) {"))
        assertTrue(ask.contains("if (asks < ASKS) window.decorView.postDelayed(askAgain, ASK_AGAIN_MS)"))
        assertTrue(between(wake, "override fun onPause() {", "\n    }\n").contains("removeCallbacks(askAgain)"))
        assertFalse(wake.contains("setContent"))
        assertFalse(wake.contains("setContentView"))
        // Quick task 261222-me6: solid with the privacy screen on, before the keyguard can go and show the app under it.
        val solid = between(wake, "override fun onCreate(", "\n    }\n")
        assertTrue(solid.contains("if (PhoneSettings.read(this).coversApp) {"))
        // Opaque to Android too: over a see-through screen it draws the app, and fades both in as the keyguard goes.
        assertTrue(solid.contains("setTranslucent(false)"))
        assertTrue(solid.contains("window.setBackgroundDrawable(ColorDrawable(PixelsView.GROUND))"))
        val manifest = file("android/app/src/main/AndroidManifest.xml")
        val element = between(manifest, "android:name=\"com.fullselfbrowsing.phone.session.WakeActivity\"", "/>")
        assertTrue(element.contains("android:theme=\"@android:style/Theme.Translucent.NoTitleBar\""))
        assertTrue(element.contains("android:taskAffinity=\"com.fullselfbrowsing.phone.wake\""))
        assertTrue(element.contains("android:excludeFromRecents=\"true\""))
        assertTrue(element.contains("android:exported=\"false\""))
        assertFalse(element.contains("screenOrientation"))
        assertTrue(adapter.contains("Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION"))
        // No wake lock, no keyguard listener, no permission to turn the screen on.
        val needles = listOf("new" + "WakeLock", "ACQUIRE_" + "CAUSES_WAKEUP", "addKeyguard" + "LockedStateListener", "WAKE_" + "LOCK", "TURN_SCREEN_" + "ON")
        val sources = repoFile("android/app/src/main/java").walk().filter { it.isFile && it.extension == "kt" }
        for (source in sources) {
            val text = source.readText()
            for (needle in needles) assertFalse("${source.name}: $needle", text.contains(needle))
        }
        for (needle in needles) assertFalse("AndroidManifest.xml: $needle", manifest.contains(needle))
    }

    @Test
    fun aFinishedWakeScreenStopsCountingAtOnce() {
        // Plan check W-F: Android may take seconds to destroy a finished screen, and until then the agent would be
        // refused. It stops counting when FSB asks it to finish, and when it pauses to finish.
        val finish = between(wake, "fun finishIfShowing() {", "\n        }\n")
        assertTrue(finish.contains("showing = false"))
        assertTrue(finish.indexOf("showing = false") < finish.indexOf("activity.finish()"))
        val pause = between(wake, "override fun onPause() {", "\n    }\n")
        assertTrue(pause.contains("if (isFinishing && current?.get() === this) showing = false"))
        // A screen that starts after the session finished it ends at once.
        assertTrue(finish.contains("wanted = false"))
        assertTrue(between(wake, "override fun onCreate(", "\n    }\n").contains("if (!wanted) {"))
        val start = between(adapter, "override fun startWake() {", "\n            }\n")
        assertTrue(start.indexOf("WakeActivity.wanted = true") in 0 until start.indexOf("main.post {"))
        // The replay waits for FSB's own window to leave the front, as an approved action does.
        val replay = between(adapter, "override fun replay(call: HeldCall, wanted: () -> Boolean) {", "\n            }\n")
        assertTrue(replay.indexOf("leaveFront(wanted)") in 0 until replay.indexOf("service.bridge.replay("))
        val rerun = between(adapter, "override fun rerun(call: HeldCall) {", "\n            }\n")
        assertTrue(rerun.indexOf("leaveFront { true }") in 0 until rerun.indexOf("service.bridge.replay("))
        val leaving = between(adapter, "private fun leaveFront(wanted: () -> Boolean) {", "\n            }\n")
        assertTrue(leaving.contains("while (wanted() && (ownScreenShowing || ownWindowInFront())"))
        assertTrue(leaving.contains("HeldStart.FOREGROUND_WAIT_MS"))
        // The JVM's copy of the companion: finishing with no screen up only clears the flags.
        WakeActivity.wanted = true
        WakeActivity.finishIfShowing()
        assertFalse(WakeActivity.wanted)
        assertFalse(WakeActivity.showing)
    }

    // Recording, captures and snapshots.

    @Test
    fun ownScreensRefuseCapturesGesturesAndRecording() {
        val visible = between(service, "private fun deviceUiVisible(): Boolean =", "\n\n")
        assertTrue(visible.contains("|| protectedSession.ownScreenShowing"))
        assertTrue(adapter.contains("val ownScreenShowing: Boolean get() = WakeActivity.showing\n"))
        val still = body("private fun stillRefusal(")
        assertTrue(still.contains("if (locked()) return RecordingTimeline.LOCKED\n        if (protectedSession.recordingBlocked) return RecordingTimeline.LOCKED\n"))
    }

    @Test
    fun theLayerIsInNoScreenshotEvenWithOverlays() {
        assertEquals(2, Regex(Regex.escape("val request = protectedSession.quietly(asked)")).findAll(service).count())
        val sink = between(service, "perception.captureSink = { overlays, part ->", "perception.sheetVisible")
        assertTrue(sink.contains("badge.quietly(request)"))
        assertTrue(sink.contains("protectedSession.layerQuietly(asked)"))
        assertTrue(sink.contains("ScreenshotGrab.grab(this, if (overlays) layerOnly else quiet, ::captureMask, PhoneSettings.read(this).screenshotPx, part, underOverlay(kept = overlays))"))
        assertFalse(service.contains("if (overlays) null else quiet"))
        // Review A-IN-08: with the switch off and no layer up, an overlays-kept screenshot takes today's path, with
        // no quiet step at all; on, or with a layer still up, it clears the layer.
        assertTrue(sink.contains("val layerOnly: (((resume: () -> Unit) -> Unit) -> Unit)? = if (protectedSession.enabled || protectedSession.layerShown) {"))
        assertTrue(sink.contains("{ asked -> mainExecutor.execute { protectedSession.layerQuietly(asked) } }\n                } else null"))
        assertTrue(adapter.contains("val layerShown: Boolean get() = layer.shown"))
        assertTrue(service.contains("ScreenshotGrab.still(this, { asked -> val request = protectedSession.quietly(asked); mainExecutor.execute { badge.quietly(request) } }, taken, ::captureMask,"))
        // The layer clears its drawing and keeps its window, so a touch during a grab is still caught.
        val quiet = between(layer, "fun quietly(capture: (resume: () -> Unit) -> Unit) {", "\n    private fun params(")
        assertTrue(quiet.contains("view.alpha = 0f"))
        assertFalse(quiet.contains("removeView"))
        assertTrue(quiet.contains("registerFrameCommitCallback"))
        // Composed in the adapter: the layer's resume and the badge's both run, and the overlays-kept path leaves the badge.
        assertTrue(adapter.contains("else layer.quietly { layerResume -> asked { layerResume(); resume() } }"))
        val layerOnly = between(adapter, "fun layerQuietly(", "\n    }\n")
        assertTrue(layerOnly.contains("if (layer.shown) layer.quietly(asked) else asked {}"))
        assertFalse(layerOnly.contains("badge"))
    }

    @Test
    fun nothingClearsThePrivacyScreen() {
        // Quick task 261222-me6: a screenshot behind the cover comes from the app's own windows, and the cover stays.
        val quiet = between(layer, "fun quietly(capture: (resume: () -> Unit) -> Unit) {", "\n    private fun params(")
        assertTrue(quiet.trimStart().startsWith("val view = root?.takeIf { shown && !covers && it.isAttachedToWindow }"))
        assertTrue(service.contains("else -> Behind(way == PictureWay.COVERED, ::screenBounds, ::windowParts, ::windowsUnder)"))
        assertEquals(2, Regex(", underOverlay\\((kept = overlays)?\\)\\)").findAll(service).count())
        assertTrue(service.contains("ResultWords.COVERED.takeIf { protectedSession.covering && Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE }"))
        // An app that is not Auto is not even asked for its picture.
        assertTrue(service.contains("private fun windowParts(): List<WindowPart> = listedWindows().also(::follow).filter { AppAccess.answer(it.app) == null }"))
        assertTrue(service.contains("windowTrail.under(listedWindows().filter(::isAppWindow)).takeLastWhile { AppAccess.answer(it.app) == null }"))
        // A window behind a menu is remembered under the cover and while FSB watches the screen anyway, so also from before
        // the agent began (quick task 261224-3ps). One that cannot be drawn hides the rest.
        assertTrue(service.contains("private val followWindows = Runnable { if (followsWindows()) follow(listedWindows()) }"))
        assertTrue(service.contains("Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && (protectedSession.covering || canObserveScreen())"))
        val grab = main("act/ScreenshotGrab.kt")
        val behind = between(grab, "private fun sendBehind(", "\n    }\n")
        assertTrue(behind.contains("if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || screen == null || parts.none { it.needed }) {"))
        assertFalse(behind.contains("takeScreenshot("))
        assertTrue(behind.contains("val seen = under.zip(below).takeLastWhile { it.second.picture != null }"))
        // The cover is black and lets nothing through, so nothing under it needs a blur (quick task 261223-32z).
        assertEquals(0xff000000.toInt(), PixelsView.GROUND)
        assertTrue(layer.contains("view.setBackgroundColor(if (cover) PixelsView.GROUND else Color.TRANSPARENT)"))
        for (gone in listOf("BLUR_BEHIND", "blurBehindRadius", "CrossWindowBlur")) assertFalse(gone, layer.contains(gone))
        // Its pixels move at the display's own rate: the view asks on Android 15 and later, the window before that.
        val pixels = main("session/PrivacyPainter.kt")
        assertTrue(between(pixels, "override fun onAttachedToWindow() {", "\n    }\n").contains("FullRate.ask(this)"))
        assertFalse(pixels.contains("requestedFrameRate"))
        val older = between(layer, "if (cover && Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM && ValueAnimator.areAnimatorsEnabled()) {", "}")
        assertTrue(older.contains("preferredRefreshRate = FullRate.of("))
        // The tab asks only while it opens or closes. Its clock ticks for as long as the agent works.
        val tab = main("session/LockFrameViews.kt")
        assertTrue(tab.contains("FullRate.ask(this)\n            growing.run()"))
        assertEquals(1, Regex("FullRate\\.leave\\(").findAll(tab).count())
        // Android takes every overlay off the screen while it turns, so the screen does not turn under the cover.
        assertTrue(layer.contains("if (cover) screenOrientation = ActivityInfo.SCREEN_ORIENTATION_LOCKED"))
    }

    @Test
    fun aPictureDoesNotBlinkTheOverlay() {
        // Quick task 261224-3ps: on the S24 the pill, the glow and the line went off for each of 12 taps in a row, once
        // for each recorded still. With one of them up, a picture now comes from the windows under it.
        assertTrue(service.contains("WindowParts.way(Build.VERSION.SDK_INT, protectedSession.covering, protectedSession.layerShown, badge.inView, kept)"))
        val badge = main("indicator/OverlayBadge.kt")
        assertTrue(badge.contains("internal val inView: Boolean get() = pill?.up == true || voiceUp || glow?.visibility == View.VISIBLE"))
        val grab = main("act/ScreenshotGrab.kt")
        // The agent must have its picture, so it falls back to clearing the overlay, but never the privacy screen.
        val agents = between(grab, "internal fun grab(", "\n    }\n")
        assertTrue(agents.contains("if (shot.bitmap != null || under == null || under.cover) break\n                windows = null"))
        // A still never does: without a picture from the windows it is skipped, and the next one catches up.
        val still = between(grab, "internal fun still(", "\n    }\n")
        assertTrue(still.contains("if (shot.bitmap == null && behind != null && !behind.cover) return StillResult.Skipped"))
        assertTrue(still.indexOf("if (behind != null) {") in 0 until still.indexOf("} else quietly { resume ->"))
        assertEquals(1, Regex("quietly \\{").findAll(still).count())
        // Only a window Android calls secure is black in its place. One that failed is not drawn over.
        assertTrue(grab.contains("Taken(null, secure = errorCode == AccessibilityService.ERROR_TAKE_SCREENSHOT_SECURE_WINDOW)"))
        assertTrue(grab.contains("if (tooSoon || !WindowParts.whole(parts, taken, behind.cover)) {"))
    }

    @Test
    fun aHungWindowCostsAPictureItsPlaceAndNotThePicture() {
        // Every round is bounded, and both end inside what the picture is waited for.
        val grab = main("act/ScreenshotGrab.kt")
        val wait = { name: String -> Regex("private const val $name = ([0-9_]+)L").find(grab)!!.groupValues[1].replace("_", "").toLong() }
        assertTrue(grab.contains("WindowShots(parts, PARTS_WAIT_MS)"))
        assertTrue(grab.contains("WindowShots(under, UNDER_WAIT_MS)"))
        assertTrue(grab.contains("latch.await(3, TimeUnit.SECONDS)"))
        assertTrue(wait("PARTS_WAIT_MS") + wait("UNDER_WAIT_MS") <= 2_500L)
    }

    @Test
    fun theLayerWaitsForTheDarkAndTakesThePillsPlaceWhileItIsUp() {
        val show = between(adapter, "override fun showLayer(): Boolean {", "\n            }\n")
        assertTrue(show.contains("val cover = PhoneSettings.read(service).coversApp"))
        assertTrue(show.contains("turns.incrementAndGet()"))
        assertTrue(show.contains("if (up.get()) service.badge.lock(layer)"))
        // A hide that still waits for the dark gives way to a session that began meanwhile.
        val hide = between(adapter, "override fun hideLayer() {", "\n            }\n")
        assertTrue(hide.contains("val turn = turns.incrementAndGet()"))
        assertTrue(hide.contains("untilDark { if (turns.get() == turn) takeDown() }"))
        val down = between(adapter, "private fun takeDown() {", "\n    }\n")
        assertTrue(down.indexOf("layer.hide()") in 0 until down.indexOf("service.badge.lock(null)"))
        val badge = main("indicator/OverlayBadge.kt")
        assertTrue(badge.contains("drawn.apply(view, view.pill && !suppressed && face == null && voicePill == null && !spoken, "))
        // The voice autopilot's calls have its own pill, and after a lock there is none for what it reports at the end.
        assertTrue(badge.contains("spoken = byVoice()"))
        assertTrue(badge.contains("finish(outcome: VisualSession.Result, text: String = \"\") = called {"))
        assertTrue(badge.contains("val glow = if (face == null) view.glow else VisualSession.Glow.THINKING.takeUnless { face.covers }"))
        assertTrue(badge.contains("if (face?.covers == true) face.mark(target.bounds) else surface.showBox("))
        assertTrue(badge.contains("if (face?.covers == true) face.tap(x, y) else surface.ripple("))
    }

    @Test
    fun theOverlayIsGoneFromTheMomentASessionEnds() {
        // Quick task 261223-jov: an interruption locked the phone and only hid the pill and the glow, so an unlock within
        // their minute brought both back over an agent that was paused. Every end takes the layer down, a lock that was
        // not confirmed included, and the overlay rests before the pill gets its place back.
        val down = between(adapter, "private fun takeDown() {", "\n    }\n")
        assertTrue(down.indexOf("service.badge.rest()") in 0 until down.indexOf("service.badge.lock(null)"))
        assertTrue(main("indicator/OverlayBadge.kt").contains("internal fun rest() = change { session.rest() }"))
        // The session is told, not the pause latch: only Resume agent ends an interruption.
        assertFalse(adapter.contains("setPaused("))
    }

    @Test
    fun whatTheLockScreenHidStaysAwayAfterTheUnlock() {
        // Quick task 261223-jov: switched off and on again within half a second, a phone is locked, but Android says that
        // the screen went off only once it is on, so the receiver leaves the overlay. The window event that hides it on
        // the lock screen sends it away as well. So it does for a lock that keeps the screen on, as Lockdown does.
        val event = between(service, "if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {", "\n        }\n")
        assertTrue(event.contains("val locked = locked()"))
        assertTrue(event.contains("ConsentActivity.showing || locked, "))
        assertTrue(event.contains("if (locked) screenWentOff()"))
    }

    @Test
    fun aQuietAgentStillsThePixelsButNeverTakesTheLayerDown() {
        // Quick task 261223-jov: the step leaves the tab after 18 quiet seconds and the letters stop at the F. The layer
        // itself stays until the phone is locked: it hides the app and takes the touches.
        val show = between(layer, "override fun show(status: String, time: String) {", "\n    }\n")
        assertTrue(show.contains("tab?.show(status, time)"))
        assertTrue(show.contains("pixels?.rest(stepped && status.isEmpty())"))
        assertFalse(show.contains("hide()"))
        // Before the first step nothing has gone quiet yet, and a layer that comes up again starts afresh.
        assertTrue(show.contains("if (status.isNotEmpty()) stepped = true"))
        assertTrue(between(layer, "private fun forget() {", "\n    }\n").contains("stepped = false"))
        val pixels = main("session/PrivacyPainter.kt")
        val draw = between(pixels, "override fun onDraw(canvas: Canvas) {\n        val now = drawingTime", "\n    }\n")
        assertTrue("a still F asks for no frames", draw.contains("if (moves && (held < 1f || resting.running(now) || markOpacity.running(now))) postInvalidateOnAnimation()"))
    }

    @Test
    fun theSnapshotNeverListsTheLayer() {
        val filter = main("project/WindowFilter.kt")
        assertTrue(filter.contains("if (packageName == OWN_PACKAGE) return false"))
        assertTrue(filter.contains("windowType == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY"))
        assertTrue(filter.contains("windowType == WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY"))
        assertTrue(service.contains("val candidates = windows.filter { it.type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY }"))
    }

    // The rest.

    @Test
    fun theOverviewOffersResumeOnlyWhileInterrupted() {
        val overview = main("shell/OverviewTab.kt")
        assertTrue(overview.contains("val interrupted by HandsetState.interrupted.collectAsState()"))
        val resume = between(overview, "            OverviewCard.Interrupted -> {", "\n            }\n")
        assertTrue(resume.contains("Text(OverviewCopy.INTERRUPTED)"))
        assertTrue(resume.indexOf("PhoneAccessibilityService.active?.protectedSession?.resume()") in 0 until resume.indexOf("activity?.moveTaskToBack(true)"))
        // Quick task 261221-5vr: the pause's Resume agent hands the phone back the same way.
        val unpause = between(overview, "            OverviewCard.Paused -> {", "\n            }\n")
        assertTrue(unpause.indexOf("pauseLatch?.clearFromResumeControl()") in 0 until unpause.indexOf("activity?.moveTaskToBack(true)"))
        // While interrupted, Pause has nothing to pause.
        assertTrue(overview.contains("Controls(canPause = !paused && !interrupted, scan, stop)"))
        assertTrue(main("shell/HandsetState.kt").contains("val interrupted = MutableStateFlow(false)"))
        val flag = between(adapter, "val changed = synchronized(flagLock) {", "\n            }\n")
        assertTrue(flag.contains("val now = controller.state == State.INTERRUPTED"))
        assertTrue(flag.contains("HandsetState.interrupted.value = now"))
        // The notification's Resume agent comes and goes with it (quick task 261223-30e).
        assertTrue(adapter.contains("if (changed) service.refreshNotification()"))
        assertFalse(adapter.contains("HandsetState.interrupted.value = state == State.INTERRUPTED"))
        assertTrue(adapter.indexOf("private val flagLock = Any()") in 0 until adapter.indexOf("private val controller: ProtectedSessionController"))
        assertTrue(com.fullselfbrowsing.phone.shell.OverviewCopy.INTERRUPTED.contains("Resume agent"))
    }

    @Test
    fun onInterruptAndDestroyReachTheSession() {
        val interrupt = between(service, "override fun onInterrupt() {", "\n    }\n")
        assertTrue(interrupt.contains("protectedSession.interrupt(Reason.PROTECTION_UNAVAILABLE)"))
        val destroy = body("override fun onDestroy(")
        val close = destroy.indexOf("if (protectedSessionLazy.isInitialized()) protectedSession.close()")
        assertTrue(close > destroy.indexOf("bridge.shutDown()"))
        assertTrue(service.contains("private val protectedSessionLazy = lazy { AndroidProtectedSession(this) }"))
        assertTrue(service.contains("internal val protectedSession by protectedSessionLazy"))
        // A service going away mid-session locks once on its way out, then stops the receiver, the layer and threads.
        val closing = between(adapter, "fun close() {", "\n    }\n")
        assertTrue(closing.trimStart().startsWith("stop()"))
        for (step in listOf("unregisterReceiver(screenOff)", "takeDown()", "thread.quitSafely()", "replays.shutdown()")) {
            assertTrue(step, closing.contains(step))
        }
    }

    @Test
    fun nothingButStatesReachTheLog() {
        val logs = Regex("""Log\.[a-z]+\(""")
        assertEquals(0, logs.findAll(main("session/ProtectedSessionController.kt")).count())
        assertEquals(1, logs.findAll(adapter).count())
        assertTrue(adapter.contains("Log.i(\"FsbProtectedSession\", state.name + \" \" + (reason?.wire ?: \"-\"))"))
        for (name in listOf(
            "ProtectedSessionController.kt", "SessionEnd.kt", "CallClass.kt", "ProtectedSessionStore.kt",
            "AndroidProtectedSession.kt", "TouchToLockLayer.kt", "WakeActivity.kt", "LockFrame.kt", "LockFrameViews.kt",
            "PrivacyGrid.kt", "PrivacyPainter.kt", "PrivacyPixels.kt",
        )) {
            val source = main("session/$name")
            if (name != "AndroidProtectedSession.kt") assertEquals(name, 0, logs.findAll(source).count())
            for (needle in listOf("readSecret", "EnvelopeCodec.field(raw, \"text\")", "println(")) {
                assertFalse("$name: $needle", source.contains(needle))
            }
        }
    }

    private fun body(signature: String): String = between(service, signature, "\n    }\n")

    /** The text after [start] and before the next [end]. Both must be there, so a renamed anchor fails the pin. */
    private fun between(text: String, start: String, end: String): String {
        val from = text.indexOf(start)
        assertTrue("missing: $start", from >= 0)
        val rest = text.substring(from + start.length)
        val to = rest.indexOf(end)
        assertTrue("missing after $start: $end", to >= 0)
        return rest.substring(0, to)
    }

    private fun main(relative: String): String = file("android/app/src/main/java/com/fullselfbrowsing/phone/$relative")

    private fun file(relative: String): String = repoFile(relative).readText()

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
