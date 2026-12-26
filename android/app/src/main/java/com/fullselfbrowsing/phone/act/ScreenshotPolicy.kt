package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.project.Bounds

object ScreenshotPolicy {
    const val WIDTH = 720

    fun shouldCapture(
        interactive: Int,
        expectedAbsent: Boolean,
        unchanged: Boolean,
        explicit: Boolean,
    ): Boolean {
        return interactive == 0 || expectedAbsent || unchanged || explicit
    }

    /**
     * The agent's capture size: the screen's short side becomes [shortEdge] and the long side keeps the aspect ratio,
     * so a landscape screen is as sharp as a portrait one. A screen whose short side is already at most [shortEdge]
     * is never scaled up.
     */
    fun agentSize(width: Int, height: Int, shortEdge: Int): Pair<Int, Int> {
        val short = minOf(width, height)
        if (short <= shortEdge) return width to height
        val long = maxOf(width, height)
        val scaledLong = Math.round(long.toDouble() * shortEdge / short).toInt().coerceAtLeast(1)
        return if (width <= height) shortEdge to scaledLong else scaledLong to shortEdge
    }

    /** The part of [part] inside [whole], or null when there is none (quick task 261221-6gm). */
    fun inside(part: Bounds, whole: Bounds): Bounds? {
        val cut = Bounds(
            maxOf(part.left, whole.left), maxOf(part.top, whole.top),
            minOf(part.right, whole.right), minOf(part.bottom, whole.bottom),
        )
        return cut.takeIf { it.right > it.left && it.bottom > it.top }
    }

    /**
     * A recording still's size: [wide] pixels across whatever the orientation, as Session replay's Detail says. A
     * wider choice than [WIDTH] stops at the screen's own width, where more pixels would only take storage.
     */
    fun stillSize(width: Int, height: Int, wide: Int = WIDTH): Pair<Int, Int> {
        val scaledWidth = wide.coerceAtMost(width.coerceAtLeast(WIDTH))
        val scaledHeight = ((height * (scaledWidth.toFloat() / width.coerceAtLeast(1))).toInt()).coerceAtLeast(1)
        return scaledWidth to scaledHeight
    }
}
