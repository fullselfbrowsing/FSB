package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.project.Bounds

interface GestureSink {
    fun click()
    fun longClick()
    fun tapCentre()
    /** A double tap on the armed ref, or at the armed point. The platform sink sends both taps as one gesture. */
    fun doubleTap() {
        tapCentre()
        tapCentre()
    }
    /** A double tap at a screen point. */
    fun doubleTapAt(x: Int, y: Int) = stroke(x, y, 40)
    fun setText(text: String): Boolean
    fun imeCommit(text: String)
    fun editorAction()
    fun enterKey()
    fun focus()
    fun setSelection(start: Int, end: Int)
    fun scroll(forward: Boolean)
    /** A scroll of [amount] pixels when it is above zero, else one page. */
    fun scrollBy(forward: Boolean, amount: Int) = scroll(forward)
    /** Scrolls until the container can move no further that way. */
    fun scrollToEdge(forward: Boolean) = scroll(forward)
    /** Brings the armed ref fully into view. */
    fun showOnScreen() = Unit
    fun globalBack()
    fun cancelInFlight()
    fun stroke(x: Int, y: Int, durationMs: Long) = Unit
    fun drag(startX: Int, startY: Int, endX: Int, endY: Int) = Unit
    fun scrollAt(x: Int, y: Int, deltaX: Int, deltaY: Int) = Unit
    fun continueStroke(steps: Int) = Unit
    fun home() = Unit
    fun launch(packageName: String) = Unit
    /** Opens a web address in the browser tab [tab] names ([WebTabs]). */
    fun openUrl(url: String, tab: String) = Unit
    fun dragRefs(source: String, target: String) = Unit
    fun arm(ref: String?, x: Int = 0, y: Int = 0) = Unit
    fun armDrag(startX: Int, startY: Int, endX: Int, endY: Int, steps: Int) = Unit
    fun key(name: String): Boolean = true
    fun performed(): Boolean = true
    /** Whether the last scroll found its list already at the end that way, so nothing was sent. */
    fun atEdge(): Boolean = false
    /** Whether the last gesture was taken by the platform and never confirmed. It may have run. */
    fun unconfirmed(): Boolean = false
    /** Whether the last action needed a gesture that a session FSB unlocked itself does not send. Nothing was sent. */
    fun blocked(): Boolean = false
    /**
     * The part of the screen a drag may use, when the last drag was given a point outside it, on an edge where Android
     * reads a system gesture. Nothing was sent. Null otherwise.
     */
    fun outside(): Bounds? = null
    /** What the last action did when it did less than it was asked, such as a long scroll cut short. */
    fun note(): String? = null
    /**
     * The one Android system screen (EffectClassifier.systemScreen) the action being dispatched may touch, because the
     * owner approved that very action on it or Bypass permissions let it through there, or null. The executor sets it
     * around that one dispatch only, and the platform sink refuses a touch in any other system-screen window (review
     * CR-02 of quick task 261216-pn4).
     */
    var approvedScreen: String?
        get() = null
        set(@Suppress("UNUSED_PARAMETER") value) = Unit
}
