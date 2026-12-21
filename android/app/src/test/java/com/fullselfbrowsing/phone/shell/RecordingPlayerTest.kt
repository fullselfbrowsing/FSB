package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.record.RecordingTimeline
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class RecordingPlayerTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    @Test fun thePlayerDrawsTheOverlayOnTheFrameClockFromThePosition() {
        val player = repoFile("$shell/RecordingPlayer.kt").readText()
        assertTrue(player.contains("FeedbackPainter"))
        assertTrue(player.contains("withFrameNanos"))
        assertTrue(player.contains("stateAt"))
    }

    @Test fun thePlayerDrawsTheStatusPillLastFromThePosition() {
        // Quick task 261221-84k: the stills hold no pill, because a capture clears the overlay.
        val stage = repoFile("$shell/RecordingPlayer.kt").readText()
            .substringAfter("private fun ColumnScope.Stage(").substringBefore("\n}\n")
        val pill = stage.indexOf("reel?.draw(this, position.longValue, pillLook)")
        assertTrue(stage.indexOf("painter.edge(") in 0 until stage.indexOf("painter.mark("))
        assertTrue(stage.indexOf("painter.mark(") in 0 until pill)
        // Inside the block that maps the recorded screen to the stage, so the pill scales with the still.
        assertTrue(stage.indexOf("native.withSave {") in 0 until pill)
        // It follows the settings the live pill follows, as the highlights and ripples do.
        assertTrue(stage.contains("PillPosition.of(look.pillPosition), look.highlights, animate"))
    }

    @Test fun thePlayerHasNoWayToActOnThePhone() {
        val player = repoFile("$shell/RecordingPlayer.kt").readText()
        for (needle in listOf("dispatchGesture", "performAction", "GestureSink", "BridgeClient", "ACTION_SEND",
            "Intent(", "PhoneAccessibilityService", "startActivity")) {
            assertFalse(needle, player.contains(needle))
        }
    }

    @Test fun theProductAccentNeverAppearsInThePlayerOrItsCopy() {
        for (name in listOf("RecordingPlayer.kt", "PlaybackCopy.kt")) {
            assertFalse(name, repoFile("$shell/$name").readText().contains("ff6b35", ignoreCase = true))
        }
    }

    @Test fun eachSlateNamesItsReason() {
        val reasons = mapOf(
            RecordingTimeline.SECRET to "a password or code was on screen",
            RecordingTimeline.FSB to "an FSB screen was open",
            RecordingTimeline.LOCKED to "the phone was locked",
            RecordingTimeline.BLOCKED_APP to "an app set to Off or Ask, the recent apps screen, or a window the phone could not read was on screen",
            RecordingTimeline.PAUSED to "you paused the agent",
            RecordingTimeline.LIMIT to "the recording reached its size limit",
            RecordingTimeline.UNAVAILABLE to "the screen could not be captured",
        )
        assertEquals(7, reasons.size)
        reasons.forEach { (reason, words) -> assertEquals("Nothing was recorded here: $words", PlaybackCopy.slate(reason)) }
        assertEquals("Nothing was recorded here: the screen could not be captured", PlaybackCopy.slate("something-new"))
        assertEquals("Nothing was recorded here: the screen could not be captured", PlaybackCopy.slate(null))
    }

    @Test fun theFootnoteSaysPlaybackIsLookOnly() {
        assertEquals("Playback is look-only: nothing here can tap, type or send on this phone.", PlaybackCopy.footnote)
    }

    @Test fun speedsRoundTripAndOneTimesIsTheFallback() {
        assertEquals(listOf("0.5×", "1×", "2×", "4×"), PlaybackCopy.speeds)
        for (label in PlaybackCopy.speeds) assertEquals(label, PlaybackCopy.labelOf(PlaybackCopy.speedOf(label)))
        assertEquals(1f, PlaybackCopy.speedOf("1×"))
        assertEquals("1×", PlaybackCopy.labelOf(3f))
    }

    @Test fun aRowSaysHowManyStillsAndHowMuchSpace() {
        assertEquals("1 still · 2 KB", PlaybackCopy.size(1, 2048))
        assertEquals("1 still · 1 KB", PlaybackCopy.size(1, 1))
        assertEquals("30 stills · 2.5 MB", PlaybackCopy.size(30, 2_621_440))
        assertEquals("0 stills · 1 KB", PlaybackCopy.size(0, 0))
    }

    @Test fun theSessionsTabOffersWatchAndAskedDelete() {
        val panel = repoFile("$shell/SessionsTab.kt").readText() + repoFile("$shell/SafeguardTab.kt").readText()
        assertTrue(panel.contains("Recorded on this phone. Playback is look-only."))
        assertTrue(panel.contains("\"Watch\""))
        assertTrue(panel.contains("Delete this session?"))
        assertTrue(panel.contains("Its recording is removed from this phone."))
        assertTrue(panel.contains("No recording is kept for this session."))
        // Quick task 261216-hhy: the Rules line names the retention chosen in Settings, 30 days by default.
        assertTrue(panel.contains("PlaybackCopy.kept(phoneSettings().retentionDays)"))
        assertFalse(panel.contains("kept on this phone for 30 days"))
        assertEquals("Screenshots of each agent action are kept on this phone for 30 days. Turn off Record sessions in Settings to stop.",
            PlaybackCopy.kept(30))
        assertTrue(PlaybackCopy.kept(7).contains("kept on this phone for 7 days."))
        assertTrue(PlaybackCopy.kept(90).contains("kept on this phone for 90 days."))
        assertFalse(panel.contains("Replays ask you first"))
    }

    @Test fun theTransportIconsShareTheStrokeStyle() {
        for (icon in listOf("ic_play", "ic_pause", "ic_previous", "ic_next")) {
            val xml = repoFile("android/app/src/main/res/drawable/$icon.xml").readText()
            assertTrue(icon, xml.contains("android:viewportWidth=\"24\""))
            assertTrue(icon, xml.contains("android:strokeWidth=\"1.8\""))
            assertFalse(icon, xml.contains("fillColor"))
        }
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
