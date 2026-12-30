package com.fullselfbrowsing.phone.voice

import com.fullselfbrowsing.phone.voice.Sounds.ROOM
import com.fullselfbrowsing.phone.voice.Sounds.VOICE
import com.fullselfbrowsing.phone.voice.Sounds.breath
import com.fullselfbrowsing.phone.voice.Sounds.hiss
import com.fullselfbrowsing.phone.voice.Sounds.keys
import com.fullselfbrowsing.phone.voice.Sounds.noise
import com.fullselfbrowsing.phone.voice.Sounds.sigh
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The ear with a microphone made of numbers: what is a voice and what a noise, where speech begins and ends, what is
 * sent and when, and how it ends. The scenarios are FSB's own (`tests/voice-host.test.js`).
 */
class VoiceHostTest {
    private class Asked(val clip: FloatArray, private val answer: (Transcript) -> Unit) : Pending {
        var cancelled = false
        val seconds = clip.size / SAMPLE_RATE.toDouble()
        override fun cancel() { cancelled = true }
        fun say(reply: Transcript) = answer(reply)
        fun say(text: String) = answer(Transcript.Said(text))
    }

    private class Rig(languages: List<String> = emptyList()) {
        val told = mutableListOf<Heard>()
        val calls = mutableListOf<Asked>()
        val answers = ArrayDeque<Transcript>()
        /** Answers every clip at once, when there is one. */
        var always: ((FloatArray) -> Transcript)? = null
        var at = 0L
        val host = VoiceHost(languages, { clip, _, done ->
            Asked(clip, done).also { asked ->
                calls += asked
                (always?.invoke(clip) ?: answers.removeFirstOrNull())?.let(asked::say)
            }
        }, { at }, locked = null) { told += it }

        fun play(frame: FloatArray, ms: Int) = play({ frame }, ms)
        fun play(sound: () -> FloatArray, ms: Int) = repeat(ms / FRAME_MS) { host.frame(sound()) }
        /** Speech has small gaps; a tone without any becomes part of the room. */
        fun talk(ms: Int) = repeat((ms + 499) / 500) { play(VOICE, 400); play(ROOM, 100) }
        inline fun <reified T : Heard> all() = told.filterIsInstance<T>()
        fun speech() = all<Heard.Speech>().map { it.on }
        fun finals() = all<Heard.Final>().map { it.text }
        fun kinds() = told.map { it::class.simpleName }
    }

    @Test
    fun `nothing is sent while nobody speaks`() {
        val w = Rig()
        w.play(ROOM, 60_000)
        assertEquals(emptyList<Heard>(), w.told)
        assertEquals(0, w.calls.size)
    }

    @Test
    fun `a sentence is agreed words while it is spoken, and the whole of it at the end`() {
        val w = Rig()
        w.play(ROOM, 1000)
        w.play(VOICE, 800)
        assertEquals(listOf(true), w.speech())
        assertEquals("the sentence so far", 1, w.calls.size)
        assertTrue("with a little of what came before: ${w.calls[0].seconds}", w.calls[0].seconds in 1.05..1.2)
        w.play(VOICE, 800)
        assertEquals("one call at a time", 1, w.calls.size)
        w.calls.last().say("Find a kettle")
        assertEquals("one transcript is not enough", 0, w.all<Heard.Words>().size)
        w.play(VOICE, 40)
        assertEquals(2, w.calls.size)
        w.calls.last().say("Find a kettle under")
        assertEquals(listOf(Heard.Words(1, "Find a kettle", 3)), w.all<Heard.Words>())
        w.play(ROOM, 680)
        assertEquals("a pause is not the end", listOf(true), w.speech())
        w.play(ROOM, 40)
        assertEquals(listOf(true, false), w.speech())
        w.calls.last().say("Find a kettle under fifty euros.")
        assertEquals(listOf("Find a kettle under fifty euros."), w.finals())
    }

    @Test
    fun `a whole sentence ends after a shorter pause`() {
        val w = Rig()
        w.play(VOICE, 900)
        w.calls.last().say("Open the first one.")
        w.play(ROOM, VoiceLimits.END_AFTER_STOP_MS + 20)
        assertEquals(listOf(true, false), w.speech())
    }

    @Test
    fun `a click is no sentence, and silence has no words`() {
        val w = Rig()
        w.play(VOICE, 60)
        w.play(ROOM, 800)
        assertEquals("too short to be a word", 0, w.calls.size)
        assertEquals(listOf(""), w.finals())
        w.play(VOICE, 300)
        w.play(ROOM, 800)
        w.calls.last().say("Thanks for watching!")
        assertEquals(listOf("", ""), w.finals())
    }

    @Test
    fun `a long sentence is heard in pieces and stays one sentence`() {
        val w = Rig()
        w.always = { Transcript.Said(if (it.size / SAMPLE_RATE > 20) "the long beginning" else "and the end") }
        w.talk(VoiceLimits.CUT_MS + 3000)
        w.play(ROOM, 800)
        assertEquals(listOf("the long beginning and the end"), w.finals())
        val texts = w.all<Heard.Words>().map { it.text }
        assertTrue("the words never get fewer: $texts", texts.zipWithNext().all { (one, next) -> next.length >= one.length })
    }

    @Test
    fun `after five minutes without a word the session is told`() {
        val w = Rig()
        w.play(ROOM, VoiceLimits.IDLE_MS - 20)
        assertEquals(0, w.told.size)
        w.play(ROOM, 20)
        assertEquals(listOf<Heard>(Heard.Idle), w.told)
    }

    @Test
    fun `a refused key ends it at once`() {
        val w = Rig()
        w.play(VOICE, 800)
        w.calls.last().say(Transcript.Failed("auth"))
        assertEquals(Heard.Closed("refused", "auth"), w.told.last())
        val told = w.told.size
        w.play(VOICE, 2000)
        assertEquals("nothing after it", told to 1, w.told.size to w.calls.size)
    }

    @Test
    fun `a sentence says how long its last words took to be written down`() {
        val w = Rig()
        w.play(VOICE, 400)
        w.play(ROOM, 720)
        w.at += 380
        w.calls.last().say("Go home.")
        assertEquals(380L, w.all<Heard.Final>().single().sound.writtenMs)
        // One with no voice in it is asked about nowhere.
        w.play(breath(0.3), 600)
        w.play(ROOM, 720)
        assertEquals(listOf(380L, 0L).take(w.all<Heard.Final>().size), w.all<Heard.Final>().map { it.sound.writtenMs })
    }

    @Test
    fun `a lost network keeps the words that were heard, and three in a row end it`() {
        val w = Rig()
        w.play(VOICE, 800)
        w.calls.last().say("Find a kettle")
        val lost = Transcript.Failed("network")
        repeat(3) { i ->
            if (i > 0) w.play(VOICE, 400)
            w.answers += listOf(lost, lost, lost)
            w.play(ROOM, 800)
            w.answers.clear()
        }
        assertEquals(listOf("Find a kettle" to "network", "" to "network", "" to "network"), w.all<Heard.Final>().map { it.text to it.failed })
        assertEquals(Heard.Closed("failing", "network"), w.told.last())
    }

    @Test
    fun `closing is silent and gives up what was asked`() {
        val w = Rig()
        w.play(VOICE, 800)
        val told = w.told.size
        w.host.close()
        assertTrue(w.calls[0].cancelled)
        w.calls[0].say("Too late")
        w.play(VOICE, 1000)
        assertEquals(told to 1, w.told.size to w.calls.size)
    }

    @Test
    fun `a voice has a pitch, from low to high and in some noise, and a noise has none`() {
        fun heard(frames: Int = 100, sound: () -> FloatArray): Double {
            val detector = VoiceDetector()
            repeat(50) { detector.push(ROOM) }
            return (1..frames).count { detector.push(sound()).pitched } / frames.toDouble()
        }
        for (hertz in listOf(80, 100, 150, 220, 390)) {
            var t = 0.0
            val hum = noise(0.03)
            val share = heard {
                hum().map { x ->
                    t += 1.0 / SAMPLE_RATE
                    (x + 0.2 * (1..5).sumOf { h -> sin(2 * PI * hertz * h * t) / h }).toFloat()
                }.toFloatArray()
            }
            assertTrue("$hertz Hz: $share", share > 0.95)
        }
        for ((name, sound) in mapOf("breath" to breath(0.5), "sigh" to sigh(0.5), "hiss" to hiss(0.1), "keys" to keys(0.8))) {
            val share = heard(1500, sound)
            assertTrue("$name: $share", share < 0.02)
        }
    }

    @Test
    fun `a minute of breathing, typing or hiss starts nothing, and a voice after it is heard`() {
        for ((name, sound) in mapOf("quiet breath" to breath(0.05), "loud breath" to breath(0.6), "keys" to keys(0.8), "hiss" to hiss(0.1))) {
            val w = Rig()
            w.play(ROOM, 1000)
            w.play(sound, 60_000)
            assertEquals(name, 0 to 0, w.told.size to w.calls.size)
            w.play(VOICE, 400)
            w.play(ROOM, 800)
            assertEquals("$name, then a word", listOf(true, false), w.speech())
            assertTrue(name, w.calls.isNotEmpty())
        }
    }

    @Test
    fun `a sigh can ring like a voice for a moment, and is not sent`() {
        val w = Rig()
        w.play(ROOM, 1000)
        w.play(sigh(0.5), 120_000)
        val told = w.all<Heard.Final>()
        assertTrue("a few of 36 begin a sentence: ${told.size}", told.size in 1..5)
        assertEquals(0 to setOf<String?>("no_voice"), w.calls.size to told.map { it.sound.dropped }.toSet())
        assertTrue("also one with enough of a pitch, which is a small part of it", told.any { it.sound.pitchedMs >= VoiceLimits.MIN_VOICE_MS })
    }

    @Test
    fun `what is loud beside a vowel is part of the word, and a breath after the last one is not`() {
        val w = Rig()
        w.play(ROOM, 500)
        val s = hiss(0.1)
        w.play(VOICE, 200)
        w.play(s, 200) // "yes, six"
        w.play(VOICE, 200)
        w.play(s, 160)
        w.play(breath(0.3), 640)
        assertEquals("the pause is not long enough yet", listOf(true), w.speech())
        w.play(breath(0.3), 160)
        assertEquals("the breath does not hold the sentence open", listOf(true, false), w.speech())
        assertTrue("nor go along with it: ${w.calls[0].seconds}", w.calls[0].seconds < 1.7)
        w.calls.toList().forEach { it.say("Yes, six.") }
        val sound = w.all<Heard.Final>()[0].sound
        assertTrue("$sound", sound.pitchedMs in 320..460 && sound.loudMs > sound.pitchedMs + 200)
    }

    @Test
    fun `a short word with a breath right after it is sent`() {
        val w = Rig()
        w.play(ROOM, 1000)
        w.play(VOICE, 120)
        w.play(noise(0.3, low = 300, high = 1500), 1000)
        w.calls.toList().forEach { it.say("Stop.") }
        assertEquals(listOf("Stop."), w.finals())
    }

    @Test
    fun `a word can be short, and its first sound goes with it`() {
        val w = Rig()
        w.play(ROOM, 1000)
        w.play(hiss(0.1), 200) // "st"
        w.play(VOICE, 120) // "o"
        w.play(ROOM, 720)
        val clip = w.calls.last().clip
        val loudAt = clip.indexOfFirst { abs(it) > 0.05 } / SAMPLE_RATE.toDouble()
        val vowelAt = clip.indexOfFirst { abs(it) > 0.15 } / SAMPLE_RATE.toDouble()
        assertTrue("the 200 ms before the vowel are in the clip: $loudAt, $vowelAt", vowelAt - loudAt in 0.19..0.21)
        val calls = w.calls.size
        w.play(VOICE, 60)
        w.play(ROOM, 800)
        assertEquals("it began", 4, w.speech().size)
        w.calls.toList().forEach { it.say("Stop.") }
        assertEquals("half of that is no word", calls to listOf(null, "no_voice"), w.calls.size to w.all<Heard.Final>().map { it.sound.dropped })
    }

    @Test
    fun `what Whisper makes of a noise is not shown while it goes on`() {
        val w = Rig()
        w.play(ROOM, 1000)
        repeat(2) {
            w.play(VOICE, 800)
            w.calls.last().say(Transcript.Said("Thank you.", noSpeech = 0.5))
        }
        assertEquals(2 to 0, w.calls.size to w.all<Heard.Words>().size)
    }

    @Test
    fun `a noise that stays becomes the room within seconds, and a voice does not`() {
        val detector = VoiceDetector()
        repeat(50) { detector.push(ROOM) }
        val fan = hiss(0.03)
        assertTrue(detector.push(fan()).loud)
        val loud = (1..9000 / FRAME_MS).count { detector.push(fan()).loud } * FRAME_MS
        assertTrue("after $loud ms", loud < 8000)
        assertFalse(detector.push(fan()).loud)
        assertTrue(detector.push(VOICE).loud)
        val other = VoiceDetector()
        repeat(50) { other.push(ROOM) }
        repeat(20_000 / FRAME_MS) { other.push(VOICE) }
        assertTrue("20 s without a pause are still speech", other.push(VOICE).pitched)
    }

    @Test
    fun `a sentence brings its numbers, and noises are told with the next thing there is to say`() {
        val w = Rig()
        w.play(ROOM, 1000)
        w.play(breath(0.3), 5000)
        assertEquals("a noise tells nobody", 0, w.told.size)
        w.play(VOICE, 400)
        w.play(ROOM, 720)
        w.calls.last().say(Transcript.Said("Go home.", language = "english", noSpeech = 0.01, logprob = -0.2))
        assertEquals(listOf("Noise", "Speech", "Speech", "Final"), w.kinds())
        val noise = w.all<Heard.Noise>().single()
        assertTrue("$noise", noise.count == 2 && noise.ms in 1001..3999 && noise.peak > 9 && noise.rough > 0.45 && noise.room < -50)
        val sound = w.all<Heard.Final>().single().sound
        assertEquals(listOf("english", 0.01, -0.2), listOf(sound.language, sound.noSpeech, sound.logprob))
        assertNull(sound.dropped)
        assertTrue("$sound", sound.pitchedMs in 340..sound.loudMs && sound.loudMs <= 420 && sound.ms > 1000 && sound.peak > 15 && sound.room < -50)
        val quiet = Rig()
        quiet.play(breath(0.3), 5000)
        quiet.play(ROOM, VoiceLimits.IDLE_MS - 5000)
        assertEquals(listOf("Noise", "Idle"), quiet.kinds())
    }

    @Test
    fun `a short sound with one of Whisper's lines is dropped, and a longer sentence shows which languages are spoken`() {
        val w = Rig(listOf("en-US"))
        w.play(ROOM, 1000)
        fun word(reply: Transcript.Said, ms: Int = 200): String {
            w.always = { reply }
            w.play(VOICE, ms)
            w.play(ROOM, 800)
            val final = w.all<Heard.Final>().last()
            return final.sound.dropped ?: final.text
        }
        assertEquals("stock", word(Transcript.Said("Okay.", noSpeech = 0.5)))
        assertEquals("Okay.", word(Transcript.Said("Okay.", noSpeech = 0.1)))
        assertEquals("Abre isto.", word(Transcript.Said("Abre isto.", "portuguese", 0.1)))
        assertEquals("one short word shows nothing", "language", word(Transcript.Said("Abre isto.", "portuguese", 0.5)))
        assertEquals("Abre as notícias de hoje.", word(Transcript.Said("Abre as notícias de hoje.", "portuguese", 0.05), 1800))
        assertEquals("Abre isto.", word(Transcript.Said("Abre isto.", "portuguese", 0.5)))
    }
}
