package com.fullselfbrowsing.phone.voice

import com.fullselfbrowsing.phone.autopilot.Seal
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceLockStoreTest {
    private class TestSeal : Seal {
        var works = true
        var opens = true
        var gone = true
        /** The last text that was closed, to see what is kept. */
        var closed = ""
        override fun close(text: String): String? = if (!works) null else { gone = false; closed = text; text.reversed() }
        override fun open(sealed: String) = if (gone || !opens) null else sealed.reversed()
        override fun lost() = gone
        override fun stale(sealed: String) = false
        override fun forget() { gone = true }
    }

    private val prefs = MemoryPrefs()
    private val seal = TestSeal()
    private val store = VoiceLockStore(prefs, seal)
    private val voice = unit(FloatArray(SpeakerModel.SIZE) { (it % 7) - 3f })!!

    @Test
    fun `whoever never chose follows the default, and nothing is written for them`() {
        assertEquals(ListenTo.DEFAULT, store.listenTo)
        assertNull(store.voice())
        assertTrue(prefs.all.isEmpty())
        // Off until it has been tried on the owner's phone.
        assertEquals(ListenTo.EVERYONE, ListenTo.DEFAULT)
    }

    @Test
    fun `a choice is kept, the default's too`() {
        for (choice in ListenTo.entries) {
            store.listenTo = choice
            assertEquals(choice, VoiceLockStore(prefs, seal).listenTo)
            assertEquals(1, prefs.all.size)
        }
    }

    @Test
    fun `a choice this build does not know reads as the default`() {
        prefs.edit().putString("listen_to", "owner").apply()
        assertEquals(ListenTo.DEFAULT, store.listenTo)
    }

    @Test
    fun `a saved voice comes back as it was, and is the only one from then on`() {
        assertTrue(store.save(voice))
        val known = VoiceLockStore(prefs, seal).voice()!!
        assertArrayEquals(voice, known.print, 1e-6f)
        assertTrue(known.saved)
        assertEquals(ListenTo.ME, store.listenTo)
        assertEquals("one bar for every length", setOf(LockLimits.HEARD_SAVED), setOf(known.bar(true), known.bar(false)))
        assertFalse("it is kept sealed", prefs.all.values.any { it.toString().contains("print") })
        assertTrue(seal.closed.contains(SpeakerModel.ASSET))
    }

    @Test
    fun `a new one takes the place of the old`() {
        store.save(voice)
        val other = unit(FloatArray(SpeakerModel.SIZE) { (it % 5) - 2f })!!
        store.save(other)
        assertArrayEquals(other, store.voice()!!.print, 1e-6f)
        assertEquals(2, prefs.all.size)
    }

    @Test
    fun `where the phone cannot keep it none is left, not even the old one`() {
        assertFalse(VoiceLockStore(prefs, seal.apply { works = false }).save(voice))
        assertEquals("and nobody chose it", ListenTo.DEFAULT, store.listenTo)
        seal.works = true
        store.save(voice)
        seal.works = false
        assertFalse(store.save(voice))
        assertNull(store.voice())
        assertEquals("others are not let in for it", ListenTo.ME, store.listenTo)
    }

    @Test
    fun `a deleted voice is gone, and so is the choice for it`() {
        store.save(voice)
        store.delete()
        assertTrue(prefs.all.isEmpty())
        assertTrue("with the key it was sealed with", seal.gone)
        store.save(voice)
        store.listenTo = ListenTo.EVERYONE
        store.delete()
        assertEquals("another choice stays", ListenTo.EVERYONE.code, prefs.all.values.single())
    }

    @Test
    fun `what cannot be read is no voice`() {
        store.save(voice)
        seal.opens = false
        assertNull(store.voice())
        seal.opens = true
        val sealed = seal.closed
        for (bad in listOf(
            sealed.replace(SpeakerModel.ASSET, "another-model.tflite"), // it would be compared with signatures of another kind
            "not json", "{}", sealed.dropLast(40) + "\"}",
            sealed.replace(Regex("\"print\":\"[^\"]*\""), "\"print\":\"AAAA\""),
            sealed.replace(Regex("\"print\":\"[^\"]*\""), "\"print\":\"AACAPwAAgD8AAIA/\""), // three numbers, and all of them good
        )) {
            prefs.edit().putString("voice", bad.reversed()).apply()
            assertNull(bad.take(60), store.voice())
            assertEquals("it is still there to be deleted", SavedVoice.UNREADABLE to true, store.saved() to store.kept)
        }
        prefs.edit().putString("voice", sealed.reversed()).apply()
        assertTrue(store.voice() != null)
        assertEquals(SavedVoice.READY, store.saved())
        store.delete()
        assertEquals(SavedVoice.NONE to false, store.saved() to store.kept)
        assertEquals(listOf(false, true, true), SavedVoice.entries.map { it.kept })
    }

    /** Another page than the one that is tapped may have set it since that one was drawn. */
    @Test
    fun `what is kept says whether a choice lets others in`() {
        val page = VoiceLockStore(prefs, seal)
        assertTrue(ListenTo.entries.none(page::loosens))
        store.save(voice)
        assertEquals(listOf(ListenTo.STARTER, ListenTo.EVERYONE), ListenTo.entries.filter(page::loosens))
        store.listenTo = ListenTo.STARTER
        assertTrue(ListenTo.entries.none(page::loosens))
    }
}
