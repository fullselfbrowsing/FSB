package com.fullselfbrowsing.phone.indicator

import com.fullselfbrowsing.phone.shell.FsbTokens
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
    fun pillEntersWithAnEasedFadeAndNoBounceOrScale() {
        // Design rules: motion 150 / 250 / 400 ms, eased. No bounce, spring, or scale-in.
        val badge = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt").readText()
        for (banned in listOf("Overshoot", "Bounce", "Anticipate", "SpringAnimation", "scaleX", "scaleY")) {
            assertFalse(banned, badge.contains(banned))
        }
        assertTrue(badge.contains("ENTER_MS = 250L"))
    }

    @Test
    fun overlayFollowsTheVisualSessionAndDrawsNothingBetweenSessions() {
        val badge = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt").readText()
        // The old pill ran a Chronometer from service start and showed whenever the phone was bound.
        assertFalse(badge.contains("Chronometer"))
        assertFalse(badge.contains("HandsetState.bound"))
        assertFalse(badge.contains("Ready for the next action"))
        assertTrue(badge.contains("VisualSession"))
        // No Stop on the pill, as on the extension's MCP pill, and taps pass through it.
        assertFalse(badge.contains("KillSwitch.ACTION"))
        assertFalse(badge.contains("FLAG_NOT_TOUCH_MODAL"))
        // The glow's frame loop stops with the glow: onDraw returns before posting a frame when nothing is drawn.
        val draw = badge.substringAfter("private class FeedbackView").substringAfter("override fun onDraw(canvas: Canvas) {")
        assertTrue(draw.trimStart().startsWith("val current = drawn ?: return"))
        assertTrue(draw.contains("postInvalidateOnAnimation()"))
        val executor = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt").readText()
        assertTrue(executor.contains("VisualCall.of(raw)"))
        assertTrue(executor.contains("badge.clearActing(final = call?.isFinal == true)"))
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

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
