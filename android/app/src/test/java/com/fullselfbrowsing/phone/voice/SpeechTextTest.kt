package com.fullselfbrowsing.phone.voice

import com.fullselfbrowsing.phone.voice.SpeechText.Clip
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The words two transcripts agree on, Whisper's answers to silence, and the sentences that ask for nothing. */
class SpeechTextTest {
    @Test
    fun `only words two transcripts in a row agree on count, and none is taken back`() {
        val agreement = Agreement()
        val seen = listOf("Go to", "Go to Amazon.", "Go to amazon and fine", "Go to Amazon, and find stove", "Go to Amazon and find stovetop",
            "Go to Amazon and find stovetop kettles under fifty.", "Go to Amazon and find stovetop kettles under 50.").map(agreement::add)
        assertEquals(listOf(0, 2, 3, 4, 5, 6, 8), seen.map { it.count })
        assertEquals("each word as it was written when it was agreed", listOf("", "Go to", "Go to amazon", "Go to amazon, and",
            "Go to amazon, and find", "Go to amazon, and find stovetop", "Go to amazon, and find stovetop kettles under"), seen.map { it.text })
        assertFalse(seen[0].grew)
        val shaky = Agreement()
        for (text in listOf("open the door", "open the door", "open a", "open")) shaky.add(text)
        assertEquals(Agreement.Agreed("open the door", 3, false), shaky.add("open"))
    }

    @Test
    fun `words are found and joined as they are written`() {
        assertTrue(SpeechText.words("京都のホテルを探して").isNotEmpty())
        assertEquals(listOf("don't", "stop", "zoë"), SpeechText.words("Don’t stop, Zoë!").map { it.word })
        assertEquals("find a kettle under 50", SpeechText.join("find a kettle", "under 50"))
        assertEquals("京都のホテルを探して", SpeechText.join("京都のホテル", "を探して"))
        assertEquals("hi", SpeechText.join("", " hi "))
        assertEquals(listOf(true, true, true, false, false), listOf("Done.", "Really? \"", "終わり。", "and then", "").map(SpeechText::endsSentence))
        assertEquals("for six minutes", SpeechText.after("Set a timer, for six minutes", 3))
        assertEquals("", SpeechText.after("Set a timer", 3))
    }

    private fun reason(text: String, seconds: Double, quiet: Boolean, noSpeech: Double? = null, logprob: Double? = null,
        language: String? = null, languages: Set<String> = emptySet()) =
        SpeechText.silenceReason(text, Clip(seconds, quiet), noSpeech, logprob, language, languages)

    @Test
    fun `Whisper's answers to silence are dropped, and real words are kept`() {
        for (text in listOf("", ".", "[BLANK_AUDIO]", "(music playing)", "♪♪")) assertEquals(text, "empty", reason(text, 4.0, false))
        for (text in listOf("Thanks for watching!", "Subtitles by the Amara.org community")) assertEquals(text, "subtitle", reason(text, 4.0, false))
        for (text in listOf("Thank you.", "Okay, thank you.", "Bye.")) assertEquals(text, "stock", reason(text, 0.5, true))
        assertNull("a goodbye that was said", reason("Bye.", 0.5, false))
        assertNull(reason("Thank you.", 1.5, true))
        assertNull(SpeechText.silenceReason("Thank you."))
        assertNull(reason("Open the kettle page", 0.5, true))
        for (text in listOf("Okay.", "Thank you.", "I'm going to go.", "Wow.", "I", "Obrigado.", "はい")) {
            assertEquals(text, "stock", reason(text, 0.4, true))
            assertEquals(text, "stock", reason(text, 0.4, false, noSpeech = 0.31))
            assertNull("$text, said aloud", reason(text, 0.4, false, noSpeech = 0.3))
        }
    }

    @Test
    fun `Whisper is believed when it says that it heard no speech`() {
        assertEquals("no_speech", reason("Open the news.", 3.0, false, 0.61, -1.01))
        assertNull(reason("Open the news.", 3.0, false, 0.6, -1.01))
        assertNull("it is sure of the words", reason("Open the news.", 3.0, false, 0.61, -1.0))
        assertNull("one number alone says little", reason("Open the news.", 3.0, false, 0.9))
    }

    @Test
    fun `a short, quiet word in a language nobody speaks here is dropped`() {
        val mine = setOf("de", "en-US")
        fun of(language: String?, seconds: Double = 0.5, quiet: Boolean = true, languages: Set<String> = mine) =
            reason("Abre isto", seconds, quiet, language = language, languages = languages)
        for (language in listOf("portuguese", "pt", "Welsh")) assertEquals(language, "language", of(language))
        for (language in listOf("English", "en", "german", "de-DE")) assertNull(language, of(language))
        assertNull("not when it is loud and clear", of("pt", quiet = false))
        assertNull("nor when it is long", of("pt", seconds = 1.5))
        assertNull(of(null))
        assertNull("nor when the languages are not known", of("pt", languages = emptySet()))
        for ((language, own) in listOf("norwegian" to "nb-NO", "hebrew" to "iw", "indonesian" to "in", "tagalog" to "fil-PH",
            "cantonese" to "zh-HK", "chinese" to "zh_CN", "Haitian Creole" to "ht")) assertNull(language, of(language, languages = setOf(own)))
    }

    @Test
    fun `a sentence that asks for nothing is told from one that does`() {
        for (text in listOf("Okay.", "Okay, thank you.", "Thank you very much!", "Alright, thank you very well.",
            "Okay, sounds good, thanks for your help!", "Oh, that’s great.", "Wow.", "Yes.", "Yeah, yeah.", "Hmm...", "Mm-hmm.", "I", "Gracias.",
            "D'accord, merci.", "Muito obrigado.", "Alles klar, danke schön.", "Greit, tusen takk for hjelpen.",
            "Спасибо большое!", "Terima kasih.", "Cảm ơn bạn.", "شكرًا جزيلًا.",
            "תודה רבה.", "はい、ありがとうございます。", "네, 감사합니다.", "好的，谢谢。", "謝謝")) assertTrue(text, SpeechText.isFiller(text))
        for (text in listOf("", "...", "No.", "Stop.", "Goodbye.", "Bye.", "Okay, stop.", "Thank you, goodbye.", "Right, open it.", "Thank you, now open YouTube.",
            "Very good reviews only.", "That's fine, buy it.", "Yes, the red one.", "Nei.", "Stopp.", "Ha det bra.", "Takk, åpne kalenderen.",
            "YouTube.", "I'm going to go.", "もういい", "不要")) assertFalse(text, SpeechText.isFiller(text))
    }

    @Test
    fun `words that may still become a line of nothing wait for the next one`() {
        for (text in listOf("Thank you very much", "thank you for", "I'm going to", "Okay thank you", "we’ll be right")) assertTrue(text, SpeechText.mayBeSilence(text))
        for (text in listOf("I'm going to need", "thank you for the", "thanks for your ticket", "open the news", "okay open the", "please sub")) assertFalse(text, SpeechText.mayBeSilence(text))
    }
}
