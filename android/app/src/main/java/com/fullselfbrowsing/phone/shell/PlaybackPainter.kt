package com.fullselfbrowsing.phone.shell

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.core.graphics.withSave
import androidx.core.graphics.withTranslation
import com.fullselfbrowsing.phone.indicator.FeedbackPainter
import com.fullselfbrowsing.phone.indicator.PillPainter
import com.fullselfbrowsing.phone.indicator.PillPosition
import com.fullselfbrowsing.phone.indicator.PillReel
import com.fullselfbrowsing.phone.record.RecordingTimeline
import com.fullselfbrowsing.phone.record.Storyboard
import kotlin.math.roundToInt

/**
 * A recorded session at one moment, as a picture: the still the phone kept, or a slate that says why there is none, and
 * FSB's overlay, its status pill included, drawn again over it by the painters the live overlay uses. The player, its
 * full screen and a saved video all draw through here, so they show the same thing. What is drawn follows from the
 * playback time alone. One thread at a time.
 */
internal class PlaybackPainter(
    private val record: RecordingTimeline,
    private val story: Storyboard,
    private val slate: Slate,
) {
    /** The slate's colours, and its words' size in pixels. */
    data class Slate(val fill: Int, val ink: Int, val textSize: Float)

    /** The settings the live overlay follows, and the system's animations. */
    data class Look(val pill: PillPosition, val highlights: Boolean, val ripples: Boolean, val animate: Boolean)

    /**
     * How far the phone's bars and cutout reach in on each side, in dp. The live pill keeps clear of them. They fit a
     * still taken with the phone held as it is now, [landscape] or not.
     */
    data class Bars(val left: Float, val top: Float, val right: Float, val bottom: Float, val landscape: Boolean) {
        companion object {
            val NONE = Bars(0f, 0f, 0f, 0f, false)
        }
    }

    private val feedback = FeedbackPainter()
    private val reel = PillReel(record, story.ticks)
    private val first = record.frames.firstOrNull { it.still != null }
    /** The recorded screen, for a slate, which has no size of its own. */
    private val screenWidth = (first?.width ?: record.width).toFloat()
    private val screenHeight = (first?.height ?: record.height).toFloat()
    private val targets = record.actions.map { action ->
        action.bounds?.let { RectF(it.left.toFloat(), it.top.toFloat(), it.right.toFloat(), it.bottom.toFloat()) }
    }
    private val picture = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val fill = Paint().apply { color = slate.fill }
    private val text = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = slate.ink
        textSize = slate.textSize
        letterSpacing = .25f / 14f
    }
    private val layouts = HashMap<String, StaticLayout>()

    /** Draws playback time [t] in the middle of [width] by [height], as large as fits. [still] gives a kept picture. */
    fun draw(canvas: Canvas, width: Float, height: Float, t: Long, look: Look, bars: Bars, still: (String) -> Bitmap?) {
        val state = story.stateAt(t, look.animate)
        frame(canvas, width, height, state.base, 1f, still)
        if (state.over >= 0 && state.fade > 0f) frame(canvas, width, height, state.over, state.fade, still)
        val shown = record.frames.getOrNull(state.base)?.takeIf { it.still != null }
        val w = shown?.width?.toFloat() ?: screenWidth
        val h = shown?.height?.toFloat() ?: screenHeight
        val area = fit(w, h, width, height)
        if (area.isEmpty || w <= 0f) return
        val safe = if ((w > h) == bars.landscape) bars else Bars.NONE
        val pill = PillReel.Look(
            PillPainter.Screen.of(w / record.density, h / record.density, safe.left, safe.top, safe.right, safe.bottom),
            look.pill, look.highlights, look.animate,
        )
        canvas.withSave {
            translate(area.left, area.top)
            scale(area.width() / w, area.width() / w)
            clipRect(0f, 0f, w, h)
            // As live: the edge glow is part of the action highlights and follows that setting.
            if (look.highlights) {
                feedback.edge(this, w.toInt(), h.toInt(), record.density, FeedbackPainter.Edge.steady(state.acting))
            }
            val action = record.actions.getOrNull(state.action)
            if (action != null && action.marked && state.markAgeMs >= 0) {
                feedback.mark(this, record.density, state.markAgeMs, look.animate, state.acting, targets[state.action],
                    action.x.toFloat(), action.y.toFloat(), action.tapped, look.highlights, look.ripples, w, h)
            }
            // Last, as live: the pill's window is above the glow's.
            reel.draw(this, t, pill)
        }
    }

    private fun frame(canvas: Canvas, width: Float, height: Float, index: Int, alpha: Float, still: (String) -> Bitmap?) {
        val frame = record.frames.getOrNull(index)
        val strength = (alpha * 255).roundToInt()
        val name = frame?.still
        if (name != null) {
            val image = still(name) ?: return
            picture.alpha = strength
            canvas.drawBitmap(image, null, fit(frame.width.toFloat(), frame.height.toFloat(), width, height), picture)
            return
        }
        val area = fit(screenWidth, screenHeight, width, height)
        fill.color = slate.fill
        fill.alpha = strength
        canvas.drawRect(area, fill)
        val words = words(PlaybackCopy.slate(frame?.slate), (area.width() * .8f).roundToInt().coerceAtLeast(1))
        text.alpha = strength
        canvas.withTranslation(area.centerX() - words.width / 2f, area.centerY() - words.height / 2f) { words.draw(this) }
    }

    private fun words(line: String, width: Int): StaticLayout = layouts.getOrPut("$width $line") {
        val metrics = text.fontMetrics
        StaticLayout.Builder.obtain(line, 0, line.length, text, width)
            .setAlignment(Layout.Alignment.ALIGN_CENTER)
            .setIncludePad(false)
            // The theme's 20 sp lines for 14 sp words.
            .setLineSpacing(text.textSize * 20f / 14f - (metrics.descent - metrics.ascent), 1f)
            .build()
    }

    companion object {
        /** Where a [w] by [h] picture goes in [width] by [height]: in the middle, as large as fits. */
        fun fit(w: Float, h: Float, width: Float, height: Float): RectF {
            if (w <= 0f || h <= 0f) return RectF(0f, 0f, width, height)
            val scale = minOf(width / w, height / h)
            val left = (width - w * scale) / 2
            val top = (height - h * scale) / 2
            return RectF(left, top, left + w * scale, top + h * scale)
        }
    }
}
