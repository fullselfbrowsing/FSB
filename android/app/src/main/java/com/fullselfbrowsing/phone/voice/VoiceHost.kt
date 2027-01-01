package com.fullselfbrowsing.phone.voice

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** What was heard, told to the session. */
internal sealed interface Heard {
    /** The user began sentence [n], or stopped speaking. */
    data class Speech(val on: Boolean, val n: Int) : Heard
    /** Sentence [n] so far, as two transcripts agree: its text and how many words it has. */
    data class Words(val n: Int, val text: String, val count: Int) : Heard
    /** Sentence [n], finished. [failed]: why its last words may be missing. */
    data class Final(
        val n: Int, val text: String, val failed: String?, val sound: Sound,
        /** It may be somebody else's: it can stop a task, and nothing else ([Heed.SHORT]). */
        val stopOnly: Boolean = false,
    ) : Heard
    /** What was heard since the last message and was no speech. */
    data class Noise(val count: Int, val ms: Int, val peak: Int, val rough: Double, val room: Int) : Heard
    /** Nobody has spoken for [VoiceLimits.IDLE_MS]. */
    data object Idle : Heard
    /** Listening is over: `refused` (the key, the credit or the model is no good) or `failing` (no answers), and [reason]. */
    data class Closed(val why: String, val reason: String?) : Heard
}

/** The numbers of a sentence, for the log. No word is among them. */
internal data class Sound(
    val ms: Int, val loudMs: Int, val pitchedMs: Int, val peak: Int, val room: Int,
    val noSpeech: Double? = null, val logprob: Double? = null, val language: String? = null,
    /** Why it is taken for nothing the user said ([SpeechText.silenceReason], or [VoiceHost.OTHER_VOICE]), or null. */
    val dropped: String? = null,
    /** What the voice lock made of it, with a lock. */
    val verdict: Verdict? = null,
    /** How long its last words took to be written down, from the moment it was over. */
    val writtenMs: Long = 0,
)

/** Work that takes its turn: each piece starts once the one before it has said that it is done. */
internal class Turns {
    private val waiting = ArrayDeque<(() -> Unit) -> Unit>()
    private var busy = false

    fun add(work: (done: () -> Unit) -> Unit) {
        waiting += work
        next()
    }

    private fun next() {
        while (!busy) {
            val work = waiting.removeFirstOrNull() ?: return
            busy = true
            var over = false
            work {
                if (!over) {
                    over = true
                    busy = false
                    next()
                }
            }
        }
    }
}

/**
 * The ear of continuous voice: it finds where speech begins and ends in what the microphone gives, and has it turned into
 * words sentence by sentence. Nothing is sent while nobody speaks. What the words mean is [VoiceSession]'s business.
 *
 * One for each time voice is on. Everything here runs on one thread, the one [frame] is called on.
 *
 * It is the part of `extension/offscreen/voice-host.js` that continuous mode uses.
 */
internal class VoiceHost(
    languages: Collection<String>,
    private val transcriber: Transcriber,
    private val clock: () -> Long = { System.nanoTime() / 1_000_000 },
    /** Listens to one voice, while its user wants that. It has no default, so that nobody leaves it out unnoticed. */
    private val locked: LockedEar?,
    private val tell: (Heard) -> Unit,
) {
    /** The end of a sentence, all that the next one has to know of it. */
    private class End {
        /** The sentence was written down to its very end. */
        var written = false
    }

    private class Sentence(
        val n: Int, var frames: MutableList<FloatArray>, onset: Int,
        /** How long nobody whom the user wants heard had spoken as it began. */
        var quietMs: Int,
    ) {
        /** What the voice lock makes of it, with a lock. */
        var ear: LockedEar.Sentence? = null
        /** How much of the piece being spoken was in its last transcript, in samples, with a lock that ignores others. */
        var sent = 0
        /** Something of it was heard. Until then it may be nobody the user wants heard. */
        var known = false
        /**
         * Only the saved voice is to be heard, and of a part of it nobody can say whose it was. All of it is dropped then:
         * what is left could say something else, without a "but don't send it" at its end.
         */
        var unsure = false
        val end = End()
        /** Of the sentence before, where this one begins with the last [shared] samples of it ([finishUnder]). */
        var follows: End? = null
        var shared = 0
        /** What the lock made of it: of the last part that was heard, or of the first where none was. */
        var verdict: Verdict? = null
        val pieces = mutableListOf<String>()
        /** The last transcript of the piece being spoken. */
        var heard = ""
        /** Pitch since the last transcript was asked for. */
        var fresh = onset
        var silentMs = 0
        var ms = onset
        var loudMs = onset
        var loudSinceMs = 0
        var pitchedMs = onset
        var voicedMs = onset
        var sinceMs = 0
        var peak = 0.0
        var agreement = Agreement()
        var call: Pending? = null
        /** Tells an answer for the piece at hand from one for a piece that is finished. */
        var asked = 0

        fun soFar() = if (unsure) "" else pieces.fold("", SpeechText::join)
        fun hasVoice() = pitchedMs >= VoiceLimits.MIN_VOICE_MS && pitchedMs >= loudMs * VoiceLimits.MIN_VOICE_SHARE
        fun clip() = SpeechText.Clip(voicedMs / 1000.0, peak < QUIET_DB)
        fun drop() {
            asked += 1
            call?.cancel()
            call = null
        }
    }

    private class Noises { var count = 0; var ms = 0; var peak = 0.0; var rough = 1.0 }

    /** The languages of the user. A longer sentence shows which others are spoken here. */
    private val languages = languages.toMutableSet()
    private val detector = VoiceDetector()
    private val before = ArrayDeque<FloatArray>()
    /** How many frames [before] may still hold beyond [VoiceLimits.PREROLL_MS], since somebody else was speaking. */
    private var spare = 0
    /** How many of the first of [before] are also in the sentence before, whose end is [under]. */
    private var shared = 0
    private var under: End? = null
    private val tail = Turns()
    private var onset = 0
    private var count = 0
    private var sentence: Sentence? = null
    /** The finished piece whose words are being asked for. */
    private var settling: Pending? = null
    private var failures = 0
    private var quietMs = 0
    private var room = 0.0
    private var sound = Noises()
    private var noise = Noises()
    private var gapMs = 0
    private var over = false

    /** Off at once. What is still being heard is dropped, and nothing more is told. */
    fun close() {
        if (over) return
        over = true
        sentence?.drop()
        sentence = null
        settling?.cancel()
        settling = null
        locked?.close()
    }

    /** Everybody is heard until voice ends, with what is being said now. */
    fun open() {
        if (!over) locked?.open()
    }

    private fun end(why: String, reason: String?) {
        if (over) return
        reportNoise()
        close()
        tell(Heard.Closed(why, reason))
    }

    /** The next 20 ms of sound, from -1 to 1. */
    fun frame(frame: FloatArray) {
        if (over) return
        val heard = detector.push(frame)
        room = heard.room
        val sentence = sentence
        if (sentence == null) waiting(frame, heard) else speaking(sentence, frame, heard)
    }

    private fun waiting(frame: FloatArray, heard: FrameHeard) {
        before += frame
        while (before.size > VoiceLimits.PREROLL_MS / FRAME_MS + spare) {
            before.removeFirst()
            shared = max(0, shared - 1)
        }
        spare = max(0, spare - 1)
        onset = if (heard.pitched) onset + FRAME_MS else max(0, onset - FRAME_MS)
        quietMs += FRAME_MS
        countNoise(heard)
        if (onset >= VoiceLimits.ONSET_MS) return begin()
        if (quietMs >= VoiceLimits.IDLE_MS) {
            quietMs = 0
            reportNoise()
            tell(Heard.Idle)
        }
    }

    private fun begin() {
        reportNoise()
        sound = Noises()
        count += 1
        // After a sentence that somebody else talked over, more is held than what comes before a voice, and that is voice too.
        val leadMs = min(before.size * FRAME_MS, VoiceLimits.PREROLL_MS)
        sentence = Sentence(count, before.toMutableList(), onset, quietMs).also {
            it.ear = locked?.begin(count, it.frames, leadMs)
            it.follows = under.takeIf { shared > 0 }
            it.shared = shared * FRAME_SAMPLES
        }
        before.clear()
        spare = 0
        shared = 0
        onset = 0
        tell(Heard.Speech(true, count))
    }

    private fun speaking(sentence: Sentence, frame: FloatArray, heard: FrameHeard) = with(sentence) {
        sinceMs += FRAME_MS
        ms += FRAME_MS
        if (heard.loud) loudSinceMs += FRAME_MS
        if (heard.pitched) {
            pitchedMs += FRAME_MS
            fresh += FRAME_MS
        }
        if (heard.voiced) {
            voicedMs += FRAME_MS
            loudMs += loudSinceMs // up to here: a breath after the last word does not count
            loudSinceMs = 0
            silentMs = 0
            peak = max(peak, heard.over)
        } else silentMs += FRAME_MS // a breath after the last word is silence too
        frames += frame
        val ear = ear
        ear?.grown(silentMs)
        if (ms % SHUT_EVERY_MS == 0 && locked?.shuts(ear) == true) {
            unsure = true
            known = true // it was heard until now, so it was no silence
            return finish(this)
        }
        val endMs = if (SpeechText.endsSentence(this.heard)) VoiceLimits.END_AFTER_STOP_MS else VoiceLimits.END_MS
        when {
            silentMs >= endMs -> finish(this)
            // A video that never pauses would hold the user's command back.
            ear?.over == true -> finishUnder(this, ear.judgedTo)
            // All of a sentence that is lost is dropped at its end, and that of a television has none.
            frames.size * FRAME_MS >= VoiceLimits.CUT_MS -> if (ear != null && (ear.nobody || unsure && ms >= VoiceLimits.IDLE_MS)) finishUnder(this, ear.judgedTo) else {
                finishPiece(this, last = false)
                sinceMs = 0
            }
            call == null && sinceMs >= Transcription.PARTIAL_EVERY_MS && more(this) && hasVoice() -> partial(this)
        }
    }

    /** Whether there is more to write down than last time. With a lock that is more of the voice it knows, not more sound. */
    private fun more(sentence: Sentence): Boolean {
        if (sentence.unsure) return false
        val ear = sentence.ear?.takeIf { it.acts } ?: return sentence.fresh >= VoiceLimits.MIN_VOICE_MS
        return ear.passed.sumOf { it.last - it.first + 1 } > sentence.sent
    }

    // ---- what was no speech ----

    private fun countNoise(heard: FrameHeard) {
        if (heard.loud) {
            sound.ms += FRAME_MS
            sound.peak = max(sound.peak, heard.over)
            sound.rough = min(sound.rough, heard.rough)
            gapMs = 0
            return
        }
        gapMs += FRAME_MS
        if (sound.ms == 0 || gapMs < VoiceLimits.NOISE_GAP_MS) return
        noise.count += 1
        noise.ms += sound.ms
        noise.peak = max(noise.peak, sound.peak)
        noise.rough = min(noise.rough, sound.rough)
        sound = Noises()
    }

    /** Told only when there is something else to say. */
    private fun reportNoise() {
        val was = noise
        noise = Noises()
        if (was.count > 0) tell(Heard.Noise(was.count, was.ms, was.peak.roundToInt(), (was.rough * 100).roundToInt() / 100.0, room.roundToInt()))
    }

    // ---- words ----

    /** Ends listening when the reply says the key, the credit or the model is no good. */
    private fun refused(reply: Transcript): Boolean {
        if (reply !is Transcript.Failed || !Transcription.isRefusal(reply.reason)) return false
        end("refused", reply.reason)
        return true
    }

    private fun silence(reply: Transcript.Said, clip: SpeechText.Clip): String? =
        SpeechText.silenceReason(reply.text, clip, reply.noSpeech, reply.logprob, reply.language, languages)

    /** The sentence so far, sent again. */
    private fun partial(sentence: Sentence) = with(sentence) {
        sinceMs = 0
        fresh = 0
        asked += 1
        val mine = asked
        val passed = ear?.takeIf { it.acts }?.passed
        sent = passed?.sumOf { it.last - it.first + 1 } ?: 0
        // An answer can come before the call is there to be kept, so it is told by its number.
        var answered = false
        val sent = transcriber.ask(joined(frames).only(passed), Transcription.PARTIAL_TIMEOUT_MS) { reply ->
            answered = true
            if (over || asked != mine) return@ask // finished or cut meanwhile
            call = null
            if (refused(reply) || reply !is Transcript.Said) return@ask
            if (silence(reply, clip()) != null) return@ask
            heard = reply.text
            val agreed = agreement.add(reply.text)
            if (!agreed.grew) return@ask
            val before = soFar()
            tell(Heard.Words(n, SpeechText.join(before, agreed.text), agreed.count + SpeechText.words(before).size))
        }
        if (!answered) call = sent
    }

    /** What a finished piece came to: its words, or [heard] with the reason nobody could say better. */
    private class Settled(val text: String, val failed: String? = null, val reply: Transcript.Said? = null, val dropped: String? = null)

    private fun settle(heard: String, clip: FloatArray, voice: SpeechText.Clip, again: Boolean, done: (Settled) -> Unit) {
        settling = transcriber.ask(clip, Transcription.FINAL_TIMEOUT_MS) { reply ->
            if (over) return@ask
            settling = null
            if (reply is Transcript.Failed) {
                if (again && reply.reason in PASSING) return@ask settle(heard, clip, voice, false, done)
                if (refused(reply)) return@ask
                failures += 1
                return@ask done(Settled(heard, failed = reply.reason)) // the last words heard are better than none
            }
            failures = 0
            val said = reply as Transcript.Said
            val dropped = silence(said, voice)
            if (dropped == null && said.language != null && voice.seconds >= SpeechText.SHORT_CLIP_SECONDS) languages += said.language
            done(Settled(if (dropped == null) said.text else "", reply = said, dropped = dropped))
        }
    }

    /** Has the words of a finished piece written down. Pieces settle in the order they were spoken. */
    private fun finishPiece(sentence: Sentence, last: Boolean) {
        sentence.drop()
        val from = clock()
        val extra = if (last) max(0, (sentence.silentMs - VoiceLimits.TAIL_MS) / FRAME_MS) else 0
        val clip = joined(sentence.frames.dropLast(extra))
        val heard = sentence.heard
        val voice = sentence.clip()
        val sound = soundOf(sentence)
        val place = sentence.pieces.size
        sentence.pieces += heard // until its own transcript is there
        sentence.frames = mutableListOf()
        sentence.sent = 0
        sentence.heard = ""
        sentence.agreement = Agreement()
        val closed = sentence.ear?.run { if (last) last(clip.size) else next(clip.size, sentence.frames) }
        fun settled(settled: Settled, stopOnly: Boolean = false, toEnd: Boolean = false) {
            sentence.pieces[place] = settled.text
            if (!last) return
            sentence.end.written = toEnd && settled.text.isNotEmpty() && settled.failed == null
            val reply = settled.reply
            tell(Heard.Final(sentence.n, sentence.soFar(), settled.failed,
                sound.copy(noSpeech = reply?.noSpeech, logprob = reply?.logprob, language = reply?.language, dropped = settled.dropped,
                    verdict = sentence.verdict, writtenMs = clock() - from),
                stopOnly = stopOnly))
            if (failures >= VoiceLimits.FAILURES) end("failing", settled.failed)
        }
        fun write(verdict: Verdict?, done: () -> Unit) {
            val keep = verdict?.keep
            // If the one before was heard to its end after all, what both of them hold is not written down twice.
            val twice = place == 0 && sentence.follows?.written == true
            val mine = clip.only(if (twice) (keep ?: listOf(clip.indices)).past(sentence.shared) else keep)
            val part = if (mine.size == clip.size) voice else voice.copy(seconds = voice.seconds * mine.size / clip.size)
            fun written(words: Settled) {
                settled(words, stopOnly = verdict?.heed == Heed.SHORT, toEnd = keep == null || keep.last().last == clip.lastIndex)
                done()
            }
            if (mine.isEmpty()) written(Settled("")) else settle(heard, mine, part, again = true, ::written)
        }
        tail.add { done ->
            if (over) return@add done()
            fun drop() {
                // Somebody else's sentence is silence: a video does not keep the microphone open.
                if (last && !sentence.known) quiet(sentence.quietMs + sentence.ms)
                settled(Settled("", dropped = if (sentence.known && !sentence.unsure) null else OTHER_VOICE))
                done()
            }
            if (sentence.unsure) {
                if (last) explain(sentence)
                return@add drop()
            }
            if (closed == null) return@add write(null, done)
            closed.verdict { verdict ->
                if (over) return@verdict done()
                val heed = verdict.heed
                if (heed == Heed.UNSURE) sentence.unsure = true
                if (!heed.drops && heed != Heed.SHORT) sentence.known = true
                if (sentence.verdict == null || !heed.drops || sentence.unsure) sentence.verdict = verdict
                if (heed.drops) return@verdict drop()
                if (last && !sentence.known) quiet(sentence.quietMs + sentence.ms)
                write(verdict, done)
            }
        }
    }

    /** Nothing comes of all that was said because a part of it could not be judged, and the pill says so now that it is over. */
    private fun explain(done: Sentence) {
        if (done.unsure && done.verdict?.heed == Heed.UNSURE) done.ear?.dropped()
    }

    /** For [ms] nobody spoke whom the user wants heard. The next sentence may have begun before that was known. */
    private fun quiet(ms: Int) {
        val now = sentence
        if (now != null) now.quietMs += ms else quietMs += ms
    }

    private fun finish(done: Sentence) {
        sentence = null
        quietMs = 0
        tell(Heard.Speech(false, done.n))
        if (done.hasVoice()) return finishPiece(done, last = true)
        done.drop()
        done.ear?.drop()
        val sound = soundOf(done).copy(dropped = "no_voice")
        // What was agreed on in earlier pieces, if anything, is still a sentence.
        tail.add { next ->
            if (!over) {
                // A cough in front of a television does not keep the microphone open either.
                if (done.ear != null && !done.known) quiet(done.quietMs + done.ms)
                explain(done)
                tell(Heard.Final(done.n, done.soFar(), null, sound.copy(verdict = done.verdict)))
            }
            next()
        }
    }

    /**
     * Ends a sentence that somebody else talks over, [judged] samples into the piece at hand: up to there it is known who
     * spoke. The user may just have begun the next one, so the last of the sound is kept for it, and what is not judged
     * yet is that one's alone. The rest of what is kept is in both, and is cut out of this one, unless the voice it is
     * compared with is taken back.
     */
    private fun finishUnder(done: Sentence, judged: Int) {
        val frames = done.frames.takeLast(LockLimits.PIECE / FRAME_SAMPLES)
        val unjudged = done.frames.size - judged / FRAME_SAMPLES
        done.frames.subList(judged / FRAME_SAMPLES, done.frames.size).clear()
        done.silentMs = 0
        finish(done)
        before += frames
        shared = max(0, frames.size - unjudged)
        under = done.end
        spare = max(0, before.size - VoiceLimits.PREROLL_MS / FRAME_MS)
    }

    private fun soundOf(sentence: Sentence) =
        Sound(sentence.ms, sentence.loudMs, sentence.pitchedMs, sentence.peak.roundToInt(), room.roundToInt())

    companion object {
        /** Why a sentence has no words: it was not the voice the lock knows, or nobody could say whether it was. */
        const val OTHER_VOICE = "other_voice"
        /** So often it is asked whether Settings still let whoever speaks be heard. */
        private const val SHUT_EVERY_MS = 500
        /** Barely above the room. */
        private const val QUIET_DB = 15
        private val PASSING = setOf("timeout", "network", "unavailable")

        /** What of a sound is in [ranges], or all of it without any. */
        private fun FloatArray.only(ranges: List<IntRange>?): FloatArray {
            if (ranges == null || ranges.singleOrNull() == indices) return this
            val some = FloatArray(ranges.sumOf { it.last - it.first + 1 })
            var at = 0
            for (range in ranges) {
                copyInto(some, at, range.first, range.last + 1)
                at += range.last - range.first + 1
            }
            return some
        }

        /** What of these ranges comes after the first [from] samples. */
        private fun List<IntRange>.past(from: Int) = mapNotNull { (max(it.first, from)..it.last).takeUnless(IntRange::isEmpty) }

        private fun joined(frames: List<FloatArray>): FloatArray {
            val all = FloatArray(frames.sumOf { it.size })
            var at = 0
            for (frame in frames) {
                frame.copyInto(all, at)
                at += frame.size
            }
            return all
        }
    }
}
