package com.fullselfbrowsing.phone.voice

import java.text.BreakIterator
import java.text.Normalizer
import java.util.Locale

/** One word of a text, in lower case, and the place in the text where it ends. */
internal data class Word(val word: String, val end: Int)

/**
 * What FSB makes of the words Whisper writes. It answers a clip with no speech in it with a few stock lines, or with a
 * word in a language it guessed: [silenceReason] knows them, by the line, by how sure Whisper was and by how much voice
 * the clip held. [isFiller] knows the sentences that ask for nothing, such as "okay" and "thank you".
 *
 * The rules and the lists are those of FSB's extension (`extension/utils/voice-transcribe.js`).
 */
internal object SpeechText {
    /** The words of a text, also in the languages that write no spaces. */
    fun words(text: String): List<Word> {
        val straight = text.replace('\u2019', '\'') // "don't" is one word with either apostrophe
        val breaks = BreakIterator.getWordInstance(Locale.ROOT)
        breaks.setText(straight)
        val found = mutableListOf<Word>()
        var from = breaks.first()
        while (true) {
            val to = breaks.next()
            if (to == BreakIterator.DONE) return found
            val piece = straight.substring(from, to)
            if (piece.any(Char::isLetterOrDigit)) found += Word(piece.lowercase(Locale.ROOT), to)
            from = to
        }
    }

    private val NO_SPACES = Regex("[\\u3040-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff\\u0e00-\\u0e7f\\u3002\\uff01\\uff1f\\u3001]$")

    /** Two pieces of speech as one text. */
    fun join(before: String, after: String): String {
        val head = before.trimEnd()
        val tail = after.trim()
        if (head.isEmpty() || tail.isEmpty()) return head + tail
        return head + (if (NO_SPACES.containsMatchIn(head)) "" else " ") + tail
    }

    private val SENTENCE_END = Regex("[.!?\\u3002\\uff01\\uff1f\\u2026\\u061f][\\s\"'\\u201d\\u2019\\u00bb)\\]]*$")
    fun endsSentence(text: String): Boolean = SENTENCE_END.containsMatchIn(text)

    /** What is left of a text after its first [count] words. */
    fun after(text: String, count: Int): String {
        if (count <= 0) return text
        val words = words(text)
        return if (words.size > count) text.substring(words[count - 1].end).replace(LEADING, "") else ""
    }

    private val LEADING = Regex("^[\\s\\p{P}]+")

    // ---- Whisper's answers to silence, and sentences that ask for nothing ----

    /** Lines from video subtitles nobody says to a phone. */
    private val NEVER_SAID = listOf(
        "thanks for watching", "thank you for watching", "thank you so much for watching", "please subscribe",
        "like and subscribe",
        "please like and subscribe", "subtitles by the amara org community", "untertitel der amara org community",
        "untertitelung des zdf für funk",
        "sous titres réalisés par la communauté d'amara org", "subtítulos realizados por la comunidad de amara org",
        "legendas pela comunidade amara org",
        "sottotitoli creati dalla comunità amara org", "продолжение следует", "субтитры сделал dimatorzok",
        "редактор субтитров а семкин корректор а егорова",
        "ご視聴ありがとうございました", "시청해주셔서 감사합니다", "谢谢观看", "謝謝觀看",
    )

    /**
     * Thanks, agreement and sounds of thought, in the languages of FSB. "No", "stop" and "goodbye" are not among them:
     * those can be meant for a task.
     */
    private val FILLERS = listOf(
        // English
        "okay", "ok", "alright", "all right", "right", "yes", "yeah", "yep", "yup", "sure", "i see", "got it", "good",
        "great", "nice", "cool", "perfect", "awesome", "wow",
        "oh", "ah", "uh", "um", "uhm", "hm", "hmm", "mm", "mhm", "mm hmm", "uh huh", "huh", "so", "well", "i", "you",
        "the", "and",
        "thanks", "thank you", "thank you very much", "thank you so much", "thanks a lot", "thank you for that",
        "thanks for that", "thank you for your help", "thanks for your help",
        "very well", "very good", "very nice", "excellent", "sounds good", "looks good", "that's good", "that's great",
        "that's nice", "that's perfect", "that's fine", "no problem",
        // Spanish, Portuguese, French
        "vale", "sí", "bueno", "bien", "muy bien", "claro", "gracias", "muchas gracias", "perfecto", "excelente", "eh",
        "sim", "tá", "tá bom", "tudo bem", "certo", "beleza", "obrigado", "obrigada", "muito obrigado", "muito obrigada",
        "perfeito", "é",
        "oui", "ouais", "d'accord", "très bien", "bon", "merci", "merci beaucoup", "parfait", "euh",
        // German
        "ja", "genau", "gut", "sehr gut", "alles klar", "klar", "danke", "danke schön", "dankeschön", "vielen dank",
        "perfekt", "ähm", "äh", "aha",
        // Norwegian
        "jada", "javel", "ja vel", "greit", "helt greit", "den er grei", "fint", "flott", "veldig bra", "kjempebra",
        "supert", "topp", "skjønner", "jeg skjønner", "takk", "takk for det", "takk for hjelpen", "tusen takk",
        "mange takk", "takk skal du ha", "tusen takk for hjelpen",
        // Russian
        "да", "хорошо", "ладно", "ага", "угу", "ну", "понятно", "ясно", "спасибо", "большое спасибо", "спасибо большое",
        "отлично",
        // Indonesian, Vietnamese
        "ya", "iya", "oke", "baik", "baiklah", "terima kasih", "makasih",
        "vâng", "dạ", "ừ", "được rồi", "cảm ơn", "cám ơn", "cảm ơn bạn",
        // Arabic, Hebrew
        "نعم", "أجل", "حسنا", "طيب", "تمام", "شكرا", "شكرا لك", "شكرا جزيلا",
        "כן", "טוב", "בסדר", "אוקיי", "אוקי", "תודה", "תודה רבה",
        // Japanese, Korean, Chinese
        "はい", "うん", "ええ", "そう", "そうですね", "なるほど", "オッケー", "ありがとう", "ありがとうございます", "ありがとうございました", "どうも", "えっと", "あの",
        "네", "예", "응", "음", "어", "그래", "그래요", "좋아요", "알겠습니다", "고마워요", "고맙습니다", "감사합니다",
        "好", "好的", "嗯", "是", "是的", "对", "對", "行", "可以", "谢谢", "謝謝", "谢谢你", "謝謝你", "谢谢大家", "謝謝大家",
    )

    /** Things people do say, and Whisper hears in a breath. */
    private val STOCK = listOf(
        "bye", "bye bye", "i'm going to go", "i'll be right back", "we'll be right back", "see you", "see you next time",
        "see you later", "i'm sorry",
    )

    private val MARKS = Regex("\\p{Mn}+")
    private val GAPS = Regex("[\\p{P}\\p{S}\\s]+")

    /** Lower case, without punctuation and without the vowel marks some write in Arabic and Hebrew. */
    private fun plain(text: String): String =
        GAPS.replace(MARKS.replace(Normalizer.normalize(text, Normalizer.Form.NFC), "").lowercase(Locale.ROOT)) {
            if (it.value == "'" || it.value == "\u2019") "'" else " "
        }.trim()

    private val NEVER = NEVER_SAID.map(::plain).toSet()
    private val FILL = FILLERS.map(::plain).toSet()
    private val LINES = NEVER + FILL + STOCK.map(::plain)
    private val FILL_WORDS = FILL.maxOf { it.split(' ').size }

    /** True for a sentence made of nothing but fillers, thanks and agreement: "Okay, thank you." */
    fun isFiller(text: String): Boolean {
        var rest = plain(text).split(' ')
        if (rest[0].isEmpty()) return false
        while (rest.isNotEmpty()) {
            var take = minOf(FILL_WORDS, rest.size)
            while (take > 0 && rest.take(take).joinToString(" ") !in FILL) take -= 1
            if (take == 0) return false
            rest = rest.drop(take)
        }
        return true
    }

    /** True while the words so far may still turn out to be one of Whisper's lines: "I'm going to". */
    fun mayBeSilence(text: String): Boolean {
        val bare = plain(text)
        return isFiller(bare) || LINES.any { "$it ".startsWith("$bare ") }
    }

    /** What the microphone heard of a clip: how much voice, and whether it was barely above the room. */
    data class Clip(val seconds: Double, val quiet: Boolean)

    const val SHORT_CLIP_SECONDS = 1.5

    // The defaults of Whisper's own code.
    private const val NO_SPEECH = 0.6
    private const val NO_WORDS = -1.0
    private const val MAYBE_NO_SPEECH = 0.3

    private val SOUNDS = Regex("\\[[^\\]]*\\]|\\([^)]*\\)|\\*[^*]*\\*|[\\u266a\\u266b]")

    /**
     * Why a transcript holds nothing the user said, or null when it does:
     *  - `empty`: no words, or a note about a sound;
     *  - `subtitle`: a line from subtitles;
     *  - `no_speech`: Whisper rates it as no speech itself;
     *  - `stock`, `language`: a short clip that hardly held a voice, and one of Whisper's usual lines, or a language nobody
     *    speaks here.
     * A rule whose numbers are missing does not apply.
     */
    fun silenceReason(text: String, clip: Clip? = null, noSpeech: Double? = null, logprob: Double? = null,
        language: String? = null, languages: Set<String> = emptySet()): String? {
        // "[BLANK_AUDIO]", "(music)" and notes stand for sounds, not words.
        val bare = plain(SOUNDS.replace(text, " "))
        if (bare.isEmpty()) return "empty"
        if (bare in NEVER) return "subtitle"
        if (clip == null) return null
        if (noSpeech != null && logprob != null && noSpeech > NO_SPEECH && logprob < NO_WORDS) return "no_speech"
        val weak = clip.quiet || (noSpeech ?: 0.0) > MAYBE_NO_SPEECH
        if (!weak || clip.seconds >= SHORT_CLIP_SECONDS) return null
        if (bare in LINES || isFiller(bare)) return "stock"
        return if (language != null && languages.isNotEmpty() && languages.none { sameLanguage(language, it) }) "language" else null
    }

    // "en-US", "en" and "English" are one language. Some have two codes, or a name of Whisper's own.
    private val SAME = mapOf("iw" to "he", "in" to "id", "jw" to "jv", "nb" to "no", "nn" to "no", "nynorsk" to "no",
        "fil" to "tl", "tagalog" to "tl", "yue" to "zh", "cantonese" to "zh", "myanmar" to "my")

    private fun sameLanguage(one: String, other: String): Boolean {
        fun forms(language: String): Set<String> {
            val code = language.lowercase(Locale.ROOT).split('-', '_')[0]
            val base = SAME[code] ?: code
            return setOf(base, Locale.forLanguageTag(base).getDisplayLanguage(Locale.ENGLISH).lowercase(Locale.ROOT)) - ""
        }
        return forms(one).any(forms(other)::contains)
    }
}

/**
 * The words of a sentence that is still being spoken. A word counts once two transcripts in a row have it in the same
 * place, and is never taken back: the transcript of the finished sentence corrects what was wrong.
 */
internal class Agreement {
    data class Agreed(val text: String, val count: Int, val grew: Boolean)

    private var before = emptyList<Word>()
    private var agreed = 0
    private var text = ""

    /** After one more transcript of the same sentence. */
    fun add(transcript: String): Agreed {
        val now = SpeechText.words(transcript)
        var same = 0
        while (same < now.size && same < before.size && now[same].word == before[same].word) same += 1
        before = now
        val grew = same > agreed
        if (grew) {
            text += transcript.substring(if (agreed > 0) now[agreed - 1].end else 0, now[same - 1].end)
            agreed = same
        }
        return Agreed(text.trim(), agreed, grew)
    }
}
