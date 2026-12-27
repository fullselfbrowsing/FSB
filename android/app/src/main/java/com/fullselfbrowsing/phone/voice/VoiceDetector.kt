package com.fullselfbrowsing.phone.voice

import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** The sound the microphone gives and OpenRouter takes: one channel at this rate. */
internal const val SAMPLE_RATE = 16_000

/** One piece of it, 20 ms. */
internal const val FRAME_MS = 20
internal const val FRAME_SAMPLES = SAMPLE_RATE / 1000 * FRAME_MS

/** When speech begins and ends. The numbers are those of FSB's extension (`extension/offscreen/voice-host.js`). */
internal object VoiceLimits {
    /** The beginning of the first word, up to its first vowel. */
    const val PREROLL_MS = 400
    /** This much pitch starts a sentence. */
    const val ONSET_MS = 40
    /** A sound this soon after a pitch is part of the voice: "s", "t". */
    const val HANG_MS = 240
    /** This much silence ends it. */
    const val END_MS = 700
    /** Or this much, once the words read as a whole sentence. */
    const val END_AFTER_STOP_MS = 350
    /** Silence sent along with the last word. */
    const val TAIL_MS = 200
    /** Of pitch; less is no word. The "o" of "stop" can be this short. */
    const val MIN_VOICE_MS = 80
    /** Of what is loud; a sigh that rings for a moment has less. */
    const val MIN_VOICE_SHARE = 0.2
    /** This much silence between two noises. */
    const val NOISE_GAP_MS = 200
    /** Whisper hears 30 s at a time. */
    const val CUT_MS = 26_000
    /** Nobody has spoken for this long: voice ends by itself. */
    const val IDLE_MS = 300_000
    /** So many sentences in a row without an answer end it too. */
    const val FAILURES = 3
}

/** What one frame was. [voiced]: pitched, or loud just after a pitch. [over]: how far above the room, in dB. */
internal data class FrameHeard(
    val loud: Boolean, val pitched: Boolean, val voiced: Boolean, val over: Double, val rough: Double, val room: Double,
)

/**
 * Tells a voice from the room and its noises. A sound is loud when it stands out of the room, and pitched when it also
 * has the pitch of a voice. Breath, keys and fans have none, however loud they are, and neither has a whisper, which is
 * not heard. The room is followed down fast and up slowly, and slower still during a voice.
 */
internal class VoiceDetector {
    private val recent = FloatArray(PITCH_SAMPLES)
    private var room = -50.0
    private var first = true
    private var sincePitch = Int.MAX_VALUE / 2
    private var smooth = 0.0
    private var smoother = 0.0

    fun push(frame: FloatArray): FrameHeard {
        val half = frame.size shr 1
        recent.copyInto(recent, 0, half)
        var sum = 0.0
        for (i in frame.indices) {
            sum += frame[i] * frame[i].toDouble()
            smooth += SMOOTH * (frame[i] - smooth)
            smoother += SMOOTH * (smooth - smoother)
            if (i and 1 == 1) recent[PITCH_SAMPLES - half + (i shr 1)] = smoother.toFloat()
        }
        val db = 10 * log10(sum / max(1, frame.size) + 1e-10)
        if (first) {
            room = min(-35.0, db)
            first = false
        }
        room = max(room, -70.0) // a muted room is no measure for a voice
        val over = db - room
        val loud = over > 9 && db > -52
        val rough = if (loud) roughness(recent) else 1.0
        val pitched = loud && rough < PITCH_LIMIT
        sincePitch = if (pitched) 0 else min(sincePitch + FRAME_MS, Int.MAX_VALUE / 2)
        val voiced = loud && sincePitch <= VoiceLimits.HANG_MS
        room += if (db < room) (db - room) * 0.3 else min(db - room, if (voiced) 0.01 else 0.06)
        return FrameHeard(loud, pitched, voiced, over, rough, room)
    }

    private companion object {
        // A pitch between 70 and 400 Hz, looked for in the last 40 ms at half the rate and below 1 kHz, where a short vowel
        // repeats itself best. Above 400, a sigh would seem to have one: the mouth rings with it.
        const val PITCH_LOW = 70.0
        const val PITCH_HIGH = 400.0
        const val PITCH_BELOW = 1000.0
        const val PITCH_SAMPLES = 320
        const val PITCH_LIMIT = 0.45
        val SMOOTH = 1 - exp(-2 * PI * PITCH_BELOW / SAMPLE_RATE)
        val LONGEST = (SAMPLE_RATE / 2 / PITCH_LOW).roundToInt()
        val SHORTEST = (SAMPLE_RATE / 2 / PITCH_HIGH).roundToInt()

        /**
         * How far a sound is from repeating itself: near 0 for a voice, near 1 for a noise. It is the normalized
         * difference of the YIN pitch estimator.
         */
        fun roughness(samples: FloatArray): Double {
            val span = samples.size - LONGEST
            var sum = 0.0
            var best = 1.0
            for (lag in 1..LONGEST) {
                var difference = 0.0
                for (i in 0 until span) {
                    val d = (samples[i] - samples[i + lag]).toDouble()
                    difference += d * d
                }
                sum += difference
                if (lag >= SHORTEST && sum > 0) best = min(best, difference * lag / sum)
            }
            return best
        }
    }
}
