package com.fullselfbrowsing.phone.voice

/**
 * Learns one voice for "Only me" ([ListenTo.ME]) from sentences that its owner reads aloud. They are cut into the same
 * pieces as what is heard later ([LockedEar]), and the voice is the mean of them, if it is one voice.
 *
 * The phone hears a voice in another way while it plays sound ([Microphone]), so the first half is to be heard the one way
 * and the second half the other ([second]).
 *
 * It keeps no sound: a sentence goes when it is over, and the signatures of its pieces go with the result. All of it runs
 * on one thread.
 *
 * It does not wait for good ([QUIET_MS], [MOST_MS]): whoever speaks near a phone that was put down meanwhile is not its owner.
 */
internal class VoiceLearner(private val prints: VoicePrints, private val later: Later, private val show: Show) {
    interface Show {
        /** This much voice is learnt, of [SAVED_MS]. */
        fun learnt(ms: Int)
        /** It is over. [print] is the voice, or null when no one voice came of it: two spoke, or nobody for too long. */
        fun done(print: FloatArray?)
        /** It is over, because the model gives no answer on this phone. */
        fun broken()
    }

    private class Sentence(val frames: MutableList<FloatArray>) {
        val leadMs = frames.size * FRAME_MS
        var silentMs = 0
        var loudMs = 0
        var pitchedMs = 0
        /** Where the next piece begins, and where the last one ended, in samples. */
        var next = 0
        var asked = 0

        /** In samples, with the short silence that the ear hears after a last word too. */
        val end get() = (frames.size - (silentMs - VoiceLimits.TAIL_MS).coerceAtLeast(0) / FRAME_MS) * FRAME_SAMPLES
        val voiceMs get() = frames.size * FRAME_MS - leadMs - silentMs

        /** What is too short for a piece, or has too little of a voice, teaches nothing. */
        fun counts() = end >= LockLimits.PIECE && pitchedMs >= loudMs * VoiceLimits.MIN_VOICE_SHARE
    }

    private val detector = VoiceDetector()
    private val before = ArrayDeque<FloatArray>()
    private var onset = 0
    private var sentence: Sentence? = null
    private val told = mutableListOf<FloatArray>()
    private var learntMs = 0
    private var open = 0
    /** Enough was read, and the last answers are waited for. */
    private var read = false
    private var over = false

    /** The second half is being read. Asked on the microphone's thread too. */
    @Volatile var second = false
        private set

    private val most = later.run(MOST_MS) { settled(null) }
    private var idle: Pending = later.run(QUIET_MS) { settled(null) }

    /** Nothing more is wanted: what was learnt so far is forgotten. */
    fun close() {
        over = true
        most.cancel()
        idle.cancel()
        sentence = null
        before.clear()
        told.forEach { it.fill(0f) }
        told.clear()
    }

    /** Some sound is left out here, because it was no part of what is read. The next frame does not go on from the last. */
    fun gap() {
        if (over || read) return
        sentence?.let(::end)
        before.clear()
        onset = 0
    }

    /** The next 20 ms of sound, from -1 to 1. */
    fun frame(frame: FloatArray) {
        if (over || read) return
        val heard = detector.push(frame)
        val now = sentence
        if (now == null) waiting(frame, heard) else reading(now, frame, heard)
    }

    private fun waiting(frame: FloatArray, heard: FrameHeard) {
        before += frame
        if (before.size > VoiceLimits.PREROLL_MS / FRAME_MS) before.removeFirst()
        onset = if (heard.pitched) onset + FRAME_MS else maxOf(0, onset - FRAME_MS)
        if (onset < VoiceLimits.ONSET_MS) return
        sentence = Sentence(before.toMutableList())
        before.clear()
        onset = 0
    }

    private fun reading(now: Sentence, frame: FloatArray, heard: FrameHeard) {
        now.frames += frame
        if (heard.loud) now.loudMs += FRAME_MS
        if (heard.pitched) now.pitchedMs += FRAME_MS
        now.silentMs = if (heard.voiced) 0 else now.silentMs + FRAME_MS
        val counts = now.counts()
        if (counts) {
            while (now.next + LockLimits.PIECE <= now.end) {
                ask(now, now.next)
                now.next += LockLimits.HOP
            }
            show.learnt((learntMs + now.voiceMs).coerceAtMost(SAVED_MS))
        }
        // Halfway it is cut too, or whoever reads without a pause is never heard the other way. Not before it counts: cut off
        // sooner, the last sentence would teach nothing, and neither would any after it.
        if (now.silentMs >= PAUSE_MS || counts && learntMs + now.voiceMs >= (if (second) SAVED_MS else SAVED_MS / 2)) end(now)
    }

    private fun end(now: Sentence) {
        sentence = null
        if (!now.counts()) return
        if (now.end - now.asked >= LockLimits.REST) ask(now, now.end - LockLimits.PIECE)
        learntMs += now.voiceMs
        second = learntMs >= SAVED_MS / 2
        if (learntMs >= SAVED_MS) {
            read = true
            settle()
        }
    }

    private fun ask(now: Sentence, from: Int) {
        now.asked = from + LockLimits.PIECE
        open += 1
        idle.cancel()
        idle = later.run(QUIET_MS) { settled(null) }
        prints.ask(FloatArray(LockLimits.PIECE) { now.frames[(from + it) / FRAME_SAMPLES][(from + it) % FRAME_SAMPLES] }) { print ->
            if (over) return@ask
            if (print == null) {
                close()
                return@ask show.broken()
            }
            open -= 1
            told += print
            settle()
        }
    }

    private fun settle() {
        if (read && open == 0 && !over) settled(voice(told))
    }

    private fun settled(voice: FloatArray?) {
        if (over) return
        close()
        show.done(voice)
    }

    companion object {
        /** So much of a voice is learnt. From half of it, the lock refused its owner a third to a half more often. */
        const val SAVED_MS = 20_000
        /** Without more of a voice for so long it ends, and so it does after [MOST_MS] in all. A pass through the sentences takes about 40 s. */
        const val QUIET_MS = 60_000L
        const val MOST_MS = 180_000L
        /** A breath between two sentences. */
        const val PAUSE_MS = 500
        /**
         * What was read is put into two groups of pieces that are alike. Those of one person are at least so alike, also where
         * they were heard by two microphones. In the 28 meetings 1 in 100 recordings of one person were not, and 95 to 97 in
         * 100 of those where somebody else spoke a quarter of the time or half of it.
         */
        const val ONE = 0.55
        /** Of two groups that are not alike, a smaller one than this is a cough or a word of somebody else's, and is left out. */
        const val SHARE = 0.15

        /** The one voice in [prints], or null when there are two. */
        fun voice(prints: List<FloatArray>): FloatArray? {
            val (most, rest) = groups(prints).sortedByDescending { it.size }
            val voice = mean(most) ?: return null
            val other = mean(rest) ?: return voice
            return when {
                VoiceLock.alike(voice, other) >= ONE -> mean(prints)
                rest.size >= prints.size * SHARE -> null
                else -> voice
            }
        }

        /** Two groups around the two that are least alike. Each piece goes to the group it is nearer to, a few times over. */
        private fun groups(prints: List<FloatArray>): List<List<FloatArray>> {
            val pairs = prints.indices.flatMap { a -> (0 until a).map { b -> prints[a] to prints[b] } }
            var (one, other) = pairs.minByOrNull { (a, b) -> VoiceLock.alike(a, b) } ?: return listOf(prints, emptyList())
            var groups = prints to emptyList<FloatArray>()
            repeat(ROUNDS) {
                groups = prints.partition { VoiceLock.alike(it, one) >= VoiceLock.alike(it, other) }
                one = mean(groups.first) ?: return groups.toList()
                other = mean(groups.second) ?: return groups.toList()
            }
            return groups.toList()
        }

        private const val ROUNDS = 10

        private fun mean(prints: List<FloatArray>): FloatArray? =
            if (prints.isEmpty()) null else unit(FloatArray(prints[0].size) { i -> prints.sumOf { it[i].toDouble() }.toFloat() })
    }
}
