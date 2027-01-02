package com.fullselfbrowsing.phone.indicator

import kotlin.math.ceil

/**
 * The voice pill's shape and where its touches go, from the owner's design (`design/voice/continuous/Loop.dc.html`), in
 * CSS pixels read as dp. It docks where the status pill does and takes that pill's area, slots and drag from
 * [PillGeometry].
 */
internal object VoicePillShape {
    /** The design's widest pill. Only an answer that does not fit one line goes on to the status pill's 80% of the screen. */
    const val MAX_W = 252f
    const val PAD_LEFT = PillGeometry.PAD_LEFT
    const val PAD_RIGHT = PillGeometry.PAD_RIGHT
    /** What the Stop button adds to the pill's width, and the padding it has for itself. */
    const val STOP_GROWS = 48f
    const val STOP_PAD = 62f
    const val STOP_SIZE = 44f
    const val STOP_INSET = 7f
    const val GAP = 8f
    const val BARS_W = 18f
    const val BARS_H = 14f
    const val TICK = 12f
    /** What the open pill grows by for "Listen to everyone", which the design does not have. */
    const val EVERYONE_H = 48f
    /** That takes no touch until the pill has grown. */
    const val EVERYONE_MS = 520L
    /** The design has one line. An answer may take this many, so that it can be read. */
    const val MOST_LINES = 5

    /** How the text stands: the width it is laid out in, on how many lines. */
    data class Fit(val textW: Float, val lines: Int)

    /** The top line, from the wordmark to the time. */
    fun head(mic: Boolean, timeW: Float, tick: Boolean): Float = PAD_LEFT + 27f + 24f + (if (mic) BARS_W else 0f) +
        (if (timeW > 0f) GAP + ceil(timeW) else 0f) + (if (tick) GAP + TICK else 0f) + PAD_RIGHT

    /** The widest pill on a screen: one line of text, and an answer. Either leaves room for the Stop button. */
    fun widest(area: PillGeometry.Area): Float = minOf(MAX_W, area.width - STOP_GROWS)
    fun widestAnswer(screenW: Float, screenH: Float, area: PillGeometry.Area): Float =
        maxOf(widest(area), minOf(PillGeometry.cap(screenW, screenH, area), area.width - STOP_GROWS))

    /**
     * The room for a text [textW] wide on one line. [linesAt] lays it out in a width and counts its lines; null for a
     * text that keeps to one line and is cut.
     */
    fun fit(head: Float, textW: Float, widest: Float, widestAnswer: Float, linesAt: ((Float) -> Int)?): Fit {
        val pads = PAD_LEFT + PAD_RIGHT
        // The design's own reserve past the measured text, as in the status pill.
        val asked = ceil(textW) + 6f
        if (linesAt == null || asked + pads <= widest) return Fit(minOf(widest, maxOf(head, asked + pads)) - pads, 1)
        val room = widestAnswer - pads
        return Fit(room, linesAt(room).coerceIn(1, MOST_LINES))
    }

    fun width(fit: Fit, open: Boolean): Float = fit.textW + PAD_LEFT + PAD_RIGHT + (if (open) STOP_GROWS else 0f)

    /** [width] with "Listen to everyone", [textW] wide, on a screen that has [most]. */
    fun widthWith(textW: Float, w: Float, most: Float): Float = minOf(most, maxOf(w, ceil(textW) + 6f + PAD_LEFT + PAD_RIGHT))

    /** 58 dp with one line, as the design's. */
    fun height(fit: Fit): Float = PillGeometry.fullHeight(fit.lines)

    /** What a finger came down on: "Listen to everyone", that before it takes a touch, or the rest of the pill. */
    enum class Zone { EVERYONE, NOT_YET, REST }

    /**
     * Where a finger is that comes down [y] dp into a pill [h] high, [row] of which is "Listen to everyone". That lies in
     * the room the pill gains as it opens, away from the edge it is docked to, so the second tap of two never finds it.
     * A press keeps its zone until the finger is up: docked at the bottom, the pill's top edge moves meanwhile.
     */
    fun zone(y: Float, h: Float, row: Float, top: Boolean, ready: Boolean): Zone = when {
        row <= 0f || (if (top) y < h - row else y >= row) -> Zone.REST
        ready -> Zone.EVERYONE
        else -> Zone.NOT_YET
    }

    /** Whether a tap [x] dp into a pill [w] wide is on the Stop button. */
    fun stops(x: Float, w: Float, open: Boolean): Boolean = open && x >= w - STOP_PAD + GAP / 2

    /** The time a task has taken, as the pill's `m:ss`. */
    fun time(ms: Long): String {
        val seconds = maxOf(0L, ms) / 1000
        return "${seconds / 60}:${(seconds % 60).toString().padStart(2, '0')}"
    }
}

/**
 * The room an open pill was drawn in before it got smaller. That takes a moment, and so long it takes the touches there
 * too: a finger on its way to Stop, or the second of two taps, would press the app underneath.
 */
internal class PillRoom {
    var until = Long.MIN_VALUE / 2
        private set
    private var w = 0f
    private var h = 0f

    fun holds(now: Long): Boolean = now < until

    /** The pill gets smaller, and is drawn [w] by [h] as it begins to. */
    fun keep(w: Float, h: Float, now: Long) {
        this.w = width(w, now)
        this.h = height(h, now)
        until = now + VoicePillShape.EVERYONE_MS
    }

    /** The width and the height that take touches, of a pill that will be [w] by [h]. */
    fun width(w: Float, now: Long): Float = if (holds(now)) maxOf(w, this.w) else w
    fun height(h: Float, now: Long): Float = if (holds(now)) maxOf(h, this.h) else h
}
