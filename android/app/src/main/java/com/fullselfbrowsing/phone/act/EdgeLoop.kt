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
        /** The inner list stopped moving while it still says it can. It may be the end, and nothing proves it. */
        STILL,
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
     * is tried. It is the edge when the inner list says it can move no further and no list around it moves: a
     * container's own word is not enough, nor is its standing still. [timeLeft] and [maxSteps] end it before that.
     */
    fun toEdge(
        maxSteps: Int,
        stillOurs: () -> Boolean,
        timeLeft: () -> Boolean,
        look: () -> List<Scrollers.ListState>?,
        push: (Scrollers.ListState) -> Boolean,
        pause: () -> Boolean,
    ): Run {
        val misses = HashMap<String, Int>()
        val refused = HashSet<String>()
        var moves = 0
        var steps = 0
        var lists = look() ?: return Run(0, End.GONE)
        while (true) {
            if (!stillOurs()) return Run(moves, End.GONE)
            val next = lists.firstOrNull { it.canMove && it.key !in refused && (misses[it.key] ?: 0) < MISSES }
                ?: return Run(moves, ended(lists, refused))
            if (steps == maxSteps || !timeLeft()) return Run(moves, End.CUT)
            steps += 1
            if (!push(next)) {
                refused += next.key
                continue
            }
            if (!pause()) return Run(moves + 1, End.CUT)
            val seen = look() ?: return Run(moves + 1, End.GONE)
            if (seen.any { it.key == next.key && it.print == next.print }) {
                misses[next.key] = (misses[next.key] ?: 0) + 1
            } else {
                misses.remove(next.key)
                moves += 1
            }
            lists = seen
        }
    }

    private fun ended(lists: List<Scrollers.ListState>, refused: Set<String>): End = when {
        lists.any { it.canMove && it.key in refused } -> End.STUCK
        lists.firstOrNull()?.canMove == true -> End.STILL
        else -> End.EDGE
    }

    /** Two, since a slow app may not have moved its list yet when the first step is looked at. */
    private const val MISSES = 2
}
