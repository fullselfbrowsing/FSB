package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.PasswordMask

/**
 * The windows as they were read. [cut] is true when a part was left out that may be on screen, so a picture of the
 * screen could show something nothing here has seen.
 */
data class CapturedScreen(val nodes: List<UiNode>, val cut: Boolean = false)

/**
 * Reads one window's tree within limits (quick task 261224-2y0).
 *
 * A web page hands over its whole document, so one long table is thousands of nodes of which a few hundred show. Up to
 * then the limit was an error that counted as an attack, stopped the agent and removed the pairing. Now every node is
 * looked at, and a tree of more than [limit] keeps what is on screen, the way down to it, and what names a one-time
 * code, by which the digits beside it are masked. It is [UiNode.partial] then. A smaller tree is whole, as it always was.
 *
 * A node that is not visible says nothing about what is under it: Chrome's box around a page is one screen tall, so it
 * is off screen after one scroll while the rows in it show (seen on the owner's S24, 2026-12-24). So those are looked
 * into as well, after everything under visible nodes.
 *
 * The injection check and the snapshot read the same tree. What is left out here is not checked, and the agent never
 * gets to see it either.
 */
internal class ScreenCapture<N : Any>(
    private val source: Source<N>,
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

    /** A node that is not visible, whose children wait until everything under visible ones was looked at. */
    private class Waiting<N : Any>(val node: N, val children: ArrayList<UiNode>, val depth: Int)

    private val waiting = ArrayDeque<Waiting<N>>()
    private var looked = 0
    private var shown = 0
    private var cut = false

    /** The tree under [root], which stays the caller's to release. */
    fun read(root: N, windowId: Int, windowType: Int): CapturedScreen {
        waiting.clear()
        looked = 1
        shown = 1
        cut = false
        val children = ArrayList<UiNode>()
        val tree = source.read(root, windowId, windowType).copy(children = children)
        try {
            look(root, children, windowId, windowType, 0)
            while (waiting.isNotEmpty()) {
                val next = waiting.removeFirst()
                try {
                    look(next.node, next.children, windowId, windowType, next.depth)
                } finally {
                    source.release(next.node)
                }
            }
        } finally {
            waiting.forEach { source.release(it.node) }
        }
        if (!cut && looked <= limit) return CapturedScreen(listOf(tree))
        return CapturedScreen(listOf(tree.copy(children = tree.children.mapNotNull(::kept), partial = true)), cut)
    }

    /** Reads the children of [node], and everything under those that are visible. */
    private fun look(node: N, into: ArrayList<UiNode>, windowId: Int, windowType: Int, depth: Int) {
        for (index in 0 until source.childCount(node)) {
            if (depth == MAX_DEPTH || shown >= limit || looked >= limit * LOOKS) {
                cut = true
                return
            }
            looked += 1
            val child = source.child(node, index) ?: continue
            var held = false
            try {
                val children = ArrayList<UiNode>()
                val read = source.read(child, windowId, windowType).copy(children = children, index = index)
                into.add(read)
                if (read.visible) {
                    shown += 1
                    look(child, children, windowId, windowType, depth + 1)
                } else if (source.childCount(child) > 0) {
                    held = waiting.add(Waiting(child, children, depth + 1))
                }
            } finally {
                if (!held) source.release(child)
            }
        }
    }

    /** [node] with what is kept under it, or null when nothing here is. */
    private fun kept(node: UiNode): UiNode? {
        val children = node.children.mapNotNull(::kept)
        if (!node.visible && children.isEmpty() && !PasswordMask.namesCode(node)) return null
        return if (children.size == node.children.size && children.indices.all { children[it] === node.children[it] }) node
        else node.copy(children = children)
    }

    internal companion object {
        /** The reads walk down by recursion, so a tree is followed this deep and no further. */
        const val MAX_DEPTH = 128

        /** How many times [limit] nodes are looked at in all, to find those that are on screen. */
        const val LOOKS = 4
    }
}
