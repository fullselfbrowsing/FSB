package com.fullselfbrowsing.phone.session

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.os.SystemClock
import android.view.View
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.FeedbackPainter
import com.fullselfbrowsing.phone.indicator.FloatTransition

/**
 * The pixels of the privacy screen that light up, from the owner's design (android/design/locked/html/PrivacyScreen.html):
 * the letters F, S and B with their edges and sparks, specks over the ground, and the patch of light where the agent
 * acts. A pixel that is off is as black as the [GROUND] and is not drawn (owner, 2026-12-22). With the phone's animations
 * off, the F and the patch hold still.
 *
 * They are drawn as often as the display can show them. The loop runs on the clock, so its timing is the design's at any
 * rate.
 */
internal class PixelsView(context: Context) : View(context) {
    private class Placed(val look: PrivacyGroup, val places: FloatArray)
    private class Mark(val look: PrivacyGroup, val cells: String, var places: FloatArray)

    /** A point drawn with a square end is a square of the stroke's width about it, so one call draws a whole group. */
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.SQUARE }
    private val origin = IntArray(2)
    private var grid: PrivacyGrid? = null
    private var placed = emptyList<Placed>()
    private var marks = emptyList<Mark>()
    private var startedAt = NONE

    /** Where the agent acts, as a point on the screen in pixels, and the patch's own fade. */
    private var markX = 0f
    private var markY = 0f
    private var marked = false
    private var markedAt = NONE
    private val markOpacity = FloatTransition(0f)
    private val unmarkNow = Runnable { fadeMark() }

    /** 1 while the letters hold still on the F, 0 while they move, and between the two as they settle or start. */
    private val resting = FloatTransition(0f)

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        FullRate.ask(this)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        if (w <= 0 || h <= 0) return
        val next = PrivacyGrid(w.toFloat(), h.toFloat())
        grid = next
        paint.strokeWidth = next.side
        val (tap, rest) = PrivacyPixels.groups.partition { it.fill == TAP }
        placed = rest.map { group ->
            // Specks belong to the ground; the letters and all that goes with them are drawn once.
            val ground = group.moves.any { it.frames.startsWith("fg") }
            Placed(PrivacyGroup(group), next.middles(if (ground) next.spread(group.cells) else next.place(group.cells, next.right, next.down)))
        }
        marks = tap.map { Mark(PrivacyGroup(it), it.cells, FloatArray(0)) }
        placeMark()
    }

    /** The agent starts to act on the element whose middle is ([x], [y]) on the screen. */
    fun mark(x: Float, y: Float) {
        removeCallbacks(unmarkNow)
        markX = x
        markY = y
        val now = SystemClock.uptimeMillis()
        marked = true
        markedAt = now
        placeMark()
        if (ValueAnimator.areAnimatorsEnabled()) {
            markOpacity.set(1f, now, FeedbackPainter.BOX_FADE_MS, 0L, CssMotion.EASE_OUT)
        } else markOpacity.snap(1f)
        invalidate()
    }

    /** The action ended. The patch stays as long as a tap's ripple does, so a quick tap is seen. */
    fun unmark() {
        if (!marked) return
        removeCallbacks(unmarkNow)
        postDelayed(unmarkNow, maxOf(0L, markedAt + FeedbackPainter.MARK_MS - FeedbackPainter.BOX_FADE_MS - SystemClock.uptimeMillis()))
    }

    /** A tap at ([x], [y]) on the screen, with no element named: the patch shows there as long as a ripple would. */
    fun tap(x: Float, y: Float) {
        if (marked) return
        mark(x, y)
        unmark()
    }

    /**
     * The agent went quiet, or acts again. The letters settle into the look they have with animations off, and the loop,
     * which runs on the clock, comes back out of it wherever it is by then. A still F draws no frames.
     */
    fun rest(value: Boolean) {
        val to = if (value) 1f else 0f
        if (resting.target == to) return
        if (ValueAnimator.areAnimatorsEnabled()) {
            resting.set(to, SystemClock.uptimeMillis(), REST_MS, 0L, CssMotion.EASE)
        } else resting.snap(to)
        invalidate()
    }

    private fun fadeMark() {
        marked = false
        if (ValueAnimator.areAnimatorsEnabled()) {
            markOpacity.set(0f, SystemClock.uptimeMillis(), FeedbackPainter.BOX_FADE_MS, 0L, CssMotion.EASE_OUT)
        } else markOpacity.snap(0f)
        invalidate()
    }

    private fun placeMark() {
        val on = grid ?: return
        if (markedAt == NONE) return
        getLocationOnScreen(origin)
        val right = on.columnAt(markX - origin[0]) - TAP_COLUMN
        val down = on.rowAt(markY - origin[1]) - TAP_ROW
        for (mark in marks) mark.places = on.middles(on.place(mark.cells, right, down))
    }

    override fun onDraw(canvas: Canvas) {
        val now = drawingTime
        if (startedAt == NONE) startedAt = now
        val ms = now - startedAt
        val moves = ValueAnimator.areAnimatorsEnabled()
        val held = if (moves) resting.value(now) else 1f
        for (one in placed) paint(canvas, look(one.look, ms, held), one.places)
        val lit = markOpacity.value(now)
        if (lit > 0f) for (one in marks) paint(canvas, CssMotion.fade(look(one.look, ms, held), lit), one.places)
        if (moves && (held < 1f || resting.running(now) || markOpacity.running(now))) postInvalidateOnAnimation()
    }

    private fun look(group: PrivacyGroup, ms: Long, held: Float): Int = when {
        held <= 0f -> group.color(ms)
        held >= 1f -> group.still
        else -> CssMotion.mix(group.color(ms), group.still, held)
    }

    private fun paint(canvas: Canvas, color: Int, places: FloatArray) {
        if (color ushr 24 == 0) return
        paint.color = color
        canvas.drawPoints(places, paint)
    }

    companion object {
        private const val NONE = -1L
        private const val TAP = 0xffffc37a.toInt()

        /** Everything behind the lit pixels, and FSB's wake screen while the privacy screen is on: black, with nothing let through. */
        const val GROUND = 0xff000000.toInt()

        /** The pixel the design's patch is centred on: the middle of the Start button its agent taps. */
        const val TAP_COLUMN = 12
        const val TAP_ROW = 38

        /** How long the letters take to settle on the F, and to move again. */
        private const val REST_MS = 400L
    }
}
