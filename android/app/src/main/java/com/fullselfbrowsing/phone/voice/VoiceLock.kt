package com.fullselfbrowsing.phone.voice

import kotlin.math.max
import kotlin.math.min

/**
 * The numbers of the voice lock. A score is how alike two signatures are: 1 for the same, about 0 for two strangers.
 * They come from 28 recorded meetings, heard once close to the mouth and once from the middle of the table. With them,
 * after a first command of about a second, the lock ignored 5 to 7 in 100 of the next twelve sentences of whoever gave
 * it, and 3 in 4 of everybody else's.
 */
internal object LockLimits {
    /** A piece of sound the model is asked about: 1.5 s. */
    const val PIECE = SAMPLE_RATE * 3 / 2
    /** From the beginning of one piece to that of the next: 0.75 s. */
    const val HOP = PIECE / 2
    /** One more piece ends with the sentence when this much of it, 0.3 s, is in no piece yet. */
    const val REST = SAMPLE_RATE * 3 / 10

    /** A sentence is heard from here on, and a short one from [HEARD_SHORT]. */
    const val HEARD = 0.30
    const val HEARD_SHORT = 0.25
    /** Until [START_MS] of the voice are learnt, any sentence is heard from here on: one command tells little of it. */
    const val HEARD_EARLY = 0.20
    /**
     * With a saved voice ([ListenTo.ME]) any sentence is heard from here on. In the 28 meetings, with 20 s of a voice saved
     * from another meeting, that let 93 to 98 in 100 of its owner's sentences of 1 to 4 s through, and 2 to 5 of anybody else's.
     *
     * Two hops in a row below it are cut out of a sentence that is heard, when all of them together are below [CLEAR]:
     * whoever talks on after the owner is not carried by the owner's score. Of what others said in a sentence of the
     * owner's, 6 to 7 in 100 seconds are left with that, and 18 to 19 without. The owner loses a part of 1 more in 100
     * sentences.
     */
    const val HEARD_SAVED = 0.40
    /** Less voice than this is a short sentence, which tells too little of who spoke. */
    const val SHORT_MS = 1_000

    /** Two hops in a row are clearly somebody else when each is below [STRANGE] and all of them together below [STRANGE_MEAN]. */
    const val STRANGE = 0.25
    const val STRANGE_MEAN = 0.20
    /**
     * What is left of a sentence after a cut is heard from here on, and so are two hops in a row of one that is too unlike
     * as a whole. A sentence that is still being spoken shows from here on.
     */
    const val CLEAR = 0.35

    /** A sentence with this much voice is enough to know whom to listen to. */
    const val FIRST_MS = 600
    /** From here on the voice is well known. No more than [MOST_MS] is learnt. */
    const val START_MS = 3_000
    const val MOST_MS = 60_000
    /** The pieces of a sentence that teaches the voice match each other at least so well: two voices do not. */
    const val AGREE = 0.25
    /** Until the voice is well known, the next sentence is added from here on: another person's would spoil what there is. */
    const val JOIN = 0.35
    /** Then a piece goes on teaching from here on. */
    const val SURE = 0.45

    /** The model answers within this, or the sentence is heard as if there were no lock. */
    const val LATE_MS = 1_000L
    /** So many checks in a row without an answer end the lock for this talk. A sentence is one, and a long one is one every 26 s. */
    const val FAILURES = 3
}

/** The signature [print] of the samples from [from] to [to] of a part of a sentence. Before 0 lies the end of the part before it. */
internal class Piece(val from: Int, val to: Int, val print: FloatArray)

/**
 * The voice of a talk as it was known at one moment, from [ms] of it, and [turn] tells it from one that was taken back. Or
 * the [saved] voice of the owner.
 */
internal class Known(val print: FloatArray, val ms: Int, val turn: Int = 0, val saved: Boolean = false) {
    /** From which score on a sentence is heard. */
    fun bar(short: Boolean): Double = when {
        saved -> LockLimits.HEARD_SAVED
        ms < LockLimits.START_MS -> LockLimits.HEARD_EARLY
        short -> LockLimits.HEARD_SHORT
        else -> LockLimits.HEARD
    }
}

/** What the lock makes of a part of a sentence. */
internal class Judged(
    /** The samples that are heard, in order. None: nobody it knows spoke. */
    val keep: List<IntRange>,
    /** How alike what is heard is to the voice it knows, or, with nothing heard, how alike all of it is. */
    val score: Double,
    /** It ends with [LockLimits.PIECE] or more of somebody else. */
    val strangeEnd: Boolean,
    /** Up to here somebody spoke who clearly is the voice it knows, in samples. */
    val clearTo: Int,
)

/**
 * The voice this talk belongs to: of whoever starts it. Their first sentence teaches it, and the next ones make it surer.
 * It is kept in memory only, and is gone with [wipe] when the talk ends. It tells a voice that clearly is another, and
 * nothing more: a recording of the voice it knows passes.
 *
 * It holds no sound, runs no model and knows no time. One thread.
 */
internal class VoiceLock {
    private var sum: FloatArray? = null
    private var learntMs = 0
    /** What the first sentences taught, each until it is [sorted]. */
    private val unsorted = mutableMapOf<Int, Taught>()
    private var turn = 0

    private class Taught(val print: FloatArray, val ms: Int)

    /** The voice it knows, or null before the first sentence that taught it one. */
    fun voice(): Known? = sum?.let(::unit)?.let { Known(it, learntMs, turn) }

    /** Whether [known] is still the voice of this talk, and what taught it was not taken back. */
    fun holds(known: Known): Boolean = known.turn == turn

    /** Nothing that taught the voice is sorted yet, so all of it may still be taken back. */
    val unsure: Boolean get() = learntMs > 0 && learntMs == unsorted.values.sumOf { it.ms }

    /**
     * Sentence [n] was heard, with [voiceMs] of voice in it, and teaches at once: whoever speaks right after the first
     * command is to be told from who gave it.
     */
    fun heard(n: Int, prints: List<FloatArray>, voiceMs: Int) {
        if (prints.isEmpty()) return
        val known = voice()
        if (known != null && known.ms >= LockLimits.START_MS) {
            // What grows on a voice that is taken back later would stay, and with it a television's.
            if (unsorted.isEmpty()) grow(prints)
            return
        }
        if (voiceMs < LockLimits.FIRST_MS || !agree(prints)) return
        if (known != null && prints.sumOf { alike(known.print, it) } / prints.size < LockLimits.JOIN) return
        val mean = FloatArray(prints[0].size) { i -> (prints.sumOf { it[i].toDouble() } / prints.size).toFloat() }
        unsorted[n] = Taught(mean, add(mean, voiceMs))
    }

    /**
     * What sentence [n] came to. One that was [ignored] takes back what it taught: a video that says nothing FSB should do,
     * a noise without a word in it, or what nobody could write down, which may have been either.
     */
    fun sorted(n: Int, ignored: Boolean) {
        val taught = unsorted.remove(n) ?: return
        if (!ignored) return
        learntMs -= taught.ms
        if (learntMs <= 0) return forget()
        sum?.let { all -> for (i in all.indices) all[i] -= taught.print[i] * taught.ms / 1000f }
    }

    /**
     * Forgets the voice. A sentence that began before is then compared with nobody, and lets whoever spoke it be heard. If
     * it [stands], what it began with still tells who spoke.
     */
    fun wipe(stands: Boolean = false) {
        if (stands) clear() else forget()
        unsorted.clear()
    }

    private fun forget() {
        clear()
        turn += 1
    }

    private fun clear() {
        sum?.fill(0f)
        sum = null
        learntMs = 0
    }

    private fun grow(prints: List<FloatArray>) {
        for (print in prints) {
            val known = voice() ?: return
            if (alike(known.print, print) >= LockLimits.SURE) add(print, HOP_MS)
        }
    }

    /** How much of [ms] it still had room for. */
    private fun add(print: FloatArray, ms: Int): Int {
        val share = min(ms, LockLimits.MOST_MS - learntMs)
        if (share <= 0) return 0
        val all = sum ?: FloatArray(print.size).also { sum = it }
        for (i in all.indices) all[i] += print[i] * share / 1000f
        learntMs += share
        return share
    }

    private fun agree(prints: List<FloatArray>): Boolean =
        prints.indices.all { a -> (0 until a).all { b -> alike(prints[a], prints[b]) >= LockLimits.AGREE } }

    companion object {
        private const val HOP_MS = LockLimits.HOP / (SAMPLE_RATE / 1000)

        /** Of two signatures of length 1. */
        fun alike(one: FloatArray, other: FloatArray): Double {
            var sum = 0.0
            for (i in one.indices) sum += one[i] * other[i].toDouble()
            return sum
        }

        /**
         * What of a part of a sentence, [end] samples long, is [voice]'s. Before it lie [lead] samples of the part before,
         * which are judged with it and never heard again. [bar]: from which score on it is heard.
         *
         * Each hop gets the mean of the pieces that cover it, and what is clearly somebody else's is cut out first, so
         * that a command is not lost to who talks on after it. With a [saved] voice each stretch of it has to be alike too.
         */
        fun judge(voice: FloatArray, pieces: List<Piece>, lead: Int, end: Int, bar: Double, saved: Boolean = false): Judged {
            val before = lead / LockLimits.HOP
            val hops = scores(voice, pieces, before, end)
            val kept = BooleanArray(hops.size) { true }
            val strange = runs(hops) { it < LockLimits.STRANGE }.filter { run -> run.map(hops::get).average() < LockLimits.STRANGE_MEAN }
            for (run in strange) for (hop in run) kept[hop] = false
            fun mine() = (before until hops.size).filter { kept[it] }
            val clear = max(bar, LockLimits.CLEAR)
            if (mine().isEmpty() || mine().map(hops::get).average() < (if (strange.isEmpty()) bar else clear)) {
                kept.fill(false)
                for (run in runs(hops) { it >= clear }) for (hop in run) kept[hop] = true
            } else if (saved) {
                for (run in runs(hops) { it < bar }) if (run.map(hops::get).average() < LockLimits.CLEAR) for (hop in run) kept[hop] = false
            }
            val mine = mine()
            val keep = mutableListOf<IntRange>()
            for (hop in mine) {
                val from = (hop - before) * LockLimits.HOP
                val last = min(from + LockLimits.HOP, end) - 1
                val touches = keep.lastOrNull()?.takeIf { it.last + 1 == from }
                if (touches != null) keep[keep.lastIndex] = touches.first..last else keep += from..last
            }
            return Judged(
                keep, mine.ifEmpty { (before until hops.size).toList() }.map(hops::get).average(),
                strangeEnd = strange.any { it.last == hops.lastIndex },
                clearTo = ((hops.indexOfLast { it >= clear } - before + 1) * LockLimits.HOP).coerceIn(0, end),
            )
        }

        private fun scores(voice: FloatArray, pieces: List<Piece>, before: Int, end: Int): DoubleArray {
            val alike = pieces.map { alike(voice, it.print) }
            val mean = alike.average()
            return DoubleArray(before + max(1, (end + LockLimits.HOP - 1) / LockLimits.HOP)) { hop ->
                val from = (hop - before) * LockLimits.HOP
                val to = min(from + LockLimits.HOP, end)
                var sum = 0.0
                var shared = 0
                for ((piece, score) in pieces.zip(alike)) {
                    val share = min(to, piece.to) - max(from, piece.from)
                    if (share <= 0) continue
                    sum += score * share
                    shared += share
                }
                if (shared > 0) sum / shared else mean
            }
        }

        /** Two hops or more in a row that all [match]. */
        private fun runs(hops: DoubleArray, match: (Double) -> Boolean): List<IntRange> {
            val found = mutableListOf<IntRange>()
            var from = -1
            for (hop in 0..hops.size) {
                val on = hop < hops.size && match(hops[hop])
                if (on && from < 0) from = hop
                if (!on && from >= 0) {
                    if (hop - from >= 2) found += from until hop
                    from = -1
                }
            }
            return found
        }
    }
}
