package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R

internal object ConsentCopy {
    /**
     * Every pairing is with a nearby terminal: over the cable or on the same Wi-Fi. Kept with the pairing, so it stays
     * English; [ShellCopy.agent] says it on screen.
     */
    const val agentLabel = "Nearby terminal"

    /** A Wi-Fi binding that keeps failing has usually lost the computer's address. A fresh code carries the new one. */
    val pairFailed: String get() = words(R.string.consent_pair_failed)

    // The Overview's tab name and its scan buttons, and the Allow step's words, which OnboardingCopy reuses.
    val SCAN: String get() = words(R.string.consent_scan)
    val SCAN_FRESH: String get() = words(R.string.consent_scan_fresh)
    val OVERVIEW: String get() = words(R.string.consent_overview)
    val SENT: String get() = words(R.string.consent_sent)
    val ALLOW: String get() = words(R.string.consent_allow)

    fun expiresIn(seconds: Long): String = words(R.string.consent_expires_in, seconds / 60, seconds % 60)

    // The Stopped screen. Its title is also the stopped notification's when the agent stops by itself.
    val STOPPED_TITLE: String get() = words(R.string.consent_stopped_title)
    val STOPPED_BODY: String get() = words(R.string.consent_stopped_body)
    val STOPS_ON_ITS_OWN: String get() = words(R.string.consent_stops_on_its_own)
    val STOPS_PROTECTION: String get() = words(R.string.consent_stops_protection)
    val STOPS_LOCKED: String get() = words(R.string.consent_stops_locked)
    val STOPS_LOST: String get() = words(R.string.consent_stops_lost)
    val STOPS_INSTRUCTIONS: String get() = words(R.string.consent_stops_instructions)
    val PAIR_AGAIN: String get() = words(R.string.consent_pair_again)
    val DONE: String get() = words(R.string.consent_done)

    // The camera. The vault's card scan reads all three, and the onboarding's Pair step reuses the first two.
    val CAMERA_FAILED: String get() = words(R.string.consent_camera_failed)
    val ALLOW_CAMERA: String get() = words(R.string.consent_allow_camera)
    val CAMERA_SETTINGS: String get() = words(R.string.consent_camera_settings)
}
