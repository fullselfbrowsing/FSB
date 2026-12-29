package com.fullselfbrowsing.phone.project

import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.safety.EffectClassifier

/**
 * One window on screen as the access checks read it, from the window list the snapshot projector reads. [pkg] is
 * its root's package, or null when its tree cannot be read. [bounds] are on screen, or null when they cannot be
 * read. [overview] is true for the home app while it shows Recents, whose cards are pictures of other apps.
 */
data class ShownWindow(
    val pkg: String?,
    val type: Int,
    val layer: Int,
    val bounds: Bounds?,
    val overview: Boolean = false,
)

/** What a screenshot needs before it is encoded: these screen rectangles painted black, or no screenshot at all. */
sealed class CaptureMask {
    data class Paint(val rects: List<Bounds>) : CaptureMask() {
        operator fun plus(other: Paint): Paint = Paint((rects + other.rects).distinct())
    }

    data class Refuse(val code: String) : CaptureMask()

    companion object {
        val NONE = Paint(emptyList())
    }
}

/**
 * Quick task 261216-600, review CR-01: an Off or Ask app can be on screen without being the window in front,
 * in split screen, a pop-up window or picture in picture. Its pixels and its touches are checked by window here.
 * Pure: the service reads the windows, and these decide.
 */
object ShownWindows {
    /** A screenshot refused because a window's app cannot be read, or because Recents shows other apps' cards. */
    const val UNREADABLE = "capture_refused"

    /**
     * The screen rectangles a screenshot paints black: every window whose app answers non-null. A window whose
     * bounds cannot be read refuses the screenshot with its app's code. An application window whose app cannot be
     * read, and Recents, refuse it with [UNREADABLE]. An access code wins over [UNREADABLE].
     */
    fun mask(windows: List<ShownWindow>, answer: (String) -> String?): CaptureMask {
        val rects = ArrayList<Bounds>()
        var unreadable = false
        for (window in windows) {
            if (window.overview) unreadable = true
            val pkg = window.pkg
            if (pkg == null) {
                if (window.type == AccessibilityWindowInfo.TYPE_APPLICATION) unreadable = true
                continue
            }
            val code = answer(pkg) ?: continue
            val bounds = window.bounds?.takeIf { it.right > it.left && it.bottom > it.top }
                ?: return CaptureMask.Refuse(code)
            rects += bounds
        }
        return if (unreadable) CaptureMask.Refuse(UNREADABLE) else CaptureMask.Paint(rects.distinct())
    }

    /** The window a touch at ([x], [y]) reaches: the top one by layer that takes it ([takes]). */
    fun at(windows: List<ShownWindow>, x: Int, y: Int): ShownWindow? =
        windows.filter { takes(it.type, it.bounds, x, y) }.sortedByDescending { it.layer }.firstOrNull()

    /**
     * Whether a window of this [type] takes a touch at ([x], [y]) when none is over it. Accessibility overlays, FSB's pill
     * among them, are passed over, so the window under them is the one checked.
     */
    private fun takes(type: Int, bounds: Bounds?, x: Int, y: Int): Boolean =
        type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY && mayTake(type, bounds, x, y)

    /**
     * As [takes], for the words on what is pressed, where an overlay counts too: another app's can have a button of its own.
     * [bounds] are where the window takes touches, as the window list has them. Its root can be larger: a keyboard's is as
     * tall as the screen. The magnifier takes none.
     */
    fun mayTake(type: Int, bounds: Bounds?, x: Int, y: Int): Boolean =
        type != AccessibilityWindowInfo.TYPE_MAGNIFICATION_OVERLAY && bounds != null &&
            x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom

    /**
     * The gesture sink's backstop: whether a touch starting at ([x], [y]) must not be sent. It is refused when the
     * window there belongs to an app that answers non-null, and when it belongs to one of Android's two system screens
     * (EffectClassifier.systemScreen) other than [approvedScreen], the one screen the owner approved the action being
     * dispatched for. So a ref's fallback tap, a scroll's swipe, or a touch decided for another app never lands on the
     * permission screen or the package installer without the owner's approval, whether that screen is in front or not
     * (quick task 261216-pn4, review CR-01 and CR-02). A window that cannot be read ([unreadableAt]) is refused too,
     * since it may be either screen (the re-review's CR-01).
     */
    fun touchRefused(
        windows: List<ShownWindow>,
        x: Int,
        y: Int,
        answer: (String) -> String?,
        approvedScreen: String?,
    ): Boolean {
        if (unreadableAt(windows, x, y)) return true
        val pkg = at(windows, x, y)?.pkg ?: return false
        return answer(pkg) != null || (EffectClassifier.systemScreen(pkg) != null && pkg != approvedScreen)
    }

    /**
     * Whether a touch at ([x], [y]) would reach a window the phone cannot read: an application window whose tree is
     * not there yet, as a dialog's is right after it opens, or a screen whose windows could not be listed at all. That
     * window may be the permission screen, the package installer or an app that is not Auto, so no touch may start
     * there. A window whose root can be read is readable, even with nothing under it, as a game's or a canvas's may
     * be. A point outside every listed window, or on a system window such as the status bar, is not refused here.
     */
    fun unreadableAt(windows: List<ShownWindow>, x: Int, y: Int): Boolean {
        if (windows.isEmpty()) return true
        val window = at(windows, x, y) ?: return false
        return window.pkg == null && window.type == AccessibilityWindowInfo.TYPE_APPLICATION
    }

    /**
     * The windows once the one at ([x], [y]) can be read. [read] lists them again after each [pause], at most
     * [retries] times, while that window is unreadable ([unreadableAt]). [pause] answers false when it may not wait,
     * as on the main thread, and the last windows read are returned as they are. The service waits here as it does
     * for a window in front with no tree yet, so a dialog that has just opened is read before a touch is decided on
     * it (quick task 261216-pn4, the re-review's CR-01).
     */
    fun settled(read: () -> List<ShownWindow>, x: Int, y: Int, retries: Int, pause: () -> Boolean): List<ShownWindow> {
        var windows = read()
        var tries = 0
        while (unreadableAt(windows, x, y) && tries < retries && pause()) {
            windows = read()
            tries += 1
        }
        return windows
    }

    /** The first point that lands in a window whose app answers non-null, as that app and its code; null when none does. */
    fun refusalAt(windows: List<ShownWindow>, points: List<Pair<Int, Int>>, answer: (String) -> String?): Pair<String, String>? =
        points.firstNotNullOfOrNull { (x, y) ->
            at(windows, x, y)?.pkg?.let { pkg -> answer(pkg)?.let { code -> pkg to code } }
        }

    /**
     * [rects] in a picture of [width] x [height] taken of a screen of [screenWidth] x [screenHeight], rounded outward
     * and clipped to the picture. Null when either size is unknown, so nothing can be painted where it belongs.
     */
    fun pixels(rects: List<Bounds>, screenWidth: Int, screenHeight: Int, width: Int, height: Int): List<Bounds>? {
        if (rects.isEmpty()) return emptyList()
        if (screenWidth <= 0 || screenHeight <= 0 || width <= 0 || height <= 0) return null
        return rects.mapNotNull { rect ->
            val left = down(rect.left, width, screenWidth).coerceIn(0, width)
            val top = down(rect.top, height, screenHeight).coerceIn(0, height)
            val right = up(rect.right, width, screenWidth).coerceIn(0, width)
            val bottom = up(rect.bottom, height, screenHeight).coerceIn(0, height)
            Bounds(left, top, right, bottom).takeIf { right > left && bottom > top }
        }
    }

    /** value * to / from, rounded down, in whole numbers so a pixel edge is never lost to rounding. */
    private fun down(value: Int, to: Int, from: Int): Int =
        Math.floorDiv(value.toLong() * to, from.toLong()).coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong()).toInt()

    /** value * to / from, rounded up. */
    private fun up(value: Int, to: Int, from: Int): Int =
        (-Math.floorDiv(-value.toLong() * to, from.toLong())).coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong()).toInt()
}
