package com.fullselfbrowsing.phone.session

/**
 * The line around the screen and the tab it rises into while the agent works on a phone FSB woke, as the owner's
 * design draws them (android/design/locked/html/TouchToLock.html and PrivacyScreen.html). Everything is in dp from the
 * top left corner of a [width] by [height] screen, and [corners] are the screen's own.
 *
 * Pure: the outlines are SVG path data, so a test holds them to the page letter for letter.
 */
internal class LockFrame(val width: Float, val height: Float, corners: Corners = Corners.NONE, val tab: Float = TAB) {
    /** A screen's rounded corners, as radii. */
    data class Corners(val topLeft: Float, val topRight: Float, val bottomRight: Float, val bottomLeft: Float) {
        companion object {
            val NONE = Corners(0f, 0f, 0f, 0f)
        }
    }

    /** The tab is [TAB_W] wide, and narrower only where the screen leaves no room for its feet beside the corners. */
    val tabWidth: Float
    val tabLeft: Float
    val tabRight: Float
    val tabTop: Float = height - tab

    private val topLeft = line(corners.topLeft)
    private val topRight = line(corners.topRight)
    private val bottomRight: Float
    private val bottomLeft: Float

    init {
        val beside = INSET + maxOf(line(corners.bottomRight), line(corners.bottomLeft)) + FOOT
        tabWidth = (width - 2 * beside).coerceIn(minOf(TAB_MIN_W, width - 2 * (INSET + CORNER + FOOT)), TAB_W)
        tabLeft = (width - tabWidth) / 2
        tabRight = tabLeft + tabWidth
        // A corner never reaches under the tab's foot.
        val room = tabLeft - FOOT - INSET
        bottomRight = minOf(line(corners.bottomRight), room)
        bottomLeft = minOf(line(corners.bottomLeft), room)
    }

    /** The orange line: once around the screen, and over the tab. */
    val line: String = buildString {
        val right = width - INSET
        val bottom = height - INSET
        append("M${n(tabLeft - FOOT)} ${n(bottom)}")
        append("H${n(INSET + bottomLeft)}").append(arc(bottomLeft, INSET, bottom - bottomLeft))
        append("V${n(INSET + topLeft)}").append(arc(topLeft, INSET + topLeft, INSET))
        append("H${n(right - topRight)}").append(arc(topRight, right, INSET + topRight))
        append("V${n(bottom - bottomRight)}").append(arc(bottomRight, right - bottomRight, bottom))
        append("H${n(tabRight + FOOT)}").append(tabOutline(bottom)).append("Z")
    }

    /** The black tab, down to the screen's edge. */
    val fill: String = buildString {
        append("M${n(tabRight + FOOT)} ${n(height)}V${n(height - INSET)}")
        append(tabOutline(height - INSET)).append("V${n(height)}Z")
    }

    /** From the right foot, up over the tab, to the left foot. */
    private fun tabOutline(bottom: Float): String =
        arc(FOOT, tabRight, bottom - FOOT) + "V${n(tabTop + FOOT)}" + arc(FOOT, tabRight - FOOT, tabTop, 0) +
            "H${n(tabLeft + FOOT)}" + arc(FOOT, tabLeft, tabTop + FOOT, 0) + "V${n(bottom - FOOT)}" + arc(FOOT, tabLeft - FOOT, bottom)

    companion object {
        /** The line's middle runs this far from the edge: half its [STROKE]. */
        const val INSET = 1.25f
        const val STROKE = 2.5f

        /** The line's corner where the screen's is square, or Android does not say. */
        const val CORNER = 4f

        /** The one radius of the tab: its shoulders and its feet. */
        const val FOOT = 22f
        const val TAB_W = 246f
        const val TAB_MIN_W = 200f

        /** The tab's height with the step under the first row, and without it. */
        const val TAB = 70f
        const val TAB_SHORT = 48f

        /** The line's radius in a screen corner of [screen]: the same centre, one [INSET] in. */
        fun line(screen: Float): Float = maxOf(CORNER, screen - INSET)

        private fun arc(r: Float, x: Float, y: Float, sweep: Int = 1) = "A${n(r)} ${n(r)} 0 0 $sweep ${n(x)} ${n(y)}"

        /** A number as the page writes it: no trailing zero, and at most four decimals. */
        private fun n(value: Float): String {
            val rounded = Math.round(value * 10_000.0) / 10_000.0
            return if (rounded == Math.rint(rounded)) rounded.toLong().toString() else rounded.toString()
        }
    }
}
