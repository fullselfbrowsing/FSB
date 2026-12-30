package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.autopilot.Ending
import com.fullselfbrowsing.phone.autopilot.FsbTrial
import com.fullselfbrowsing.phone.autopilot.VoiceAutopilot
import com.fullselfbrowsing.phone.autopilot.VoiceFace.Line

/** What the voice pill says. A reason with no words here is told as any fault is, never by its code. */
internal object VoiceCopy {
    val SHOW_STOP: String get() = words(R.string.voice_show_stop)
    val FOLD: String get() = words(R.string.voice_fold)
    val EVERYONE: String get() = words(R.string.voice_everyone)

    fun of(line: Line): String = when (line) {
        Line.Listening -> words(R.string.voice_listening)
        Line.Unlocked -> words(R.string.voice_unlocked)
        Line.Silenced -> words(R.string.voice_silenced)
        is Line.Said -> words(R.string.voice_said, line.text)
        Line.Thinking -> words(R.string.voice_thinking)
        is Line.Does -> plain(line.reason).ifEmpty { does(line.tool) }
        is Line.Took -> plain(line.note).let { if (it.isEmpty()) words(R.string.voice_took) else words(R.string.voice_took_note, it) }
        Line.Queued -> words(R.string.voice_queued)
        Line.Paused -> words(R.string.voice_paused)
        is Line.Answer -> plain(line.text)
        Line.Done -> words(R.string.consent_done)
        Line.Stopped -> words(R.string.status_stopped)
        Line.Off -> words(R.string.voice_off)
        is Line.Why -> why(line.reason)
    }

    /** A step whose call came without the model's words. */
    fun does(tool: String): String = words(
        when {
            tool == "capture_screenshot" -> R.string.voice_does_look
            tool.startsWith("get_") || tool.startsWith("read_") || tool.startsWith("list_") -> R.string.voice_does_read
            tool.startsWith("scroll") -> R.string.voice_does_scroll
            tool.startsWith("type_") || tool.startsWith("insert_") || tool == "clear_input" -> R.string.voice_does_type
            "click" in tool -> R.string.voice_does_tap
            tool == "navigate" || tool.endsWith("_tab") -> R.string.voice_does_open
            else -> R.string.voice_does_work
        },
    )

    fun why(reason: String): String = words(
        when (reason) {
            Ending.STOPPED -> R.string.status_stopped
            Ending.STEPS -> R.string.voice_why_steps
            Ending.TIME -> R.string.voice_why_time
            Ending.PAUSED -> R.string.voice_why_paused
            Ending.EMPTY -> R.string.voice_why_empty
            Ending.REFUSED -> R.string.voice_why_refused
            Ending.KEY, "auth" -> R.string.voice_why_key
            Ending.CREDIT, "billing" -> R.string.voice_why_credit
            Ending.MODEL -> R.string.voice_why_model
            "missing_model" -> R.string.voice_why_voice_model
            // One word for it from the model's side and from the voice's.
            Ending.BUSY -> R.string.voice_why_busy
            Ending.PROVIDER, "timeout", "network", "unavailable" -> R.string.voice_why_provider
            Ending.PHONE -> R.string.voice_why_phone
            FsbTrial.SPENT -> R.string.voice_why_trial_spent
            FsbTrial.EXPIRED -> R.string.voice_why_trial_expired
            FsbTrial.PAUSED -> R.string.voice_why_trial_paused
            FsbTrial.NEW_LIMIT -> R.string.voice_why_trial_limit
            FsbTrial.UNAVAILABLE -> R.string.voice_why_trial_unavailable
            FsbTrial.BUSY -> R.string.voice_why_trial_busy
            FsbTrial.NO_ANSWER -> R.string.voice_why_trial_no_answer
            VoiceAutopilot.NO_MICROPHONE -> R.string.voice_why_microphone
            else -> R.string.voice_why_other
        },
    )

    /** The model's words without the marks of Markdown, which a pill cannot draw. */
    fun plain(text: String): String = text.lines()
        .map { it.replace(HEAD, "").replace(MARKS, "").trim() }
        .filter(String::isNotEmpty).joinToString("\n")

    private val HEAD = Regex("^\\s*(#{1,6}|[*-])\\s+")
    private val MARKS = Regex("\\*\\*|__|`+")
}
