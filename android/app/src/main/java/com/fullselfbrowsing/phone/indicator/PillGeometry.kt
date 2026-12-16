package com.fullselfbrowsing.phone.indicator

import kotlin.math.hypot

/**
 * Where the status pill docks: the extension's six positions (`utils/pill-position.js`), with its
 * storage keys. Top right is the default and the fallback for anything unknown.
 */
internal enum class PillPosition(val key: String, val label: String) {
    TOP_LEFT("top-left", "Top left"),
    TOP_CENTER("top-center", "Top center"),
    TOP_RIGHT("top-right", "Top right"),
    BOTTOM_LEFT("bottom-left", "Bottom left"),
    BOTTOM_CENTER("bottom-center", "Bottom center"),
    BOTTOM_RIGHT("bottom-right", "Bottom right");

    enum class Side { LEFT, CENTER, RIGHT }

    val top: Boolean get() = ordinal < 3
    val side: Side get() = Side.entries[ordinal % 3]

    companion object {
        val DEFAULT = TOP_RIGHT

        fun of(key: String?): PillPosition = entries.firstOrNull { it.key == key } ?: DEFAULT

        /**
         * The saved position. Before the six positions the phone stored only top or bottom, both
         * centred; a saved bottom with no position reads as bottom centre.
         */
        fun stored(key: String?, legacyBottom: Boolean): PillPosition = when {
            entries.any { it.key == key } -> of(key)
            legacyBottom -> BOTTOM_CENTER
            else -> DEFAULT
        }
    }
}

/**
 * The pill's shapes, layout and docking, ported from the extension's `ProgressOverlay._render`,
 * `pill-placement.js` and its stylesheet. Lengths are CSS pixels read as dp.
 */
internal object PillGeometry {
    const val SEED_W = 56f
    const val ROW_H = 36f
    const val LINE_H = 17f
    const val RADIUS = 18f
    /**
     * The owner's one change to the extension's pill (2026-12-16): it may grow to 80% of the portrait
     * screen width instead of 248 px.
     */
    const val MAX_SHARE = .8f
    /** `max(16px, env(safe-area-inset-*))`. */
    const val MIN_INSET = 16f
    /** A press becomes a drag after 6 px. */
    const val DRAG_THRESHOLD = 6f
    /** The dock's hit area is at least 44 px tall (`.pill-dock.draggable::before`). */
    const val HIT_MIN_H = 44f
    const val ORIGIN_INSET = 28f
    const val ENTER_Y = 16f
    const val DETAIL_Y = 6f
    const val REVEAL_X = 10f

    // The row, left to right: padding, the wordmark's slot, the divider and its margins, the gap's
    // minimum, the check mark and its margin, and the right padding.
    const val PAD_LEFT = 12f
    const val PAD_RIGHT = 14f
    const val MARK_SLOT = 32f
    const val MARK_W = 27.05f
    const val MARK_H = 17f
    const val DIVIDER_SPAN = 21f
    const val GAP_MIN = 10f
    const val CHECK = 12f
    const val CHECK_SPAN = 20f
    /** The status block sits 5 px into the row (`margin-top: -5px`). */
    const val TEXT_TOP = ROW_H - 5f
    const val TRACK_BOTTOM = 4f
    const val TRACK_H = 2f

    enum class Stage { SEED, HEAD, FULL }

    data class Size(val w: Float, val h: Float)

    data class Point(val x: Float, val y: Float)

    data class Area(val left: Float, val top: Float, val right: Float, val bottom: Float) {
        val width: Float get() = right - left
        val height: Float get() = bottom - top
    }

    /** The widest the pill grows: 80% of the screen's narrower side, and never wider than the safe area. */
    fun cap(screenW: Float, screenH: Float, area: Area): Float = minOf(MAX_SHARE * minOf(screenW, screenH), area.width)

    /** The top line's width: `12 + 32 + (name ? 21 + nameW : 0) + 10 + (done ? 20 : 0) + timeW + 14`. */
    fun headWidth(named: Boolean, nameW: Float, done: Boolean, timeW: Float): Float =
        PAD_LEFT + MARK_SLOT + (if (named) DIVIDER_SPAN + nameW else 0f) + GAP_MIN + (if (done) CHECK_SPAN else 0f) + timeW + PAD_RIGHT

    /** A status wraps to two lines once it is wider than the cap less 30. */
    fun lines(statusW: Float, cap: Float): Int = if (statusW > cap - 30f) 2 else 1

    fun fullWidth(headW: Float, statusW: Float, cap: Float): Float = minOf(cap, maxOf(headW, statusW + 26f))

    fun fullHeight(lines: Int): Float = ROW_H + 5f + LINE_H * lines

    /**
     * Which shape the pill takes. [spawn] is 0 for the seed, 1 for the top line and 2 when open;
     * [leaving] is 0, or the exit's beat 1 to 3.
     */
    fun stage(spawn: Int, leaving: Int, folded: Boolean, hasStatus: Boolean): Stage = when {
        spawn == 0 || leaving >= 2 -> Stage.SEED
        spawn == 1 || leaving == 1 || folded || !hasStatus -> Stage.HEAD
        else -> Stage.FULL
    }

    fun size(stage: Stage, headW: Float, fullW: Float, fullH: Float): Size = when (stage) {
        Stage.SEED -> Size(SEED_W, ROW_H)
        Stage.HEAD -> Size(headW, ROW_H)
        Stage.FULL -> Size(fullW, fullH)
    }

    /**
     * The timer's left edge in a pill [w] wide. The gap takes any room left over; when the pill is
     * narrower than its row the gap stays at its minimum and the row runs past the pill's edge.
     */
    fun timeX(w: Float, named: Boolean, nameW: Float, done: Boolean, timeTextW: Float): Float {
        val before = PAD_LEFT + MARK_SLOT + (if (named) DIVIDER_SPAN + nameW else 0f) + GAP_MIN + (if (done) CHECK_SPAN else 0f)
        val free = w - PAD_LEFT - PAD_RIGHT - (before - PAD_LEFT) - timeTextW
        return before + maxOf(0f, free)
    }

    /** The safe area: the screen less max(16, the system bars and cutout) on each side. */
    fun area(screenW: Float, screenH: Float, insetLeft: Float, insetTop: Float, insetRight: Float, insetBottom: Float): Area =
        Area(
            maxOf(MIN_INSET, insetLeft), maxOf(MIN_INSET, insetTop),
            screenW - maxOf(MIN_INSET, insetRight), screenH - maxOf(MIN_INSET, insetBottom),
        )

    fun clamp(value: Float, max: Float): Float = maxOf(0f, minOf(value, max))

    /** The dock's top-left for [position], relative to the safe area (`slot()`). */
    fun slot(position: PillPosition, area: Area, w: Float, h: Float, screenCenterX: Float): Point {
        val room = maxOf(0f, area.width - w)
        val x = when (position.side) {
            PillPosition.Side.LEFT -> 0f
            PillPosition.Side.RIGHT -> room
            PillPosition.Side.CENTER -> clamp(screenCenterX - area.left - w / 2f, room)
        }
        return Point(x, if (position.top) 0f else maxOf(0f, area.height - h))
    }

    /** The point the pill scales about, inside its own box (`--pill-origin-x`, `--pill-origin-y`). */
    fun origin(position: PillPosition, w: Float, h: Float): Point = Point(
        when (position.side) {
            PillPosition.Side.LEFT -> ORIGIN_INSET
            PillPosition.Side.CENTER -> w / 2f
            PillPosition.Side.RIGHT -> w - ORIGIN_INSET
        },
        if (position.top) 0f else h,
    )

    /** `--pill-enter-y`: the entrance comes from the docked edge. */
    fun enterY(position: PillPosition): Float = if (position.top) -ENTER_Y else ENTER_Y

    /** `--pill-detail-y`: the status slides toward the docked edge as it hides. */
    fun detailY(position: PillPosition): Float = if (position.top) -DETAIL_Y else DETAIL_Y

    /** `--pill-reveal-x`: the top line slides out from the docked side. */
    fun revealX(position: PillPosition): Float = when (position.side) {
        PillPosition.Side.LEFT -> -REVEAL_X
        PillPosition.Side.CENTER -> 0f
        PillPosition.Side.RIGHT -> REVEAL_X
    }

    /** True once a press has moved far enough to be a drag. */
    fun dragging(startX: Float, startY: Float, x: Float, y: Float): Boolean = hypot(x - startX, y - startY) >= DRAG_THRESHOLD

    /** Where a dragged pill sits, relative to the safe area: under the finger, kept inside the area. */
    fun follow(pointerX: Float, pointerY: Float, offsetX: Float, offsetY: Float, w: Float, h: Float, area: Area): Point = Point(
        clamp(pointerX - minOf(offsetX, w) - area.left, area.width - w),
        clamp(pointerY - minOf(offsetY, h) - area.top, area.height - h),
    )

    /** The slot nearest a dragged pill at [at], by the distance between top-left corners. Ties keep the first. */
    fun nearest(at: Point, area: Area, w: Float, h: Float, screenCenterX: Float): PillPosition {
        var best = PillPosition.DEFAULT
        var distance = Float.POSITIVE_INFINITY
        for (position in PillPosition.entries) {
            val slot = slot(position, area, w, h, screenCenterX)
            val delta = hypot(slot.x - at.x, slot.y - at.y)
            if (delta >= distance) continue
            best = position
            distance = delta
        }
        return best
    }

    /** The touch target over a pill at [left], [top]: its width, and at least 44 tall about its centre. */
    fun hitArea(left: Float, top: Float, w: Float, h: Float): Area {
        val tall = maxOf(h, HIT_MIN_H)
        val centre = top + h / 2f
        return Area(left, centre - tall / 2f, left + w, centre + tall / 2f)
    }
}
