package com.fullselfbrowsing.phone.shell

/**
 * The three screens the app's shell shows (D-18): the stop screen, the onboarding, and the control panel, which is the
 * home screen once the onboarding is behind the phone.
 */
internal enum class ShellScreen { Stopped, Onboarding, Panel }

/**
 * Which screen the shell shows (D-18, Pattern 9), in this order:
 * - an onboarding that was [opened], from an entry point or held open on a first run, shows until it closes, over a
 *   stop reason too, as a code under review once did;
 * - a stop reason shows Stopped;
 * - a phone that is [onboarded], which the shell passes as onboarded or bound, shows the control panel, and so does a
 *   request for the panel, so its Safeguard tab opens without a pairing;
 * - anything else, a first run until Done or Skip, shows the onboarding (D-02).
 */
internal fun shellScreen(stopped: Boolean, onboarded: Boolean, opened: Boolean, panelRequested: Boolean): ShellScreen = when {
    opened -> ShellScreen.Onboarding
    stopped -> ShellScreen.Stopped
    onboarded || panelRequested -> ShellScreen.Panel
    else -> ShellScreen.Onboarding
}

/**
 * Whether the control panel has an Unpair it has not taken in yet (D-02): [unpairs] is `HandsetState.unpairs`, and
 * [seen] the last count the panel took in. A count above it is a new Unpair, from Settings or from the computer while
 * the phone is connected (review VG-01), so the panel returns to Overview from any tab, and never opens the onboarding.
 * A computer that forgets a phone that is not connected moves no count: that phone goes on failing to reconnect until
 * it is unpaired on the phone. A count no higher, as when a new process starts the count again from zero, is taken in
 * without moving the panel.
 */
internal fun unpairedSince(unpairs: Long, seen: Long): Boolean = unpairs > seen

/**
 * The status in the control panel's header. A binding that is reconnecting is still bound. A stored binding with
 * time left while FSB is off in Accessibility reads "FSB off", not "Not paired" (review IN-01). A dropped binding
 * that waits for the owner, with Reconnect automatically off, reads "Disconnected", since nothing retries. One that is
 * dialled on and on reads "Away" once the phone is [away] from its terminal, as the notification says it too.
 */
internal fun overviewStatus(bound: Boolean, reconnecting: Boolean, paused: Boolean, pairedButOff: Boolean = false,
    waiting: Boolean = false, away: Boolean = false): String = when {
    !bound -> if (pairedButOff) "FSB off" else "Not paired"
    reconnecting && waiting -> "Disconnected"
    reconnecting -> if (away) "Away" else "Reconnecting"
    paused -> "Paused"
    else -> "Bound"
}
