package com.fullselfbrowsing.phone.voice

import com.fullselfbrowsing.phone.voice.Sounds.ROOM
import com.fullselfbrowsing.phone.voice.Sounds.VOICE
import java.io.File
import kotlin.math.floor
import kotlin.math.min
import kotlin.math.sqrt
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The voice lock of the phone and the one of FSB's Chrome extension (`extension/offscreen/voice-lock.js`) come to the same
 * verdicts. Both run the same made-up talks, drawn from the same numbers, and write down what they made of them. The file
 * with that is [FIXTURE], and `tests/voice-lock-parity.test.js` holds the extension to it.
 *
 * After a change that is meant for both, write the file anew: `VOICE_LOCK_PARITY_OUT=<file>` has this test write one, with
 * `VOICE_LOCK_PARITY_SIZE` times as much in it, in place of comparing.
 */
class VoiceLockParityTest {
    /** The generator of `tests/voice-host.test.js`. */
    private class Dice(private var seed: Int) {
        fun next(): Double {
            seed += 0x6D2B79F5
            var x = (seed xor (seed ushr 15)) * (1 or seed)
            x = (x + (x xor (x ushr 7)) * (61 or x)) xor x
            return ((x xor (x ushr 14)).toLong() and 0xffffffffL) / 4294967296.0
        }
        fun of(sides: Int): Int = (next() * sides).toInt()
        fun <T> one(of: List<T>): T = of[of(of.size)]
        fun chance(percent: Int) = of(100) < percent
    }

    @Test
    fun `the phone and the extension come to the same verdicts`() {
        val size = System.getenv("VOICE_LOCK_PARITY_SIZE")?.toInt() ?: 1
        val lines = (0 until JUDGED * size).map { "judge $it ${judged(Dice(it))}" } +
            (0 until VOICES * size).map { "voice $it ${voice(Dice(1_000_000 + it))}" } +
            (0 until TALKS * size).map { "talk $it ${Talk(Dice(2_000_000 + it)).run()}" }
        System.getenv("VOICE_LOCK_PARITY_OUT")?.let { return File(it).writeText(lines.joinToString("\n", postfix = "\n")) }
        val told = fixture().readLines()
        lines.zip(told).forEach { (mine, theirs) -> assertEquals(theirs, mine) }
        assertEquals(told.size, lines.size)
    }

    /** What of a part of a sentence is heard. */
    private fun judged(dice: Dice): String {
        val lead = if (dice.chance(40)) LockLimits.PIECE else 0
        var end = FRAME_SAMPLES * (1 + dice.of(700))
        val spans = mutableListOf<IntRange>()
        var from = -lead
        while (from + LockLimits.PIECE <= end) {
            spans += from until from + LockLimits.PIECE
            from += LockLimits.HOP
        }
        if (spans.isEmpty() || dice.chance(50)) spans += (if (lead == 0) maxOf(0, end - LockLimits.PIECE) else end - LockLimits.PIECE) until end
        // While it is being spoken, only the first answers are there.
        if (dice.chance(40)) {
            val some = spans.take(1 + dice.of(spans.size))
            if (some.last().last > 0) {
                spans.retainAll(some)
                end = some.last().last + 1
            }
        }
        var level = dice.next()
        val pieces = spans.map {
            if (dice.chance(30)) level = dice.next()
            Piece(it.first, it.last + 1, print(level * 0.8 + dice.next() * 0.2 - 0.1))
        }
        val known = Known(floatArrayOf(1f, 0f), dice.one(listOf(700, 2_999, 3_000, 60_000)), saved = dice.chance(40))
        val bar = known.bar(short = dice.chance(30))
        return VoiceLock.judge(known.print, pieces, lead, end, bar, known.saved).run {
            "$lead $end ${rounded(bar)} ${keep.joinToString(",") { "${it.first}-${it.last + 1}" }} ${rounded(score)} ${if (strangeEnd) "strange" else ""} $clearTo"
        }
    }

    /** The one voice in what was read aloud, or none. */
    private fun voice(dice: Dice): String {
        fun point(around: List<Double>, by: Double) = around.map { it + (dice.next() * 2 - 1) * by }
        val people = List(1 + dice.of(3)) { point(List(6) { 0.0 }, 1.0) }
        val others = dice.of(50)
        val spread = dice.next() * 1.2
        val prints = (0 until 2 + dice.of(28)).mapNotNull {
            val who = if (dice.chance(others)) dice.one(people) else people[0]
            unit(point(who, spread).map(Double::toFloat).toFloatArray())
        }
        return "${prints.size} " + (VoiceLearner.voice(prints)?.joinToString(",") { rounded(it.toDouble()) } ?: "none")
    }

    /** A talk with the user, a stranger, and a model and a worker that are at times late or fail. */
    private class Talk(private val dice: Dice) {
        private val told = StringBuilder()
        private val timers = mutableListOf<Pair<Long, () -> Unit>>()
        private val unsorted = mutableSetOf<Int>()
        private var at = 0L
        private var whom = dice.one(listOf(ListenTo.ME, ListenTo.STARTER, ListenTo.STARTER))
        private var saved = true
        private var working = false
        private var delay = 0L
        private var broken = false
        private var reply = "words"
        private var sortMs = 0L
        private var ignored = false
        private var speaks = 0
        private var hidden = false
        private var shows = false

        private fun tell(what: String) { told.append(' ').append(at / FRAME_MS).append(':').append(what) }

        private val later = Later { ms, work -> (at + ms to work).let { timer -> timers += timer; Pending { timers -= timer } } }

        private val ear = LockedEar({ whom }, { if (saved) SAVED else null }, { piece, done ->
            val (user, stranger) = heard(piece)
            val print = if (broken) null else unit(floatArrayOf(user.toFloat(), stranger.toFloat(), 0.01f))
            if (delay > 0) later.run(delay) { done(print) } else done(print)
        }, later, { working || unsorted.isNotEmpty() }, { false }, { at }, object : LockedEar.Show {
            override fun unknown(on: Boolean) { hidden = on }
            override fun failed() = tell("!")
        })

        private val host = VoiceHost(emptyList(), { clip, ms, answer ->
            val (user, stranger) = heard(clip)
            tell("${if (ms == Transcription.FINAL_TIMEOUT_MS) "all" else "some"}=$user+$stranger")
            val frames = clip.size / FRAME_SAMPLES
            answer(when (reply) {
                "words" -> Transcript.Said("Words of $frames frames" + if (frames % 3 == 0) "." else "")
                "none" -> Transcript.Said("")
                else -> Transcript.Failed("timeout")
            })
            Pending {}
        }, { at }, ear) { heard ->
            when (heard) {
                is Heard.Speech -> speaks = if (heard.on) heard.n else 0
                is Heard.Words -> tell("words${heard.n}=${heard.count}")
                is Heard.Final -> {
                    val sound = heard.sound
                    tell("end${heard.n}=${sound.verdict?.heed?.code ?: ""},${sound.dropped ?: ""},${heard.failed ?: ""},${if (heard.stopOnly) "stop" else ""},${SpeechText.words(heard.text).size},${sound.ms}")
                    if (heard.text.isEmpty() && heard.failed == null) ear.sorted(heard.n, true) else sort(heard.n, ignored || heard.text.isEmpty())
                }
                Heard.Idle -> tell("idle")
                is Heard.Closed -> tell("closed=${heard.why}")
                is Heard.Noise -> tell("noise=${heard.count}")
            }
        }

        private fun sort(n: Int, ignored: Boolean) {
            if (sortMs == 0L) return ear.sorted(n, ignored)
            unsorted += n
            later.run(sortMs) {
                unsorted -= n
                ear.sorted(n, ignored)
            }
        }

        private fun play(frame: FloatArray, ms: Int) = repeat(ms / FRAME_MS) {
            host.frame(frame)
            at += FRAME_MS
            timers.filter { it.first <= at }.forEach { if (timers.remove(it)) it.second() }
            val now = speaks > 0 && !hidden
            if (now != shows) tell(if (now) "shows" else "quiet")
            shows = now
        }

        private fun talk(person: FloatArray, ms: Int) = repeat(ms / 500) {
            play(person, 400)
            play(ROOM, 100)
        }

        fun run(): String {
            told.append(whom.code)
            repeat(8) { turn() }
            sortMs = 0
            play(ROOM, 6_000)
            return told.toString()
        }

        private fun turn() {
            when (dice.of(100)) {
                in 0..29 -> delay = dice.one(listOf(0L, 100L, 100L, 100L, 400L, 400L, 900L, 900L, 1_500L))
                in 30..34 -> broken = !broken && dice.chance(60)
                in 35..42 -> whom = dice.one(listOf(ListenTo.EVERYONE, ListenTo.ME, ListenTo.STARTER))
                in 43..45 -> saved = !saved
                in 46..53 -> working = !working
                in 54..65 -> { sortMs = dice.one(listOf(0L, 300L, 1_500L, 3_500L)); ignored = dice.chance(40) }
                in 66..72 -> reply = dice.one(listOf("words", "words", "none", "late"))
                73 -> host.open()
                74 -> talk(STRANGER, 320_000) // a video that nobody stops
            }
            // One after the other, over each other's end, or with a pause between them.
            repeat(1 + dice.of(3)) {
                talk(if (dice.chance(55)) VOICE else STRANGER, 500 * (1 + dice.of(if (dice.chance(10)) 60 else 9)))
                if (dice.chance(40)) play(ROOM, 20 * (5 + dice.of(60)))
            }
            if (dice.chance(80)) play(ROOM, 900)
        }
    }

    private companion object {
        const val FIXTURE = "tests/fixtures/voice-lock-parity.txt"
        const val JUDGED = 1_000
        const val VOICES = 200
        const val TALKS = 40
        val STRANGER = FloatArray(FRAME_SAMPLES) { VOICE[it] * 0.7f }
        val LOUDEST = VOICE.max()
        val SAVED = Known(floatArrayOf(1f, 0f, 0f), VoiceLearner.SAVED_MS, saved = true)

        fun fixture(): File = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, FIXTURE) }.first { it.isFile }

        fun print(score: Double): FloatArray = score.toFloat().let { floatArrayOf(it, sqrt(1.0 - it.toDouble() * it).toFloat()) }

        /** To four places, halves up, as in JavaScript. */
        fun rounded(value: Double): String = floor(value * 10_000 + 0.5).toLong().toString()

        /** How much of a sound is the user's and how much a stranger's, in ms. A stranger is a little quieter here. */
        fun heard(sound: FloatArray): Pair<Int, Int> {
            var user = 0
            var stranger = 0
            for (from in sound.indices step FRAME_SAMPLES) {
                val loudest = (from until min(from + FRAME_SAMPLES, sound.size)).maxOf { sound[it] }
                if (loudest > LOUDEST * 0.9f) user += FRAME_MS else if (loudest >= 0.02f) stranger += FRAME_MS
            }
            return user to stranger
        }
    }
}
