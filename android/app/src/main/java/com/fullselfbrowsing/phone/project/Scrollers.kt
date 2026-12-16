package com.fullselfbrowsing.phone.project

/** What a scroll would move, decided on a captured tree so the choice can be tested without a phone. */
sealed class ScrollChoice {
    /** The scroller at [path] (child indexes from the window root) in window [windowId]. */
    class Target(val windowId: Int, val path: List<Int>, val node: UiNode) : ScrollChoice()

    /** There are lists here, and the one the person is looking at can move no further that way. */
    object AtEdge : ScrollChoice()

    /** Nothing on this screen takes a scroll, so only a swipe can move it. */
    object NoScroller : ScrollChoice()

    /** The ref named no live node. */
    object Missing : ScrollChoice()
}

/**
 * Picks the list a scroll moves. Pagers and carousels that only move sideways are never picked for up or
 * down, so "scroll down" in a tabbed app moves the tab's list and does not switch tabs. Of the lists that
 * are left, the largest is the one the person is looking at. When it cannot move that way, a list of at
 * least half its size that can is used, which covers a list nested in an outer scroller of about the same
 * size. A small carousel is never used in its place: the scroll is at its edge.
 */
object Scrollers {
    fun largest(tree: UiNode, forward: Boolean, windowId: Int = tree.windowId): ScrollChoice {
        val found = ArrayList<Pair<List<Int>, UiNode>>()
        val path = ArrayList<Int>()
        fun visit(node: UiNode) {
            if (node.scrollable && node.visible && !node.horizontalOnly && area(node) > 0) found.add(path.toList() to node)
            for (child in node.children) {
                path.add(child.index)
                visit(child)
                path.removeAt(path.size - 1)
            }
        }
        visit(tree)
        if (found.isEmpty()) return ScrollChoice.NoScroller
        val biggest = found.maxOf { area(it.second) }
        // Pre-order, so on equal sizes the later one is the inner list, which is the one that moves.
        var best: Pair<List<Int>, UiNode>? = null
        for (candidate in found) {
            val size = area(candidate.second)
            if (size * 2 < biggest || !canMove(candidate.second, forward)) continue
            if (best == null || size >= area(best.second)) best = candidate
        }
        val chosen = best ?: return ScrollChoice.AtEdge
        return ScrollChoice.Target(windowId, chosen.first, chosen.second)
    }

    /**
     * The list a scroll on the node at [refPath] moves: the nearest scroller on the way down to it,
     * counting the node itself. Null when nothing on that path scrolls.
     */
    fun around(tree: UiNode, refPath: List<Int>, forward: Boolean, windowId: Int = tree.windowId): ScrollChoice? {
        var node = tree
        var nearest: Pair<List<Int>, UiNode>? = if (scrolls(tree)) emptyList<Int>() to tree else null
        for ((depth, index) in refPath.withIndex()) {
            node = node.children.firstOrNull { it.index == index } ?: return null
            if (scrolls(node)) nearest = refPath.subList(0, depth + 1).toList() to node
        }
        val (path, list) = nearest ?: return null
        if (!canMove(list, forward)) return ScrollChoice.AtEdge
        return ScrollChoice.Target(windowId, path, list)
    }

    private fun scrolls(node: UiNode): Boolean = node.scrollable && !node.horizontalOnly

    private fun canMove(node: UiNode, forward: Boolean): Boolean =
        if (forward) node.canScrollForward else node.canScrollBackward

    private fun area(node: UiNode): Long {
        val width = (node.bounds.right - node.bounds.left).coerceAtLeast(0).toLong()
        val height = (node.bounds.bottom - node.bounds.top).coerceAtLeast(0).toLong()
        return width * height
    }
}
