package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.ScrollChoice
import com.fullselfbrowsing.phone.project.Scrollers
import com.fullselfbrowsing.phone.project.UiNode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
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

    /** A list that shows row [at] of [rows] and says it can move until it is there. [lies] keeps saying so. */
    private class Rows(val path: List<Int>, val rows: Int, val step: Int = 1, val takes: Boolean = true, val lies: Boolean = false) {
        var at = 0
        var pushes = 0
        fun state() = Scrollers.ListState(ScrollChoice.Target(1, path, UiNode(windowId = 1, bounds = Bounds(0, 0, 10, 10))), lies || at < rows, at, path.toString())
        fun push(): Boolean {
            pushes += 1
            if (takes) at = minOf(rows, at + step)
            return takes
        }
    }

    private fun toEdge(
        vararg lists: Rows,
        maxSteps: Int = 40,
        stillOurs: () -> Boolean = { true },
        timeLeft: () -> Boolean = { true },
        pause: () -> Boolean = { true },
    ) = EdgeLoop.toEdge(
        maxSteps, stillOurs, timeLeft,
        look = { lists.map { it.state() } },
        push = { asked -> lists.single { it.path == asked.target.path }.push() },
        pause = pause,
    )

    @Test
    fun aListIsAtItsEdgeWhenItSaysSoAndNoStepIsSpentFindingOut() {
        val list = Rows(listOf(0), rows = 7)
        val run = toEdge(list)
        assertEquals(EdgeLoop.End.EDGE, run.end)
        assertEquals(7, run.moves)
        assertEquals(7, list.pushes)
        val there = toEdge(list)
        assertEquals(0, there.moves)
        assertEquals(EdgeLoop.End.EDGE, there.end)
        assertEquals("a list already there is left alone", 7, list.pushes)
    }

    @Test
    fun aContainerThatTakesTheScrollWithoutMovingCostsTwoStepsAndNotTheWholeCall() {
        // Quick task 261221-6gm: Samsung's settings container did this for all 20 steps, 12 seconds.
        val list = Rows(listOf(0, 1), rows = 3)
        val wrapper = Rows(listOf(0), rows = 0, lies = true)
        val run = toEdge(list, wrapper)
        assertEquals(EdgeLoop.End.EDGE, run.end)
        assertEquals("only steps that moved something count", 3, run.moves)
        assertEquals(2, wrapper.pushes)
        // One that stands still once, because the app was slow, is asked again.
        var looks = 0
        val slow = Rows(listOf(0), rows = 2)
        val late = EdgeLoop.toEdge(40, { true }, { true }, look = {
            looks += 1
            listOf(if (looks == 2) Rows(listOf(0), rows = 2).state() else slow.state())
        }, push = { slow.push() }, pause = { true })
        assertEquals(EdgeLoop.End.EDGE, late.end)
        assertEquals(2, slow.pushes)
    }

    @Test
    fun aContainerStandingStillIsNotTheEndWhileTheListInItIsNotThere() {
        // The list itself says there is more and does not move: nothing proves it is the end, so it is not called one.
        val still = Rows(listOf(0, 1), rows = 0, lies = true)
        val run = toEdge(still, Rows(listOf(0), rows = 2))
        assertEquals(EdgeLoop.End.STILL, run.end)
        assertEquals(2, run.moves)
    }

    @Test
    fun aListThatChangesPlaceIsStillTheSameList() {
        val list = Rows(listOf(0, 5), rows = 6)
        var place = 5
        val run = EdgeLoop.toEdge(40, { true }, { true }, look = {
            listOf(list.state().let { Scrollers.ListState(ScrollChoice.Target(1, listOf(0, place), it.target.node), it.canMove, 7, "apps#1") })
        }, push = { place -= 1; list.push() }, pause = { true })
        // Its print never changes here, so its steps are counted against it whatever place it is at.
        assertEquals(2, list.pushes)
        assertEquals(EdgeLoop.End.STILL, run.end)
    }

    @Test
    fun outOfTimeOrStepsIsNotTheEdge() {
        var clock = 0
        val long = Rows(listOf(0), rows = 1_000)
        val timed = toEdge(long, timeLeft = { clock < 5 }, pause = { clock += 1; true })
        assertEquals(EdgeLoop.End.CUT, timed.end)
        assertEquals(5, timed.moves)
        val capped = toEdge(Rows(listOf(0), rows = 1_000), maxSteps = 8)
        assertEquals(EdgeLoop.End.CUT, capped.end)
        assertEquals(8, capped.moves)
        // The last step it had time for reached the end: that is the edge.
        clock = 0
        val just = toEdge(Rows(listOf(0), rows = 5), timeLeft = { clock < 5 }, pause = { clock += 1; true })
        assertEquals(EdgeLoop.End.EDGE, just.end)
    }

    @Test
    fun aListThatRefusesOrGoesAwayIsNotTheEdgeEither() {
        val stuck = Rows(listOf(0), rows = 4, takes = false)
        val run = toEdge(stuck)
        assertEquals(EdgeLoop.End.STUCK, run.end)
        assertEquals(0, run.moves)
        assertEquals("asked once, as the sink tried a swipe too", 1, stuck.pushes)
        val list = Rows(listOf(0), rows = 9)
        val touched = toEdge(list, stillOurs = { list.pushes < 2 })
        assertEquals(EdgeLoop.End.GONE, touched.end)
        assertEquals(2, list.pushes)
        var looks = 0
        val gone = EdgeLoop.toEdge(40, { true }, { true }, look = {
            looks += 1
            if (looks == 1) listOf(Rows(listOf(0), rows = 9).state()) else null
        }, push = { true }, pause = { true })
        assertEquals(EdgeLoop.End.GONE, gone.end)
        assertEquals(EdgeLoop.End.GONE, EdgeLoop.toEdge(40, { true }, { true }, { null }, { true }, { true }).end)
        assertTrue(toEdge(Rows(listOf(0), rows = 9), pause = { false }).moves == 1)
    }
}
