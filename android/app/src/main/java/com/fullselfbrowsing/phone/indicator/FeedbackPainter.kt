package com.fullselfbrowsing.phone.indicator

import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import kotlin.math.roundToInt

/**
 * Draws the agent overlay for one instant: the viewport glow (`ViewportGlow`), the action highlight
 * (`ActionGlowOverlay`, box mode) and the phone's tap ripple. The live overlay and session playback
 * both call this, so a played-back session shows what the person saw live. Everything that changes
 * over time is passed in: the caller owns the clock.
 */
internal class FeedbackPainter {
    /**
     * The viewport glow at one instant: the two ambient inset shadows, the bead's colours and
     * brightness, where the bead is in its lap, and the glow's own opacity.
     */
    data class Edge(
        val inner: Int,
        val outer: Int,
        val color1: Int,
        val color2: Int,
        val brightness: Float,
        val progress: Float,
        val opacity: Float = 1f,
    ) {
        companion object {
            /** The glow resting in one state, as session playback draws it. */
            fun steady(acting: Boolean, progress: Float): Edge {
                val state = if (acting) ACTING_STATE else THINKING_STATE
                return Edge(state.inner, state.outer, state.color1, state.color2, state.brightness, progress)
            }
        }
    }

    /** One state's look, from `.viewport-glow-root.state-*`. */
    data class State(val inner: Int, val outer: Int, val color1: Int, val color2: Int, val brightness: Float, val lapMs: Long)

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val masks = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val bar = Paint(Paint.ANTI_ALIAS_FLAG)
    private val layer = Paint(Paint.ANTI_ALIAS_FLAG)
    private val clip = Path()
    private val dst = RectF()
    private var innerMask: Bitmap? = null
    private var outerMask: Bitmap? = null
    private var maskKey = ""
    private val blurs = HashMap<Int, BlurMaskFilter>()

    /**
     * The viewport glow over a [width] by [height] pixel screen: the ambient inset glow
     * (`inset 0 0 83px` over `inset 0 0 166px`) and the bead running the four edges.
     */
    fun edge(canvas: Canvas, width: Int, height: Int, density: Float, edge: Edge) {
        if (width <= 0 || height <= 0 || edge.opacity <= 0f) return
        ensureMasks(width, height, density)
        dst.set(0f, 0f, width.toFloat(), height.toFloat())
        // The first shadow in the list paints on top.
        masks.color = CssMotion.fade(edge.outer, edge.opacity)
        outerMask?.let { canvas.drawBitmap(it, null, dst, masks) }
        masks.color = CssMotion.fade(edge.inner, edge.opacity)
        innerMask?.let { canvas.drawBitmap(it, null, dst, masks) }
        bead(canvas, width.toFloat(), height.toFloat(), density, edge)
    }

    /**
     * The bead: four 6.5 px bars at the edges, each showing its share of a bead 12% of the
     * perimeter long, blurred 2 px and brightened as `.bar`'s filter does. The extension keeps
     * these bars at opacity 0; the phone shows them, by the owner's choice (2026-12-16).
     */
    private fun bead(canvas: Canvas, w: Float, h: Float, density: Float, edge: Edge) {
        val thick = BAR_DP * density
        val c1 = CssMotion.brighten(edge.color1, edge.brightness)
        val c2 = CssMotion.brighten(edge.color2, edge.brightness)
        bar.maskFilter = blur(CssMotion.skiaRadius(BAR_BLUR_DP * density))
        for (side in GlowMath.Bar.entries) {
            val span = GlowMath.span(side, edge.progress, w, h) ?: continue
            val rect = when (side) {
                GlowMath.Bar.TOP -> RectF(0f, 0f, w, thick)
                GlowMath.Bar.RIGHT -> RectF(w - thick, 0f, w, h)
                GlowMath.Bar.BOTTOM -> RectF(0f, h - thick, w, h)
                GlowMath.Bar.LEFT -> RectF(0f, 0f, thick, h)
            }
            val length = if (side.horizontal) w else h
            // Transparent stops take each end's own colour at zero alpha, so the ramp fades the way
            // CSS's premultiplied interpolation fades it, without passing through black.
            val colors = intArrayOf(
                CssMotion.fade(c1, 0f), CssMotion.fade(c1, 0f), CssMotion.fade(c1, edge.opacity),
                CssMotion.fade(c2, edge.opacity), CssMotion.fade(c2, 0f), CssMotion.fade(c2, 0f),
            )
            val stops = floatArrayOf(0f, span.fadeStart, span.start, span.end, span.fadeEnd, 1f)
            bar.shader = if (side.horizontal) {
                LinearGradient(0f, 0f, length, 0f, colors, stops, Shader.TileMode.CLAMP)
            } else {
                LinearGradient(0f, 0f, 0f, length, colors, stops, Shader.TileMode.CLAMP)
            }
            canvas.drawRect(rect, bar)
        }
        bar.shader = null
    }

    /**
     * The action highlight in box mode around [box], in pixels. [pulse] is how far `fsbActionGlow`
     * is toward its 50% keyframe, [scale] is `fsbGlowAppear`'s, and [opacity] the 0.25 s fade.
     * With [animated] false there are no loops: the base border and fill, and no glow.
     */
    fun box(canvas: Canvas, density: Float, box: GlowMath.Box, pulse: Float, scale: Float, opacity: Float, animated: Boolean) {
        if (opacity <= 0f) return
        // The 2.5 px border sits outside the box's width and height, as a content-box border does.
        val border = BORDER_DP * density
        val outer = RectF(box.left, box.top, box.right + 2 * border, box.bottom + 2 * border)
        val radius = box.radius
        canvas.save()
        canvas.scale(scale, scale, outer.centerX(), outer.centerY())
        if (animated) {
            clip.reset()
            clip.addRoundRect(outer, radius, radius, Path.Direction.CW)
            canvas.save()
            canvas.clipOutPath(clip)
            for (i in GlowMath.PULSE_LOW.indices) {
                val low = GlowMath.PULSE_LOW[i]
                val high = GlowMath.PULSE_HIGH[i]
                val blurPx = CssMotion.lerp(low.blur, high.blur, pulse) * density
                val spread = CssMotion.lerp(low.spread, high.spread, pulse) * density
                val alpha = CssMotion.lerp(low.alpha, high.alpha, pulse)
                layer.reset()
                layer.isAntiAlias = true
                layer.color = CssMotion.fade(ORANGE, alpha * opacity)
                layer.maskFilter = blur(CssMotion.skiaRadius(CssMotion.shadowSigma(blurPx)))
                val grown = RectF(outer.left - spread, outer.top - spread, outer.right + spread, outer.bottom + spread)
                val r = GlowMath.spreadRadius(radius, spread)
                canvas.drawRoundRect(grown, r, r, layer)
            }
            canvas.restore()
        }
        // The fill inside the border, then the border itself.
        paint.reset()
        paint.isAntiAlias = true
        paint.style = Paint.Style.FILL
        paint.color = CssMotion.fade(FILL, opacity)
        val inner = RectF(outer.left + border, outer.top + border, outer.right - border, outer.bottom - border)
        val innerRadius = maxOf(0f, radius - border)
        canvas.drawRoundRect(inner, innerRadius, innerRadius, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = border
        val alpha = if (animated) CssMotion.lerp(GlowMath.BORDER_LOW, GlowMath.BORDER_HIGH, pulse) else BORDER_REST
        paint.color = CssMotion.fade(ORANGE, alpha * opacity)
        val half = border / 2
        val line = RectF(outer.left + half, outer.top + half, outer.right - half, outer.bottom - half)
        canvas.drawRoundRect(line, radius - half, radius - half, paint)
        canvas.restore()
    }

    /** The phone's own tap ripple, [ageMs] after the tap: a ring that grows and fades over [MARK_MS]. */
    fun ripple(canvas: Canvas, density: Float, ageMs: Long, animate: Boolean, active: Boolean, x: Float, y: Float) {
        if (ageMs < 0 || ageMs >= MARK_MS) return
        paint.reset()
        paint.isAntiAlias = true
        paint.style = Paint.Style.STROKE
        paint.color = if (active) ACTING else ACCENT
        paint.strokeWidth = (2 * density).roundToInt().toFloat()
        paint.alpha = if (animate) (255 * (1 - ageMs / MARK_MS.toFloat())).toInt() else 255
        val radius = (12 * density).roundToInt().toFloat()
        canvas.drawCircle(x, y, radius * (if (animate) 1 + ageMs / 600f else 1f), paint)
    }

    /**
     * One recorded action in playback, [ageMs] into its [MARK_MS] beat: the highlight around
     * [target], fading in and out as live, and the ripple at the tap point.
     */
    fun mark(
        canvas: Canvas, density: Float, ageMs: Long, animate: Boolean, active: Boolean,
        target: RectF?, x: Float, y: Float, tapped: Boolean, highlights: Boolean, ripples: Boolean,
        screenW: Float, screenH: Float,
    ) {
        if (ageMs < 0 || ageMs >= MARK_MS) return
        if (highlights && target != null) {
            GlowMath.highlight(target.left, target.top, target.right, target.bottom, false, screenW, screenH, density)?.let { box ->
                val fadeIn = CssMotion.once(ageMs, BOX_FADE_MS, CssMotion.EASE_OUT) ?: 1f
                val fadeOut = CssMotion.once(ageMs - (MARK_MS - BOX_FADE_MS), BOX_FADE_MS, CssMotion.EASE_OUT)
                val opacity = if (!animate) 1f else if (ageMs >= MARK_MS - BOX_FADE_MS) 1f - (fadeOut ?: 1f) else fadeIn
                box(canvas, density, box, if (animate) GlowMath.pulse(ageMs) else 0f,
                    if (animate) GlowMath.appear(ageMs) else 1f, opacity, animate)
            }
        }
        if (tapped && ripples) ripple(canvas, density, ageMs, animate, active, x, y)
    }

    /**
     * The two ambient masks at a quarter of the screen's resolution: the strength of each inset
     * shadow at every point, from [GlowMath.inset]. Rebuilt only when the size changes.
     */
    private fun ensureMasks(width: Int, height: Int, density: Float) {
        val key = "$width x $height @ $density"
        if (key == maskKey && innerMask != null && outerMask != null) return
        maskKey = key
        innerMask = mask(width, height, CssMotion.shadowSigma(INNER_BLUR_DP) * density)
        outerMask = mask(width, height, CssMotion.shadowSigma(OUTER_BLUR_DP) * density)
    }

    private fun mask(width: Int, height: Int, sigma: Float): Bitmap {
        val w = (width / MASK_SCALE).coerceAtLeast(1)
        val h = (height / MASK_SCALE).coerceAtLeast(1)
        val s = sigma / MASK_SCALE
        // The shadow is separable: one coverage per column and one per row.
        val across = FloatArray(w) { GlowMath.inside(it + .5f, w.toFloat(), s) }
        val down = FloatArray(h) { GlowMath.inside(it + .5f, h.toFloat(), s) }
        val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ALPHA_8)
        val stride = bitmap.rowBytes
        val bytes = ByteArray(stride * h)
        for (y in 0 until h) {
            val row = y * stride
            val dy = down[y]
            for (x in 0 until w) bytes[row + x] = ((1f - across[x] * dy).coerceIn(0f, 1f) * 255f).roundToInt().toByte()
        }
        bitmap.copyPixelsFromBuffer(java.nio.ByteBuffer.wrap(bytes))
        return bitmap
    }

    private fun blur(radius: Float): BlurMaskFilter? {
        if (radius <= 0f) return null
        val key = (radius * 4).roundToInt()
        return blurs.getOrPut(key) { BlurMaskFilter(key / 4f, BlurMaskFilter.Blur.NORMAL) }
    }

    companion object {
        /** How long a tap's ripple lasts, and one action's highlight in playback. */
        const val MARK_MS = 850L
        /** The highlight's opacity transition (`.box-overlay`, 0.25 s ease-out). */
        const val BOX_FADE_MS = 250L
        /** The glow fades in over 0.6 s (`vgIn`) and out over 0.5 s (VIEWPORT_GLOW_FADE_OUT_MS). */
        const val GLOW_IN_MS = 600L
        const val GLOW_OUT_MS = 500L
        /** The ambient colours and the bead's brightness ease over 0.5 s when the state changes. */
        const val GLOW_EASE_MS = 500L
        const val BAR_DP = 6.5f
        const val BAR_BLUR_DP = 2f
        const val BORDER_DP = 2.5f
        const val INNER_BLUR_DP = 83f
        const val OUTER_BLUR_DP = 166f
        private const val MASK_SCALE = 4
        private const val ORANGE = 0xffff8c00.toInt()
        private const val FILL = 0x0aff8c00
        private const val BORDER_REST = .8f
        private const val ACTING = 0xffff6600.toInt()
        private const val ACCENT = 0xffff8c00.toInt()

        /** `state-thinking`: 6 s lap, `#ff8c00` to `#f59e0b`, brightness 1.625. */
        val THINKING_STATE = State(0x57ff8c00, 0x2bf59e0b, 0xffff8c00.toInt(), 0xfff59e0b.toInt(), 1.625f, 6000L)
        /** `state-acting`: 4 s lap, `#ff6600` to `#ff8c00`, brightness 1.95. */
        val ACTING_STATE = State(0x82ff8c00.toInt(), 0x42ff6600, 0xffff6600.toInt(), 0xffff8c00.toInt(), 1.95f, 4000L)
    }
}
