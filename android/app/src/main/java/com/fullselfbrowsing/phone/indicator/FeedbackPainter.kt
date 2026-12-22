package com.fullselfbrowsing.phone.indicator

import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import kotlin.math.roundToInt

/**
 * Draws the agent overlay for one instant: the viewport glow (`ViewportGlow`), the action highlight
 * (`ActionGlowOverlay`, box mode) and the phone's tap ripple. The live overlay and session playback
 * both call this, so a played-back session shows what the person saw live. Everything that changes
 * over time is passed in: the caller owns the clock.
 */
internal class FeedbackPainter {
    /** The viewport glow at one instant: the two ambient inset shadows' colours and the glow's own opacity. */
    data class Edge(val inner: Int, val outer: Int, val opacity: Float = 1f) {
        companion object {
            /** The glow resting in one state, as session playback draws it. */
            fun steady(acting: Boolean): Edge {
                val state = if (acting) ACTING_STATE else THINKING_STATE
                return Edge(state.inner, state.outer)
            }
        }
    }

    /** One state's ambient colours, from `.viewport-glow-root.state-*`'s `--ambient-inner` and `--ambient-outer`. */
    data class State(val inner: Int, val outer: Int)

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val masks = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val layer = Paint(Paint.ANTI_ALIAS_FLAG)
    private val clip = Path()
    private val dst = RectF()
    private var innerMask: Bitmap? = null
    private var outerMask: Bitmap? = null
    private var maskKey = ""
    private val blurs = HashMap<Int, BlurMaskFilter>()

    /**
     * The viewport glow over a [width] by [height] pixel screen: the ambient inset glow
     * (`inset 0 0 83px` over `inset 0 0 166px`), and nothing else. The extension also runs a bead
     * along the four edges, but its `.bar`s stay at opacity 0, so Chrome never shows it and the
     * phone does not draw it (owner, 2026-12-16).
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
        innerMask = insetMask(width, height, density, INNER_BLUR_DP)
        outerMask = insetMask(width, height, density, OUTER_BLUR_DP)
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
        /** The ambient colours ease over 0.5 s when the state changes (`.viewport-ambient`'s transition). */
        const val GLOW_EASE_MS = 500L
        const val BORDER_DP = 2.5f
        const val INNER_BLUR_DP = 83f
        const val OUTER_BLUR_DP = 166f
        private const val MASK_SCALE = 4
        private const val ORANGE = 0xffff8c00.toInt()
        private const val FILL = 0x0aff8c00
        private const val BORDER_REST = .8f
        private const val ACTING = 0xffff6600.toInt()
        private const val ACCENT = 0xffff8c00.toInt()

        /**
         * How strong `inset 0 0 [blurDp]px` is at every point of a [width] by [height] pixel screen, at a quarter of its
         * resolution. Drawn over the whole screen in the shadow's colour.
         */
        fun insetMask(width: Int, height: Int, density: Float, blurDp: Float): Bitmap {
            val w = (width / MASK_SCALE).coerceAtLeast(1)
            val h = (height / MASK_SCALE).coerceAtLeast(1)
            val s = CssMotion.shadowSigma(blurDp) * density / MASK_SCALE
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

        /** `state-thinking`: rgba(255, 140, 0, 0.34) over rgba(245, 158, 11, 0.17). */
        val THINKING_STATE = State(0x57ff8c00, 0x2bf59e0b)
        /** `state-acting`: rgba(255, 140, 0, 0.51) over rgba(255, 102, 0, 0.26). */
        val ACTING_STATE = State(0x82ff8c00.toInt(), 0x42ff6600)
    }
}
