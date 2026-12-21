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

/** The phone overlay follows the Chrome extension's MCP visual session (design-system/surfaces/overlays.md). */
class VisualSessionTest {
    private var clock = 10_000L
    private val session = VisualSession { clock }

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
    fun theSessionEndsSixtySecondsAfterTheLastCall() {
        act("Opening WhatsApp")
        val last = 10_000L
        assertTrue(at(last + VisualSession.DEATH_MS - 1).pill)
        val ended = at(last + VisualSession.DEATH_MS)
        assertFalse(ended.pill)
        assertNull(ended.glow)
        assertEquals(-1L, ended.wakeAt)
    }

    @Test
    fun eachCallPushesTheEndBack() {
        act("Opening WhatsApp")
        clock = 10_000L + 50_000L
        act("Typing the reply")
        assertTrue(at(10_000L + 100_000L).pill)
        assertFalse(at(10_000L + 50_000L + VisualSession.DEATH_MS).pill)
    }

    @Test
    fun aLongActionIsNotEndedUnderneathItself() {
        session.tick(call("Uploading"))
        session.actionStarted()
        assertTrue(at(10_000L + VisualSession.DEATH_MS + 5_000L).pill)
        session.actionEnded()
        assertFalse(at(clock).pill)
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
        val paused = at(clock + 30_000L)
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
