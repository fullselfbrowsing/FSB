package com.fullselfbrowsing.phone.project

/**
 * The windows as they were read. [cut] is true when a part that is on screen was left out, so a picture of the screen
 * would show something nothing here has seen. Off-screen parts left out do not count: no snapshot lists them.
 */
data class CapturedScreen(val nodes: List<UiNode>, val cut: Boolean = false)

/**
 * Reads window trees within a limit, what is on screen first (quick task 261224-2y0).
 *
 * A web page hands over its whole document, so one long table is thousands of nodes of which a few hundred show. Up to
 * then the limit was an error that counted as an attack, stopped the agent and removed the pairing. Now every node that
 * is visible, up to [limit], and the nodes right beside or under one are read first. What hangs under a node that is not
 * visible comes after, and only when all windows still fit the limit with all of that window's: a tree that fits is
 * whole, as it always was, and one that does not is [UiNode.partial], the same one each time that screen is read.
 *
 * The injection check and the snapshot read the same tree. What is left out here is not checked, and the agent never
 * gets to see it either.
 */
internal class ScreenCapture<N : Any>(
    private val source: Source<N>,
    private val large: LargeWindows,
    private val limit: Int = MAX_SCREEN_NODES,
) {
    /** Where the nodes come from: the live windows, or a test's own. */
    interface Source<N : Any> {
        fun childCount(node: N): Int
        fun child(node: N, index: Int): N?

        /** [node] itself, without its children. */
        fun read(node: N, windowId: Int, windowType: Int): UiNode
        fun release(node: N)
    }

    /** A node that is not visible, whose children wait until everything on screen was read. */
    private class Waiting<N : Any>(val node: N, val children: ArrayList<UiNode>, val depth: Int)

    private class Window<N : Any>(val id: Int, val type: Int, val tree: UiNode) {
        val waiting = ArrayList<Waiting<N>>()
        var partial = false
    }

    private val windows = ArrayList<Window<N>>()
    private var cut = false

    /** The nodes on screen, and those that are not but have a parent there. Neither takes the other's room. */
    private var shown = 0
    private var beside = 0

    /** What is left for the off-screen parts. */
    private var room = 0

    /** Something visible was read under a node that is not, so leaving that part out leaves out what a picture shows. */
    private var shownBelow = false

    /** Reads what is on screen under [root], which stays the caller's to release. */
    fun add(root: N, windowId: Int, windowType: Int) {
        if (full()) {
            cut = true
            return
        }
        shown += 1
        val children = ArrayList<UiNode>()
        val window = Window<N>(windowId, windowType, source.read(root, windowId, windowType).copy(children = children))
        windows.add(window)
        readShown(root, children, window, 0)
    }

    /** Adds the off-screen parts of each window that has room for all of its own, and lets go of every node held. */
    fun finish(): CapturedScreen {
        try {
            room = limit - shown - beside
            windows.forEach(::readOffScreen)
        } finally {
            windows.forEach { window -> window.waiting.forEach { source.release(it.node) } }
        }
        return CapturedScreen(windows.map { if (it.partial) it.tree.copy(partial = true) else it.tree }, cut)
    }

    private fun full(): Boolean = shown >= limit || beside >= limit * BESIDE

    private fun readShown(node: N, into: ArrayList<UiNode>, window: Window<N>, depth: Int) {
        for (index in 0 until source.childCount(node)) {
            if (depth == MAX_DEPTH || full()) {
                window.partial = true
                cut = true
                return
            }
            val child = source.child(node, index)
            if (child == null) {
                beside += 1
                continue
            }
            val children = ArrayList<UiNode>()
            val read = source.read(child, window.id, window.type).copy(children = children, index = index)
            into.add(read)
            if (!read.visible) {
                beside += 1
                window.waiting.add(Waiting(child, children, depth + 1))
                continue
            }
            shown += 1
            try {
                readShown(child, children, window, depth + 1)
            } finally {
                source.release(child)
            }
        }
    }

    private fun readOffScreen(window: Window<N>) {
        val parents = window.waiting.filter { source.childCount(it.node) > 0 }
        if (parents.isEmpty()) return
        val known = large.of(window.id)
        if (known != null) {
            window.partial = true
            cut = cut || known.shownBelow
            return
        }
        val before = room
        shownBelow = false
        if (parents.all { readAll(it.node, it.children, window, it.depth) }) return
        parents.forEach { it.children.clear() }
        room = before
        window.partial = true
        cut = cut || shownBelow
        large.note(window.id, shownBelow)
    }

    /** Everything under [node], or false when there is no room for it. */
    private fun readAll(node: N, into: ArrayList<UiNode>, window: Window<N>, depth: Int): Boolean {
        for (index in 0 until source.childCount(node)) {
            if (depth == MAX_DEPTH || room <= 0) return false
            room -= 1
            val child = source.child(node, index) ?: continue
            try {
                val children = ArrayList<UiNode>()
                val read = source.read(child, window.id, window.type).copy(children = children, index = index)
                into.add(read)
                shownBelow = shownBelow || read.visible
                if (!readAll(child, children, window, depth + 1)) return false
            } finally {
                source.release(child)
            }
        }
        return true
    }

    private companion object {
        /** The reads walk down by recursion, so a tree is followed this deep and no further. */
        const val MAX_DEPTH = 128

        /**
         * How many times [limit] nodes that are not on screen may be looked at beside those that are. A long flat page,
         * scrolled far down, has them all before the first one that shows.
         */
        const val BESIDE = 2
    }
}

/**
 * The windows whose off-screen part did not fit a moment ago. Finding that out reads thousands of nodes and can take
 * seconds, and one call reads the screen several times, so for [HOLD_MS] it is not tried again.
 */
internal class LargeWindows(private val now: () -> Long) {
    class Hold(val until: Long, val shownBelow: Boolean)

    private val holds = HashMap<Int, Hold>()

    @Synchronized
    fun of(windowId: Int): Hold? = holds[windowId]?.takeIf { now() < it.until }

    @Synchronized
    fun note(windowId: Int, shownBelow: Boolean) {
        val at = now()
        holds.values.removeAll { it.until <= at }
        holds[windowId] = Hold(at + HOLD_MS, shownBelow)
    }

    internal companion object {
        const val HOLD_MS = 15_000L
    }
}
