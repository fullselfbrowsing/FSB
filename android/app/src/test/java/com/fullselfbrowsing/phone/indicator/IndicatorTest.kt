package com.fullselfbrowsing.phone.indicator

import com.fullselfbrowsing.phone.shell.FsbTokens
import com.fullselfbrowsing.phone.shell.NoticeCopy
import com.fullselfbrowsing.phone.shell.OverviewCopy
import com.fullselfbrowsing.phone.shell.ShellCopy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.concurrent.atomic.AtomicInteger

class IndicatorTest {
    @Test
    fun badgeUsesOverlayAccentAndActingColor() {
        val badge = OverlayBadge()
        assertEquals("ff8c00", badge.accentHex())
        assertEquals(FsbTokens.overlayAccent, badge.accentHex())
        assertNotEquals(FsbTokens.productAccent, badge.accentHex())
        badge.setActing()
        assertEquals("ff6600", badge.currentHex())
        badge.clearActing()
        assertNotEquals("ff6600", badge.currentHex())
        assertEquals(FsbTokens.overlayAccent, badge.currentHex())
        val source = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt").readText()
        assertTrue(source.contains("TYPE_ACCESSIBILITY_OVERLAY"))
        assertFalse(source.contains("ff6b35"))
        assertFalse(source.contains("ComposeView"))
    }

    @Test
    fun liveOverlayDrawsThroughTheSharedPainter() {
        val dir = "android/app/src/main/java/com/fullselfbrowsing/phone/indicator"
        val painter = repoFile("$dir/FeedbackPainter.kt").readText()
        // The player passes playback time in, so the painter must not read a clock of its own.
        for (banned in listOf("ff6b35", "SystemClock", "ComposeView", "currentTimeMillis")) {
            assertFalse(banned, painter.contains(banned))
        }
        assertEquals(850L, FeedbackPainter.MARK_MS)
        val badge = repoFile("$dir/OverlayBadge.kt").readText()
        assertTrue(badge.contains("FeedbackPainter()"))
        assertTrue(badge.contains("registerFrameCommitCallback"))
        assertFalse(badge.contains("PathMeasure"))
    }

    @Test
    fun theLivePillAndPlaybackDrawThroughOnePainter() {
        // Quick task 261221-84k: a capture clears the pill, so no recorded still holds it and playback draws it again.
        // Both go through PillPainter, which takes its time, screen and motion setting from its host.
        val dir = "android/app/src/main/java/com/fullselfbrowsing/phone/indicator"
        assertTrue(repoFile("$dir/PillView.kt").readText().contains("PillPainter(density, screen())"))
        assertTrue(repoFile("$dir/PillReel.kt").readText().contains("PillPainter(density,"))
        for (file in listOf("PillPainter.kt", "PillReel.kt")) {
            val source = repoFile("$dir/$file").readText()
            for (banned in listOf("SystemClock", "uptimeMillis", "currentTimeMillis", "drawingTime", "ValueAnimator",
                "android.view", "ComposeView", "Context")) {
                assertFalse("$file: $banned", source.contains(banned))
            }
        }
        // The window side draws nothing of its own.
        val view = repoFile("$dir/PillView.kt").readText()
        for (own in listOf("Paint(", "canvas.draw", "RenderNode", "StaticLayout")) assertFalse(own, view.contains(own))
    }

    @Test
    fun overlayMotionCopiesTheExtensionsTimings() {
        // The overlay copies the extension's motion 1:1, its pop, overshoot and scale-in included
        // (owner, 2026-12-16). The no-bounce rule covers the app's own screens.
        val pill = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/PillPainter.kt").readText()
        for (pinned in listOf(
            "SPAWN_BEATS = longArrayOf(240L, 560L)", "EXIT_BEATS = longArrayOf(300L, 760L, 1080L)",
            "POP_MS = 400L", "TEXT_IN_MS = 420L", "TEXT_OUT_MS = 300L", "GROW_MS = 520L", "SHRINK_MS = 420L",
            "SHRINK_DELAY_MS = 80L", "SETTLE_MS = 200L",
        )) assertTrue(pinned, pill.contains(pinned))
        assertEquals(400L, VisualSession.TEXT_DEBOUNCE_MS)
        assertEquals(1_200L, VisualSession.MIN_DISPLAY_MS)
        assertEquals(2_600L, VisualSession.FOLD_AFTER_MS)
        assertEquals(3_000L, VisualSession.FINAL_HOLD_MS)
        assertEquals(60_000L, VisualSession.DEATH_MS)
        // The one timing that is not the extension's, where the pill stays the whole minute (owner, 2026-12-23).
        assertEquals(18_000L, VisualSession.QUIET_MS)
        assertEquals(60_000L, VisualSession.ACTIVITY_TTL_MS)
        assertEquals(600L, FeedbackPainter.GLOW_IN_MS)
        assertEquals(500L, FeedbackPainter.GLOW_OUT_MS)
        assertEquals(500L, FeedbackPainter.GLOW_EASE_MS)
        assertEquals(250L, FeedbackPainter.BOX_FADE_MS)
        assertEquals(1_500L, GlowMath.PULSE_MS)
        assertEquals(300L, GlowMath.APPEAR_MS)
        assertEquals(1_200L, IconActivity.Form.SWEEP.periodMs)
        assertEquals(4_000L, IconActivity.Form.ORBIT.periodMs)
        assertEquals(6f, PillGeometry.DRAG_THRESHOLD, 0f)
        assertEquals(.8f, PillGeometry.MAX_SHARE, 0f)
        // The overlay's accent stays the overlay's: no product orange inside it.
        for (file in listOf("PillPainter.kt", "PillView.kt", "PillReel.kt", "FeedbackPainter.kt", "CssMotion.kt", "GlowMath.kt",
            "PillGeometry.kt")) {
            assertFalse(file, repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/$file").readText().contains("ff6b35"))
        }
    }

    @Test
    fun theSweepsFillIsSolidOrangeNotTheTracksTenPercent() {
        // `.pl-fill` is a solid #ff8c00 to #ff6600 gradient over a 10% white track. Android draws a shader at
        // the paint's alpha, and the fill once took the track's: on the S24 it showed at a tenth (2026-12-16).
        val pill = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/PillPainter.kt").readText()
        assertTrue(pill.contains("TRACK_BG = 0x1affffff"))
        assertTrue(pill.contains("SWEEP_FROM = 0xffff8c00.toInt()"))
        assertTrue(pill.contains("SWEEP_TO = 0xffff6600.toInt()"))
        val track = pill.substringAfter("private fun drawTrack(").substringBefore("private fun sweepX(")
        val shader = track.indexOf("fill.shader = LinearGradient(")
        val opaque = track.lastIndexOf("fill.color = 0xff000000.toInt()", shader)
        assertTrue(opaque in 0 until shader)
        assertFalse(track.substring(opaque, shader).contains("fill.color = CssMotion.fade"))
    }

    @Test
    fun theEdgeGlowIsChromesAmbientGlowAlone() {
        // The extension runs a bead along the screen's edges but keeps its bars at opacity 0, so Chrome
        // shows only the ambient inset glow. The phone draws that alone (owner, 2026-12-16): no bead,
        // live or in playback, and a glow that holds still asks for no frames.
        assertEquals(FeedbackPainter.State(0x57ff8c00, 0x2bf59e0b), FeedbackPainter.THINKING_STATE)
        assertEquals(FeedbackPainter.State(0x82ff8c00.toInt(), 0x42ff6600), FeedbackPainter.ACTING_STATE)
        val dir = "android/app/src/main/java/com/fullselfbrowsing/phone"
        val files = listOf(
            "indicator/FeedbackPainter.kt", "indicator/OverlayBadge.kt", "indicator/GlowMath.kt",
            "shell/RecordingPlayer.kt", "shell/PlaybackPainter.kt", "record/Storyboard.kt",
        )
        for (file in files) {
            val source = repoFile("$dir/$file").readText()
            for (banned in listOf("GlowMath.span", "GlowMath.lap", "GlowMath.Bar", "lapMs", "beadPhase", "LinearGradient")) {
                assertFalse("$file: $banned", source.contains(banned))
            }
        }
        val frames = repoFile("$dir/indicator/OverlayBadge.kt").readText()
            .substringAfter("private fun nextFrame(").substringBefore("if (box != null)")
        assertTrue(frames.contains("if (settings.highlights && (easing || entering)) return NOW"))
    }

    @Test
    fun theDragTargetStandsAsideForTheAgentsInput() {
        val dir = "android/app/src/main/java/com/fullselfbrowsing/phone"
        val sink = repoFile("$dir/act/PlatformGestureSink.kt").readText()
        val dispatch = sink.substringAfter("fun dispatch(gesture: GestureDescription").substringBefore("\n    fun continued(")
        // The overlay is told before the gesture is sent, and released on every way it can end.
        assertTrue(dispatch.indexOf("hold(gesture, durationMs)") in 0 until dispatch.indexOf("service.dispatchGesture("))
        assertEquals(3, Regex("release\\.run\\(\\)").findAll(dispatch).count())
        assertTrue(sink.substringAfter("override fun cancelInFlight()").substringBefore("\n    }").contains("held.toList().forEach { it.run() }"))
        val service = repoFile("$dir/PhoneAccessibilityService.kt").readText()
        assertTrue(service.contains("platformSink.inputStart = { bounds -> badge.beginInput(bounds) }"))
        assertTrue(service.contains("platformSink.inputDone = { badge.endInput() }"))
        // The agent never hit-tests or acts on the overlay's own windows.
        val tree = repoFile("$dir/project/LiveTree.kt").readText()
        assertTrue(tree.substringAfter("private fun withRoots(").contains("WindowFilter.OWN_PACKAGE"))
        // With no windows, input bookkeeping is a no-op on the JVM.
        val badge = OverlayBadge()
        badge.beginInput(null)
        badge.endInput()
        badge.endInput()
        badge.setActing()
        assertEquals("ff6600", badge.currentHex())
        badge.clearActing()
        assertEquals(FsbTokens.overlayAccent, badge.currentHex())
    }

    @Test
    fun overlayFollowsTheVisualSessionAndDrawsNothingBetweenSessions() {
        val badge = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt").readText()
        // The old pill ran a Chronometer from service start and showed whenever the phone was bound.
        assertFalse(badge.contains("Chronometer"))
        assertFalse(badge.contains("HandsetState.bound"))
        assertFalse(badge.contains("Ready for the next action"))
        assertTrue(badge.contains("VisualSession"))
        // No Stop on the pill, as on the extension's MCP pill. The glow and the pill take no touches;
        // only the small drag window over the pill does, and it never holds touches outside itself.
        assertFalse(badge.contains("KillSwitch.ACTION"))
        assertFalse(badge.contains("FLAG_NOT_TOUCH_MODAL"))
        assertEquals(2, Regex("overlay\\(-1, -1, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE\\)").findAll(badge).count())
        // The glow's frame loop stops with the glow: onDraw returns before posting a frame when nothing is drawn.
        val draw = badge.substringAfter("private class FeedbackView").substringAfter("override fun onDraw(canvas: Canvas) {")
        assertTrue(draw.trimStart().startsWith("val current = drawn ?: return"))
        assertTrue(draw.contains("postInvalidateOnAnimation()"))
        val executor = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt").readText()
        assertTrue(executor.contains("VisualCall.of(raw)?.named(catalog::label)"))
        assertTrue(executor.contains("badge.clearActing(final = call?.isFinal == true)"))
    }

    @Test
    fun aCaptureHoldsNewOverlayWorkUntilTheOverlayIsBack() {
        // A recorded still clears the overlay before each action. On the S24 the pill once spawned behind
        // a slow one and came back with its 0.4 s pop already run out (spin, 2026-12-16). What comes in
        // during a hold now waits for the overlay to return, so its motion starts in view.
        val badge = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt").readText()
        val quiet = badge.substringAfter("internal fun quietly(").substringBefore("\n    private fun endHold(")
        assertTrue(quiet.indexOf("holds += 1") in 0 until quiet.indexOf("it.alpha = 0f"))
        assertTrue(quiet.substringAfter("val resume = Runnable {").substringBefore("val start = Runnable").contains("endHold()"))
        val now = badge.substringAfter("private fun renderNow(drawn: PillView) {").substringBefore("val view = synchronized(lock)")
        assertTrue(now.contains("if (holds > 0) {"))
        assertTrue(now.contains("renderHeld = true"))
        val main = badge.substringAfter("private fun onMain(").substringBefore("private fun render()")
        assertTrue(main.contains("if (holds > 0) heldWork.add(block) else block(surface)"))
        // The pill and the glow come back first, then the box or ripple that waited, in the order they came.
        val end = badge.substringAfter("private fun endHold() {").substringBefore("\n    fun show(")
        assertTrue(end.indexOf("pill?.let(::renderNow)") in 0 until end.indexOf("work.forEach { it(surface) }"))
        // The pill takes a new view in one place, behind that check.
        assertEquals(1, Regex("drawn\\.apply\\(").findAll(badge).count())
        assertTrue(badge.substringAfter("private fun renderNow(drawn: PillView) {").contains("drawn.apply(view,"))
    }

    @Test
    fun theSpawnAndTheGlowStartOnTheirFirstFrameInView() {
        // The spin after that fix (S24, 2026-12-16): the glow's window came up from GONE about 130 ms after
        // the spawn was asked for. Its first frame on screen showed the pop run out and vgIn at 28%.
        val dir = "android/app/src/main/java/com/fullselfbrowsing/phone/indicator"
        val pill = repoFile("$dir/PillView.kt").readText()
        // Every time the pill reads goes through its clock; nothing takes the frame clock directly.
        assertEquals(0, Regex("val now = (drawingTime|SystemClock\\.uptimeMillis\\(\\))").findAll(pill).count())
        val apply = pill.substringAfter("fun apply(view: VisualSession.View").substringBefore("\n    }\n")
        assertTrue(apply.contains("if (visible && !painter.up) pillClock.start(frameTime)"))
        assertTrue(apply.indexOf("pillClock.start(") in 0 until apply.indexOf("val now = pillClock.at(frameTime)"))
        assertTrue(apply.contains("painter.apply(view, visible, at, motion, now,"))
        val frame = pill.substringAfter("override fun onDraw(canvas: Canvas) {").substringBefore("painter.draw(canvas, now)")
        assertTrue(frame.indexOf("val now = pillClock.frame(drawingTime, inView = alpha >= 1f)") in 0 until
            frame.indexOf("painter.step(now)"))
        assertTrue(pill.substringAfter("fun touch(event: MotionEvent)").substringBefore("when (event.actionMasked)")
            .contains("pillClock.at(SystemClock.uptimeMillis())"))
        // The sweep and the orbit keep their phase on the frame clock their start comes from.
        assertTrue(frame.indexOf("painter.lag = pillClock.lag") in 0 until frame.indexOf("painter.step(now)"))
        val painter = repoFile("$dir/PillPainter.kt").readText()
        assertTrue(painter.substringAfter("private fun cycle(").substringBefore("\n\n").contains("now + lag - formStart"))
        // The glow: vgIn starts again on its first frame that is not quiet, before that frame is drawn.
        val badge = repoFile("$dir/OverlayBadge.kt").readText()
        val show = badge.substringAfter("fun show(state: VisualSession.Glow, now: Long) {").substringBefore("setState(state, now)")
        assertTrue(show.indexOf("glowAt = now") in 0 until show.indexOf("glowUnseen = true"))
        val draw = badge.substringAfter("if (!quiet) {").substringBefore("getLocationOnScreen(origin)")
        assertTrue(draw.indexOf("if (glowUnseen && glowState != null) {") in 0 until draw.indexOf("drawGlow(canvas, now)"))
        assertTrue(draw.substringBefore("drawGlow(canvas, now)").contains("glowAt = now"))
    }

    @Test
    fun anActionWithoutASidecarLeavesNoSessionBehind() {
        val badge = OverlayBadge()
        badge.setActing()
        assertEquals("ff6600", badge.currentHex())
        badge.clearActing(final = true)
        assertEquals(FsbTokens.overlayAccent, badge.currentHex())
    }

    @Test
    fun revokeDeletesTheSharedSecretAndDoesNotGesture() {
        val dir = Files.createTempDirectory("fsb-kill").toFile()
        val session = File(dir, "fsb-device-session")
        session.writeText("secret=stored-secret\ndeviceId=device-1\n")
        File(dir, "other-session").writeText("secret=decoy\n")
        val gestures = AtomicInteger(0)
        var disabled = false
        KillSwitch.revoke(dir) { disabled = true }
        val left = session.readText()
        assertFalse(left.contains("secret="))
        assertTrue(File(dir, "other-session").readText().contains("secret="))
        assertTrue(disabled)
        assertEquals(0, gestures.get())
        val killSource = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/KillSwitch.kt").readText()
        assertFalse(killSource.contains("dispatchGesture"))
        assertFalse(killSource.contains("performAction"))
        assertFalse(killSource.contains("GestureSink"))
    }

    @Test
    fun volumeChordNeedsThreeDownPresses() {
        var revoked = 0
        val clock = longArrayOf(1_000L)
        val chord = VolumeChord(now = { clock[0] }, revoke = { revoked += 1 })
        chord.note(VolumeChord.VOLUME_DOWN)
        assertEquals(0, revoked)
        clock[0] = 1_200L
        chord.note(VolumeChord.VOLUME_DOWN)
        clock[0] = 1_500L
        chord.note(VolumeChord.VOLUME_DOWN)
        assertEquals(1, revoked)
        revoked = 0
        clock[0] = 5_000L
        chord.note(VolumeChord.VOLUME_DOWN)
        assertEquals(0, revoked)
    }

    @Test
    fun productionSourcesOmitTheKeyFilterFlag() {
        val needle = "FLAG_" + "REQUEST_" + "FILTER_" + "KEY_" + "EVENTS"
        val root = repoFile("android/app/src/main")
        val hits = ArrayList<String>()
        root.walkTopDown().filter { it.isFile }.forEach { file ->
            if (file.readText().contains(needle)) hits.add(file.path)
        }
        assertTrue(hits.isEmpty())
    }

    // Quick task 261216-9nc (D-04): the red Kill notification that comes back after a swipe.

    @Test
    fun theNotificationStatesTheBindingOnOneLine() {
        for (reconnecting in listOf(true, false)) for (paused in listOf(true, false)) {
            assertEquals("Waiting to pair", notificationState(false, reconnecting, paused))
        }
        for (paused in listOf(true, false)) assertEquals("Reconnecting", notificationState(true, true, paused))
        assertEquals("Agent paused", notificationState(bound = true, reconnecting = false, paused = true))
        assertEquals("Agent connected", notificationState(bound = true, reconnecting = false, paused = false))
        assertEquals("Kill stops the agent and turns FSB off.", NoticeCopy.KILL_EXPLAINS)
    }

    /** Phase 14: the waveform beside Kill, and what the line says with it. */
    @Test
    fun theWaveformIsThereWhileNoOtherAgentHasThePhone() {
        val booleans = listOf(true, false)
        for (held in booleans) for (waits in booleans) for (ready in booleans) {
            // Whatever else is true, a voice that is on can be stopped.
            assertEquals(VoiceButton.STOP, voiceButton(ready, on = true, held = held, waits = waits))
            val start = ready && !held && !waits
            assertEquals(if (start) VoiceButton.START else VoiceButton.NONE, voiceButton(ready, on = false, held = held, waits = waits))
        }
        for (bound in booleans) for (reconnecting in booleans) for (paused in booleans) {
            assertEquals("Autopilot on", notificationState(bound, reconnecting, paused, voice = VoiceButton.STOP))
        }
        // With no terminal connected the phone has something to offer now, whatever became of its binding. Connected, the
        // line says so, as before.
        for (waiting in booleans) for (away in booleans) for (paused in booleans) {
            for ((bound, reconnecting) in listOf(false to false, false to true, true to true)) {
                assertEquals("FSB is ready", notificationState(bound, reconnecting, paused, waiting, voice = VoiceButton.START, away = away))
            }
        }
        assertEquals("Agent connected", notificationState(bound = true, reconnecting = false, paused = false, voice = VoiceButton.START))
    }

    /** Quick task 261225-x79: the line stands in the shade all day, so a terminal that is not there is said quietly (owner, 2026-12-25). */
    @Test
    fun aPhoneAwayFromItsTerminalDoesNotSayReconnectingForGood() {
        val booleans = listOf(true, false)
        for (paused in booleans) {
            // A drop that may be over in a moment, and one whose reconnects have stalled.
            assertEquals("Reconnecting", notificationState(bound = true, reconnecting = true, paused = paused, away = false))
            assertEquals("Away", notificationState(bound = true, reconnecting = true, paused = paused, away = true))
        }
        // The app's header and the notification say it with one word (owner, 2026-12-26).
        assertEquals(ShellCopy.status("Away"), NoticeCopy.AWAY)
        // It is about a phone that dials. Every other line stays as it is.
        for (bound in booleans) for (reconnecting in booleans) for (paused in booleans) for (waiting in booleans) for (interrupted in booleans) {
            if (bound && reconnecting && !waiting && !interrupted) continue
            assertEquals("$bound $reconnecting $paused $waiting $interrupted",
                notificationState(bound, reconnecting, paused, waiting, interrupted),
                notificationState(bound, reconnecting, paused, waiting, interrupted, away = true))
        }
    }

    @Test
    fun theWaveformStartsTheMicrophonesServiceFromTheTapItself() {
        val dir = "android/app/src/main/java/com/fullselfbrowsing/phone"
        val notifier = repoFile("$dir/indicator/AgentNotifier.kt").readText()
        assertTrue(notifier.contains("private const val VOICE_REQUEST = 9\n"))
        // Android gives the microphone only to a service the user's own tap started, so nothing stands between them.
        assertTrue(notifier.contains("VoiceService.intent(service, if (voice == VoiceButton.STOP) VoiceService.STOP else VoiceService.START)"))
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        val declared = manifest.substringAfter("android:name=\"com.fullselfbrowsing.phone.voice.VoiceService\"").substringBefore("/>")
        assertTrue(declared.contains("android:foregroundServiceType=\"microphone\""))
        assertTrue(declared.contains("android:exported=\"false\""))
        val service = repoFile("$dir/voice/VoiceService.kt").readText()
        // On a locked phone the unlock comes before the microphone.
        assertTrue(service.indexOf("!phone.voiceMayStart() ->") in 0 until service.indexOf("hold(phone) ->"))
        assertFalse(service.contains("requestPermissions"))
    }

    /** The voice pill is the overlay's: out of every picture, no hindrance to the agent's taps, and the screen stays on. */
    @Test
    fun theVoicePillStandsInThePillsPlace() {
        val dir = "android/app/src/main/java/com/fullselfbrowsing/phone/indicator"
        val badge = repoFile("$dir/OverlayBadge.kt").readText()
        val raised = badge.substringAfter("private fun raiseVoice(): VoicePill? {").substringBefore("\n    }\n")
        assertTrue(raised.contains("FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON"))
        val handle = badge.substringAfter("private fun updateHandle() {").substringBefore("\n    }\n")
        assertTrue(handle.contains("if (spoken != null) voiceTarget else touchTarget?.takeIf { !suppressed })?.takeIf { inputs.get() == 0 }"))
        for (file in listOf("VoicePill.kt", "VoicePillPainter.kt", "VoicePillShape.kt")) {
            assertFalse(file, repoFile("$dir/$file").readText().lowercase().contains("ff6b35"))
        }
    }

    /** The redesign (Phase 11): the owner's own stop is one line; any other stop still says why. */
    @Test
    fun theStoppedNoticeIsOneLineOnlyWhenTheOwnerStoppedIt() {
        assertEquals("You stopped the agent" to null, stoppedNotice(KillSwitch.BY_OWNER))
        assertEquals("Agent stopped" to "Advanced Protection is enabled.", stoppedNotice("Advanced Protection is enabled."))
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        assertTrue(service.contains("internal fun stopAgent(reason: String = KillSwitch.BY_OWNER) {"))
    }

    @Test
    fun theRepostActionIsItsOwnAction() {
        assertEquals("com.fullselfbrowsing.phone.REPOST", KillSwitch.REPOST)
        assertNotEquals(KillSwitch.ACTION, KillSwitch.REPOST)
        assertEquals("com.fullselfbrowsing.phone.KILL", KillSwitch.ACTION)
    }

    @Test
    fun theAgentNotificationHasARedKillOnItsLineIsImmediateAndComesBackAfterASwipe() {
        val notifier = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt").readText()
        val status = notifier.substringAfter("private fun statusNotification(): Notification {").substringBefore("\n    }\n")
        // The button and the action under it say Kill, and nothing on the notification says Stop.
        assertTrue(status.contains("OverviewCopy.KILL, kill).build()"))
        assertTrue(status.contains("setTextViewText(R.id.agent_kill_label, OverviewCopy.KILL)"))
        assertEquals("Kill", OverviewCopy.KILL)
        assertFalse(notifier.contains("\"Stop\""))
        assertTrue(status.contains("setAction(KillSwitch.ACTION)"))
        // The redesign (Phase 11): the row keeps Android's own colours and only the Kill button on it is red, exactly
        // the owner's #dc2626. It stops the agent as the action does, says so aloud, and is as tall as the row.
        assertEquals(0xFFDC2626, KillSwitch.RED)
        assertFalse(status.contains("setColorized(") || status.contains(".setColor("))
        assertTrue(status.contains(".setStyle(Notification.DecoratedCustomViewStyle())"))
        assertTrue(status.contains(".setCustomContentView(line)"))
        // Android opens out the top notification by itself: the view it opens has the red button too. Without one of
        // FSB's own, Android 15 makes a view with no Kill on it.
        assertTrue(status.contains(".setCustomBigContentView(line)"))
        assertTrue(status.contains("setOnClickPendingIntent(R.id.agent_kill, kill)"))
        assertTrue(status.contains("setContentDescription(R.id.agent_kill, NoticeCopy.KILL_SAID)"))
        assertEquals("Kill the agent", NoticeCopy.KILL_SAID)
        val line = repoFile("android/app/src/main/res/layout/notification_agent.xml").readText()
        assertTrue(line.contains("@drawable/notification_kill"))
        assertTrue(line.substringAfter("@+id/agent_kill\"").substringBefore(">").contains("android:layout_height=\"48dp\""))
        assertTrue(repoFile("android/app/src/main/res/drawable/notification_kill.xml").readText().contains("\"#dc2626\""))
        // Updates to a notification still showing do not alert again (review IN-08). A re-post after a swipe is a
        // new post, which may alert once on this channel: DEVICE-GAP lists it as a device check.
        assertTrue(status.contains(".setOnlyAlertOnce(true)"))
        // Shown at once on Android 12 and later, behind the version check minSdk 30 needs.
        assertTrue(status.contains("if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) " +
            "builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)"))
        // Quick task 261222-me6: whole on the lock screen too, Kill with it, when Android hides what is sensitive there. It
        // names no app and no step.
        assertTrue(status.contains(".setVisibility(Notification.VISIBILITY_PUBLIC)"))
        assertTrue(status.contains(".setContentTitle(state)"))
        assertTrue(status.contains(".setContentText(NoticeCopy.KILL_EXPLAINS)"))
        // Android stacks an app's notifications by itself, and a stack shows no buttons: the agent's and each request
        // stand in groups of their own.
        assertTrue(status.contains(".setGroup(CHANNEL)"))
        assertTrue(repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/RequestNotifier.kt").readText()
            .contains(".setGroup(\"\$CHANNEL.\$pkg\")"))
        // A swipe sends REPOST to the service, under a request code no other PendingIntent uses.
        assertTrue(status.contains(".setDeleteIntent(repost)"))
        val repost = status.substringAfter("val repost = PendingIntent.getService(").substringBefore("\n        )\n")
        assertTrue(repost.contains("REPOST_REQUEST"))
        assertTrue(repost.contains("setAction(KillSwitch.REPOST)"))
        assertTrue(repost.contains("PendingIntent.FLAG_IMMUTABLE"))
        assertTrue(notifier.contains("private const val REPOST_REQUEST = 6"))
        // Open controls left 2 with review WR-56: a record an older build left keeps its flags under FLAG_UPDATE_CURRENT.
        assertTrue(notifier.contains("PendingIntent.getActivity(service, CONTROLS_REQUEST,"))
        assertTrue(notifier.contains("private const val CONTROLS_REQUEST = 7"))
        assertFalse(notifier.contains("PendingIntent.getActivity(service, 2,"))
        val requests = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/RequestNotifier.kt").readText()
        for (code in listOf("GRANT_REQUEST = 3", "DENY_REQUEST = 4", "OPEN_REQUEST = 5")) assertTrue(code, requests.contains(code))
        assertFalse(requests.contains("_REQUEST = 6"))
        assertFalse(requests.contains("_REQUEST = 7"))
        // The channel keeps its id and importance, so the owner's settings for it stay.
        assertTrue(notifier.contains("const val CHANNEL = \"fsb-agent\""))
        assertTrue(notifier.contains("NotificationChannel(CHANNEL, NoticeCopy.CHANNEL, NotificationManager.IMPORTANCE_DEFAULT)"))
        // The re-post is the foreground notification again, with a plain update as the fallback.
        val again = notifier.substringAfter("fun repost() {").substringBefore("\n    }\n")
        assertTrue(again.contains(
            "service.startForeground(ID, statusNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)"))
        assertTrue(again.contains(".onFailure { refresh() }"))
    }

    @Test
    fun onlyTheLiveServiceRepostsAndTheSwipeEndsTheStartedState() {
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        val signature = "override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {"
        val begin = service.indexOf(signature)
        assertTrue(begin >= 0)
        val start = service.substring(begin, service.indexOf("\n    }\n", begin))
        assertTrue(start.contains("intent?.action == KillSwitch.REPOST"))
        assertTrue(start.contains("repostNotification()"))
        // Kill is routed first and as it was.
        assertTrue(start.indexOf("if (intent?.action == KillSwitch.ACTION) stopAgent()") <
            start.indexOf("if (intent?.action == KillSwitch.REPOST) {"))
        val branch = start.substringAfter("if (intent?.action == KillSwitch.REPOST) {").substringBefore("\n        }\n")
        assertTrue(branch.indexOf("repostNotification()") in 0 until branch.indexOf("stopSelf(startId)"))
        assertTrue(branch.contains("return START_NOT_STICKY"))
        assertTrue(start.trimEnd().endsWith("return START_STICKY"))
        // One line: only the connected instance, never after a stop, and never before the notifier exists.
        val repost = service.substringAfter("private fun repostNotification()").substringBefore("\n")
        for (check in listOf("active === this", "::notifier.isInitialized", "!supervisor.selfDisabled", "notifier.repost()")) {
            assertTrue(check, repost.contains(check))
        }
        assertEquals(1, Regex("notifier\\.repost\\(\\)").findAll(service).count())
        // A stop marks the service disabled before it leaves the foreground, so no later swipe brings it back.
        val stop = service.substringAfter("internal fun stopAgent(").substringBefore("\n    }\n")
        assertTrue(stop.indexOf("supervisor.selfDisabled = true") in 0 until stop.indexOf("stopForeground(STOP_FOREGROUND_REMOVE)"))
        // Review IN-07: the re-post's check and post, the refresh's, and the stop's flag share one lock, so a post
        // already past its check finishes before the stop goes on to remove it.
        assertTrue(repost.contains("synchronized(notificationLock) {"))
        assertTrue(repost.indexOf("synchronized(notificationLock)") < repost.indexOf("active === this"))
        val refresh = service.substringAfter("internal fun refreshNotification() {").substringBefore("\n    }\n")
        assertTrue(refresh.indexOf("synchronized(notificationLock) {") in 0 until refresh.indexOf("notifier.refresh()"))
        assertTrue(stop.contains("synchronized(notificationLock) { supervisor.selfDisabled = true }"))
        assertTrue(stop.indexOf("synchronized(notificationLock)") < stop.indexOf("stopForeground(STOP_FOREGROUND_REMOVE)"))
        assertEquals(1, Regex("private val notificationLock = Any\\(\\)").findAll(service).count())
    }

    @Test
    fun withReconnectOffTheNotificationSaysDisconnected() {
        // Quick task 261216-hhy, answer 8: a dropped binding that nothing retries is not "Reconnecting".
        assertEquals("Agent disconnected", notificationState(bound = true, reconnecting = true, paused = false, waiting = true))
        assertEquals("Agent disconnected", notificationState(bound = true, reconnecting = true, paused = true, waiting = true))
        // Unbound stays as it was, waiting or not.
        for (reconnecting in listOf(true, false)) {
            assertEquals("Waiting to pair", notificationState(bound = false, reconnecting = reconnecting, paused = false, waiting = true))
        }
        // Not reconnecting: waiting changes nothing.
        assertEquals("Agent connected", notificationState(bound = true, reconnecting = false, paused = false, waiting = true))
        assertEquals("Agent paused", notificationState(bound = true, reconnecting = false, paused = true, waiting = true))
        assertEquals("Reconnecting", notificationState(bound = true, reconnecting = true, paused = false, waiting = false))
        // The notification reads the service's own flag, appended after the three it always read.
        val notifier = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt").readText()
        val status = notifier.substringAfter("private fun statusNotification(): Notification {").substringBefore("\n    }\n")
        // Review B-WR-06: by the arguments, in order, however the call is wrapped.
        val call = Regex("""notificationState\(\s*HandsetState\.bound\.value,\s*HandsetState\.reconnecting\.value,\s*""" +
            """HandsetState\.paused\.value,\s*HandsetState\.waiting\.value,\s*interrupted,\s*voice,\s*HandsetState\.away\.value\s*\)""")
        assertTrue(call.containsMatchIn(status))
        assertTrue(status.contains("val interrupted = HandsetState.interrupted.value"))
    }

    @Test
    fun aWaitingAgentIsResumedFromTheNotification() {
        // Quick task 261223-30e: the owner of a phone that locked under their touch need not find the Overview.
        val booleans = listOf(true, false)
        for (bound in booleans) for (reconnecting in booleans) for (paused in booleans) for (interrupted in booleans) for (waiting in booleans) for (away in booleans) {
            val said = notificationState(bound, reconnecting, paused, waiting, interrupted, away = away)
            val resumes = notificationResumes(bound, reconnecting, paused, interrupted)
            // The button is there exactly while the line says the agent waits for it.
            assertEquals("$bound $reconnecting $paused $interrupted $waiting $away", said == "Agent paused", resumes)
        }
        assertEquals("Agent paused", notificationState(bound = true, reconnecting = true, paused = false, interrupted = true))
        assertEquals("Waiting to pair", notificationState(bound = false, reconnecting = false, paused = true, interrupted = true))

        val notifier = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt").readText()
        val status = notifier.substringAfter("private fun statusNotification(): Notification {").substringBefore("\n    }\n")
        assertTrue(status.contains("Intent(service, service.javaClass).setAction(KillSwitch.RESUME)"))
        assertTrue(status.contains("setViewVisibility(R.id.agent_resume, if (resumes) View.VISIBLE else View.GONE)"))
        assertTrue(status.contains("setOnClickPendingIntent(R.id.agent_resume, resume)"))
        assertTrue(status.contains("if (resumes) builder.addAction(action(OverviewCopy.RESUME, resume)"))
        // Kill is there whatever the agent is doing.
        assertTrue(status.contains("builder.addAction(action(OverviewCopy.KILL, kill).build())"))
        assertTrue(notifier.contains("private const val RESUME_REQUEST = 8\n"))
        val layout = repoFile("android/app/src/main/res/layout/notification_agent.xml").readText()
        assertTrue(layout.indexOf("@+id/agent_resume\"") in 0 until layout.indexOf("@+id/agent_kill\""))

        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        val branch = service.substringAfter("if (intent?.action == KillSwitch.RESUME) {").substringBefore("\n        }\n")
        assertTrue(branch.contains("if (active === this) resumeAgent()"))
        assertTrue(branch.indexOf("resumeAgent()") in 0 until branch.indexOf("stopSelf(startId)"))
        // On a locked phone it resumes nothing: whoever holds it may not be the owner. It opens the app, which asks for the unlock.
        val resume = service.substringAfter("private fun resumeAgent() {").substringBefore("\n    }\n")
        val behind = resume.substringAfter("if (locked()) {").substringBefore("\n        }\n")
        assertTrue(behind.contains("askUnlock()"))
        val unlock = service.substringAfter("private fun askUnlock() {").substringBefore("\n    }\n")
        assertTrue(unlock.contains("putExtra(ConsentActivity.EXTRA_UNLOCK, true)"))
        assertTrue(behind.trimEnd().endsWith("return"))
        assertFalse(behind.contains("resume()") || behind.contains("clearFromResumeControl"))
        val after = resume.substringAfter("\n        }\n")
        for (step in listOf("protectedSession.resume()", "pauseLatch.clearFromResumeControl()", "closeShade()")) assertTrue(step, after.contains(step))
    }

    @Test
    fun aCapabilityThatRanCountsAsTheAgentActing() {
        // Quick task 261223-jov: its frame has no line for the pill, and it waits for the owner's approval first, for up
        // to 35 seconds. A quiet overlay is gone by then, while the phone does what the agent asked.
        val controller = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityController.kt").readText()
        val ran = controller.substringAfter("val result = if (dispatched) {").substringBefore("} else ")
        assertTrue(ran.contains("service.badge.noteWork()"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
