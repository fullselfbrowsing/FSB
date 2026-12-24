package com.fullselfbrowsing.phone.act

import kotlin.math.abs

/** A finger path in screen pixels. */
internal data class DragPath(val fromX: Int, val fromY: Int, val toX: Int, val toY: Int) {
    /** Whether the finger moves far enough that Android reads a drag and not a tap. */
    fun travels(minTravel: Int): Boolean = abs(toX - fromX) >= minTravel || abs(toY - fromY) >= minTravel
}

/** The swipes for one scroll, and how far they move the content. */
internal class SwipePlan(val paths: List<DragPath>, val moved: Int)

/** A rectangle in screen pixels, [left, top, right, bottom). */
internal data class Area(val left: Int, val top: Int, val right: Int, val bottom: Int) {
    val height: Int get() = bottom - top
    val centerX: Int get() = left + (right - left) / 2
    val centerY: Int get() = top + (bottom - top) / 2

    fun holds(x: Int, y: Int): Boolean = x in left until right && y in top until bottom

    /** The part of this area inside [other], or null when they do not overlap. */
    fun inside(other: Area): Area? {
        val l = maxOf(left, other.left)
        val t = maxOf(top, other.top)
        val r = minOf(right, other.right)
        val b = minOf(bottom, other.bottom)
        return if (r > l && b > t) Area(l, t, r, b) else null
    }
}

/**
 * Where a scroll's finger goes. Kept apart from the gesture code so the direction can be tested.
 *
 * Android reads a press that moves less than the touch slop as a tap, so no path here is shorter than
 * [minTravel] (twice the slop is passed in): a scroll that would be shorter is not sent at all. Every end
 * stays inside the safe area, the screen without its system gesture edges, so a swipe never turns into
 * Home, Back or the notification shade.
 */
internal object ScrollPaths {
    /**
     * A wheel scroll, as the browser reads it: a positive deltaY scrolls down, so the finger moves up, and a
     * positive deltaX scrolls right, so the finger moves left. Null when the clamped path is too short.
     */
    fun wheel(x: Int, y: Int, deltaX: Int, deltaY: Int, safe: Area, minTravel: Int): DragPath? {
        if (deltaX == 0 && deltaY == 0) return null
        val lastX = (safe.right - 1).coerceAtLeast(safe.left)
        val lastY = (safe.bottom - 1).coerceAtLeast(safe.top)
        val fromX = x.coerceIn(safe.left, lastX)
        val fromY = y.coerceIn(safe.top, lastY)
        val toX = (fromX.toLong() - deltaX).coerceIn(safe.left.toLong(), lastX.toLong()).toInt()
        val toY = (fromY.toLong() - deltaY).coerceIn(safe.top.toLong(), lastY.toLong()).toInt()
        return DragPath(fromX, fromY, toX, toY).takeIf { it.travels(minTravel) }
    }

    /**
     * Swipes through the middle of [area] that move the content by [amount] pixels, or by one page (three
     * fifths of the area) when no amount is given. Forward moves the content up, so the finger moves up.
     * A list starts to move only once the finger has passed the touch slop (half of [minTravel]), so each
     * swipe travels that much further than the content should move. One swipe covers at most nine tenths of
     * the area, so a larger amount is split into several, up to [maxSwipes]. An amount smaller than one
     * short swipe moves that short swipe. Empty when the area has no room.
     */
    fun swipes(area: Area, forward: Boolean, amount: Int, minTravel: Int, maxSwipes: Int = MAX_SWIPES): SwipePlan {
        val reach = area.height * 9 / 10
        if (reach <= 0 || reach < minTravel) return SwipePlan(emptyList(), 0)
        val slop = minTravel / 2
        var left = if (amount > 0) amount else area.height * 3 / 5
        var moved = 0
        val paths = ArrayList<DragPath>()
        while (left > 0 && paths.size < maxSwipes) {
            val travel = (left + slop).coerceIn(minTravel, reach)
            val half = travel / 2
            val from = area.centerY + if (forward) half else -half
            val to = area.centerY + if (forward) -(travel - half) else travel - half
            paths.add(DragPath(area.centerX, from, area.centerX, to))
            left -= travel - slop
            moved += travel - slop
        }
        return SwipePlan(paths, moved)
    }

    /**
     * How many of a list's own one-page scrolls stand in for [amount] pixels where no swipe may be sent: one for each
     * screen height of it, at least one and at most [MAX_SWIPES].
     */
    fun pages(amount: Int, screenHeight: Int): Int =
        if (screenHeight <= 0) 1 else ((amount.toLong() + screenHeight - 1) / screenHeight).coerceIn(1L, MAX_SWIPES.toLong()).toInt()

    /**
     * Where a finger may take hold of [element] without starting a system gesture: the middle of its part inside
     * [safe], or null when none of it is there (quick task 261221-6gm).
     */
    fun grip(element: Area, safe: Area): Pair<Int, Int>? = element.inside(safe)?.let { it.centerX to it.centerY }

    const val MAX_SWIPES = 10
}
