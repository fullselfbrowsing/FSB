package com.fullselfbrowsing.phone.voice

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The picture of a sound that the speaker model looks at: how loud each of [BANDS] bands of pitch is in each hundredth of
 * a second, as a logarithm, less the band's own mean.
 *
 * It is `TFMelBanks` of ReDimNet2's `redimnet2/layers/features_tf.py` (MIT, ID R&D), the front end the model was trained
 * with, written again for the phone. Its peculiarities are kept, since the model knows no others: the sound is brought to
 * one loudness first, the last of the 256 bins stands for 8 kHz, and the window is symmetric.
 */
internal object LogMel {
    const val BANDS = 72

    private const val WINDOW = 400
    private const val STEP = 160
    private const val PAD = STEP / 2
    private const val FFT = 512
    private const val BINS = FFT / 2
    private const val LOW_HZ = 20.0
    private const val HIGH_HZ = 7_600.0
    private const val EMPHASIS = 0.97
    private const val LEAST = 1e-8
    private const val MOST = 1e8

    private val window = DoubleArray(WINDOW) { 0.54 - 0.46 * cos(2 * PI * it / (WINDOW - 1)) }
    private val cosines = DoubleArray(FFT / 2) { cos(2 * PI * it / FFT) }
    private val sines = DoubleArray(FFT / 2) { -sin(2 * PI * it / FFT) }

    /** One band: its share of each bin from [first] on. */
    private class Band(val first: Int, val shares: DoubleArray)

    private val bands: List<Band> = run {
        fun mel(hz: Double) = 2595 * log10(1 + hz / 700)
        val low = mel(LOW_HZ)
        val step = (mel(HIGH_HZ) - low) / (BANDS + 1)
        List(BANDS) { band ->
            val from = low + band * step
            val shares = DoubleArray(BINS) { bin ->
                // The first bin has no share in any band.
                if (bin == 0) return@DoubleArray 0.0
                val at = mel(bin * (SAMPLE_RATE / 2.0) / (BINS - 1))
                max(0.0, min((at - from) / step, (from + 2 * step - at) / step))
            }
            val first = shares.indexOfFirst { it > 0 }.coerceAtLeast(0)
            Band(first, shares.copyOfRange(first, shares.indexOfLast { it > 0 } + 1))
        }
    }

    /** How many hundredths a sound of [samples] has. */
    fun steps(samples: Int): Int = (samples + 2 * PAD - WINDOW) / STEP + 1

    /** The picture of [sound], band by band, each from its beginning to its end. */
    fun of(sound: FloatArray): FloatArray {
        val even = emphasized(sound)
        val steps = steps(sound.size)
        val picture = FloatArray(BANDS * steps)
        val real = DoubleArray(FFT)
        val imaginary = DoubleArray(FFT)
        val power = DoubleArray(BINS)
        for (step in 0 until steps) {
            real.fill(0.0)
            imaginary.fill(0.0)
            for (i in 0 until WINDOW) {
                val at = step * STEP + i - PAD
                if (at in even.indices) real[i] = even[at] * window[i]
            }
            transform(real, imaginary)
            for (bin in 0 until BINS) power[bin] = (real[bin] * real[bin] + imaginary[bin] * imaginary[bin]).coerceIn(LEAST, MOST)
            for ((band, of) in bands.withIndex()) {
                var sum = 0.0
                for (i in of.shares.indices) sum += of.shares[i] * power[of.first + i]
                picture[band * steps + step] = ln(sum.coerceIn(LEAST, MOST) + LEAST).toFloat()
            }
        }
        for (band in 0 until BANDS) {
            var sum = 0.0
            for (step in 0 until steps) sum += picture[band * steps + step]
            val mean = (sum / steps).toFloat()
            for (step in 0 until steps) picture[band * steps + step] -= mean
        }
        return picture
    }

    /** [sound] at one loudness, with its high tones raised. */
    private fun emphasized(sound: FloatArray): DoubleArray {
        val mean = sound.sumOf { it.toDouble() } / max(1, sound.size)
        val spread = sqrt(sound.sumOf { (it - mean) * (it - mean) } / max(1, sound.size)) + LEAST
        val even = DoubleArray(sound.size) { (sound[it] - mean) / spread }
        // Before the first sample stands the second one, as in a mirror.
        return DoubleArray(even.size) { even[it] - EMPHASIS * (if (it > 0) even[it - 1] else even.getOrElse(1) { 0.0 }) }
    }

    /** The Fourier transform, in place, by halves. */
    private fun transform(real: DoubleArray, imaginary: DoubleArray) {
        var j = 0
        for (i in 1 until FFT) {
            var bit = FFT shr 1
            while (j and bit != 0) {
                j = j xor bit
                bit = bit shr 1
            }
            j = j or bit
            if (i < j) {
                real[i] = real[j].also { real[j] = real[i] }
                imaginary[i] = imaginary[j].also { imaginary[j] = imaginary[i] }
            }
        }
        var size = 2
        while (size <= FFT) {
            val half = size / 2
            val stride = FFT / size
            for (start in 0 until FFT step size) for (k in 0 until half) {
                val c = cosines[k * stride]
                val s = sines[k * stride]
                val a = start + k
                val b = a + half
                val r = real[b] * c - imaginary[b] * s
                val i = real[b] * s + imaginary[b] * c
                real[b] = real[a] - r
                imaginary[b] = imaginary[a] - i
                real[a] += r
                imaginary[a] += i
            }
            size *= 2
        }
    }
}
