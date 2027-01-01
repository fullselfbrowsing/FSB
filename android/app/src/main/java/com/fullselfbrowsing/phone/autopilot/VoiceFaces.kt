package com.fullselfbrowsing.phone.autopilot

import kotlin.math.max

/** What the voice pill shows at one instant. */
internal data class VoiceFace(
    val look: Look,
    val line: Line,
    /** The user is speaking now. */
    val heard: Boolean = false,
    /** When the task at work began, or null with none at work. */
    val since: Long? = null,
    /** How long the task that just ended took. */
    val tookMs: Long? = null,
    /** The microphone is open. */
    val mic: Boolean = true,
    /** Voice listens to one person, so there is a way to let everybody in. */
    val locked: Boolean = false,
) {
    enum class Look {
        LISTENING, THINKING, ACTING, PAUSED, DONE, PARTIAL, FAILED, STOPPED;

        /** Something ended: nothing on the pill moves. */
        val ended: Boolean get() = this == DONE || this == PARTIAL || this == FAILED || this == STOPPED
    }

    sealed interface Line {
        data object Listening : Line
        /** The voice lock could not tell who spoke, so everybody was heard. */
        data object Unlocked : Line
        /** Another app has the microphone, such as a phone call. */
        data object Silenced : Line
        data class Said(val text: String) : Line
        data object Thinking : Line
        /** What the call does, in the model's words, or with none the app's own for [tool]. */
        data class Does(val tool: String, val reason: String) : Line
        /** A change to the task was heard, and in a few words which. */
        data class Took(val note: String) : Line
        data object Queued : Line
        /** The user's touch paused it. */
        data object Paused : Line
        /** What the model answered. */
        data class Answer(val text: String) : Line
        data object Done : Line
        data object Stopped : Line
        /** Listening is over without a word to it: the user said goodbye, or nothing for a while. */
        data object Off : Line
        /** Why a task or the listening ended, where the model wrote nothing: a reason of [Ending] or of the voice. */
        data class Why(val reason: String) : Line
    }
}

/**
 * What the pill shows of voice and its tasks, in this order: what the user says, what FSB just heard, what the task at
 * work does, what the voice lock has to say, how the last task ended for as long as it takes to read, and that FSB
 * listens. Kept free of Android, so that the pill only draws. One thread.
 */
internal class VoiceFaces(private val clock: () -> Long) : TaskShow {
    private class Held(val face: VoiceFace, val until: Long)

    private var said = ""
    private var hearing = false
    private var since: Long? = null
    private var does: VoiceFace.Line = VoiceFace.Line.Thinking
    private var acting = false
    private var actedAt = 0L
    private var note: VoiceFace.Line? = null
    private var notedAt = 0L
    private var paused = false
    private var silenced = false
    private var held: Held? = null
    private var locked = false
    /** Whoever speaks is not known to be the one voice listens to: nothing on the pill moves for them. */
    private var unknown = false
    /** Until then it stands there that the voice lock could not tell who spoke. */
    private var unlockedUntil = 0L
    /** The microphone is closed: once nothing is left to show, the pill goes. */
    private var closed = false

    // ---- the voice ----
    fun hearing(on: Boolean) { hearing = on }
    fun silenced(on: Boolean) { silenced = on }
    fun paused(on: Boolean) { paused = on }

    // ---- its lock ----
    fun locked(on: Boolean) { locked = on }
    fun unknown(on: Boolean) { unknown = on }

    /** The voice lock gave no answer, so a sentence was heard without it. That covers an answer too, which then stands that much longer. */
    fun unlocked() {
        if (since != null) return note(VoiceFace.Line.Unlocked)
        val now = clock()
        val covered = max(0L, unlockedUntil - now)
        held?.takeIf { now < it.until }?.let { held = Held(it.face, it.until + UNLOCKED_MS - covered) }
        unlockedUntil = now + UNLOCKED_MS
    }

    /** The microphone is closed: [reason] says why, or null when there is no more to say than that. */
    fun closed(reason: String?) {
        closed = true
        said = ""
        hearing = false
        unlockedUntil = 0
        if (since == null) hold(VoiceFace.Look.STOPPED, if (reason == null) VoiceFace.Line.Off else VoiceFace.Line.Why(reason), reason?.let { WHY_MS } ?: STOPPED_MS)
    }

    // ---- its tasks ----
    override fun said(text: String) { said = text.replace(Regex("\\s+"), " ").trim() }

    override fun began(at: Long) {
        since = at
        held = null
        does = VoiceFace.Line.Thinking
        acting = false
        note = null
        // The sentence that began it is the one the lock could not tell about, so that is said here.
        if (clock() < unlockedUntil) note(VoiceFace.Line.Unlocked)
        unlockedUntil = 0
    }

    override fun step(step: Step) {
        acting = step.acting
        if (!step.acting) return
        does = VoiceFace.Line.Does(step.tool, step.reason)
        actedAt = clock()
    }

    override fun took(note: String) = note(VoiceFace.Line.Took(note))
    override fun queued() = note(VoiceFace.Line.Queued)

    private fun note(line: VoiceFace.Line) {
        note = line
        notedAt = clock()
    }

    override fun ended(ending: Ending) {
        val line = when {
            ending.outcome == Ending.Outcome.SUCCESS && BARE_DONE.matches(ending.text) -> VoiceFace.Line.Done
            ending.text.isNotBlank() -> VoiceFace.Line.Answer(ending.text.trim())
            else -> VoiceFace.Line.Why(ending.reason)
        }
        val look = when (ending.outcome) {
            Ending.Outcome.SUCCESS -> VoiceFace.Look.DONE
            Ending.Outcome.FAILED -> VoiceFace.Look.FAILED
            Ending.Outcome.PARTIAL, Ending.Outcome.STOPPED -> VoiceFace.Look.PARTIAL
        }
        hold(look, line, when (line) {
            VoiceFace.Line.Done -> DONE_MS
            is VoiceFace.Line.Answer -> (READ_MS + line.text.length * READ_CHAR_MS).coerceAtMost(READ_MAX_MS)
            else -> WHY_MS
        })
    }

    override fun dropped() {
        // The sentence that began it is gone because the lock could not tell who spoke, and that is still to be read.
        if (note == VoiceFace.Line.Unlocked) unlockedUntil = notedAt + UNLOCKED_MS
        since = null
        note = null
    }

    override fun stopped() = hold(VoiceFace.Look.STOPPED, VoiceFace.Line.Stopped, STOPPED_MS)

    private fun hold(look: VoiceFace.Look, line: VoiceFace.Line, ms: Long) {
        val now = clock()
        held = Held(VoiceFace(look, line, tookMs = since?.let { now - it }), now + ms)
        since = null
        note = null
    }

    /** The user read the answer: the pill listens again. */
    fun read() { held = null }

    /** What shows now, or null once nothing does, and when that changes by itself. */
    fun view(): Pair<VoiceFace?, Long?> = shown().let { (face, until) ->
        face?.copy(mic = !closed, heard = face.heard && !unknown, locked = locked && !closed) to until
    }

    private fun shown(): Pair<VoiceFace?, Long?> {
        val now = clock()
        val done = held?.takeIf { now < it.until }
        if (done == null) held = null
        val working = since
        val look = when {
            working == null -> VoiceFace.Look.LISTENING
            paused -> VoiceFace.Look.PAUSED
            acting -> VoiceFace.Look.ACTING
            else -> VoiceFace.Look.THINKING
        }
        if (said.isNotEmpty()) return VoiceFace(look, VoiceFace.Line.Said(said), heard = hearing, since = working) to null
        if (working != null) {
            if (paused) return VoiceFace(look, VoiceFace.Line.Paused, hearing, working) to null
            val told = note?.takeIf { now < notedAt + NOTE_MS || actedAt <= notedAt }
            // A note stands until the next thing the task does, and long enough to be read.
            val change = if (told != null && actedAt > notedAt) notedAt + NOTE_MS else null
            return VoiceFace(look, told ?: does, hearing, working) to change
        }
        if (now < unlockedUntil) return VoiceFace(look, VoiceFace.Line.Unlocked, hearing) to unlockedUntil
        if (done != null) return done.face.copy(heard = hearing) to done.until
        if (closed) return null to null
        return VoiceFace(look, if (silenced) VoiceFace.Line.Silenced else VoiceFace.Line.Listening, hearing) to null
    }

    companion object {
        /** The design's: a finished task stands this long, and "Stopped" this long. */
        const val DONE_MS = 2_600L
        const val STOPPED_MS = 1_700L
        const val NOTE_MS = 1_500L
        const val WHY_MS = 6_000L
        const val UNLOCKED_MS = 4_000L
        const val READ_MS = 4_000L
        const val READ_CHAR_MS = 60L
        const val READ_MAX_MS = 20_000L

        /** The word a task ends with that was only to do something ([LoopContext.DONE]). */
        private val BARE_DONE = Regex("^[\\s*_\"']*done[\\s*_\"'.!]*$", RegexOption.IGNORE_CASE)
    }
}
