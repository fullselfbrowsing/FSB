package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.bridge.PairingPayload

object ConsentCopy {
    /** Every pairing is with a nearby terminal: over the cable or on the same Wi-Fi. */
    const val agentLabel = "Nearby terminal"

    const val whatWillRun = "An accessibility service a coding agent drives."

    const val task = "A nearby coding agent over stdio."

    /** The Wi-Fi wording names the address so the person can check it against the terminal. */
    fun taskFor(purpose: String = "", dial: String = ""): String {
        if (purpose == PairingPayload.LAN) {
            PairingPayload.lanHost(dial)?.let { return "A nearby coding agent over Wi-Fi at $it." }
        }
        return task
    }

    const val pairFailed = "Could not reach the computer on this Wi-Fi. Scan a fresh code."

    const val reconnecting = "The phone is reconnecting to the paired terminal."

    /** A Wi-Fi binding that keeps failing has usually lost its address. A fresh code carries the new one. */
    fun reconnectingText(unreachable: Boolean): String = if (unreachable) pairFailed else reconnecting

    /** The line under the pairing facts. A failed Wi-Fi attempt replaces "Pairing request sent." */
    fun pairingStatus(status: String, failed: Boolean): String = if (failed) pairFailed else status

    const val allowedPackages =
        "Apps set to Auto under Rules, which is every app but authenticator apps until you change it. Nothing else is " +
            "kept from the agent until you set an app, or the default, to Off or Ask."

    const val duration = "The binding lasts 60 days or until revoke."

    const val restrictedSettings =
        "Open App info and tap Allow restricted settings. That tap is still required."
}
