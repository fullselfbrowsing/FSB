package com.fullselfbrowsing.phone.indicator

import kotlin.math.abs

/**
 * A CSS `cubic-bezier(x1, y1, x2, y2)` timing function, solved the way a browser solves it: find the
 * curve parameter for the input progress on x, then return y there. y may leave 0..1, which is how
 * the extension's pop and morph overshoot.
 */
internal class CubicBezier(private val x1: Float, private val y1: Float, private val x2: Float, private val y2: Float) {
    /** The eased value at [progress], 0 to 1 of the time. */
    fun at(progress: Float): Float {
        if (progress <= 0f) return 0f
        if (progress >= 1f) return 1f
        var lo = 0.0
        var hi = 1.0
        var t = progress.toDouble()
        repeat(SOLVE_STEPS) {
            t = (lo + hi) / 2
            if (sample(x1.toDouble(), x2.toDouble(), t) < progress) lo = t else hi = t
        }
        return sample(y1.toDouble(), y2.toDouble(), t).toFloat()
    }

    private fun sample(a: Double, b: Double, t: Double): Double {
        val u = 1 - t
        return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t
    }

    private companion object {
        /** 2^-30 of the curve parameter: far below a pixel at any duration the overlay uses. */
        const val SOLVE_STEPS = 30
    }
}

/**
 * The CSS motion the extension's overlay uses, for the phone's copy of it. Every number in
 * `visual-feedback.js` that this file names is the extension's, in CSS pixels read as dp.
 */
internal object CssMotion {
    val EASE = CubicBezier(.25f, .1f, .25f, 1f)
    val EASE_IN = CubicBezier(.42f, 0f, 1f, 1f)
    val EASE_OUT = CubicBezier(0f, 0f, .58f, 1f)
    val EASE_IN_OUT = CubicBezier(.42f, 0f, .58f, 1f)
    /** `plPop`: the pill's entrance, with its overshoot. */
    val POP = CubicBezier(.3f, 1.5f, .5f, 1f)
    /** `--morph`: a grow, slow in, quick through the middle, a small overshoot, then settle. */
    val MORPH = CubicBezier(.5f, 0f, .15f, 1.22f)
    /** `.pl-host.shrink`: a shrink, with no overshoot. */
    val SHRINK = CubicBezier(.5f, 0f, .2f, 1f)
    /** The pill's transform on the way out (`.gone`). */
    val EXIT = CubicBezier(.5f, 0f, .9f, .5f)
    /** `plInA` and `plInB`: a new status line or name. */
    val TEXT_IN = CubicBezier(.16f, 1f, .3f, 1f)

    /**
     * Skia's blur radius for a Gaussian of [sigma], the inverse of its `0.57735 * radius + 0.5`.
     * `filter: blur(r)` is sigma r, and a box-shadow or drop-shadow blur b is sigma b / 2.
     */
    fun skiaRadius(sigma: Float): Float = if (sigma <= .5f) 0f else (sigma - .5f) / .57735f

    /** Sigma of a CSS box-shadow or drop-shadow blur length. */
    fun shadowSigma(blur: Float): Float = blur / 2f

    /**
     * Progress through a keyframe animation that runs once, [elapsedMs] after it began and eased by
     * [curve]; null once it has ended, so the element's own style shows again.
     */
    fun once(elapsedMs: Long, durationMs: Long, curve: CubicBezier): Float? {
        if (elapsedMs >= durationMs || durationMs <= 0) return null
        return curve.at(elapsedMs.coerceAtLeast(0).toFloat() / durationMs)
    }

    fun lerp(from: Float, to: Float, f: Float): Float = from + (to - from) * f

    /** Mixes two ARGB colours the way CSS interpolates them: in premultiplied sRGB. */
    fun mix(from: Int, to: Int, f: Float): Int {
        val a1 = (from ushr 24) / 255f
        val a2 = (to ushr 24) / 255f
        val a = lerp(a1, a2, f).coerceIn(0f, 1f)
        if (a <= 0f) return 0
        fun channel(shift: Int): Int {
            val c1 = ((from shr shift) and 0xff) * a1
            val c2 = ((to shr shift) and 0xff) * a2
            return (lerp(c1, c2, f) / a).coerceIn(0f, 255f).let { kotlin.math.round(it).toInt() }
        }
        return (kotlin.math.round(a * 255).toInt() shl 24) or (channel(16) shl 16) or (channel(8) shl 8) or channel(0)
    }

    /** An ARGB colour with its alpha multiplied by [f]. */
    fun fade(color: Int, f: Float): Int {
        val a = kotlin.math.round((color ushr 24) * f.coerceIn(0f, 1f)).toInt()
        return (a shl 24) or (color and 0xffffff)
    }

    /** CSS `brightness(b)` on an sRGB colour: each channel times b, clamped. */
    fun brighten(color: Int, b: Float): Int {
        fun channel(shift: Int) = kotlin.math.round((((color shr shift) and 0xff) * b).coerceIn(0f, 255f)).toInt()
        return (color and 0xff000000.toInt()) or (channel(16) shl 16) or (channel(8) shl 8) or channel(0)
    }
}

/**
 * A keyframe track: values at offsets, with the animation's timing function applied to each
 * interval, as CSS applies `animation-timing-function` between keyframes.
 */
internal class Keyframes(private val offsets: FloatArray, private val values: FloatArray, private val curve: CubicBezier) {
    init {
        require(offsets.size == values.size && offsets.size >= 2)
    }

    fun at(progress: Float): Float {
        val p = progress.coerceIn(0f, 1f)
        for (i in 0 until offsets.size - 1) {
            val end = offsets[i + 1]
            if (p <= end || i == offsets.size - 2) {
                val span = end - offsets[i]
                val local = if (span <= 0f) 1f else (p - offsets[i]) / span
                return CssMotion.lerp(values[i], values[i + 1], curve.at(local))
            }
        }
        return values.last()
    }
}

/**
 * One property under a CSS transition, on the caller's clock in milliseconds. It follows the CSS
 * Transitions rules: a change starts from the current value, takes the duration, delay and timing of
 * the style after the change, holds its start value through the delay, and a change straight back
 * to where it came from is shortened by how far it got.
 */
internal abstract class Transitioned<T>(initial: T) {
    private var from: T = initial
    /** The value the property is heading for: the after-change style. */
    var target: T = initial
        private set
    private var reverseFrom: T = initial
    private var reverseFactor = 1f
    private var startAt = 0L
    private var duration = 0L
    private var curve: CubicBezier = CssMotion.EASE

    protected abstract fun mix(from: T, to: T, f: Float): T

    /** The value at [now]. */
    fun value(now: Long): T {
        if (duration <= 0L && startAt <= now) return target
        if (now < startAt) return from
        if (now >= startAt + duration) return target
        return mix(from, target, curve.at((now - startAt).toFloat() / duration))
    }

    /** True while the value still changes on its own after [now]. */
    fun running(now: Long): Boolean = from != target && now < startAt + duration

    /** The time the running change ends, or [now] when it has. */
    fun endsAt(now: Long): Long = if (running(now)) startAt + duration else now

    /** Sets the value with no transition. */
    fun snap(value: T) {
        from = value
        target = value
        reverseFrom = value
        reverseFactor = 1f
        startAt = 0L
        duration = 0L
    }

    /** A style change at [now] to [next], with the transition the new style names. */
    fun set(next: T, now: Long, durationMs: Long, delayMs: Long, timing: CubicBezier) {
        if (next == target) return
        val current = value(now)
        val active = running(now)
        if (durationMs + maxOf(delayMs, 0L) <= 0L || current == next) {
            snap(next)
            return
        }
        if (active && next == reverseFrom) {
            // Reversing: the CSS reversing shortening factor.
            val elapsed = now - startAt
            val output = if (elapsed <= 0L || duration <= 0L) 0f else curve.at(elapsed.toFloat() / duration)
            val factor = (abs(output * reverseFactor) + 1f - reverseFactor).coerceIn(0f, 1f)
            reverseFrom = target
            reverseFactor = factor
            from = current
            target = next
            startAt = now + if (delayMs >= 0) delayMs else (delayMs * factor).toLong()
            duration = (durationMs * factor).toLong()
            curve = timing
            return
        }
        from = current
        target = next
        reverseFrom = current
        reverseFactor = 1f
        startAt = now + delayMs
        duration = durationMs
        curve = timing
    }
}

internal class FloatTransition(initial: Float) : Transitioned<Float>(initial) {
    override fun mix(from: Float, to: Float, f: Float) = CssMotion.lerp(from, to, f)
}

/** A colour under a transition, mixed in premultiplied sRGB as CSS mixes colours. */
internal class ColorTransition(initial: Int) : Transitioned<Int>(initial) {
    override fun mix(from: Int, to: Int, f: Float) = CssMotion.mix(from, to, f)
}
