package com.fullselfbrowsing.phone.voice

import kotlin.math.roundToInt

/** What works on the phone now, or worked last, as the session needs to know it to sort a sentence. */
internal data class Working(
    val running: Boolean,
    /** The task at work, while [running]. */
    val task: String = "",
    /** The task whose answer came last, how that answer ended, and whether it asked something. */
    val last: String = "",
    val end: String = "",
    val asked: Boolean = false,
)

/** The task the spoken words go to. Everything here answers at once: the task itself works elsewhere. */
internal interface SpokenWork {
    fun now(): Working
    /** What the user is saying, for the pill, or nothing any more. */
    fun said(text: String)
    /** A task on the first words of a sentence that is still being spoken. False when none can start now. */
    fun begin(text: String): Boolean
    /** The next words of it. */
    fun more(text: String): Boolean
    /** All of it: the sentence is over, and this is the task. False when the task takes words no more. */
    fun whole(text: String): Boolean
    /** The words it began on were not meant for FSB: it ends as if it had never begun. */
    fun drop()
    /** The user said "stop": the task at work ends, and the microphone stays open. */
    fun stop()
    /** A whole sentence: for the task at work, with [later] for after it, and with nothing at work it is the task. */
    fun say(text: String, later: Boolean, note: String)
}

/** One short question to a model. [done] gets its answer, or null, on the session's thread. */
internal fun interface Asker {
    fun ask(system: String, text: String, done: (String?) -> Unit): Pending
}

/** Runs [work] on the session's thread after [ms]. */
internal fun interface Later {
    fun run(ms: Long, work: () -> Unit): Pending
}

/**
 * What continuous voice does with the words, for one press of the waveform. The microphone stays open until the user
 * ends it, says goodbye, or says nothing for five minutes with nothing at work.
 *
 * It does not wait for the end of a sentence: with nothing at work, its first words start a task, which may look around
 * but change nothing until the rest is there. A finished sentence is sorted by one short question to the model: a task or
 * a change to the one at work, the next task, stop, goodbye, or not meant for FSB. Without an answer it counts as a task
 * or a change, so nothing said to FSB is lost. A sentence of nothing but "okay" or "thank you" is not even sorted, unless
 * FSB has just asked something.
 *
 * A sentence that may be somebody else's ([Heard.Final.stopOnly]) can stop the task at work, since anybody may, and does
 * nothing else.
 *
 * What the microphone took for speech, and what became of it, goes to [log] as numbers and verdicts. The words never do,
 * and they are kept nowhere once their sentence is over.
 *
 * The rules are those of FSB's extension (`extension/utils/voice-session.js`). All of it runs on one thread.
 */
internal class VoiceSession(
    private val work: SpokenWork,
    private val asker: Asker,
    private val later: Later,
    /** True while the phone plays sound: speech from a video must not become a task. */
    private val playing: () -> Boolean,
    private val clock: () -> Long = { System.nanoTime() / 1_000_000 },
    private val log: (String) -> Unit = {},
    /** The user began or stopped speaking. */
    private val hearing: (Boolean) -> Unit = {},
    /** What a sentence came to. [ignored]: it was not meant for FSB, or no word of it was written down. */
    private val settled: (sentence: Heard.Final, ignored: Boolean) -> Unit = { _, _ -> },
    /** The session ended by itself, and why: [BYE], [IDLE], or what [Heard.Closed] says. */
    private val ended: (why: String, reason: String?) -> Unit,
) {
    private class Speaking(val n: Int, val text: String, val count: Int)
    /** The task that began on the first words of sentence [n]. */
    private class Early(val n: Int, var text: String, var given: Int, val on: Boolean)

    private var speaking: Speaking? = null
    /** The last sentence that waits to be sorted. Its words show until it is, whatever is heard meanwhile. */
    private var waiting: Speaking? = null
    private var early: Early? = null
    private val sorting = Turns()
    private var unsorted = 0
    /** The sentence at hand, and the last one a stop took with it. */
    private var n = 0
    private var cut = 0
    private var hears = false
    private var over = false
    private val open = mutableSetOf<Pending>()

    val active: Boolean get() = !over

    /** What a sentence means is being asked, so a task may be about to begin or to change. */
    val sortingNow: Boolean get() = unsorted > 0

    fun heard(message: Heard) {
        if (over) return
        when (message) {
            is Heard.Speech -> {
                hears = message.on
                if (message.on) n = message.n
                hearing(message.on)
            }
            is Heard.Words -> onWords(message)
            is Heard.Final -> onFinal(message)
            is Heard.Noise -> log("noise count=${message.count} ms=${message.ms} peak=${message.peak} rough=${message.rough} room=${message.room}")
            // A task that works may still need a word.
            Heard.Idle -> if (!work.now().running && unsorted == 0 && !hears) end(IDLE, null)
            // The last sentence still gets its place.
            is Heard.Closed -> sorting.add { done ->
                end(message.why, message.reason)
                done()
            }
        }
    }

    /** The user ended it: what they are saying, and what is not sorted yet, goes with it. */
    fun stop() {
        if (over) return
        cut = n
        early = null
        speaking = null
        finish()
        open.toList().forEach(Pending::cancel)
        open.clear()
    }

    /** The session ends and the task goes on, with what was heard of its sentence. */
    private fun end(why: String, reason: String?) {
        if (over) return
        // The rest of a sentence will not come: what was heard of it is the task. The next sentence may have begun
        // meanwhile, and its words are not.
        early?.takeIf { it.on }?.let { work.whole(it.text) }
        early = null
        speaking = null
        finish()
        ended(why, reason)
    }

    private fun finish() {
        over = true
        work.said("")
    }

    /** More of the sentence being spoken, as two transcripts agree on it. */
    private fun onWords(words: Heard.Words) {
        if (words.n <= cut) return
        val now = Speaking(words.n, words.text, words.count)
        speaking = now
        work.said(now.text)
        val mine = early?.takeIf { it.n == now.n } ?: return beginEarly()
        mine.text = now.text
        if (!mine.on || now.count <= mine.given) return
        val more = SpeechText.after(now.text, mine.given)
        mine.given = now.count
        if (more.isNotEmpty()) work.more(more)
    }

    /** With nothing at work, the first words of a sentence start its task. One try a sentence. */
    private fun beginEarly() {
        val first = speaking ?: return
        if (first.count < EARLY_WORDS || early != null || unsorted > 0 || SpeechText.mayBeSilence(first.text) || work.now().running) return
        early = Early(first.n, first.text, first.count, on = !playing() && work.begin(first.text))
    }

    /** A sentence is over. They are sorted one at a time, in order. */
    private fun onFinal(message: Heard.Final) {
        val last = speaking?.takeIf { it.n == message.n }?.text.orEmpty()
        if (last.isNotEmpty()) speaking = null
        if (message.n <= cut) return record(message, "cut", "rule")
        val mine = early?.takeIf { it.n == message.n }
        if (mine != null) early = null
        val words = message.text.ifEmpty { if (message.failed != null) last else "" }.trim()
        if (!message.stopOnly && words.isNotEmpty()) waiting = Speaking(message.n, words, 0)
        work.said((waiting ?: speaking)?.text.orEmpty())
        if (words.isEmpty() && mine == null) return record(message, "ignore", "rule") // a noise
        unsorted += 1
        sorting.add { done ->
            settle(message, words, mine) {
                unsorted -= 1
                if (waiting?.n == message.n) waiting = null
                if (!over) {
                    work.said((speaking ?: waiting)?.text.orEmpty())
                    beginEarly() // the next one may have begun meanwhile
                }
                done()
            }
        }
    }

    private fun settle(message: Heard.Final, words: String, mine: Early?, done: () -> Unit) {
        val on = mine?.on == true // the task began on the first words
        val working = !on && work.now().running
        val from = clock()
        fun became(sorted: Sorted, by: String) {
            val gone = message.n <= cut // the user pressed Stop meanwhile
            record(message, if (gone) "cut" else sorted.what, if (gone) "rule" else by, clock() - from)
            if (!gone) when (sorted.what) {
                "ignore", "stop", "bye" -> {
                    if (on) work.drop() else if (sorted.what == "stop" && working) work.stop()
                    if (sorted.what == "bye") end(BYE, null)
                }
                else -> if (!on || !work.whole(words)) work.say(words, later = sorted.what == "next", note = sorted.note)
            }
            done()
        }
        if (message.stopOnly && !working) return became(Sorted("ignore"), "rule")
        sort(words, working) { sorted, by ->
            became(if (message.stopOnly && sorted.what != "stop") Sorted("ignore") else sorted, by)
        }
    }

    /** What a finished sentence is, and who said so: a rule here, the model, or nobody in time (default). */
    private fun sort(words: String, working: Boolean, done: (Sorted, String) -> Unit) {
        val now = work.now()
        if (words.isEmpty() || (SpeechText.isFiller(words) && (working || !now.asked))) return done(Sorted("ignore"), "rule")
        val about = when {
            working -> "The task at work: " + now.task.take(500)
            now.last.isEmpty() -> "No task yet."
            else -> "The last task, now ended: " + now.last.take(300) +
                if (now.end.isEmpty()) "" else "\nHow the answer of FSB to it ended: " + now.end.takeLast(END_CHARS)
        }
        var answered = false
        val waits = mutableListOf<Pending>()
        fun answer(line: String?) {
            if (answered) return
            answered = true
            waits.forEach { it.cancel(); open -= it }
            val sorted = line?.let { read(it, working) }
            done(sorted ?: Sorted(if (working) "steer" else "task"), if (sorted != null) "model" else "default")
        }
        waits += later.run(SORT_MS) { answer(null) }
        if (!answered) waits += asker.ask(rules(working), "$about\n\nHeard: $words", ::answer)
        if (!answered) open += waits
    }

    /** [sortedMs] is how long the sorting took, and the sound says how long the words before it did. */
    private fun record(message: Heard.Final, became: String, by: String, sortedMs: Long = 0) = with(message.sound) {
        log("sentence n=${message.n} ms=$ms loud=$loudMs pitched=$pitchedMs peak=$peak room=$room noSpeech=$noSpeech logprob=$logprob " +
            "language=$language playing=${playing()} dropped=$dropped${verdict?.let(::told).orEmpty()} failed=${message.failed} " +
            "written=$writtenMs sorted=$sortedMs became=$became by=$by")
        settled(message, became == "ignore")
    }

    /** What the voice lock made of a sentence, in numbers. */
    private fun told(verdict: Verdict): String {
        val score = verdict.score?.let { (it * 100).roundToInt() / 100.0 }
        val kept = verdict.keep?.let { keep -> " kept=" + keep.sumOf { it.last - it.first + 1 } / (SAMPLE_RATE / 1000) }.orEmpty()
        val known = verdict.knownMs?.let { " known=$it" }.orEmpty()
        return " lock=${verdict.heed.code} score=$score$known$kept"
    }

    internal data class Sorted(val what: String, val note: String = "")

    companion object {
        /** Agreed words that start a task. */
        const val EARLY_WORDS = 3
        /** A sentence waits this long to be sorted. */
        const val SORT_MS = 2_500L
        const val SORT_TOKENS = 40
        const val BYE = "bye"
        const val IDLE = "idle"
        private const val END_CHARS = 300

        // What a sentence can be. The first list is for one said while a task works.
        private val WORKING = listOf(
            "steer: a change, an answer or an addition to the task at work. Write the colon, then in at most six words, in the language of the user, what changes",
            "next: something else to do once the task at work has ended",
            "stop: the task at work must stop now",
            "bye: the user ends the talk with FSB, such as \"goodbye\" or \"that is all\"; the task at work goes on",
            "ignore: not meant for FSB, or no more than a noise, a filler, thanks or an \"okay\", also in a whole sentence, such as \"alright, thank you so much for doing that\"",
        )
        private val IDLE_SORTS = listOf(
            "task: something FSB should do, find or answer, also when it follows up on the last task",
            "stop: the user takes back what they began to say, such as \"never mind\"",
            "bye: the user ends the talk with FSB, such as \"goodbye\" or \"that is all\"",
            "ignore: not meant for FSB, or no more than a noise, a filler, thanks or an \"okay\" that answers nothing FSB asked, also in a whole sentence, such as \"alright, thank you so much for doing that\". Thanks with a request after them are a task",
        )

        internal fun rules(working: Boolean): String = (listOf(
            "FSB is an assistant that works on the Android phone of the user, who talks to it through a microphone. You are given one sentence the microphone heard. Speech recognition wrote it down, so a word can be wrong. The user may also be talking to somebody else, or a video may be playing.",
            "Say what the sentence is. Reply with one line that starts with one of these words, and nothing else:",
        ) + (if (working) WORKING else IDLE_SORTS).map { "- $it" } + "When you are not sure, reply ${if (working) "steer" else "task"}.").joinToString("\n")

        private val LINE = Regex("^[\\s\"'`*-]*(task|steer|next|stop|bye|ignore)\\b[\\s\"'`*:.,-]*(.*)$", setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE))
        private val QUOTES = Regex("[\\s\"'`*]+$")

        /** The model's line, or null when it is no answer. */
        internal fun read(line: String, working: Boolean): Sorted? {
            val found = LINE.find(line) ?: return null
            var what = found.groupValues[1].lowercase()
            if (working && what == "task") what = "steer"
            if (!working && (what == "steer" || what == "next")) what = "task"
            return Sorted(what, if (what == "steer") QUOTES.replace(found.groupValues[2], "").take(80) else "")
        }
    }
}
