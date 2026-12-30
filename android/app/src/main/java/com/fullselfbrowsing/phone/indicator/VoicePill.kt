package com.fullselfbrowsing.phone.indicator

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Bundle
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.accessibility.AccessibilityNodeInfo
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.autopilot.VoiceFace
import com.fullselfbrowsing.phone.shell.NoticeCopy
import com.fullselfbrowsing.phone.shell.PhoneAppearance
import com.fullselfbrowsing.phone.shell.VoiceCopy

/** The pill's exit, and the frames until its first one. */
private const val GONE_MS = 600L

/** What a touch on the voice pill does, for the service. Main thread. */
internal interface VoiceTouches {
    /** A finger is on the pill, which is no hand on the phone. */
    fun touched()
    fun stop()
    /** Everybody is to be heard until voice ends. */
    fun everyone()
    /** The user is done with the answer on the pill. */
    fun read()
}

/**
 * The voice pill in its window, over the whole screen and without touches: the overlay's own small window takes them and
 * passes them to [touch]. The window keeps the screen on for as long as it is up (D-08): a phone that locked itself in
 * the middle of a sentence would end the voice. Main thread only.
 */
internal class VoicePill(context: Context, private val touches: VoiceTouches) : View(context) {
    private val density = resources.displayMetrics.density
    private val painter = VoicePillPainter(density, screen()).apply { onChange = { invalidate() } }
    private val pillClock = FirstFrameClock()
    private val origin = IntArray(2)
    private var pointer = 0
    private var face: VoiceFace? = null

    /** The approval sheet or the lock screen has the screen, so the pill stands aside. */
    private var aside = false
    /** The notifications are open. A pill at the top would lie over them. */
    private var shade = false

    /** Called with the place of the pill's touches, or null, and once the pill is gone for good. */
    var onTarget: ((Rect?) -> Unit)? by painter::onTarget
    var onGone: (() -> Unit)? = null

    val open: Boolean get() = painter.open

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        painter.onDrop = { PhoneAppearance.savePillPosition(context, it) }
    }

    /** Shows [next] from now on, or with null leaves. */
    fun show(next: VoiceFace?) {
        face = next
        refresh()
    }

    fun standAside(on: Boolean) {
        if (aside == on) return
        aside = on
        refresh()
    }

    fun shade(open: Boolean) {
        if (shade == open) return
        shade = open
        refresh()
    }

    /** Draws the present face again: the pill's place or the language may have changed. */
    fun refresh() {
        val at = PillPosition.of(PhoneAppearance.read(context).pillPosition)
        val shown = face?.takeUnless { aside || (shade && at.top) }
        val frameTime = SystemClock.uptimeMillis()
        if (shown == null) {
            if (painter.up) painter.leave(pillClock.at(frameTime))
            // The last frame of its exit says so too, but a dark screen draws none.
            if (face == null) postDelayed({ if (face == null) onGone?.invoke() }, if (painter.up) GONE_MS else 0L)
            return
        }
        if (!painter.up) pillClock.start(frameTime)
        painter.lag = pillClock.lag
        painter.resize(screen(), pillClock.at(frameTime))
        painter.apply(VoiceLine(shown, VoiceCopy.of(shown.line), VoiceCopy.EVERYONE), at, pillClock.at(frameTime), !ValueAnimator.areAnimatorsEnabled())
    }

    fun touch(event: MotionEvent): Boolean {
        val now = pillClock.at(SystemClock.uptimeMillis())
        if (event.actionMasked == MotionEvent.ACTION_OUTSIDE) {
            painter.fold(false, now)
            return false
        }
        if (!painter.up) return false
        touches.touched()
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                if (!painter.grab(event.rawX / density, event.rawY / density, now)) return false
                pointer = event.getPointerId(0)
            }
            MotionEvent.ACTION_MOVE -> {
                val index = event.findPointerIndex(pointer)
                if (index >= 0) painter.move(event.getRawX(index) / density, event.getRawY(index) / density)
            }
            MotionEvent.ACTION_POINTER_UP ->
                if (event.getPointerId(event.actionIndex) == pointer) did(painter.finish(true, now))
            MotionEvent.ACTION_UP -> if (painter.held) {
                painter.move(event.rawX / density, event.rawY / density)
                did(painter.finish(true, now))
            }
            MotionEvent.ACTION_CANCEL -> painter.finish(false, now)
        }
        return true
    }

    private fun did(tap: VoicePillPainter.Tap) {
        when (tap) {
            VoicePillPainter.Tap.STOP -> touches.stop()
            VoicePillPainter.Tap.EVERYONE -> touches.everyone()
            VoicePillPainter.Tap.FOLDED -> touches.read()
            VoicePillPainter.Tap.OPENED, VoicePillPainter.Tap.NONE -> Unit
        }
    }

    // ---- for a screen reader, on the window that takes the touches ----
    /** The first double tap shows Stop, and the next one stops: two in the same place, as the pill says each time. */
    fun describe(info: AccessibilityNodeInfo) {
        info.className = android.widget.Button::class.java.name
        info.contentDescription = if (painter.open) NoticeCopy.VOICE_STOP_SAID else VoiceCopy.SHOW_STOP
        info.isClickable = true
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK)
        if (painter.open) info.addAction(AccessibilityNodeInfo.AccessibilityAction(R.id.voice_pill_fold, VoiceCopy.FOLD))
        if (face?.locked == true) info.addAction(AccessibilityNodeInfo.AccessibilityAction(R.id.voice_pill_everyone, VoiceCopy.EVERYONE))
    }

    fun perform(action: Int, arguments: Bundle?): Boolean {
        val now = pillClock.at(SystemClock.uptimeMillis())
        when (action) {
            AccessibilityNodeInfo.ACTION_CLICK -> {
                touches.touched()
                if (painter.open) touches.stop() else painter.fold(true, now)
            }
            R.id.voice_pill_fold -> painter.fold(false, now)
            R.id.voice_pill_everyone -> {
                touches.touched()
                painter.fold(false, now)
                touches.everyone()
            }
            else -> return false
        }
        return true
    }

    override fun onDraw(canvas: Canvas) {
        if (!painter.up) return
        // A frame drawn while a capture holds the pill clear is not in view, so the pill's entrance waits for the next.
        val now = pillClock.frame(drawingTime, inView = alpha >= 1f)
        painter.lag = pillClock.lag
        painter.resize(screen(), now)
        painter.step(now)
        if (!painter.up) return
        getLocationOnScreen(origin)
        canvas.save()
        canvas.translate(-origin[0].toFloat(), -origin[1].toFloat())
        painter.draw(canvas, now)
        canvas.restore()
        if (painter.moving(now)) postInvalidateOnAnimation()
        else painter.nextAt(now)?.let { postInvalidateDelayed(maxOf(1L, it - now)) }
    }

    private fun screen(): PillPainter.Screen {
        val display = resources.displayMetrics
        val w = (width.takeIf { it > 0 } ?: display.widthPixels) / density
        val h = (height.takeIf { it > 0 } ?: display.heightPixels) / density
        val insets = rootWindowInsets?.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
        return PillPainter.Screen.of(w, h, (insets?.left ?: 0) / density, (insets?.top ?: 0) / density,
            (insets?.right ?: 0) / density, (insets?.bottom ?: 0) / density)
    }
}
