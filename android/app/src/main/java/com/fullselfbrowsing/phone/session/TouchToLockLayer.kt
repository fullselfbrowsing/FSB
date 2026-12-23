package com.fullselfbrowsing.phone.session

import android.accessibilityservice.AccessibilityService
import android.animation.ValueAnimator
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.LockedFace
import com.fullselfbrowsing.phone.shell.NoticeCopy
import java.util.function.Consumer

/**
 * The protected session's touch-to-lock layer (quick task 261216-j18, D-04): one full-screen accessibility overlay that
 * takes every touch while the agent works on an unlocked phone. The first touch it receives calls [touched], which locks
 * the phone. It reads only the kind of touch, never where it landed.
 *
 * It has two faces, from the owner's design of 2026-12-22 (design/fsb/locked, quick task 261222-me6). Without the privacy
 * screen it is a line around the screen that rises into a tab, over the app the agent works in. With it, [covers] is true
 * and the app is hidden behind a cover of pixels, blurred by the phone under the little the cover lets through. The cover
 * is opaque until that blur is on, and stays opaque where the phone has none or has turned it off. The screen does not
 * turn under it.
 *
 * The window is focusable by nothing, so the agent's typing still goes to the app below, and it keeps the screen on while
 * it is up. Snapshots never list it: they drop accessibility overlays and FSB's own windows. Screenshots clear the first
 * face through [quietly]. Nothing clears the cover: a screenshot under it is taken from the app's own windows.
 *
 * Main thread, except [shown] and [covers].
 */
internal class TouchToLockLayer(
    private val service: AccessibilityService,
    private val touched: () -> Unit,
    private val lost: () -> Unit,
) : LockedFace {
    private val main = Handler(Looper.getMainLooper())
    private var root: FrameLayout? = null
    private var manager: WindowManager? = null
    private var holds = 0
    /** The tab has named a step since the layer came up. Before the first one, no step means the agent is about to start. */
    private var stepped = false
    private var tab: LockTabView? = null
    private var pixels: PixelsView? = null

    /** What keeps the cover opaque, and the listener for the phone's blur. Both only with the cover up. */
    private var solid: View? = null
    private var blurs: Consumer<Boolean>? = null
    private val open = Runnable { solid?.let(::letThrough) }

    /** True from a successful [show] until [hide]. */
    @Volatile
    var shown: Boolean = false
        private set

    /** True while the layer is up as the privacy screen. */
    @Volatile
    override var covers: Boolean = false
        private set

    /** Puts the layer up, as the privacy screen when [cover] is true. False when the window could not be added. */
    fun show(cover: Boolean): Boolean {
        if (shown && root != null) {
            if (covers == cover) return true
            hide()
        }
        val wm = service.getSystemService(WindowManager::class.java) ?: return false
        val view = FrameLayout(service)
        view.setBackgroundColor(Color.TRANSPARENT)
        view.contentDescription = NoticeCopy.TOUCH_TO_LOCK
        if (cover) {
            solid = add(view, View(service).apply { setBackgroundColor(CoverView.SOLID) })
            add(view, CoverView(service))
            pixels = add(view, PixelsView(service))
        }
        val frame = add(view, LockFrameView(service, cover))
        tab = add(view, LockTabView(service, cover, frame))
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
            wm.addView(view, params(cover))
            manager = wm
            root = view
            holds = 0
            covers = cover
            shown = true
            if (cover) followBlur(wm)
            true
        } catch (_: RuntimeException) {
            forget()
            false
        }
    }

    private fun <V : View> add(to: FrameLayout, view: V): V {
        to.addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        return view
    }

    /** Takes the layer down. [shown] goes false first, so the detach it causes is not a loss. */
    fun hide() {
        shown = false
        covers = false
        val view = root ?: return
        val wm = manager
        root = null
        holds = 0
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) blurs?.let { runCatching { wm?.removeCrossWindowBlurEnabledListener(it) } }
        forget()
        runCatching { wm?.removeView(view) }
    }

    private fun forget() {
        main.removeCallbacks(open)
        blurs = null
        solid = null
        pixels = null
        tab = null
        stepped = false
    }

    /**
     * With the step gone the agent has been quiet a while (`VisualSession.QUIET_MS`), and the letters stop at the F. The
     * layer stays up all the same: it hides the app and takes the touches until the phone is locked.
     */
    override fun show(status: String, time: String) {
        tab?.show(status, time)
        if (status.isNotEmpty()) stepped = true
        pixels?.rest(stepped && status.isEmpty())
    }

    override fun mark(bounds: Rect) {
        pixels?.mark(bounds.exactCenterX(), bounds.exactCenterY())
    }

    override fun unmark() {
        pixels?.unmark()
    }

    override fun tap(x: Int, y: Int) {
        pixels?.tap(x.toFloat(), y.toFloat())
    }

    /**
     * The phone says when its blur goes on and off, as battery saver turns it, and once at the start. The base under the
     * cover goes only after the blur has had time to come up, and is back at once when the blur goes.
     */
    private fun followBlur(wm: WindowManager) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val listener = Consumer<Boolean> { on ->
            main.removeCallbacks(open)
            val base = solid ?: return@Consumer
            if (on) {
                main.postDelayed(open, BLUR_SETTLE_MS)
            } else {
                base.animate().cancel()
                base.alpha = 1f
            }
        }
        // Without the listener the cover could not tell when the blur goes, so it stays opaque.
        if (runCatching { wm.addCrossWindowBlurEnabledListener(service.mainExecutor, listener) }.isSuccess) blurs = listener
    }

    private fun letThrough(base: View) {
        if (ValueAnimator.areAnimatorsEnabled()) base.animate().alpha(0f).setDuration(BLUR_FADE_MS).start() else base.alpha = 0f
    }

    /**
     * Runs [capture] with the line and the tab cleared, as the badge's own quiet path does: they are hidden for the
     * capture and come back when [capture] calls its resume, or after a bounded wait. The window stays up and keeps
     * taking touches the whole time. Without the layer up, [capture] runs at once. So it does under the cover, which is
     * never cleared: the capture then shows the cover.
     */
    fun quietly(capture: (resume: () -> Unit) -> Unit) {
        val view = root?.takeIf { shown && !covers && it.isAttachedToWindow }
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

    private fun params(cover: Boolean) = WindowManager.LayoutParams(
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
        // Android takes every overlay off the screen while it turns, and the app would show in the turn. The cover holds
        // the way the phone was when it came up, for an app that asks for the other way too.
        if (cover) screenOrientation = ActivityInfo.SCREEN_ORIENTATION_LOCKED
        if (cover && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            flags = flags or WindowManager.LayoutParams.FLAG_BLUR_BEHIND
            // The design's `blur(34px)` is a deviation; Android takes a radius.
            blurBehindRadius = CssMotion.skiaRadius(BLUR_DP * service.resources.displayMetrics.density).toInt()
        }
    }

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

        private const val BLUR_DP = 34f

        /** Android fades a window's blur in over about 200 ms. The base stays for twice that. */
        private const val BLUR_SETTLE_MS = 400L
        private const val BLUR_FADE_MS = 250L
    }
}
