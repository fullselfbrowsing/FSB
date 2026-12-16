package com.fullselfbrowsing.phone.indicator

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.RectF
import kotlin.math.roundToInt

/**
 * Draws the agent overlay for one instant. The live overlay and session playback both call this,
 * so a played-back session shows the glow, highlight and ripple the person saw live.
 * Everything that changes over time is passed in: the caller owns the clock.
 */
internal class FeedbackPainter {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val track = Path()
    private val measure = PathMeasure()
    private val bead = Path()

    /**
     * The ambient edge glow and the bead travelling it. [active] is the acting state (4 s lap,
     * `#ff6600` to `#ff8c00`); otherwise it is thinking (6 s lap, `#ff8c00` to `#f59e0b`), as the
     * extension's viewport glow. [phase] is where the bead starts, 0 to 1 of a lap.
     */
    fun edge(canvas: Canvas, width: Int, height: Int, density: Float, active: Boolean, phase: Float) {
        val radius = dp(36, density)
        val tail = if (active) ACTING else ACCENT
        val head = if (active) ACCENT else THINKING_HEAD
        paint.color = tail
        track.reset()
        track.addRoundRect(2f, 2f, width - 2f, height - 2f, radius, radius, Path.Direction.CW)
        for (ambient in AMBIENT_DP) {
            paint.strokeWidth = dp(ambient, density)
            paint.alpha = if (active) 9 else 5
            canvas.drawPath(track, paint)
        }
        paint.strokeWidth = dp(2, density)
        paint.alpha = 46
        canvas.drawPath(track, paint)
        measure.setPath(track, true)
        val length = measure.length
        if (length <= 0f) return
        // The bead runs from the tail colour to the head colour, fading in and out at its ends.
        val piece = BEAD_SHARE * length / BEAD_PIECES
        for (i in 0 until BEAD_PIECES) {
            val start = (phase * length + i * piece) % length
            val share = (i + .5f) / BEAD_PIECES
            paint.color = blend(tail, head, share)
            paint.alpha = (230 * fade(share)).toInt()
            bead.reset()
            val end = start + piece
            measure.getSegment(start, end.coerceAtMost(length), bead, true)
            if (end > length) measure.getSegment(0f, end - length, bead, true)
            canvas.drawPath(bead, paint)
        }
    }

    /** The highlight around the acted-on control and the ripple at the tap point, [ageMs] after the action. */
    fun mark(
        canvas: Canvas, density: Float, ageMs: Long, animate: Boolean, active: Boolean,
        target: RectF?, x: Float, y: Float, tapped: Boolean, highlights: Boolean, ripples: Boolean,
    ) {
        if (ageMs < 0 || ageMs >= MARK_MS) return
        paint.color = if (active) ACTING else ACCENT
        paint.strokeWidth = dp(2, density)
        paint.alpha = if (animate) (255 * (1 - ageMs / MARK_MS.toFloat())).toInt() else 255
        if (highlights && target != null) canvas.drawRoundRect(target, dp(12, density), dp(12, density), paint)
        if (tapped && ripples) canvas.drawCircle(x, y, dp(12, density) * (if (animate) 1 + ageMs / 600f else 1f), paint)
    }

    private fun dp(n: Int, density: Float) = (n * density).roundToInt().toFloat()

    /** The bead's ends fade over [BEAD_FADE] of its length each, the extension's 2% of 12%. */
    private fun fade(share: Float) = minOf(1f, share / BEAD_FADE, (1f - share) / BEAD_FADE)

    private fun blend(from: Int, to: Int, share: Float): Int {
        fun channel(shift: Int) = (((from shr shift) and 0xff) * (1 - share) + ((to shr shift) and 0xff) * share).roundToInt()
        return (0xff shl 24) or (channel(16) shl 16) or (channel(8) shl 8) or channel(0)
    }

    companion object {
        /** How long a highlight and its ripple stay on screen. */
        const val MARK_MS = 850L
        /** One lap of the bead while the agent is acting, and while it is thinking between actions. */
        const val ACTIVE_LAP_MS = 4000f
        const val IDLE_LAP_MS = 6000f
        private const val BEAD_SHARE = .12f
        private const val BEAD_PIECES = 12
        private const val BEAD_FADE = 2f / 12f
        private const val ACTING = 0xffff6600.toInt()
        private const val ACCENT = 0xffff8c00.toInt()
        private const val THINKING_HEAD = 0xfff59e0b.toInt()
        private val AMBIENT_DP = intArrayOf(24, 12, 6)
    }
}
