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
        val painter = repoFile("$shell/PlaybackPainter.kt").readText()
        assertTrue(painter.contains("FeedbackPainter"))
        assertTrue(player.contains("withFrameNanos"))
        assertTrue(painter.contains("story.stateAt(t, look.animate)"))
        // The stage and the full screen show the same picture.
        assertTrue(player.contains("painter.draw(canvas.nativeCanvas, size.width, size.height, position.longValue, look, bars)"))
    }

    @Test fun thePlayerDrawsTheStatusPillLastFromThePosition() {
        // Quick task 261221-84k: the stills hold no pill, because a capture clears the overlay.
        val source = repoFile("$shell/PlaybackPainter.kt").readText()
        val draw = source.substringAfter("    fun draw(").substringBefore("\n    }\n")
        val pill = draw.indexOf("reel.draw(this, t, pill)")
        assertTrue(draw.indexOf("feedback.edge(") in 0 until draw.indexOf("feedback.mark("))
        assertTrue(draw.indexOf("feedback.mark(") in 0 until pill)
        // Inside the block that maps the recorded screen to the stage, so the pill scales with the still.
        assertTrue(draw.indexOf("canvas.withSave {") in 0 until pill)
        // It follows the settings the live pill follows, as the highlights and ripples do.
        assertTrue(draw.contains("look.pill, look.highlights, look.animate"))
        assertTrue(repoFile("$shell/RecordingPlayer.kt").readText()
            .contains("PlaybackPainter.Look(PillPosition.of(look.pillPosition), look.highlights, look.ripples, animate)"))
    }

    @Test fun thePlayerHasNoWayToActOnThePhone() {
        val player = repoFile("$shell/RecordingPlayer.kt").readText() + repoFile("$shell/PlaybackPainter.kt").readText()
        for (needle in listOf("dispatchGesture", "performAction", "GestureSink", "BridgeClient", "ACTION_SEND",
            "Intent(", "PhoneAccessibilityService", "startActivity")) {
            assertFalse(needle, player.contains(needle))
        }
    }

    @Test fun theProductAccentNeverAppearsInThePlayerOrItsCopy() {
        for (name in listOf("RecordingPlayer.kt", "PlaybackPainter.kt", "PlaybackCopy.kt")) {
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

    @Test fun theFullScreensOneSpeedButtonGoesThroughThemAll() {
        var speed = 1f
        val seen = List(PlaybackCopy.speeds.size) { speed = PlaybackCopy.nextSpeed(speed); PlaybackCopy.labelOf(speed) }
        assertEquals(listOf("2×", "4×", "0.5×", "1×"), seen)
        assertEquals("Speed, 0.5×", PlaybackCopy.speedSaid(.5f))
    }

    @Test fun aSavedVideoIsDrawnByThePlayersOwnPainter() {
        val save = repoFile("$shell/SaveVideo.kt").readText()
        assertTrue(save.contains("PlaybackPainter(record, story, request.slate"))
        assertEquals("Saving video… 64%", PlaybackCopy.saving(64))
        // Only a full phone gets the advice to free up space.
        assertEquals("Could not save the video. Free up some space.", PlaybackCopy.notSaved(noSpace = true))
        assertEquals("Could not save the video.", PlaybackCopy.notSaved(noSpace = false))
        // TalkBack does not read every percent.
        assertTrue(save.contains("MessageBar(PlaybackCopy.saving(save.percent), modifier, \"Cancel\", PlaybackCopy.SAVING_SAID)"))
        // A video the person chose to save goes on when they close the player, and its message follows them.
        assertTrue(repoFile("$shell/ControlPanel.kt").readText().contains("else SaveMessage(foot)"))
    }

    @Test fun aRowSaysHowMuchSpaceARecordingTakesAndHowManyActionsItHas() {
        assertEquals("2 KB · 1 action", PlaybackCopy.rowDetail(2048, 1))
        assertEquals("1 KB · 0 actions", PlaybackCopy.rowDetail(1, 0))
        assertEquals("1.4 MB · 3 actions", PlaybackCopy.rowDetail(1_468_006, 3))
        assertEquals("No recording · 1 action", PlaybackCopy.rowDetail(null, 1))
    }

    @Test fun aSessionIsNamedByItsTimeAndItsApp() {
        val at = java.time.LocalDateTime.of(2026, 12, 21, 1, 2).toInstant(java.time.ZoneOffset.UTC).toEpochMilli()
        assertEquals("Dec 21, 1:02 AM", Dates.dayAndTime(at, hour24 = false, zone = java.time.ZoneOffset.UTC))
        assertEquals("Dec 21, 01:02", Dates.dayAndTime(at, hour24 = true, zone = java.time.ZoneOffset.UTC))
        val player = repoFile("$shell/RecordingPlayer.kt").readText()
        // The app's name, never its package.
        assertTrue(player.contains("val app = appLabels(listOf(pkg))[pkg].orEmpty()") && player.contains("sessionTitle(it.startedAt, app)"))
    }

    @Test fun aRowIsSwipedAwayAndEveryWayToDeleteHasUndo() {
        val sessions = repoFile("$shell/SessionsTab.kt").readText()
        assertTrue(sessions.contains("Recorded on this phone. Playback is look-only."))
        val row = sessions.substringAfter("private fun SessionRow(").substringBefore("\n}\n")
        // The swipe, TalkBack's action and a keyboard's Delete key all go through the same bin.
        assertTrue(row.contains("if (leaves) delete()"))
        assertTrue(row.contains("CustomAccessibilityAction(DELETE) { delete(); true }"))
        assertTrue(row.contains("event.key == Key.Delete || event.key == Key.Backspace"))
        assertTrue(sessions.contains("private val SWIPE = 112.dp"))
        assertFalse(sessions.contains("AlertDialog"))
        val panel = repoFile("$shell/ControlPanel.kt").readText()
        assertTrue(panel.contains("LifecycleEventEffect(Lifecycle.Event.ON_STOP) { bin.empty() }"))
        assertTrue(panel.contains("onDispose { bin.empty() }"))
        // Kept above the player, so watching another session does not end the wait early.
        assertTrue(panel.indexOf("UndoTime(bin)") < panel.indexOf("RecordingPlayer(open)"))
    }

    @Test fun safeguardSaysHowLongRecordingsAreKept() {
        // Quick task 261216-hhy: the line names the retention chosen in Settings, 30 days by default.
        val panel = repoFile("$shell/SafeguardTab.kt").readText()
        assertTrue(panel.contains("PlaybackCopy.kept(phoneSettings().retentionDays)"))
        assertFalse(panel.contains("kept on this phone for 30 days"))
        assertEquals("Screenshots of each agent action are kept on this phone for 30 days. Turn off Record sessions in Settings to stop.",
            PlaybackCopy.kept(30))
        assertTrue(PlaybackCopy.kept(7).contains("kept on this phone for 7 days."))
        assertTrue(PlaybackCopy.kept(90).contains("kept on this phone for 90 days."))
        assertFalse(panel.contains("Replays ask you first"))
    }

    @Test fun theFullScreensControlsHideOnlyWhilePlayingAndNeverUnderTalkBack() {
        val full = repoFile("$shell/RecordingPlayer.kt").readText().substringAfter("private fun FullScreen(").substringBefore("\n}\n")
        assertTrue(full.contains("if (!playback.playing) controls = true"))
        assertTrue(full.contains("controls && !held && context.getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled != true"))
        assertTrue(full.contains("PlaybackCopy.HIDE_CONTROLS else PlaybackCopy.SHOW_CONTROLS"))
    }

    @Test fun theTransportIconsShareTheStrokeStyle() {
        for (icon in listOf("ic_play", "ic_pause", "ic_previous", "ic_next", "ic_full_screen", "ic_exit_full_screen", "ic_download", "ic_check")) {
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
