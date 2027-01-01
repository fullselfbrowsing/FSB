package com.fullselfbrowsing.phone.voice

import com.fullselfbrowsing.phone.voice.Sounds.ROOM
import com.fullselfbrowsing.phone.voice.Sounds.VOICE
import kotlin.math.sqrt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The ear with a voice lock (issue 250): what of whose speech is sent, what is not, and what happens when the model is
 * late or fails. The microphone and the speaker model are made of numbers: a stranger's voice is a little quieter here,
 * and the model goes by that.
 */
class LockedEarTest {
    private companion object {
        val STRANGER = FloatArray(FRAME_SAMPLES) { VOICE[it] * 0.7f }
        val LOUDEST = VOICE.max()

        /** Of each frame: the user (0), a stranger (1), or nobody (null). */
        fun who(sound: FloatArray): List<Int?> = sound.toList().chunked(FRAME_SAMPLES).map { frame ->
            val loudest = frame.max()
            if (loudest < 0.02f) null else if (loudest > LOUDEST * 0.9f) 0 else 1
        }

        fun FloatArray.ms(person: Int) = who(this).count { it == person } * FRAME_MS
    }

    private class Asked(val clip: FloatArray, private val answer: (Transcript) -> Unit) : Pending {
        override fun cancel() = Unit
        fun say(said: Transcript) = answer(said)
    }

    private class Rig {
        val told = mutableListOf<Heard>()
        val calls = mutableListOf<Asked>()
        /** What was sent once a sentence was over, and not on the way. */
        val done = mutableListOf<FloatArray>()
        /** How often the pill said that the lock did not work. */
        var failed = 0
        /** The pill shows nothing of whoever speaks. */
        var hidden = false
        /** For how long its bars moved: somebody spoke, and it showed. */
        var movedMs = 0
        /** How often that changed. */
        var changes = 0
        val timers = mutableListOf<Pair<Long, () -> Unit>>()
        /** The model's questions while [slow] keeps it from answering. */
        val open = mutableListOf<Pair<FloatArray, (FloatArray?) -> Unit>>()
        var asked = 0
        /** The sound of each question. */
        val pieces = mutableListOf<FloatArray>()
        var slow = false
        /** The model answers this much later. */
        var delay = 0L
        var broken = false
        /** How alike the voice it knows is to each piece from here on, by its number, or null for no answer. */
        var like: ((Int) -> Double?)? = null
            set(value) { field = value; asked = 0 }
        var whom = ListenTo.STARTER
        /** The user's voice, as they had it learnt. */
        var saved: Known? = Known(floatArrayOf(1f, 0f, 0f), VoiceLearner.SAVED_MS, saved = true)
        var working = false
        var aside = false
        /** What is said is not meant for FSB. */
        var ignored = false
        /** What is written down of a clip. */
        var says: (FloatArray) -> Transcript = { Transcript.Said(if (it.isEmpty()) "" else "Words of ${it.size / FRAME_SAMPLES} frames") }
        /** Gets the sentences in place of the lock, to sort them later. */
        var sorts: ((Int) -> Unit)? = null
        var at = 0L

        private fun print(piece: FloatArray): FloatArray? {
            if (broken) return null
            like?.let { of -> return of(asked - 1)?.let { floatArrayOf(it.toFloat(), sqrt(1 - it * it).toFloat(), 0f) } }
            val people = who(piece)
            return unit(floatArrayOf(people.count { it == 0 }.toFloat(), people.count { it == 1 }.toFloat(), 0.01f))
        }

        private val later = Later { ms, work -> (at + ms to work).let { timer -> timers += timer; Pending { timers -= timer } } }

        val ear = LockedEar({ whom }, { saved }, { piece, done ->
            asked += 1
            pieces += piece
            when {
                slow -> open += piece to done
                delay > 0 -> print(piece).let { print -> later.run(delay) { done(print) } }
                else -> done(print(piece))
            }
        }, later, { working }, { aside }, { at }, object : LockedEar.Show {
                override fun unknown(on: Boolean) { assertTrue("told twice", hidden != on); hidden = on; changes += 1 }
                override fun failed() { failed += 1 }
            })

        val host = VoiceHost(emptyList(), { clip, ms, answer -> Asked(clip, answer).also { calls += it; if (ms == Transcription.FINAL_TIMEOUT_MS) done += clip; it.say(says(clip)) } }, { at }, ear) {
            told += it
            if (it is Heard.Final) sorts?.invoke(it.n) ?: ear.sorted(it.n, ignored)
        }

        fun play(frame: FloatArray, ms: Int) = repeat(ms / FRAME_MS) {
            host.frame(frame)
            at += FRAME_MS
            if (!hidden && told.lastOrNull { it is Heard.Speech } == Heard.Speech(true, told.filterIsInstance<Heard.Speech>().lastOrNull()?.n ?: 0)) movedMs += FRAME_MS
            timers.filter { it.first <= at }.forEach { if (timers.remove(it)) it.second() }
        }

        fun talk(person: FloatArray, ms: Int) = repeat(ms / 500) { play(person, 400); play(ROOM, 100) }
        fun say(person: FloatArray, ms: Int): Heard.Final { talk(person, ms); play(ROOM, 900); return finals().last() }
        fun answer(right: Boolean = true) = open.toList().also { open.clear() }.forEach { (piece, done) -> done(if (right) print(piece) else null) }
        fun finals() = told.filterIsInstance<Heard.Final>()
        /** Of what was written down at the end of a sentence, how much is the user's, in ms. What is in two sentences counts twice. */
        fun written() = done.sumOf { it.ms(0) }
        /** A television has said something, which is sorted [ms] later and ignored. It talks on for [tv] ms, and the user after it. */
        fun into(ms: Long, tv: Int, user: Int, delay: Long = 0) = apply {
            sorts = { n -> if (n == 1) timers += at + ms to { ear.sorted(n, true) } }
            say(STRANGER, 1_500)
            done.clear()
            this.delay = delay
            play(STRANGER, tv)
            play(VOICE, user)
        }
        /** The user has said one short command, and is half alike to it from then on. */
        fun halfAlike() = apply {
            say(VOICE, 1_500)
            told.clear(); calls.clear(); done.clear()
            like = { 0.28 }
        }
        /** The voice is learnt, and nothing of that counts any more. */
        fun learnt() = apply {
            say(VOICE, 4_000)
            assertEquals("learning", finals().single().sound.verdict!!.heed.code)
            told.clear(); calls.clear(); done.clear(); pieces.clear(); movedMs = 0
        }
    }

    private val Heard.Final.heed get() = sound.verdict?.heed
    /** From how many transcripts its words are. */
    private val Heard.Final.parts get() = text.split("Words").size - 1

    @Test
    fun `with everybody to be heard no model is asked and nothing is noted`() {
        val w = Rig()
        w.whom = ListenTo.EVERYONE
        assertNull(w.say(VOICE, 4_000).sound.verdict)
        assertNull(w.say(STRANGER, 4_000).sound.verdict)
        assertEquals(0, w.asked)
        assertTrue(w.movedMs > 6_000)
    }

    @Test
    fun `nothing a stranger says is sent anywhere, and the pill does not move`() {
        val w = Rig().learnt()
        val said = w.say(STRANGER, 4_000)
        assertEquals("not one request", 0, w.calls.size)
        assertEquals("" to VoiceHost.OTHER_VOICE, said.text to said.sound.dropped)
        assertEquals(Heed.OTHER, said.heed)
        assertNull("it did not fail", said.failed)
        assertEquals("the session still learns that it began and ended", listOf(true, false), w.told.filterIsInstance<Heard.Speech>().map { it.on })
        assertEquals("not for a moment", 0, w.movedMs)
        assertEquals("nor does it say anything", 0, w.failed)
        assertTrue("the user is heard as before", w.say(VOICE, 2_000).text.isNotEmpty())
        assertTrue(w.movedMs > 0)
    }

    @Test
    fun `whoever starts is the user, and each talk starts anew`() {
        val w = Rig()
        w.say(STRANGER, 4_000)
        assertEquals(Heed.OTHER, w.say(VOICE, 4_000).heed)
        val next = Rig()
        assertEquals(Heed.LEARNING, next.say(VOICE, 4_000).heed)
    }

    /** "Open the clock" holds about a second of a voice, and whoever speaks next is not to be heard. */
    @Test
    fun `one short command is enough to ignore whoever speaks next`() {
        val w = Rig()
        assertEquals(Heed.LEARNING, w.say(VOICE, 1_000).heed)
        assertTrue("it shows as it is spoken", w.movedMs >= 1_000)
        w.calls.clear()
        w.movedMs = 0
        val other = w.say(STRANGER, 4_000)
        assertEquals(Heed.OTHER, other.heed)
        assertTrue("the log knows how alike they are: ${other.sound.verdict!!.score}", other.sound.verdict!!.score!! < 0.1)
        assertTrue("and by how much voice: ${other.sound.verdict!!.knownMs}", other.sound.verdict!!.knownMs!! in 700..1_100)
        assertEquals(0 to 0, w.calls.size to w.movedMs)
        assertEquals(Heed.HEARD, w.say(VOICE, 1_000).heed)
    }

    @Test
    fun `a word that is too short to know a voice by locks nobody out`() {
        val w = Rig()
        w.say(VOICE, 500)
        assertEquals(Heed.LEARNING, w.say(STRANGER, 4_000).heed)
        assertEquals("that one was long enough", Heed.OTHER, w.say(VOICE, 4_000).heed)
    }

    @Test
    fun `a voice that is little known is heard more easily`() {
        val w = Rig()
        w.say(VOICE, 1_000)
        w.like = { 0.22 }
        w.calls.clear()
        w.movedMs = 0
        val said = w.say(VOICE, 4_000)
        assertEquals(Heed.HEARD to 1, said.heed to said.parts)
        assertEquals("but nothing of it shows before it is over", 1 to 0, w.calls.size to w.movedMs)
        assertEquals("nor does it teach, so far from the voice it knows", said.sound.verdict!!.knownMs, w.say(VOICE, 4_000).sound.verdict!!.knownMs)
        val well = Rig().learnt()
        well.like = { 0.34 }
        assertEquals(Heed.HEARD, well.say(VOICE, 4_000).heed)
        assertEquals("nor does one that is not clear yet", 1 to 0, well.calls.size to well.movedMs)
        well.like = { 0.22 }
        assertEquals(Heed.OTHER, well.say(VOICE, 4_000).heed)
    }

    @Test
    fun `what is not meant for FSB teaches no voice`() {
        val w = Rig()
        w.ignored = true
        repeat(3) { assertEquals(Heed.LEARNING, w.say(STRANGER, 4_000).heed) }
        w.ignored = false
        w.say(VOICE, 4_000)
        assertEquals(Heed.HEARD, w.say(VOICE, 4_000).heed)
    }

    /** The user speaks while the model still thinks about what the television said. */
    @Test
    fun `a voice that is taken back ignores nobody, whoever speaks by then`() {
        for (before in listOf(500, 2_000)) {
            val w = Rig()
            var first = 0
            w.sorts = { first = it }
            w.say(STRANGER, 3_000)
            w.calls.clear()
            w.movedMs = 0
            w.talk(VOICE, before)
            assertEquals("it is compared with the television", 0 to 0, w.calls.size to w.movedMs)
            w.ear.sorted(first, true)
            w.talk(VOICE, 2_000)
            assertTrue("$before: it shows", w.movedMs >= 1_900)
            w.play(ROOM, 900)
            val said = w.finals().last()
            assertEquals("$before", Heed.LEARNING, said.heed)
            assertTrue("$before: from the first word on", w.done.last().ms(0) >= (before + 2_000) * 4 / 5)
            w.ear.sorted(said.n, false)
            assertEquals("$before: and it is the user's talk", Heed.OTHER, w.say(STRANGER, 4_000).heed)
        }
    }

    /** Their command is over by then. Short ones are no exception, whether or not a task works. */
    @Test
    fun `nor whoever has spoken by then`() {
        for (ms in listOf(500, 1_000, 2_000)) for (working in listOf(false, true)) {
            val w = Rig()
            w.working = working
            var first = 0
            w.sorts = { first = it }
            w.say(STRANGER, 3_000)
            w.calls.clear()
            w.talk(VOICE, ms)
            w.play(ROOM, 1_500)
            assertEquals("$ms: nobody says yet that they were ignored", 1 to 0, w.finals().size to w.calls.size)
            w.ear.sorted(first, true)
            w.play(ROOM, 40)
            val said = w.finals().last()
            assertEquals("$ms $working", Triple(2, Heed.LEARNING, false), Triple(said.n, said.heed, said.stopOnly))
            assertTrue(said.text.isNotEmpty())
        }
    }

    @Test
    fun `what was cut out of a television's sentence is heard once that voice is taken back`() {
        for (ms in listOf(500L, 2_500L, 3_500L, 4_500L, 6_000L)) {
            val w = Rig().into(ms, 1_500, 1_500)
            w.play(ROOM, 7_000)
            assertEquals("sorted after $ms ms", Triple(2, Heed.LEARNING, 1_500), Triple(w.finals().size, w.finals().last().heed, w.written()))
        }
    }

    @Test
    fun `a command that ended such a sentence is in both of them, and is written down once`() {
        for (delay in listOf(0L, 400L)) for (tv in listOf(1_500, 2_000)) for (user in listOf(3_100, 4_000, 6_000)) {
            val w = Rig().into(6_000, tv, user, delay)
            w.play(ROOM, 9_000)
            assertEquals("$delay $tv $user", List(3) { Heed.LEARNING } to user, w.finals().map { it.heed } to w.written())
        }
    }

    @Test
    fun `nor is anything missing when the command goes on past the cut`() {
        val w = Rig().into(6_000, 1_500, 4_000)
        w.talk(VOICE, VoiceLimits.CUT_MS + 4_000)
        w.play(ROOM, 900)
        assertEquals(Triple(3, 2, 4_000 + (VoiceLimits.CUT_MS + 4_000) * 4 / 5), Triple(w.finals().size, w.finals().last().parts, w.written()))
    }

    @Test
    fun `whoever stops as it ends loses nothing that was judged`() {
        for (delay in listOf(0L, 400L)) {
            val w = Rig().into(6_000, 2_000, 2_260, delay)
            w.play(ROOM, 9_000)
            assertEquals("no words came after it", List(2) { Heed.LEARNING }, w.finals().filter { it.text.isNotEmpty() }.map { it.heed })
            assertTrue("$delay: ${w.written()} of 2260 ms", w.written() in 2_200..2_260)
        }
    }

    @Test
    fun `what is said after a pause is not taken for the end of the sentence before`() {
        for (delay in listOf(0L, 400L)) for (pause in listOf(300, 700, 1_000, 3_000)) {
            val w = Rig().into(7_500, 2_000, 2_260, delay)
            w.play(ROOM, pause)
            w.play(VOICE, 2_000)
            w.play(ROOM, 9_000)
            assertEquals("$delay $pause", List(3) { Heed.LEARNING }, w.finals().filter { it.text.isNotEmpty() }.map { it.heed })
            assertTrue("$delay: after $pause ms, ${w.written()} of 4260 ms", w.written() in 4_200..4_260)
        }
    }

    @Test
    fun `what nobody could write down the first time is in the next sentence`() {
        for (reply in listOf(Transcript.Said(""), Transcript.Failed("bad_reply"))) {
            val w = Rig().into(6_000, 1_500, 4_000)
            val says = w.says
            w.says = { if (w.done.size == 1) reply else says(it) }
            w.play(ROOM, 9_000)
            assertEquals(3, w.finals().size)
            assertTrue("${w.done.map { it.ms(0) }}", w.done.first().ms(0) + w.done.last().ms(0) >= 4_000 + 1_000)
        }
    }

    @Test
    fun `a sentence with a cut waits for the one before it too, and keeps the cut if that one counted`() {
        val w = Rig()
        w.sorts = {}
        w.say(VOICE, 1_000)
        w.talk(VOICE, 3_000)
        w.talk(STRANGER, 4_000)
        assertEquals("nobody says yet whose voice it knows", 1, w.finals().size)
        w.ear.sorted(1, false)
        w.play(ROOM, 40)
        val user = w.finals()[1]
        assertEquals(2 to Heed.HEARD, user.n to user.heed)
        val (mine, theirs) = w.done[1].run { ms(0) to ms(1) }
        assertTrue("the user's alone: $mine $theirs", mine >= 2_300 && theirs <= 1_100)
    }

    @Test
    fun `somebody else is ignored as soon as the first command is sorted, and a later one at once`() {
        val w = Rig()
        w.sorts = { }
        w.say(VOICE, 1_000)
        w.talk(STRANGER, 2_000)
        w.play(ROOM, 900)
        assertEquals(1, w.finals().size)
        w.ear.sorted(1, false)
        assertEquals("not in the middle of the sorting", 1, w.finals().size)
        w.play(ROOM, 40)
        assertEquals(Heed.OTHER, w.finals().last().heed)
        assertEquals("nothing of them was sent, and nothing showed", 1 to true, w.done.size to (w.movedMs <= 1_700))
        assertEquals(Heed.OTHER, w.say(STRANGER, 2_000).heed)
        assertEquals("no timer is left", 0, w.timers.size)
    }

    @Test
    fun `whoever waits to be judged is heard with everyone, and gone with the talk`() {
        for (open in listOf(true, false)) {
            val w = Rig()
            w.sorts = { }
            w.say(VOICE, 1_000)
            w.say(STRANGER, 2_000)
            if (open) w.host.open() else w.host.close()
            w.play(ROOM, 40)
            assertEquals(if (open) Heed.OPEN else Heed.LEARNING, w.finals().last().heed)
        }
    }

    // ---- what the pill shows ----

    @Test
    fun `the pill moves for the user once it knows them, and as long as they speak`() {
        val w = Rig().learnt()
        w.talk(VOICE, 1_000)
        assertEquals("not known yet", 0, w.movedMs)
        w.talk(VOICE, 1_000)
        assertTrue("${w.movedMs}", w.movedMs in 400..1_000)
        val from = w.movedMs
        w.talk(VOICE, VoiceLimits.CUT_MS)
        assertEquals("a long sentence is known from its first part on", from + VoiceLimits.CUT_MS, w.movedMs)
    }

    @Test
    fun `it stands still again when somebody else talks on`() {
        val w = Rig().learnt()
        w.talk(VOICE, 3_000)
        var waited = 0
        while (w.finals().isEmpty()) { w.play(STRANGER, 20); waited += 20 }
        val moved = w.movedMs
        assertTrue("after $waited ms", waited <= 3_000)
        w.talk(STRANGER, 10_000)
        assertEquals("nothing of the television shows", moved, w.movedMs)
        assertFalse(w.told.takeLastWhile { it != w.finals().first() }.any { it is Heard.Words })
    }

    /** Too alike to be cut out, and not alike enough to be shown. */
    @Test
    fun `nor does it move for somebody half alike who talks on`() {
        val w = Rig().learnt()
        w.like = { if (it < 3) 0.6 else 0.28 }
        w.talk(VOICE, 4_000)
        val moved = w.movedMs
        val sent = w.calls.maxOf { it.clip.size }
        w.talk(VOICE, 12_000)
        assertTrue("$moved, then ${w.movedMs}", w.movedMs - moved <= 1_000)
        assertTrue("$sent, then ${w.calls.maxOf { it.clip.size }}", w.calls.maxOf { it.clip.size } <= 5 * LockLimits.HOP)
        assertTrue(w.hidden)
        w.like = { 0.6 }
        w.talk(VOICE, 3_000)
        assertFalse("and for the user again", w.hidden)
    }

    /** What shows is never less sure than [LockLimits.CLEAR], or the words of many another would stand there for a moment. */
    @Test
    fun `what is only half alike is heard at the end, and does not show before`() {
        val w = Rig().learnt()
        w.like = { if (it < 5) 0.29 else 0.38 }
        w.talk(VOICE, 7_500)
        val live = w.calls.maxOf { it.clip.size } / FRAME_SAMPLES * FRAME_MS
        w.play(ROOM, 900)
        assertEquals(Heed.HEARD, w.finals().single().heed)
        assertTrue("$live ms", live in 1_000..4_500 && w.done.single().size / FRAME_SAMPLES * FRAME_MS > 7_000)
    }

    @Test
    fun `whoever began before a voice was taken back is compared with nobody, though the next is known by then`() {
        val w = Rig()
        w.sorts = { }
        w.say(STRANGER, 2_000) // a television, and that is found out only later
        w.slow = true
        w.talk(VOICE, 1_000)
        w.play(ROOM, 700)
        w.play(STRANGER, 300)
        w.ear.sorted(1, ignored = true)
        w.answer()
        w.slow = false
        assertEquals("the user teaches", Heed.LEARNING, w.finals()[1].heed)
        w.talk(STRANGER, 2_000)
        w.play(ROOM, 900)
        assertEquals(Heed.LEARNING, w.finals()[2].heed)
    }

    @Test
    fun `whoever begins before the first command is learnt is hidden from then on`() {
        val w = Rig()
        w.delay = 900 // the model is slow, and the next one begins before it has answered
        w.talk(VOICE, 1_000)
        w.play(ROOM, 800)
        w.movedMs = 0
        w.talk(STRANGER, 6_000)
        assertTrue("${w.movedMs}", w.movedMs in 20..600)
        w.play(ROOM, 2_000)
        assertEquals(Heed.OTHER, w.finals().last().heed)
        assertEquals("only the command was written down", listOf(0), w.done.map { it.ms(1) })
    }

    @Test
    fun `the user's words show while they speak, and no clip is sent twice`() {
        val w = Rig().learnt()
        val said = w.say(VOICE, 6_000)
        assertEquals(Heed.HEARD, said.heed)
        val sizes = w.calls.map { it.clip.size }
        assertTrue("there were some on the way: $sizes", sizes.size > 2)
        assertEquals("each has more in it than the one before", sizes.dropLast(1).distinct().sorted(), sizes.dropLast(1))
        assertTrue("the first words do not wait for the end", w.told.any { it is Heard.Words })
    }

    @Test
    fun `a television that never pauses does not hold the user's command back`() {
        val w = Rig().learnt()
        w.talk(VOICE, 3_000)
        var waited = 0
        while (w.finals().isEmpty() && waited < 10_000) { w.talk(STRANGER, 500); waited += 500 }
        assertTrue("it ended after $waited ms", waited in 1_500..3_000)
        val said = w.finals().single()
        assertEquals(Heed.HEARD, said.heed)
        val sent = w.calls.last().clip
        assertTrue("all of the user's: ${sent.ms(0)}", sent.ms(0) >= 2_300)
        // The hop after the user's last word is judged with it, and so may be kept.
        for (call in w.calls) assertTrue("of the other less than a piece: ${call.clip.ms(1)}", call.clip.ms(1) <= 1_100)
        // The television goes on, and nothing more is sent.
        val calls = w.calls.size
        w.talk(STRANGER, 20_000)
        assertEquals(calls, w.calls.size)
    }

    @Test
    fun `what is sent while the user speaks into a television is theirs alone`() {
        val w = Rig().learnt()
        w.talk(STRANGER, 3_000)
        w.talk(VOICE, 3_000)
        w.talk(STRANGER, 4_000)
        w.play(ROOM, 900)
        assertTrue(w.calls.size > 2)
        for (call in w.calls) assertTrue("of the television: ${call.clip.ms(1)}", call.clip.ms(1) <= 1_500)
    }

    /** The pieces beside a cut are half the user's and half the television's, and would teach it a little with each command. */
    @Test
    fun `a television the user talks over all evening is not learnt`() {
        val w = Rig().learnt()
        repeat(12) {
            w.talk(STRANGER, 5_000)
            w.talk(VOICE, 2_000)
            w.talk(STRANGER, 5_000)
            w.play(ROOM, 900)
        }
        assertTrue(w.finals().count { it.heed == Heed.HEARD } >= 12)
        assertEquals("as much a stranger as before", Heed.OTHER, w.say(STRANGER, 4_000).heed)
        assertTrue("${w.finals().last().sound.verdict!!.score}", w.finals().last().sound.verdict!!.score!! < 0.15)
    }

    @Test
    fun `a command after a television's few words is heard once`() {
        for (delay in listOf(0L, 100L, 400L)) for (tv in 1_500..4_500 step 220) {
            val w = Rig().learnt()
            w.delay = delay
            w.play(VOICE, 1_400)
            w.play(STRANGER, tv)
            w.play(VOICE, 2_000)
            w.play(ROOM, 2_000)
            val heard = w.done.sumOf { it.ms(0) }
            assertTrue("$delay ms, television $tv ms: $heard", heard in 2_700..3_440)
        }
    }

    @Test
    fun `the user's words are found in the middle of a television's`() {
        val w = Rig().learnt()
        w.talk(STRANGER, 3_000)
        w.talk(VOICE, 3_000)
        w.talk(STRANGER, 4_000)
        w.play(ROOM, 900)
        val said = w.finals().single { it.text.isNotEmpty() }
        assertEquals(Heed.HEARD, said.heed)
        assertTrue(w.calls.last().clip.ms(0) >= 1_600)
    }

    @Test
    fun `one sentence after the other begins with the end of the one it was cut from`() {
        val w = Rig().learnt()
        w.talk(VOICE, 3_000)
        while (w.finals().isEmpty()) w.talk(STRANGER, 500)
        w.talk(VOICE, 3_000)
        w.play(ROOM, 900)
        assertEquals("a new sentence, all of it", Heed.HEARD, w.finals().last().heed)
        assertTrue(w.calls.last().clip.ms(0) >= 2_300)
    }

    @Test
    fun `who begins before the television's sentence is over is heard from the first word on`() {
        val first = Rig().learnt()
        first.talk(VOICE, 3_000)
        var ends = 0
        while (first.finals().isEmpty()) { first.play(STRANGER, 20); ends += 20 }
        val w = Rig().learnt()
        w.talk(VOICE, 3_000)
        w.play(STRANGER, ends - 20)
        w.slow = true
        w.play(STRANGER, 20)
        w.play(VOICE, 600) // the model takes that long
        w.answer()
        w.slow = false
        w.play(VOICE, 1_700)
        w.play(ROOM, 900)
        assertEquals(2, w.finals().size)
        assertTrue(w.calls.last().clip.ms(0) >= 2_240)
    }

    @Test
    fun `so is who begins just before it is, and is cut out of it`() {
        val first = Rig().learnt()
        first.talk(VOICE, 3_000)
        var ends = 0
        while (first.finals().isEmpty()) { first.play(STRANGER, 20); ends += 20 }
        val w = Rig().learnt()
        w.talk(VOICE, 3_000)
        w.play(STRANGER, ends - 200)
        w.play(VOICE, 200)
        assertEquals("it ends where it did", Heed.HEARD, w.finals().single().heed)
        w.play(VOICE, 1_800)
        w.play(ROOM, 900)
        assertEquals(2_000, w.done.last().ms(0))
    }

    @Test
    fun `words that showed for a moment are not what an ignored sentence says`() {
        val w = Rig().learnt()
        w.like = { if (it == 0) 0.36 else 0.22 }
        val said = w.say(VOICE, 4_000)
        assertTrue(w.calls.isNotEmpty())
        assertEquals("" to Heed.OTHER, said.text to said.heed)
    }

    @Test
    fun `a noise that is taken for a stranger never shows, and leaves nobody hidden`() {
        val w = Rig().learnt()
        w.like = { 0.05 }
        val hiss = Sounds.noise(0.2)
        w.play(VOICE, 60)
        repeat(8) { repeat(20) { w.play(hiss(), 20) }; w.play(VOICE, 20) }
        w.play(ROOM, 900)
        assertEquals("no_voice", w.finals().single().sound.dropped)
        assertEquals(0 to false, w.movedMs to w.hidden)
    }

    // ---- what the model is asked ----

    @Test
    fun `a short sound is repeated, and asked about before the sentence is over`() {
        val w = Rig().learnt()
        w.slow = true
        w.talk(VOICE, 500)
        w.play(ROOM, 300)
        assertTrue(who(w.open.single().first).takeLast(30).any { it == 0 })
    }

    @Test
    fun `every piece ends with a voice, and the last one with the sentence`() {
        for (ms in listOf(2_500, 3_000, 4_000)) {
            val w = Rig().learnt()
            w.say(VOICE, ms)
            fun quiet(piece: FloatArray) = who(piece).takeLastWhile { it == null }.size * FRAME_MS
            assertTrue(w.pieces.all { quiet(it) <= 300 })
            assertTrue(quiet(w.pieces.last()) >= 200)
        }
    }

    // ---- short ones ----

    @Test
    fun `a stranger's short word can stop a task and do nothing else`() {
        val w = Rig().learnt()
        w.working = true
        val said = w.say(STRANGER, 500)
        assertEquals(Heed.SHORT, said.heed)
        assertTrue(said.stopOnly)
        assertEquals("it never shows", 0, w.movedMs)
        assertTrue("so it has to be written down", said.text.isNotEmpty())
        val user = w.say(VOICE, 500)
        assertEquals(Heed.HEARD to false, user.heed to user.stopOnly)
    }

    @Test
    fun `with nothing to stop it is not even sent`() {
        val w = Rig().learnt()
        val said = w.say(STRANGER, 500)
        assertEquals(Heed.OTHER to false, said.heed to said.stopOnly)
        assertEquals(0, w.calls.size)
    }

    @Test
    fun `a stranger's longer sentence cannot stop a task`() {
        val w = Rig().learnt()
        w.working = true
        assertEquals(Heed.OTHER, w.say(STRANGER, 2_000).heed)
        assertEquals(0 to 0, w.calls.size to w.movedMs)
    }

    @Test
    fun `what is short is the voice, not the sound around it`() {
        val w = Rig().learnt()
        w.working = true
        assertEquals(Heed.SHORT, w.say(STRANGER, 1_000).heed)
    }

    @Test
    fun `a television that ends soon after it was cut off is no short word`() {
        for (more in listOf(0, 500, 1_000)) {
            val w = Rig().learnt()
            w.working = true
            w.talk(VOICE, 3_000)
            while (w.finals().isEmpty()) w.play(STRANGER, 20)
            val calls = w.calls.size
            w.talk(STRANGER, more)
            w.play(STRANGER, 100)
            w.play(ROOM, 900)
            val rest = w.finals().last()
            assertEquals("$more", Heed.OTHER to false, rest.heed to rest.stopOnly)
            assertEquals("nothing of it is sent", calls, w.calls.size)
        }
    }

    @Test
    fun `what is held for the next sentence is let go of when nobody speaks`() {
        val w = Rig().learnt()
        w.working = true
        w.talk(VOICE, 3_000)
        while (w.finals().isEmpty()) w.play(STRANGER, 20)
        w.play(ROOM, 5_000)
        assertEquals("a word long after a television was cut off is a short one", Heed.SHORT, w.say(STRANGER, 500).heed)
    }

    @Test
    fun `a short sentence has a lower bar`() {
        val w = Rig().learnt()
        w.like = { 0.27 }
        assertEquals(Heed.HEARD, w.say(VOICE, 500).heed)
        assertEquals(Heed.OTHER, w.say(VOICE, 3_000).heed)
    }

    // ---- long ones ----

    @Test
    fun `a television that nobody talks over is dropped at the cut`() {
        val w = Rig().learnt()
        w.talk(STRANGER, VoiceLimits.CUT_MS + 5_000)
        assertEquals(1, w.finals().size)
        assertEquals(VoiceHost.OTHER_VOICE, w.finals().single().sound.dropped)
        assertEquals(0, w.calls.size)
    }

    @Test
    fun `a long sentence of the user's stays one`() {
        val w = Rig().learnt()
        val said = w.say(VOICE, VoiceLimits.CUT_MS + 6_000)
        assertEquals(1, w.finals().size)
        assertEquals("both parts", 2, said.parts)
        assertEquals(Heed.HEARD, said.heed)
    }

    /** At its end it is heard, so at the cut it is not nobody's. */
    @Test
    fun `nor is one cut in two whose voice is little known and only half alike`() {
        val w = Rig().halfAlike()
        val said = w.say(VOICE, VoiceLimits.CUT_MS + 14_000)
        assertEquals(Triple(1, Heed.HEARD, 2), Triple(w.finals().size, said.heed, said.parts))
        assertEquals("each word once", (VoiceLimits.CUT_MS + 14_000) * 4 / 5, w.written())
    }

    @Test
    fun `a television after that does not hold it back`() {
        val w = Rig().halfAlike()
        w.talk(VOICE, VoiceLimits.CUT_MS + 1_000)
        w.like = { 0.05 }
        var waited = 0
        while (w.finals().isEmpty() && waited < 10_000) { w.talk(STRANGER, 500); waited += 500 }
        assertTrue("$waited", waited <= 4_000)
        assertEquals(Heed.HEARD, w.finals().single().heed)
    }

    @Test
    fun `a television after a long sentence does not hold it back`() {
        val w = Rig().learnt()
        w.talk(VOICE, VoiceLimits.CUT_MS - 1_000)
        var waited = 0
        while (w.finals().isEmpty() && waited < 10_000) { w.talk(STRANGER, 500); waited += 500 }
        assertTrue("$waited", waited <= 4_000)
        assertEquals(1, w.finals().single().parts)
        assertNull(w.finals().single().sound.dropped)
    }

    @Test
    fun `a last word after the cut is judged with what came before it`() {
        val w = Rig().learnt()
        w.talk(STRANGER, 3_000)
        w.talk(VOICE, VoiceLimits.CUT_MS - 3_500)
        w.play(STRANGER, 400)
        w.play(ROOM, 900)
        assertEquals(2, w.finals().single().parts)
    }

    @Test
    fun `a short end of a long sentence is no short sentence`() {
        val w = Rig().learnt()
        w.working = true
        w.like = { if (w.at < 4_900 + VoiceLimits.CUT_MS) 0.9 else 0.05 }
        w.talk(VOICE, VoiceLimits.CUT_MS)
        w.play(ROOM, 900)
        val said = w.finals().single()
        assertEquals("the log says what became of the sentence", Heed.HEARD to false, said.heed to said.stopOnly)
        assertEquals("and the end of it is not sent", 1, said.parts)
    }

    /** The cut comes in the silence after the last word, so there is nothing in the part after it. */
    @Test
    fun `a sentence that ends with the cut is heard, and the lock did not fail`() {
        for (ms in 24_600..26_000 step 100) {
            val w = Rig().learnt()
            w.broken = true
            repeat(LockLimits.FAILURES - 1) { w.say(VOICE, 2_000) }
            w.broken = false
            w.calls.clear()
            w.play(VOICE, ms)
            w.play(ROOM, 900)
            assertEquals("$ms", Heed.HEARD, w.finals().last().heed)
            assertTrue("$ms: no empty clip is sent", w.calls.none { it.clip.isEmpty() })
        }
        val first = Rig()
        first.play(VOICE, 25_300)
        first.play(ROOM, 900)
        assertEquals("it teaches as any other", Heed.OTHER, first.say(STRANGER, 4_000).heed)
    }

    /** With nothing in the last part no model is asked about it, which is no sign that it works. */
    @Test
    fun `a model that fails is given up however the sentences end`() {
        for (ms in 25_000..25_400 step 100) {
            val w = Rig().learnt()
            w.broken = true
            repeat(LockLimits.FAILURES) {
                assertTrue("$ms", w.ear.on)
                w.play(VOICE, ms)
                w.play(ROOM, 900)
            }
            assertFalse("$ms", w.ear.on)
        }
    }

    @Test
    fun `a television after a command that nobody judged does not hold it back`() {
        val w = Rig().learnt()
        w.broken = true
        w.talk(VOICE, VoiceLimits.CUT_MS - 1_000)
        w.broken = false
        var waited = 0
        while (w.finals().isEmpty() && waited < 10_000) { w.talk(STRANGER, 500); waited += 500 }
        assertTrue("$waited", waited <= 4_000)
        assertEquals("the command, and nothing of the other", 1, w.finals().single().parts)
    }

    /** News on the radio without a pause: one sentence, for as long as nobody is ignored. */
    @Test
    fun `a sound of the phone's lets a television through for that part alone`() {
        val w = Rig().learnt()
        w.delay = 100
        w.talk(STRANGER, 5_000)
        w.aside = true
        w.talk(STRANGER, 2_000)
        w.aside = false
        w.talk(STRANGER, 90_000)
        assertTrue("${w.done.sumOf { it.ms(1) }} ms", w.done.sumOf { it.ms(1) } <= VoiceLimits.CUT_MS)
        val before = w.finals().size
        w.talk(VOICE, 3_000)
        var waited = 0
        while (w.finals().drop(before).none { it.text.isNotEmpty() } && waited < 10_000) { w.talk(STRANGER, 500); waited += 500 }
        assertTrue("the command ends after $waited ms", waited <= 4_000)
    }

    @Test
    fun `a voice that is learnt while a television talks on counts from then on`() {
        val w = Rig()
        w.delay = 900 // it is judged after the television has begun
        w.talk(VOICE, 4_000)
        w.play(ROOM, 800)
        w.talk(STRANGER, 93_000)
        assertEquals("nothing of it is written down", 0, w.done.sumOf { it.ms(1) })
        assertTrue("and little is sent", w.calls.sumOf { it.clip.ms(1) } <= 1_500)
    }

    @Test
    fun `only the parts that teach count as learnt`() {
        val w = Rig()
        w.aside = true
        w.talk(VOICE, VoiceLimits.CUT_MS - 500)
        w.aside = false
        w.talk(VOICE, 1_000)
        w.play(ROOM, 900)
        assertEquals("half a second of a voice is not enough", Heed.LEARNING, w.say(STRANGER, 4_000).heed)
    }

    @Test
    fun `words show in the second part too`() {
        val w = Rig().learnt()
        w.talk(VOICE, VoiceLimits.CUT_MS)
        val calls = w.calls.size
        w.talk(VOICE, 5_000)
        assertTrue(w.calls.size > calls)
    }

    @Test
    fun `a command begun just before a television is cut off is heard once`() {
        for (before in listOf(24_800, 25_000, 25_200)) {
            val w = Rig().learnt()
            w.play(STRANGER, before)
            w.play(VOICE, 3_000)
            w.play(ROOM, 900)
            assertEquals("$before", 1, w.finals().count { it.text.isNotEmpty() })
            assertTrue("$before: all of it", w.calls.last().clip.ms(0) >= 2_900)
        }
    }

    // ---- the phone's own sound ----

    @Test
    fun `while the phone plays sound everybody is heard and nobody is learnt`() {
        val w = Rig().learnt()
        w.aside = true
        val said = w.say(STRANGER, 4_000)
        assertEquals(Heed.ASIDE, said.heed)
        assertTrue(said.text.isNotEmpty())
        assertTrue("the score is noted all the same", said.sound.verdict!!.score!! < 0.3)
        assertTrue("and it shows", w.movedMs >= 4_000)
        val fresh = Rig()
        fresh.aside = true
        repeat(3) { fresh.say(STRANGER, 4_000) }
        fresh.aside = false
        assertEquals(Heed.LEARNING, fresh.say(VOICE, 4_000).heed)
        assertEquals(Heed.HEARD, fresh.say(VOICE, 4_000).heed)
    }

    @Test
    fun `sound that begins in the middle of a sentence lets all of it through`() {
        val w = Rig().learnt()
        w.talk(STRANGER, 2_500)
        w.aside = true
        w.talk(STRANGER, 1_500)
        w.play(ROOM, 900)
        assertEquals(Heed.ASIDE, w.finals().single().heed)
        assertTrue("and from then on it shows: ${w.movedMs}", w.movedMs in 1_000..2_200)
    }

    // ---- a model that is late, or fails ----

    @Test
    fun `a model that does not answer in time takes no words from the user`() {
        val w = Rig().learnt()
        w.slow = true
        w.talk(VOICE, 2_000)
        w.play(ROOM, 3_000)
        val said = w.finals().single()
        assertEquals(Heed.FAILED, said.heed)
        assertTrue(said.text.isNotEmpty())
        assertEquals("the pill says so", 1, w.failed)
        // What comes after that decides nothing and teaches nothing.
        w.answer()
        assertEquals(1, w.finals().size)
        w.slow = false
        assertEquals(Heed.OTHER, w.say(STRANGER, 4_000).heed)
    }

    @Test
    fun `a model that answers nothing after a short sentence`() {
        val w = Rig().learnt()
        w.slow = true
        w.talk(VOICE, 1_000)
        w.play(ROOM, 3_000)
        assertEquals(Heed.FAILED, w.finals().single().heed)
        assertEquals(1, w.failed)
    }

    @Test
    fun `one piece without an answer decides against nobody`() {
        val w = Rig().learnt()
        w.like = { if (it == 1) null else 0.05 }
        val said = w.say(VOICE, 4_000)
        assertEquals(Heed.FAILED, said.heed)
        assertTrue(said.text.isNotEmpty())
    }

    @Test
    fun `a sentence with a piece that failed waits for no other`() {
        val w = Rig().learnt()
        w.slow = true
        w.talk(VOICE, 2_000)
        w.play(ROOM, 700)
        assertEquals("the first piece was late before the sentence was over, and the second is still open", Heed.FAILED, w.finals().single().heed)
        assertTrue(w.finals().single().text.isNotEmpty())
        assertEquals("no timer is left", 0, w.timers.size)
        val none = Rig().learnt()
        none.broken = true
        none.talk(VOICE, 1_000)
        none.play(ROOM, 640)
        assertEquals("a phone that cannot open the model does not wait either", Heed.FAILED, none.finals().single().heed)
    }

    @Test
    fun `a model that is too slow for a television that never pauses is given up`() {
        val w = Rig().learnt()
        w.delay = 1_200
        w.talk(STRANGER, 3 * VoiceLimits.CUT_MS + 5_000)
        assertFalse("it never comes to the end of a sentence", w.ear.on)
        assertEquals(LockLimits.FAILURES, w.failed)
        assertTrue("and it is not asked in vain: ${w.asked}", w.asked < 20)
    }

    @Test
    fun `a model that fails in the middle of a stranger's sentence hides nobody any more`() {
        val w = Rig().learnt()
        w.talk(STRANGER, 3_000)
        assertEquals(0, w.movedMs)
        w.slow = true
        w.talk(STRANGER, 2_500)
        assertTrue("everybody is heard again", w.movedMs > 0)
        assertTrue(w.calls.isNotEmpty())
    }

    @Test
    fun `while the model is late the user's words show as they do without a lock`() {
        val w = Rig().learnt()
        w.slow = true
        w.talk(VOICE, 1_500)
        assertEquals("the first piece may still be answered", 0, w.calls.size)
        w.talk(VOICE, 2_500)
        assertTrue(w.calls.isNotEmpty())
        w.answer()
        w.talk(VOICE, 1_000)
        assertTrue("an answer that late changes nothing", w.calls.last().clip.size / FRAME_SAMPLES > 4_000 / FRAME_MS)
    }

    @Test
    fun `an answer in time is waited for`() {
        val w = Rig().learnt()
        w.slow = true
        w.talk(STRANGER, 1_000)
        w.play(ROOM, 800)
        assertEquals("the sentence is over and nothing is decided", 0, w.finals().size)
        w.answer()
        assertEquals(Heed.OTHER, w.finals().single().heed)
        assertEquals(0, w.calls.size)
        assertEquals("no timer is left", 0, w.timers.size)
    }

    @Test
    fun `three failures in a row end the lock, and one good answer between them does not`() {
        val w = Rig().learnt()
        for (broken in listOf(true, true, false, true, true)) {
            w.broken = broken
            w.say(VOICE, 2_000)
        }
        assertTrue(w.ear.on)
        w.say(VOICE, 2_000)
        assertFalse(w.ear.on)
        w.broken = false
        val asked = w.asked
        assertNull("from then on there is no lock", w.say(STRANGER, 4_000).sound.verdict)
        assertEquals(asked, w.asked)
    }

    // ---- the user changes their mind ----

    @Test
    fun `listen to everyone holds for the sentence being spoken`() {
        val w = Rig().learnt()
        w.talk(STRANGER, 3_000)
        assertEquals(0, w.calls.size)
        w.host.open()
        w.talk(STRANGER, 3_000)
        assertTrue("their words show while they speak", w.calls.isNotEmpty())
        assertEquals(3_000, w.movedMs)
        w.play(ROOM, 900)
        val said = w.finals().single()
        assertEquals(Heed.OPEN, said.heed)
        assertTrue("from its beginning: ${w.calls.last().clip.ms(1)}", w.calls.last().clip.ms(1) >= 3_000)
        assertNull("and for all that come", w.say(STRANGER, 4_000).sound.verdict)
        assertFalse(w.ear.on)
    }

    @Test
    fun `a change in Settings holds from the next sentence on`() {
        val w = Rig().learnt()
        w.whom = ListenTo.EVERYONE
        assertNull(w.say(STRANGER, 4_000).sound.verdict)
        w.whom = ListenTo.STARTER
        assertEquals("the voice from before is forgotten", Heed.LEARNING, w.say(STRANGER, 4_000).heed)
    }

    @Test
    fun `a talk that ends during a check leaves nothing behind`() {
        val w = Rig().learnt()
        w.slow = true
        w.talk(STRANGER, 1_000)
        w.play(ROOM, 800)
        w.told.clear()
        w.host.close()
        w.answer()
        w.timers.toList().forEach { it.second() }
        assertEquals(emptyList<Heard>(), w.told)
        assertEquals(0, w.calls.size)
        assertFalse(w.ear.on)
    }

    @Test
    fun `strangers do not keep the microphone open`() {
        val w = Rig().learnt()
        var played = 0
        while (w.told.none { it is Heard.Idle } && played < 2 * VoiceLimits.IDLE_MS) { w.say(STRANGER, 4_000); played += 4_900 }
        assertTrue("after $played ms", played in VoiceLimits.IDLE_MS - 10_000..VoiceLimits.IDLE_MS + 20_000)
        val user = Rig().learnt()
        repeat(VoiceLimits.IDLE_MS / 4_900 + 5) { user.say(VOICE, 4_000) }
        assertTrue(user.told.none { it is Heard.Idle })
    }

    /** Its next sentence has begun by the time the model has judged the one before. */
    @Test
    fun `nor does a television that never pauses, however long the model takes`() {
        for (delay in listOf(0L, 100L, 600L)) for (pause in listOf(0, 900)) {
            val w = Rig().learnt()
            w.delay = delay
            var played = 0
            while (w.told.none { it is Heard.Idle } && played < 2 * VoiceLimits.IDLE_MS) { w.talk(STRANGER, 35_000); w.play(ROOM, pause); played += 35_000 + pause }
            assertTrue("$delay ms, pause $pause: after $played ms", played <= VoiceLimits.IDLE_MS + 70_000)
        }
        val w = Rig().learnt()
        w.delay = 100
        w.talk(STRANGER, VoiceLimits.IDLE_MS - 60_000)
        w.talk(VOICE, 3_000)
        w.told.clear()
        w.talk(STRANGER, VoiceLimits.IDLE_MS - 60_000)
        assertTrue("the user's command begins the time anew", w.told.none { it is Heard.Idle })
    }

    @Test
    fun `nor does one whose next sentence begins before the last is judged`() {
        val w = Rig().learnt()
        w.delay = 800
        val pauses = listOf(600, 700, 800, 1_000)
        var played = 0
        var n = 0
        while (w.told.none { it is Heard.Idle } && played < 2 * VoiceLimits.IDLE_MS) {
            val pause = pauses[n++ % 4]
            w.talk(STRANGER, 4_000)
            w.play(ROOM, pause)
            played += 4_000 + pause
        }
        assertTrue("after $played ms", played <= VoiceLimits.IDLE_MS + 30_000)
    }

    @Test
    fun `nor does a cough now and then in front of one`() {
        for (every in listOf(60_000, 200_000, 280_000)) {
            val w = Rig().learnt()
            w.delay = 100
            var played = 0
            var next = every
            while (w.told.none { it is Heard.Idle } && played < 2 * VoiceLimits.IDLE_MS) {
                w.talk(STRANGER, 4_000)
                w.play(ROOM, 900)
                played += 4_900
                if (played < next) continue
                w.play(VOICE, 60)
                w.play(ROOM, 900)
                played += 960
                next += every
            }
            assertTrue("every $every ms: some were no voice", w.finals().any { it.sound.dropped == "no_voice" })
            assertTrue("every $every ms: after $played ms", played <= VoiceLimits.IDLE_MS + 20_000)
        }
    }

    @Test
    fun `nor do short words that could only stop a task`() {
        val w = Rig().learnt()
        w.working = true
        var played = 0
        while (w.told.none { it is Heard.Idle } && played < 2 * VoiceLimits.IDLE_MS) { w.say(STRANGER, 500); played += 1_400 }
        assertTrue("after $played ms", played <= VoiceLimits.IDLE_MS + 20_000)
    }

    // ---- only the saved voice ----

    private fun onlyMe() = Rig().apply { whom = ListenTo.ME }

    @Test
    fun `only the saved voice is heard, from the first word on`() {
        val w = onlyMe()
        val other = w.say(STRANGER, 4_000)
        assertEquals("" to VoiceHost.OTHER_VOICE, other.text to other.sound.dropped)
        assertEquals("nobody is learnt first", Heed.OTHER, other.heed)
        assertEquals("nothing is sent, and nothing shows", 0 to 0, w.calls.size to w.movedMs)
        for (ms in listOf(500, 1_000, 2_000, 4_000)) {
            val said = w.say(VOICE, ms)
            assertEquals("$ms", Heed.HEARD to false, said.heed to said.stopOnly)
            assertTrue("$ms", said.text.isNotEmpty())
        }
        assertTrue("a longer one shows as it is spoken", w.movedMs > 1_500)
        assertEquals(Heed.OTHER, w.say(STRANGER, 4_000).heed)
    }

    @Test
    fun `the saved voice has one bar for all, and a higher one`() {
        for (ms in listOf(500, 1_000, 3_000)) {
            val w = onlyMe()
            w.like = { 0.39 }
            assertEquals("$ms", Heed.OTHER, w.say(VOICE, ms).heed)
            assertEquals("nothing of it shows either", 0 to 0, w.calls.size to w.movedMs)
            w.like = { 0.41 }
            assertEquals("$ms", Heed.HEARD, w.say(VOICE, ms).heed)
        }
    }

    @Test
    fun `no sentence changes the saved voice`() {
        val w = onlyMe()
        w.like = { 0.5 }
        repeat(20) { assertEquals(Heed.HEARD, w.say(VOICE, 4_000).heed) }
        w.like = null
        val said = w.say(VOICE, 2_000).sound.verdict!!
        assertTrue("${said.score}", said.score!! > 0.99)
        assertEquals(VoiceLearner.SAVED_MS, said.knownMs)
    }

    @Test
    fun `nor does what the phone plays, or how a sentence was sorted`() {
        val w = onlyMe()
        w.aside = true
        assertEquals(Heed.OTHER, w.say(STRANGER, 4_000).heed)
        assertEquals(0 to 0, w.calls.size to w.movedMs)
        w.ignored = true
        repeat(3) { assertEquals(Heed.HEARD, w.say(VOICE, 2_000).heed) }
        w.sorts = { } // nobody waits for that
        w.say(VOICE, 2_000)
        assertEquals(Heed.OTHER, w.say(STRANGER, 2_000).heed)
    }

    @Test
    fun `the user's command is found in the middle of a television's sentence`() {
        val w = onlyMe()
        w.talk(STRANGER, 6_000)
        w.talk(VOICE, 3_000)
        w.talk(STRANGER, 6_000)
        w.play(ROOM, 900)
        assertEquals(1, w.finals().count { it.text.isNotEmpty() })
        assertTrue(w.done.sumOf { it.ms(0) } >= 2_200)
        for (call in w.calls) assertTrue("of the television: ${call.clip.ms(1)}", call.clip.ms(1) <= 1_500)
    }

    @Test
    fun `where the model fails nobody is heard, however often`() {
        val w = onlyMe()
        w.broken = true
        repeat(LockLimits.FAILURES + 2) {
            val said = w.say(VOICE, 2_000)
            assertEquals("" to Heed.UNSURE, said.text to said.heed)
            assertEquals("the pill says so each time", it + 1, w.failed)
        }
        assertEquals(0 to 0, w.calls.size to w.movedMs)
        w.broken = false
        assertEquals("and it goes on once the model answers", Heed.HEARD, w.say(VOICE, 2_000).heed)
        assertEquals(Heed.OTHER, w.say(STRANGER, 2_000).heed)
        w.whom = ListenTo.STARTER
        assertTrue("another choice does not pay for it", w.ear.opens)
    }

    @Test
    fun `an answer that comes too late is none`() {
        val w = onlyMe()
        w.slow = true
        w.talk(STRANGER, 2_000)
        w.play(ROOM, 900 + LockLimits.LATE_MS.toInt())
        assertEquals(Heed.UNSURE, w.finals().single().heed)
        w.answer()
        w.play(ROOM, 1_000)
        assertEquals(Triple(1, 0, 0), Triple(w.finals().size, w.calls.size, w.movedMs))
    }

    /** What is left of it could say something else: "but don't send it" may have been in the part that is missing. */
    @Test
    fun `a check that fails takes all of a long sentence with it`() {
        // In the middle of the first part, and after one that was the user's from end to end.
        for (good in listOf(24_000, VoiceLimits.CUT_MS + 2_000)) {
            val w = onlyMe()
            w.talk(VOICE, good)
            assertTrue(w.calls.isNotEmpty())
            w.broken = true
            w.talk(VOICE, 24_000)
            w.broken = false
            w.calls.clear()
            w.movedMs = 0
            w.changes = 0
            val words = w.told.count { it is Heard.Words }
            w.talk(VOICE, 10_000)
            assertEquals("the pill does not move for what is lost, not for one frame", 0 to 0, w.movedMs to w.changes)
            val before = w.failed
            w.play(ROOM, 900)
            assertTrue("it was said", before > 0)
            assertEquals("and again now that it is gone, or nobody would know why", before + 1, w.failed)
            val said = w.finals().single()
            assertEquals("one sentence still", Heed.UNSURE to "", said.heed to said.text)
            assertEquals(VoiceHost.OTHER_VOICE, said.sound.dropped)
            assertEquals("nothing more of it is sent, or shows", 0 to words, w.calls.size to w.told.count { it is Heard.Words })
            assertEquals("the next one is heard", Heed.HEARD, w.say(VOICE, 2_000).heed)
            assertEquals("and nothing is said of it", before + 1, w.failed)
            assertTrue(w.movedMs > 0)
        }
        val early = onlyMe()
        early.broken = true
        early.talk(VOICE, 2_000)
        early.broken = false
        early.talk(VOICE, 2_000)
        early.play(ROOM, 900)
        assertEquals("whichever part it was", "", early.finals().single().text)
    }

    /** Whoever talks straight on after the owner would not be heard alone, and is not carried by the owner's score. */
    @Test
    fun `somebody half alike right after the user, or before them, is cut out`() {
        for (theirs in listOf(0.22, 0.30, 0.34)) for (first in listOf(true, false)) {
            val w = onlyMe()
            w.like = { if (it < 4 == first) 0.65 else theirs }
            w.talk(VOICE, 7_500)
            w.play(ROOM, 900)
            assertEquals(Heed.HEARD, w.finals().single().heed)
            val sent = w.done.single().size / FRAME_SAMPLES * FRAME_MS
            assertTrue("$theirs, the user ${if (first) "first" else "last"}: $sent ms", sent in 3_000..4_600)
        }
        val alone = onlyMe()
        alone.like = { if (it == 4) 0.3 else 0.65 }
        alone.talk(VOICE, 7_500)
        alone.play(ROOM, 900)
        assertTrue("one weak piece leaves no hole", alone.done.single().size / FRAME_SAMPLES * FRAME_MS > 7_000)
    }

    @Test
    fun `without a saved voice nobody is heard`() {
        val w = onlyMe()
        w.saved = null
        assertEquals(Heed.UNSURE, w.say(VOICE, 4_000).heed)
        w.talk(VOICE, VoiceLimits.CUT_MS + 3_000)
        w.play(ROOM, 900)
        assertEquals(Heed.UNSURE, w.finals().last().heed)
        assertEquals(0 to 0, w.calls.size to w.movedMs)
        assertTrue(w.failed >= 2)
        assertTrue(w.ear.on)
    }

    @Test
    fun `anybody's short word can stop a task, also where the model fails, and nothing else`() {
        for (broken in listOf(false, true)) {
            val w = onlyMe()
            w.broken = broken
            assertFalse("with nothing to stop it is not sent", w.say(STRANGER, 500).stopOnly)
            assertEquals(0, w.calls.size)
            w.working = true
            val said = w.say(STRANGER, 500)
            assertEquals(Heed.SHORT to true, said.heed to said.stopOnly)
            assertTrue(said.text.isNotEmpty())
            assertEquals("it never shows", 0, w.movedMs)
            w.calls.clear()
            assertTrue(w.say(STRANGER, 2_000).heed!!.drops)
            assertEquals("a longer one is never sent", 0, w.calls.size)
        }
    }

    /** One tap on the pill would take the lock away from whoever saved their voice. */
    @Test
    fun `nothing but Settings lets others in`() {
        val w = onlyMe()
        assertEquals("the pill has no row for it", true to false, w.ear.on to w.ear.opens)
        w.talk(STRANGER, 2_000)
        w.host.open()
        w.talk(STRANGER, 2_000)
        w.play(ROOM, 900)
        assertEquals(Heed.OTHER, w.finals().single().heed)
        assertEquals(Heed.OTHER, w.say(STRANGER, 2_000).heed)
        assertEquals(0 to 0, w.calls.size to w.movedMs)
        val starter = Rig()
        assertEquals(true to true, starter.ear.on to starter.ear.opens)
        w.whom = ListenTo.STARTER
        assertTrue("nor was it meant for later", w.ear.opens)
        starter.host.open()
        assertEquals(false to false, starter.ear.on to starter.ear.opens)
        starter.whom = ListenTo.ME
        assertEquals("what was open for whoever starts is not open here", Heed.OTHER, starter.say(STRANGER, 2_000).heed)
    }

    @Test
    fun `a change of the choice counts from the next sentence on, and starts anew`() {
        val w = Rig()
        w.say(STRANGER, 4_000)
        w.whom = ListenTo.ME
        assertEquals("they started the talk, and are not the saved voice", Heed.OTHER, w.say(STRANGER, 2_000).heed)
        assertEquals(Heed.HEARD, w.say(VOICE, 4_000).heed)
        w.whom = ListenTo.STARTER
        assertEquals("the saved voice taught nothing", Heed.LEARNING, w.say(STRANGER, 4_000).heed)
        w.whom = ListenTo.ME
        w.talk(STRANGER, 2_000)
        w.whom = ListenTo.EVERYONE
        w.talk(STRANGER, 2_000)
        w.play(ROOM, 900)
        assertEquals("this one began under the lock", Heed.OTHER, w.finals().last().heed)
        assertNull(w.say(STRANGER, 2_000).heed)
    }

    @Test
    fun `a sentence from before the choice teaches nobody and holds nobody up`() {
        val w = Rig()
        w.sorts = { }
        w.slow = true
        w.talk(STRANGER, 1_000)
        w.play(ROOM, 700)
        w.whom = ListenTo.ME
        w.play(STRANGER, 300)
        w.answer()
        w.slow = false
        assertEquals("it began under the other", Heed.LEARNING, w.finals().single().heed)
        w.talk(STRANGER, 2_000)
        w.play(ROOM, 900)
        assertEquals(listOf(Heed.LEARNING, Heed.OTHER), w.finals().map { it.heed })
    }

    /** One sentence of a television's can last all evening, and Settings says already that nobody else is heard. */
    @Test
    fun `whoever is being heard as the choice is made is heard no longer`() {
        for (before in listOf(ListenTo.EVERYONE, ListenTo.STARTER)) {
            val w = Rig()
            w.whom = before
            w.talk(STRANGER, 30_000)
            assertTrue(w.calls.isNotEmpty())
            w.whom = ListenTo.ME
            w.talk(STRANGER, 500)
            w.calls.clear()
            w.movedMs = 0
            val said = w.finals().single()
            assertEquals("nothing comes of what it said so far", "" to VoiceHost.OTHER_VOICE, said.text to said.sound.dropped)
            assertEquals("and nothing failed", 0, w.failed)
            w.talk(STRANGER, 30_000)
            assertEquals("$before", 0 to 0, w.calls.size to w.movedMs)
            assertEquals(Heed.HEARD, w.also { it.play(ROOM, 900) }.say(VOICE, 2_000).heed)
        }
    }

    /** Voice ends after five minutes without the user. What was heard until the choice was made is none of them. */
    @Test
    fun `choosing Only me does not end voice`() {
        for (before in listOf(ListenTo.EVERYONE, ListenTo.STARTER)) for (quiet in listOf(0, VoiceLimits.IDLE_MS - 10_000)) {
            val w = Rig()
            w.whom = before
            w.play(ROOM, quiet)
            repeat(if (quiet == 0) VoiceLimits.IDLE_MS / 10_000 + 1 else 2) { w.talk(STRANGER, 10_000); w.calls.clear(); w.done.clear() }
            assertEquals("one sentence, and it goes on", 0, w.finals().size)
            w.whom = ListenTo.ME
            w.talk(STRANGER, 500)
            assertEquals(1, w.finals().size)
            w.play(ROOM, 5_000)
            assertEquals("$before after $quiet ms", 0, w.told.count { it is Heard.Idle })
            assertEquals(Heed.HEARD, w.say(VOICE, 2_000).heed)
        }
    }

    /** The first command is still being sorted, or the model still thinks, as Settings change. */
    @Test
    fun `choosing Only me lets nobody in who was ignored a moment ago`() {
        for (person in listOf(STRANGER, VOICE)) for (sorting in listOf(true, false)) {
            val heed = if (person === STRANGER) Heed.OTHER else Heed.HEARD
            val w = Rig()
            if (sorting) w.sorts = { }
            w.say(VOICE, 1_500)
            w.slow = !sorting
            w.talk(person, 1_000)
            w.play(ROOM, 700)
            assertEquals("not decided yet", if (sorting && person === VOICE) 2 else 1, w.finals().size)
            w.calls.clear()
            w.whom = ListenTo.ME
            w.play(person, 300)
            w.answer()
            w.slow = false
            w.ear.sorted(1, false)
            w.play(ROOM, 900)
            val said = w.finals()[1]
            assertEquals("sorting $sorting", heed to (person === VOICE), said.heed to said.text.isNotEmpty())
            if (person === STRANGER) assertEquals(0, w.calls.size)
        }
        val w = Rig()
        w.say(VOICE, 1_500)
        w.slow = true
        w.talk(STRANGER, 1_000)
        w.play(ROOM, 700)
        w.whom = ListenTo.EVERYONE
        w.play(STRANGER, 300)
        w.answer()
        w.play(ROOM, 900)
        assertTrue("where everyone is chosen they are", w.finals()[1].text.isNotEmpty())
    }

    @Test
    fun `a talk that ends during a check says nothing any more`() {
        for (broken in listOf(false, true)) {
            val w = onlyMe()
            w.slow = true
            w.talk(VOICE, 1_000)
            w.play(ROOM, 800)
            assertEquals("the sentence is over, and not judged yet", 0 to 0, w.finals().size to w.failed)
            w.told.clear()
            w.host.close()
            w.answer(right = !broken)
            w.timers.toList().forEach { it.second() }
            assertEquals("$broken", Triple(emptyList<Heard>(), 0, 0), Triple(w.told.toList(), w.failed, w.calls.size))
        }
    }

    @Test
    fun `a television does not keep the microphone open, whether or not it can be judged`() {
        fun idles(pause: Int, set: Rig.() -> Unit) {
            val w = onlyMe().apply(set)
            var played = 0
            while (w.told.none { it is Heard.Idle } && played < 2 * VoiceLimits.IDLE_MS) { w.talk(STRANGER, 4_000); w.play(ROOM, pause); played += 4_000 + pause }
            assertTrue("pause $pause: after $played ms", played <= VoiceLimits.IDLE_MS + 40_000)
            assertEquals(0 to 0, w.calls.size to w.movedMs)
        }
        // One that never pauses has no end of a sentence to count at.
        for (pause in listOf(0, 900)) {
            idles(pause) { }
            idles(pause) { broken = true }
            idles(pause) { saved = null }
            idles(pause) { delay = LockLimits.LATE_MS + 500 }
        }
    }

    @Test
    fun `nor does one that goes on after the user, once the model fails`() {
        val w = onlyMe()
        w.talk(VOICE, 2_000)
        assertTrue(w.movedMs > 0)
        w.broken = true
        w.talk(STRANGER, 1_000)
        w.movedMs = 0
        var played = 0
        while (w.told.none { it is Heard.Idle } && played < 2 * VoiceLimits.IDLE_MS) { w.talk(STRANGER, 4_000); played += 4_000 }
        assertTrue("after $played ms", played <= VoiceLimits.IDLE_MS + 40_000)
        assertEquals("nor does the pill move for it", 0, w.movedMs)
        assertEquals("", w.finals().joinToString("") { it.text })
        assertEquals("it is said when it fails and when all of it is gone, not all the time", 2, w.failed)
    }

    /** The sentence of a television that could not be judged ends at the cut, or the user's command would be lost with it. */
    @Test
    fun `a command after a television that could not be judged is heard`() {
        for (failing in listOf(true, false)) {
            val w = onlyMe()
            val voice = w.saved
            if (failing) w.broken = true else w.saved = null
            w.talk(STRANGER, VoiceLimits.CUT_MS - 1_000)
            w.broken = false
            w.saved = voice
            w.talk(STRANGER, 4_000)
            w.talk(VOICE, 3_000)
            w.play(ROOM, 900)
            assertEquals("$failing", listOf(Heed.UNSURE, Heed.HEARD), w.finals().map { it.heed }.take(2))
        }
    }

    @Test
    fun `an answer that does not come stops the bars too`() {
        val w = onlyMe()
        w.talk(VOICE, 2_500)
        assertTrue(w.movedMs > 0)
        w.slow = true
        w.talk(STRANGER, 2_500)
        w.movedMs = 0
        w.talk(STRANGER, 5_000)
        assertEquals(0, w.movedMs)
    }

    @Test
    fun `whoever is heard is not cut off, however long they talk`() {
        val w = onlyMe()
        repeat(VoiceLimits.IDLE_MS / 10_000 + 4) { w.talk(VOICE, 10_000); w.calls.clear(); w.done.clear() }
        assertEquals(0, w.finals().size)
    }

    @Test
    fun `one answer that is missing stops the bars, and somebody who talks on ends the sentence`() {
        val w = onlyMe()
        w.talk(VOICE, 2_000)
        w.broken = true
        w.talk(STRANGER, 1_000)
        w.broken = false
        w.movedMs = 0
        w.talk(STRANGER, 30_000)
        assertEquals(1 to 0, w.finals().size to w.movedMs)
        assertEquals("", w.finals().single().text)
    }

    @Test
    fun `an answer that is missing does not cut the user off`() {
        val w = onlyMe()
        w.talk(VOICE, 28_000)
        w.broken = true
        w.talk(VOICE, 28_000)
        assertEquals("the sentence goes on", 0, w.finals().size)
    }
}
