package com.fullselfbrowsing.phone.voice

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The speaker model's front end against the code it was trained with. The pictures come from ReDimNet2's own
 * `features_tf.py`, for two sounds made of numbers (`android/scripts/voice-lock/fixtures.py`).
 */
class LogMelTest {
    private fun bytes(name: String) = ByteBuffer.wrap(javaClass.getResourceAsStream("/voicelock/$name")!!.readBytes()).order(ByteOrder.LITTLE_ENDIAN)

    private fun sound(name: String): FloatArray = bytes("$name.s16").asShortBuffer().let { from -> FloatArray(from.remaining()) { from[it] / 32768f } }

    private fun picture(name: String): FloatArray = bytes("$name.f32").asFloatBuffer().let { from -> FloatArray(from.remaining()) { from[it] } }

    @Test
    fun `it draws what the model was trained on`() {
        for (name in listOf("hum", "hiss")) {
            val mine = LogMel.of(sound(name))
            val theirs = picture(name)
            assertEquals(LogMel.BANDS * LogMel.steps(LockLimits.PIECE), theirs.size)
            assertEquals(theirs.size, mine.size)
            val furthest = mine.indices.maxOf { abs(mine[it] - theirs[it]) }
            assertTrue("$name is off by $furthest", furthest < 0.01f)
        }
    }

    @Test
    fun `loudness changes nothing, and silence is a picture too`() {
        val loud = sound("hum")
        val quiet = FloatArray(loud.size) { loud[it] / 50 }
        val furthest = LogMel.of(loud).zip(LogMel.of(quiet)).maxOf { (a, b) -> abs(a - b) }
        assertTrue("off by $furthest", furthest < 0.01f)
        assertTrue(LogMel.of(FloatArray(LockLimits.PIECE)).all(Float::isFinite))
    }
}
