package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.KillSwitch

/**
 * The words around the tabs, and the app's words for the English values its state and its saved settings hold: a status,
 * a tab, a theme, why the agent stopped. Those values are keys. They stay English wherever they are kept or compared, so
 * a language chosen later reads them too.
 */
internal object ShellCopy {
    val UNSAVED: String get() = words(R.string.shell_unsaved)
    val DISCARD: String get() = words(R.string.shell_discard)
    val SAVE: String get() = words(R.string.vault_save)
    val SAVED: String get() = words(R.string.shell_saved)

    /** A tab's label. */
    fun tab(name: String): String = when (name) {
        "Overview" -> ConsentCopy.OVERVIEW
        "Sessions" -> words(R.string.shell_tab_sessions)
        "Safeguard" -> words(R.string.shell_tab_safeguard)
        "Vault" -> VaultCopy.TITLE
        "Settings" -> words(R.string.shell_tab_settings)
        else -> name
    }

    /** The header's status, from [overviewStatus] or from the page that sets its own. */
    fun status(status: String): String = when (status) {
        "Bound" -> words(R.string.status_bound)
        "Paused" -> words(R.string.status_paused)
        "Reconnecting" -> words(R.string.status_reconnecting)
        "Disconnected" -> words(R.string.status_disconnected)
        "Not paired" -> words(R.string.status_not_paired)
        "FSB off" -> words(R.string.status_fsb_off)
        "Stopped" -> words(R.string.status_stopped)
        "Review pairing" -> words(R.string.status_review)
        else -> status
    }

    fun theme(name: String): String = when (name) {
        "System" -> words(R.string.settings_theme_system)
        "Dark" -> words(R.string.settings_theme_dark)
        "Light" -> words(R.string.settings_theme_light)
        else -> name
    }

    /** The paired agent. A pairing keeps [ConsentCopy.agentLabel]; a name of any other kind is shown as it is. */
    fun agent(label: String): String = if (label == ConsentCopy.agentLabel) words(R.string.common_nearby_terminal) else label

    /** Why the agent stopped, as `HandsetState.stopped` keeps it. */
    fun stopReason(reason: String): String = when (reason) {
        KillSwitch.BY_OWNER -> words(R.string.consent_stop_owner)
        KillSwitch.LOCKED -> words(R.string.consent_stop_locked)
        KillSwitch.PROTECTION -> words(R.string.consent_stop_protection)
        KillSwitch.PROTECTION_UNKNOWN -> words(R.string.consent_stop_protection_unknown)
        KillSwitch.LOST -> words(R.string.consent_stop_lost)
        KillSwitch.INSTRUCTIONS -> words(R.string.consent_stop_instructions)
        KillSwitch.UNVERIFIED -> words(R.string.consent_stop_unverified)
        else -> reason
    }

    /** The message as the agent stops by itself. */
    fun stoppedBecause(reason: String): String = words(R.string.consent_stopped_because, stopReason(reason))
}
