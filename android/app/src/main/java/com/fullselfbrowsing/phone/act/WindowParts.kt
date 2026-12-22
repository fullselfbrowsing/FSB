package com.fullselfbrowsing.phone.act

import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.project.Bounds

/**
 * One window of a picture taken behind the privacy screen (quick task 261222-me6): its [id], where its content is on the
 * screen, and whether a picture without it would be wrong. [layer] is its place in the stack.
 */
internal data class WindowPart(val id: Int, val layer: Int, val frame: Bounds, val needed: Boolean)

/** The windows a picture behind the cover is put together from, read when it is taken, and the screen it is a picture of. */
internal class Behind(val screen: () -> Bounds?, val parts: () -> List<WindowPart>)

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
}
