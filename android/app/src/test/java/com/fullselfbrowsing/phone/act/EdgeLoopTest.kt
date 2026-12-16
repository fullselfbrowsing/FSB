package com.fullselfbrowsing.phone.act

import org.junit.Assert.assertEquals
import org.junit.Test

/** Review WR-10 of quick task 261216-0s3: scroll_to_top and scroll_to_bottom stop when they should. */
class EdgeLoopTest {
    @Test
    fun itStopsAtTheEndOfTheList() {
        var left = 3
        val moves = EdgeLoop.run(20, { true }, { left-- > 0 }, { true })
        assertEquals(3, moves)
    }

    @Test
    fun itStopsAtTheStepCap() {
        assertEquals(20, EdgeLoop.run(20, { true }, { true }, { true }))
    }

    @Test
    fun aTouchOrAStopEndsItBeforeTheNextStep() {
        var steps = 0
        var ours = true
        val moves = EdgeLoop.run(20, { ours }, {
            steps += 1
            if (steps == 2) ours = false
            true
        }, { true })
        assertEquals(2, moves)
        assertEquals(2, steps)
    }

    @Test
    fun aLoopThatMayNotWaitTakesOneStep() {
        var steps = 0
        assertEquals(1, EdgeLoop.run(20, { true }, { steps += 1; true }, { false }))
        assertEquals(1, steps)
    }
}
