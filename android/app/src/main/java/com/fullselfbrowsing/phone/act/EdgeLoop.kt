package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.project.Scrollers

/**
 * The repeats behind a scroll. [run] pages one list: one [step] at a time until a step moves nothing,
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

    /** How a scroll to an edge ended. */
    enum class End {
        /** Nothing there moves any further. */
        EDGE,
        /** A list that says it can still move did not take the scroll. */
        STUCK,
        /** Out of time or steps with more to go. */
        CUT,
        /** The action is no longer the agent's, or the list's window went away. */
        GONE,
    }

    class Run(val moves: Int, val end: End)

    /**
     * scroll_to_top and scroll_to_bottom (quick task 261221-6gm). [look] reads the lists there, inner ones first, and
     * [push] moves one of them a step. A step counts only when the list shows something else after it: a container
     * can take the scroll action and stay where it is. [MISSES] steps that moved nothing end a list, and the next one
     * is tried. It ends when no list has anywhere to go, or when [timeLeft] or [maxSteps] runs out.
     */
    fun toEdge(
        maxSteps: Int,
        stillOurs: () -> Boolean,
        timeLeft: () -> Boolean,
        look: () -> List<Scrollers.ListState>?,
        push: (Scrollers.ListState) -> Boolean,
        pause: () -> Boolean,
    ): Run {
        val misses = HashMap<List<Int>, Int>()
        val refused = HashSet<List<Int>>()
        var moves = 0
        var steps = 0
        var lists = look() ?: return Run(0, End.GONE)
        while (true) {
            if (!stillOurs()) return Run(moves, End.GONE)
            val next = lists.firstOrNull { it.canMove && it.target.path !in refused && (misses[it.target.path] ?: 0) < MISSES }
                ?: return Run(moves, if (lists.any { it.canMove && it.target.path in refused }) End.STUCK else End.EDGE)
            if (steps == maxSteps || !timeLeft()) return Run(moves, End.CUT)
            steps += 1
            val path = next.target.path
            if (!push(next)) {
                refused += path
                continue
            }
            if (!pause()) return Run(moves + 1, End.CUT)
            val seen = look() ?: return Run(moves + 1, End.GONE)
            if (seen.any { it.target.path == path && it.print == next.print }) {
                misses[path] = (misses[path] ?: 0) + 1
            } else {
                misses.remove(path)
                moves += 1
            }
            lists = seen
        }
    }

    /** Two, since a slow app may not have moved its list yet when the first step is looked at. */
    private const val MISSES = 2
}
