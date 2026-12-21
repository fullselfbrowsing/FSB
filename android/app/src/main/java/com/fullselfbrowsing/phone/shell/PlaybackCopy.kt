package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.record.RecordingTimeline
import java.util.Locale

/** The player's words. Sentence case, no emoji. */
internal object PlaybackCopy {
    const val title = "Session playback"
    const val eyebrow = "Agent"
    const val start = "Session start"
    const val loading = "Loading recording…"
    const val missing = "No recording was found for this session."
    const val truncated = "This recording was cut short because it reached its size limit."
    const val footnote = "Playback is look-only: nothing here can tap, type or send on this phone."
    const val FULL = "Full screen"
    const val EXIT_FULL = "Exit full screen"
    const val SHOW_CONTROLS = "Show controls"
    const val HIDE_CONTROLS = "Hide controls"
    const val SAVE = "Save to gallery"
    const val SAVING_SAID = "Saving video"
    const val SAVED_SAID = "Saved"
    const val SAVED = "Saved to gallery"
    val speeds = listOf("0.5×", "1×", "2×", "4×")

    /** The Rules tab's Session playback line, naming the retention chosen in Settings. */
    fun kept(days: Int): String =
        "Screenshots of each agent action are kept on this phone for ${if (days == 1) "1 day" else "$days days"}. " +
            "Turn off Record sessions in Settings to stop."

    /** What a slate says in place of a picture that was not kept. */
    fun slate(reason: String?): String = "Nothing was recorded here: " + when (reason) {
        RecordingTimeline.SECRET -> "a password or code was on screen"
        RecordingTimeline.FSB -> "an FSB screen was open"
        RecordingTimeline.LOCKED -> "the phone was locked"
        // The stored value is still blocked_app (A-05). It is written for an app set to Off or Ask, and for a window
        // the phone could not read, the recent apps screen among them (review B WR-02).
        RecordingTimeline.BLOCKED_APP -> "an app set to Off or Ask, the recent apps screen, or a window the phone " +
            "could not read was on screen"
        RecordingTimeline.PAUSED -> "you paused the agent"
        RecordingTimeline.LIMIT -> "the recording reached its size limit"
        else -> "the screen could not be captured"
    }

    fun speedOf(label: String): Float = label.removeSuffix("×").toFloat()

    fun labelOf(speed: Float): String = speeds.firstOrNull { speedOf(it) == speed } ?: speeds[1]

    /** The speed after [speed], and the slowest after the fastest: the full screen has one button for them all. */
    fun nextSpeed(speed: Float): Float = speedOf(speeds[(speeds.indexOf(labelOf(speed)) + 1) % speeds.size])

    fun saving(percent: Int): String = "Saving video… $percent%"

    /** Only a full phone gets the advice to free up space. */
    fun notSaved(noSpace: Boolean): String = "Could not save the video." + if (noSpace) " Free up some space." else ""

    fun speedSaid(speed: Float): String = "Speed, ${labelOf(speed)}"

    /** "1.4 MB · 3 actions" under a session's name. [bytes] is null where no recording is kept. */
    fun rowDetail(bytes: Long?, actions: Int): String =
        (if (bytes == null) "No recording" else size(bytes)) + " · " + wordsFor(R.plurals.sessions_actions, actions)

    private fun size(bytes: Long): String =
        if (bytes < 1024L * 1024) "${((bytes + 1023) / 1024).coerceAtLeast(1)} KB"
        else String.format(Locale.ROOT, "%.1f MB", bytes / (1024.0 * 1024))
}
