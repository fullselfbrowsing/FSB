package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.record.RecordingTimeline

/** The player's words. Sentence case, no emoji. */
internal object PlaybackCopy {
    val title: String get() = words(R.string.player_title)
    val eyebrow: String get() = words(R.string.player_eyebrow)
    val start: String get() = words(R.string.player_start)
    val loading: String get() = words(R.string.player_loading)
    val missing: String get() = words(R.string.player_missing)
    val truncated: String get() = words(R.string.player_truncated)
    val footnote: String get() = words(R.string.player_footnote)
    val FULL: String get() = words(R.string.player_full)
    val EXIT_FULL: String get() = words(R.string.player_exit_full)
    val SHOW_CONTROLS: String get() = words(R.string.player_show_controls)
    val HIDE_CONTROLS: String get() = words(R.string.player_hide_controls)
    val SAVE: String get() = words(R.string.player_save)
    val SAVING_SAID: String get() = words(R.string.player_saving_said)
    val SAVED_SAID: String get() = words(R.string.player_saved_said)
    val SAVED: String get() = words(R.string.player_saved)
    val speeds = listOf("0.5×", "1×", "2×", "4×")

    /** What a slate says in place of a picture that was not kept. */
    fun slate(reason: String?): String = words(R.string.player_nothing, words(when (reason) {
        RecordingTimeline.SECRET -> R.string.player_nothing_secret
        RecordingTimeline.FSB -> R.string.player_nothing_fsb
        RecordingTimeline.LOCKED -> R.string.player_nothing_locked
        // The stored value is still blocked_app (A-05). It is written for an app set to Off or Ask, and for a window
        // the phone could not read, the recent apps screen among them (review B WR-02).
        RecordingTimeline.BLOCKED_APP -> R.string.player_nothing_app
        RecordingTimeline.PAUSED -> R.string.player_nothing_paused
        RecordingTimeline.LIMIT -> R.string.player_nothing_limit
        else -> R.string.player_nothing_other
    }))

    fun speedOf(label: String): Float = label.removeSuffix("×").toFloat()

    fun labelOf(speed: Float): String = speeds.firstOrNull { speedOf(it) == speed } ?: speeds[1]

    /** The speed after [speed], and the slowest after the fastest: the full screen has one button for them all. */
    fun nextSpeed(speed: Float): Float = speedOf(speeds[(speeds.indexOf(labelOf(speed)) + 1) % speeds.size])

    fun saving(percent: Int): String = words(R.string.player_saving, percent)

    /** Only a full phone gets the advice to free up space. */
    fun notSaved(noSpace: Boolean): String = words(if (noSpace) R.string.player_not_saved_full else R.string.player_not_saved)

    fun speedSaid(speed: Float): String = words(R.string.player_speed, labelOf(speed))

    val BACK: String get() = words(R.string.player_back)
    val PREVIOUS: String get() = words(R.string.player_previous)
    val NEXT: String get() = words(R.string.player_next)
    val PLAY: String get() = words(R.string.player_play)
    val PAUSE: String get() = words(R.string.overview_pause)
    val SEEK: String get() = words(R.string.player_seek)
    val AT_START: String get() = words(R.string.player_at_start)
    val OPEN: String get() = words(R.string.vault_open)
    val TRY_AGAIN: String get() = words(R.string.player_try_again)
    val CANCEL: String get() = words(R.string.common_cancel)

    /** The journal's sentence for an action, in the app's language. The recording keeps the English the agent reads. */
    fun did(summary: String): String = done[summary]?.let { words(it) } ?: summary

    private val done = mapOf(
        "More actions followed" to R.string.player_did_more,
        "Filled saved login" to R.string.player_did_login,
        "Filled saved payment method" to R.string.player_did_card,
        "Invoked app capability" to R.string.player_did_capability,
        // What a recording made before Bypass permissions says: every capability then had the owner's approval.
        "Invoked approved app capability" to R.string.player_did_capability,
        "Tapped Send" to R.string.player_did_send,
        "Opened or changed a chat view" to R.string.player_did_chat_view,
        "Interacted with a chat" to R.string.player_did_chat,
        "Performed an action requiring approval" to R.string.player_did_approval,
        "Entered text" to R.string.player_did_text,
        "Opened app" to R.string.player_did_open,
        "Tapped control" to R.string.player_did_tap,
        "Went back" to R.string.player_did_back,
        "Interacted with the app" to R.string.player_did_other,
    )

    /** "click · at 0:07". The tool's name is the agent's own word for it. */
    fun at(tool: String, time: String): String = words(R.string.player_at, tool, time)

    /** "1.4 MB · 3 actions" under a session's name. [bytes] is null where no recording is kept. */
    fun rowDetail(bytes: Long?, actions: Int): String =
        (if (bytes == null) words(R.string.player_no_recording) else size(bytes)) + " · " + wordsFor(R.plurals.sessions_actions, actions)

    private fun size(bytes: Long): String =
        if (bytes < 1024L * 1024) words(R.string.size_kb, ((bytes + 1023) / 1024).coerceAtLeast(1).toString())
        else words(R.string.size_mb, Figures.fixed(bytes / (1024.0 * 1024), 1))
}
