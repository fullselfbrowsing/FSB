package com.fullselfbrowsing.phone.shell

/** The four screens the app's shell shows. The control panel is the home screen whenever the phone is bound. */
internal enum class ShellScreen { Stopped, Review, Panel, Pairing }

/**
 * Which screen the shell shows. A stop reason shows Stopped, unless a scanned QR is under review. A QR under review
 * shows Review. Otherwise a bound phone, or a request for the panel, shows the control panel, so its Rules tab opens
 * without a pairing. Anything else shows the pairing page.
 */
internal fun shellScreen(stopped: Boolean, qrUnderReview: Boolean, bound: Boolean, panelRequested: Boolean): ShellScreen = when {
    stopped && !qrUnderReview -> ShellScreen.Stopped
    qrUnderReview -> ShellScreen.Review
    bound || panelRequested -> ShellScreen.Panel
    else -> ShellScreen.Pairing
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
