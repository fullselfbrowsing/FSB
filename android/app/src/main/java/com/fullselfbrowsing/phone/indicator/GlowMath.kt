package com.fullselfbrowsing.phone.indicator

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sqrt

/**
 * The arithmetic behind the viewport glow and the action highlight, ported from the extension's
 * `ViewportGlow` and `ActionGlowOverlay` (`content/visual-feedback.js`). No Android types, so it is
 * tested on the JVM.
 */
internal object GlowMath {
    /** The bead is 12% of the perimeter, with a 2% fade outside each end (`_updateBars`). */
    const val BEAD = .12f
    const val BEAD_FADE = .02f

    /** The four edge bars. The bottom and left run against their gradient, so the bead keeps its direction. */
    enum class Bar(val horizontal: Boolean, val reversed: Boolean) {
        TOP(true, false), RIGHT(false, false), BOTTOM(true, true), LEFT(false, true),
    }

    /**
     * One bar's gradient, as fractions along the bar left to right or top to bottom: transparent up
     * to [fadeStart], the first colour at [start], the second at [end], transparent from [fadeEnd].
     */
    data class Span(val fadeStart: Float, val start: Float, val end: Float, val fadeEnd: Float)

    /** Where each edge ends, as a share of the perimeter: top to s1, right to s2, bottom to s3, left to 1. */
    fun segments(w: Float, h: Float): FloatArray {
        val perimeter = 2f * (w + h)
        return floatArrayOf(w / perimeter, (w + h) / perimeter, (2f * w + h) / perimeter)
    }

    /** `_beadOverlap`: the part of a segment the bead covers, as fractions of the segment, wrapping at 0 and 1. */
    fun overlap(beadStart: Float, beadEnd: Float, segStart: Float, segEnd: Float): Pair<Float, Float>? {
        val segLen = segEnd - segStart
        if (segLen <= 0f) return null
        val ranges = ArrayList<Pair<Float, Float>>(3)
        ranges.add(beadStart to beadEnd)
        if (beadEnd > 1f) ranges.add(beadStart - 1f to beadEnd - 1f)
        if (beadStart < 0f) ranges.add(beadStart + 1f to beadEnd + 1f)
        for ((s, e) in ranges) {
            val from = maxOf(s, segStart)
            val to = minOf(e, segEnd)
            if (to > from) return (from - segStart) / segLen to (to - segStart) / segLen
        }
        return null
    }

    /** `_renderBar`: the gradient one bar shows with the bead at [progress], or null when the bead is elsewhere. */
    fun span(bar: Bar, progress: Float, w: Float, h: Float): Span? {
        val (s1, s2, s3) = segments(w, h).let { Triple(it[0], it[1], it[2]) }
        val (segStart, segEnd) = when (bar) {
            Bar.TOP -> 0f to s1
            Bar.RIGHT -> s1 to s2
            Bar.BOTTOM -> s2 to s3
            Bar.LEFT -> s3 to 1f
        }
        val (overlapStart, overlapEnd) = overlap(progress, progress + BEAD, segStart, segEnd) ?: return null
        var start = overlapStart
        var end = overlapEnd
        if (bar.reversed) {
            start = 1f - overlapEnd
            end = 1f - overlapStart
        }
        val segLen = segEnd - segStart
        val fadeFrac = if (segLen > 0f) BEAD_FADE / segLen else 0f
        val fade = minOf(fadeFrac, (end - start) / 2f)
        return Span(maxOf(0f, start - fade), start, end, minOf(1f, end + fade))
    }

    /** The bead's place in its lap, 0 to 1, [now] after a lap that began at [startAt]. */
    fun lap(startAt: Long, now: Long, lapMs: Long): Float {
        val into = Math.floorMod(now - startAt, lapMs)
        return into.toFloat() / lapMs
    }

    /** A new lap start that keeps the bead where it is when the lap length changes (`setState`). */
    fun keepPlace(startAt: Long, now: Long, oldLapMs: Long, newLapMs: Long): Long =
        now - (lap(startAt, now, oldLapMs) * newLapMs).toLong()

    /** The standard normal distribution function. */
    fun phi(x: Double): Double = .5 * (1 + erf(x / sqrt(2.0)))

    /**
     * How much of a Gaussian of [sigma], centred [x] into a box [extent] long, falls inside the box
     * on that axis: Φ(x/σ) − Φ((x − extent)/σ).
     */
    fun inside(x: Float, extent: Float, sigma: Float): Float {
        if (sigma <= 0f) return if (x in 0f..extent) 1f else 0f
        return (phi(x / sigma.toDouble()) - phi((x - extent) / sigma.toDouble())).toFloat()
    }

    /**
     * An inset box-shadow's strength at (x, y) in a w by h box with no offset or spread: the blurred
     * outside of the box, which is 1 − Bx·By.
     */
    fun inset(x: Float, y: Float, w: Float, h: Float, sigma: Float): Float =
        (1f - inside(x, w, sigma) * inside(y, h, sigma)).coerceIn(0f, 1f)

    /**
     * The corner radius of a shadow spread by [spread] from a box with corner [radius], as CSS
     * Backgrounds 3 draws it: below a ratio of one the spread is scaled by 1 + (ratio − 1)^3.
     */
    fun spreadRadius(radius: Float, spread: Float): Float {
        if (spread <= 0f) return maxOf(0f, radius + spread)
        val ratio = radius / spread
        val grow = if (ratio < 1f) spread * (1f + (ratio - 1f).pow(3)) else spread
        return radius + grow
    }

    /** The action highlight's box, in the caller's units: its rect and corner radius. */
    data class Box(val left: Float, val top: Float, val right: Float, val bottom: Float, val radius: Float)

    /**
     * `_buildBoxHighlightSpec` for a node whose corner radius the phone cannot read: padding 4 on a
     * text field, otherwise 6 across and 4 or 6 down, then kept on screen. The radius is the
     * extension's fallback, 8 for a node 36 tall or less and 10 otherwise. [unit] is one CSS pixel
     * in the caller's units.
     */
    fun highlight(
        left: Float, top: Float, right: Float, bottom: Float, editable: Boolean,
        screenW: Float, screenH: Float, unit: Float,
    ): Box? {
        val w = right - left
        val h = bottom - top
        if (w <= 0f || h <= 0f) return null
        val padX = (if (editable) 4f else 6f) * unit
        val padY = (if (editable) 4f else if (h <= 40f * unit) 4f else 6f) * unit
        val l = maxOf(0f, left - padX)
        val t = maxOf(0f, top - padY)
        val r = minOf(screenW, right + padX)
        val b = minOf(screenH, bottom + padY)
        if (r <= l || b <= t) return null
        return Box(l, t, r, b, (if (h <= 36f * unit) 8f else 10f) * unit)
    }

    /** One layer of `fsbActionGlow`: blur, spread and alpha, at 0% and 100% of the pulse and at 50%. */
    data class Layer(val blur: Float, val spread: Float, val alpha: Float)

    val PULSE_LOW = listOf(Layer(6f, 2f, .55f), Layer(16f, 4f, .33f), Layer(32f, 8f, .17f), Layer(56f, 12f, .09f))
    val PULSE_HIGH = listOf(Layer(10f, 2f, .77f), Layer(20f, 6f, .50f), Layer(40f, 12f, .28f), Layer(64f, 16f, .13f))
    const val BORDER_LOW = .77f
    const val BORDER_HIGH = 1f
    const val PULSE_MS = 1500L
    /** `fsbActionGlow`, as a mix from its 0% keyframe to its 50% keyframe. */
    private val PULSE = Keyframes(floatArrayOf(0f, .5f, 1f), floatArrayOf(0f, 1f, 0f), CssMotion.EASE_IN_OUT)
    /** `fsbGlowAppear`: scale 1, 1.03 at 40%, then 1, ease-out per step. */
    private val APPEAR = Keyframes(floatArrayOf(0f, .4f, 1f), floatArrayOf(1f, 1.03f, 1f), CssMotion.EASE_OUT)
    const val APPEAR_MS = 300L

    /** How far the pulse is toward its 50% keyframe, [elapsedMs] after it began. */
    fun pulse(elapsedMs: Long): Float = PULSE.at(Math.floorMod(elapsedMs, PULSE_MS).toFloat() / PULSE_MS)

    /** The appear scale [elapsedMs] after the highlight turned on; 1 once it is done. */
    fun appear(elapsedMs: Long): Float =
        if (elapsedMs < 0 || elapsedMs >= APPEAR_MS) 1f else APPEAR.at(elapsedMs.toFloat() / APPEAR_MS)

    /** erf, after Abramowitz and Stegun 7.1.26 (error under 1.5e-7). */
    private fun erf(x: Double): Double {
        val sign = if (x < 0) -1.0 else 1.0
        val a = abs(x)
        val t = 1.0 / (1.0 + .3275911 * a)
        val y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - .284496736) * t + .254829592) * t * exp(-a * a)
        return sign * y
    }
}
