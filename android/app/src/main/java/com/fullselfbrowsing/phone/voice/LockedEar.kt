package com.fullselfbrowsing.phone.voice

/** Whom voice listens to, by [code] in [VoiceLockStore]. */
internal enum class ListenTo(val code: String) {
    /** The owner of this phone, whose voice is saved ([VoiceLockStore]). */
    ME("me"),
    /** Whoever starts the talk ([VoiceLock]). */
    STARTER("starter"),
    EVERYONE("everyone");

    companion object {
        /** What a phone listens to whose owner never chose. */
        val DEFAULT = EVERYONE
    }
}

/** What the voice lock makes of a part of a sentence, by [code] for the log. */
internal enum class Heed(val code: String) {
    /** The voice it knows. */
    HEARD("heard"),
    /** No voice is known yet, so everybody is heard. */
    LEARNING("learning"),
    /** The phone plays sound, and hears in a way the voice was not learnt in: everybody is heard. */
    ASIDE("aside"),
    /** The user let everybody be heard. */
    OPEN("open"),
    /** The model gave no answer: everybody is heard. */
    FAILED("failed"),
    /** Too short to tell, and unlike the voice it knows: it can stop a task, and nothing else. */
    SHORT("short"),
    /** Somebody else. No more of it is sent, but what passed for the voice it knows while it was being spoken was sent already. */
    OTHER("other"),
    /** Only the saved voice is to be heard, and the model gave no answer, or no voice is saved. Nobody is heard. */
    UNSURE("unsure");

    /** Nothing of it is sent. */
    val drops: Boolean get() = this == OTHER || this == UNSURE
}

/**
 * [heed] for a part of a sentence, and how alike it was to the voice the lock knows, of which it had heard [knownMs].
 * [keep]: what of it is sent, or null for all of it.
 */
internal class Verdict(val heed: Heed, val score: Double?, val keep: List<IntRange>?, val knownMs: Int? = null)

/**
 * The voice lock of one talk, for the ear ([VoiceHost]): it has each sentence compared with the voice the talk belongs to
 * while it is being spoken, and says what of it is heard.
 *
 * Nothing waits for the model for longer than [LockLimits.LATE_MS]. Where it does not answer, the sentence is heard: a
 * lock that fails must not take the user's voice away. With the saved voice of [ListenTo.ME] it is the other way round:
 * what is not known to be the user's is never heard, and nothing but Settings ends that. That voice is known from the
 * first word, whatever the phone plays, and no sentence changes it.
 *
 * Everything runs on the voice's thread.
 */
internal class LockedEar(
    /** Whom the user wants heard. Asked as each sentence begins. */
    private val whom: () -> ListenTo,
    /** The voice that is saved for [ListenTo.ME], or null when there is none to be had. */
    private val saved: () -> Known?,
    private val prints: VoicePrints,
    private val later: Later,
    /** Whether a task works, so that there is something to stop. */
    private val working: () -> Boolean,
    /** Whether the phone plays sound, or did a moment ago. */
    private val aside: () -> Boolean,
    private val clock: () -> Long,
    private val show: Show,
) {
    /** What the pill shows of the lock. */
    interface Show {
        /** Whoever speaks is not known to be the voice of this talk, or somebody else speaks now, or no more. The pill does not move for them. */
        fun unknown(on: Boolean)
        /** The model gave no answer, so the lock could not do its work. */
        fun failed()
    }

    private val lock = VoiceLock()
    /** The user let everybody be heard, or the model failed too often: no lock until the talk ends. */
    private var off = false
    /** The talk is over. A check that is still under way then says nothing. */
    private var closed = false
    private var failures = 0
    /** The verdict on somebody who sounds like another, until the voice it was compared with is sorted. */
    private var parked: (() -> Unit)? = null

    val on: Boolean get() = whom().let { it == ListenTo.ME || it == ListenTo.STARTER && !off }
    /** Whether [open] would let more people be heard. */
    val opens: Boolean get() = !off && whom() == ListenTo.STARTER

    /** Everybody is heard from here on, until the talk ends, with what is being said now. The saved voice stays the only one. */
    fun open() {
        if (whom() == ListenTo.ME) return
        off = true
        lock.wipe()
        resume()
    }

    /** What sentence [n] came to. [ignored]: nothing, because it was not meant for FSB or no word of it was written down. */
    fun sorted(n: Int, ignored: Boolean) {
        lock.sorted(n, ignored)
        if (!lock.unsure) resume()
    }

    /** Not at once: whoever says how a sentence was sorted is not done with it yet. */
    private fun resume() {
        val verdict = parked ?: return
        parked = null
        later.run(0, verdict)
    }

    /** The talk is over: the voice is forgotten. */
    fun close() {
        closed = true
        off = true
        lock.wipe()
        parked = null
    }

    /** Sentence [n] begins with [frames], the first [leadMs] of which came before the voice. Null without a lock. */
    fun begin(n: Int, frames: List<FloatArray>, leadMs: Int): Sentence? {
        val whom = whom()
        // Only me lets nobody in who was ignored a moment ago: a stranger's sentence may still wait for its verdict.
        if (whom != ListenTo.STARTER || off) lock.wipe(stands = whom == ListenTo.ME)
        return when {
            whom == ListenTo.ME -> Sentence(n, frames, leadMs, mine = true)
            whom == ListenTo.STARTER && !off -> Sentence(n, frames, leadMs, mine = false)
            else -> null
        }
    }

    /** Settings let only the saved voice be heard by now, and [sentence] began before that. It may be one that never ends. */
    fun shuts(sentence: Sentence?): Boolean = whom() == ListenTo.ME && sentence?.mine != true

    /**
     * One sentence, whose [frames] grow while it is spoken. That of a television can last for minutes, so each part of it
     * is compared with the voice that is known as the part begins, and a sound of the phone's lets only that part through.
     * [mine]: only the saved voice is heard in all of it.
     */
    inner class Sentence(private val n: Int, frames: List<FloatArray>, private val leadMs: Int, val mine: Boolean) {
        private val owner: Known? = if (mine) saved() else null
        private var part = Part(frames, FloatArray(0))
        /** The pill shows nothing of whoever speaks. */
        private var hidden = false
        private var acted = false
        private var ended = false
        private val taught = mutableListOf<FloatArray>()
        private var taughtMs = 0
        private var ms = 0
        /** Something of it was heard in the parts before, as far as is known yet. */
        private var known = false
        /** Of a part before nobody can say whose it was. */
        private var unsure = false

        init {
            watch()
        }

        /** Whether somebody else is ignored in the part at hand. */
        val acts: Boolean get() = mine || part.voice != null && !off && !part.beside && !part.failed

        /** What of the part at hand is known to be the voice the lock knows, in samples from the part's beginning. */
        val passed: List<IntRange> get() = part.passed

        /** How far the part at hand is judged, in samples. */
        val judgedTo: Int get() = if (blind) part.frames.size * FRAME_SAMPLES else part.judgedTo

        /** Nobody the lock knows has spoken in the part at hand. */
        val nobody: Boolean get() = acts && (blind || part.judged != null && !part.heard)

        /** Only the saved voice is to be heard, and whether it spoke is not known of any part so far: all of it is dropped. */
        private val blind: Boolean get() = mine && !known && (owner == null || part.failed) && part.judged?.keep.isNullOrEmpty()

        /** The user has spoken, and somebody else talks on. */
        val over: Boolean get() = acts && part.judged?.let { it.strangeEnd && (known || it.keep.isNotEmpty()) } == true

        /** One more frame is there, after [silentMs] without a voice. */
        fun grown(silentMs: Int) {
            if (!part.beside && part.frames.size % ASIDE_FRAMES == 0) part.beside = beside()
            part.grown(silentMs)
            watch()
        }

        private fun beside() = !mine && aside()

        /** Only the saved voice is to be heard, and of some of it nobody can say whose it was. Nothing comes of it, so nothing shows. */
        private val lost: Boolean get() = mine && (unsure || part.failed)

        /** Nobody is known as somebody begins to speak, and once everybody is heard, nobody is hidden. */
        private fun watch() {
            if (lost) return hide(true)
            if (acts == acted) return
            acted = acts
            hide(acted)
        }

        /** The pill moves once some of it is the voice the lock knows, for as long as that one speaks. */
        private fun judged() {
            if (acts && !ended) hide(lost || part.passed.isEmpty() || part.quiet)
        }

        private fun hide(now: Boolean) {
            if (now == hidden) return
            hidden = now
            show.unknown(now)
        }

        /** The part at hand is over after [samples], and [frames] will hold the next. The verdict on it is asked for in its turn. */
        fun next(samples: Int, frames: List<FloatArray>): Closed {
            val done = Closed(part, samples, last = false)
            known = known || !acts || part.heard
            part = Part(frames, part.end(samples))
            return done
        }

        /** The sentence is over, [samples] into the part at hand. */
        fun last(samples: Int): Closed = Closed(part, samples, last = true).also { drop() }

        /** Nobody speaks it any more. */
        fun drop() {
            ended = true
            hide(false)
        }

        /** All of it is dropped for a part that could not be judged. That was said at the time, which may be long ago. */
        fun dropped() = show.failed()

        /** A part that is over. */
        inner class Closed(private val part: Part, private val samples: Int, private val last: Boolean) {
            private val at = clock()
            init {
                part.close(samples)
                ms += samples / (SAMPLE_RATE / 1000)
            }

            /** Says what is heard of it, once the model has answered or its time is up. */
            fun verdict(done: (Verdict) -> Unit) = part.settled(at) {
                val told = judge()
                if (closed) return@settled done(told)
                val against = !mine && samples > 0 && (told.heed == Heed.OTHER || told.heed == Heed.SHORT || told.heed == Heed.HEARD && !whole(told))
                // All it was compared with may be a television's, which is taken back in a moment, and this the user's command,
                // or what was cut out of it.
                if (against && lock.unsure) parked = { decide(if (off || part.voice == null) judge() else told, done) }
                else decide(told, done)
            }

            /** The voice was heard from beginning to end, with nobody else cut out. */
            private fun whole(told: Verdict) = told.heed == Heed.HEARD && told.keep == listOf(0 until samples)

            private fun decide(told: Verdict, done: (Verdict) -> Unit) {
                if (told.heed == Heed.UNSURE) unsure = true
                // Where somebody else was cut out, the pieces beside that hold both voices, and would teach both.
                if (told.heed == Heed.LEARNING || whole(told)) {
                    taught += part.prints()
                    taughtMs += samples / (SAMPLE_RATE / 1000)
                }
                // Each part counts: the sentence of a television that never pauses has no last one.
                if (told.heed != Heed.OPEN && samples > 0) counted(part.failed || mine && owner == null, mine)
                if (last && !off && !mine) lock.heard(n, taught, voice(taughtMs))
                done(told)
            }

            /** How much voice is in [ms] of sound. */
            private fun voice(ms: Int) = ms - leadMs - VoiceLimits.TAIL_MS

            private fun judge(): Verdict {
                val pieces = part.pieces()
                val voice = part.voice
                val beside = part.beside
                if (off && !mine) return Verdict(Heed.OPEN, null, null)
                // The user's last word was the last of the part before, and this one is empty.
                if (samples == 0) return Verdict(Heed.OTHER, null, emptyList())
                val short = voice(ms) < LockLimits.SHORT_MS
                val failed = part.failed || pieces.isEmpty()
                if (mine && (failed || voice == null)) return if (short && working()) Verdict(Heed.SHORT, null, null) else Verdict(Heed.UNSURE, null, emptyList())
                if (failed) return Verdict(Heed.FAILED, null, null)
                if (voice == null) return Verdict(if (beside) Heed.ASIDE else Heed.LEARNING, null, null)
                val judged = VoiceLock.judge(voice.print, pieces, part.lead.size, samples, voice.bar(short), voice.saved)
                val (heed, keep) = when {
                    beside -> Heed.ASIDE to null
                    judged.keep.isNotEmpty() -> Heed.HEARD to judged.keep
                    short && working() -> Heed.SHORT to null
                    else -> Heed.OTHER to emptyList()
                }
                return Verdict(heed, judged.score, keep, voice.ms)
            }
        }

        /** A part of the sentence, in pieces. [lead] is the end of the part before it, which is only judged. */
        inner class Part(val frames: List<FloatArray>, val lead: FloatArray) {
            private var known: Known? = null
            /**
             * What it is compared with, or null while no voice is known. It stays the same to the end of the part, and once it
             * was taken back the part is compared with nobody.
             */
            val voice: Known? get() = if (mine) owner else (known ?: lock.voice().also { known = it })?.takeIf(lock::holds)
            /** The phone played sound while it was spoken, and that changes who is heard. */
            var beside = beside()
            private val grid = mutableListOf<Asked>()
            /** The piece that ends where the voice did. A voice that goes on takes it away again. */
            private var end: Asked? = null
            private var next = -lead.size
            private var waiting: (() -> Unit)? = null

            /** What the answers so far make of it. */
            var judged: Judged? = null
                private set
            var judgedTo = 0
                private set
            /** Something of it would be heard if it ended there. */
            var heard = false
                private set
            /** What of it shows while it is being spoken: not somebody half alike who talks on. */
            var passed: List<IntRange> = emptyList()
                private set
            /** Whom the lock knows has not spoken for a piece of it. */
            val quiet: Boolean get() = judged?.let { judgedTo - it.clearTo >= LockLimits.PIECE } == true

            private val asked: List<Asked> get() = grid + listOfNotNull(end)
            val failed: Boolean get() = asked.any(Asked::failed)
            /** One missing answer decides, so the others are not waited for. */
            private val told: Boolean get() = failed || asked.none { it.open }

            fun grown(silentMs: Int) {
                for (piece in asked) if (piece.open && clock() - piece.at > LockLimits.LATE_MS) piece.failed = true
                if (failed) return // it is heard, whatever a model that is too slow already would say of the rest
                if (silentMs == 0) end = null
                val samples = frames.size * FRAME_SAMPLES
                if (silentMs <= VoiceLimits.TAIL_MS) while (next + LockLimits.PIECE <= samples) {
                    val piece = Asked(next, next + LockLimits.PIECE, clock())
                    grid += piece
                    next += LockLimits.HOP
                    ask(piece)
                }
                // The sound that is sent ends here if nobody goes on, so the answer can be there when the sentence is over.
                if (silentMs == VoiceLimits.TAIL_MS) rest(samples)
            }

            fun close(samples: Int) {
                // Cut off at what was judged, it does not wait for a piece that goes on past that.
                grid.removeAll { it.open && it.to > samples }
                if (!failed && end?.to != samples) rest(samples)
            }

            /** Asks about what no other piece holds, up to [to]. */
            private fun rest(to: Int) {
                end = when {
                    lead.isEmpty() && to < LockLimits.PIECE -> Asked(0, to, clock())
                    to - (grid.lastOrNull()?.to ?: 0) >= LockLimits.REST -> Asked(to - LockLimits.PIECE, to, clock())
                    else -> null
                }
                end?.let(::ask)
            }

            private fun ask(piece: Asked) {
                val sound = sound(piece.from, piece.to)
                // Too short a sound is heard over and over until it fills the piece, which tells as much as its own length does.
                prints.ask(if (sound.size == LockLimits.PIECE) sound else FloatArray(LockLimits.PIECE) { sound[it % sound.size] }) { print ->
                    if (piece.failed) return@ask // too late: it was decided without it
                    piece.print = print
                    piece.failed = print == null
                    answered()
                }
            }

            private fun answered() {
                val ready = grid.takeWhile { it.print != null }
                val voice = voice
                if (voice != null && ready.isNotEmpty() && ready.last().to > 0) {
                    judgedTo = ready.last().to
                    // Its first pieces tell less than all of it will. With a lower bar the words of many another would show for a moment.
                    fun judge(bar: Double) = VoiceLock.judge(voice.print, ready.map(Asked::piece), lead.size, judgedTo, bar, voice.saved)
                    val told = judge(maxOf(LockLimits.CLEAR, voice.bar(false)))
                    judged = told
                    // At its end it has that bar all the same, so somebody who is heard then is not nobody now.
                    heard = told.keep.isNotEmpty() || judge(voice.bar(false)).keep.isNotEmpty()
                    passed = if (quiet) told.keep.mapNotNull { (it.first..minOf(it.last, told.clearTo - 1)).takeUnless(IntRange::isEmpty) } else told.keep
                    if (this === part) judged()
                }
                if (told) waiting?.invoke()
            }

            /** Runs [then] once each piece has its answer or one has none, or [LockLimits.LATE_MS] after [at]. */
            fun settled(at: Long, then: () -> Unit) {
                var due: Pending? = null
                var over = false
                fun now() {
                    if (over) return
                    over = true
                    waiting = null
                    due?.cancel()
                    asked.filter { it.open }.forEach { it.failed = true }
                    then()
                }
                val left = at + LockLimits.LATE_MS - clock()
                if (left <= 0 || told) return now()
                waiting = ::now
                due = later.run(left, ::now)
            }

            fun pieces(): List<Piece> = asked.filter { it.print != null }.map(Asked::piece)

            /** The signatures of its own sound. */
            fun prints(): List<FloatArray> = asked.filter { it.to > 0 }.mapNotNull { it.print }

            /** The last of its first [samples], for the part after it. */
            fun end(samples: Int): FloatArray = sound(samples - LockLimits.PIECE, samples)

            private fun sound(from: Int, to: Int) = FloatArray(to - from) { i ->
                val at = from + i
                if (at < 0) lead[lead.size + at] else frames[at / FRAME_SAMPLES][at % FRAME_SAMPLES]
            }
        }
    }

    /** A part of a sentence was judged, or [failed] to be. Too many of those let everybody be heard, but not where [mine] is wanted. */
    private fun counted(failed: Boolean, mine: Boolean) {
        if (failed) show.failed()
        if (mine) return
        failures = if (failed) failures + 1 else 0
        if (failures >= LockLimits.FAILURES) off = true
    }

    /** One piece the model was asked about. */
    private class Asked(val from: Int, val to: Int, val at: Long) {
        var print: FloatArray? = null
        var failed = false
        val open: Boolean get() = print == null && !failed
        fun piece() = Piece(from, to, print!!)
    }

    private companion object {
        /** Whether the phone plays sound is asked twice a second. */
        const val ASIDE_FRAMES = 25
    }
}
