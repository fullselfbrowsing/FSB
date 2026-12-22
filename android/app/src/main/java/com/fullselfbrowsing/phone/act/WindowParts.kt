package com.fullselfbrowsing.phone.act

import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.project.Bounds

/**
 * One window of a picture taken behind the privacy screen (quick task 261222-me6): its [id], where its content is on the
 * screen, what [type] of window it is and whose, and whether a picture without it would be wrong. [layer] is its place in
 * the stack.
 */
internal data class WindowPart(val id: Int, val layer: Int, val frame: Bounds, val type: Int, val app: String) {
    val needed: Boolean get() = WindowParts.needed(type)
}

/**
 * The windows a picture behind the cover is put together from, read when it is taken, and the screen it is a picture of.
 * [under] is what may stand behind them, lowest first, asked for only when they leave a hole.
 */
internal class Behind(val screen: () -> Bounds?, val parts: () -> List<WindowPart>, val under: () -> List<WindowPart>)

/**
 * The app windows seen lately. Android lists no window behind a menu or a dialog, though it still shows it, so the page
 * under one is remembered from before it opened.
 */
internal class WindowTrail {
    private var seen = emptyList<WindowPart>()

    /** The app windows listed now, in any order. A window that is back in front takes the ones over it off the trail. */
    @Synchronized
    fun note(listed: List<WindowPart>) {
        val front = listed.sortedBy { it.layer }
        val lowest = front.firstOrNull() ?: return
        val before = seen.takeWhile { it.id != lowest.id }.filter { old -> front.none { it.id == old.id } }
        seen = (before + front).takeLast(MOST)
    }

    /** What was in front before the windows listed last, lowest first. */
    @Synchronized
    fun under(listed: List<WindowPart>): List<WindowPart> = seen.filter { old -> listed.none { it.id == old.id } }

    private companion object {
        const val MOST = 5
    }
}

/** Which windows make up the screen, and where each one's picture goes on it. Pure. */
internal object WindowParts {
    /**
     * The picture of a window belongs on it unless it is an overlay of an accessibility service, FSB's cover among them.
     * An app and the keyboard are [needed][WindowPart.needed]; the system bars and the shade are drawn when they can be.
     */
    fun drawn(type: Int): Boolean = type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY &&
        type != AccessibilityWindowInfo.TYPE_MAGNIFICATION_OVERLAY

    fun needed(type: Int): Boolean = type == AccessibilityWindowInfo.TYPE_APPLICATION || type == AccessibilityWindowInfo.TYPE_INPUT_METHOD

    /**
     * Whether a picture lets what is behind it through: a menu, a dialog, or a sheet on a clear window. [alpha] is read
     * in a few places, away from the edges, where the system bars are.
     */
    fun open(width: Int, height: Int, alpha: (x: Int, y: Int) -> Int): Boolean =
        (1..LOOKS).any { down -> (1..LOOKS).any { across -> alpha(width * across / (LOOKS + 1), height * down / (LOOKS + 1)) < 0xff } }

    /**
     * Where a picture of [width] by [height] goes for a window whose content is at [frame]. Android's picture of a window
     * with a shadow, such as a dialog, is wider by the same room on all four sides, so it is centred. Any other size is
     * an app the phone draws scaled, and it is scaled to its frame.
     */
    fun place(width: Int, height: Int, frame: Bounds): Bounds {
        val wider = width - (frame.right - frame.left)
        val higher = height - (frame.bottom - frame.top)
        if (wider < 0 || wider != higher) return frame
        val left = frame.left - wider / 2
        val top = frame.top - higher / 2
        return Bounds(left, top, left + width, top + height)
    }

    private const val LOOKS = 9
}
