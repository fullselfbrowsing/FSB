package com.fullselfbrowsing.phone.shell

/** The four screens the app's shell shows. The control panel is the home screen whenever the phone is bound. */
internal enum class ShellScreen { Stopped, Review, Panel, Pairing }

/**
 * Which screen the shell shows. A stop reason shows Stopped, unless a scanned QR is under review. A QR under review
 * shows Review. Otherwise a bound phone, or a request for the panel, shows the control panel, so its Safeguard tab opens
 * without a pairing. Anything else shows the pairing page.
 */
internal fun shellScreen(stopped: Boolean, qrUnderReview: Boolean, bound: Boolean, panelRequested: Boolean): ShellScreen = when {
    stopped && !qrUnderReview -> ShellScreen.Stopped
    qrUnderReview -> ShellScreen.Review
    bound || panelRequested -> ShellScreen.Panel
    else -> ShellScreen.Pairing
}

/**
 * Whether the shell holds the control panel open for an unbound phone ([panel], the `panelRequested` of
 * [shellScreen]), and the last count of Unpairs it has taken in ([unpairsSeen]). ConsentActivity's `Shell()` runs
 * its three effects through these, in the order it declares them: a Safeguard request, a change of binding, then a new
 * Unpair count (answer 12, amendment 16).
 */
internal data class PanelHold(val panel: Boolean, val unpairsSeen: Long) {
    /** A request to open the Safeguard tab opens the panel, bound or not. */
    fun onRulesRequest(requests: Int): PanelHold = if (requests > 0) copy(panel = true) else this

    /**
     * A bound phone shows the panel anyway, so a panel opened before pairing is let go once the phone binds, and
     * losing the binding then lands on the pairing page.
     */
    fun onBound(bound: Boolean): PanelHold = if (bound) copy(panel = false) else this

    /**
     * Each Unpair lets go of the panel, even after a Safeguard request opened it while bound, and with FSB off in
     * Accessibility, where the phone was never bound. The count is taken in every time, so a count no higher than
     * the last one seen, as when a new process starts it again from zero, is taken in without routing.
     */
    fun onUnpairs(unpairs: Long): PanelHold = PanelHold(panel && unpairs <= unpairsSeen, unpairs)
}

/**
 * Whether Back stays in the app: it cancels a QR under review, and it returns from the panel to the pairing page
 * only while the phone is not bound. With the phone bound, the panel is the home screen, and Back leaves the app.
 */
internal fun backReturns(qrUnderReview: Boolean, panelRequested: Boolean, bound: Boolean): Boolean =
    qrUnderReview || (panelRequested && !bound)

/**
 * The status in the control panel's header. A binding that is reconnecting is still bound. A stored binding with
 * time left while FSB is off in Accessibility reads "FSB off", not "Not paired" (review IN-01). A dropped binding
 * that waits for the owner, with Reconnect automatically off, reads "Disconnected", since nothing retries.
 */
internal fun overviewStatus(bound: Boolean, reconnecting: Boolean, paused: Boolean, pairedButOff: Boolean = false,
    waiting: Boolean = false): String = when {
    !bound -> if (pairedButOff) "FSB off" else "Not paired"
    reconnecting -> if (waiting) "Disconnected" else "Reconnecting"
    paused -> "Paused"
    else -> "Bound"
}
