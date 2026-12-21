package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.bridge.PairingPayload
import java.util.Locale

internal object ConsentCopy {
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
        "Apps set to Auto under Safeguard, which is every app but authenticator apps until you change it. Nothing else is " +
            "kept from the agent until you set an app, or the default, to Off or Ask."

    const val duration = "The binding lasts 60 days or until revoke."

    const val restrictedSettings =
        "Open App info and tap Allow restricted settings. That tap is still required."

    // The pairing page and the review of a scanned code. A hero's accent words are between asterisks.
    const val HERO_PAIR = "Give your agent a real *phone.*"
    const val HERO_REVIEW = "Pair with *%1\$s*"
    const val CODE_SCANNED = "Code scanned"
    const val WHAT_WILL_RUN = "What will run"
    const val TASK = "Task"
    const val ALLOWED_PACKAGES = "Allowed packages"
    const val DURATION = "Duration"
    const val SCAN = "Scan pairing QR"
    const val SCAN_FRESH = "Scan a fresh code"
    const val ACCESSIBILITY = "Accessibility settings"
    const val OVERVIEW = "Overview"
    const val EXPIRED = "This pairing code expired."
    const val EXPIRED_SCAN_FRESH = "This pairing code expired. Scan a fresh code."
    const val ENABLE_FIRST = "Enable Full Self Browsing in Accessibility before the code expires."
    const val SENT = "Pairing request sent."
    const val ALLOW = "Allow pairing"
    const val CANCEL = "Cancel"

    fun reviewHero(agent: String): String = String.format(HERO_REVIEW, agent)

    fun expiresIn(seconds: Long): String = String.format(Locale.ROOT, EXPIRES_IN, seconds / 60, seconds % 60)

    private const val EXPIRES_IN = "Code expires in %1\$d:%2\$02d"

    // The agent stopped.
    const val STOPPED_TITLE = "Agent stopped"
    const val STOPPED_BODY = "Control is back with you. Pair again when you want the agent back."
    const val STOPS_ON_ITS_OWN = "FSB also stops on its own when"
    const val STOPS_PROTECTION = "Advanced Protection is on"
    const val STOPS_LOCKED = "the phone is locked"
    const val STOPS_LOST = "pairing is lost"
    const val STOPS_INSTRUCTIONS = "the screen holds instructions aimed at the agent"
    const val PAIR_AGAIN = "Pair again"
    const val DONE = "Done"

    // The scanner.
    const val HERO_SCAN = "Scan pairing *QR*"
    const val SCAN_BODY = "The camera reads the pairing code from your computer."
    const val CAMERA_FAILED = "Could not start the camera."
    const val CAMERA_UNREADABLE = "The scanner could not read the camera. Close this screen and try again."
    const val CODE_INVALID = "This pairing code is invalid or expired."
    const val ALLOW_CAMERA = "Allow camera"
    const val CAMERA_SETTINGS = "Open camera permission settings"
    const val IN_TERMINAL = "IN YOUR TERMINAL"

    /** What to type in the terminal: a command, so the same in every language. */
    const val PAIR_COMMAND = "fsb-mcp-server pair --phone"
    const val OR_ASK = "Or ask your agent to pair a phone."
    const val CODE_LASTS = "The code expires in about 60 seconds."
}
