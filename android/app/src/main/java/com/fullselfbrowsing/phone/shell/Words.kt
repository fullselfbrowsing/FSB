package com.fullselfbrowsing.phone.shell

import android.content.Context
import androidx.annotation.PluralsRes
import androidx.annotation.StringRes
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
    fun text(@StringRes id: Int, args: Array<out Any>): String
    fun count(@PluralsRes id: Int, n: Int, args: Array<out Any>): String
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
}

private class ResourceWords(private val context: Context) : WordSource {
    override fun text(id: Int, args: Array<out Any>): String =
        if (args.isEmpty()) context.resources.getString(id) else context.resources.getString(id, *args)

    override fun count(id: Int, n: Int, args: Array<out Any>): String = context.resources.getQuantityString(id, n, *args)
}

/** The words of [id], with [args] put in. */
internal fun words(@StringRes id: Int, vararg args: Any): String = Words.source.text(id, args)

/** The words of [id] for [n] things. [n] is the first argument, before [args]. */
internal fun wordsFor(@PluralsRes id: Int, n: Int, vararg args: Any): String = Words.source.count(id, n, arrayOf(n, *args))
