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
 * size. A small carousel is never used in its place: the scroll is at its edge. A list inside the chosen one that
 * is at least that size and can move is used instead, as a finger on it would move it first: Samsung wraps a
 * settings list in a full-screen container that takes the scroll action without moving (quick task 261221-6gm).
 */
object Scrollers {
    /** Every list on screen that moves up or down, with its path, outer lists before the ones inside them. */
    private fun lists(tree: UiNode): List<Pair<List<Int>, UiNode>> {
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
        return found
    }

    fun largest(tree: UiNode, forward: Boolean, windowId: Int = tree.windowId): ScrollChoice {
        val found = lists(tree)
        if (found.isEmpty()) return ScrollChoice.NoScroller
        val biggest = found.maxOf { area(it.second) }
        // Pre-order, so on equal sizes the later one is the inner list, which is the one that moves.
        var best: Pair<List<Int>, UiNode>? = null
        for (candidate in found) {
            val size = area(candidate.second)
            if (size * 2 < biggest || !canMove(candidate.second, forward)) continue
            if (best == null || size >= area(best.second)) best = candidate
        }
        val outer = best ?: return ScrollChoice.AtEdge
        val chosen = found.filter { (path, list) ->
            path.size >= outer.first.size && within(path, outer.first) && area(list) * 2 >= biggest && canMove(list, forward)
        }.maxBy { it.first.size }
        return ScrollChoice.Target(windowId, chosen.first, chosen.second)
    }

    /**
     * One list a scroll to an edge works through: whether it says it can still move, and a print of what it shows.
     * [key] names the same list in every read, which its path does not.
     */
    class ListState(val target: ScrollChoice.Target, val canMove: Boolean, val print: Int, val key: String)

    /**
     * The lists a scroll to an edge works through, inner ones first: [base], and every list around it or inside it
     * that is at least half the size of the biggest one. A list beside it is never one of them, so a scroll that has
     * reached its end does not hand over to a different list. Null when [base] is not on the screen any more.
     */
    fun chain(tree: UiNode, base: ScrollChoice.Target, forward: Boolean, windowId: Int = tree.windowId): List<ListState>? {
        val at = follow(tree, base) ?: return null
        val found = lists(tree)
        val biggest = found.maxOf { area(it.second) }
        val named = HashMap<String, Int>()
        return found
            .filter { (path, list) ->
                path == at || area(list) * 2 >= biggest && (within(path, at) || within(at, path))
            }
            // Outer lists first, so two of one kind keep their numbers from read to read.
            .map { (path, list) ->
                val kind = "${list.className}|${list.resourceId}"
                val number = named.merge(kind, 1, Int::plus)
                ListState(ScrollChoice.Target(windowId, path, list), canMove(list, forward), print(list), "$kind#$number")
            }
            .sortedByDescending { it.target.path.size }
    }

    /**
     * Where the list [was] is in [tree] now, or null when it is gone. A path counts children, and a header that
     * scrolls out of view leaves the tree, so the same list can be at another path after one step (traced on Samsung's
     * Settings, quick task 261221-6gm). It is known by its class and id. Of several, the one that covers most of the
     * place it had is it.
     */
    fun follow(tree: UiNode, was: ScrollChoice.Target): List<Int>? {
        val alike = lists(tree).filter { (_, list) ->
            list.className == was.node.className && list.resourceId == was.node.resourceId &&
                list.uniqueId == was.node.uniqueId && list.packageName == was.node.packageName
        }
        return alike.maxByOrNull { shared(it.second.bounds, was.node.bounds) }?.first
    }

    private fun shared(a: Bounds, b: Bounds): Long =
        (minOf(a.right, b.right) - maxOf(a.left, b.left)).coerceAtLeast(0).toLong() *
            (minOf(a.bottom, b.bottom) - maxOf(a.top, b.top)).coerceAtLeast(0)

    /** Whether [path] is [outer] or leads through it. */
    private fun within(path: List<Int>, outer: List<Int>): Boolean =
        path.size >= outer.size && path.subList(0, outer.size) == outer

    /** What a list shows and where, so that two reads tell whether it moved. */
    private fun print(list: UiNode): Int {
        var sum = 17
        fun add(value: Any?) { sum = sum * 31 + value.hashCode() }
        fun visit(node: UiNode) {
            // A box that is not on screen can hold rows that are (ScreenCapture).
            if (node.visible) {
                add(node.className)
                add(node.resourceId)
                add(node.text)
                add(node.contentDescription)
                add(node.bounds)
            }
            node.children.forEach(::visit)
        }
        visit(list)
        return sum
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
