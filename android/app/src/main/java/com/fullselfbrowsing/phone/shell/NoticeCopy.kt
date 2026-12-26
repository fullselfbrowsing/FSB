package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R

/** What FSB's notifications say, and the pill and the layer it draws over other apps. */
internal object NoticeCopy {
    val CHANNEL: String get() = words(R.string.player_eyebrow)
    val CHANNEL_ABOUT: String get() = words(R.string.notice_channel_about)
    val WAITING: String get() = words(R.string.notice_waiting)
    val DISCONNECTED: String get() = words(R.string.notice_disconnected)
    /** The phone is away from its terminal, or none runs there. The app header's own word (owner, 2026-12-26). */
    val AWAY: String get() = words(R.string.status_away)
    val RECONNECTING: String get() = words(R.string.status_reconnecting)
    val PAUSED: String get() = words(R.string.notice_paused)
    val CONNECTED: String get() = words(R.string.notice_connected)
    /** No terminal is connected, and the voice autopilot can be started. */
    val READY: String get() = words(R.string.notice_ready)
    val AUTOPILOT_ON: String get() = words(R.string.notice_autopilot_on)
    val VOICE_START_SAID: String get() = words(R.string.notice_voice_start_said)
    val VOICE_STOP_SAID: String get() = words(R.string.notice_voice_stop_said)

    /** What Kill does: the notification's text, for whatever shows it without its layout, such as a watch. */
    val KILL_EXPLAINS: String get() = words(R.string.notice_kill_explains)
    val KILL_SAID: String get() = words(R.string.notice_kill_said)
    val YOU_STOPPED: String get() = words(R.string.notice_you_stopped)

    val REQUESTS: String get() = words(R.string.notice_requests)
    val REQUESTS_ABOUT: String get() = words(R.string.notice_requests_about)
    val ASKS_AN_APP: String get() = words(R.string.notice_asks_an_app)
    val ASKS_SHORT: String get() = words(R.string.notice_asks_short)
    val ASKS_LONG: String get() = words(R.string.notice_asks_long)

    fun asks(app: String): String = words(R.string.notice_asks, app)

    val UPDATES: String get() = words(R.string.updates_title)
    val UPDATES_ABOUT: String get() = words(R.string.notice_updates_about)
    val UPDATE_TAP: String get() = words(R.string.notice_update_tap)

    fun updateReady(version: String): String = words(R.string.notice_update_ready, version)

    fun updated(version: String): String = words(R.string.notice_updated, version)

    val PILL_DONE: String get() = words(R.string.consent_done)
    val PILL_FAILED: String get() = words(R.string.pill_failed)
    val PILL_PARTIAL: String get() = words(R.string.pill_partial)
    val PILL_FILL_STOPPED: String get() = words(R.string.pill_fill_stopped)
    val PILL_PAUSED: String get() = words(R.string.pill_paused)
    val PILL_RECONNECTING: String get() = words(R.string.pill_reconnecting)
    val TOUCH_TO_LOCK: String get() = words(R.string.pill_touch_to_lock)
    val AGENT_WORKING: String get() = words(R.string.lock_agent_working)
}
