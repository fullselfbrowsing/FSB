package com.fullselfbrowsing.phone.act

interface GestureSink {
    fun click()
    fun longClick()
    fun tapCentre()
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
    /** Brings the armed ref into view. */
    fun showOnScreen() = Unit
    fun globalBack()
    fun cancelInFlight()
    fun stroke(x: Int, y: Int, durationMs: Long) = Unit
    fun drag(startX: Int, startY: Int, endX: Int, endY: Int) = Unit
    fun scrollAt(x: Int, y: Int, deltaX: Int, deltaY: Int) = Unit
    fun continueStroke(steps: Int) = Unit
    fun home() = Unit
    fun launch(packageName: String) = Unit
    fun openUrl(url: String) = Unit
    fun dragRefs(source: String, target: String) = Unit
    fun arm(ref: String?, x: Int = 0, y: Int = 0) = Unit
    fun armDrag(startX: Int, startY: Int, endX: Int, endY: Int, steps: Int) = Unit
    fun key(name: String): Boolean = true
    fun performed(): Boolean = true
}
