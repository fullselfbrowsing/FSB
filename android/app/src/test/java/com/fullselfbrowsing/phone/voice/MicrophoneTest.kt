package com.fullselfbrowsing.phone.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Which way the microphone is opened (261225-mdm). What it hears on either can only be checked on a phone. */
class MicrophoneTest {
    private val source = File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"),
        "android/app/src/main/java/com/fullselfbrowsing/phone/voice/Microphone.kt").readText()

    @Test
    fun `it is for a call while the phone plays sound, and for speech the rest of the time`() {
        val choice = EarChoice()
        assertFalse("nothing plays when voice is turned on", choice.call(playing = false, passedMs = 0))
        assertTrue("a video begins", choice.call(true, 500))
        assertTrue(choice.call(true, 500))
        val after = generateSequence { choice.call(false, 500) }.takeWhile { it }.count() + 1
        assertEquals("it stays for the pause between two songs", EarChoice.KEEP_MS, after * 500)
        assertFalse(choice.call(false, 500))
        assertTrue("and is for a call again at once", choice.call(true, 500))
    }

    @Test
    fun `turned on over a video it is for a call from the first moment`() {
        assertTrue(EarChoice().call(playing = true, passedMs = 0))
    }

    @Test
    fun `only the way for a call has the phone's echo taken out, and no app loses the microphone to it`() {
        assertTrue(source.contains("if (call) MediaRecorder.AudioSource.VOICE_COMMUNICATION else MediaRecorder.AudioSource.VOICE_RECOGNITION"))
        assertTrue(source.contains(".setPrivacySensitive(false)"))
        // A phone that refuses the other way is not asked again twice a second.
        assertTrue(source.contains("!= mine.call && !fixed) return true"))
        assertTrue(source.contains("fixed = next.call == old.call"))
        // Closed while it changes, it stays closed.
        assertTrue(source.substringAfter("private fun change(").contains("if (ear !== old) return null"))
    }
}
