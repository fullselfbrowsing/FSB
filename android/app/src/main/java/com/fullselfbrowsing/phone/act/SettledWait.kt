package com.fullselfbrowsing.phone.act

open class SettleClock {
    open fun sleep(ms: Long) = Unit
    open fun now(): Long = 0L
}

class InstantSettle : SettleClock() {
    private var at = 0L

    override fun sleep(ms: Long) {
        at += ms
    }

    override fun now(): Long = at
}

class RealSettle : SettleClock() {
    override fun sleep(ms: Long) {
        if (ms > 0) Thread.sleep(ms)
    }

    // A clock that never jumps, so a change of the wall clock cannot cut a wait short or stretch it.
    override fun now(): Long = System.nanoTime() / 1_000_000L
}

/**
 * Waits for an action's effect. First it waits for the screen to change at all, since a launch, Back,
 * Recents or a swipe lands after the call returns; then it waits for the screen to stop changing. An
 * action that changes nothing costs only the first window.
 *
 * The screen is read every [SAMPLE_MS]. Once it has changed, a read that finds it the same but comes before
 * [QUIET_MS] have passed is followed by one at the end of that window, not a whole [SAMPLE_MS] later: on the
 * fixed grid a read a few milliseconds early cost another hundred (quick task 261225-j9n).
 */
class SettledWait(
    private val sample: () -> String,
    private val clock: SettleClock = RealSettle(),
) {
    fun await(before: String, firstChangeMs: Long = FIRST_CHANGE_MS): String {
        val start = clock.now()
        var last = sample()
        // The last sample that was a screen. A failed read (empty) is never the answer, and never hides a
        // change already seen behind the screen from before the action.
        var lastGood = last.takeIf { it.isNotEmpty() }
        var changed = last.isNotEmpty() && last != before
        var quietSince = clock.now()
        // Bounded by samples as well as by time, so a clock that never moves cannot hold an action. Two for
        // each SAMPLE_MS: a sleep cut to the end of the quiet window always follows a whole one.
        repeat(2 * (MAX_MS / SAMPLE_MS).toInt() + 1) {
            val now = clock.now()
            val elapsed = now - start
            if (elapsed >= MAX_MS) return lastGood ?: before
            if (!changed && elapsed >= firstChangeMs) return lastGood ?: before
            val quietLeft = if (changed) (QUIET_MS - (now - quietSince)).coerceAtLeast(0) else SAMPLE_MS
            clock.sleep(minOf(SAMPLE_MS, MAX_MS - elapsed, quietLeft))
            val next = sample()
            if (next.isNotEmpty()) lastGood = next
            if (next != last) {
                last = next
                quietSince = clock.now()
                if (next.isNotEmpty() && next != before) changed = true
            } else if (changed && clock.now() - quietSince >= QUIET_MS) {
                return lastGood ?: before
            }
        }
        return lastGood ?: before
    }

    companion object {
        const val FIRST_CHANGE_MS = 1_000L
        const val NAVIGATION_FIRST_CHANGE_MS = 2_000L
        const val MAX_MS = 3_000L
        const val QUIET_MS = 150L
        const val SAMPLE_MS = 100L

        /** How long an action gets to show any change: longer for ones that switch the screen. */
        fun firstChangeFor(tool: String, key: String?): Long = when (tool) {
            "open_tab", "navigate", "switch_tab", "go_back", "back", "close_tab" -> NAVIGATION_FIRST_CHANGE_MS
            "keyPress" -> if (key?.lowercase() in screenKeys) NAVIGATION_FIRST_CHANGE_MS else FIRST_CHANGE_MS
            else -> FIRST_CHANGE_MS
        }

        private val screenKeys = setOf("home", "keycode_home", "recents", "keycode_app_switch", "back", "keycode_back")
    }
}
