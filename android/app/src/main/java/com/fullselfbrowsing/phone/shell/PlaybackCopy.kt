package com.fullselfbrowsing.phone.shell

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

    /** "N stills · X MB" for a Sessions row. */
    fun size(stills: Int, bytes: Long): String {
        val count = if (stills == 1) "1 still" else "$stills stills"
        val amount = if (bytes < 1024L * 1024) "${((bytes + 1023) / 1024).coerceAtLeast(1)} KB"
            else String.format(Locale.ROOT, "%.1f MB", bytes / (1024.0 * 1024))
        return "$count · $amount"
    }
}
