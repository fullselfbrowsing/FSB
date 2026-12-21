package com.fullselfbrowsing.phone.session

import android.accessibilityservice.AccessibilityService
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import com.fullselfbrowsing.phone.shell.FsbTokens
import com.fullselfbrowsing.phone.shell.NoticeCopy

/**
 * The protected session's touch-to-lock layer (quick task 261216-j18, D-04): one full-screen accessibility overlay
 * that takes every touch while the agent works on an unlocked phone, with one pill saying [NoticeCopy.TOUCH_TO_LOCK] in the overlay
 * palette (decision 0003). The first touch it receives calls [touched], which locks the phone. It reads only the
 * kind of touch, never where it landed.
 *
 * The window is focusable by nothing, so the agent's typing still goes to the app below, and it keeps the screen on
 * while it is up. Snapshots never list it: they drop accessibility overlays and FSB's own windows. Screenshots clear it
 * through [quietly], which hides its drawing for one capture while the window stays up and still takes touches.
 *
 * Main thread, except [shown].
 */
internal class TouchToLockLayer(
    private val service: AccessibilityService,
    private val touched: () -> Unit,
    private val lost: () -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private var root: FrameLayout? = null
    private var manager: WindowManager? = null
    private var holds = 0

    /** True from a successful [show] until [hide]. */
    @Volatile
    var shown: Boolean = false
        private set

    /** Puts the layer up. False when the window could not be added. */
    fun show(): Boolean {
        if (shown && root != null) return true
        val wm = service.getSystemService(WindowManager::class.java) ?: return false
        val view = FrameLayout(service)
        view.setBackgroundColor(Color.TRANSPARENT)
        view.addView(pill(), FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL,
        ).apply { bottomMargin = dp(72) })
        // Only the kind of touch is read: never its place on the screen.
        view.setOnTouchListener { _, event ->
            if (event.actionMasked == MotionEvent.ACTION_DOWN) touched()
            true
        }
        view.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) = Unit

            override fun onViewDetachedFromWindow(v: View) {
                // Taken down by anything but hide(): the agent's screen is no longer guarded.
                if (shown && root === v) lost()
            }
        })
        return try {
            wm.addView(view, params())
            manager = wm
            root = view
            holds = 0
            shown = true
            true
        } catch (_: RuntimeException) {
            false
        }
    }

    /** Takes the layer down. [shown] goes false first, so the detach it causes is not a loss. */
    fun hide() {
        shown = false
        val view = root ?: return
        root = null
        holds = 0
        runCatching { manager?.removeView(view) }
    }

    /**
     * Runs [capture] with the layer's drawing cleared, as the badge's own quiet path does: the pill is hidden for the
     * capture and comes back when [capture] calls its resume, or after a bounded wait. The window stays up and keeps
     * taking touches the whole time. Without the layer up, [capture] runs at once.
     */
    fun quietly(capture: (resume: () -> Unit) -> Unit) {
        val view = root?.takeIf { shown && it.isAttachedToWindow }
        if (view == null) {
            capture {}
            return
        }
        holds += 1
        var started = false
        var resumed = false
        val resume = Runnable {
            if (!resumed) {
                resumed = true
                holds = maxOf(0, holds - 1)
                if (holds == 0 && root === view) {
                    view.alpha = 1f
                    view.invalidate()
                }
            }
        }
        val start = Runnable {
            if (!started) {
                started = true
                capture { main.post(resume) }
            }
        }
        // The cleared frame has to reach the display before the screenshot is asked for.
        view.viewTreeObserver.registerFrameCommitCallback { main.postDelayed(start, QUIET_SETTLE_MS) }
        view.alpha = 0f
        view.invalidate()
        main.postDelayed(start, QUIET_FALLBACK_MS)
        main.postDelayed(resume, QUIET_MAX_MS)
    }

    private fun pill(): View {
        val dot = View(service).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(argb(FsbTokens.overlayAccent))
            }
        }
        val text = TextView(service).apply {
            text = NoticeCopy.TOUCH_TO_LOCK
            setTextColor(argb(FsbTokens.overlayText))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            includeFontPadding = false
        }
        return LinearLayout(service).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(10), dp(16), dp(10))
            background = GradientDrawable().apply {
                setColor(argb(FsbTokens.overlayPill))
                cornerRadius = dp(FsbTokens.radiusPill).toFloat()
                setStroke(dp(1), argb(FsbTokens.overlayAccent))
            }
            addView(dot, LinearLayout.LayoutParams(dp(8), dp(8)).apply { marginEnd = dp(8) })
            addView(text)
        }
    }

    private fun params() = WindowManager.LayoutParams(
        WindowManager.LayoutParams.MATCH_PARENT,
        WindowManager.LayoutParams.MATCH_PARENT,
        TYPE,
        FLAGS,
        PixelFormat.TRANSLUCENT,
    ).apply {
        gravity = Gravity.TOP or Gravity.START
        fitInsetsTypes = 0
        layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        title = NoticeCopy.TOUCH_TO_LOCK
    }

    private fun dp(value: Int): Int = (value * service.resources.displayMetrics.density).toInt()

    private fun argb(hex: String): Int = (0xFF000000L or hex.toLong(16)).toInt()

    companion object {
        const val TYPE: Int = WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY

        /** Touchable: never the not-touchable flag. Not focusable, over the whole screen, and keeping it on. */
        const val FLAGS: Int = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON

        // The badge's own quiet timings (OverlayBadge.quietly), mirrored rather than shared: the badge is left as it is.
        private const val QUIET_SETTLE_MS = 34L
        private const val QUIET_FALLBACK_MS = 120L
        private const val QUIET_MAX_MS = 1500L
    }
}
