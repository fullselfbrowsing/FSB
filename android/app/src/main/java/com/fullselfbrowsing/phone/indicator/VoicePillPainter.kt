package com.fullselfbrowsing.phone.indicator

import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.RenderNode
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import com.fullselfbrowsing.phone.autopilot.VoiceFace
import com.fullselfbrowsing.phone.autopilot.VoiceFace.Line
import com.fullselfbrowsing.phone.autopilot.VoiceFace.Look
import com.fullselfbrowsing.phone.indicator.CssMotion.lerp
import kotlin.math.roundToInt

/** What the voice pill shows: the voice's state, with its line and "Listen to everyone" in the phone's language. */
internal data class VoiceLine(val face: VoiceFace, val text: String, val everyone: String = "")

/**
 * The voice autopilot's pill, drawn as the owner's design has it (`design/voice/continuous/Loop.dc.html`): the wordmark,
 * five bars that move while FSB hears, the time of the task at work, and one line. A tap makes room for Stop, and with a
 * voice lock for "Listen to everyone". It stands in the status pill's place, and docks and drags as that one does.
 *
 * It reads no clock and knows no window ([VoicePill] does both). Main thread only.
 */
internal class VoicePillPainter(private val density: Float, var screen: PillPainter.Screen) {
    enum class Tap { STOP, EVERYONE, OPENED, FOLDED, NONE }

    /** A drag ended here: the caller saves it. */
    var onDrop: ((PillPosition) -> Unit)? = null
    /** Where the pill takes a touch at rest, in screen pixels, or null when it takes none. */
    var onTarget: ((Rect?) -> Unit)? = null
    /** The pill changed outside a frame: the host draws one. */
    var onChange: (() -> Unit)? = null
    /** How far the times passed in trail the real clock ([FirstFrameClock.lag]). */
    var lag = 0L

    /** On screen, its exit included. */
    var up = false
        private set
    var open = false
        private set
    val held: Boolean get() = drag != null

    private var line: VoiceLine? = null
    private var leaving = false
    private var goneAt = 0L
    private var reduced = false
    private var position = PillPosition.DEFAULT
    private var textAt = NEVER
    private var fit = VoicePillShape.Fit(0f, 1)

    private val shapeW = FloatTransition(0f)
    private val shapeH = FloatTransition(0f)
    /** How much of "Listen to everyone" is there, which the pill is higher by, and from when on it takes a touch: once it stands still. */
    private val row = FloatTransition(0f)
    private var rowFrom = NEVER
    /** Where it still takes touches while it gets smaller. */
    private val kept = PillRoom()
    /** 0 in place, 1 gone: small, 16 dp off and blurred. */
    private val gone = FloatTransition(1f)
    private val blur = FloatTransition(6f)
    private val opacity = FloatTransition(0f)
    private val ring = ColorTransition(IDLE_RING)
    private val padRight = FloatTransition(VoicePillShape.PAD_RIGHT)
    private val barsAlpha = FloatTransition(1f)
    private val barsShift = FloatTransition(0f)
    private val barsRoom = FloatTransition(1f)
    private val stopAlpha = FloatTransition(0f)
    private val stopMix = FloatTransition(0f)
    private val track = FloatTransition(0f)
    private val moved = listOf(shapeW, shapeH, row, gone, blur, opacity, padRight, barsAlpha, barsShift, barsRoom, stopAlpha, stopMix, track)

    /** The bars' place in their cycle, which runs twice as fast while the user speaks, and the frame it was counted to. */
    private var bars = 0f
    private var barsAt = 0L

    private var drag: Drag? = null
    private var settle: Settle? = null
    private var target: Rect? = null

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG)
    private val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0x66000000
        maskFilter = BlurMaskFilter(px(CssMotion.skiaRadius(CssMotion.shadowSigma(32f))), BlurMaskFilter.Blur.NORMAL)
    }
    private val textPaint = TextPaint(TEXT_FLAGS).apply {
        typeface = Typeface.create(Typeface.DEFAULT, 500, false)
        textSize = px(12.5f)
    }
    private val timePaint = TextPaint(TEXT_FLAGS).apply {
        typeface = Typeface.MONOSPACE
        textSize = px(10.5f)
        letterSpacing = .04f
        color = MUTED
    }
    private val layers = PillLayers(density)
    private val host = RenderNode("fsb-voice-pill").apply { setClipToBounds(false) }
    private val textNode = RenderNode("fsb-voice-pill-text")
    private val body = RectF()
    private val bodyPath = Path()
    private val markMatrix = Matrix()
    private val mark = Path()
    private val tick = Path()
    private var laid: Laid? = null
    private var laidRow: Laid? = null

    // ---- what it shows ----
    fun apply(next: VoiceLine, at: PillPosition, now: Long, reduced: Boolean) {
        this.reduced = reduced
        val before = line
        if (!up || leaving) {
            if (!up) {
                position = at
                // As the design's shade closes first, the pill comes in 0.2 s later.
                gone.snap(1f)
                blur.snap(6f)
                opacity.snap(0f)
                ring.snap(ringOf(next.face))
                row.snap(0f)
                bars = 0f
                barsAt = now
            }
            up = true
            leaving = false
            go(gone, 0f, now, 420L, 200L, CssMotion.POP)
            go(blur, 0f, now, 200L, 200L, CssMotion.EASE)
            go(opacity, 1f, now, 200L, 200L, CssMotion.EASE)
        }
        line = next
        if (!opens(next.face)) open = false
        // Words as they are heard only grow. Each other line comes in with its own motion.
        if (before == null || (before.text != next.text && !(before.face.line is Line.Said && next.face.line is Line.Said))) textAt = now
        if (at != position && drag == null) place(at, now)
        style(now, first = before == null)
        onChange?.invoke()
    }

    /** The screen turned, or its bars changed: the pill takes its room anew. */
    fun resize(next: PillPainter.Screen, now: Long) {
        if (next == screen) return
        screen = next
        if (up && !leaving) style(now)
    }

    /** The pill goes, as the design's `.gone`. */
    fun leave(now: Long) {
        if (!up || leaving) return
        finish(false, now)
        leaving = true
        open = false
        go(gone, 1f, now, EXIT_MS, 0L, CssMotion.EXIT)
        go(blur, 6f, now, 260L, 0L, CssMotion.EASE_IN)
        go(opacity, 0f, now, 260L, 0L, CssMotion.EASE_IN)
        goneAt = if (reduced) now else now + EXIT_MS
        report(null)
        onChange?.invoke()
    }

    fun destroy() {
        up = false
        line = null
        laid = null
        laidRow = null
        drag = null
        settle = null
        report(null)
    }

    /** What a frame at [now] does before it draws. */
    fun step(now: Long) {
        if (leaving && now >= goneAt) return destroy()
        val face = line?.face ?: return
        if (!leaving) report(resting(now))
        val period = if (face.heard) HEARD_MS else BARS_MS
        if (beats(face)) bars = (bars + (now - barsAt).coerceIn(0, period) / period.toFloat()) % 1f
        barsAt = now
    }

    private fun style(now: Long, first: Boolean = false) {
        val shown = line ?: return
        val face = shown.face
        val area = screen.area
        val head = VoicePillShape.head(face.mic, timeText(now)?.let { timePaint.measureText(it) / density } ?: 0f, face.look == Look.DONE)
        val wraps = face.line is Line.Answer || face.line is Line.Why
        fit = VoicePillShape.fit(
            head, textPaint.measureText(shown.text) / density, VoicePillShape.widest(area),
            VoicePillShape.widestAnswer(screen.width, screen.height, area),
            if (wraps) { width -> lay(shown.text, width, false, VoicePillShape.MOST_LINES).lineCount } else null,
        )
        // Of what the user says, the last words are the news. Of everything else, the first.
        laid = Laid(lay(shown.text, fit.textW, face.line is Line.Said, fit.lines), fit.textW)
        val everyone = open && face.locked
        val bare = VoicePillShape.width(fit, open)
        val w = if (everyone) VoicePillShape.widthWith(textPaint.measureText(shown.everyone) / density, bare, area.width) else bare
        val h = VoicePillShape.height(fit)
        if (everyone) {
            val room = w - VoicePillShape.PAD_LEFT - VoicePillShape.PAD_RIGHT
            laidRow = Laid(lay(shown.everyone, room, false, 1), room)
            if (row.target == 0f || h != shapeH.target) rowFrom = now + VoicePillShape.EVERYONE_MS
        }
        if (first) {
            shapeW.snap(w)
            shapeH.snap(h)
        }
        val more = if (everyone) VoicePillShape.EVERYONE_H else 0f
        // Only an open pill has something to press on that would be missed.
        if (stopAlpha.target > 0f && (w < shapeW.target || h + more < shapeH.target + row.target)) kept.keep(shapeW.value(now), high(now), now)
        go(shapeW, w, now, 520L, 0L, CssMotion.MORPH)
        go(shapeH, h, now, 520L, 0L, CssMotion.MORPH)
        go(row, more, now, VoicePillShape.EVERYONE_MS, 0L, CssMotion.MORPH)
        go(padRight, if (open) VoicePillShape.STOP_PAD else VoicePillShape.PAD_RIGHT, now, 520L, 0L, CssMotion.MORPH)
        go(barsAlpha, if (open) 0f else 1f, now, 160L, 0L, CssMotion.EASE)
        go(barsShift, if (open) 1f else 0f, now, 320L, 0L, CssMotion.POP)
        go(barsRoom, if (open) 0f else 1f, now, 400L, 0L, CssMotion.EASE)
        go(stopAlpha, if (open) 1f else 0f, now, 200L, if (open) 100L else 0L, CssMotion.EASE)
        go(stopMix, if (open) 1f else 0f, now, if (open) 420L else 320L, if (open) 100L else 0L, CssMotion.POP)
        go(track, if (busy(face)) 1f else 0f, now, 300L, 0L, CssMotion.EASE)
        if (reduced) ring.snap(ringOf(face)) else ring.set(ringOf(face), now, 400L, 0L, CssMotion.EASE)
        report(if (leaving) null else resting(now))
    }

    private fun busy(face: VoiceFace) = face.since != null && face.look != Look.PAUSED

    /** The bars move while the microphone hears. */
    private fun beats(face: VoiceFace) = !reduced && face.mic && face.line != Line.Silenced && !open

    /** There is something to stop. */
    private fun opens(face: VoiceFace) = face.mic || face.since != null

    private fun ringOf(face: VoiceFace): Int = when {
        face.look == Look.DONE -> VisualSession.Tone.DONE.ring
        face.look == Look.PARTIAL -> VisualSession.Tone.PARTIAL.ring
        face.look == Look.FAILED -> VisualSession.Tone.ERROR.ring
        face.look == Look.STOPPED || face.look == Look.PAUSED -> IDLE_RING
        face.look == Look.LISTENING || face.line is Line.Said -> LISTEN_RING
        face.look == Look.THINKING -> VisualSession.Tone.THINKING.ring
        else -> VisualSession.Tone.ACTING.ring
    }

    private fun inkOf(face: VoiceFace): Int = when {
        face.line is Line.Said -> SPOKEN
        face.look == Look.LISTENING || face.look == Look.PAUSED -> MUTED
        else -> TEXT
    }

    private fun timeText(now: Long): String? {
        val face = line?.face ?: return null
        val ms = face.since?.let { now + lag - it } ?: face.tookMs?.takeIf { face.look != Look.STOPPED } ?: return null
        return VoicePillShape.time(ms)
    }

    private fun lay(text: String, width: Float, end: Boolean, lines: Int): StaticLayout {
        val room = px(width).roundToInt().coerceAtLeast(1)
        val shown = if (lines == 1) TextUtils.ellipsize(text, textPaint, room.toFloat(), if (end) TextUtils.TruncateAt.START else TextUtils.TruncateAt.END) else text
        val metrics = textPaint.fontMetrics
        return StaticLayout.Builder.obtain(shown, 0, shown.length, textPaint, room)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL)
            .setIncludePad(false)
            .setLineSpacing(px(PillGeometry.LINE_H) - (metrics.descent - metrics.ascent), 1f)
            .setMaxLines(lines)
            .setEllipsize(TextUtils.TruncateAt.END)
            .setEllipsizedWidth(room)
            .build()
    }

    private fun go(t: FloatTransition, value: Float, at: Long, duration: Long, delay: Long, curve: CubicBezier) {
        if (reduced) t.snap(value) else t.set(value, at, duration, delay, curve)
    }

    // ---- touches ----
    /** A finger comes down at ([x], [y]) dp. False while the pill is on its way out. */
    fun grab(x: Float, y: Float, now: Long): Boolean {
        if (drag != null) finish(false, now)
        if (!up || leaving) return false
        val box = box(now)
        val beside = x < box.left || x > box.right || y < box.top || y > box.bottom
        val was = room(now)
        // Beside a pill that got smaller only the place of the Stop button is still something.
        val zone = if (kept.holds(now) && beside && !VoicePillShape.stops(x - was.left, was.width, open)) VoicePillShape.Zone.NOT_YET
            else VoicePillShape.zone(y - box.top, high(now), row.value(now), position.top, ready = open && now >= rowFrom)
        drag = Drag(x, y, x - box.left, y - box.top, zone, stop = VoicePillShape.stops(x - box.left, shapeW.value(now), open))
        return true
    }

    fun move(x: Float, y: Float) {
        val d = drag ?: return
        if (!d.active) {
            if (!PillGeometry.dragging(d.startX, d.startY, x, y)) return
            d.active = true
            settle = null
        }
        d.x = x
        d.y = y
        onChange?.invoke()
    }

    /** The finger is up, or with [commit] false its gesture was taken away. A press that never became a drag is a tap. */
    fun finish(commit: Boolean, now: Long): Tap {
        val d = drag ?: return Tap.NONE
        drag = null
        if (!d.active) return if (commit) tap(d, now) else Tap.NONE
        val w = shapeW.value(now)
        val h = high(now)
        val area = screen.area
        val at = PillGeometry.follow(d.x, d.y, d.offsetX, d.offsetY, w, h, area)
        val next = if (commit) PillGeometry.nearest(at, area, w, h, screen.width / 2f) else position
        place(next, now, PillGeometry.Point(area.left + at.x, area.top + at.y))
        if (commit) onDrop?.invoke(next)
        return Tap.NONE
    }

    private fun tap(d: Drag, now: Long): Tap {
        val face = line?.face ?: return Tap.NONE
        if (d.zone != VoicePillShape.Zone.REST) {
            if (d.zone == VoicePillShape.Zone.NOT_YET || !open) return Tap.NONE
            fold(false, now)
            return Tap.EVERYONE
        }
        if (d.stop && open) return Tap.STOP
        if (!opens(face)) return Tap.FOLDED
        fold(!open, now)
        return if (open) Tap.OPENED else Tap.FOLDED
    }

    /** Folds the Stop button away, or shows it, with "Listen to everyone" where there is that. */
    fun fold(show: Boolean, now: Long) {
        if (open == show || !up || leaving) return
        open = show
        style(now)
        onChange?.invoke()
    }

    // ---- its place ----
    private fun high(now: Long) = shapeH.value(now) + row.value(now)

    private fun place(next: PillPosition, now: Long, from: PillGeometry.Point? = null) {
        val was = from ?: box(now).let { PillGeometry.Point(it.left, it.top) }
        position = next
        val rest = dock(shapeW.value(now), high(now))
        settle = if (reduced) null else Settle(was.x - rest.x, was.y - rest.y, now)
        report(if (leaving) null else resting(now))
        onChange?.invoke()
    }

    private fun dock(w: Float, h: Float): PillGeometry.Point {
        val area = screen.area
        val slot = PillGeometry.slot(position, area, w, h, screen.width / 2f)
        return PillGeometry.Point(area.left + slot.x, area.top + slot.y)
    }

    private fun box(now: Long): PillGeometry.Area {
        val w = shapeW.value(now)
        val h = high(now)
        val d = drag
        val at = if (d != null && d.active) {
            val p = PillGeometry.follow(d.x, d.y, d.offsetX, d.offsetY, w, h, screen.area)
            PillGeometry.Point(screen.area.left + p.x, screen.area.top + p.y)
        } else {
            val rest = dock(w, h)
            val s = settle
            val left = s?.let { CssMotion.once(now - it.at, GLIDE_MS, GLIDE) }
            if (s != null && left != null) PillGeometry.Point(rest.x + s.dx * (1f - left), rest.y + s.dy * (1f - left)) else rest
        }
        return PillGeometry.Area(at.x, at.y, at.x + w, at.y + h)
    }

    /** Where the pill will stand still, and for a moment where it was. */
    private fun room(now: Long): PillGeometry.Area {
        val w = kept.width(shapeW.target, now)
        val h = kept.height(shapeH.target + row.target, now)
        val at = dock(w, h)
        return PillGeometry.Area(at.x, at.y, at.x + w, at.y + h)
    }

    private fun resting(now: Long): Rect {
        val at = room(now)
        val hit = PillGeometry.hitArea(at.left, at.top, at.width, at.height)
        return Rect(px(hit.left).roundToInt(), px(hit.top).roundToInt(), px(hit.right).roundToInt(), px(hit.bottom).roundToInt())
    }

    private fun report(rect: Rect?) {
        // The window under a finger stays put until the drag ends.
        if (drag?.active == true && rect != null || rect == target) return
        target = rect
        onTarget?.invoke(rect)
    }

    // ---- frames ----
    /** True while something moves that needs every frame. */
    fun moving(now: Long): Boolean {
        val face = line?.face ?: return false
        return moved.any { it.running(now) } || ring.running(now) || drag?.active == true ||
            settle?.let { now - it.at < GLIDE_MS } == true ||
            !reduced && (now - textAt < TEXT_IN_MS || busy(face) || open)
    }

    /** When the pill next changes with nothing else moving, or null: the bars ask for fewer frames, and the time for one a second. */
    fun nextAt(now: Long): Long? {
        if (leaving) return goneAt
        val face = line?.face ?: return null
        val next = if (beats(face)) now + BAR_FRAME_MS else face.since?.let { now + 1000 - Math.floorMod(now + lag - it, 1000L) }
        return if (kept.holds(now)) minOf(kept.until, next ?: kept.until) else next
    }

    fun draw(canvas: Canvas, now: Long) {
        val shown = line ?: return
        val alpha = opacity.value(now).coerceIn(0f, 1f)
        if (!up || alpha <= 0f) return
        val box = box(now)
        val w = box.width
        val h = box.height
        val g = gone.value(now)
        val scale = lerp(1f, .3f, g)
        val lift = PillGeometry.enterY(position) * g
        val origin = PillGeometry.origin(position, w, h)
        val margin = px(MARGIN_DP)
        if (!canvas.isHardwareAccelerated) {
            canvas.save()
            canvas.translate(px(box.left), px(box.top + lift))
            canvas.scale(scale, scale, px(origin.x), px(origin.y))
            canvas.saveLayerAlpha(-margin, -margin, px(w) + margin, px(h) + margin, (alpha * 255).roundToInt())
            drawPill(canvas, shown, now, w, h)
            canvas.restore()
            canvas.restore()
            return
        }
        val nodeW = (px(w) + 2 * margin).roundToInt()
        val nodeH = (px(h) + 2 * margin).roundToInt()
        host.setPosition(0, 0, nodeW, nodeH)
        host.translationX = px(box.left) - margin
        host.translationY = px(box.top + lift) - margin
        host.pivotX = margin + px(origin.x)
        host.pivotY = margin + px(origin.y)
        host.scaleX = scale
        host.scaleY = scale
        host.alpha = alpha
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) host.setRenderEffect(layers.blurOf(blur.value(now).coerceAtLeast(0f)))
        val recording = host.beginRecording(nodeW, nodeH)
        recording.translate(margin, margin)
        drawPill(recording, shown, now, w, h)
        host.endRecording()
        canvas.drawRenderNode(host)
    }

    private fun drawPill(canvas: Canvas, shown: VoiceLine, now: Long, w: Float, h: Float) {
        val r = px(PillGeometry.RADIUS)
        body.set(0f, 0f, px(w), px(h))
        bodyPath.reset()
        bodyPath.addRoundRect(body, r, r, Path.Direction.CW)
        canvas.save()
        canvas.clipOutPath(bodyPath)
        canvas.save()
        canvas.translate(0f, px(8f))
        canvas.drawRoundRect(body, r, r, shadow)
        canvas.restore()
        line(ring.value(now), 1f)
        canvas.drawRoundRect(RectF(-px(.5f), -px(.5f), px(w) + px(.5f), px(h) + px(.5f)), r + px(.5f), r + px(.5f), stroke)
        canvas.restore()

        canvas.save()
        canvas.clipPath(bodyPath)
        paint(0xff000000.toInt())
        canvas.drawRect(body, fill)
        val right = w - padRight.value(now)
        val more = row.value(now)
        drawEveryone(canvas, now, w, h, more)
        // Docked at the bottom, the pill grows upward and what it had stays where it was.
        canvas.save()
        canvas.translate(0f, if (position.top) 0f else px(more))
        drawRow(canvas, shown.face, now, right)
        drawText(canvas, shown.face, now, right, h - more)
        drawTrack(canvas, now, right, h - more)
        drawStop(canvas, now, w)
        canvas.restore()
        canvas.restore()
    }

    /** "Listen to everyone" in the [more] dp the pill has grown by, with a line between it and the rest. */
    private fun drawEveryone(canvas: Canvas, now: Long, w: Float, h: Float, more: Float) {
        val text = laidRow ?: return
        if (more <= 0f) return
        val a = stopAlpha.value(now).coerceIn(0f, 1f)
        val from = if (position.top) h - more else 0f
        val edge = if (position.top) from else more
        paint(CssMotion.fade(0x1affffff, a))
        canvas.drawRect(px(VoicePillShape.PAD_LEFT), px(edge - .5f), px(w - VoicePillShape.PAD_RIGHT), px(edge + .5f), fill)
        textPaint.color = CssMotion.fade(TEXT, a)
        canvas.save()
        canvas.translate(px(VoicePillShape.PAD_LEFT), px(from + more / 2f) - text.layout.height / 2f)
        text.layout.draw(canvas)
        canvas.restore()
    }

    /** The wordmark, and at the end of the line the tick, the bars and the time. */
    private fun drawRow(canvas: Canvas, face: VoiceFace, now: Long, right: Float) {
        val middle = PillGeometry.ROW_H / 2f
        paint(0xffffffff.toInt())
        markMatrix.setScale(px(PillGeometry.MARK_W) / 1591f, px(PillGeometry.MARK_H) / 1000f)
        markMatrix.postTranslate(px(VoicePillShape.PAD_LEFT), px(middle - PillGeometry.MARK_H / 2f))
        mark.reset()
        Wordmark.PATH.transform(markMatrix, mark)
        canvas.drawPath(mark, fill)
        var end = right
        timeText(now)?.let { time ->
            val timeW = timePaint.measureText(time) / density
            val m = timePaint.fontMetrics
            canvas.drawText(time, px(end - timeW), px(middle) + (-m.ascent - m.descent) / 2f, timePaint)
            end -= timeW + VoicePillShape.GAP
        }
        if (face.mic) {
            // Open, the bars give up their room, fly to the Stop button's place and are gone.
            val room = barsRoom.value(now)
            val start = end - VoicePillShape.BARS_W * room
            drawBars(canvas, start, middle, barsAlpha.value(now).coerceIn(0f, 1f), barsShift.value(now))
            end = start - VoicePillShape.GAP * room
        }
        if (face.look == Look.DONE) {
            val left = px(end - VoicePillShape.TICK)
            val top = px(middle - VoicePillShape.TICK / 2f)
            tick.reset()
            tick.moveTo(left + px(2.5f), top + px(6.4f))
            tick.lineTo(left + px(5f), top + px(8.8f))
            tick.lineTo(left + px(9.6f), top + px(3.6f))
            line(VisualSession.Tone.DONE.accent, 1.8f)
            stroke.strokeCap = Paint.Cap.ROUND
            stroke.strokeJoin = Paint.Join.ROUND
            canvas.drawPath(tick, stroke)
        }
    }

    private fun drawBars(canvas: Canvas, start: Float, middle: Float, alpha: Float, shift: Float) {
        if (alpha <= 0f) return
        val still = line?.face?.let { !beats(it) } ?: true
        val grown = 1f + .5f * shift
        val centre = start + VoicePillShape.BARS_W / 2f + 34f * shift
        paint(CssMotion.fade(BRAND, alpha))
        for (i in BAR_LEADS.indices) {
            val phase = (bars + BAR_LEADS[i]) % 1f
            // `@keyframes lv`, with its ease-in-out on each half.
            val half = if (phase < .5f) phase * 2f else 2f - phase * 2f
            val tall = if (still && !open) .5f else lerp(.3f, 1f, if (phase < .5f) CssMotion.EASE_IN_OUT.at(half) else 1f - CssMotion.EASE_IN_OUT.at(1f - half))
            val x = centre + (i * 4f - VoicePillShape.BARS_W / 2f) * grown
            val halfH = VoicePillShape.BARS_H * tall * grown / 2f
            canvas.drawRoundRect(px(x), px(middle - halfH), px(x + 2f * grown), px(middle + halfH), px(grown), px(grown), fill)
        }
    }

    private fun drawText(canvas: Canvas, face: VoiceFace, now: Long, right: Float, bottom: Float) {
        val text = laid ?: return
        textPaint.color = inkOf(face)
        val entering = if (reduced) null else CssMotion.once(now - textAt, TEXT_IN_MS, CssMotion.TEXT_IN)
        val metrics = textPaint.fontMetrics
        val leading = (px(PillGeometry.LINE_H) - (metrics.descent - metrics.ascent)) / 2f
        val w = px(text.width)
        val h = px(PillGeometry.LINE_H * fit.lines)
        canvas.save()
        canvas.clipRect(0f, 0f, px(right) + px(1f), px(bottom))
        layers.draw(
            canvas, textNode, px(VoicePillShape.PAD_LEFT), px(PillGeometry.TEXT_TOP), w, h, w / 2f, h / 2f,
            (entering ?: 1f).coerceIn(0f, 1f), entering?.let { lerp(1.1f, 1f, it) } ?: 1f,
            entering?.let { lerp(4f, 0f, it).coerceAtLeast(0f) } ?: 0f,
        ) { c, x, y ->
            c.save()
            c.translate(x, y + leading)
            text.layout.draw(c)
            c.restore()
        }
        canvas.restore()
    }

    private fun drawTrack(canvas: Canvas, now: Long, right: Float, h: Float) {
        val a = track.value(now)
        if (a <= 0f) return
        val left = VoicePillShape.PAD_LEFT
        val bottom = h - PillGeometry.TRACK_BOTTOM
        val box = RectF(px(left), px(bottom - PillGeometry.TRACK_H), px(right), px(bottom))
        canvas.save()
        canvas.clipPath(Path().apply { addRoundRect(box, px(1f), px(1f), Path.Direction.CW) })
        paint(CssMotion.fade(0x1affffff, a))
        canvas.drawRect(box, fill)
        val span = (right - left) * .38f
        val sweep = if (reduced) 0f else -1.2f + 4.4f * CssMotion.EASE_IN_OUT.at(Math.floorMod(now, SWEEP_MS).toFloat() / SWEEP_MS)
        val from = px(left + span * sweep)
        val to = from + px(span)
        paint(0xff000000.toInt())
        fill.shader = LinearGradient(from, 0f, to, 0f, CssMotion.fade(BRAND, a), CssMotion.fade(0xffff6600.toInt(), a), Shader.TileMode.CLAMP)
        canvas.drawRoundRect(RectF(from, box.top, to, box.bottom), px(1f), px(1f), fill)
        fill.shader = null
        canvas.restore()
    }

    private fun drawStop(canvas: Canvas, now: Long, w: Float) {
        val a = stopAlpha.value(now).coerceIn(0f, 1f)
        if (a <= 0f) return
        val mix = stopMix.value(now)
        val half = VoicePillShape.STOP_SIZE / 2f
        val x = px(w - VoicePillShape.STOP_INSET - half)
        val y = px(VoicePillShape.STOP_INSET + half)
        canvas.save()
        canvas.scale(lerp(.4f, 1f, mix), lerp(.4f, 1f, mix), x, y)
        canvas.rotate(lerp(-40f, 0f, mix), x, y)
        paint(CssMotion.fade(0x1affffff, a))
        canvas.drawCircle(x, y, px(half), fill)
        // `@keyframes breath`: to 60% and back in 1.4 s.
        val phase = Math.floorMod(now, BREATH_MS).toFloat() / BREATH_MS
        val breath = if (reduced) 1f else lerp(1f, .6f, CssMotion.EASE_IN_OUT.at(if (phase < .5f) phase * 2f else 2f - phase * 2f))
        // A 22 px picture of a 24 px box, with a 14 px square drawn at 2.2 px.
        val k = 22f / 24f
        line(CssMotion.fade(STOP_INK, a * breath), 2.2f * k)
        canvas.drawRoundRect(x - px(7f * k), y - px(7f * k), x + px(7f * k), y + px(7f * k), px(3f * k), px(3f * k), stroke)
        canvas.restore()
    }

    private fun paint(color: Int) {
        fill.reset()
        fill.isAntiAlias = true
        fill.color = color
    }

    private fun line(color: Int, width: Float) {
        stroke.reset()
        stroke.isAntiAlias = true
        stroke.style = Paint.Style.STROKE
        stroke.strokeWidth = px(width)
        stroke.color = color
    }

    private fun px(dp: Float) = dp * density

    private class Laid(val layout: StaticLayout, val width: Float)

    private class Drag(val startX: Float, val startY: Float, val offsetX: Float, val offsetY: Float, val zone: VoicePillShape.Zone, val stop: Boolean) {
        var active = false
        var x = startX
        var y = startY
    }

    private class Settle(val dx: Float, val dy: Float, val at: Long)

    private companion object {
        const val TEXT_FLAGS = Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG
        const val NEVER = Long.MIN_VALUE / 2
        const val EXIT_MS = 300L
        const val TEXT_IN_MS = 420L
        const val GLIDE_MS = 420L
        val GLIDE = CubicBezier(.3f, 1.3f, .5f, 1f)
        const val BARS_MS = 900L
        const val HEARD_MS = 420L
        /** The design's `animation-delay` of each bar, as shares of its 0.9 s. */
        val BAR_LEADS = floatArrayOf(0f, .5f, .222f, .722f, .111f)
        /** The bars are 2 dp wide and listen for minutes: 30 frames a second are enough for them. */
        const val BAR_FRAME_MS = 33L
        const val SWEEP_MS = 1200L
        const val BREATH_MS = 1400L
        const val MARGIN_DP = 64f
        const val TEXT = 0xfff1f5f9.toInt()
        const val MUTED = 0xff94a3b8.toInt()
        const val SPOKEN = 0xffffb45c.toInt()
        const val BRAND = 0xffff8c00.toInt()
        const val STOP_INK = 0xffff5c5c.toInt()
        const val LISTEN_RING = 0x99ff8c00.toInt()
        const val IDLE_RING = 0x38ffffff
    }
}
