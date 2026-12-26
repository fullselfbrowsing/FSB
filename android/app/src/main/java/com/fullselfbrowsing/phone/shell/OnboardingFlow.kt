package com.fullselfbrowsing.phone.shell

import androidx.annotation.DrawableRes
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.bridge.PairingPayload

/**
 * The onboarding's steps, in the design's order. Its ids are `welcome`, `access`, `scan`, `allow` and `done`
 * (Main.html line 583); the person reads Welcome, Access, Pair, Allow and Done.
 */
internal enum class ObStep { Welcome, Access, Pair, Allow, Done }

/** Pair's finder (D-15): `idle`, `live`, `found`, `bad`, `fail`, `off` (camera refused) and `shut` (refused for good). */
internal enum class ScanState { Idle, Live, Found, Bad, Fail, Off, Shut }

/** Allow's pairing (D-16): `idle`, `busy`, `done`, `expired` and `lost` (Wi-Fi only). */
internal enum class PairState { Idle, Busy, Done, Expired, Lost }

/** What a rail tick says (line 638): the current step, a step ahead or behind that it reaches, or one not reached yet. */
internal enum class TickSay { Now, Go, Back, Shut }

/** One tick of the rail (lines 636-639). A [shut] tick is disabled. */
internal data class ObTick(val step: ObStep, val now: Boolean, val past: Boolean, val shut: Boolean, val say: TickSay)

/** One agent of Pair's agent bar: its [name] and its [mark]. */
internal data class ObAgent(val name: String, @DrawableRes val mark: Int)

/**
 * The onboarding's state, the design's `Component` (Main.html lines 588-665) ported as plain Kotlin (D-12). Each method
 * returns a new value. Words, timers and Android calls are not here: the stage owns them, and [OnboardingFlow] holds
 * the constants and the rules that need no state.
 *
 * Only these methods move the step, so every move passes [needs]: Access is not left while FSB is off, Pair not before
 * a code is read, and Allow not before the pairing is done.
 *
 * The design knows one way, by a computer. Somebody without one takes [noComputer] on Pair (owner, 2026-12-26): the
 * fourth step is then Voice and not Allow, and is left once voice is on.
 */
internal data class Onboarding(
    val step: ObStep = ObStep.Welcome,
    /** FSB is on in Accessibility. */
    val on: Boolean = false,
    val scan: ScanState = ScanState.Idle,
    val pair: PairState = PairState.Idle,
    /** Done was reached by Skip setup for now. */
    val skipped: Boolean = false,
    /** Explore FSB was tapped on Done (D-03). Every move clears it, so its hold ends when Done does. */
    val opened: Boolean = false,
    /**
     * A code was just read, or the pairing just done: Pair or Allow moves on by itself 900 ms later (lines 626 and 630).
     * Every move clears it, so a step visited again waits for its button (review WR-52).
     */
    val advance: Boolean = false,
    /** The step whose nudge the cue shows, or null. */
    val nudge: ObStep? = null,
    /** The rail tick under a sliding finger, or null. */
    val slide: ObStep? = null,
    /** The agent bar's agent, an index into [OnboardingFlow.AGENTS]. */
    val agent: Int = 0,
    /** The fourth step is Voice, for somebody without a computer. Chosen on Pair, and forgotten on the way back to it. */
    val voice: Boolean = false,
    /** Voice is turned on and FSB may hear. It counts only on the way by [voice]. */
    val speaks: Boolean = false,
) {
    /** What [step] waits for before it may be left forward (line 592). */
    fun needs(step: ObStep = this.step): Boolean = when (step) {
        ObStep.Access -> !on
        ObStep.Pair -> scan != ScanState.Found && !voice
        // Voice needs FSB itself too: its button is in the notification of the running service.
        ObStep.Allow -> if (voice) !speaks || !on else pair != PairState.Done
        ObStep.Welcome, ObStep.Done -> false
    }

    /** Whether a step back ([dir] below 0) or forward may be taken (line 593). */
    fun may(dir: Int): Boolean =
        if (dir < 0) step.ordinal > 0 else step.ordinal < ObStep.entries.lastIndex && !needs(step)

    /** Whether [target] can be reached from here (lines 594-599): any step behind, or a step ahead nothing waits before. */
    fun reach(target: ObStep): Boolean {
        val at = step.ordinal
        val to = target.ordinal
        if (to <= at) return to < at
        return (at until to).none { needs(ObStep.entries[it]) }
    }

    /**
     * Moves to [target] (lines 600-606). Going to Pair resets a scan that was not read, and going from Allow back to Pair
     * resets the scan and the pair (the stage resets the clock). Every move clears the nudge, closes Explore FSB, so its
     * hold does not open the panel over the step moved to (review WR-01), and clears [advance] (review WR-52). Pair asks
     * for a computer again, so going there forgets [voice], and so does Skip setup.
     */
    fun go(target: ObStep): Onboarding = move(target, skipped)

    private fun move(target: ObStep, skipped: Boolean): Onboarding {
        if (target == step) return this
        var nextScan = scan
        var nextPair = pair
        if (target == ObStep.Pair && scan != ScanState.Found) nextScan = ScanState.Idle
        if (step == ObStep.Allow && target == ObStep.Pair) {
            nextScan = ScanState.Idle
            nextPair = PairState.Idle
        }
        return copy(step = target, nudge = null, scan = nextScan, pair = nextPair, skipped = skipped, opened = false, advance = false,
            voice = voice && target != ObStep.Pair && !skipped)
    }

    /**
     * The step after this one (line 607), or this step's nudge while it waits. Only Access, Pair and Allow have a nudge,
     * so Done, the last step, stays as it is.
     */
    fun next(): Onboarding = when {
        may(1) -> move(ObStep.entries[step.ordinal + 1], skipped = false)
        step in NUDGED -> copy(nudge = step)
        else -> this
    }

    /** The step before (line 608); from a skipped Done, Welcome. Welcome itself stays. */
    fun back(): Onboarding =
        if (may(-1)) move(if (skipped) ObStep.Welcome else ObStep.entries[step.ordinal - 1], skipped = false) else this

    /** Skip setup for now (line 643): Done, skipped. */
    fun skip(): Onboarding = move(ObStep.Done, skipped = true)

    /**
     * No computer: from Pair, the fourth step is Voice. It opens the way and does not take it, so the stage can draw Voice
     * before the flight there. A code just read no longer moves on by itself.
     */
    fun noComputer(): Onboarding = if (step == ObStep.Pair) copy(voice = true, nudge = null, advance = false) else this

    /** Whether voice is on and FSB may hear, as the phone has it. */
    fun speaking(on: Boolean): Onboarding = copy(speaks = on)

    fun clearNudge(): Onboarding = copy(nudge = null)

    /**
     * A finger sliding over the rail to [target], or null once it lifts (line 665). The same slide changes nothing.
     * Otherwise the slide is recorded, and the step moves to a reachable [target] unless the onboarding was skipped.
     * The Boolean says whether the step moved, the caller's haptic.
     */
    fun slideTo(target: ObStep?): Pair<Onboarding, Boolean> {
        if (target == slide) return this to false
        val slid = copy(slide = target)
        return if (target != null && target != step && reach(target) && !skipped) (slid.go(target) to true) else (slid to false)
    }

    /** A tap on [target]'s rail tick (line 638): a shut tick is disabled, and an open one goes there. */
    fun railTo(target: ObStep): Onboarding =
        if (ticks()[target.ordinal].shut || !reach(target)) this else go(target)

    /** The rail's ticks, one per step (lines 636-639). */
    fun ticks(): List<ObTick> {
        val at = step.ordinal
        return ObStep.entries.map { tick ->
            val i = tick.ordinal
            val now = i == at
            val can = reach(tick) && !skipped
            val say = when {
                now -> TickSay.Now
                can && i < at -> TickSay.Back
                can -> TickSay.Go
                else -> TickSay.Shut
            }
            ObTick(tick, now = now, past = i < at && !skipped, shut = !now && !can, say = say)
        }
    }

    /** The cue's fill, 0 on Welcome to 1 on Done (line 642, `far`). */
    val cueFill: Float get() = step.ordinal / ObStep.entries.lastIndex.toFloat()

    /** The cue leaves on Done (line 642). The toast that also sent it away is not built (D-11). */
    val cueAway: Boolean get() = step == ObStep.Done

    /** A code was read (line 626): the finder holds it, the pairing starts over, and Pair moves on by itself. */
    fun found(): Onboarding = copy(scan = ScanState.Found, pair = PairState.Idle, advance = true, voice = false)

    /** The finder in [state]. A read code goes through [found]. */
    fun scanned(state: ScanState): Onboarding = if (state == ScanState.Found) found() else copy(scan = state)

    /**
     * Allow's pairing in [state]. Paired while Allow shows arms its move on (line 630); anything else disarms it, so a
     * binding that lands on another step moves nothing by itself (review WR-52). Paired behind a skipped Done makes it
     * the paired Done, so Done reads the binding that landed there (review CR-51).
     */
    fun pairing(state: PairState): Onboarding = copy(
        pair = state,
        skipped = skipped && state != PairState.Done,
        advance = state == PairState.Done && step == ObStep.Allow,
    )

    /**
     * Allow's pairing on its answer (line 630, D-16): Paired once a binding sent with it is stored, [paired]; Expired,
     * as a used code is, when the computer refused the code, [refused] (review IN-54); and Lost when a Wi-Fi pairing
     * could not reach the computer, [failed]. Only a pairing that was sent takes an answer: one in flight, and one whose
     * code ran out while it was, which still takes a binding that lands late, so Allow never shows Expired over a live
     * binding (review CR-51). On any step, as every plane stays composed.
     */
    fun answered(paired: Boolean, refused: Boolean, failed: Boolean): Onboarding = when {
        pair != PairState.Busy && pair != PairState.Expired -> this
        paired -> pairing(PairState.Done)
        pair == PairState.Busy && refused -> expire()
        pair == PairState.Busy && failed -> pairing(PairState.Lost)
        else -> this
    }

    /**
     * Allow pairing with FSB off and no service running, so nothing would send the code (review WR-51): Access asks for
     * FSB again (D-14). Nothing is sent or saved, and the code read stays, so Pair shows it once FSB is on.
     */
    fun fsbOff(): Onboarding = copy(on = false).go(ObStep.Access)

    /** The code ran out on Allow (line 672): the pairing is expired and the scan starts over. */
    fun expire(): Onboarding = copy(pair = PairState.Expired, scan = ScanState.Idle)

    /** Explore FSB was tapped (D-03). */
    fun open(): Onboarding = copy(opened = true)

    /** The agent bar's next agent (line 674), back to the first after the last. */
    fun nextAgent(): Onboarding = copy(agent = (agent + 1) % OnboardingFlow.AGENTS.size)

    private companion object {
        /** The steps with a nudge (line 586). */
        val NUDGED = setOf(ObStep.Access, ObStep.Pair, ObStep.Allow)
    }
}

/** The onboarding's constants and its rules that need no state: where it opens, the link, the pairing and the roll. */
internal object OnboardingFlow {
    /** How long a nudge shows in the cue (`say()`, line 609). */
    const val NUDGE_MS = 2_200L
    /** From a read code or a done pairing to the flight onward, if nothing changed meanwhile (lines 626 and 630). */
    const val ADVANCE_MS = 900L
    /** "FSB opened" holds this long before Overview (D-03). */
    const val OPENED_MS = 1_400L
    /** The agent bar rolls to the next agent this often while Pair is idle (line 674). */
    const val ROLL_MS = 1_800L
    /** How long a pressed button counts as the door (`leave()`, line 517). */
    const val DOOR_MS = 1_600L
    /** The roll redraws the name this often (line 621). */
    const val ROLL_TICK_MS = 34L
    /** By this time every letter of the name has settled (line 620). */
    const val ROLL_SETTLE_MS = 460L
    /** The roll ends on the name at this time (line 619). */
    const val ROLL_DONE_MS = 560L
    /** Frames in a row that could not be read before the camera counts as failed (D-15). */
    const val FAILED_FRAMES = 30
    /** USB never reports a failed pairing, so Pairing shows Expired this long after the code's expiry (R-1). */
    const val GRACE_MS = 5_000L
    /** The letters a rolling name scrambles through (line 615). */
    const val SCRAMBLE = "abcdefghijklmnopqrstuvwxyz0123456789-_/"

    /**
     * The agent bar's agents in the design's order (line 585). Product names: never translated. The design has two letters
     * for each; the owner chose the agents' own marks (2026-12-26), the ones the browser's onboarding shows.
     */
    val AGENTS: List<ObAgent> = listOf(
        ObAgent("Claude Code", R.drawable.ic_mark_claude),
        ObAgent("Claude Desktop", R.drawable.ic_mark_claude),
        ObAgent("Cursor", R.drawable.ic_mark_cursor),
        ObAgent("VS Code", R.drawable.ic_mark_vscode),
        ObAgent("Antigravity", R.drawable.ic_mark_antigravity),
        ObAgent("Codex", R.drawable.ic_mark_openai),
        ObAgent("Gemini CLI", R.drawable.ic_mark_google),
        ObAgent("OpenCode", R.drawable.ic_mark_opencode),
        ObAgent("Cline", R.drawable.ic_mark_cline),
    )

    /** Where the onboarding opens (D-01): Welcome when guided, otherwise Pair, or Access while FSB is off. */
    fun entry(guided: Boolean, fsbOn: Boolean): ObStep = when {
        guided -> ObStep.Welcome
        fsbOn -> ObStep.Pair
        else -> ObStep.Access
    }

    /** The state at [entry], with nothing scanned or paired yet. */
    fun startAt(entry: ObStep, fsbOn: Boolean): Onboarding = Onboarding(step = entry, on = fsbOn)

    /**
     * The state after the process was ended. A saved Allow comes back as Pair with the scan idle, because the code's
     * token is never saved (Pattern 10). Every other step comes back as it was saved, and so does Voice, which holds no
     * code.
     */
    fun restored(step: ObStep, skipped: Boolean, fsbOn: Boolean, voice: Boolean = false): Onboarding =
        Onboarding(step = if (step == ObStep.Allow && !voice) ObStep.Pair else step, on = fsbOn, skipped = skipped, voice = voice)

    /**
     * The computer's address when the code pairs over Wi-Fi (D-16): a LAN code whose dial is a private IPv4 address.
     * Null means the USB cable, shown as "Computer".
     */
    fun link(purpose: String, dial: String): String? =
        if (purpose == PairingPayload.LAN) PairingPayload.lanHost(dial) else null

    /**
     * A pairing sent at binding version [sent] is done once a binding is stored after it. The version alone is not
     * enough: an Unpair moves it too (Pattern 10).
     */
    fun paired(bound: Boolean, version: Long, sent: Long): Boolean = bound && version > sent

    /**
     * Whether a pairing in [pair] has run out at [now], for a code that expires at [exp], both in milliseconds. Idle
     * runs out with the code; Pairing gets [GRACE_MS] more, since USB never answers a failure (R-1).
     */
    fun expired(pair: PairState, now: Long, exp: Long): Boolean = when (pair) {
        PairState.Idle -> now > exp
        PairState.Busy -> now > exp + GRACE_MS
        PairState.Done, PairState.Expired, PairState.Lost -> false
    }

    /**
     * [name] as the roll draws it [elapsedMs] into its scramble (lines 614-622). From [ROLL_DONE_MS] it is the name.
     * Before that, a space stays, and so does each letter whose time has come: letter i settles at (i + 1) / length of
     * [ROLL_SETTLE_MS]. Every other letter is the [SCRAMBLE] letter at `pick(SCRAMBLE.length)`.
     */
    fun rolled(name: String, elapsedMs: Long, pick: (Int) -> Int): String {
        if (elapsedMs >= ROLL_DONE_MS) return name
        return buildString(name.length) {
            name.forEachIndexed { i, c ->
                val settled = elapsedMs >= (i + 1).toDouble() / name.length * ROLL_SETTLE_MS
                append(if (c == ' ' || settled) c else SCRAMBLE[pick(SCRAMBLE.length)])
            }
        }
    }
}
