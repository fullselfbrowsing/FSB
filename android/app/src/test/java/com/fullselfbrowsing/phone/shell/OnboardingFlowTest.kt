package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/**
 * The onboarding's state machine against the design's `Component` (Main.html lines 583-679), case by case as the
 * script runs it (D-12, with the pure rules of D-15, D-16 and D-19).
 */
class OnboardingFlowTest {
    private val welcome = Onboarding()
    private val accessOff = Onboarding(step = ObStep.Access)
    private val accessOn = Onboarding(step = ObStep.Access, on = true)
    private val pairIdle = Onboarding(step = ObStep.Pair, on = true)
    private val pairRead = pairIdle.found()
    private val allow = Onboarding(step = ObStep.Allow, on = true, scan = ScanState.Found)

    // needs and may (lines 592-593)

    @Test fun accessIsBlockedWhileFsbIsOffAndOpensOnceItIsOn() {
        assertTrue(accessOff.needs())
        assertFalse(accessOff.may(1))
        assertFalse(accessOn.needs())
        assertTrue(accessOn.may(1))
    }

    @Test fun pairWaitsForACodeAndAllowForThePairing() {
        assertTrue(pairIdle.needs())
        for (state in ScanState.entries) assertEquals(state != ScanState.Found, pairIdle.copy(scan = state).needs())
        for (state in PairState.entries) assertEquals(state != PairState.Done, allow.copy(pair = state).needs())
        assertFalse(welcome.needs())
        assertFalse(Onboarding(step = ObStep.Done).needs())
        // needs() asks about any step, from wherever the state is.
        assertTrue(welcome.needs(ObStep.Access))
        assertTrue(welcome.needs(ObStep.Pair))
        assertTrue(welcome.needs(ObStep.Allow))
    }

    @Test fun doneHasNoForwardAndWelcomeHasNoBack() {
        assertFalse(Onboarding(step = ObStep.Done).may(1))
        assertTrue(Onboarding(step = ObStep.Done).may(-1))
        assertFalse(welcome.may(-1))
        assertTrue(welcome.may(1))
    }

    // reach (lines 594-599)

    @Test fun fromWelcomeWhileOffOnlyAccessIsReached() {
        assertTrue(welcome.reach(ObStep.Access))
        assertFalse(welcome.reach(ObStep.Pair))
        assertFalse(welcome.reach(ObStep.Allow))
        assertFalse(welcome.reach(ObStep.Done))
        assertFalse("the step itself is not a target", welcome.reach(ObStep.Welcome))
    }

    @Test fun fromPairBeforeACodeIsReadAllowIsNotReached() {
        assertFalse(pairIdle.reach(ObStep.Allow))
        assertTrue(pairIdle.reach(ObStep.Access))
        assertTrue(pairIdle.reach(ObStep.Welcome))
        assertFalse(pairIdle.reach(ObStep.Pair))
    }

    @Test fun fromPairOnceACodeIsReadAllowIsReachedAndDoneIsNot() {
        assertTrue(pairRead.reach(ObStep.Allow))
        assertFalse(pairRead.reach(ObStep.Done))
        assertTrue(pairRead.pairing(PairState.Done).reach(ObStep.Done))
    }

    // go (lines 600-606)

    @Test fun goingToPairResetsAScanThatWasNotRead() {
        val bad = accessOn.copy(scan = ScanState.Bad).go(ObStep.Pair)
        assertEquals(ObStep.Pair, bad.step)
        assertEquals(ScanState.Idle, bad.scan)
        assertEquals(ScanState.Found, accessOn.copy(scan = ScanState.Found).go(ObStep.Pair).scan)
        assertEquals(ScanState.Idle, accessOn.copy(scan = ScanState.Shut).go(ObStep.Pair).scan)
    }

    @Test fun goingFromAllowBackToPairResetsTheScanAndThePair() {
        val back = allow.pairing(PairState.Busy).go(ObStep.Pair)
        assertEquals(ObStep.Pair, back.step)
        assertEquals(ScanState.Idle, back.scan)
        assertEquals(PairState.Idle, back.pair)
        // Only that move: from Allow to Access the code and the pairing stay, as the script leaves them.
        val access = allow.pairing(PairState.Busy).go(ObStep.Access)
        assertEquals(ScanState.Found, access.scan)
        assertEquals(PairState.Busy, access.pair)
    }

    @Test fun everyMoveClearsTheNudgeAndTheSameStepIsNoMove() {
        val nudged = accessOn.copy(nudge = ObStep.Access)
        assertNull(nudged.go(ObStep.Pair).nudge)
        assertNull(nudged.go(ObStep.Welcome).nudge)
        assertSame(nudged, nudged.go(ObStep.Access))
    }

    // next, back and skip (lines 607-608 and 643)

    @Test fun aBlockedNextOnlyNudges() {
        val nudged = accessOff.next()
        assertEquals(ObStep.Access, nudged.step)
        assertEquals(ObStep.Access, nudged.nudge)
        assertEquals(ObStep.Pair, pairIdle.next().nudge)
        assertEquals(ObStep.Pair, pairIdle.next().step)
        assertEquals(ObStep.Allow, allow.next().nudge)
        assertEquals(ObStep.Allow, allow.next().step)
        assertNull(nudged.clearNudge().nudge)
    }

    @Test fun nextMovesOnOnceTheStepIsDone() {
        val pair = accessOn.next()
        assertEquals(ObStep.Pair, pair.step)
        assertFalse(pair.skipped)
        assertEquals(ObStep.Access, welcome.next().step)
        assertEquals(ObStep.Allow, pairRead.next().step)
        assertEquals(ObStep.Done, allow.pairing(PairState.Done).next().step)
    }

    @Test fun nextOnDoneChangesNothing() {
        val done = Onboarding(step = ObStep.Done)
        assertSame(done, done.next())
        assertNull(done.next().nudge)
    }

    @Test fun backFromASkippedDoneGoesToWelcome() {
        val skipped = pairIdle.skip()
        assertEquals(ObStep.Done, skipped.step)
        assertTrue(skipped.skipped)
        val back = skipped.back()
        assertEquals(ObStep.Welcome, back.step)
        assertFalse(back.skipped)
    }

    @Test fun backGoesToTheStepBeforeAndWelcomeStays() {
        assertEquals(ObStep.Access, pairIdle.back().step)
        assertSame(welcome, welcome.back())
        val done = Onboarding(step = ObStep.Done, on = true, scan = ScanState.Found, pair = PairState.Done)
        assertEquals(ObStep.Allow, done.back().step)
        // Back from Allow is the move that resets the scan and the pair.
        val back = allow.pairing(PairState.Expired).back()
        assertEquals(ObStep.Pair, back.step)
        assertEquals(ScanState.Idle, back.scan)
        assertEquals(PairState.Idle, back.pair)
    }

    @Test fun skipGoesToDoneSkippedFromEveryEarlierStep() {
        for (from in listOf(welcome, accessOff, pairIdle, allow)) {
            val skipped = from.skip()
            assertEquals(ObStep.Done, skipped.step)
            assertTrue(skipped.skipped)
        }
        // On Done already, the script's go() returns before it sets anything.
        val done = Onboarding(step = ObStep.Done)
        assertSame(done, done.skip())
    }

    // The rail (lines 636-639) and the slide (line 665)

    @Test fun ticksAtWelcomeWhileOff() {
        val ticks = welcome.ticks()
        assertEquals(ObStep.entries, ticks.map { it.step })
        assertEquals(listOf(TickSay.Now, TickSay.Go, TickSay.Shut, TickSay.Shut, TickSay.Shut), ticks.map { it.say })
        assertEquals(listOf(true, false, false, false, false), ticks.map { it.now })
        assertEquals(listOf(false, false, true, true, true), ticks.map { it.shut })
        assertTrue(ticks.none { it.past })
    }

    @Test fun ticksAtAllow() {
        val ticks = allow.ticks()
        for (tick in ticks.take(3)) {
            assertEquals(tick.step.name, TickSay.Back, tick.say)
            assertTrue(tick.step.name, tick.past)
            assertFalse(tick.step.name, tick.shut)
        }
        assertEquals(TickSay.Now, ticks[3].say)
        assertFalse(ticks[3].past)
        assertEquals(TickSay.Shut, ticks[4].say)
        assertTrue(ticks[4].shut)
        assertEquals(TickSay.Go, allow.pairing(PairState.Done).ticks()[4].say)
    }

    @Test fun ticksAtASkippedDone() {
        val ticks = welcome.skip().ticks()
        assertEquals(listOf(TickSay.Shut, TickSay.Shut, TickSay.Shut, TickSay.Shut, TickSay.Now), ticks.map { it.say })
        assertEquals(listOf(true, true, true, true, false), ticks.map { it.shut })
        assertTrue(ticks.none { it.past })
    }

    @Test fun aSlideMovesOnlyToAReachableTick() {
        val (moved, haptic) = accessOn.slideTo(ObStep.Pair)
        assertTrue(haptic)
        assertEquals(ObStep.Pair, moved.step)
        assertEquals(ObStep.Pair, moved.slide)

        val (held, none) = welcome.slideTo(ObStep.Pair)
        assertFalse(none)
        assertEquals(ObStep.Welcome, held.step)
        assertEquals(ObStep.Pair, held.slide)

        val again = held.slideTo(ObStep.Pair)
        assertSame(held, again.first)
        assertFalse(again.second)

        val (lifted, still) = moved.slideTo(null)
        assertFalse(still)
        assertNull(lifted.slide)
        assertEquals(ObStep.Pair, lifted.step)
    }

    @Test fun aSlideOnTheCurrentStepOrASkippedDoneDoesNotMove() {
        val (here, moved) = accessOn.slideTo(ObStep.Access)
        assertFalse(moved)
        assertEquals(ObStep.Access, here.step)
        val skipped = accessOn.skip()
        val (stays, none) = skipped.slideTo(ObStep.Welcome)
        assertFalse(none)
        assertEquals(ObStep.Done, stays.step)
        assertEquals(ObStep.Welcome, stays.slide)
    }

    @Test fun aRailTapGoesOnlyToAnOpenTick() {
        assertEquals(ObStep.Access, welcome.railTo(ObStep.Access).step)
        assertSame(welcome, welcome.railTo(ObStep.Pair))
        assertSame(welcome, welcome.railTo(ObStep.Welcome))
        assertEquals(ObStep.Welcome, allow.railTo(ObStep.Welcome).step)
        val skipped = welcome.skip()
        assertSame(skipped, skipped.railTo(ObStep.Welcome))
    }

    // The cue (line 642)

    @Test fun theCueFillsByStepAndLeavesOnDone() {
        assertEquals(listOf(0f, .25f, .5f, .75f, 1f), ObStep.entries.map { Onboarding(step = it).cueFill })
        assertEquals(listOf(false, false, false, false, true), ObStep.entries.map { Onboarding(step = it).cueAway })
    }

    // The finder, the pairing, Explore FSB and the agent bar

    @Test fun foundStartsThePairingOverAndExpireStartsTheScanOver() {
        val found = allow.pairing(PairState.Expired).found()
        assertEquals(ScanState.Found, found.scan)
        assertEquals(PairState.Idle, found.pair)
        // A read code reported through scanned() starts the pairing over too.
        assertEquals(PairState.Idle, pairIdle.pairing(PairState.Lost).scanned(ScanState.Found).pair)
        val expired = allow.expire()
        assertEquals(PairState.Expired, expired.pair)
        assertEquals(ScanState.Idle, expired.scan)
        assertEquals(ScanState.Bad, pairIdle.scanned(ScanState.Bad).scan)
        assertEquals(PairState.Busy, allow.pairing(PairState.Busy).pair)
        assertTrue(Onboarding(step = ObStep.Done).open().opened)
    }

    @Test fun aPairingInFlightTakesItsAnswerAndOnlyThen() {
        val busy = allow.pairing(PairState.Busy)
        assertEquals(PairState.Done, busy.answered(paired = true, refused = false, failed = false).pair)
        assertEquals(PairState.Lost, busy.answered(paired = false, refused = false, failed = true).pair)
        assertSame(busy, busy.answered(paired = false, refused = false, failed = false))
        // A pairing whose code ran out while it was in flight still takes a binding that lands late, so Allow never
        // shows Expired over a live binding; a failure no longer changes it (review CR-51).
        val ranOut = busy.expire()
        assertEquals(PairState.Done, ranOut.answered(paired = true, refused = false, failed = false).pair)
        assertSame(ranOut, ranOut.answered(paired = false, refused = false, failed = true))
        // Nothing was sent, or the answer is in: nothing changes.
        for (state in listOf(PairState.Idle, PairState.Done, PairState.Lost)) {
            val at = allow.pairing(state)
            assertSame(state.name, at, at.answered(paired = true, refused = true, failed = true))
        }
    }

    @Test fun aCodeTheComputerRefusedShowsExpiredNotLost() {
        // Review IN-54: the computer answered and turned the code away, so it is the used code's Expired, and the scan
        // starts over as the countdown's Expired does. Lost stays for a pairing nothing answered.
        val busy = allow.pairing(PairState.Busy)
        val refused = busy.answered(paired = false, refused = true, failed = false)
        assertEquals(PairState.Expired, refused.pair)
        assertEquals(ScanState.Idle, refused.scan)
        assertEquals(ObStep.Allow, refused.step)
        assertEquals(busy.expire(), refused)
        // The refusal is the computer's answer, so it wins over a failure; a binding stored wins over both.
        assertEquals(PairState.Expired, busy.answered(paired = false, refused = true, failed = true).pair)
        assertEquals(PairState.Done, busy.answered(paired = true, refused = true, failed = true).pair)
        // A code that already ran out stays Expired.
        val ranOut = busy.expire()
        assertSame(ranOut, ranOut.answered(paired = false, refused = true, failed = false))
    }

    @Test fun aBindingThatLandsBehindASkippedDoneMakesItThePairedDone() {
        // Review CR-51: Allow left by the rail while Busy, then Skip. The binding that lands shows on Done.
        val skipped = allow.pairing(PairState.Busy).go(ObStep.Access).skip()
        assertTrue(skipped.skipped)
        assertEquals(PairState.Busy, skipped.pair)
        val landed = skipped.answered(paired = true, refused = false, failed = false)
        assertEquals(ObStep.Done, landed.step)
        assertEquals(PairState.Done, landed.pair)
        assertFalse(landed.skipped)
        // Back from it is the paired Done's Back, to Allow.
        assertEquals(ObStep.Allow, landed.back().step)
        // A skipped Done with nothing in flight stays skipped.
        val later = welcome.skip()
        assertSame(later, later.answered(paired = true, refused = false, failed = false))
    }

    @Test fun onlyAFreshReadOrAFreshPairingMovesOnByItself() {
        // Lines 626 and 630: the read and the pairing arm the 900 ms advance once, and every move disarms it, so a step
        // visited again waits for its button (review WR-52).
        assertTrue(pairRead.advance)
        assertFalse(pairRead.next().advance)
        assertFalse(allow.pairing(PairState.Busy).advance)
        val paired = allow.pairing(PairState.Busy).answered(paired = true, refused = false, failed = false)
        assertTrue(paired.advance)
        assertFalse(paired.pairing(PairState.Lost).advance)
        // Back from the paired Done lands on Allow, paired, and stays there.
        val done = paired.next()
        assertEquals(ObStep.Done, done.step)
        assertFalse(done.advance)
        val back = done.back()
        assertEquals(ObStep.Allow, back.step)
        assertEquals(PairState.Done, back.pair)
        assertFalse(back.advance)
        // The rail's Pair tick from Done keeps the code read, and arms neither Pair's advance nor Allow's.
        val railed = done.railTo(ObStep.Pair)
        assertEquals(ObStep.Pair, railed.step)
        assertEquals(ScanState.Found, railed.scan)
        assertFalse(railed.advance)
        val ahead = railed.next()
        assertEquals(ObStep.Allow, ahead.step)
        assertEquals(PairState.Done, ahead.pair)
        assertFalse(ahead.advance)
        assertFalse(done.slideTo(ObStep.Allow).first.advance)
        // A binding that lands while another step shows arms nothing: Pair, reached again by the rail, waits.
        val away = allow.pairing(PairState.Busy).go(ObStep.Access).go(ObStep.Pair).answered(paired = true, refused = false, failed = false)
        assertEquals(ObStep.Pair, away.step)
        assertEquals(PairState.Done, away.pair)
        assertFalse(away.advance)
        // A new read arms it again.
        assertTrue(railed.found().advance)
    }

    @Test fun fsbOffAtAllowGoesBackToAccessWithTheCodeKept() {
        // Review WR-51: Allow pairing while FSB is off would keep a code nothing sends. Access asks for FSB again.
        for (at in listOf(allow, allow.copy(on = false))) {
            val off = at.fsbOff()
            assertEquals(ObStep.Access, off.step)
            assertFalse(off.on)
            assertEquals(PairState.Idle, off.pair)
            assertTrue(off.needs())
            assertEquals(ObStep.Access, off.next().step)
            assertEquals(ObStep.Access, off.next().nudge)
            // Once FSB is on, the code read is still there: Pair shows it, and Allow asks again.
            val pair = off.copy(on = true).next()
            assertEquals(ObStep.Pair, pair.step)
            assertEquals(ScanState.Found, pair.scan)
            assertEquals(ObStep.Allow, pair.next().step)
            assertEquals(PairState.Idle, pair.next().pair)
        }
    }

    @Test fun leavingDoneClosesExploreSoItsHoldEndsThere() {
        // Review WR-01: Explore FSB's 1.4 s hold is keyed on `opened`, so every way off Done closes it.
        assertFalse(Onboarding(step = ObStep.Done).open().back().opened)
        val paired = Onboarding(step = ObStep.Done, on = true, scan = ScanState.Found, pair = PairState.Done).open()
        assertFalse(paired.railTo(ObStep.Pair).opened)
        assertFalse(paired.slideTo(ObStep.Welcome).first.opened)
        // A skipped Done's Back, to Welcome.
        assertFalse(welcome.skip().open().back().opened)
        // What does not move keeps it: Done has no next.
        assertTrue(paired.next().opened)
    }

    @Test fun aDoneLeftKeepsWhatItShowedUntilItIsTheStepAgain() {
        // Review DF-01: Back from a skipped Done clears the skip at once, and the plane flying away showed the paired
        // Done's words. Done is drawn here as DoneStep draws it: the look for the flow, then the applied frame's effect.
        val held = DoneHeld()
        val none = DoneSetup(null, null)
        val wifi = DoneSetup("192.168.1.20", LocalDate.of(2027, 2, 19))
        fun drawn(flow: Onboarding, setup: DoneSetup = none): DoneLook {
            val current = flow.step == ObStep.Done
            val now = DoneLook.of(flow, setup)
            return held.look(current, now).also { held.drawn(current, now) }
        }
        // Before Done is ever the step, it shows the flow as it is.
        assertEquals(DoneLook(skipped = false, on = true, opened = false, setup = wifi), drawn(pairIdle, wifi))
        // Skip setup, then Back to Welcome: the flow is no longer skipped, and Done still says "Set up later." as it goes.
        val skipped = pairIdle.skip()
        val later = DoneLook(skipped = true, on = true, opened = false, setup = none)
        assertEquals(later, drawn(skipped))
        val back = skipped.back()
        assertFalse(back.skipped)
        assertEquals(later, drawn(back))
        // So it stays on every step until Done is the step again, whatever lands meanwhile: through Access, Pair and Allow,
        // and the binding a pairing stores there.
        val access = back.next()
        assertEquals(ObStep.Access, access.step)
        assertEquals(later, drawn(access))
        val read = access.next().found()
        assertEquals(later, drawn(read))
        val paired = read.next().pairing(PairState.Busy).answered(paired = true, refused = false, failed = false)
        assertEquals(ObStep.Allow, paired.step)
        assertEquals(later, drawn(paired, wifi))
        // Done again, paired: what the flow and the binding say now.
        val done = paired.next()
        assertEquals(ObStep.Done, done.step)
        val set = DoneLook(skipped = false, on = true, opened = false, setup = wifi)
        assertEquals(set, drawn(done, wifi))
        // Explore FSB, then Back: Done goes as it was, running and with its binding, though the move closed Explore and an
        // Unpair then cleared the binding.
        val opened = done.open()
        assertEquals(set.copy(opened = true), drawn(opened, wifi))
        val left = opened.back()
        assertFalse(left.opened)
        assertEquals(set.copy(opened = true), drawn(left, wifi))
        assertEquals(set.copy(opened = true), drawn(left, none))
        // Done once more: Explore FSB is offered again, over the binding as it is now.
        assertEquals(DoneLook(skipped = false, on = true, opened = false, setup = none), drawn(left.next()))
    }

    @Test fun theAgentBarHasTheDesignsNineAgentsAndWraps() {
        assertEquals(9, OnboardingFlow.AGENTS.size)
        assertEquals(listOf("Claude Code", "Claude Desktop", "Cursor", "VS Code", "Antigravity", "Codex", "Gemini CLI", "OpenCode", "Cline"),
            OnboardingFlow.AGENTS.map { it.name })
        // Each has its own mark, not the design's two letters (owner, 2026-12-26). Claude Code and Claude Desktop share Claude's.
        assertEquals(listOf(R.drawable.ic_mark_claude, R.drawable.ic_mark_claude, R.drawable.ic_mark_cursor, R.drawable.ic_mark_vscode,
            R.drawable.ic_mark_antigravity, R.drawable.ic_mark_openai, R.drawable.ic_mark_google, R.drawable.ic_mark_opencode,
            R.drawable.ic_mark_cline), OnboardingFlow.AGENTS.map { it.mark })
        assertEquals(1, welcome.nextAgent().agent)
        assertEquals(0, Onboarding(agent = 8).nextAgent().agent)
    }

    @Test fun aRollingNameScramblesThenSettlesLetterByLetter() {
        val first = { _: Int -> 0 }
        assertEquals("aaaaaa aaaa", OnboardingFlow.rolled("Claude Code", 0, first))
        assertEquals(' ', OnboardingFlow.rolled("Claude Code", 0, first)[6])
        assertEquals("Claude Code", OnboardingFlow.rolled("Claude Code", 460, first))
        assertEquals("Claude Code", OnboardingFlow.rolled("Claude Code", 560, { error("no scramble after 560 ms") }))
        // Letter i settles at (i + 1) / 11 of 460 ms: at 100 ms, the first two (41.8 and 83.6 ms).
        assertEquals("Claaaa aaaa", OnboardingFlow.rolled("Claude Code", 100, first))
        // Each scrambled letter is picked from the design's 39.
        val asked = mutableListOf<Int>()
        assertEquals("/", OnboardingFlow.rolled("x", 0) { asked += it; it - 1 })
        assertEquals(listOf(39), asked)
    }

    // Where it opens, and after the process ends (D-01, Pattern 10)

    @Test fun theEntryStep() {
        assertEquals(ObStep.Welcome, OnboardingFlow.entry(guided = true, fsbOn = false))
        assertEquals(ObStep.Welcome, OnboardingFlow.entry(guided = true, fsbOn = true))
        assertEquals(ObStep.Pair, OnboardingFlow.entry(guided = false, fsbOn = true))
        assertEquals(ObStep.Access, OnboardingFlow.entry(guided = false, fsbOn = false))
        val start = OnboardingFlow.startAt(ObStep.Pair, fsbOn = true)
        assertEquals(Onboarding(step = ObStep.Pair, on = true), start)
        assertEquals(ScanState.Idle, start.scan)
        assertEquals(PairState.Idle, start.pair)
    }

    @Test fun aSavedAllowComesBackAsPairWithTheScanIdle() {
        val restored = OnboardingFlow.restored(ObStep.Allow, skipped = false, fsbOn = true)
        assertEquals(ObStep.Pair, restored.step)
        assertEquals(ScanState.Idle, restored.scan)
        assertEquals(PairState.Idle, restored.pair)
        for (step in ObStep.entries - ObStep.Allow) assertEquals(step, OnboardingFlow.restored(step, false, true).step)
        assertTrue(OnboardingFlow.restored(ObStep.Done, skipped = true, fsbOn = false).skipped)
        assertFalse(OnboardingFlow.restored(ObStep.Access, skipped = false, fsbOn = false).on)
    }

    // Without a computer (owner, 2026-12-26): the fourth step is Voice

    private val talk = pairIdle.noComputer()
    private val voice = talk.next()

    @Test fun noComputerOpensTheWayToVoiceAndNextTakesIt() {
        assertEquals("the stage draws Voice before the flight to it", ObStep.Pair, talk.step)
        assertTrue(talk.voice)
        assertFalse(talk.needs())
        assertTrue(talk.reach(ObStep.Allow))
        assertFalse(talk.reach(ObStep.Done))
        assertEquals(ObStep.Allow, voice.step)
        assertTrue(voice.voice)
        // Only Pair offers it, and a code just read no longer moves on by itself.
        for (step in ObStep.entries - ObStep.Pair) assertFalse("$step", Onboarding(step = step).noComputer().voice)
        assertTrue(pairRead.advance)
        assertFalse(pairRead.noComputer().advance)
        assertFalse("a code read after all is for a computer", talk.found().voice)
    }

    @Test fun voiceIsLeftOnlyOnceVoiceAndFsbAreOn() {
        assertTrue(voice.needs())
        assertEquals(ObStep.Allow, voice.next().nudge)
        assertEquals("a pairing has no say in it", true, voice.copy(pair = PairState.Done).needs())
        val on = voice.speaking(true)
        assertFalse(on.needs())
        assertTrue("its button is in the running service's notification", on.copy(on = false).needs())
        val done = on.next()
        assertEquals(ObStep.Done, done.step)
        assertFalse(done.skipped)
        assertTrue(DoneLook.of(done, DoneSetup(null, null)).voice)
        // Back, and by the rail, to Voice and not to Allow.
        assertEquals(on, done.back())
        assertEquals(on, done.railTo(ObStep.Allow))
        // Voice on is nothing to somebody who pairs a computer.
        assertTrue(allow.speaking(true).needs())
    }

    @Test fun theWayBackToPairAndSkipSetupForgetVoice() {
        for (back in listOf(voice.back(), voice.speaking(true).next().railTo(ObStep.Pair))) {
            assertEquals(ObStep.Pair, back.step)
            assertFalse(back.voice)
            assertTrue("Pair waits for a code again", back.needs())
        }
        val skipped = voice.skip()
        assertTrue(skipped.skipped)
        assertFalse(skipped.voice)
        assertFalse(DoneLook.of(skipped, DoneSetup(null, null)).voice)
        // FSB went off: Access asks for it, and the way stays open.
        val off = voice.fsbOff()
        assertEquals(ObStep.Access, off.step)
        assertTrue(off.copy(on = true).reach(ObStep.Allow))
        assertFalse(off.copy(on = true).next().voice)
    }

    @Test fun aSavedVoiceComesBackAsVoice() {
        val restored = OnboardingFlow.restored(ObStep.Allow, skipped = false, fsbOn = true, voice = true)
        assertEquals(ObStep.Allow, restored.step)
        assertTrue(restored.voice)
        assertFalse("read again from the phone", restored.speaks)
        assertTrue(OnboardingFlow.restored(ObStep.Done, skipped = false, fsbOn = true, voice = true).voice)
    }

    @Test fun theRailAndTheCueNameVoice() {
        assertEquals("Voice, step 4 of 5", ObMotion.railSaid(voice)[3])
        assertEquals("Go to Voice", ObMotion.railSaid(talk)[3])
        assertEquals("Allow, not reached yet", ObMotion.railSaid(pairIdle)[3])
        assertEquals("Voice", ObMotion.cueSaid(voice))
        assertEquals("Turn on voice to continue", ObMotion.cueSaid(voice.next()))
    }

    // The link (D-16): the old ConsentShellTest Wi-Fi task cases

    @Test fun theLinkIsWifiOnlyForALanCodeDialingAPrivateAddress() {
        assertEquals("192.168.1.23", OnboardingFlow.link("fsb-device-lan", "wss://192.168.1.23:7227"))
        assertNull(OnboardingFlow.link("fsb-device-lan", "wss://evil.example:7227"))
        assertNull(OnboardingFlow.link("fsb-device-pair", "ws://127.0.0.1:7225"))
        assertNull(OnboardingFlow.link("fsb-device-relay", "wss://192.168.1.23:7227"))
        assertNull(OnboardingFlow.link("fsb-device-pair", "wss://192.168.1.23:7227"))
        assertEquals("fsb-device-lan", com.fullselfbrowsing.phone.bridge.PairingPayload.LAN)
    }

    // The pairing's end (D-16, R-1)

    @Test fun aPairingIsDoneOnlyWithABindingAfterTheRequest() {
        assertTrue(OnboardingFlow.paired(bound = true, version = 3, sent = 2))
        assertFalse("an Unpair moves the version too", OnboardingFlow.paired(bound = false, version = 3, sent = 2))
        assertFalse(OnboardingFlow.paired(bound = true, version = 2, sent = 2))
    }

    @Test fun aCodeRunsOutWhileIdleAndFiveSecondsLaterWhilePairing() {
        val exp = 1_000_000L
        assertFalse(OnboardingFlow.expired(PairState.Idle, exp, exp))
        assertTrue(OnboardingFlow.expired(PairState.Idle, exp + 1, exp))
        assertFalse(OnboardingFlow.expired(PairState.Busy, exp + 4_999, exp))
        assertFalse(OnboardingFlow.expired(PairState.Busy, exp + 5_000, exp))
        assertTrue(OnboardingFlow.expired(PairState.Busy, exp + 5_001, exp))
        for (state in listOf(PairState.Done, PairState.Expired, PairState.Lost)) {
            assertFalse(state.name, OnboardingFlow.expired(state, exp + 1_000_000, exp))
        }
    }

    // What the rail and the cue say (lines 638 and 640, D-12)

    @Test fun railSaysWhatTheDesignSays() {
        assertEquals(
            listOf("Welcome, step 1 of 5", "Go to Access", "Pair, not reached yet", "Allow, not reached yet", "Done, not reached yet"),
            ObMotion.railSaid(welcome),
        )
        assertEquals(
            listOf("Back to Welcome", "Back to Access", "Back to Pair", "Allow, step 4 of 5", "Done, not reached yet"),
            ObMotion.railSaid(allow),
        )
        // With FSB on, Pair is reached from Welcome; Allow still waits for a code.
        assertEquals(
            listOf("Welcome, step 1 of 5", "Go to Access", "Go to Pair", "Allow, not reached yet", "Done, not reached yet"),
            ObMotion.railSaid(welcome.copy(on = true)),
        )
        // A skipped Done reaches nothing from the rail.
        assertEquals(
            listOf("Welcome, not reached yet", "Access, not reached yet", "Pair, not reached yet", "Allow, not reached yet", "Done, step 5 of 5"),
            ObMotion.railSaid(welcome.skip()),
        )
    }

    @Test fun cueSaysBeginTheStepOrTheNudge() {
        assertEquals("Begin", ObMotion.cueSaid(welcome))
        assertEquals("Access", ObMotion.cueSaid(accessOff))
        assertEquals("Turn on FSB to continue", ObMotion.cueSaid(accessOff.copy(nudge = ObStep.Access)))
        assertEquals("Turn on FSB to continue", ObMotion.cueSaid(accessOff.next()))
        assertEquals("Scan a code to continue", ObMotion.cueSaid(pairIdle.next()))
        assertEquals("Allow pairing to continue", ObMotion.cueSaid(allow.next()))
        assertEquals("Pair", ObMotion.cueSaid(pairIdle))
        assertEquals("Done", ObMotion.cueSaid(Onboarding(step = ObStep.Done)))
        // The nudge goes once it is cleared, and with any move.
        assertEquals("Access", ObMotion.cueSaid(accessOff.next().clearNudge()))
        assertEquals("Pair", ObMotion.cueSaid(accessOff.next().copy(on = true).next()))
    }

    // Done's Paired until (D-17)

    @Test fun monthDayReadsFeb19() {
        // The words of a unit test are the English ones (TestWords), as for RecordingPlayerTest's dates.
        assertEquals("en", Words.locale.language)
        assertEquals("Feb 19", Dates.monthDay(LocalDate.of(2027, 2, 19)))
        assertEquals("Dec 2", Dates.monthDay(LocalDate.of(2026, 12, 2)))
    }

    @Test fun theConstantsAreTheDesigns() {
        assertEquals(2_200L, OnboardingFlow.NUDGE_MS)
        assertEquals(900L, OnboardingFlow.ADVANCE_MS)
        assertEquals(1_400L, OnboardingFlow.OPENED_MS)
        assertEquals(1_800L, OnboardingFlow.ROLL_MS)
        assertEquals(1_600L, OnboardingFlow.DOOR_MS)
        assertEquals(34L, OnboardingFlow.ROLL_TICK_MS)
        assertEquals(460L, OnboardingFlow.ROLL_SETTLE_MS)
        assertEquals(560L, OnboardingFlow.ROLL_DONE_MS)
        assertEquals(30, OnboardingFlow.FAILED_FRAMES)
        assertEquals(5_000L, OnboardingFlow.GRACE_MS)
        assertEquals("abcdefghijklmnopqrstuvwxyz0123456789-_/", OnboardingFlow.SCRAMBLE)
    }
}
