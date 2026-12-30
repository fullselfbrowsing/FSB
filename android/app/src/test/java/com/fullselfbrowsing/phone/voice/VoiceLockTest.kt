package com.fullselfbrowsing.phone.voice

import kotlin.math.sqrt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The voice lock with signatures made of numbers: whom it learns, and what of a sentence it lets through. Issue 250. */
class VoiceLockTest {
    private val hop = LockLimits.HOP
    private val owner = like(1.0)

    /** A signature that is [score] alike to the owner's. [turn] makes two of them differ otherwise. */
    private fun like(score: Double, turn: Int = 1) = FloatArray(4).also {
        it[0] = score.toFloat()
        it[turn] = sqrt(1 - score * score).toFloat()
    }

    /** The pieces of a sentence, by how alike each is to the owner. */
    private fun pieces(vararg scores: Double, end: Int = (scores.size + 1) * hop) =
        scores.mapIndexed { i, score -> Piece(i * hop, minOf(i * hop + LockLimits.PIECE, end), like(score)) }

    private fun judge(vararg scores: Double, bar: Double = LockLimits.HEARD, saved: Boolean = false) =
        VoiceLock.judge(owner, pieces(*scores), 0, (scores.size + 1) * hop, bar, saved)

    private fun VoiceLock.said(n: Int, vararg prints: FloatArray, ms: Int, ignored: Boolean = false) {
        heard(n, prints.toList(), ms)
        sorted(n, ignored)
    }

    private fun VoiceLock.like(print: FloatArray) = VoiceLock.alike(voice()!!.print, print)

    // ---- whom it learns ----

    @Test
    fun `one command is enough to know a voice`() {
        val lock = VoiceLock()
        assertNull(lock.voice())
        lock.heard(1, listOf(owner), 599)
        assertNull("less than that tells nothing of it", lock.voice())
        lock.heard(2, listOf(owner), 600)
        assertEquals("at once, and not only when it is sorted", 1.0, lock.like(owner), 1e-6)
        assertEquals(600, lock.voice()!!.ms)
    }

    @Test
    fun `a voice that is little known has a lower bar`() {
        val lock = VoiceLock()
        lock.said(1, owner, ms = 2_999)
        assertEquals(listOf(0.20, 0.20), listOf(true, false).map { lock.voice()!!.bar(short = it) })
        lock.said(2, owner, ms = 600)
        assertEquals(listOf(0.25, 0.30), listOf(true, false).map { lock.voice()!!.bar(short = it) })
    }

    @Test
    fun `what was not meant for FSB is taken back`() {
        val lock = VoiceLock()
        lock.heard(1, listOf(owner), 9_000)
        val known = lock.voice()!!
        assertTrue(lock.holds(known))
        lock.sorted(1, ignored = true)
        assertNull(lock.voice())
        assertFalse("nor is anybody to be compared with it", lock.holds(known))
        lock.heard(2, listOf(like(0.1)), 900)
        assertEquals("whoever speaks next is the one", 1.0, lock.like(like(0.1)), 1e-6)
        assertFalse(lock.holds(known))
    }

    @Test
    fun `only what that sentence taught is taken back`() {
        val lock = VoiceLock()
        lock.heard(1, listOf(owner), 2_000)
        val known = lock.voice()!!
        lock.heard(2, listOf(like(0.8)), 1_000)
        assertEquals(3_000, lock.voice()!!.ms)
        lock.sorted(2, ignored = true)
        assertEquals(2_000, lock.voice()!!.ms)
        assertEquals(1.0, lock.like(owner), 1e-6)
        assertTrue("it is the same voice still", lock.holds(known))
        lock.sorted(2, ignored = true)
        assertEquals("once", 2_000, lock.voice()!!.ms)
        lock.sorted(1, ignored = false)
        lock.sorted(1, ignored = true)
        assertEquals("what was meant stays", 2_000, lock.voice()!!.ms)
    }

    /** Two sentences of a television, and neither is meant for FSB. */
    @Test
    fun `nothing of a voice stays once all it said was ignored`() {
        for (second in listOf(1_300, 4_000)) {
            val lock = VoiceLock()
            lock.heard(1, listOf(owner, owner), 4_000)
            lock.heard(2, listOf(owner, owner), second)
            lock.sorted(1, ignored = true)
            lock.sorted(2, ignored = true)
            assertNull("$second", lock.voice())
        }
        val lock = VoiceLock()
        lock.heard(1, listOf(owner), 1_000)
        lock.heard(2, listOf(owner), 1_000)
        lock.heard(3, listOf(owner), 1_000)
        lock.heard(4, listOf(owner), 1_000)
        for (n in 1..4) lock.sorted(n, ignored = true)
        assertNull(lock.voice())
    }

    @Test
    fun `it is unsure while all of it may still be taken back`() {
        val lock = VoiceLock()
        assertFalse(lock.unsure)
        lock.heard(1, listOf(owner), 1_000)
        assertTrue(lock.unsure)
        lock.heard(2, listOf(owner), 1_000)
        lock.sorted(1, ignored = false)
        assertFalse("the first one stays", lock.unsure)
        lock.sorted(2, ignored = true)
        assertFalse(lock.unsure)
        lock.wipe()
        lock.heard(3, listOf(owner), 1_000)
        lock.sorted(3, ignored = true)
        assertFalse("there is nothing to be unsure of", lock.unsure)
    }

    @Test
    fun `two voices in one sentence teach nothing`() {
        val lock = VoiceLock()
        lock.said(1, owner, like(0.24), ms = 9_000)
        assertNull(lock.voice())
        lock.said(2, owner, like(0.26), ms = 9_000)
        assertNotNull(lock.voice())
    }

    @Test
    fun `until it is well known, only the same voice is added`() {
        val lock = VoiceLock()
        lock.said(1, owner, ms = 2_000)
        lock.said(2, like(0.34), ms = 2_000)
        assertEquals("another one spoke second", 2_000, lock.voice()!!.ms)
        lock.said(3, like(0.36), ms = 2_000)
        assertEquals(4_000, lock.voice()!!.ms)
        assertTrue(lock.like(like(0.36)) > 0.5)
    }

    @Test
    fun `a signature has length one, is a copy, and silence has none`() {
        val told = floatArrayOf(3f, 4f)
        val made = unit(told)!!
        assertEquals(1.0, VoiceLock.alike(made, made), 1e-6)
        told.fill(9f)
        assertEquals(0.6f, made[0], 1e-6f)
        assertNull(unit(FloatArray(2)))
        assertNull(unit(floatArrayOf(Float.NaN, 1f)))
    }

    @Test
    fun `it goes on learning, piece by piece, from what is surely the same voice`() {
        val lock = VoiceLock()
        lock.said(1, owner, ms = 3_000)
        lock.heard(2, listOf(like(0.44)), 4_000)
        assertEquals("not sure enough", 1.0, lock.like(owner), 1e-6)
        val other = like(0.6)
        lock.heard(3, listOf(like(0.1), other), 4_000)
        assertTrue("towards the sure one", lock.like(other) > 0.6 + 0.01)
        assertTrue("and only that", lock.like(like(0.1)) < 0.1 + 0.25)
        assertEquals("a piece counts as what it adds", 3_750, lock.voice()!!.ms)
    }

    @Test
    fun `it stops learning after a minute`() {
        val lock = VoiceLock()
        lock.said(1, owner, ms = 3_000)
        repeat(200) { lock.heard(it + 2, listOf(owner), 750) }
        assertEquals(60_000, lock.voice()!!.ms)
        repeat(200) { lock.heard(it + 300, listOf(like(0.5)), 750) }
        assertEquals(1.0, lock.like(owner), 1e-6)
    }

    @Test
    fun `it forgets for good`() {
        val lock = VoiceLock()
        lock.heard(1, listOf(owner), 9_000)
        val known = lock.voice()!!
        lock.wipe()
        assertNull(lock.voice())
        assertFalse(lock.holds(known))
        lock.heard(1, listOf(owner), 700)
        lock.sorted(1, ignored = false)
        assertEquals("nothing from before comes back", 700, lock.voice()!!.ms)
    }

    @Test
    fun `nothing from before a wipe is taken back after it`() {
        val lock = VoiceLock()
        lock.heard(1, listOf(owner), 2_000) // is still being sorted
        lock.wipe()
        lock.heard(2, listOf(owner), 2_500)
        lock.sorted(1, ignored = true)
        assertEquals(2_500, lock.voice()!!.ms)
    }

    // ---- what it lets through ----

    private fun Judged.hops() = keep.flatMap { it.first / hop..it.last / hop }

    @Test
    fun `a sentence is heard as a whole from the bar on`() {
        val heard = judge(0.31, 0.31, 0.31)
        assertEquals(listOf(0 until 4 * hop), heard.keep)
        assertEquals(0.31, heard.score, 1e-6)
        val ignored = judge(0.29, 0.29, 0.29)
        assertEquals(emptyList<IntRange>(), ignored.keep)
        assertEquals(0.29, ignored.score, 1e-6)
        assertEquals("a short one has a lower bar", 1, judge(0.27, bar = LockLimits.HEARD_SHORT).keep.size)
    }

    @Test
    fun `who talks on after the user is cut out`() {
        val judged = judge(0.7, 0.7, 0.05, 0.05, 0.05)
        // The third hop is half the user's and half not.
        assertEquals(listOf(0, 1, 2), judged.hops())
        assertTrue(judged.strangeEnd)
        assertTrue("the score is of what is left", judged.score > 0.55)
    }

    @Test
    fun `the bars of a cut`() {
        assertEquals(listOf(0, 1, 2), judge(0.7, 0.7, 0.15, 0.15, 0.15).hops())
        assertEquals("0.27 beside them is not", listOf(0, 1, 2), judge(0.7, 0.7, -0.16, 0.2, 0.1).hops())
        assertEquals("a lower hop of the user's stays", listOf(0, 1, 2, 3, 4), judge(0.7, 0.3, 0.3, 0.7, 0.05, 0.05, 0.05).hops())
    }

    @Test
    fun `a word from somebody else is not worth a hole`() {
        assertEquals(listOf(0 until 5 * hop), judge(0.7, 0.05, 0.7, 0.7).keep)
    }

    @Test
    fun `what is left after a cut has to be clearly the user's`() {
        // A stranger whose voice comes near the user's for a moment.
        assertEquals(emptyList<IntRange>(), judge(0.33, 0.33, 0.1, 0.1, 0.1).keep)
        assertEquals("without a cut the same score is enough", 1, judge(0.33, 0.33).keep.size)
    }

    @Test
    fun `the clear part of a sentence that is too unlike as a whole is heard`() {
        // Between the bars: nobody it knows, and nobody who clearly is another.
        val judged = judge(0.22, 0.22, 0.22, 0.4, 0.4, 0.4, 0.22, 0.22, 0.22)
        assertEquals("the hops that are clear, and not their neighbours", listOf(4, 5), judged.hops())
        assertEquals(0.4, judged.score, 1e-6)
        assertEquals("one hop alone is too little", emptyList<Int>(), judge(0.22, 0.22, 0.22, 0.4, 0.4, 0.22, 0.22, 0.22).hops())
    }

    @Test
    fun `the end of the part before is judged with it and not heard again`() {
        val lead = LockLimits.PIECE
        val pieces = listOf(0.7, 0.7, 0.7).mapIndexed { i, score -> Piece(i * hop - lead, (i + 2) * hop - lead, like(score)) }
        val judged = VoiceLock.judge(owner, pieces, lead, 2 * hop, LockLimits.HEARD)
        assertEquals(listOf(0 until 2 * hop), judged.keep)
    }

    @Test
    fun `it says how far the voice it knows was clearly there`() {
        assertEquals("the hop between them is half theirs", 2 * hop, judge(0.6, 0.28, 0.28, 0.28, bar = LockLimits.CLEAR).clearTo)
        assertEquals("up to the end, and no further", 3 * hop, judge(0.6, 0.6).clearTo)
        assertEquals(0, judge(0.3, 0.3).clearTo)
        val lead = LockLimits.PIECE
        val after = listOf(0.9, 0.1, 0.1).mapIndexed { i, score -> Piece(i * hop - lead, (i + 2) * hop - lead, like(score)) }
        assertEquals("what was before does not count", 0, VoiceLock.judge(owner, after, lead, 2 * hop, LockLimits.HEARD).clearTo)
    }

    @Test
    fun `a higher bar holds for what is found inside a sentence too`() {
        assertEquals(1, judge(0.22, 0.22, 0.38, 0.38, 0.38, 0.22, 0.22).keep.size)
        assertEquals(0, judge(0.22, 0.22, 0.38, 0.38, 0.38, 0.22, 0.22, bar = 0.40).keep.size)
    }

    @Test
    fun `with a saved voice no stretch of a sentence is carried by the rest of it`() {
        fun cut(vararg scores: Double) = judge(*scores, bar = LockLimits.HEARD_SAVED, saved = true)
        // 0.22 is too much for a clear stranger, and all of it comes to 0.44.
        assertEquals(listOf(0 until 8 * hop), judge(0.65, 0.65, 0.65, 0.65, 0.22, 0.22, 0.22, bar = LockLimits.HEARD_SAVED).keep)
        assertEquals("the one between is half the owner's", listOf(0 until 5 * hop), cut(0.65, 0.65, 0.65, 0.65, 0.22, 0.22, 0.22).keep)
        assertEquals("before the owner", listOf(3 * hop until 8 * hop), cut(0.22, 0.22, 0.22, 0.65, 0.65, 0.65, 0.65).keep)
        assertEquals("and between their words", listOf(0, 1, 2, 6, 7, 8), cut(0.65, 0.65, 0.22, 0.22, 0.22, 0.22, 0.65, 0.65).hops())
        assertEquals("one hop is no hole", 1, cut(0.65, 0.20, 0.55, 0.65).keep.size)
        assertEquals("nor are the owner's weaker words", 1, cut(0.65, 0.65, 0.38, 0.38, 0.38, 0.65).keep.size)
        val on = cut(0.65, 0.65, 0.65, 0.65, 0.22, 0.22, 0.22)
        assertFalse("it does not end the sentence: it may be the owner after all", on.strangeEnd)
        assertEquals(0.61, on.score, 0.01)
        assertEquals("nobody", 0, cut(0.38, 0.38, 0.38).keep.size)
    }

    @Test
    fun `a sentence shorter than a piece is one hop or two`() {
        val judged = VoiceLock.judge(owner, listOf(Piece(0, 10_000, like(0.5))), 0, 10_000, LockLimits.HEARD_SHORT)
        assertEquals(listOf(0 until 10_000), judged.keep)
        assertEquals("nothing else can be cut from it", emptyList<IntRange>(),
            VoiceLock.judge(owner, listOf(Piece(0, 10_000, like(0.1))), 0, 10_000, LockLimits.HEARD_SHORT).keep)
    }
}
