package com.fullselfbrowsing.phone.record

import com.fullselfbrowsing.phone.indicator.FeedbackPainter
import org.junit.Assert.*
import org.junit.Test

class StoryboardTest {
    @Test fun aFrameAdvancesPlaybackByItsLengthTimesTheSpeedAndALongGapDoesNotSkipAhead() {
        assertEquals(16.0, Storyboard.advance(16_000_000, 1f), 1e-9)
        assertEquals(64.0, Storyboard.advance(16_000_000, 4f), 1e-9)
        assertEquals(8.0, Storyboard.advance(16_000_000, .5f), 1e-9)
        assertEquals(100.0, Storyboard.advance(300_000_000_000, 1f), 1e-9)
        assertEquals(400.0, Storyboard.advance(300_000_000_000, 4f), 1e-9)
        assertEquals(0.0, Storyboard.advance(-5_000_000, 1f), 1e-9)
    }

    private val id = "6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b"
    private val frames = listOf(
        RecordedFrame(0, "0001.webp", null, 1080, 2400),
        RecordedFrame(1_300, "0002.webp", null, 1080, 2400),
        RecordedFrame(2_600, slate = RecordingTimeline.SECRET),
        RecordedFrame(4_000, "0003.webp", null, 1080, 2400),
    )
    private val actions = listOf(
        RecordedAction(100, "click", "Tapped control", "com.android.settings", Box(10, 20, 110, 80), 60, 50, true, true),
        RecordedAction(1_400, "click", "Tapped control", "com.android.settings", Box(10, 20, 110, 80), 60, 50, true, true),
        RecordedAction(7_400, "press_key", "Interacted with the app", "com.android.settings"),
    )
    private val board = Storyboard(RecordingTimeline(id, 0, 1080, 2400, 2f, frames, actions))
    private fun beat(index: Int) = Storyboard.LEAD_MS + index * Storyboard.BEAT_MS

    @Test fun theDurationIsALeadABeatPerActionAndATail() {
        assertEquals(400L + 3 * 1600 + 600, board.durationMs)
        assertEquals(listOf(400L, 2000L, 3600L), board.ticks)
    }

    @Test fun theLeadShowsTheFirstScreenWithNoAction() {
        assertEquals(StoryState(0, -1, 0f, -1, -1, false), board.stateAt(0))
    }

    @Test fun theHighlightRunsAsLongAsItDoesLive() {
        val start = board.stateAt(beat(0) + 250)
        assertEquals(0L, start.markAgeMs)
        assertTrue(start.acting)
        assertEquals(0, start.base)
        assertEquals(FeedbackPainter.MARK_MS - 1, board.stateAt(beat(0) + 1_099).markAgeMs)
        assertEquals(-1L, board.stateAt(beat(0) + 1_100).markAgeMs)
        assertFalse(board.stateAt(beat(0) + 1_100).acting)
        assertEquals(-1L, board.stateAt(beat(0) + 249).markAgeMs)
    }

    @Test fun theScreenAfterTheActionFadesInHalfwayThroughTheCrossfade() {
        val middle = board.stateAt(beat(0) + 1_225)
        assertEquals(0, middle.base)
        assertEquals(1, middle.over)
        assertEquals(.5f, middle.fade, 1e-6f)
        assertEquals(StoryState(1, -1, 0f, 0, -1, false), board.stateAt(beat(0) + 1_350))
    }

    @Test fun aBeatOpensWithAFadeOnlyWhenItsScreenDiffersFromTheLastOneShown() {
        assertEquals(-1, board.stateAt(beat(1) + 100).over)
        val settle = board.stateAt(beat(2) + 125)
        assertEquals(2, settle.base)
        assertEquals(3, settle.over)
        assertEquals(.5f, settle.fade, 1e-6f)
        assertEquals(3, board.stateAt(beat(2) + 250).base)
    }

    @Test fun anActionWithNoLaterScreenNeverFades() {
        for (t in beat(2) + 250 until board.durationMs) {
            val state = board.stateAt(t)
            assertEquals(t.toString(), 3, state.base)
            assertEquals(t.toString(), -1, state.over)
        }
    }

    @Test fun aSlateHasNoHighlight() {
        val slateFirst = Storyboard(RecordingTimeline(id, 0, 1080, 2400, 2f,
            listOf(RecordedFrame(0, slate = RecordingTimeline.FSB)), actions.take(1)))
        assertEquals(-1L, slateFirst.stateAt(beat(0) + 400).markAgeMs)
        assertEquals(-1L, board.stateAt(beat(2) + 400).markAgeMs)
    }

    @Test fun theSameTimeAlwaysGivesTheSameState() {
        val times = (0..board.durationMs step 7).toList()
        val forward = times.map { board.stateAt(it) }
        board.stateAt(3_333)
        board.stateAt(12)
        val backward = times.reversed().map { board.stateAt(it) }.reversed()
        assertEquals(forward, backward)
        assertEquals(forward, times.map { Storyboard(RecordingTimeline(id, 0, 1080, 2400, 2f, frames, actions)).stateAt(it) })
    }

    @Test fun withAnimationsOffStillsCutAndTheHighlightHoldsStill() {
        for (t in 0..board.durationMs) {
            val state = board.stateAt(t, animate = false)
            assertTrue(t.toString(), state.fade == 0f || state.fade == 1f)
            if (state.acting && state.markAgeMs >= 0) assertEquals(0L, state.markAgeMs)
        }
        assertEquals(0f, board.stateAt(beat(0) + 1_224, animate = false).fade)
        assertEquals(1f, board.stateAt(beat(0) + 1_225, animate = false).fade)
        assertEquals(0L, board.stateAt(beat(0) + 1_000, animate = false).markAgeMs)
    }

    @Test fun previousAndNextLandOnBeats() {
        assertEquals(400L, board.next(0))
        assertEquals(2000L, board.next(400))
        assertEquals(board.durationMs, board.next(beat(2) + 10))
        assertEquals(2000L, board.previous(2_500))
        assertEquals(400L, board.previous(2_100))
        assertEquals(0L, board.previous(500))
        assertEquals(400L, board.previous(800))
        assertEquals(3600L, board.previous(board.durationMs))
        assertEquals(0L, board.previous(0))
    }

    @Test fun timeOutsideThePlaybackIsClamped() {
        assertEquals(board.stateAt(0), board.stateAt(-500))
        assertEquals(board.stateAt(board.durationMs), board.stateAt(board.durationMs + 10_000))
        assertEquals(2, board.actionAt(board.durationMs + 1))
        assertEquals(-1, board.actionAt(-1))
    }

    @Test fun aRecordingWithNoActionShowsItsLastScreen() {
        val quiet = Storyboard(RecordingTimeline(id, 0, 1080, 2400, 2f, frames, emptyList()))
        assertEquals(Storyboard.LEAD_MS + Storyboard.TAIL_MS, quiet.durationMs)
        assertEquals(3, quiet.stateAt(0).base)
        assertTrue(quiet.ticks.isEmpty())
        assertEquals(quiet.durationMs, quiet.next(0))
        val empty = Storyboard(RecordingTimeline(id, 0, 1080, 2400, 2f, emptyList(), actions))
        assertEquals(-1, empty.stateAt(beat(1) + 300).base)
    }

    @Test fun theCaptionCarriesTheRealTimeOfTheAction() {
        assertEquals("0:07", board.elapsedLabel(2))
        assertEquals("0:00", board.elapsedLabel(0))
        assertEquals("1:05", Storyboard.clock(65_900))
    }
}
