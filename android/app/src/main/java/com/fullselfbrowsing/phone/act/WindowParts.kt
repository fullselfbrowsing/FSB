package com.fullselfbrowsing.phone.act

import android.os.Build
import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.project.Bounds

/**
 * One window of a picture taken under FSB's overlay (quick task 261222-me6): its [id], where its content is on the
 * screen, what [type] of window it is and whose, and whether a picture without it would be wrong. [layer] is its place in
 * the stack.
 */
internal data class WindowPart(val id: Int, val layer: Int, val frame: Bounds, val type: Int, val app: String) {
    val needed: Boolean get() = WindowParts.needed(type)
}

/** How a picture of the screen is taken without FSB's own overlay in it (quick task 261224-3ps). */
internal enum class PictureWay {
    /** Android's screenshot, with what is up of the overlay cleared for it. The owner sees that as a blink. */
    SCREEN,

    /** From the windows under the overlay, which stays as it is. */
    WINDOWS,

    /** From the windows under the privacy screen, which nothing may clear: what cannot be taken that way is not taken. */
    COVERED,
}

/**
 * The windows a picture under FSB's overlay is put together from, read when it is taken, and the screen it is a picture
 * of. [under] is what may stand behind them, lowest first, asked for only when they leave a hole. [cover] is true when
 * the overlay is the privacy screen.
 */
internal class Behind(
    val cover: Boolean,
    val screen: () -> Bounds?,
    val parts: () -> List<WindowPart>,
    val under: () -> List<WindowPart>,
)

/** What came back for one window: its [picture], or that it is [secure], or neither when it could not be taken. */
internal class Taken<out P>(val picture: P?, val secure: Boolean = false)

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
     * How the next picture is taken. [covering] is the privacy screen, [line] the touch-to-lock layer with or without
     * it, and [inView] the pill, the glow or a highlight. [kept] is a screenshot the agent wants FSB's overlays in. A
     * single window can be pictured from Android 14 on.
     */
    fun way(sdk: Int, covering: Boolean, line: Boolean, inView: Boolean, kept: Boolean = false): PictureWay = when {
        covering -> PictureWay.COVERED
        kept || sdk < Build.VERSION_CODES.UPSIDE_DOWN_CAKE -> PictureWay.SCREEN
        line || inView -> PictureWay.WINDOWS
        else -> PictureWay.SCREEN
    }

    /**
     * Whether what came back for [parts] is the screen: an app or the keyboard that could not be taken leaves it wrong.
     * A secure one is black in its place, as in Android's own screenshot. Under the [cover] it means no picture.
     */
    fun whole(parts: List<WindowPart>, taken: List<Taken<*>>, cover: Boolean): Boolean =
        parts.zip(taken).all { (part, it) -> !part.needed || it.picture != null || (it.secure && !cover) }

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
