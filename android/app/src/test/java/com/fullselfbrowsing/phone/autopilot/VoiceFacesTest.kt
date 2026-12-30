package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.autopilot.VoiceFace.Line
import com.fullselfbrowsing.phone.autopilot.VoiceFace.Look
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the voice pill says when, after the design's own run through a task (`Continuous voice/Loop.dc.html`). Phase 14. */
class VoiceFacesTest {
    private var now = 10_000L
    private val faces = VoiceFaces { now }
    private val face get() = faces.view().first
    private val line get() = face?.line

    @Test
    fun aTaskFromTheFirstWordToListeningAgain() {
        assertEquals(VoiceFace(Look.LISTENING, Line.Listening), face)
        faces.hearing(true)
        assertTrue("the bars know before the words do", face!!.heard)
        faces.said("Set a 10  minute timer")
        assertEquals(Line.Said("Set a 10 minute timer"), line)
        faces.began(now)
        faces.hearing(false)
        faces.said("")
        assertEquals(VoiceFace(Look.THINKING, Line.Thinking, since = 10_000), face)
        faces.step(Step(true, "get_page_snapshot"))
        assertEquals(VoiceFace(Look.ACTING, Line.Does("get_page_snapshot", ""), since = 10_000), face)
        faces.step(Step(false))
        assertEquals("what it did last stays while the model chooses", Line.Does("get_page_snapshot", ""), line)
        assertEquals(Look.THINKING, face!!.look)
        now += 4_000
        faces.said("Actually, make it 20")
        assertEquals(Line.Said("Actually, make it 20"), line)
        assertEquals("the time goes on", 10_000L, face!!.since)
        faces.said("")
        faces.took("20 minutes")
        assertEquals(Line.Took("20 minutes"), line)
        now += 500
        faces.step(Step(true, "click", "Starting the timer"))
        assertEquals("long enough to be read", Line.Took("20 minutes") to 15_500L, line to faces.view().second)
        now += 1_000
        assertEquals(Line.Does("click", "Starting the timer"), line)
        faces.ended(Ending(Ending.Outcome.SUCCESS, "complete_task", "Done"))
        assertEquals(VoiceFace(Look.DONE, Line.Done, tookMs = 5_500) to now + VoiceFaces.DONE_MS, faces.view())
        now += VoiceFaces.DONE_MS
        assertEquals(VoiceFace(Look.LISTENING, Line.Listening) to null, faces.view())
    }

    @Test
    fun anAnswerStandsAsLongAsItTakesToRead() {
        faces.began(now)
        faces.ended(Ending(Ending.Outcome.SUCCESS, "complete_task", "x".repeat(100)))
        assertEquals(now + 10_000, faces.view().second)
        faces.said("And tomorrow")
        assertEquals("the user goes first", Line.Said("And tomorrow"), line)
        faces.said("")
        assertEquals(Line.Answer("x".repeat(100)), line)
        faces.read()
        assertEquals(Line.Listening, line)
        faces.began(now)
        faces.ended(Ending(Ending.Outcome.SUCCESS, "complete_task", "x".repeat(5_000)))
        assertEquals(now + VoiceFaces.READ_MAX_MS, faces.view().second)
    }

    @Test
    fun whatEndedOtherwiseSaysWhy() {
        for ((ending, look, line) in listOf(
            Triple(Ending(Ending.Outcome.PARTIAL, "blocked", "It is in the cart.", "The shop asks for a code."), Look.PARTIAL, Line.Answer("It is in the cart.\nThe shop asks for a code.")),
            Triple(Ending(Ending.Outcome.FAILED, "fail_task", "", "", ""), Look.FAILED, Line.Why("fail_task")),
            Triple(Ending(Ending.Outcome.FAILED, Ending.CREDIT), Look.FAILED, Line.Why(Ending.CREDIT)),
            Triple(Ending(Ending.Outcome.STOPPED, Ending.TIME, "Half of the list is read."), Look.PARTIAL, Line.Answer("Half of the list is read.")),
        )) {
            faces.began(now)
            faces.ended(ending)
            assertEquals(ending.toString(), look to line, face!!.look to face!!.line)
        }
    }

    @Test
    fun aPauseShowsUntilItIsOver() {
        faces.paused(true)
        assertEquals("with nothing at work a touch pauses nothing", Line.Listening, line)
        faces.began(now)
        assertEquals(Look.PAUSED to Line.Paused, face!!.look to line)
        faces.paused(false)
        assertEquals(Line.Thinking, line)
    }

    @Test
    fun aDroppedTaskAndAStop() {
        faces.began(now)
        faces.dropped()
        assertEquals(VoiceFace(Look.LISTENING, Line.Listening), face)
        faces.began(now)
        now += 3_000
        faces.stopped()
        assertEquals(VoiceFace(Look.STOPPED, Line.Stopped, tookMs = 3_000), face)
        now += VoiceFaces.STOPPED_MS
        assertEquals(Line.Listening, line)
    }

    @Test
    fun onceTheMicrophoneIsClosedThePillGoes() {
        faces.silenced(true)
        assertEquals(Line.Silenced, line)
        faces.closed(null)
        assertEquals(Line.Off, line)
        now += VoiceFaces.STOPPED_MS
        assertNull(face)

        val busy = VoiceFaces { now }
        busy.began(now)
        busy.closed(null)
        assertEquals("a task goes on after goodbye", Line.Thinking, busy.view().first?.line)
        busy.ended(Ending(Ending.Outcome.SUCCESS, "complete_task", "Done."))
        assertEquals(Line.Done, busy.view().first?.line)
        now += VoiceFaces.DONE_MS
        assertNull(busy.view().first)

        val refused = VoiceFaces { now }
        refused.closed("auth")
        assertEquals(Line.Why("auth"), refused.view().first?.line)
        assertFalse(refused.view().first!!.heard)
    }

    // ---- the voice lock (issue 250) ----

    @Test
    fun nothingMovesForAVoiceItDoesNotKnow() {
        val still = faces.view()
        faces.unknown(true)
        faces.hearing(true)
        assertEquals("as if nobody spoke", still, faces.view())
        faces.unknown(false)
        assertTrue("until it is the one voice listens to", face!!.heard)
        faces.unknown(true)
        assertEquals("and again once somebody else talks over them", still, faces.view())
        faces.hearing(false)
        faces.unknown(false)
        assertEquals(still, faces.view())
    }

    @Test
    fun norDuringATaskNorOverItsAnswer() {
        faces.began(now)
        faces.step(Step(true, "click", "Starting the timer"))
        val works = faces.view()
        faces.unknown(true)
        faces.hearing(true)
        assertEquals(works, faces.view())
        faces.ended(Ending(Ending.Outcome.SUCCESS, "complete_task", "x".repeat(100)))
        assertEquals(Line.Answer("x".repeat(100)) to now + 10_000, line to faces.view().second)
        assertFalse(face!!.heard)
        faces.said("Make it 20")
        assertEquals("the user's words, which are being sorted, still show", Line.Said("Make it 20"), line)
        assertFalse(face!!.heard)
    }

    @Test
    fun anAnswerStandsAsMuchLongerAsALockThatFailsCoversIt() {
        faces.began(now)
        faces.ended(Ending(Ending.Outcome.SUCCESS, "complete_task", "x".repeat(100)))
        val until = now + 10_000
        faces.unlocked()
        now += 1_000
        faces.unlocked()
        assertEquals(Line.Unlocked, line)
        now += VoiceFaces.UNLOCKED_MS
        assertEquals(Line.Answer("x".repeat(100)) to until + VoiceFaces.UNLOCKED_MS + 1_000, line to faces.view().second)
        faces.unlocked()
        faces.read()
        now += VoiceFaces.UNLOCKED_MS
        assertEquals("what was read does not come back", Line.Listening, line)
    }

    @Test
    fun theUsersWordsShowOverWhatTheLockHasToSay() {
        faces.unlocked()
        faces.said("Find a kettle")
        assertEquals(Line.Said("Find a kettle"), line)
    }

    @Test
    fun aNoticeOfTheLockEndsWhereItBelongs() {
        faces.unlocked()
        now += VoiceFaces.UNLOCKED_MS
        faces.began(now)
        assertEquals(Line.Thinking, line)
        faces.ended(Ending(Ending.Outcome.SUCCESS, "complete_task", "It is 20 degrees."))
        assertEquals(Line.Answer("It is 20 degrees."), line)
        faces.read()
        faces.silenced(true)
        assertEquals(Line.Silenced, line)
        faces.unlocked()
        faces.closed(null)
        assertEquals(Line.Off, line)
    }

    @Test
    fun aLockThatDoesNotWorkIsSaid() {
        faces.unlocked()
        assertEquals(Line.Unlocked to now + VoiceFaces.UNLOCKED_MS, line to faces.view().second)
        // The sentence was heard, so it soon begins a task.
        now += 1_000
        faces.began(now)
        assertEquals(Line.Unlocked, line)
        now += VoiceFaces.NOTE_MS
        faces.step(Step(true, "click", "Starting the timer"))
        now += VoiceFaces.NOTE_MS
        assertEquals(Line.Does("click", "Starting the timer"), line)
        faces.unlocked()
        assertEquals("and during one", Line.Unlocked, line)
        now += VoiceFaces.UNLOCKED_MS
        faces.dropped()
        assertEquals(Line.Listening, line)
    }

    /** Only the saved voice was to be heard, so the sentence went, and the task its first words had begun went with it. */
    @Test
    fun whyATaskWentWithItsSentenceIsStillToBeRead() {
        faces.said("Open the clock")
        faces.began(now)
        faces.said("")
        now += 500
        faces.unlocked()
        faces.dropped()
        assertEquals(Line.Unlocked to now + VoiceFaces.UNLOCKED_MS, line to faces.view().second)
        now += VoiceFaces.UNLOCKED_MS
        assertEquals(Line.Listening, line)
        faces.began(now)
        faces.took("and set a timer")
        faces.dropped()
        assertEquals("another note goes with its task", Line.Listening, line)
    }

    @Test
    fun theWayToLetEverybodyInIsThereWhileFsbListensToOne() {
        assertFalse(face!!.locked)
        faces.locked(true)
        assertTrue(face!!.locked)
        faces.began(now)
        assertTrue(face!!.locked)
        faces.closed(null)
        assertFalse("nobody is heard any more", face!!.locked)
    }
}
