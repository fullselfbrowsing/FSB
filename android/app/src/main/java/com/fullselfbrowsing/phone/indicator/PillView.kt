package com.fullselfbrowsing.phone.indicator

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.os.SystemClock
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import androidx.core.graphics.PathParser
import com.fullselfbrowsing.phone.indicator.CssMotion.lerp
import com.fullselfbrowsing.phone.indicator.VisualSession.Tone
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.roundToInt

/**
 * The status pill, drawn the way the Chrome extension's `ProgressOverlay` draws it
 * (`content/visual-feedback.js`): the seed pops in and opens in two beats, shape changes morph,
 * status lines cross-fade, the track sweeps and a bead orbits, and the exit runs the spawn
 * backwards. It docks at the top or the bottom of the screen, centred, and can be dragged to the
 * other edge the way `pill-placement.js` drags the extension's pill between its slots. Lengths are
 * the extension's CSS pixels read as dp.
 *
 * It lives in a full-screen window that takes no touches. A separate small window over the pill
 * takes the drag and passes its events to [touch]. A new pill's motion starts on its first frame in
 * view ([FirstFrameClock]). Main thread only.
 */
internal class PillView(context: Context) : View(context) {
    /** A drag ended on [PillPosition]: the caller saves it. */
    var onDrop: ((PillPosition) -> Unit)? = null

    /** The pill's touch target moved, in screen pixels, or went away (null). */
    var onTarget: ((Rect?) -> Unit)? = null

    private val density = resources.displayMetrics.density

    /** The pill's clock. A new pill's spawn starts on its first frame in view, not when it was asked for. */
    private val pillClock = FirstFrameClock()

    // The state ProgressOverlay keeps.
    private var exists = false
    private var reduced = false
    private var createdAt = 0L
    private var spawn = 2
    private var leaving = 0
    private val beats = ArrayList<Pair<Long, () -> Unit>>()
    private var position = PillPosition.DEFAULT
    private var title = ""
    private var tone = Tone.THINKING
    private var folded = false
    private var time = ""
    private var form: IconActivity.Form? = null
    private var formStart = 0L
    private var orbitAt = 0f
    private var inText = ""
    private var outText = ""
    private var textAt = Long.MIN_VALUE / 2
    private var nameAt = Long.MIN_VALUE / 2

    // Measured widths, in dp.
    private var nameW = 0f
    private var timeW = 0f
    private var timeTextW = 0f
    private var statusW = 0f

    // Everything under a CSS transition.
    private val shapeW = FloatTransition(PillGeometry.SEED_W)
    private val shapeH = FloatTransition(PillGeometry.ROW_H)
    private val goneOpacity = FloatTransition(1f)
    private val goneMix = FloatTransition(0f)
    private val goneBlur = FloatTransition(0f)
    private val ring = ColorTransition(Tone.THINKING.ring)
    private val divider = Item()
    private val agent = Item()
    private val check = Item()
    private val clock = Item()
    private val agentWidth = FloatTransition(0f)
    private val status = Item()
    private val track = FloatTransition(0f)
    private val bead = FloatTransition(0f)
    private var lastArea = 0f
    private var styledArea = 0f

    // Placement and drag.
    private var drag: Drag? = null
    private var settle: Settle? = null
    private var target: Rect? = null

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = SHADOW
        maskFilter = BlurMaskFilter(px(CssMotion.skiaRadius(CssMotion.shadowSigma(32f))), BlurMaskFilter.Blur.NORMAL)
    }
    private val glow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        maskFilter = BlurMaskFilter(px(CssMotion.skiaRadius(CssMotion.shadowSigma(3f))), BlurMaskFilter.Blur.NORMAL)
    }
    private val statusPaint = TextPaint(TEXT_FLAGS).apply {
        typeface = Typeface.create(Typeface.DEFAULT, 500, false)
        textSize = px(12.5f)
    }
    private val namePaint = TextPaint(TEXT_FLAGS).apply {
        typeface = Typeface.MONOSPACE
        textSize = px(9.6f)
        letterSpacing = .16f
        color = MUTED
    }
    private val timePaint = TextPaint(TEXT_FLAGS).apply {
        typeface = Typeface.MONOSPACE
        textSize = px(10.5f)
        letterSpacing = .04f
        color = MUTED
    }
    private val inLines = Lines()
    private val outLines = Lines()
    private val body = RectF()
    private val bodyPath = Path()
    private val outline = Path()
    private val markMatrix = Matrix()
    private val mark = Path()
    private val origin = IntArray(2)
    private val host = RenderNode("fsb-pill")
    private val inNode = RenderNode("fsb-pill-in")
    private val outNode = RenderNode("fsb-pill-out")
    private val nameNode = RenderNode("fsb-pill-name")
    private val blurs = HashMap<Int, RenderEffect>()

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        host.setClipToBounds(false)
    }

    /**
     * Draws [view] from now on. [visible] is false while the session is down or the overlay is
     * suppressed; the pill then runs its exit. [motion] is the person's highlights setting, which
     * the extension's icon motion follows.
     */
    fun apply(view: VisualSession.View, visible: Boolean, at: PillPosition, motion: Boolean) {
        val frameTime = SystemClock.uptimeMillis()
        // A new pill runs on a fresh clock, which waits at the spawn's start for its first frame in view.
        if (visible && !exists) pillClock.start(frameTime)
        val now = pillClock.at(frameTime)
        reduced = !ValueAnimator.areAnimatorsEnabled()
        if (!visible) {
            dismiss(now)
            return
        }
        if (!exists) {
            // A new pill takes its slot directly: only a pill already up settles into a new one.
            position = at
            create(now)
        } else if (leaving > 0) {
            revive()
        }
        place(at, now)
        if (view.title != title) {
            title = view.title
            nameAt = now
        }
        tone = view.tone
        folded = view.folded
        time = view.time
        val next = view.motion?.takeIf { motion }
        form = next?.form
        formStart = next?.startedAt ?: 0L
        if (view.status != inText) {
            // `_flushPendingText`: the new line comes forward while the old one falls back behind it.
            outText = inText
            inText = view.status
            textAt = now
        }
        measure()
        render(now)
        invalidate()
    }

    /** Ends the pill at once, with no exit: the service is going away. */
    fun destroy() {
        exists = false
        beats.clear()
        drag = null
        settle = null
        inText = ""
        outText = ""
        title = ""
        report(null)
        invalidate()
    }

    /** A touch on the pill's own window. Only the first pointer counts, as only the primary does in the extension. */
    fun touch(event: MotionEvent): Boolean {
        if (!exists) return false
        val now = pillClock.at(SystemClock.uptimeMillis())
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                // A down starts a new gesture: one whose end never arrived goes back to its slot first.
                if (drag != null) finish(false, now)
                if (leaving > 0) return false
                val rect = currentRect(now)
                val x = event.rawX / density
                val y = event.rawY / density
                drag = Drag(event.getPointerId(0), x, y, x - rect.left, y - rect.top)
            }
            MotionEvent.ACTION_MOVE -> {
                val d = drag ?: return false
                val index = event.findPointerIndex(d.id)
                if (index < 0) return true
                move(d, event.getRawX(index) / density, event.getRawY(index) / density, now)
            }
            MotionEvent.ACTION_POINTER_UP -> {
                val d = drag ?: return false
                if (event.getPointerId(event.actionIndex) == d.id) finish(true, now)
            }
            MotionEvent.ACTION_UP -> {
                val d = drag ?: return false
                move(d, event.rawX / density, event.rawY / density, now)
                finish(true, now)
            }
            MotionEvent.ACTION_CANCEL -> finish(false, now)
        }
        return true
    }

    override fun onDraw(canvas: Canvas) {
        if (!exists) return
        // A frame drawn while a capture holds the pill clear (alpha 0) is not in view, so the spawn waits for the next one.
        val now = pillClock.frame(drawingTime, inView = alpha >= 1f)
        runBeats(now)
        if (!exists) return
        getLocationOnScreen(origin)
        canvas.save()
        canvas.translate(-origin[0].toFloat(), -origin[1].toFloat())
        drawPreview(canvas, now)
        drawHost(canvas, now)
        canvas.restore()
        styledArea = lastArea
        val next = nextChange(now)
        if (next == NOW) postInvalidateOnAnimation()
        else if (next != NEVER) postInvalidateDelayed(maxOf(1L, next - now))
    }

    private fun create(now: Long) {
        exists = true
        createdAt = now
        // The seed drops in, stretches into the top line, then opens the status.
        spawn = if (reduced) 2 else 0
        leaving = 0
        beats.clear()
        inText = ""
        outText = ""
        title = ""
        textAt = Long.MIN_VALUE / 2
        nameAt = now
        lastArea = 0f
        styledArea = 0f
        shapeW.snap(PillGeometry.SEED_W)
        shapeH.snap(PillGeometry.ROW_H)
        goneOpacity.snap(1f)
        goneMix.snap(0f)
        goneBlur.snap(0f)
        ring.snap(Tone.THINKING.ring)
        for (item in listOf(divider, agent, check, clock, status)) item.hide()
        agentWidth.snap(0f)
        track.snap(0f)
        bead.snap(0f)
        settle = null
        if (!reduced) {
            beat(now + SPAWN_BEATS[0]) { spawn = 1 }
            beat(now + SPAWN_BEATS[1]) { spawn = 2 }
        }
    }

    /** `dismiss()`: the status folds, the pill draws back to the seed, lifts away and is removed. */
    private fun dismiss(now: Long) {
        if (!exists || leaving > 0) return
        beats.clear()
        if (drag != null) finish(false, now)
        if (reduced) {
            destroy()
            return
        }
        leaving = 1
        render(now)
        report(null)
        beat(now + EXIT_BEATS[0]) { leaving = 2 }
        beat(now + EXIT_BEATS[1]) { leaving = 3 }
        beat(now + EXIT_BEATS[2]) { destroy() }
        invalidate()
    }

    /** `_revive()`: a new call during the exit morphs the pill straight back. */
    private fun revive() {
        beats.clear()
        leaving = 0
        spawn = 2
    }

    private fun beat(at: Long, change: () -> Unit) {
        beats.add(at to change)
    }

    private fun runBeats(now: Long) {
        while (exists) {
            val due = beats.minByOrNull { it.first }?.takeIf { it.first <= now } ?: return
            beats.remove(due)
            due.second()
            if (exists) render(due.first)
        }
    }

    private fun measure() {
        nameW = if (title.isEmpty()) 0f else ceil(namePaint.measureText(title) / density)
        timeTextW = timePaint.measureText(time) / density
        timeW = ceil(timeTextW) + 1f
        // `pillTextWidth`: the status line's width in its own style, plus the design's 6 px.
        statusW = if (inText.isEmpty()) 0f else ceil(statusPaint.measureText(inText) / density) + 6f
    }

    /** `_render`: the shape and every element's state, with the transitions their new style names. */
    private fun render(at: Long) {
        if (!exists) return
        val seed = spawn == 0 || leaving >= 2
        val named = title.isNotEmpty()
        val done = tone == Tone.DONE
        val cap = cap()
        val head = PillGeometry.headWidth(named, nameW, done, timeW)
        val stage = PillGeometry.stage(spawn, leaving, folded, inText.isNotEmpty())
        val size = PillGeometry.size(stage, head, PillGeometry.fullWidth(head, statusW, cap),
            PillGeometry.fullHeight(PillGeometry.lines(statusW, cap)))
        val area = size.w * size.h
        // Measured from the shape the last frame drew, so a repeat render cannot undo a shrink.
        val shrinking = area < styledArea - 1f
        lastArea = area
        if (shrinking) {
            go(shapeW, size.w, at, SHRINK_MS, SHRINK_DELAY_MS, CssMotion.SHRINK)
            go(shapeH, size.h, at, SHRINK_MS, SHRINK_DELAY_MS, CssMotion.SHRINK)
        } else {
            go(shapeW, size.w, at, GROW_MS, 0L, CssMotion.MORPH)
            go(shapeH, size.h, at, GROW_MS, 0L, CssMotion.MORPH)
        }
        val gone = leaving >= 3
        go(goneOpacity, if (gone) 0f else 1f, at, 260L, 0L, CssMotion.EASE_IN)
        go(goneMix, if (gone) 1f else 0f, at, 300L, 0L, CssMotion.EXIT)
        go(goneBlur, if (gone) 6f else 0f, at, 260L, 0L, CssMotion.EASE_IN)
        go(ring, tone.ring, at, 400L, 0L, CssMotion.EASE)
        // A centred dock opens the top line in place (`--pill-reveal-x: 0px`): it fades, with no slide.
        divider.style(named, seed, 0f, at, 140L, 80L)
        agent.style(named, seed, 0f, at, 140L, 80L)
        check.style(done, seed, 0f, at, 140L, 80L)
        clock.style(true, seed, 0f, at, 240L, 160L)
        // In the seed the name's width has no transition of its own.
        if (seed) agentWidth.snap(nameW) else go(agentWidth, nameW, at, GROW_MS, 0L, CssMotion.MORPH)
        val hidden = stage != PillGeometry.Stage.FULL
        status.style(true, hidden, PillGeometry.detailY(position), at, 140L, 80L)
        val ended = tone.ended
        val moving = form?.takeIf { !ended && tone != Tone.WAITING }
        go(track, if (ended || moving == IconActivity.Form.SWEEP) 1f else 0f, at, 300L, 0L, CssMotion.EASE)
        go(bead, if (moving == IconActivity.Form.ORBIT) 1f else 0f, at, 300L, 0L, CssMotion.EASE)
        report(if (leaving > 0) null else restingTarget())
    }

    private fun go(t: FloatTransition, value: Float, at: Long, duration: Long, delay: Long, curve: CubicBezier) {
        if (reduced) t.snap(value) else t.set(value, at, duration, delay, curve)
    }

    private fun go(t: ColorTransition, value: Int, at: Long, duration: Long, delay: Long, curve: CubicBezier) {
        if (reduced) t.snap(value) else t.set(value, at, duration, delay, curve)
    }

    /** `place()`: a new slot, reached with a 200 ms settle from wherever the pill is now. */
    private fun place(next: PillPosition, now: Long, from: PillGeometry.Point? = null) {
        if (from == null && next == position) return
        val previous = from ?: currentRect(now).let { PillGeometry.Point(it.left, it.top) }
        position = next
        settle = null
        if (!reduced) {
            val w = shapeW.value(now)
            val h = shapeH.value(now)
            val rest = dock(w, h)
            val dx = previous.x - rest.x
            val dy = previous.y - rest.y
            if (dx != 0f || dy != 0f) settle = Settle(dx, dy, now)
        }
        report(if (leaving > 0) null else restingTarget())
        invalidate()
    }

    private fun move(d: Drag, x: Float, y: Float, now: Long) {
        if (!d.active) {
            if (!PillGeometry.dragging(d.startX, d.startY, x, y)) return
            d.active = true
            settle = null
            d.color = tone.accent
        }
        d.x = x
        d.y = y
        invalidate()
    }

    /** `finish()`: a drop saves the nearest slot; a cancel goes back to the saved one. */
    private fun finish(commit: Boolean, now: Long) {
        val d = drag ?: return
        drag = null
        if (!d.active) return
        val w = shapeW.value(now)
        val h = shapeH.value(now)
        val area = area()
        val at = PillGeometry.follow(d.x, d.y, d.offsetX, d.offsetY, w, h, area)
        val from = PillGeometry.Point(area.left + at.x, area.top + at.y)
        val next = if (commit) PillGeometry.nearest(at, area, w, h, screenW() / 2f) else position
        place(next, now, from)
        if (commit) onDrop?.invoke(next)
    }

    /** The dock's top-left on screen, in dp, for a pill [w] by [h] resting in its slot. */
    private fun dock(w: Float, h: Float): PillGeometry.Point {
        val area = area()
        val slot = PillGeometry.slot(position, area, w, h, screenW() / 2f)
        return PillGeometry.Point(area.left + slot.x, area.top + slot.y)
    }

    /** The pill's box on screen now, in dp: in its slot, under a finger, or settling. */
    private fun currentRect(now: Long): RectF {
        val w = shapeW.value(now)
        val h = shapeH.value(now)
        val d = drag
        val at = if (d != null && d.active) {
            val area = area()
            val p = PillGeometry.follow(d.x, d.y, d.offsetX, d.offsetY, w, h, area)
            PillGeometry.Point(area.left + p.x, area.top + p.y)
        } else {
            val rest = dock(w, h)
            val s = settle
            val left = s?.let { CssMotion.once(now - it.at, SETTLE_MS, CssMotion.EASE_OUT) }
            if (s != null && left != null) PillGeometry.Point(rest.x + s.dx * (1f - left), rest.y + s.dy * (1f - left))
            else rest
        }
        return RectF(at.x, at.y, at.x + w, at.y + h)
    }

    /** Where the pill takes touches once it is at rest: its slot at its target size, at least 44 tall. */
    private fun restingTarget(): Rect {
        val w = shapeW.target
        val h = shapeH.target
        val at = dock(w, h)
        val hit = PillGeometry.hitArea(at.x, at.y, w, h)
        return Rect(px(hit.left).roundToInt(), px(hit.top).roundToInt(), px(hit.right).roundToInt(), px(hit.bottom).roundToInt())
    }

    private fun report(rect: Rect?) {
        // The window under a finger stays put until the drag ends.
        if (drag?.active == true && rect != null) return
        if (rect == target) return
        target = rect
        onTarget?.invoke(rect)
    }

    /** The window covers the whole screen; before its first layout the display's size stands in. */
    private fun screenW() = (getWidth().takeIf { it > 0 } ?: resources.displayMetrics.widthPixels).toFloat() / density

    private fun screenH() = (getHeight().takeIf { it > 0 } ?: resources.displayMetrics.heightPixels).toFloat() / density

    /** The safe area: the screen less max(16, the system bars and cutout) on each side. */
    private fun area(): PillGeometry.Area {
        val insets = rootWindowInsets?.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
        return PillGeometry.area(screenW(), screenH(), (insets?.left ?: 0) / density, (insets?.top ?: 0) / density,
            (insets?.right ?: 0) / density, (insets?.bottom ?: 0) / density)
    }

    private fun cap() = PillGeometry.cap(screenW(), screenH(), area())

    /** When the drawing next changes by itself: [NOW] while anything moves, a beat's time, or [NEVER]. */
    private fun nextChange(now: Long): Long {
        if (!exists) return NEVER
        val moving = listOf(shapeW, shapeH, goneOpacity, goneMix, goneBlur, track, bead, agentWidth).any { it.running(now) } ||
            ring.running(now) || listOf(divider, agent, check, clock, status).any { it.running(now) } ||
            now - createdAt < POP_MS || now - textAt < TEXT_IN_MS || now - nameAt < TEXT_IN_MS ||
            drag?.active == true || settle?.let { now - it.at < SETTLE_MS } == true ||
            (!reduced && form != null && !tone.ended && tone != Tone.WAITING)
        if (moving) return NOW
        return beats.minOfOrNull { it.first } ?: NEVER
    }

    private fun drawPreview(canvas: Canvas, now: Long) {
        val d = drag?.takeIf { it.active } ?: return
        val w = shapeW.value(now)
        val h = shapeH.value(now)
        val area = area()
        val at = PillGeometry.follow(d.x, d.y, d.offsetX, d.offsetY, w, h, area)
        val slot = PillGeometry.slot(PillGeometry.nearest(at, area, w, h, screenW() / 2f), area, w, h, screenW() / 2f)
        // `.pill-preview`: a 2 px dashed border in the pill's colour at 65%. Its width and height are
        // the pill's, and the border sits outside them, as a content-box border does.
        val left = area.left + slot.x
        val top = area.top + slot.y
        stroke.reset()
        stroke.isAntiAlias = true
        stroke.style = Paint.Style.STROKE
        stroke.strokeWidth = px(2f)
        stroke.color = CssMotion.fade(d.color, .65f)
        stroke.pathEffect = DashPathEffect(floatArrayOf(px(6f), px(6f)), 0f)
        val r = RectF(px(left + 1f), px(top + 1f), px(left + w + 3f), px(top + h + 3f))
        canvas.drawRoundRect(r, px(PillGeometry.RADIUS - 1f), px(PillGeometry.RADIUS - 1f), stroke)
        stroke.pathEffect = null
    }

    private fun drawHost(canvas: Canvas, now: Long) {
        val w = shapeW.value(now)
        val h = shapeH.value(now)
        val rect = currentRect(now)
        // The host's exit style (`.gone`), under the entrance keyframes while they run (`plPop`).
        val enter = PillGeometry.enterY(position)
        var opacity = goneOpacity.value(now)
        var lift = enter * goneMix.value(now)
        var scale = 1f + (.3f - 1f) * goneMix.value(now)
        var blur = goneBlur.value(now)
        if (!reduced) CssMotion.once(now - createdAt, POP_MS, CssMotion.POP)?.let { e ->
            opacity = lerp(0f, opacity, e)
            lift = lerp(enter, lift, e)
            scale = lerp(.3f, scale, e)
            blur = lerp(6f, blur, e)
        }
        opacity = opacity.coerceIn(0f, 1f)
        blur = blur.coerceAtLeast(0f)
        if (opacity <= 0f) return
        val origin = PillGeometry.origin(position, w, h)
        val margin = px(MARGIN_DP)
        if (!canvas.isHardwareAccelerated) {
            // No layers to blur in: the same motion without the blur.
            canvas.save()
            canvas.translate(px(rect.left), px(rect.top + lift))
            canvas.scale(scale, scale, px(origin.x), px(origin.y))
            canvas.saveLayerAlpha(-margin, -margin, px(w) + margin, px(h) + margin, (opacity * 255).roundToInt())
            drawPill(canvas, now, w, h)
            canvas.restore()
            canvas.restore()
            return
        }
        val nodeW = (px(w) + 2 * margin).roundToInt()
        val nodeH = (px(h) + 2 * margin).roundToInt()
        host.setPosition(0, 0, nodeW, nodeH)
        host.translationX = px(rect.left) - margin
        host.translationY = px(rect.top + lift) - margin
        host.pivotX = margin + px(origin.x)
        host.pivotY = margin + px(origin.y)
        host.scaleX = scale
        host.scaleY = scale
        host.alpha = opacity
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) host.setRenderEffect(blurEffect(blur))
        val recording = host.beginRecording(nodeW, nodeH)
        recording.translate(margin, margin)
        drawPill(recording, now, w, h)
        host.endRecording()
        canvas.drawRenderNode(host)
    }

    /** The pill at the origin, [w] by [h] dp. */
    private fun drawPill(canvas: Canvas, now: Long, w: Float, h: Float) {
        val r = px(PillGeometry.RADIUS)
        body.set(0f, 0f, px(w), px(h))
        bodyPath.reset()
        bodyPath.addRoundRect(body, r, r, Path.Direction.CW)
        // `.pl-body`'s box-shadow: a soft drop shadow and a 1 px ring, both outside the body only.
        canvas.save()
        canvas.clipOutPath(bodyPath)
        canvas.save()
        canvas.translate(0f, px(8f))
        canvas.drawRoundRect(body, r, r, shadow)
        canvas.restore()
        stroke.reset()
        stroke.isAntiAlias = true
        stroke.style = Paint.Style.STROKE
        stroke.strokeWidth = px(1f)
        stroke.color = ring.value(now)
        val ringRect = RectF(-px(.5f), -px(.5f), px(w) + px(.5f), px(h) + px(.5f))
        canvas.drawRoundRect(ringRect, r + px(.5f), r + px(.5f), stroke)
        canvas.restore()

        canvas.save()
        canvas.clipPath(bodyPath)
        fill.reset()
        fill.isAntiAlias = true
        fill.color = 0xff000000.toInt()
        canvas.drawRect(body, fill)
        drawRow(canvas, now, w)
        drawStatus(canvas, now, w)
        drawTrack(canvas, now, w, h)
        canvas.restore()
        drawBead(canvas, now, w, h)
    }

    private fun drawRow(canvas: Canvas, now: Long, w: Float) {
        val row = PillGeometry.ROW_H
        // The wordmark, white, at half strength while waiting.
        fill.reset()
        fill.isAntiAlias = true
        fill.color = if (tone == Tone.WAITING) 0x80ffffff.toInt() else 0xffffffff.toInt()
        markMatrix.setScale(px(PillGeometry.MARK_W) / 1591f, px(PillGeometry.MARK_H) / 1000f)
        markMatrix.postTranslate(px(PillGeometry.PAD_LEFT), px((row - PillGeometry.MARK_H) / 2f))
        WORDMARK.transform(markMatrix, mark)
        canvas.drawPath(mark, fill)
        val named = title.isNotEmpty()
        val nameWidth = agentWidth.value(now)
        if (named) {
            val a = divider.opacity.value(now)
            if (a > 0f) {
                fill.color = CssMotion.fade(DIVIDER, a)
                val x = PillGeometry.PAD_LEFT + PillGeometry.MARK_SLOT + 10f + divider.shift.value(now)
                canvas.drawRect(px(x), px((row - 14f) / 2f), px(x + 1f), px((row + 14f) / 2f), fill)
            }
            drawName(canvas, now, nameWidth)
        }
        val timeX = PillGeometry.timeX(w, named, nameWidth, tone == Tone.DONE, timeTextW)
        if (tone == Tone.DONE) {
            val a = check.opacity.value(now)
            if (a > 0f) {
                val x = timeX - PillGeometry.CHECK_SPAN + check.shift.value(now)
                val y = (row - PillGeometry.CHECK) / 2f
                stroke.reset()
                stroke.isAntiAlias = true
                stroke.style = Paint.Style.STROKE
                stroke.strokeCap = Paint.Cap.ROUND
                stroke.strokeJoin = Paint.Join.ROUND
                stroke.strokeWidth = px(1.8f)
                stroke.color = CssMotion.fade(Tone.DONE.accent, a)
                val tick = Path()
                tick.moveTo(px(x + 2.5f), px(y + 6.4f))
                tick.lineTo(px(x + 5f), px(y + 8.8f))
                tick.lineTo(px(x + 9.6f), px(y + 3.6f))
                canvas.drawPath(tick, stroke)
            }
        }
        val a = clock.opacity.value(now)
        if (a > 0f && time.isNotEmpty()) {
            timePaint.color = CssMotion.fade(MUTED, a)
            canvas.drawText(time, px(timeX + clock.shift.value(now)), centred(timePaint, row / 2f), timePaint)
        }
    }

    /** The client's name in its 36 px line, entering with `plIn` about its left centre when it changes. */
    private fun drawName(canvas: Canvas, now: Long, nameWidth: Float) {
        val a = agent.opacity.value(now)
        if (a <= 0f) return
        val x = PillGeometry.PAD_LEFT + PillGeometry.MARK_SLOT + PillGeometry.DIVIDER_SPAN + agent.shift.value(now)
        val row = PillGeometry.ROW_H
        val entering = if (reduced) null else CssMotion.once(now - nameAt, TEXT_IN_MS, CssMotion.TEXT_IN)
        val alpha = a * (entering ?: 1f).coerceIn(0f, 1f)
        val scale = entering?.let { lerp(1.1f, 1f, it) } ?: 1f
        val blur = entering?.let { lerp(4f, 0f, it).coerceAtLeast(0f) } ?: 0f
        canvas.save()
        // `.pl-agent` is as wide as its width property and hides what runs past it.
        canvas.clipRect(px(x), 0f, px(x + nameWidth), px(row))
        val baseline = centred(namePaint, row / 2f)
        namePaint.color = MUTED
        layer(canvas, nameNode, px(x), 0f, px(nameW + 8f), px(row), 0f, px(row / 2f), alpha, scale, blur) { c, left, top ->
            c.drawText(title, left, top + baseline, namePaint)
        }
        canvas.restore()
    }

    private fun drawStatus(canvas: Canvas, now: Long, w: Float) {
        val groupAlpha = status.opacity.value(now)
        if (groupAlpha <= 0f) return
        val left = PillGeometry.PAD_LEFT
        val top = PillGeometry.TEXT_TOP + status.shift.value(now)
        val textW = (px(w - PillGeometry.PAD_LEFT - PillGeometry.PAD_RIGHT)).roundToInt().coerceAtLeast(1)
        statusPaint.color = if (tone == Tone.WAITING) MUTED else TEXT
        val lines = px(PillGeometry.LINE_H * 2)
        if (!reduced && outText.isNotEmpty()) {
            CssMotion.once(now - textAt, TEXT_OUT_MS, CssMotion.EASE)?.let { p ->
                // `plOut`: the old line shrinks to 90% and blurs out over 0.3 s.
                val layout = outLines.layout(outText, textW)
                layer(canvas, outNode, px(left), px(top), textW.toFloat(), lines, 0f, 0f,
                    groupAlpha * (1f - p), lerp(1f, .9f, p), lerp(0f, 4f, p)) { c, x, y -> drawLines(c, layout, x, y) }
            }
        }
        if (inText.isEmpty()) return
        val entering = if (reduced) null else CssMotion.once(now - textAt, TEXT_IN_MS, CssMotion.TEXT_IN)
        val alpha = groupAlpha * (entering ?: 1f).coerceIn(0f, 1f)
        val scale = entering?.let { lerp(1.1f, 1f, it) } ?: 1f
        val blur = entering?.let { lerp(4f, 0f, it).coerceAtLeast(0f) } ?: 0f
        val layout = inLines.layout(inText, textW)
        layer(canvas, inNode, px(left), px(top), textW.toFloat(), lines, 0f, 0f, alpha, scale, blur) { c, x, y ->
            drawLines(c, layout, x, y)
        }
    }

    /** Status lines 17 px apart, each centred in its line box as CSS centres a line of text. */
    private fun drawLines(canvas: Canvas, layout: StaticLayout, x: Float, y: Float) {
        val metrics = statusPaint.fontMetrics
        val halfLeading = (px(PillGeometry.LINE_H) - (metrics.descent - metrics.ascent)) / 2f
        canvas.save()
        canvas.translate(x, y + halfLeading)
        layout.draw(canvas)
        canvas.restore()
    }

    private fun drawTrack(canvas: Canvas, now: Long, w: Float, h: Float) {
        val a = track.value(now)
        if (a <= 0f) return
        val left = PillGeometry.PAD_LEFT
        val right = w - PillGeometry.PAD_RIGHT
        val bottom = h - PillGeometry.TRACK_BOTTOM
        val top = bottom - PillGeometry.TRACK_H
        val trackRect = RectF(px(left), px(top), px(right), px(bottom))
        canvas.save()
        val clip = Path().apply { addRoundRect(trackRect, px(1f), px(1f), Path.Direction.CW) }
        canvas.clipPath(clip)
        fill.reset()
        fill.isAntiAlias = true
        fill.color = CssMotion.fade(TRACK_BG, a)
        canvas.drawRect(trackRect, fill)
        if (tone.ended) {
            fill.color = CssMotion.fade(tone.accent, a)
            canvas.drawRoundRect(trackRect, px(1f), px(1f), fill)
        } else {
            val span = (right - left) * .38f
            val sweep = form == IconActivity.Form.SWEEP && tone != Tone.WAITING
            val shift = if (sweep) sweepX(now) / 100f * span else 0f
            val x0 = px(left + shift)
            val x1 = px(left + shift + span)
            // A shader draws at the paint's alpha. Left at the track's 10% white, it dimmed `.pl-fill`'s
            // solid #ff8c00 to #ff6600 to a tenth (seen on the S24, 2026-12-16); the fade is in the stops.
            fill.color = 0xff000000.toInt()
            fill.shader = LinearGradient(x0, 0f, x1, 0f, CssMotion.fade(SWEEP_FROM, a), CssMotion.fade(SWEEP_TO, a), Shader.TileMode.CLAMP)
            canvas.drawRoundRect(RectF(x0, px(top), x1, px(bottom)), px(1f), px(1f), fill)
            fill.shader = null
        }
        canvas.restore()
    }

    /** `pillMotionFrame` for the sweep: -120% to 320% of the fill's width, ease-in-out. */
    private fun sweepX(now: Long): Float {
        if (reduced) return 0f
        return -120f + 440f * CssMotion.EASE_IN_OUT.at(cycle(now, IconActivity.Form.SWEEP))
    }

    /** The motion's phase, on the frame clock [formStart] comes from, so the spawn's wait never makes it jump. */
    private fun cycle(now: Long, form: IconActivity.Form): Float =
        Math.floorMod(now + pillClock.lag - formStart, form.periodMs).toFloat() / form.periodMs

    /** The orbit's bead: 12% of the pill's outline, from its top centre, with a glow in the tone colour. */
    private fun drawBead(canvas: Canvas, now: Long, w: Float, h: Float) {
        val a = bead.value(now)
        if (form == IconActivity.Form.ORBIT && !tone.ended && tone != Tone.WAITING) {
            orbitAt = if (reduced) 0f else cycle(now, IconActivity.Form.ORBIT)
        }
        if (a <= 0f) return
        val r = PillGeometry.RADIUS
        val perimeter = 2f * (w + h) - 144f + 2f * PI.toFloat() * r
        // The SVG rect's outline starts at (rx, 0) and runs clockwise; the offset puts the bead at the top centre.
        outline.reset()
        outline.moveTo(px(r), 0f)
        outline.lineTo(px(w - r), 0f)
        outline.arcTo(px(w - 2 * r), 0f, px(w), px(2 * r), -90f, 90f, false)
        outline.lineTo(px(w), px(h - r))
        outline.arcTo(px(w - 2 * r), px(h - 2 * r), px(w), px(h), 0f, 90f, false)
        outline.lineTo(px(r), px(h))
        outline.arcTo(0f, px(h - 2 * r), px(2 * r), px(h), 90f, 90f, false)
        outline.lineTo(0f, px(r))
        outline.arcTo(0f, 0f, px(2 * r), px(2 * r), 180f, 90f, false)
        outline.close()
        val length = px(perimeter)
        val offset = -(orbitAt * length + px((w - 2 * r) / 2f))
        val phase = ((offset % length) + length) % length
        val dash = DashPathEffect(floatArrayOf(.12f * length, .88f * length), phase)
        glow.strokeWidth = px(1.5f)
        glow.pathEffect = dash
        glow.color = CssMotion.fade(tone.accent, a)
        canvas.drawPath(outline, glow)
        stroke.reset()
        stroke.isAntiAlias = true
        stroke.style = Paint.Style.STROKE
        stroke.strokeCap = Paint.Cap.ROUND
        stroke.strokeWidth = px(1.5f)
        stroke.pathEffect = dash
        stroke.color = CssMotion.fade(BEAD, a)
        canvas.drawPath(outline, stroke)
        stroke.pathEffect = null
    }

    /**
     * Draws [content] at ([left], [top]) faded, scaled about ([pivotX], [pivotY]) and blurred, as a
     * CSS keyframe animation does to one element. The blur needs a hardware layer and API 31.
     */
    private fun layer(
        canvas: Canvas, node: RenderNode, left: Float, top: Float, w: Float, h: Float, pivotX: Float, pivotY: Float,
        alpha: Float, scale: Float, blur: Float, content: (Canvas, Float, Float) -> Unit,
    ) {
        if (alpha <= 0f) return
        if (!canvas.isHardwareAccelerated) {
            canvas.save()
            canvas.scale(scale, scale, left + pivotX, top + pivotY)
            canvas.saveLayerAlpha(left - w, top - h, left + 2 * w, top + 2 * h, (alpha * 255).roundToInt())
            content(canvas, left, top)
            canvas.restore()
            canvas.restore()
            return
        }
        val pad = px(TEXT_PAD_DP)
        val nodeW = (w + 2 * pad).roundToInt().coerceAtLeast(1)
        val nodeH = (h + 2 * pad).roundToInt().coerceAtLeast(1)
        node.setPosition(0, 0, nodeW, nodeH)
        node.translationX = left - pad
        node.translationY = top - pad
        node.pivotX = pad + pivotX
        node.pivotY = pad + pivotY
        node.scaleX = scale
        node.scaleY = scale
        node.alpha = alpha.coerceIn(0f, 1f)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) node.setRenderEffect(blurEffect(blur))
        val recording = node.beginRecording(nodeW, nodeH)
        content(recording, pad, pad)
        node.endRecording()
        canvas.drawRenderNode(node)
    }

    /** A blur of [sigma] dp, as `filter: blur()` draws it, or none on API 30. */
    private fun blurEffect(sigma: Float): RenderEffect? {
        if (sigma <= 0f || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
        val radius = CssMotion.skiaRadius(px(sigma))
        if (radius <= 0f) return null
        val key = (radius * 4).roundToInt()
        return blurs.getOrPut(key) { RenderEffect.createBlurEffect(key / 4f, key / 4f, Shader.TileMode.DECAL) }
    }

    /** The baseline that centres a single line of [paint] on [centreY] dp, as CSS centres it in its line box. */
    private fun centred(paint: Paint, centreY: Float): Float {
        val m = paint.fontMetrics
        return px(centreY) + (-m.ascent - m.descent) / 2f
    }

    private fun px(dp: Float) = dp * density

    /** One element's `opacity` and `transform` under their transitions (`.pl-div`, `.pl-time`, `.pl-text`). */
    private inner class Item {
        val opacity = FloatTransition(0f)
        val shift = FloatTransition(0f)
        var shown = false

        fun running(now: Long) = opacity.running(now) || shift.running(now)

        fun hide() {
            shown = false
            opacity.snap(0f)
            shift.snap(0f)
        }

        /**
         * [display] is whether the element is laid out at all; one that appears starts in its new
         * style with no transition. Hidden, it fades in 0.14 s and slides in 0.2 s, both `ease`;
         * shown, it fades in 0.3 s `ease` after [fadeDelay] and slides 0.5 s on the morph after [slideDelay].
         */
        fun style(display: Boolean, hidden: Boolean, offset: Float, at: Long, fadeDelay: Long, slideDelay: Long) {
            if (!display) {
                hide()
                return
            }
            val alpha = if (hidden) 0f else 1f
            val move = if (hidden) offset else 0f
            if (!shown || reduced) {
                shown = true
                opacity.snap(alpha)
                shift.snap(move)
                return
            }
            if (hidden) {
                opacity.set(alpha, at, 140L, 0L, CssMotion.EASE)
                shift.set(move, at, 200L, 0L, CssMotion.EASE)
            } else {
                opacity.set(alpha, at, 300L, fadeDelay, CssMotion.EASE)
                shift.set(move, at, 500L, slideDelay, CssMotion.MORPH)
            }
        }
    }

    /** A status line laid out at the pill's live width: two lines at most, then an ellipsis. */
    private inner class Lines {
        private var text = ""
        private var laidWidth = -1
        private var layout: StaticLayout? = null

        fun layout(next: String, widthPx: Int): StaticLayout {
            val cached = layout
            if (cached != null && next == text && widthPx == laidWidth) return cached
            val metrics = statusPaint.fontMetrics
            val built = StaticLayout.Builder.obtain(next, 0, next.length, statusPaint, widthPx)
                .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                .setIncludePad(false)
                .setLineSpacing(px(PillGeometry.LINE_H) - (metrics.descent - metrics.ascent), 1f)
                .setMaxLines(2)
                .setEllipsize(TextUtils.TruncateAt.END)
                .setEllipsizedWidth(widthPx)
                .build()
            text = next
            laidWidth = widthPx
            layout = built
            return built
        }
    }

    private class Drag(val id: Int, val startX: Float, val startY: Float, val offsetX: Float, val offsetY: Float) {
        var active = false
        var x = startX
        var y = startY
        var color = 0
    }

    /** The FLIP after a drop or a settings change: from ([dx], [dy]) off the slot back to it. */
    private class Settle(val dx: Float, val dy: Float, val at: Long)

    private companion object {
        const val NOW = 0L
        const val NEVER = -1L
        const val TEXT_FLAGS = Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG
        /** `plPop`, `plInA`/`plInB` and `plOutA`/`plOutB`. */
        const val POP_MS = 400L
        const val TEXT_IN_MS = 420L
        const val TEXT_OUT_MS = 300L
        /** PILL_SPAWN_BEATS and PILL_EXIT_BEATS. */
        val SPAWN_BEATS = longArrayOf(240L, 560L)
        val EXIT_BEATS = longArrayOf(300L, 760L, 1080L)
        const val GROW_MS = 520L
        const val SHRINK_MS = 420L
        const val SHRINK_DELAY_MS = 80L
        /** The 200 ms ease-out a pill takes to settle into a new slot. */
        const val SETTLE_MS = 200L
        /** Room around the pill for its shadow when it is drawn as one layer. */
        const val MARGIN_DP = 64f
        const val TEXT_PAD_DP = 12f
        const val TEXT = 0xfff1f5f9.toInt()
        const val MUTED = 0xff94a3b8.toInt()
        const val DIVIDER = 0x29ffffff
        const val TRACK_BG = 0x1affffff
        const val SHADOW = 0x66000000
        const val BEAD = 0xffff7a00.toInt()
        const val SWEEP_FROM = 0xffff8c00.toInt()
        const val SWEEP_TO = 0xffff6600.toInt()

        /** The wordmark's outlines, as the extension's PILL_WORDMARK_SVG draws them, in a 1591 by 1000 box. */
        val WORDMARK: Path by lazy {
            Path().apply {
                for (d in listOf(
                    "M444 -702V-664H127V-371H404V-333H127V0H82V-702Z",
                    "M489 -227H725Q730 -166 779 -166Q797 -166 809.5 -174.5Q822 -183 822 -201Q822 -226 795 -241.5Q768 -257 711 -277Q643 -301 598.5 -324Q554 -347 522 -391Q490 -435 491 -504Q491 -573 526.5 -621.5Q562 -670 623.5 -695Q685 -720 762 -720Q892 -720 968.5 -660Q1045 -600 1049 -491H810Q809 -521 795 -534Q781 -547 761 -547Q747 -547 738 -537.5Q729 -528 729 -511Q729 -487 755.5 -471.5Q782 -456 840 -434Q907 -409 950.5 -386Q994 -363 1026 -322Q1058 -281 1058 -219Q1058 -154 1026 -102.5Q994 -51 933 -22Q872 7 788 7Q661 7 578.5 -52.5Q496 -112 489 -227Z",
                    "M1095.8 -660.2L1359.9 -660.2C1478.7 -660.2 1557.9 -594.2 1557.9 -488.5C1557.9 -409.3 1505.1 -356.5 1425.9 -336.7C1518.3 -323.5 1571.1 -264.1 1571.1 -171.7C1571.1 -66 1491.9 0 1359.9 0L1095.8 0Z",
                )) addPath(PathParser.createPathFromPathData(d))
                // The viewBox starts at y = -806.
                offset(0f, 806f)
            }
        }
    }
}
