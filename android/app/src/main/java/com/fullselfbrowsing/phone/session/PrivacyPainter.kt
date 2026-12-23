package com.fullselfbrowsing.phone.session

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.os.Build
import android.os.SystemClock
import android.view.View
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.FeedbackPainter
import com.fullselfbrowsing.phone.indicator.FloatTransition

/**
 * The privacy screen's cover, from the owner's design (design/fsb/locked/html/PrivacyScreen.html): near black with two
 * warm lights at the edges and one behind the letter, and the unlit grid. It does not move, so it is one texture.
 *
 * It lets 4.5% of what is under it through, which the design blurs. [TouchToLockLayer] keeps [SOLID] under it until the
 * phone's own blur is on, and for good where there is none.
 */
internal class CoverView(context: Context) : View(context) {
    private val light = Paint(Paint.ANTI_ALIAS_FLAG).apply { isDither = true }
    private val pixel = Paint(Paint.ANTI_ALIAS_FLAG)
    private var off = emptyList<Pair<Int, FloatArray>>()
    private var lights = emptyList<Shader>()
    private var side = 0f

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        setLayerType(LAYER_TYPE_HARDWARE, null)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        if (w <= 0 || h <= 0) return
        val grid = PrivacyGrid(w.toFloat(), h.toFloat())
        side = grid.side
        off = PrivacyPixels.off.map { CssMotion.fade(it.fill, it.strength) to grid.spread(it.cells) }
        // CSS paints the first gradient of the list on top, so they are drawn from the last.
        lights = listOf(
            ellipse(.1f * w, -.06f * h, .9f * w, .34f * h, 0f to 0x1aff8c00, .74f to 0),
            ellipse(.5f * w, 1.06f * h, 1.2f * w, .4f * h, 0f to 0x33ff6814, .52f to 0x14be3e0a, .8f to 0),
            // 384 wide and 504 high behind a letter 25 pixels high.
            ellipse(grid.letterX, grid.letterY, 12.5f * grid.pitch, HALO_ROWS / 2 * grid.pitch, 0f to 0x12ff6b1a, 1f to 0),
        )
    }

    /** `radial-gradient(rx ry at x y, ...)`: the last stop goes on to the edge. Android mixes the stops premultiplied, as CSS does. */
    private fun ellipse(x: Float, y: Float, rx: Float, ry: Float, vararg stops: Pair<Float, Int>): Shader {
        val shader = RadialGradient(0f, 0f, 1f, stops.map { it.second }.toIntArray(), stops.map { it.first }.toFloatArray(), Shader.TileMode.CLAMP)
        shader.setLocalMatrix(Matrix().apply {
            setScale(rx, ry)
            postTranslate(x, y)
        })
        return shader
    }

    override fun onDraw(canvas: Canvas) {
        canvas.drawColor(COVER)
        for (one in lights) {
            light.shader = one
            canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), light)
        }
        for ((color, places) in off) {
            pixel.color = color
            pixels(canvas, places, side, pixel)
        }
    }

    companion object {
        /** `rgba(5, 3, 2, 0.955)`. */
        const val COVER = 0xf4050302.toInt()

        /** The same with nothing let through: the base under the cover, and FSB's wake screen while the cover is on. */
        const val SOLID = 0xff050302.toInt()
        private const val HALO_ROWS = 504f / 15.36f

        fun pixels(canvas: Canvas, places: FloatArray, side: Float, paint: Paint) {
            for (i in places.indices step 2) canvas.drawRect(places[i], places[i + 1], places[i] + side, places[i + 1] + side, paint)
        }
    }
}

/**
 * The pixels that move: the letters F, S and B with their edges and sparks, specks over the ground, and the patch of
 * light where the agent acts. With the phone's animations off, the F and the patch hold still.
 */
internal class PixelsView(context: Context) : View(context) {
    private class Placed(val look: PrivacyGroup, val places: FloatArray)
    private class Mark(val look: PrivacyGroup, val cells: String, var places: FloatArray)

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val origin = IntArray(2)
    private var grid: PrivacyGrid? = null
    private var placed = emptyList<Placed>()
    private var marks = emptyList<Mark>()
    private var side = 0f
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
        // A pixel takes 50 ms to light up: 60 frames a second show it, on a screen that could do 120.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) requestedFrameRate = 60f
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        if (w <= 0 || h <= 0) return
        val next = PrivacyGrid(w.toFloat(), h.toFloat())
        grid = next
        side = next.side
        val (tap, rest) = PrivacyPixels.groups.partition { it.fill == TAP }
        placed = rest.map { group ->
            // Specks belong to the ground; the letters and all that goes with them are drawn once.
            val ground = group.moves.any { it.frames.startsWith("fg") }
            Placed(PrivacyGroup(group), if (ground) next.spread(group.cells) else next.place(group.cells, next.right, next.down))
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
        for (mark in marks) mark.places = on.place(mark.cells, right, down)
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
        CoverView.pixels(canvas, places, side, paint)
    }

    companion object {
        private const val NONE = -1L
        private const val TAP = 0xffffc37a.toInt()

        /** The pixel the design's patch is centred on: the middle of the Start button its agent taps. */
        const val TAP_COLUMN = 12
        const val TAP_ROW = 38

        /** How long the letters take to settle on the F, and to move again. */
        private const val REST_MS = 400L
    }
}
