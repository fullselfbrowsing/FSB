package com.fullselfbrowsing.phone.voice

import com.fullselfbrowsing.phone.voice.Sounds.ROOM
import com.fullselfbrowsing.phone.voice.Sounds.VOICE
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** One voice, learnt from what its owner reads. The speaker model is made of numbers here. */
class VoiceLearnerTest {
    private class Rig {
        val learnt = mutableListOf<Int>()
        val done = mutableListOf<FloatArray?>()
        val open = mutableListOf<() -> Unit>()
        val pieces = mutableListOf<FloatArray>()
        /** The model's answer to each piece, by its number. */
        var print: (Int) -> FloatArray? = { floatArrayOf(1f, 0f, 0f) }
        var slow = false
        var broken = 0
        var at = 0L
        val timers = mutableListOf<Pair<Long, () -> Unit>>()
        private val later = Later { ms, work -> (at + ms to work).let { timer -> timers += timer; Pending { timers -= timer } } }

        val learner = VoiceLearner({ piece, answer ->
            val told = print(pieces.size)
            pieces += piece
            if (slow) open += { answer(told) } else answer(told)
        }, later, object : VoiceLearner.Show {
            override fun learnt(ms: Int) { learnt += ms }
            override fun done(print: FloatArray?) { done += print }
            override fun broken() { broken += 1 }
        })

        fun pass(ms: Int) = apply {
            at += ms
            timers.filter { it.first <= at }.forEach { if (timers.remove(it)) it.second() }
        }
        fun play(frame: FloatArray, ms: Int) = apply { repeat(ms / FRAME_MS) { learner.frame(frame); pass(FRAME_MS) } }
        fun read(ms: Int) = play(VOICE, ms).play(ROOM, 700)
        /** Sentences of 2.5 s, until it is over. */
        fun all() = apply { repeat(12) { if (done.isEmpty()) read(2_500) } }
    }

    /** A new one each time: the learner wipes what it was given. */
    private val somebody get() = floatArrayOf(0f, 1f, 0f)

    @Test
    fun `it learns from twenty seconds of a voice, over as many sentences as that takes`() {
        val w = Rig()
        repeat(7) { w.read(2_500) }
        assertTrue("${w.learnt.last()}", w.done.isEmpty() && w.learnt.last() in 15_000 until VoiceLearner.SAVED_MS)
        w.read(2_500).read(2_500)
        assertEquals(1f, w.done.single()!![0], 1e-6f)
        assertEquals(VoiceLearner.SAVED_MS, w.learnt.last())
        assertEquals("the bar never goes back", w.learnt.sorted(), w.learnt)
        val asked = w.pieces.size
        w.read(2_500)
        assertEquals("and it is over", asked to 1, w.pieces.size to w.done.size)
    }

    @Test
    fun `the silence between is not counted, and never asked about`() {
        val w = Rig()
        w.read(2_500).play(ROOM, 20_000).read(2_500)
        assertTrue("${w.learnt.last()}", w.learnt.last() in 4_000..5_600)
        for (piece in w.pieces) {
            val quiet = piece.toList().chunked(FRAME_SAMPLES).takeLastWhile { frame -> frame.max() < 0.02f }.size * FRAME_MS
            assertTrue("$quiet ms", quiet <= 200)
        }
    }

    @Test
    fun `one long breath is as good as many sentences`() {
        val w = Rig()
        var switched = 0
        while (w.done.isEmpty() && w.at < 30_000) {
            w.play(VOICE, 20)
            if (w.learner.second && switched == 0) switched = w.learnt.last()
        }
        assertTrue(w.done.single() != null)
        assertTrue("half of it is heard the other way: from $switched", switched in 9_500..10_500)
        assertTrue("after ${w.at} ms", w.at in VoiceLearner.SAVED_MS..VoiceLearner.SAVED_MS + 1_000L)
        // Without a pause after a first one too.
        val late = Rig().play(VOICE, 9_000).play(ROOM, 700)
        assertFalse(late.learner.second)
        late.play(VOICE, 3_000)
        assertTrue(late.learner.second && late.done.isEmpty())
    }

    @Test
    fun `the end of a sentence teaches as much as its beginning`() {
        val w = Rig().read(2_000)
        assertEquals(2, w.pieces.size)
        val quiet = w.pieces.last().toList().chunked(FRAME_SAMPLES).takeLastWhile { frame -> frame.max() < 0.02f }.size * FRAME_MS
        assertEquals("up to the last word, with the short silence the ear hears too", VoiceLimits.TAIL_MS, quiet)
    }

    /** Whoever talks near a phone that was put down is not its owner, and the page keeps the screen on. */
    @Test
    fun `without anybody reading it ends`() {
        val w = Rig().read(2_500).play(ROOM, VoiceLearner.QUIET_MS.toInt() - 5_000)
        assertTrue(w.done.isEmpty())
        w.read(2_500).play(ROOM, VoiceLearner.QUIET_MS.toInt() - 5_000)
        assertTrue("another sentence begins the time anew", w.done.isEmpty())
        w.play(ROOM, 10_000)
        assertEquals(listOf(null), w.done.toList())
        assertEquals("nothing waits any more", 0, w.timers.size)
        w.all()
        assertEquals(1, w.done.size)
        // The microphone may give nothing at all: another app has it.
        assertEquals(listOf(null), Rig().pass(VoiceLearner.QUIET_MS.toInt()).done.toList())
    }

    @Test
    fun `nor does it go on for ever with a sentence now and then`() {
        val w = Rig()
        while (w.done.isEmpty() && w.at < 2 * VoiceLearner.MOST_MS) w.read(1_600).play(ROOM, 50_000)
        assertEquals(listOf(null), w.done.toList())
        assertTrue("after ${w.at} ms", w.at in VoiceLearner.MOST_MS..VoiceLearner.MOST_MS + 55_000)
        val read = Rig().all()
        assertEquals("what is over has no time left to run out", 0 to 1, read.timers.size to read.done.size)
        assertEquals(0, Rig().also { it.learner.close() }.timers.size)
    }

    /** A screen reader reads the sentences out, and what it says is left out by whoever hands on the sound. */
    @Test
    fun `what comes after a gap does not go on from before it`() {
        val w = Rig().play(VOICE, 1_800)
        w.learner.gap()
        val before = w.pieces.size
        assertTrue("what was read teaches", before >= 1)
        w.play(VOICE, 1_000).play(ROOM, 700)
        assertEquals("a second alone is no piece", before, w.pieces.size)
        w.learner.gap()
        assertTrue(w.done.isEmpty())
    }

    @Test
    fun `what is too short, or no voice, teaches nothing`() {
        val w = Rig()
        repeat(30) { w.read(500) }
        assertEquals("a word is no piece", 0 to 0, w.learnt.size to w.pieces.size)
        val hiss = Sounds.noise(0.2)
        w.play(VOICE, 60)
        repeat(200) { w.play(hiss(), 20) }
        w.play(ROOM, 700)
        assertEquals(0, w.learnt.lastOrNull() ?: 0)
    }

    /** The phone hears otherwise while it plays sound, and the voice has to be known both ways. */
    @Test
    fun `the second half is asked for on the other way`() {
        val w = Rig()
        val from = mutableListOf<Int>()
        repeat(12) {
            if (w.done.isEmpty()) w.read(2_500)
            if (w.learner.second) from += w.learnt.last()
        }
        assertTrue("$from", from.first() in VoiceLearner.SAVED_MS / 2..VoiceLearner.SAVED_MS / 2 + 3_000)
        assertFalse(Rig().read(2_500).learner.second)
    }

    @Test
    fun `it is over once the last answer is there`() {
        val w = Rig()
        w.slow = true
        w.all()
        assertTrue(w.done.isEmpty())
        w.open.dropLast(1).forEach { it() }
        assertTrue(w.done.isEmpty())
        w.open.last()()
        assertEquals(1, w.done.size)
    }

    @Test
    fun `two voices are no voice, and a model that fails is said at once`() {
        for (often in 2..4) {
            val two = Rig()
            two.print = { if (it % often == 0) somebody else floatArrayOf(1f, 0f, 0f) }
            assertEquals("every $often. piece", listOf(null), two.all().done.toList())
        }
        val failing = Rig()
        failing.print = { if (it == 3) null else floatArrayOf(1f, 0f, 0f) }
        failing.all()
        assertEquals("not after twenty seconds of reading, and not as if the room were to blame", Triple(1, 0, 4), Triple(failing.broken, failing.done.size, failing.pieces.size))
        assertEquals(0, failing.timers.size)
    }

    @Test
    fun `a cough of somebody else's does not change the voice`() {
        val w = Rig()
        w.print = { if (it == 5) somebody else floatArrayOf(1f, 0f, 0f) }
        assertEquals(1f, w.all().done.single()!![0], 1e-6f)
    }

    /** The two ways the phone hears are two sounds of one voice, and both are to be known. */
    @Test
    fun `one voice that was heard in two ways is one`() {
        val one = floatArrayOf(1f, 0f)
        val near = unit(floatArrayOf(0.6f, 0.8f))!!
        val far = unit(floatArrayOf(0.5f, 0.87f))!!
        assertTrue("0.60 alike", VoiceLock.alike(VoiceLearner.voice(List(10) { if (it < 5) one else near })!!, near) > 0.85)
        assertNull("0.50 alike", VoiceLearner.voice(List(10) { if (it < 5) one else far }))
        assertEquals("what little is unlike is left out", 1f, VoiceLearner.voice(List(14) { if (it < 12) one else far })!![0], 1e-6f)
        assertNull("but not much", VoiceLearner.voice(List(13) { if (it < 11) one else far }))
    }

    @Test
    fun `once closed it says nothing more`() {
        val w = Rig()
        w.slow = true
        w.all()
        w.learner.close()
        w.open.forEach { it() }
        w.read(2_500)
        assertTrue(w.done.isEmpty())
    }

    @Test
    fun `of no answers there is no voice`() {
        assertNull(VoiceLearner.voice(emptyList()))
        assertNull(VoiceLearner.voice(listOf(floatArrayOf(1f, 0f), floatArrayOf(-1f, 0f))))
    }
}
