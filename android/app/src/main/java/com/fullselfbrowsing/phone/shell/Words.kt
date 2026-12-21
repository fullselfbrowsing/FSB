package com.fullselfbrowsing.phone.shell

import android.content.Context
import androidx.annotation.PluralsRes
import androidx.annotation.StringRes
import com.fullselfbrowsing.phone.R
import java.util.Locale
import java.util.ServiceLoader

/**
 * Where on-screen words come from: the app's string resources. The copy objects ([OverviewCopy], [SettingsCopy] and
 * the rest) read every word through [words], so they stay plain Kotlin that a unit test can call, and a test reads the
 * same `strings.xml` the app ships.
 *
 * Only words people read go through here. What an agent receives, an audit code and the debug log are English in every
 * language and are written where they are made.
 */
internal interface WordSource {
    /** The string as it is written, with its places for arguments still in it. */
    fun text(@StringRes id: Int): String

    /** The form [n] things take, as it is written. */
    fun count(@PluralsRes id: Int, n: Int): String
}

internal object Words {
    @Volatile
    private var installed: WordSource? = null

    /** The process's words, from [context]'s resources. A language chosen in Settings comes with a new context. */
    fun install(context: Context) {
        installed = ResourceWords(context)
    }

    /** A JVM unit test has no resources, so it brings its own source, which reads the same XML. */
    internal val source: WordSource
        get() = installed ?: ServiceLoader.load(WordSource::class.java).first().also { installed = it }

    /** Tests only: words from [source] while [block] runs. */
    internal fun <T> with(source: WordSource, block: () -> T): T {
        val before = this.source
        installed = source
        return try {
            block()
        } finally {
            installed = before
        }
    }

    /**
     * The language of the words on screen, which each `strings.xml` names itself: English where the phone's own language
     * is not one the app has. Figures and dates follow it. Arabic's asks for the digits 0 to 9.
     */
    val locale: Locale get() = Locale.forLanguageTag(source.text(R.string.language_tag))

    /** Whether they read right to left, as Hebrew (`iw` to an older Java) and Arabic do. */
    val rightToLeft: Boolean get() = locale.language in setOf("ar", "he", "iw")
}

private class ResourceWords(private val context: Context) : WordSource {
    override fun text(id: Int): String = context.resources.getString(id)

    override fun count(id: Int, n: Int): String = context.resources.getQuantityText(id, n).toString()
}

/** The words of [id], with [args] put in. */
internal fun words(@StringRes id: Int, vararg args: Any): String =
    Words.source.text(id).let { if (args.isEmpty()) it else String.format(Words.locale, it, *args) }

/** The words of [id] for [n] things. [n] is the first argument, before [args]. */
internal fun wordsFor(@PluralsRes id: Int, n: Long, vararg args: Any): String =
    String.format(Words.locale, Words.source.count(id, n.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()), n, *args)

internal fun wordsFor(@PluralsRes id: Int, n: Int, vararg args: Any): String = wordsFor(id, n.toLong(), *args)

/** [text], such as the end of a card number, kept in its own order inside words that read right to left. */
internal fun leftToRight(text: String): String = if (Words.rightToLeft) "\u2066$text\u2069" else text

/** One sentence after another, with the space between them that the language uses, or none. */
internal fun sentences(vararg parts: String): String = parts.reduce { all, next -> words(R.string.common_sentences, all, next) }
