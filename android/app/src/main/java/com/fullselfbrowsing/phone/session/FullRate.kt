package com.fullselfbrowsing.phone.session

import android.os.Build
import android.view.Display
import android.view.View

/**
 * The most frames a second the phone's display can show, for what FSB animates over it (quick task 261223-32z). Asking
 * for it is a wish: battery saver, and a display the owner set to a lower rate, still keep it lower.
 */
internal object FullRate {
    /** One mode of a display: its size, and its frames a second. */
    data class Mode(val width: Int, val height: Int, val rate: Float)

    /** The highest rate among [modes] of the size in use, so that asking for it never changes the resolution. 0 with none. */
    fun of(now: Mode, modes: List<Mode>): Float =
        modes.filter { it.width == now.width && it.height == now.height }.maxOfOrNull { it.rate } ?: 0f

    fun of(display: Display?): Float {
        fun mode(it: Display.Mode) = Mode(it.physicalWidth, it.physicalHeight, it.refreshRate)
        val now = display?.mode ?: return 0f
        return of(mode(now), display.supportedModes.map(::mode))
    }

    /** Asks Android 15 and later to show [view]'s frames at the full rate. On an older one its window asks. */
    fun ask(view: View) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return
        view.requestedFrameRate = of(view.display).takeIf { it > 0f } ?: View.REQUESTED_FRAME_RATE_CATEGORY_HIGH
    }

    /** Leaves the rate of [view]'s frames to Android again. */
    fun leave(view: View) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) view.requestedFrameRate = View.REQUESTED_FRAME_RATE_CATEGORY_DEFAULT
    }
}
