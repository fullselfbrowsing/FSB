package com.fullselfbrowsing.phone.session

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Build
import android.os.SystemClock
import android.text.TextPaint
import android.text.TextUtils
import android.view.RoundedCorner
import android.view.View
import android.view.WindowInsets
import androidx.core.graphics.PathParser
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.FeedbackPainter
import com.fullselfbrowsing.phone.indicator.FloatTransition
import com.fullselfbrowsing.phone.indicator.Wordmark
import com.fullselfbrowsing.phone.shell.NoticeCopy
import com.fullselfbrowsing.phone.shell.Words

/**
 * Draws [LockFrame]: the black tab, the orange line with its glow, and over a covered app the cover's own glow at the
 * edges. It is one texture, drawn again only when the tab changes height, the screen turns, or its corners are known.
 */
@SuppressLint("ViewConstructor") // Built in code only, by the layer.
internal class LockFrameView(context: Context, private val covered: Boolean) : View(context) {
    private val density = resources.displayMetrics.density
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = TAB_FILL }
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = LockFrame.STROKE * density
        color = LINE
    }
    /** `drop-shadow(0 0 5px)`, whose length is the blur's own deviation, unlike a box shadow's. */
    private val glow = Paint(stroke).apply {
        color = LINE_GLOW
        maskFilter = BlurMaskFilter(CssMotion.skiaRadius(GLOW_DP * density), BlurMaskFilter.Blur.NORMAL)
    }
    private val edge = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { color = EDGE }
    private val whole = RectF()
    private var edgeMask: Bitmap? = null
    private var corners = LockFrame.Corners.NONE
    private var tab = LockFrame.TAB_SHORT

    /** The outline as last drawn, or null before the first size is known. The tab's words are placed by it. */
    var frame: LockFrame? = null
        private set

    /** Told when [frame] is another one. */
    var reshaped: () -> Unit = {}
    private var linePath = Path()
    private var fillPath = Path()

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        setLayerType(LAYER_TYPE_HARDWARE, null)
    }

    /** The tab's height, in dp. */
    fun tab(height: Float) {
        if (height == tab) return
        tab = height
        reshape()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        edgeMask = if (covered && w > 0 && h > 0) FeedbackPainter.insetMask(w, h, density, EDGE_BLUR_DP) else null
        if (!readCorners(rootWindowInsets)) reshape()
    }

    override fun onApplyWindowInsets(insets: WindowInsets): WindowInsets {
        readCorners(insets)
        return super.onApplyWindowInsets(insets)
    }

    /** True when the corners are others than before, and the outline was made again for them. */
    private fun readCorners(insets: WindowInsets?): Boolean {
        if (insets == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return false
        fun radius(position: Int) = (insets.getRoundedCorner(position)?.radius ?: 0) / density
        val next = LockFrame.Corners(
            radius(RoundedCorner.POSITION_TOP_LEFT), radius(RoundedCorner.POSITION_TOP_RIGHT),
            radius(RoundedCorner.POSITION_BOTTOM_RIGHT), radius(RoundedCorner.POSITION_BOTTOM_LEFT),
        )
        if (next == corners) return false
        corners = next
        reshape()
        return true
    }

    private fun reshape() {
        if (width <= 0 || height <= 0) return
        val next = LockFrame(width / density, height / density, corners, tab)
        frame = next
        linePath = scaled(next.line)
        fillPath = scaled(next.fill)
        reshaped()
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        if (frame == null) return
        whole.set(0f, 0f, width.toFloat(), height.toFloat())
        edgeMask?.let { canvas.drawBitmap(it, null, whole, edge) }
        canvas.drawPath(fillPath, fill)
        canvas.drawPath(linePath, glow)
        canvas.drawPath(linePath, stroke)
    }

    private fun scaled(data: String): Path =
        PathParser.createPathFromPathData(data).apply { transform(Matrix().apply { setScale(density, density) }) }

    private companion object {
        const val TAB_FILL = 0xff000000.toInt()
        const val LINE = 0xffffa43a.toInt()

        /** `rgba(255, 140, 0, 0.9)`. */
        const val LINE_GLOW = 0xe6ff8c00.toInt()
        const val GLOW_DP = 5f

        /** The covered app's `inset 0 0 56px rgba(255, 140, 0, 0.26)`. */
        const val EDGE = 0x42ff8c00
        const val EDGE_BLUR_DP = 56f
    }
}

/**
 * What the tab says: the FSB mark, "Agent is working" and a lock, and under them the agent's step and its time. With no
 * step, or over a covered app, the tab is its first row alone. [outline] draws the tab itself and follows its height.
 */
@SuppressLint("ViewConstructor") // Built in code only, by the layer.
internal class LockTabView(context: Context, private val covered: Boolean, private val outline: LockFrameView) : View(context) {
    private val density = resources.displayMetrics.density
    private val shape = Paint(Paint.ANTI_ALIAS_FLAG)
    private val label = text(Typeface.MONOSPACE, LABEL_SP, 1.2f / LABEL_SP, ACCENT)
    private val step = text(Typeface.create(Typeface.DEFAULT, 500, false), 14f, 0f, STEP)
    private val clock = text(Typeface.MONOSPACE, 10.5f, .04f, TIME)
    private val mark = Path()
    private val shackle = Path()
    private val lockBody = RectF()
    private val tab = FloatTransition(LockFrame.TAB_SHORT)
    private var status = ""
    private var time = ""

    /** One frame of the tab opening or closing: the outline and the words move together. */
    private val growing = object : Runnable {
        override fun run() {
            val now = SystemClock.uptimeMillis()
            outline.tab(tab.value(now))
            invalidate()
            if (tab.running(now)) {
                postOnAnimation(this)
            } else {
                // The clock's own frames, one a second, need no more than Android gives them.
                FullRate.leave(this@LockTabView)
                if (tab.target == LockFrame.TAB_SHORT) status = ""
            }
        }
    }

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        outline.reshaped = { invalidate() }
        Wordmark.PATH.transform(Matrix().apply { setScale(px(MARK_W) / 1591f, px(MARK_H) / 1000f) }, mark)
        shackle.addPath(
            PathParser.createPathFromPathData("M7.5 10V7a4.5 4.5 0 0 1 9 0V10"),
            Matrix().apply { setScale(px(LOCK / 24f), px(LOCK / 24f)) },
        )
        lockBody.set(px(4f * LOCK / 24f), px(10.5f * LOCK / 24f), px(20f * LOCK / 24f), px(22f * LOCK / 24f))
    }

    /** The agent's step and how long the task has run. An empty step leaves the first row alone. */
    fun show(status: String, time: String) {
        val said = if (covered) "" else status
        if (said == this.status && time == this.time) return
        val now = SystemClock.uptimeMillis()
        val tall = if (said.isEmpty()) LockFrame.TAB_SHORT else LockFrame.TAB
        // The step stays while the tab closes over it.
        if (said.isNotEmpty()) this.status = said
        this.time = time
        if (tab.target != tall) {
            if (ValueAnimator.areAnimatorsEnabled() && isAttachedToWindow) tab.set(tall, now, GROW_MS, 0L, CssMotion.EASE) else tab.snap(tall)
            removeCallbacks(growing)
            FullRate.ask(this)
            growing.run()
        }
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val frame = outline.frame ?: return
        val left = frame.tabLeft + PAD
        val right = frame.tabRight - PAD
        firstRow(canvas, left, right, frame.tabTop + 9f + 9f)
        val opened = (frame.tab - LockFrame.TAB_SHORT) / (LockFrame.TAB - LockFrame.TAB_SHORT)
        if (opened > 0f && status.isNotEmpty()) secondRow(canvas, left, right, frame.tabTop + 9f + 18f + 5f + 10f, opened)
    }

    private fun firstRow(canvas: Canvas, left: Float, right: Float, middle: Float) {
        shape.style = Paint.Style.FILL
        shape.color = WHITE
        canvas.save()
        canvas.translate(px(left), px(middle - MARK_H / 2))
        canvas.drawPath(mark, shape)
        canvas.restore()
        val rule = left + MARK_W + 12f
        shape.color = RULE
        canvas.drawRect(px(rule), px(middle - 7f), px(rule + 1f), px(middle + 7f), shape)
        val from = rule + 1f + 11f
        val room = px(right - LOCK - GAP - from)
        // The page says it in capitals. A longer language is set smaller, and cut only when that is not enough.
        val words = NoticeCopy.AGENT_WORKING.uppercase(Words.locale)
        label.textSize = px(LABEL_SP)
        val wide = label.measureText(words)
        if (wide > room) label.textSize = px(maxOf(LABEL_MIN_SP, LABEL_SP * room / wide))
        val said = TextUtils.ellipsize(words, label, room, TextUtils.TruncateAt.END).toString()
        canvas.drawText(said, px(from), px(middle) + LABEL_BASE / LABEL_SP * label.textSize, label)
        canvas.save()
        canvas.translate(px(right - LOCK), px(middle - LOCK / 2))
        shape.color = ACCENT
        canvas.drawRoundRect(lockBody, px(3f * LOCK / 24f), px(3f * LOCK / 24f), shape)
        shape.style = Paint.Style.STROKE
        shape.strokeCap = Paint.Cap.ROUND
        shape.strokeWidth = px(2.6f * LOCK / 24f)
        canvas.drawPath(shackle, shape)
        canvas.restore()
    }

    private fun secondRow(canvas: Canvas, left: Float, right: Float, middle: Float, opened: Float) {
        clock.color = CssMotion.fade(TIME, opened)
        step.color = CssMotion.fade(STEP, opened)
        val timeW = if (time.isEmpty()) 0f else clock.measureText(time)
        if (time.isNotEmpty()) canvas.drawText(time, px(right) - timeW, px(middle + TIME_BASE), clock)
        val room = px(right - left) - if (time.isEmpty()) 0f else timeW + px(10f)
        val said = TextUtils.ellipsize(status, step, room, TextUtils.TruncateAt.END).toString()
        canvas.drawText(said, px(left), px(middle + STEP_BASE), step)
    }

    /** Linear, so a letter is as wide as the page's: hinting rounds the monospace ones down to whole pixels. */
    private fun text(face: Typeface, size: Float, spacing: Float, ink: Int) =
        TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG or Paint.LINEAR_TEXT_FLAG).apply {
            typeface = face
            textSize = px(size)
            letterSpacing = spacing
            color = ink
        }

    private fun px(dp: Float) = dp * density

    private companion object {
        const val PAD = 18f
        const val MARK_W = 27.05f
        const val MARK_H = 17f
        const val LOCK = 13f
        const val GAP = 8f
        const val LABEL_SP = 11f
        const val LABEL_MIN_SP = 8f

        /** How far under its row's middle each text stands in the design's picture. */
        const val LABEL_BASE = 3f
        const val STEP_BASE = 5f
        const val TIME_BASE = 3f
        const val GROW_MS = 250L
        const val WHITE = 0xffffffff.toInt()
        const val RULE = 0x33ffffff
        const val ACCENT = 0xffffb45c.toInt()
        const val STEP = 0xfff1f5f9.toInt()
        const val TIME = 0xff94a3b8.toInt()
    }
}
