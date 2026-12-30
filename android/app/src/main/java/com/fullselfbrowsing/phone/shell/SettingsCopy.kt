package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.fullselfbrowsing.phone.indicator.PillPosition
import com.fullselfbrowsing.phone.voice.ListenTo
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/** How the terminal names a phone (`mcp/src/browser-routing.ts`): `android-` and the device id's start. */
private const val PHONE_KEY_PREFIX = "android-"

/** The terminal's name for a phone whose device id is missing, too long, or too short to tell two phones apart. */
private const val PHONE_KEY_LEGACY = "android-legacy"

/** The server's INSTALL_ID_MIN_LENGTH, and the first of its key lengths. */
private const val PHONE_KEY_ID_LENGTH = 8

/** The longest device id the server keys a phone by. */
private const val PHONE_KEY_MAX_ID = 128

/**
 * The Settings tab's words: page titles, headings, labels, hints, confirms and toasts. Short, sentence case, no emoji.
 * FSB's control-panel wording where FSB has the same setting, phone wording otherwise. Each confirm says what is
 * deleted and what stays.
 */
internal object SettingsCopy {
    val APPEARANCE: String get() = words(R.string.settings_appearance)
    val SESSIONS: String get() = words(R.string.common_session_replay)
    val AGENT: String get() = words(R.string.settings_agent)

    // Phase 13: the pages the home's lists open, and what every sub-page's header says.
    val PRIVACY_DATA: String get() = words(R.string.settings_privacy_data)
    val DEVELOPER: String get() = words(R.string.settings_developer)

    /** The page's title. [LEGAL] stays "Legal posture", the outside link on it. */
    val LEGAL_TITLE: String get() = words(R.string.settings_legal_title)

    /** Developer's value on the home's list while debug mode is on. */
    val ON: String get() = words(R.string.settings_on)

    /** A sub-page's Back, as TalkBack names it. */
    val BACK: String get() = words(R.string.settings_back)

    /** The menus' dismiss action, as TalkBack names it. */
    val CLOSE_MENU: String get() = words(R.string.settings_close_menu)

    // Appearance: the labels the tab had before.
    val THEME: String get() = words(R.string.settings_theme)
    val LANGUAGE: String get() = words(R.string.settings_language)

    /** The choice of the phone's own language. */
    val SAME_AS_PHONE: String get() = words(R.string.settings_language_phone)

    /** The Language page's heading over the 15 languages. */
    val ALL_LANGUAGES: String get() = words(R.string.settings_all_languages)
    val PILL: String get() = words(R.string.settings_pill)
    val PILL_HINT: String get() = words(R.string.settings_pill_hint)
    val HIGHLIGHTS: String get() = words(R.string.settings_highlights)
    val RIPPLES: String get() = words(R.string.settings_ripples)

    fun edge(position: PillPosition): String =
        words(if (position.top) R.string.settings_pill_top else R.string.settings_pill_bottom)

    // Connection.
    val PAIRED_OVER: String get() = words(R.string.settings_paired_over)
    val ADDRESS: String get() = words(R.string.settings_address)
    val BINDING_EXPIRES: String get() = words(R.string.settings_binding_expires)
    val NO_PAIRING: String get() = words(R.string.settings_no_pairing)
    val USB: String get() = words(R.string.settings_usb)
    val WIFI: String get() = words(R.string.settings_wifi)
    val RECONNECT: String get() = words(R.string.settings_reconnect)
    val RECONNECT_HINT: String get() = words(R.string.settings_reconnect_hint)
    val UNPAIR: String get() = words(R.string.settings_unpair)
    val UNPAIR_TITLE: String get() = words(R.string.settings_unpair_title)
    val UNPAIR_CONFIRM: String get() = words(R.string.settings_unpair_confirm)
    val UNPAIRED: String get() = words(R.string.settings_unpaired)

    /** The home card's title and the Nearby terminal page's title. */
    val NEARBY_TERMINAL: String get() = words(R.string.common_nearby_terminal)
    val ROUND_TRIP: String get() = words(R.string.settings_round_trip)
    val THIS_PHONE: String get() = words(R.string.settings_this_phone)

    /** In place of the round trip while the phone reconnects. */
    val NO_ANSWER: String get() = words(R.string.settings_no_answer)

    /** The home card's title while no pairing is stored. */
    val NO_TERMINAL: String get() = words(R.string.settings_no_terminal)

    /** A round trip, already a whole number of ms. Negative and oversized values are held to what an Int shows. */
    fun ms(ms: Long): String = words(R.string.settings_ms, ms.coerceIn(0L, Int.MAX_VALUE.toLong()).toInt())

    /**
     * The home card's second line: the address the phone dials, then how ("192.168.1.24:7227 · Wi-Fi"). One function
     * rather than a pair: the address is kept left to right inside words that read right to left ([leftToRight]), so
     * this line is right as TalkBack reads it and as plain text. A caller that sets the address in monospace finds
     * `leftToRight(address(dial))` in this line and styles that range.
     */
    fun linkOver(dial: String?): String = words(R.string.settings_link_over, leftToRight(address(dial)), transport(dial))

    /** A row's visible lines as one TalkBack name, joined as the language lists things. */
    fun joined(parts: List<String>): String = parts.joinToString(words(R.string.common_list_comma))

    private val UNPAIR_DISCONNECTS: String get() = words(R.string.settings_unpair_disconnects)
    private val UNPAIR_NOT_CONNECTED: String get() = words(R.string.settings_unpair_not_connected)
    private val UNPAIR_FSB_ON: String get() = words(R.string.settings_unpair_fsb_on)
    private val UNPAIR_FSB_OFF: String get() = words(R.string.settings_unpair_fsb_off)
    private val UNPAIR_KEEPS: String get() = words(R.string.settings_unpair_keeps)
    private val UNPAIR_AGAIN: String get() = words(R.string.settings_unpair_again)
    private val UNPAIR_AGAIN_FSB_OFF: String get() = words(R.string.settings_unpair_again_fsb_off)

    /**
     * The Unpair confirm, for the case it is in (D-04, review B-WR-03). Only with FSB on in Accessibility
     * ([serviceOn]) and the phone [bound] is there a connection to close; with FSB off, Unpair works on the stored
     * pairing alone, and FSB stays off. Every case names the terminal's forget command with the name the terminal
     * lists this phone under, since the terminal keeps the binding until it is told to forget it (answer 4).
     */
    fun unpairBody(name: String, serviceOn: Boolean, bound: Boolean): String = sentences(
        if (serviceOn && bound) UNPAIR_DISCONNECTS else UNPAIR_NOT_CONNECTED,
        if (serviceOn) UNPAIR_FSB_ON else UNPAIR_FSB_OFF,
        UNPAIR_KEEPS,
        if (serviceOn) UNPAIR_AGAIN else UNPAIR_AGAIN_FSB_OFF,
        words(R.string.settings_terminal_lists, name),
    )

    // Session replay.
    val RECORD: String get() = words(R.string.settings_record)

    /** The Session replay page's heading over Detail, Keep recordings for and Storage limit. */
    val RECORDINGS: String get() = words(R.string.settings_recordings)
    val DETAIL: String get() = words(R.string.settings_detail)
    val KEEP: String get() = words(R.string.settings_keep)
    val KEEP_HINT: String get() = words(R.string.settings_keep_hint)
    val STORAGE: String get() = words(R.string.settings_storage)

    val STORAGE_HINT: String get() = words(R.string.settings_storage_hint)
    val DELETE_ALL: String get() = words(R.string.settings_delete_all)
    val DELETE_ALL_TITLE: String get() = words(R.string.settings_delete_all_title)
    val DELETE_ALL_BODY: String get() = words(R.string.settings_delete_all_body)
    val DELETE_ALL_CONFIRM: String get() = words(R.string.settings_delete_all_confirm)
    val NOTHING_TO_DELETE: String get() = words(R.string.settings_nothing_to_delete)
    val DELETE_FAILED: String get() = words(R.string.settings_delete_failed)
    val CLEAR_MEMORY: String get() = words(R.string.settings_clear_memory)
    val CLEAR_MEMORY_TITLE: String get() = words(R.string.settings_clear_memory_title)
    val CLEAR_MEMORY_BODY: String get() = words(R.string.settings_clear_memory_body)
    val CLEAR_MEMORY_CONFIRM: String get() = words(R.string.settings_clear_memory_confirm)
    val MEMORY_CLEARED: String get() = words(R.string.settings_memory_cleared)

    /** Delete all recordings' outcome: how many saved sessions went. */
    fun deletedRecordings(n: Int): String = when {
        n < 0 -> DELETE_FAILED
        n == 0 -> NOTHING_TO_DELETE
        else -> wordsFor(R.plurals.settings_deleted_sessions, n)
    }

    // Agent and safety.

    /** The Agent and safety page's headings, in the order it shows them. */
    val KILL: String get() = words(R.string.settings_kill)
    val APPROVALS: String get() = words(R.string.settings_approvals)
    val LOCKED_PHONE: String get() = words(R.string.settings_locked_phone)
    val CALLS: String get() = words(R.string.settings_calls)

    /** The page's last row, a button to the phone's Accessibility settings. */
    val OPEN_ACCESSIBILITY: String get() = words(R.string.settings_open_accessibility)

    val VOLUME: String get() = words(R.string.settings_volume)
    val VOLUME_HINT: String get() = words(R.string.settings_volume_hint)
    val VOLUME_HINT_NOTIFIED: String get() = words(R.string.settings_volume_hint_notified)
    val VOLUME_HINT_UNNOTIFIED: String get() = words(R.string.settings_volume_hint_unnotified)

    /**
     * Under the volume switch: what still stops the agent with the chord off. Kill on Overview is there
     * whenever FSB runs. The notification's Kill exists only while FSB may post notifications and the Agent channel
     * is not blocked, so it is named only when [notificationShows] says so, and never promised (review B-WR-01).
     * Null, before the first read, names Kill on Overview alone.
     */
    fun volumeHint(notificationShows: Boolean?): String = when (notificationShows) {
        true -> VOLUME_HINT_NOTIFIED
        false -> VOLUME_HINT_UNNOTIFIED
        null -> VOLUME_HINT
    }

    // API and Voice mode, and the pages behind them (Phase 14).
    val API: String get() = words(R.string.settings_api)
    /** The provider's name, the same in every language. */
    const val OPENROUTER = "OpenRouter"
    val CONNECT: String get() = words(R.string.settings_connect)
    val CONNECTED: String get() = words(R.string.settings_connected)
    // The FSB free trial. Its models' names are the same in every language, and its figures are the server's.
    val TRIAL: String get() = words(R.string.settings_trial)
    val TRIAL_OVER: String get() = words(R.string.settings_trial_over)
    val TRIAL_PAUSED: String get() = words(R.string.settings_trial_paused)
    val TRIAL_WAITS: String get() = words(R.string.settings_trial_waits)
    val TRIAL_UNUSED: String get() = words(R.string.settings_trial_unused)
    val TRIAL_WHAT: String get() = words(R.string.settings_trial_what)
    val TRIAL_TERMS: String get() = words(R.string.settings_trial_terms)
    val TRIAL_DATA: String get() = words(R.string.settings_trial_data)
    fun trialLeft(percent: String): String = words(R.string.settings_trial_left, percent)

    val MODEL: String get() = words(R.string.settings_model)
    val VOICE_MODEL: String get() = words(R.string.settings_voice_model)
    val SPEECH_TO_TEXT: String get() = words(R.string.settings_speech_to_text)
    val VOICE_MODE: String get() = words(R.string.settings_voice_mode)
    val VOICE_ENABLE: String get() = words(R.string.settings_voice_enable)
    /** Not in the design: said before the switch is turned on, and as long as it is on (owner, 2026-12-25). */
    val VOICE_WHERE: String get() = words(R.string.settings_voice_where)
    val VOICE_WHERE_TRIAL: String get() = words(R.string.settings_voice_where_trial)
    val VOICE_NO_MICROPHONE: String get() = words(R.string.settings_voice_no_microphone)
    val LISTEN_TO: String get() = words(R.string.settings_listen_to)
    val LISTEN_STARTER_NOTE: String get() = words(R.string.settings_listen_starter_note)
    val LISTEN_ME_NOTE: String get() = words(R.string.settings_listen_me_note)
    val LISTEN_ME_NONE: String get() = words(R.string.settings_listen_me_none)
    val LISTEN_ME_NO_MODEL: String get() = words(R.string.settings_listen_me_no_model)
    fun listenTo(choice: ListenTo): String = words(when (choice) {
        ListenTo.ME -> R.string.settings_listen_me
        ListenTo.STARTER -> R.string.settings_listen_starter
        ListenTo.EVERYONE -> R.string.settings_listen_everyone
    })
    val YOUR_VOICE: String get() = words(R.string.settings_your_voice)
    val VOICE_SAVED: String get() = words(R.string.settings_voice_saved)
    val VOICE_NOT_SAVED: String get() = words(R.string.settings_voice_not_saved)
    val VOICE_WHAT: String get() = words(R.string.settings_voice_what)
    val VOICE_HOW: String get() = words(R.string.settings_voice_how)
    val VOICE_NEEDS_LOCK: String get() = words(R.string.settings_voice_needs_lock)
    val VOICE_RECORD: String get() = words(R.string.settings_voice_record)
    val VOICE_RECORD_AGAIN: String get() = words(R.string.settings_voice_record_again)
    val VOICE_DELETE: String get() = words(R.string.settings_voice_delete)
    val VOICE_READ: String get() = words(R.string.settings_voice_read)
    /** What the owner reads aloud, a sentence on each line. */
    val VOICE_SENTENCES: String get() = words(R.string.settings_voice_sentences)
    val VOICE_READ_MORE: String get() = words(R.string.settings_voice_read_more)
    fun voiceLearned(percent: String): String = words(R.string.settings_voice_learned, percent)
    val VOICE_DONE: String get() = words(R.string.settings_voice_done)
    val VOICE_FAILED: String get() = words(R.string.settings_voice_failed)
    val VOICE_NOT_KEPT: String get() = words(R.string.settings_voice_not_kept)
    val VOICE_UNREADABLE: String get() = words(R.string.settings_voice_unreadable)
    val VOICE_DELETED: String get() = words(R.string.settings_voice_deleted)
    val VOICE_CONFIRM: String get() = words(R.string.settings_voice_confirm)
    val VOICE_CONFIRM_DETAIL: String get() = words(R.string.settings_voice_confirm_detail)
    val SIGN_IN: String get() = words(R.string.settings_sign_in)
    val SIGN_IN_WAITS: String get() = words(R.string.settings_sign_in_waits)
    val SIGN_IN_FAILED: String get() = words(R.string.settings_sign_in_failed)
    /** What the browser says once OpenRouter has sent it back to the phone. */
    val SIGN_IN_PAGE: String get() = words(R.string.settings_sign_in_page)
    val SIGN_IN_PAGE_NOT: String get() = words(R.string.settings_sign_in_page_not)
    val OR_KEY: String get() = words(R.string.settings_or_key)
    val API_KEY: String get() = words(R.string.settings_api_key)
    val SHOW_KEY: String get() = words(R.string.settings_show_key)
    val HIDE_KEY: String get() = words(R.string.settings_hide_key)
    val KEY_REFUSED: String get() = words(R.string.settings_key_refused)
    val KEY_NO_ANSWER: String get() = words(R.string.voice_why_provider)
    val KEY_NOT_KEPT: String get() = words(R.string.voice_why_other)
    val CHECKING: String get() = words(R.string.vault_checking)
    val CONNECTED_WITH: String get() = words(R.string.settings_connected_with)
    val BY_SIGN_IN: String get() = words(R.string.settings_by_sign_in)
    val KEY: String get() = words(R.string.settings_key)
    val DISCONNECT: String get() = words(R.string.settings_disconnect)
    val DISCONNECT_TITLE: String get() = words(R.string.settings_disconnect_title)
    val DISCONNECT_BODY: String get() = words(R.string.settings_disconnect_body)
    val SEARCH_VOICE_MODELS: String get() = words(R.string.settings_search_voice_models)
    val RECOMMENDED: String get() = words(R.string.settings_recommended)
    val ALL_MODELS: String get() = words(R.string.settings_all_models)
    val DISCOVERING: String get() = words(R.string.settings_discovering)
    val REFRESH_MODELS: String get() = words(R.string.settings_refresh_models)
    val MODELS_FAILED: String get() = words(R.string.settings_models_failed)
    val TRY_AGAIN: String get() = words(R.string.onboarding_try_again)

    fun keyWhere(page: String): String = words(R.string.settings_key_where, page)
    /** The key's end, which is all the phone shows of it. */
    fun keyTail(tail: String): String = "sk-or-v1-…$tail"
    fun found(count: Int): String = words(R.string.settings_found, Figures.grouped(count.toLong()))

    val APPROVAL: String get() = words(R.string.settings_approval)

    /** No single wait is claimed: card payments and capabilities keep their own deadlines (amendment 17). */
    val APPROVAL_HINT: String get() = words(R.string.settings_approval_hint)

    /** Bypass permissions, and the line that is always under it: what it does, and what stays blocked. */
    val BYPASS: String get() = words(R.string.settings_bypass)
    val BYPASS_NOTE: String get() = words(R.string.settings_bypass_note)
    val BYPASS_ASK: String get() = words(R.string.settings_bypass_ask)

    /** All it lets through: said before it is turned on, and under the card while it is on. */
    val BYPASS_HINT: String get() = words(R.string.settings_bypass_hint)
    val BYPASS_ON: String get() = words(R.string.settings_bypass_on)
    val SCREENSHOT: String get() = words(R.string.settings_screenshot)
    val SCREENSHOT_HINT: String get() = words(R.string.settings_screenshot_hint)
    val PRICE_AS: String get() = words(R.string.settings_price_as)
    val EACH_AGENT_DEFAULT: String get() = words(R.string.settings_each_agent_default)
    val PRICE_AS_HINT: String get() = words(R.string.settings_price_as_hint)
    val LOADING_MODELS: String get() = words(R.string.settings_loading_models)

    /** The Price as page's search field: its placeholder and label, and the row when nothing matches. */
    val SEARCH_MODELS: String get() = words(R.string.settings_search_models)
    val NO_MATCHING_MODELS: String get() = words(R.string.settings_no_matching_models)

    val CHANGES: String get() = words(R.string.settings_changes)
    val CHANGES_HINT: String get() = words(R.string.settings_changes_hint)
    val WAKE: String get() = words(R.string.settings_wake)
    val WAKE_HINT: String get() = words(R.string.settings_wake_hint)
    /** Why waking is off though it was turned on, and the question that turning it on asks (quick task 261223-30e). */
    val WAKE_NO_PIN: String get() = words(R.string.settings_wake_no_pin)
    val WAKE_PIN_FAILED: String get() = words(R.string.settings_wake_pin_failed)
    val WAKE_ASK_TITLE: String get() = words(R.string.settings_wake_ask_title)
    val WAKE_ASK: String get() = words(R.string.settings_wake_ask)
    val WAKE_ASK_SAVED: String get() = words(R.string.settings_wake_ask_saved)
    val WAKE_ASK_FAILED: String get() = words(R.string.settings_wake_ask_failed)
    val WAKE_ADD_PIN: String get() = words(R.string.settings_wake_add_pin)
    val WAKE_OPEN_VAULT: String get() = words(R.string.settings_wake_open_vault)
    val WAKE_NOT_NOW: String get() = words(R.string.settings_wake_not_now)
    /** The privacy screen, which hides the app while the agent works on a phone it woke (quick task 261222-me6). */
    val COVER: String get() = words(R.string.settings_cover)
    val COVER_NOTE: String get() = words(R.string.settings_cover_note)

    // Privacy and developer.

    /** The Privacy and data page's headings: the reports and the install ID, then the resets. */
    val SHARING: String get() = words(R.string.settings_sharing)
    val ON_THIS_PHONE: String get() = words(R.string.settings_on_this_phone)

    val USAGE_REPORTS: String get() = words(R.string.settings_usage_reports)
    val USAGE_REPORTS_HINT: String get() = words(R.string.settings_usage_reports_hint)
    val FAILURE_REPORTS: String get() = words(R.string.settings_failure_reports)
    val FAILURE_REPORTS_HINT: String get() = words(R.string.settings_failure_reports_hint)
    val FAILURE_REPORTS_OFF: String get() = words(R.string.settings_failure_reports_off)
    val INSTALL_ID: String get() = words(R.string.settings_install_id)
    val INSTALL_ID_HINT: String get() = words(R.string.settings_install_id_hint)
    val INSTALL_ID_COPIED: String get() = words(R.string.settings_install_id_copied)
    val DEBUG: String get() = words(R.string.settings_debug)
    val DEBUG_HINT: String get() = words(R.string.settings_debug_hint)
    val EXPORT_LOGS: String get() = words(R.string.settings_export_logs)
    val LOGS_EXPORTED: String get() = words(R.string.settings_logs_exported)
    val LOGS_EXPORT_FAILED: String get() = words(R.string.settings_logs_export_failed)

    // App and data.
    val RESET_USAGE: String get() = words(R.string.settings_reset_usage)
    val RESET_TITLE: String get() = words(R.string.settings_reset_title)
    val RESET_BODY: String get() = words(R.string.settings_reset_body)
    val RESET_CONFIRM: String get() = words(R.string.settings_reset_confirm)
    val USAGE_RESET: String get() = words(R.string.settings_usage_reset)
    val NOTIFICATIONS: String get() = words(R.string.settings_notifications)
    val NO_SETTINGS_PAGE: String get() = words(R.string.settings_no_settings_page)

    // Help and legal.
    val LEGAL: String get() = words(R.string.settings_legal)
    val LEGAL_CAPTION: String get() = words(R.string.settings_legal_caption)
    val NO_BROWSER: String get() = words(R.string.settings_no_browser)

    /** What the Licence text page says when no text of that licence can be read from the app's assets. */
    val LICENCE_UNREADABLE: String get() = words(R.string.settings_licence_unreadable)

    val CANCEL: String get() = words(R.string.common_cancel)

    /**
     * The name the terminal lists this phone under, as the server makes it (`browser-routing.ts`): `android-` and the
     * first 8 characters of the device id lowercased with everything but letters and digits dropped. A missing id,
     * one over 128 characters, or one with fewer than 8 such characters is `android-legacy`. On a collision the
     * server lengthens the name, which the Unpair confirm says.
     */
    fun terminalName(deviceId: String?): String {
        if (deviceId == null || deviceId.length > PHONE_KEY_MAX_ID) return PHONE_KEY_LEGACY
        val compact = deviceId.lowercase(Locale.ROOT).filter { it in 'a'..'z' || it in '0'..'9' }
        return if (compact.length < PHONE_KEY_ID_LENGTH) PHONE_KEY_LEGACY
            else PHONE_KEY_PREFIX + compact.take(PHONE_KEY_ID_LENGTH)
    }

    /** Wi-Fi for a dial to a private address over TLS, otherwise the USB cable, which a binding with no dial uses. */
    fun transport(dial: String?): String = if (dial?.let(PairingPayload::lanHost) != null) WIFI else USB

    /** The address the phone dials, without its scheme. A binding with no dial uses the cable's loopback. */
    fun address(dial: String?): String = (dial ?: PairingPayload.LOOPBACK).removePrefix("wss://").removePrefix("ws://")

    /**
     * When the binding ends, from the same values as the Overview's Binding tile, drawn as Nearby terminal's facts card
     * draws it (`SettingsTerminalUsb.html` line 78): the day and what is left, "14 Feb (55 d left)", without the tile
     * caption's "until"; or the tile's own "Expired" or "—". It shows a day exactly when the tile shows its caption.
     */
    fun bindingExpires(expiresAt: Long?, hasSecret: Boolean, now: Long, zone: ZoneId): String {
        val left = OverviewCopy.bindingValue(expiresAt, hasSecret, now)
        if (expiresAt == null || OverviewCopy.bindingCaption(expiresAt, hasSecret, now, zone).isEmpty()) return left
        val day = Dates.day(Instant.ofEpochMilli(expiresAt).atZone(zone).toLocalDate())
        return words(R.string.settings_expires_left, day, left)
    }

    fun retentionLabel(days: Int): String = wordsFor(R.plurals.settings_days, days)

    fun storageLabel(mb: Int): String = words(R.string.size_mb, mb.toString())

    fun approvalLabel(seconds: Int): String = words(R.string.settings_seconds, seconds)

    val STANDARD: String get() = words(R.string.settings_standard)
    val SHARPER: String get() = words(R.string.settings_sharper)

    /**
     * Standard is the smallest size offered, 720 px, for the agent's screenshots and for recordings alike; anything
     * larger is Sharper. The sizes are in the hints, so the two chips fit one row on a 360 dp phone at a larger font
     * (review B-IN-08).
     */
    fun detailLabel(px: Int): String = if (px > PhoneSettings.SCREENSHOT_CHOICES.first()) SHARPER else STANDARD

    /**
     * A detail menu item's note: "720 px wide". Session replay's larger choice adds "more storage" ([more]); Screenshot
     * detail never does, since a sharper screenshot costs tokens, not storage (D-02).
     */
    fun pxWide(px: Int, more: Boolean = false): String =
        words(if (more) R.string.settings_px_wide_more else R.string.settings_px_wide, px)
}
