package com.fullselfbrowsing.phone.act

/** A finger path in screen pixels. */
internal data class DragPath(val fromX: Int, val fromY: Int, val toX: Int, val toY: Int)

/** Where a scroll's finger goes. Kept apart from the gesture code so the direction can be tested. */
internal object ScrollPaths {
    /**
     * A wheel scroll, as the browser reads it: a positive deltaY scrolls down, so the finger moves up, and a
     * positive deltaX scrolls right, so the finger moves left. Both ends are kept inside the screen
     * [left, top, right, bottom). Null when nothing would move, so a scroll is never sent as a tap.
     */
    fun wheel(x: Int, y: Int, deltaX: Int, deltaY: Int, left: Int, top: Int, right: Int, bottom: Int): DragPath? {
        if (deltaX == 0 && deltaY == 0) return null
        val lastX = (right - 1).coerceAtLeast(left)
        val lastY = (bottom - 1).coerceAtLeast(top)
        val fromX = x.coerceIn(left, lastX)
        val fromY = y.coerceIn(top, lastY)
        val toX = (fromX.toLong() - deltaX).coerceIn(left.toLong(), lastX.toLong()).toInt()
        val toY = (fromY.toLong() - deltaY).coerceIn(top.toLong(), lastY.toLong()).toInt()
        if (toX == fromX && toY == fromY) return null
        return DragPath(fromX, fromY, toX, toY)
    }

    /**
     * A swipe through the middle of an area of [height] pixels centred on ([centerX], [centerY]). Forward
     * moves the content up, so the finger moves up. [amount] pixels when given, else three fifths of the
     * area, and never more than nine tenths of it. Null when the area has no room.
     */
    fun swipe(centerX: Int, centerY: Int, height: Int, forward: Boolean, amount: Int): DragPath? {
        val travel = (if (amount > 0) amount else height * 3 / 5).coerceAtMost(height * 9 / 10)
        if (travel <= 0) return null
        val half = travel / 2
        val from = centerY + if (forward) half else -half
        val to = centerY + if (forward) -half else half
        if (from == to) return null
        return DragPath(centerX, from, centerX, to)
    }
}
