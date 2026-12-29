package com.fullselfbrowsing.phone.indicator

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Rect
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets

/**
 * The live status pill's window side. It lives in a full-screen window that takes no touches, and
 * draws the pill through [PillPainter]. A separate small window over the pill takes the drag and
 * passes its events to [touch]. A new pill's motion starts on its first frame in view
 * ([FirstFrameClock]). Main thread only.
 */
internal class PillView(context: Context) : View(context) {
    private val density = resources.displayMetrics.density
    private val painter = PillPainter(density, screen()).apply { onChange = { invalidate() } }

    /** A drag ended on [PillPosition]: the caller saves it. */
    var onDrop: ((PillPosition) -> Unit)? by painter::onDrop

    /** The pill's touch target moved, in screen pixels, or went away (null). */
    var onTarget: ((Rect?) -> Unit)? by painter::onTarget

    /** The pill's clock. A new pill's spawn starts on its first frame in view, not when it was asked for. */
    private val pillClock = FirstFrameClock()

    /** The pill is on screen, its exit included. */
    val up: Boolean get() = painter.up

    /** The finger that holds the pill. */
    private var pointer = 0
    private val origin = IntArray(2)

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    /**
     * Draws [view] from now on. [visible] is false while the session is down or the overlay is
     * suppressed; the pill then runs its exit. [motion] is the person's highlights setting, which
     * the extension's icon motion follows.
     */
    fun apply(view: VisualSession.View, visible: Boolean, at: PillPosition, motion: Boolean) {
        val frameTime = SystemClock.uptimeMillis()
        // A new pill runs on a fresh clock, which waits at the spawn's start for its first frame in view.
        if (visible && !painter.up) pillClock.start(frameTime)
        val now = pillClock.at(frameTime)
        painter.screen = screen()
        painter.apply(view, visible, at, motion, now, reduced = !ValueAnimator.areAnimatorsEnabled())
    }

    /** Ends the pill at once, with no exit: the service is going away. */
    fun destroy() = painter.destroy()

    /** A touch on the pill's own window. Only the first pointer counts, as only the primary does in the extension. */
    fun touch(event: MotionEvent): Boolean {
        if (!painter.up) return false
        val now = pillClock.at(SystemClock.uptimeMillis())
        painter.screen = screen()
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                if (!painter.grab(event.rawX / density, event.rawY / density, now)) return false
                pointer = event.getPointerId(0)
            }
            MotionEvent.ACTION_MOVE -> {
                if (!painter.held) return false
                val index = event.findPointerIndex(pointer)
                if (index < 0) return true
                painter.move(event.getRawX(index) / density, event.getRawY(index) / density)
            }
            MotionEvent.ACTION_POINTER_UP -> {
                if (!painter.held) return false
                if (event.getPointerId(event.actionIndex) == pointer) painter.finish(true, now)
            }
            MotionEvent.ACTION_UP -> {
                if (!painter.held) return false
                painter.move(event.rawX / density, event.rawY / density)
                painter.finish(true, now)
            }
            MotionEvent.ACTION_CANCEL -> painter.finish(false, now)
        }
        return true
    }

    override fun onDraw(canvas: Canvas) {
        if (!painter.up) return
        // A frame drawn while a capture holds the pill clear (alpha 0) is not in view, so the spawn waits for the next one.
        val now = pillClock.frame(drawingTime, inView = alpha >= 1f)
        painter.screen = screen()
        painter.lag = pillClock.lag
        painter.step(now)
        if (!painter.up) return
        getLocationOnScreen(origin)
        canvas.save()
        canvas.translate(-origin[0].toFloat(), -origin[1].toFloat())
        painter.draw(canvas, now)
        canvas.restore()
        if (painter.moving(now)) postInvalidateOnAnimation()
        else painter.nextBeat()?.let { postInvalidateDelayed(maxOf(1L, it - now)) }
    }

    /**
     * The screen this window covers; before its first layout the display's size stands in. The pill keeps clear of
     * the system bars and the cutout.
     */
    private fun screen(): PillPainter.Screen {
        val display = resources.displayMetrics
        val w = (width.takeIf { it > 0 } ?: display.widthPixels) / density
        val h = (height.takeIf { it > 0 } ?: display.heightPixels) / density
        val insets = rootWindowInsets?.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
        return PillPainter.Screen.of(w, h, (insets?.left ?: 0) / density, (insets?.top ?: 0) / density,
            (insets?.right ?: 0) / density, (insets?.bottom ?: 0) / density)
    }
}
