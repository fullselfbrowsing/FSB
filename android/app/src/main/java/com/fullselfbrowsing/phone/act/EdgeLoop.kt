package com.fullselfbrowsing.phone.act

/**
 * The repeat behind scroll_to_top and scroll_to_bottom: one [step] at a time until a step moves nothing,
 * [maxSteps] have run, or [stillOurs] says the action no longer belongs to the agent (it was stopped, the
 * person touched the screen, or a protected screen came up). [pause] runs between steps and returns false
 * when the loop may not wait, which ends it after the step it just took. Returns how many steps moved.
 */
internal object EdgeLoop {
    fun run(maxSteps: Int, stillOurs: () -> Boolean, step: () -> Boolean, pause: () -> Boolean): Int {
        var moves = 0
        while (moves < maxSteps && stillOurs() && step()) {
            moves += 1
            if (!pause()) break
        }
        return moves
    }
}
