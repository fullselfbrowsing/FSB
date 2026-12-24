package com.fullselfbrowsing.phone.indicator

import com.fullselfbrowsing.phone.indicator.VisualSession.Glow
import com.fullselfbrowsing.phone.indicator.VisualSession.Result
import com.fullselfbrowsing.phone.indicator.VisualSession.Tone
import com.fullselfbrowsing.phone.record.RecordedPill
import com.fullselfbrowsing.phone.shell.NoticeCopy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The phone overlay follows the Chrome extension's MCP visual session (design-system/surfaces/overlays.md), but for when
 * it leaves: after 18 quiet seconds, and at once when the phone locks (quick task 261223-jov).
 */
class VisualSessionTest {
    private var clock = 10_000L

    /** How long the phone has slept: the screen's own clock stands still meanwhile. */
    private var slept = 0L
    private val session = VisualSession(now = { clock }, real = { clock + slept })

    private fun call(reason: String, final: Boolean = false, client: String = "Claude") = VisualCall(reason, client, final)

    /** One action call: tick, run for [runMs], end. */
    private fun act(reason: String, runMs: Long = 400, final: Boolean = false) {
        session.tick(call(reason, final))
        session.actionStarted()
        clock += runMs
        session.actionEnded(final)
    }

    private fun at(ms: Long): VisualSession.View {
        clock = ms
        session.advance()
        return session.view()
    }

    /** Nothing of the overlay is on the screen, and it has nothing to say on a locked phone's tab either. */
    private fun assertOffTheScreen(view: VisualSession.View) {
        assertFalse(view.pill)
        assertNull(view.glow)
        assertNull(view.motion)
        assertFalse(view.folded)
        assertEquals("", view.status)
        assertEquals("", view.time)
    }

    @Test
    fun nothingShowsAndNothingWakesBeforeTheFirstCall() {
        val view = session.view()
        assertFalse(view.pill)
        assertNull(view.glow)
        assertEquals(-1L, view.wakeAt)
    }

    @Test
    fun theFirstCallStartsTheSessionWithTheClientAndReason() {
        session.tick(call("Opening WhatsApp to reply to Rory"))
        val view = session.view()
        assertTrue(view.pill)
        assertEquals("CLAUDE", view.title)
        assertEquals("Opening WhatsApp to reply to Rory", view.status)
        assertEquals("0:00", view.time)
        assertEquals(Tone.THINKING, view.tone)
        assertEquals(Glow.THINKING, view.glow)
        assertFalse(view.folded)
    }

    @Test
    fun theActionTurnsThePillAndGlowToActing() {
        session.tick(call("Tapping Send"))
        session.actionStarted()
        val view = session.view()
        assertEquals(Tone.ACTING, view.tone)
        assertEquals(Glow.ACTING, view.glow)
        session.actionEnded()
        assertEquals(Tone.THINKING, session.view().tone)
        assertEquals(Glow.THINKING, session.view().glow)
    }

    @Test
    fun theTimerCountsFromTheFirstCallInMinutesAndSeconds() {
        act("First")
        assertEquals("0:09", at(10_000L + 9_999L).time)
        clock = 10_000L + 59_000L
        act("Second")
        clock = 10_000L + 110_000L
        act("Third")
        assertEquals("2:05", at(10_000L + 125_000L).time)
    }

    @Test
    fun laterCallsKeepTheFirstClientAndReplaceTheStatusOnTheWriteCadence() {
        act("Opening WhatsApp")
        // 400 ms after the first write: the new line waits out the 1.2 s dwell (`_scheduleTextWrite`).
        session.tick(call("Typing the reply", client = "Codex"))
        assertEquals("CLAUDE", session.view().title)
        assertEquals("Opening WhatsApp", session.view().status)
        assertEquals("Opening WhatsApp", at(10_000L + VisualSession.MIN_DISPLAY_MS - 1).status)
        assertEquals("Typing the reply", at(10_000L + VisualSession.MIN_DISPLAY_MS).status)
    }

    @Test
    fun theFirstWriteIsImmediateAndABurstIsCoalescedToTheLatestLine() {
        session.tick(call("Opening WhatsApp"))
        assertEquals("Opening WhatsApp", session.view().status)
        clock += 100
        session.tick(call("Finding Rory"))
        clock += 100
        session.tick(call("Opening the chat"))
        // One write is held for the dwell; it takes whatever line is wanted when it comes due.
        assertEquals("Opening WhatsApp", at(11_000L).status)
        assertEquals(10_000L + VisualSession.MIN_DISPLAY_MS, session.view().wakeAt)
        assertEquals("Opening WhatsApp", at(10_000L + VisualSession.MIN_DISPLAY_MS - 1).status)
        assertEquals("Opening the chat", at(10_000L + VisualSession.MIN_DISPLAY_MS).status)
    }

    @Test
    fun aWriteAfterTheDwellIsImmediateAndAResultNeverWaits() {
        session.tick(call("Opening WhatsApp"))
        clock += VisualSession.MIN_DISPLAY_MS
        session.tick(call("Typing the reply"))
        assertEquals("Typing the reply", session.view().status)
        clock += 100
        session.tick(call("Tapping Send"))
        assertEquals("Typing the reply", session.view().status)
        session.finish(Result.DONE)
        assertEquals(NoticeCopy.PILL_DONE, session.view().status)
        assertEquals(Tone.DONE, session.view().tone)
    }

    @Test
    fun aRecordingGetsTheLineTheAgentAskedForNotTheOneThePillStillHolds() {
        assertNull(session.recorded())
        act("Opening WhatsApp")
        assertEquals(RecordedPill("CLAUDE", "Opening WhatsApp", 400), session.recorded())
        clock += 300
        session.tick(call("Typing the reply"))
        session.actionStarted()
        // The write cadence holds the new line back, and the step being recorded is the new one.
        assertEquals("Opening WhatsApp", session.view().status)
        assertEquals(RecordedPill("CLAUDE", "Typing the reply", 700), session.recorded())
        // A pause changes what the pill says, not what the agent was doing.
        session.setPaused(true)
        assertEquals("Typing the reply", session.recorded()?.status)
    }

    @Test
    fun aRecordingGetsNoPillOnceTheSessionHasEndedOrShowsItsResult() {
        act("Tapping Send", final = true)
        assertNull(session.recorded())
        act("Opening WhatsApp")
        session.finish(Result.DONE)
        assertTrue(session.view().pill)
        assertNull(session.recorded())
        // The next call starts a session of its own, with its own timer.
        clock += 500
        session.tick(call("Finding Rory"))
        assertEquals(RecordedPill("CLAUDE", "Finding Rory", 0), session.recorded())
        at(clock + VisualSession.DEATH_MS)
        assertNull(session.recorded())
    }

    @Test
    fun theFoldCountsFromTheHeldWriteNotTheCall() {
        session.tick(call("Opening WhatsApp"))
        clock += 400
        session.tick(call("Typing the reply"))
        val written = 10_000L + VisualSession.MIN_DISPLAY_MS
        assertFalse(at(written + VisualSession.FOLD_AFTER_MS - 1).folded)
        assertTrue(at(written + VisualSession.FOLD_AFTER_MS).folded)
    }

    @Test
    fun theStatusFoldsAfterTwoPointSixSecondsButNotWhileAnActionRuns() {
        session.tick(call("Reading the chat"))
        session.actionStarted()
        assertFalse(at(10_000L + 5_000L).folded)
        session.actionEnded()
        val ended = clock
        assertFalse(at(ended + VisualSession.FOLD_AFTER_MS - 1).folded)
        assertTrue(at(ended + VisualSession.FOLD_AFTER_MS).folded)
    }

    @Test
    fun everyWriteOpensTheFoldedPillTheSameLineIncluded() {
        act("Reading the chat")
        assertTrue(at(clock + VisualSession.FOLD_AFTER_MS).folded)
        // `_flushPendingText` opens the pill and arms the fold again on every write.
        session.tick(call("Reading the chat"))
        assertFalse(session.view().folded)
        assertTrue(at(clock + VisualSession.FOLD_AFTER_MS).folded)
        session.tick(call("Typing the reply"))
        assertFalse(session.view().folded)
        assertEquals("Typing the reply", session.view().status)
    }

    @Test
    fun aFrameKeepsThePillMovingForAMinuteFromItsStart() {
        session.tick(call("Reading the chat"))
        session.noteActivity(IconActivity.Form.ORBIT)
        assertEquals(VisualSession.Motion(IconActivity.Form.ORBIT, 10_000L), session.view().motion)
        // The same form keeps its start, so the bead does not jump back.
        clock += 5_000
        session.noteActivity(IconActivity.Form.ORBIT)
        assertEquals(10_000L, session.view().motion?.startedAt)
        // Another form starts over.
        clock += 1_000
        session.noteActivity(IconActivity.Form.SWEEP)
        assertEquals(VisualSession.Motion(IconActivity.Form.SWEEP, 16_000L), session.view().motion)
        val until = 16_000L + VisualSession.ACTIVITY_TTL_MS
        clock = until - 1
        session.tick(call("Still reading"))
        assertTrue(session.view().wakeAt <= until)
        assertEquals(IconActivity.Form.SWEEP, at(until - 1).motion?.form)
        assertNull(at(until).motion)
    }

    @Test
    fun thePillHoldsStillWithNoSessionAResultOrWhileWaiting() {
        session.noteActivity(IconActivity.Form.SWEEP)
        assertNull(session.view().motion)
        session.tick(call("Opening WhatsApp"))
        assertEquals(IconActivity.Form.SWEEP, session.view().motion?.form)
        session.setReconnecting(true)
        assertNull(session.view().motion)
        session.setReconnecting(false)
        session.finish(Result.DONE)
        assertNull(session.view().motion)
    }

    @Test
    fun theWakeTimeCoversTheFoldAndTheNextSecond() {
        session.tick(call("Reading the chat"))
        assertEquals(11_000L, session.view().wakeAt)
        clock = 11_000L
        session.advance()
        assertEquals(12_000L, session.view().wakeAt)
        clock = 12_000L
        session.advance()
        assertEquals(10_000L + VisualSession.FOLD_AFTER_MS, session.view().wakeAt)
    }

    @Test
    fun theOverlayLeavesEighteenSecondsAfterTheLastActionAndItsSessionAMinuteAfterIt() {
        act("Opening WhatsApp")
        session.noteActivity(IconActivity.Form.SWEEP)
        val ended = clock
        val last = at(ended + VisualSession.QUIET_MS - 1)
        assertTrue(last.pill)
        assertEquals(Glow.THINKING, last.glow)
        val away = at(ended + VisualSession.QUIET_MS)
        assertOffTheScreen(away)
        // Off the screen nothing ticks: it next wakes when the session is over.
        assertEquals(ended + VisualSession.DEATH_MS, away.wakeAt)
        assertTrue(session.running)
        assertEquals(-1L, at(ended + VisualSession.DEATH_MS).wakeAt)
        assertFalse(session.running)
    }

    @Test
    fun eachCallPushesTheEndBack() {
        act("Opening WhatsApp")
        clock += 15_000L
        act("Typing the reply")
        val ended = clock
        assertTrue(at(ended + VisualSession.QUIET_MS - 1).pill)
        assertOffTheScreen(at(ended + VisualSession.QUIET_MS))
    }

    @Test
    fun theNextActionWithinAMinuteBringsThePillBackAndItsTimerGoesOn() {
        act("Opening WhatsApp")
        assertOffTheScreen(at(40_000L))
        session.tick(call("Typing the reply", client = "Codex"))
        val back = session.view()
        assertTrue(back.pill)
        assertEquals(Glow.THINKING, back.glow)
        assertEquals("CLAUDE", back.title)
        assertEquals("Typing the reply", back.status)
        assertEquals("0:30", back.time)
        assertFalse(back.folded)
        // From here on it is a pill as any other: it folds, ticks and leaves again.
        assertEquals(41_000L, back.wakeAt)
        assertTrue(at(40_000L + VisualSession.FOLD_AFTER_MS).folded)
        assertOffTheScreen(at(40_000L + VisualSession.QUIET_MS))
    }

    @Test
    fun anActionAfterAMinuteStartsANewSession() {
        act("Opening WhatsApp")
        clock += VisualSession.DEATH_MS
        // No frame was drawn in between: the call itself finds the session over.
        session.tick(call("Typing the reply", client = "Codex"))
        assertEquals("CODEX", session.view().title)
        assertEquals("0:00", session.view().time)
    }

    @Test
    fun aReadKeepsTheOverlayUpButDoesNotBringItBack() {
        act("Opening WhatsApp")
        clock += 15_000L
        session.noteActivity(IconActivity.Form.ORBIT)
        val read = clock
        assertTrue(at(read + VisualSession.QUIET_MS - 1).pill)
        assertOffTheScreen(at(read + VisualSession.QUIET_MS))
        session.noteActivity(IconActivity.Form.ORBIT)
        assertOffTheScreen(at(clock))
        // It keeps the task's timer all the same, as it keeps the terminal's recording run.
        clock += VisualSession.DEATH_MS - 1
        session.tick(call("Typing the reply"))
        assertEquals(VisualSession.elapsed(clock - 10_000L), session.view().time)
    }

    @Test
    fun aCapabilityThatRanKeepsTheOverlayUpOrBringsItBackWithItsLastLine() {
        act("Looking up the address")
        clock += 10_000L
        session.noteWork()
        val ran = clock
        assertTrue(at(ran + VisualSession.QUIET_MS - 1).pill)
        assertOffTheScreen(at(ran + VisualSession.QUIET_MS))
        // The owner took longer than that to approve the next one.
        clock += 5_000L
        session.noteWork()
        val view = session.view()
        assertTrue(view.pill)
        assertFalse(view.folded)
        assertEquals("Looking up the address", view.status)
        assertEquals(VisualSession.elapsed(clock - 10_000L), view.time)
        assertEquals(Glow.THINKING, view.glow)
        assertOffTheScreen(at(clock + VisualSession.QUIET_MS))
    }

    @Test
    fun aCapabilityRaisesNoOverlayByItself() {
        session.noteWork()
        assertOffTheScreen(at(clock))
        act("Opening Maps")
        clock += VisualSession.DEATH_MS
        session.noteWork()
        assertOffTheScreen(at(clock))
    }

    @Test
    fun aLongActionIsNotEndedUnderneathItselfAndTheTimeCountsFromItsEnd() {
        session.tick(call("Uploading"))
        session.actionStarted()
        assertTrue(at(10_000L + VisualSession.DEATH_MS + 5_000L).pill)
        session.actionEnded()
        val ended = clock
        assertTrue(at(ended + VisualSession.QUIET_MS - 1).pill)
        assertOffTheScreen(at(ended + VisualSession.QUIET_MS))
    }

    @Test
    fun aPauseIsShownForItsOwnEighteenSecondsAndCallsMeanwhileDoNotHoldItUp() {
        act("Typing the reply")
        clock += 17_000L
        session.setPaused(true)
        val paused = clock
        // The agent keeps trying. Every action is refused, and a read is not work on the phone's behalf.
        clock += 10_000L
        session.noteActivity(IconActivity.Form.ORBIT)
        val last = at(paused + VisualSession.QUIET_MS - 1)
        assertEquals(NoticeCopy.PILL_PAUSED, last.status)
        assertNull(last.glow)
        assertOffTheScreen(at(paused + VisualSession.QUIET_MS))
        // Resume alone brings nothing back: the agent's next action does.
        session.setPaused(false)
        assertOffTheScreen(at(clock + 1_000L))
        session.tick(call("Tapping Send"))
        assertTrue(session.view().pill)
        assertEquals("Tapping Send", session.view().status)
        assertEquals(Glow.THINKING, session.view().glow)
    }

    @Test
    fun aResumeInTimeGivesTheAgentItsEighteenSecondsAgain() {
        act("Typing the reply")
        session.setPaused(true)
        clock += 17_000L
        session.setPaused(false)
        val resumed = clock
        assertEquals("Typing the reply", session.view().status)
        val last = at(resumed + VisualSession.QUIET_MS - 1)
        assertTrue(last.pill)
        assertEquals(Glow.THINKING, last.glow)
        assertOffTheScreen(at(resumed + VisualSession.QUIET_MS))
    }

    @Test
    fun aLockTakesTheOverlayOffTheScreenUntilTheNextAction() {
        act("Typing the reply")
        session.rest()
        assertOffTheScreen(session.view())
        // The owner opens the phone well within the minute, and touches it, while the agent's calls are refused.
        clock += 5_000L
        session.noteActivity(IconActivity.Form.SWEEP)
        session.setPaused(true)
        assertOffTheScreen(at(clock + 500L))
        session.setReconnecting(true)
        session.setReconnecting(false)
        session.setPaused(false)
        assertOffTheScreen(at(clock + 500L))
        session.tick(call("Tapping Send"))
        val back = session.view()
        assertTrue(back.pill)
        assertEquals("Tapping Send", back.status)
        assertEquals("0:06", back.time)
        assertFalse(back.folded)
    }

    @Test
    fun aLockDropsALineStillHeldAndTheNextOneIsWrittenAtOnce() {
        session.tick(call("Opening WhatsApp"))
        clock += 100
        session.tick(call("Finding Rory"))
        // The second line waits out the first one's dwell, and the phone locks before it is written.
        assertEquals("Opening WhatsApp", session.view().status)
        session.rest()
        clock += 200
        session.tick(call("Opening the chat"))
        assertEquals("Opening the chat", at(clock).status)
        assertFalse(session.view().folded)
        assertFalse(at(clock + VisualSession.FOLD_AFTER_MS - 1).folded)
        assertTrue(at(clock + 1).folded)
    }

    @Test
    fun anActionStillRunningAtALockKeepsItsGlowAloneUntilItEnds() {
        session.tick(call("Uploading"))
        session.actionStarted()
        session.rest()
        assertFalse(session.view().pill)
        assertEquals(Glow.ACTING, session.view().glow)
        session.actionEnded()
        assertOffTheScreen(session.view())
    }

    @Test
    fun aLockWithNoSessionLeavesNothingBehind() {
        session.rest()
        assertOffTheScreen(session.view())
        assertEquals(-1L, session.view().wakeAt)
        act("Opening WhatsApp")
        assertTrue(session.view().pill)
    }

    @Test
    fun aLockTakesAResultWithIt() {
        act("Sending the reply")
        session.finish(Result.DONE)
        session.rest()
        assertOffTheScreen(session.view())
        assertEquals(-1L, at(clock + VisualSession.FINAL_HOLD_MS).wakeAt)
    }

    @Test
    fun aResultBringsAQuietOverlayBackForItsThreeSeconds() {
        act("Sending the reply")
        assertOffTheScreen(at(10_000L + 30_000L))
        // The recording closes on this call, just before the pill hears of it, and still gets the pill.
        assertEquals(RecordedPill("CLAUDE", "Sending the reply", 30_000L), session.recorded())
        session.finish(Result.DONE)
        val done = session.view()
        assertTrue(done.pill)
        assertEquals(NoticeCopy.PILL_DONE, done.status)
        assertEquals("0:30", done.time)
        assertNull(done.glow)
        assertOffTheScreen(at(clock + VisualSession.FINAL_HOLD_MS))
    }

    @Test
    fun theMinuteGoesOnWhileThePhoneSleeps() {
        act("Typing the reply")
        session.rest()
        slept = 3_600_000L
        // An hour later the screen's own clock has not moved, and the task before is still over.
        assertNull(session.recorded())
        session.tick(call("Opening Messages", client = "Codex"))
        assertEquals("CODEX", session.view().title)
        assertEquals("0:00", session.view().time)
        assertEquals("Opening Messages", session.view().status)
    }

    @Test
    fun aReadAfterTheSleepDoesNotWakeTheTaskBefore() {
        act("Typing the reply")
        session.rest()
        slept = 3_600_000L
        session.noteActivity(IconActivity.Form.ORBIT)
        clock += 2_000L
        session.tick(call("Opening Messages", client = "Codex"))
        assertEquals("CODEX", session.view().title)
        assertEquals("0:00", session.view().time)
    }

    @Test
    fun aTouchAfterTheSleepDoesNotBringTheTaskBeforeBackAsPaused() {
        act("Typing the reply")
        // The sleep went unnoticed, and the first thing to reach the session is the touch that pauses the agent.
        slept = 3_600_000L
        session.setPaused(true)
        assertOffTheScreen(session.view())
        assertOffTheScreen(at(clock))
    }

    @Test
    fun aResultIsNotStillThereAfterTheSleep() {
        act("Sending the reply")
        // The phone was locked already when the agent ended its task, and slept before the three seconds were over.
        session.rest()
        session.finish(Result.DONE)
        clock += 1_000L
        slept = 3_600_000L
        assertOffTheScreen(at(clock))
        assertEquals(-1L, session.view().wakeAt)
    }

    @Test
    fun aResultForATaskThatIsOverShowsNothing() {
        act("Typing the reply")
        session.rest()
        slept = VisualSession.DEATH_MS
        session.finish(Result.DONE)
        assertOffTheScreen(session.view())
    }

    @Test
    fun aFinalCallEndsTheSessionOnceItsActionIsOver() {
        act("Opening WhatsApp")
        session.tick(call("Sending the reply", final = true))
        session.actionStarted()
        assertTrue(session.view().pill)
        assertEquals(Glow.ACTING, session.view().glow)
        session.actionEnded(final = true)
        assertFalse(session.view().pill)
        assertNull(session.view().glow)
    }

    @Test
    fun aDoneResultFreezesTheTimerShowsDoneAndLeavesAfterThreeSeconds() {
        act("Sending the reply")
        clock = 10_000L + 7_000L
        session.finish(Result.DONE)
        val final = session.view()
        assertTrue(final.final)
        assertEquals(Tone.DONE, final.tone)
        assertEquals("Done", final.status)
        assertEquals("0:07", final.time)
        assertNull(final.glow)
        val held = at(clock + 2_000L)
        assertEquals("0:07", held.time)
        assertTrue(held.pill)
        assertFalse(held.folded)
        assertFalse(at(10_000L + 7_000L + VisualSession.FINAL_HOLD_MS).pill)
    }

    @Test
    fun otherResultsKeepTheirTextAndColour() {
        act("Sending the reply")
        session.finish(Result.ERROR, "Task failed")
        assertEquals(Tone.ERROR, session.view().tone)
        assertEquals("Task failed", session.view().status)
        // A frozen pill ignores later results.
        session.finish(Result.DONE)
        assertEquals(Tone.ERROR, session.view().tone)
    }

    @Test
    fun aResultWithNoSessionShowsNothing() {
        session.finish(Result.DONE)
        assertFalse(session.view().pill)
    }

    @Test
    fun aNewCallDuringTheHoldStartsANewSession() {
        act("Sending the reply")
        clock += 30_000L
        session.finish(Result.DONE)
        clock += 1_000L
        session.tick(call("Opening Messages"))
        val view = session.view()
        assertFalse(view.final)
        assertEquals("0:00", view.time)
        assertEquals("Opening Messages", view.status)
    }

    @Test
    fun anActionWithNoSessionLightsTheGlowForTheActionAlone() {
        session.actionStarted()
        assertFalse(session.view().pill)
        assertEquals(Glow.ACTING, session.view().glow)
        session.actionEnded()
        assertNull(session.view().glow)
        assertEquals(-1L, session.view().wakeAt)
    }

    @Test
    fun pausedAndReconnectingOverrideTheStatusAndNeverFold() {
        act("Typing the reply")
        session.setPaused(true)
        val paused = at(clock + 10_000L)
        assertEquals(Tone.GUARDED, paused.tone)
        assertEquals(NoticeCopy.PILL_PAUSED, paused.status)
        assertFalse(paused.folded)
        assertNull(paused.glow)
        session.setPaused(false)
        assertEquals("Typing the reply", session.view().status)
        session.setReconnecting(true)
        val waiting = at(clock + 10_000L)
        assertEquals(Tone.WAITING, waiting.tone)
        assertEquals(NoticeCopy.PILL_RECONNECTING, waiting.status)
        assertFalse(waiting.folded)
    }

    @Test
    fun pausingWithNoSessionRaisesNothing() {
        session.setPaused(true)
        session.setReconnecting(true)
        assertFalse(session.view().pill)
    }

    @Test
    fun clearEndsEverythingAtOnce() {
        act("Typing the reply")
        session.clear()
        assertFalse(session.view().pill)
        assertNull(session.view().glow)
    }

    @Test
    fun elapsedIsMinutesAndTwoDigitSeconds() {
        assertEquals("0:00", VisualSession.elapsed(0))
        assertEquals("0:59", VisualSession.elapsed(59_999))
        assertEquals("1:00", VisualSession.elapsed(60_000))
        assertEquals("12:03", VisualSession.elapsed(723_000))
        assertEquals("0:00", VisualSession.elapsed(-5))
    }

    @Test
    fun theSidecarIsReadFromTheActionPayload() {
        val raw = """{"id":"1","type":"mcp:execute-action","payload":{"tool":"click","params":{"ref":"e5"},""" +
            """"visualSession":{"visualReason":"  Tapping\n Send ","client":"Claude","isFinal":true}}}"""
        assertEquals(VisualCall("Tapping Send", "Claude", true), VisualCall.of(raw))
        val notFinal = raw.replace("\"isFinal\":true", "\"isFinal\":\"true\"")
        assertEquals(false, VisualCall.of(notFinal)?.isFinal)
    }

    @Test
    fun aCallWithoutBothFieldsCarriesNoSidecar() {
        fun frame(sidecar: String) = """{"type":"mcp:execute-action","payload":{"tool":"click"$sidecar}}"""
        assertNull(VisualCall.of(frame("")))
        assertNull(VisualCall.of(frame(""","visualSession":{"visualReason":"Tap","client":"  "}""")))
        assertNull(VisualCall.of(frame(""","visualSession":{"visualReason":"","client":"Claude"}""")))
        assertNull(VisualCall.of(frame(""","visualSession":{"visualReason":5,"client":"Claude"}""")))
        assertNull(VisualCall.of(frame(""","visualSession":"Tap"""")))
        assertNull(VisualCall.of("not json"))
    }

    /** The reason as the pill shows it on a phone with these apps. */
    private fun shown(reason: String): String = call(reason).named(
        mapOf(
            "com.whatsapp" to "WhatsApp",
            "com.whatsapp.w4b" to "WhatsApp Business",
            "com.android.settings" to "Settings",
        )::get,
    ).reason

    @Test
    fun aPackageInTheReasonShowsAsTheAppsName() {
        assertEquals("UAT: opening WhatsApp", shown("UAT: opening com.whatsapp"))
        assertEquals("Switching to Settings", shown("Switching to app://com.android.settings"))
        // The address the phone itself reports for the app in front.
        assertEquals("Leaving Settings for WhatsApp", shown("Leaving app://com.android.settings/.FrameLayout for com.whatsapp"))
        // One package can start with another: each keeps its own name.
        assertEquals("Copying from WhatsApp to WhatsApp Business", shown("Copying from com.whatsapp to com.whatsapp.w4b"))
        assertEquals("Opening \"WhatsApp\".", shown("Opening \"com.whatsapp\"."))
        // No spaces around it, as in Chinese. `\w` would take these letters as part of the package on Android.
        assertEquals("\u6253\u5f00WhatsApp\u53d1\u6d88\u606f", shown("\u6253\u5f00com.whatsapp\u53d1\u6d88\u606f"))
    }

    @Test
    fun aNameTheAgentAlreadyGaveIsSaidOnce() {
        assertEquals("Opening WhatsApp to reply", shown("Opening WhatsApp (com.whatsapp) to reply"))
        assertEquals("Opening WhatsApp", shown("Opening whatsapp (app://com.whatsapp)"))
        assertEquals("Opening WhatsApp", shown("Opening com.whatsapp (WhatsApp)"))
    }

    @Test
    fun aWebAddressAnUnknownPackageAndPlainWordsStayAsWritten() {
        for (reason in listOf(
            "Opening WhatsApp to reply to Rory",
            "Opening https://play.google.com/store/apps/details?id=com.whatsapp",
            "Opening https://example.com/com.whatsapp",
            "Opening com.does.not.exist",
            "Finding a room on booking.com",
        )) {
            assertEquals(reason, shown(reason))
        }
    }

    @Test
    fun aLongNameStaysWithinTheLimitAndTheRestOfTheCallIsKept() {
        val named = VisualCall("Opening com.whatsapp", "Claude", true).named { "n".repeat(VisualCall.MAX_REASON) }
        assertEquals(VisualCall.MAX_REASON, named.reason.length)
        assertEquals("Claude", named.client)
        assertTrue(named.isFinal)
    }

    @Test
    fun longFieldsAreCut() {
        val reason = "r".repeat(VisualCall.MAX_REASON + 50)
        val client = "c".repeat(VisualCall.MAX_CLIENT + 50)
        val raw = """{"payload":{"visualSession":{"visualReason":"$reason","client":"$client"}}}"""
        val parsed = VisualCall.of(raw)!!
        assertEquals(VisualCall.MAX_REASON, parsed.reason.length)
        assertEquals(VisualCall.MAX_CLIENT, parsed.client.length)
        assertFalse(parsed.isFinal)
    }
}
