package com.fullselfbrowsing.phone.voice

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin

/** Sound made of numbers, the same as in FSB's own tests (`tests/voice-host.test.js`). */
internal object Sounds {
    /** One frame of a voice: the harmonics of 150 Hz, which begins again in each frame. */
    private fun voice(level: Double) = FloatArray(FRAME_SAMPLES) { i ->
        (level * (1..5).sumOf { h -> sin(2 * PI * 150 * h * i / SAMPLE_RATE) / h }).toFloat()
    }

    val VOICE = voice(0.2)
    val ROOM = voice(0.0005)

    private class Ring(hertz: Int) {
        val turn = 2 * 0.971 * cos(2 * PI * hertz / SAMPLE_RATE)
        var last = 0.0
        var before = 0.0
    }

    /** Noises have no frame that repeats, so they are made as they play. The same ones in every run. */
    fun noise(level: Double, low: Int = 0, high: Int = 0, rings: List<Int> = emptyList(), shape: (Double) -> Double = { 1.0 }): () -> FloatArray {
        var seed = 7
        var t = 0.0
        var a = 0.0
        var b = 0.0
        val ringing = rings.map(::Ring)
        fun random(): Double {
            seed += 0x6D2B79F5
            var x = (seed xor (seed ushr 15)) * (1 or seed)
            x = (x + (x xor (x ushr 7)) * (61 or x)) xor x
            return ((x xor (x ushr 14)).toLong() and 0xffffffffL) / 2147483648.0 - 1
        }
        fun pass(hertz: Int) = 1 - exp(-2 * PI * hertz / SAMPLE_RATE)
        return {
            FloatArray(FRAME_SAMPLES) {
                var x = random()
                if (high > 0) { a += pass(high) * (x - a); x = a }
                if (low > 0) { b += pass(low) * (x - b); x -= b }
                if (ringing.isNotEmpty()) {
                    x = ringing.fold(0.0) { sum, one ->
                        val next = 0.05 * x + one.turn * one.last - 0.971 * 0.971 * one.before
                        one.before = one.last
                        one.last = next
                        sum + next
                    }
                }
                t += 1.0 / SAMPLE_RATE
                (x * level * shape(t)).toFloat()
            }
        }
    }

    private fun puffs(on: Double, off: Double): (Double) -> Double =
        { t -> val at = t % (on + off); if (at < on) sin(PI * at / on) else 0.0 }

    fun breath(level: Double) = noise(level, low = 300, high = 1500, shape = puffs(1.2, 1.3))
    fun sigh(level: Double) = noise(level, rings = listOf(600, 1100), shape = puffs(1.8, 1.5))
    fun hiss(level: Double) = noise(level)
    fun keys(level: Double) = noise(level, low = 1000, shape = { t -> exp(-(t % 0.21) * 180) })
}
