package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.bridge.PairingPayload

internal object ConsentCopy {
    /**
     * Every pairing is with a nearby terminal: over the cable or on the same Wi-Fi. Kept with the pairing, so it stays
     * English; [ShellCopy.agent] says it on screen.
     */
    const val agentLabel = "Nearby terminal"

    val whatWillRun: String get() = words(R.string.consent_what_will_run_text)

    val task: String get() = words(R.string.consent_task_text)

    /** The Wi-Fi wording names the address so the person can check it against the terminal. */
    fun taskFor(purpose: String = "", dial: String = ""): String {
        if (purpose == PairingPayload.LAN) {
            PairingPayload.lanHost(dial)?.let { return words(R.string.consent_task_wifi, it) }
        }
        return task
    }

    val pairFailed: String get() = words(R.string.consent_pair_failed)

    val reconnecting: String get() = words(R.string.consent_reconnecting)

    /** A Wi-Fi binding that keeps failing has usually lost its address. A fresh code carries the new one. */
    fun reconnectingText(unreachable: Boolean): String = if (unreachable) pairFailed else reconnecting

    /** The line under the pairing facts. A failed Wi-Fi attempt replaces "Pairing request sent." */
    fun pairingStatus(status: String, failed: Boolean): String = if (failed) pairFailed else status

    val allowedPackages: String get() = words(R.string.consent_allowed_packages_text)

    val duration: String get() = words(R.string.consent_duration_text)

    val restrictedSettings: String get() = words(R.string.consent_restricted_settings)

    // The pairing page and the review of a scanned code. A hero's accent words are between asterisks.
    val HERO_PAIR: String get() = words(R.string.consent_hero_pair)
    val CODE_SCANNED: String get() = words(R.string.consent_code_scanned)
    val WHAT_WILL_RUN: String get() = words(R.string.consent_what_will_run)
    val TASK: String get() = words(R.string.consent_task)
    val ALLOWED_PACKAGES: String get() = words(R.string.consent_allowed_packages)
    val DURATION: String get() = words(R.string.consent_duration)
    val SCAN: String get() = words(R.string.consent_scan)
    val SCAN_FRESH: String get() = words(R.string.consent_scan_fresh)
    val ACCESSIBILITY: String get() = words(R.string.common_accessibility)
    val OVERVIEW: String get() = words(R.string.consent_overview)
    val EXPIRED: String get() = words(R.string.consent_expired)
    val EXPIRED_SCAN_FRESH: String get() = words(R.string.consent_expired_scan_fresh)
    val ENABLE_FIRST: String get() = words(R.string.consent_enable_first)
    val SENT: String get() = words(R.string.consent_sent)
    val ALLOW: String get() = words(R.string.consent_allow)
    val CANCEL: String get() = words(R.string.common_cancel)

    fun reviewHero(agent: String): String = words(R.string.consent_hero_review, agent)

    fun expiresIn(seconds: Long): String = words(R.string.consent_expires_in, seconds / 60, seconds % 60)

    // The agent stopped.
    val STOPPED_TITLE: String get() = words(R.string.consent_stopped_title)
    val STOPPED_BODY: String get() = words(R.string.consent_stopped_body)
    val STOPS_ON_ITS_OWN: String get() = words(R.string.consent_stops_on_its_own)
    val STOPS_PROTECTION: String get() = words(R.string.consent_stops_protection)
    val STOPS_LOCKED: String get() = words(R.string.consent_stops_locked)
    val STOPS_LOST: String get() = words(R.string.consent_stops_lost)
    val STOPS_INSTRUCTIONS: String get() = words(R.string.consent_stops_instructions)
    val PAIR_AGAIN: String get() = words(R.string.consent_pair_again)
    val DONE: String get() = words(R.string.consent_done)

    // The scanner.
    val HERO_SCAN: String get() = words(R.string.consent_hero_scan)
    val SCAN_BODY: String get() = words(R.string.consent_scan_body)
    val CAMERA_FAILED: String get() = words(R.string.consent_camera_failed)
    val CAMERA_UNREADABLE: String get() = words(R.string.consent_camera_unreadable)
    val CODE_INVALID: String get() = words(R.string.consent_code_invalid)
    val ALLOW_CAMERA: String get() = words(R.string.consent_allow_camera)
    val CAMERA_SETTINGS: String get() = words(R.string.consent_camera_settings)
    val IN_TERMINAL: String get() = words(R.string.consent_in_terminal)

    /** What to type in the terminal: a command, so the same in every language. */
    const val PAIR_COMMAND = "fsb-mcp-server pair --phone"
    val OR_ASK: String get() = words(R.string.consent_or_ask)
    val CODE_LASTS: String get() = words(R.string.consent_code_lasts)
}
