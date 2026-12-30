package com.fullselfbrowsing.phone.voice

import java.io.Closeable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The model's thread, with a model that keeps notes. Its answers come to the thread that asks for them. */
class SpeakerThreadTest {
    private class Model : VoicePrint, Closeable {
        val did = LinkedBlockingQueue<String>()
        var holds: CountDownLatch? = null
        val begun = CountDownLatch(1)
        override fun of(piece: FloatArray): FloatArray? {
            begun.countDown()
            holds?.await(5, TimeUnit.SECONDS)
            did += "of " + Thread.currentThread().name
            if (piece[0] < 0) error("a bad piece")
            return piece
        }
        override fun close() { did += "close " + Thread.currentThread().name }
    }

    private val posted = LinkedBlockingQueue<() -> Unit>()
    private fun next() = posted.poll(5, TimeUnit.SECONDS)!!

    @Test
    fun `it is opened once, on its own thread, and answers where it was asked`() {
        val model = Model()
        val opened = LinkedBlockingQueue<String>()
        val thread = SpeakerThread({ opened += Thread.currentThread().name; model }) { posted += it }
        thread.warm()
        val told = mutableListOf<FloatArray?>()
        thread.ask(floatArrayOf(1f)) { told += it }
        thread.ask(floatArrayOf(2f)) { told += it }
        assertEquals("nothing is answered on the model's thread", 0, told.size)
        next()()
        next()()
        assertArrayEquals(floatArrayOf(1f), told[0], 0f)
        assertArrayEquals(floatArrayOf(2f), told[1], 0f)
        assertEquals(listOf("fsb-speaker"), opened.toList())
        assertNotEquals("fsb-speaker", Thread.currentThread().name)
        thread.close()
    }

    @Test
    fun `a model that is not there, cannot be opened or fails answers with nothing`() {
        for (open in listOf<() -> VoicePrint?>({ null }, { error("no library for this phone") }, { Model() })) {
            val thread = SpeakerThread(open) { posted += it }
            var told: FloatArray? = floatArrayOf(9f)
            thread.ask(floatArrayOf(-1f)) { told = it }
            next()()
            assertNull(told)
            thread.close()
        }
    }

    @Test
    fun `it is closed after the piece at hand, there, and takes no more`() {
        val model = Model().apply { holds = CountDownLatch(1) }
        val thread = SpeakerThread({ model }) { posted += it }
        thread.ask(floatArrayOf(1f)) {}
        assertTrue(model.begun.await(5, TimeUnit.SECONDS))
        thread.close()
        thread.close()
        thread.ask(floatArrayOf(2f)) { error("nobody listens any more") }
        thread.warm()
        assertEquals("the talk's thread does not wait for it", 0, model.did.size)
        model.holds!!.countDown()
        assertEquals("of fsb-speaker", model.did.poll(5, TimeUnit.SECONDS))
        assertEquals("close fsb-speaker", model.did.poll(5, TimeUnit.SECONDS))
        assertNull(model.did.poll(50, TimeUnit.MILLISECONDS))
    }

    @Test
    fun `its thread ends with the talk, and a talk without a lock starts none`() {
        val before = Thread.getAllStackTraces().keys.toSet()
        val used = SpeakerThread({ Model() }) { posted += it }
        used.ask(floatArrayOf(1f)) {}
        next()
        val mine = (Thread.getAllStackTraces().keys - before).single { it.name == "fsb-speaker" }
        used.close()
        mine.join(5_000)
        assertFalse(mine.isAlive)
        val idle = SpeakerThread({ error("not wanted") }) { posted += it }
        idle.close()
        val worker = SpeakerThread::class.java.getDeclaredField("worker").apply { isAccessible = true }.get(idle) as Lazy<*>
        assertFalse(worker.isInitialized())
        assertEquals(0, posted.size)
    }
}
