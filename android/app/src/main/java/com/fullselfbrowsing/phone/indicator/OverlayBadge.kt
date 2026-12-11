package com.fullselfbrowsing.phone.indicator

import android.animation.ValueAnimator
import android.content.Context
import android.content.SharedPreferences
import android.content.Intent
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.*
import com.fullselfbrowsing.phone.R
import android.widget.*
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.shell.FsbTokens
import androidx.core.graphics.withTranslation
import com.fullselfbrowsing.phone.shell.HandsetState
import com.fullselfbrowsing.phone.shell.PhoneAppearance
import kotlin.math.roundToInt

class OverlayBadge {
    @Volatile private var acting = false
    @Volatile private var paused = false
    @Volatile private var message = ""
    @Volatile private var finalTone: String? = null
    private var pill: LinearLayout? = null
    private var glow: FeedbackView? = null
    private var title: TextView? = null
    private var status: TextView? = null
    private var manager: WindowManager? = null
    private var suppressed = false
    private var prefListener: SharedPreferences.OnSharedPreferenceChangeListener? = null
    private val main by lazy { Handler(Looper.getMainLooper()) }

    fun accentHex() = FsbTokens.overlayAccent
    fun currentHex() = if (acting) FsbTokens.acting else accentHex()
    fun setActing() { acting = true; message = ""; finalTone = null; refresh() }
    fun clearActing() { acting = false; refresh() }
    fun setPaused(value: Boolean) { paused = value; refresh() }
    fun report(text: String) {
        finalTone = null
        message = text
        refresh()
    }

    fun finish(text: String, success: Boolean) {
        message = text
        finalTone = if (success) FsbTokens.done else FsbTokens.guarded
        refresh()
        pill?.postDelayed({
            if (message == text && finalTone != null) report("")
        }, if (success) 3000L else 2600L)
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
        if (pill != null) return
        val wm = context.getSystemService(WindowManager::class.java)
        manager = wm
        val feedback = FeedbackView(context)
        glow = feedback
        val flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        fun params(width: Int, height: Int, extra: Int) = WindowManager.LayoutParams(width, height,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, flags or extra, PixelFormat.TRANSLUCENT)
        feedback.visibility = View.GONE
        feedback.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        wm.addView(feedback, params(-1, -1, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE))
        val body = LinearLayout(context).apply {
            visibility = View.GONE
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(2), dp(8), dp(10))
        }
        pill = body
        val row = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        row.addView(ImageView(context).apply { setImageResource(R.drawable.fsb_overlay_mark) }, body.dp(31), body.dp(19))
        row.addView(View(context).apply { setBackgroundColor(0x33ffffff) }, LinearLayout.LayoutParams(body.dp(1), body.dp(16)).apply {
            setMargins(body.dp(8), 0, body.dp(8), 0)
        })
        title = TextView(context).apply {
            setTextColor(0xff94a3b8.toInt()); textSize = 10f; typeface = Typeface.MONOSPACE; letterSpacing = .12f; maxLines = 2
        }.also { row.addView(it, LinearLayout.LayoutParams(0, -2, 1f)) }
        row.addView(Chronometer(context).apply {
            setTextColor(0xff94a3b8.toInt()); typeface = Typeface.MONOSPACE; textSize = 12f; start()
        })
        row.addView(TextView(context).apply {
            contentDescription = "Stop"; text = "■"; textSize = 14f; gravity = Gravity.CENTER; setTextColor(Color.WHITE)
            setOnClickListener { context.startService(Intent(context, PhoneAccessibilityService::class.java).setAction(KillSwitch.ACTION)) }
        }, body.dp(48), body.dp(48))
        body.addView(row)
        status = TextView(context).apply { textSize = 14f; setTextColor(0xffcbd5e1.toInt()) }.also { body.addView(it) }
        val layout = params(minOf(body.dp(300), context.resources.displayMetrics.widthPixels - body.dp(24)), -2,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL)
        layout.y = body.dp(10)
        layout.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        wm.addView(body, layout)
        prefListener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> refresh() }.also {
            PhoneAppearance.prefs(context).registerOnSharedPreferenceChangeListener(it)
        }
        refresh()
    }

    fun suppress(value: Boolean) { suppressed = value; refresh() }

    fun refresh() {
        val body = pill ?: return
        body.post {
            if (body !== pill) return@post
            val appearance = PhoneAppearance.read(body.context)
            val visible = !suppressed && HandsetState.bound.value
            val show = if (visible) View.VISIBLE else View.GONE
            val entering = visible && body.visibility != View.VISIBLE
            body.visibility = show
            if (entering && ValueAnimator.areAnimatorsEnabled()) {
                // A plain eased fade on the medium motion token: no bounce, spring or scale-in.
                body.alpha = 0f
                body.animate().alpha(1f).setDuration(ENTER_MS)
                    .setInterpolator(android.view.animation.DecelerateInterpolator()).start()
            }
            val params = body.layoutParams as WindowManager.LayoutParams
            val edge = if (appearance.bottom) Gravity.BOTTOM else Gravity.TOP
            if (params.gravity != (edge or Gravity.CENTER_HORIZONTAL)) {
                params.gravity = edge or Gravity.CENTER_HORIZONTAL
                manager?.updateViewLayout(body, params)
            }
            val accent = Color.parseColor("#" + if (paused) FsbTokens.guarded else (finalTone ?: currentHex()))
            body.background = GradientDrawable().apply {
                cornerRadius = body.dp(24).toFloat(); setColor(Color.BLACK)
                setStroke(body.dp(1), Color.argb(if (acting || paused) 160 else 90, Color.red(accent), Color.green(accent), Color.blue(accent)))
            }
            title?.text = HandsetState.agent.value.uppercase()
            status?.text = when { HandsetState.reconnecting.value -> "Reconnecting to terminal"; paused -> "Paused · Waiting for you"; message.isNotEmpty() -> message; acting -> "Acting on your phone"; else -> "Ready for the next action" }
            glow?.apply {
                settings = appearance; active = acting
                visibility = if (visible && !paused && (appearance.highlights || appearance.ripples)) View.VISIBLE else View.GONE
                invalidate()
            }
        }
    }

    fun hide() {
        val body = pill ?: return
        val cleanup = Runnable {
            if (pill !== body) return@Runnable
            prefListener?.let { PhoneAppearance.prefs(body.context).unregisterOnSharedPreferenceChangeListener(it) }
            manager?.removeView(body)
            glow?.let { manager?.removeView(it) }
            pill = null; title = null; status = null; glow = null; manager = null
        }
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) cleanup.run() else body.post(cleanup)
    }
}

private fun View.dp(n: Int) = (n * resources.displayMetrics.density).roundToInt()

/** Two display frames: long enough for the compositor to show the cleared glow. */
private const val QUIET_SETTLE_MS = 34L
private const val QUIET_FALLBACK_MS = 120L
private const val QUIET_MAX_MS = 1500L
/** The pill's entrance: the medium motion token. */
private const val ENTER_MS = 250L

private class FeedbackView(context: Context) : View(context) {
    var settings = PhoneAppearance.read(context)
    var active = false
    /** Set for one screen capture so no glow or bead is frozen into a recorded still. */
    var quiet = false
    private val painter = FeedbackPainter()
    private var target: RectF? = null
    private var x = 0f
    private var y = 0f
    private var tap = false
    private var marked = 0L
    private val origin = IntArray(2)
    private var lastFrame = 0L
    private var phase = 0f

    fun mark(bounds: Rect?, x: Int, y: Int, tapped: Boolean) {
        target = bounds?.let(::RectF); this.x = x.toFloat(); this.y = y.toFloat(); tap = tapped
        marked = SystemClock.uptimeMillis()
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val now = SystemClock.uptimeMillis()
        val animate = ValueAnimator.areAnimatorsEnabled()
        val age = now - marked
        val lap = if (active) FeedbackPainter.ACTIVE_LAP_MS else FeedbackPainter.IDLE_LAP_MS
        if (animate) phase = (phase + (now - lastFrame).coerceIn(0L, 80L) / lap) % 1f
        lastFrame = now
        if (!quiet) {
            val density = resources.displayMetrics.density
            if (settings.highlights) painter.edge(canvas, width, height, density, active, phase)
            if (age < FeedbackPainter.MARK_MS) {
                getLocationOnScreen(origin)
                canvas.withTranslation(-origin[0].toFloat(), -origin[1].toFloat()) {
                    painter.mark(this, density, age, animate, active, target, x, y, tap, settings.highlights, settings.ripples)
                }
            }
        }
        if (animate && (settings.highlights || age < FeedbackPainter.MARK_MS)) postInvalidateOnAnimation()
        else if (age < FeedbackPainter.MARK_MS) postInvalidateDelayed(FeedbackPainter.MARK_MS - age)
    }
}
