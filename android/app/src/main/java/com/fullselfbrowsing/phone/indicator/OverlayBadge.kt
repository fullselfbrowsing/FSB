package com.fullselfbrowsing.phone.indicator

import android.animation.ValueAnimator
import android.content.Context
import android.content.SharedPreferences
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.TextUtils
import android.util.TypedValue
import android.view.*
import android.view.animation.DecelerateInterpolator
import android.widget.*
import androidx.core.graphics.withTranslation
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.shell.FsbTokens
import com.fullselfbrowsing.phone.shell.HandsetState
import com.fullselfbrowsing.phone.shell.PhoneAppearance
import kotlin.math.roundToInt

/**
 * The agent overlay: the status pill and the viewport glow, drawn the way the Chrome extension draws
 * them for an MCP visual session (design-system/surfaces/overlays.md). Nothing is on screen, and no
 * frame is drawn, unless a session or an action is running. [VisualSession] decides what shows; this
 * class only draws it. Its calls come from the bridge thread and the main thread, so the session is
 * changed under [lock] and the views are touched on the main thread only.
 */
class OverlayBadge {
    private val lock = Any()
    private val session = VisualSession { SystemClock.uptimeMillis() }
    private var host: FrameLayout? = null
    private var name: TextView? = null
    private var divider: View? = null
    private var check: CheckView? = null
    private var time: TextView? = null
    private var status: TextView? = null
    private var track: View? = null
    private var glow: FeedbackView? = null
    private var manager: WindowManager? = null
    private var suppressed = false
    private var leaving = false
    private var prefListener: SharedPreferences.OnSharedPreferenceChangeListener? = null
    private val main by lazy { Handler(Looper.getMainLooper()) }
    private val wake = Runnable { render() }

    fun accentHex() = FsbTokens.overlayAccent
    fun currentHex() = if (synchronized(lock) { session.isActing }) FsbTokens.acting else accentHex()

    /** An action call's visual_reason and client, before the action runs. */
    internal fun tick(call: VisualCall) = change { session.tick(call) }

    /** An action starts on the phone. */
    fun setActing() = change { session.actionStarted() }

    /** The action ended. A call marked final ends the session with it. */
    fun clearActing(final: Boolean = false) = change { session.actionEnded(final) }

    fun setPaused(value: Boolean) = change { session.setPaused(value) }

    /** A task result: shown on a session that is up, then the pill leaves. */
    internal fun finish(outcome: VisualSession.Result, text: String = "") = change { session.finish(outcome, text) }

    /** Ends the session at once. */
    fun endSession() = change { session.clear() }

    fun suppress(value: Boolean) {
        suppressed = value
        refresh()
    }

    internal fun target(bounds: Rect?, x: Int, y: Int, tapped: Boolean) {
        val surface = glow ?: return
        surface.post { surface.mark(bounds, x, y, tapped) }
    }

    /**
     * Runs one screen capture with the glow cleared, so a recorded still never carries a frozen bead.
     * Call on the main thread. [capture] runs once, on the main thread, and calls its argument when the
     * screenshot has been taken. The glow comes back on a timer even if that never happens.
     */
    internal fun quietly(capture: (resume: () -> Unit) -> Unit) {
        val surface = glow?.takeIf { it.isShown }
        if (surface == null) {
            capture {}
            return
        }
        var started = false
        var resumed = false
        val resume = Runnable {
            if (!resumed) {
                resumed = true
                surface.quiet = false
                surface.invalidate()
            }
        }
        val start = Runnable {
            if (!started) {
                started = true
                capture { main.post(resume) }
            }
        }
        surface.quiet = true
        // The cleared frame has to reach the display before the screenshot is asked for.
        surface.viewTreeObserver.registerFrameCommitCallback { main.postDelayed(start, QUIET_SETTLE_MS) }
        surface.invalidate()
        main.postDelayed(start, QUIET_FALLBACK_MS)
        main.postDelayed(resume, QUIET_MAX_MS)
    }

    fun show(context: Context) {
        if (host != null) return
        val wm = context.getSystemService(WindowManager::class.java)
        manager = wm
        val feedback = FeedbackView(context).apply {
            visibility = View.GONE
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        glow = feedback
        wm.addView(feedback, params(-1, -1, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE))
        val frame = FrameLayout(context).apply { visibility = View.GONE }
        host = frame
        val body = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        val top = LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(frame.dp(12f), 0, frame.dp(14f), 0)
        }
        top.addView(ImageView(context).apply {
            setImageResource(R.drawable.fsb_overlay_mark)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }, frame.dp(31f), frame.dp(19f))
        divider = View(context).also {
            it.setBackgroundColor(DIVIDER)
            top.addView(it, LinearLayout.LayoutParams(frame.dp(1f), frame.dp(14f)).apply {
                setMargins(frame.dp(10f), 0, frame.dp(10f), 0)
            })
        }
        name = TextView(context).apply {
            setTextColor(MUTED); typeface = Typeface.MONOSPACE; letterSpacing = .16f
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.6f)
            isSingleLine = true; ellipsize = TextUtils.TruncateAt.END; maxWidth = frame.dp(132f)
        }.also { top.addView(it, LinearLayout.LayoutParams(-2, -2)) }
        check = CheckView(context).also {
            top.addView(it, LinearLayout.LayoutParams(frame.dp(12f), frame.dp(12f)).apply {
                marginStart = frame.dp(8f)
            })
        }
        time = TextView(context).apply {
            setTextColor(MUTED); typeface = Typeface.MONOSPACE; letterSpacing = .04f
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f); isSingleLine = true
        }.also {
            top.addView(it, LinearLayout.LayoutParams(-2, -2).apply { marginStart = frame.dp(10f) })
        }
        body.addView(top, LinearLayout.LayoutParams(-2, frame.dp(ROW_DP)))
        status = TextView(context).apply {
            setTextColor(TEXT)
            typeface = Typeface.create(Typeface.DEFAULT, 500, false)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            lineHeight = frame.sp(17f)
            maxLines = 2; ellipsize = TextUtils.TruncateAt.END
            maxWidth = frame.dp(MAX_WIDTH_DP) - frame.dp(26f)
            setPadding(frame.dp(12f), 0, frame.dp(14f), frame.dp(11f))
        }.also { body.addView(it, LinearLayout.LayoutParams(-2, -2)) }
        frame.addView(body, FrameLayout.LayoutParams(-2, -2))
        track = View(context).also {
            frame.addView(it, FrameLayout.LayoutParams(-1, frame.dp(2f), Gravity.BOTTOM).apply {
                setMargins(frame.dp(12f), 0, frame.dp(14f), frame.dp(4f))
            })
        }
        // Taps pass through the pill to whatever is under it, as they pass through the glow. The pill
        // has no Stop: an MCP session's pill in the extension has none, and a Stop that sat over a
        // call banner once ended a pairing by accident. The notification's Stop and the volume chord remain.
        wm.addView(frame, params(-2, -2, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        })
        prefListener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> refresh() }.also {
            PhoneAppearance.prefs(context).registerOnSharedPreferenceChangeListener(it)
        }
        refresh()
    }

    /** Draws the current state again: after a connection, appearance or visibility change. */
    fun refresh() {
        synchronized(lock) { session.setReconnecting(HandsetState.reconnecting.value) }
        render()
    }

    fun hide() {
        val frame = host ?: return
        val cleanup = Runnable {
            if (host !== frame) return@Runnable
            main.removeCallbacks(wake)
            prefListener?.let { PhoneAppearance.prefs(frame.context).unregisterOnSharedPreferenceChangeListener(it) }
            frame.animate().cancel()
            glow?.animate()?.cancel()
            manager?.removeView(frame)
            glow?.let { manager?.removeView(it) }
            host = null; name = null; divider = null; check = null; time = null
            status = null; track = null; glow = null; manager = null
        }
        if (Looper.myLooper() == Looper.getMainLooper()) cleanup.run() else frame.post(cleanup)
    }

    private fun change(block: () -> Unit) {
        synchronized(lock) { block() }
        render()
    }

    private fun render() {
        val frame = host ?: return
        frame.post {
            if (frame !== host) return@post
            val view = synchronized(lock) {
                session.advance()
                session.view()
            }
            val appearance = PhoneAppearance.read(frame.context)
            drawPill(frame, view, appearance)
            drawGlow(view, appearance)
            main.removeCallbacks(wake)
            if (view.wakeAt >= 0) main.postAtTime(wake, view.wakeAt)
        }
    }

    private fun drawPill(frame: FrameLayout, view: VisualSession.View, appearance: PhoneAppearance) {
        val visible = view.pill && !suppressed
        val animate = ValueAnimator.areAnimatorsEnabled()
        if (!visible) {
            if (frame.visibility != View.VISIBLE || leaving) return
            if (!animate) {
                frame.visibility = View.GONE
                return
            }
            // The exit: a plain eased fade. The phone's motion rules have no scale, bounce or spring.
            leaving = true
            frame.animate().alpha(0f).setDuration(EXIT_MS).setInterpolator(DecelerateInterpolator())
                .withEndAction {
                    // A new session during the exit cancels this animation and fades the pill back in.
                    leaving = false
                    if (frame === host) frame.visibility = View.GONE
                }.start()
            return
        }
        val entering = frame.visibility != View.VISIBLE || leaving
        leaving = false
        place(frame, appearance)
        name?.text = view.title
        val named = view.title.isNotEmpty()
        divider?.visibility = if (named) View.VISIBLE else View.GONE
        name?.visibility = if (named) View.VISIBLE else View.GONE
        check?.visibility = if (view.tone == VisualSession.Tone.DONE) View.VISIBLE else View.GONE
        time?.text = view.time
        status?.text = view.status
        status?.visibility = if (view.folded || view.status.isEmpty()) View.GONE else View.VISIBLE
        track?.visibility = if (view.final) View.VISIBLE else View.GONE
        track?.setBackgroundColor(view.tone.accent)
        frame.background = GradientDrawable().apply {
            cornerRadius = frame.dp(18f).toFloat(); setColor(Color.BLACK)
            setStroke(frame.dp(1f), view.tone.ring)
        }
        if (entering) {
            frame.animate().cancel()
            frame.visibility = View.VISIBLE
            if (animate) {
                // A plain eased fade on the medium motion token: no bounce, spring or scale-in.
                frame.alpha = 0f
                frame.animate().alpha(1f).setDuration(ENTER_MS).setInterpolator(DecelerateInterpolator()).start()
            } else {
                frame.alpha = 1f
            }
        }
    }

    /** Clear of the status bar (or the navigation bar) and at least 16 dp in, on the edge the person chose. */
    private fun place(frame: FrameLayout, appearance: PhoneAppearance) {
        val wm = manager ?: return
        val params = frame.layoutParams as? WindowManager.LayoutParams ?: return
        val insets = wm.currentWindowMetrics.windowInsets
        val edge = if (appearance.bottom) Gravity.BOTTOM else Gravity.TOP
        val inset = if (appearance.bottom) {
            insets.getInsetsIgnoringVisibility(WindowInsets.Type.navigationBars()).bottom
        } else {
            insets.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars()).top
        }
        val y = maxOf(frame.dp(16f), inset + frame.dp(4f))
        val gravity = edge or Gravity.CENTER_HORIZONTAL
        if (params.gravity != gravity || params.y != y) {
            params.gravity = gravity
            params.y = y
            wm.updateViewLayout(frame, params)
        }
    }

    private fun drawGlow(view: VisualSession.View, appearance: PhoneAppearance) {
        val surface = glow ?: return
        surface.settings = appearance
        val state = view.glow.takeIf { !suppressed && (appearance.highlights || appearance.ripples) }
        surface.show(state)
    }

    private fun params(width: Int, height: Int, extra: Int) = WindowManager.LayoutParams(
        width, height, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or extra, PixelFormat.TRANSLUCENT,
    )
}

private fun View.dp(n: Float) = (n * resources.displayMetrics.density).roundToInt()
private fun View.sp(n: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, n, resources.displayMetrics).roundToInt()

/** Two display frames: long enough for the compositor to show the cleared glow. */
private const val QUIET_SETTLE_MS = 34L
private const val QUIET_FALLBACK_MS = 120L
private const val QUIET_MAX_MS = 1500L
/** The pill's entrance: the medium motion token. */
private const val ENTER_MS = 250L
/** The pill's exit. */
private const val EXIT_MS = 300L
/** The viewport glow fades in over 0.6 s (vgIn) and out over 0.5 s (VIEWPORT_GLOW_FADE_OUT_MS). */
private const val GLOW_IN_MS = 600L
private const val GLOW_OUT_MS = 500L
private const val ROW_DP = 36f
private const val MAX_WIDTH_DP = 248f
private const val MUTED = 0xff94a3b8.toInt()
private const val TEXT = 0xfff1f5f9.toInt()
private const val DIVIDER = 0x29ffffff

/** The check mark the pill adds when a task is done, in the done colour. */
private class CheckView(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
        color = VisualSession.Tone.DONE.accent
    }
    private val path = Path()

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        paint.strokeWidth = w / 7f
        path.reset()
        path.moveTo(w * .15f, h * .52f)
        path.lineTo(w * .4f, h * .76f)
        path.lineTo(w * .86f, h * .26f)
        canvas.drawPath(path, paint)
    }
}

private class FeedbackView(context: Context) : View(context) {
    var settings = PhoneAppearance.read(context)
    /** Set for one screen capture so no glow or bead is frozen into a recorded still. */
    var quiet = false
    private val painter = FeedbackPainter()
    private var state: VisualSession.Glow? = null
    /** The state being drawn: kept while the glow fades out, so it leaves in its own colours. */
    private var drawn: VisualSession.Glow? = null
    private var target: RectF? = null
    private var x = 0f
    private var y = 0f
    private var tap = false
    private var marked = 0L
    private val origin = IntArray(2)
    private var lastFrame = 0L
    private var phase = 0f

    /** Shows the glow in [next], or fades it out for null. A state change keeps the bead in place. */
    fun show(next: VisualSession.Glow?) {
        if (next == state) {
            if (next != null) invalidate()
            return
        }
        val was = state
        state = next
        val animate = ValueAnimator.areAnimatorsEnabled()
        if (next != null) {
            drawn = next
            if (was == null) {
                animate().cancel()
                lastFrame = SystemClock.uptimeMillis()
                visibility = View.VISIBLE
                if (animate) {
                    alpha = 0f
                    animate().alpha(1f).setDuration(GLOW_IN_MS).setInterpolator(DecelerateInterpolator()).start()
                } else {
                    alpha = 1f
                }
            }
            invalidate()
            return
        }
        animate().cancel()
        if (!animate) {
            gone()
            return
        }
        animate().alpha(0f).setDuration(GLOW_OUT_MS).withEndAction { if (state == null) gone() }.start()
    }

    private fun gone() {
        visibility = View.GONE
        drawn = null
        target = null
    }

    fun mark(bounds: Rect?, x: Int, y: Int, tapped: Boolean) {
        target = bounds?.let(::RectF); this.x = x.toFloat(); this.y = y.toFloat(); tap = tapped
        marked = SystemClock.uptimeMillis()
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val current = drawn ?: return
        val now = SystemClock.uptimeMillis()
        val animate = ValueAnimator.areAnimatorsEnabled()
        val acting = current == VisualSession.Glow.ACTING
        val age = now - marked
        val lap = if (acting) FeedbackPainter.ACTIVE_LAP_MS else FeedbackPainter.IDLE_LAP_MS
        if (animate) phase = (phase + (now - lastFrame).coerceIn(0L, 80L) / lap) % 1f
        lastFrame = now
        if (!quiet) {
            val density = resources.displayMetrics.density
            if (settings.highlights) painter.edge(canvas, width, height, density, acting, phase)
            if (age < FeedbackPainter.MARK_MS) {
                getLocationOnScreen(origin)
                canvas.withTranslation(-origin[0].toFloat(), -origin[1].toFloat()) {
                    painter.mark(this, density, age, animate, acting, target, x, y, tap, settings.highlights, settings.ripples)
                }
            }
        }
        // Frames are drawn only while the glow is up: nothing runs between sessions.
        if (animate && settings.highlights) postInvalidateOnAnimation()
        else if (age < FeedbackPainter.MARK_MS) postInvalidateDelayed(FeedbackPainter.MARK_MS - age)
    }
}
