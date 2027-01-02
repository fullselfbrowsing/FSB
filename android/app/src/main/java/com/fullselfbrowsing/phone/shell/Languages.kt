package com.fullselfbrowsing.phone.shell

import android.app.LocaleManager
import android.content.Context
import android.content.ContextWrapper
import android.content.res.Configuration
import android.os.Build
import android.os.LocaleList
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.act.AppNames
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.Locale

/** A language the app's words are in: its tag, and its own name for itself. */
internal data class Language(val tag: String, val name: String)

/**
 * The app's language: the phone's own, or one chosen in Settings. From Android 13 the system keeps the choice, shows it
 * in its own App languages too, and makes the screens again when it changes. Android 11 and 12 keep none, so there the
 * app keeps it with the rest of its appearance.
 */
internal object Languages {
    /** In the Language dialog's order. Each has its own `values` folder, and a line in `res/xml/locales_config.xml`. */
    val all = listOf(
        Language("en", "English"),
        Language("es", "Español"),
        Language("de", "Deutsch"),
        Language("fr", "Français"),
        Language("nb", "Norsk bokmål"),
        Language("pt-BR", "Português (Brasil)"),
        Language("id", "Bahasa Indonesia"),
        Language("vi", "Tiếng Việt"),
        Language("ru", "Русский"),
        Language("he", "עברית"),
        Language("ar", "العربية"),
        Language("ja", "日本語"),
        Language("ko", "한국어"),
        Language("zh-CN", "简体中文"),
        Language("zh-TW", "繁體中文"),
    )

    /** The choice of the phone's own language, whichever that is. */
    const val PHONE = ""

    private val made = MutableStateFlow(0)

    /**
     * How many choices were made here. A screen that shows the choice reads it again with each one: the system makes no
     * screen again for a language the app is already in, such as Brazilian Portuguese chosen on a phone set to it.
     */
    val choices: StateFlow<Int> = made

    /** Where Android 11 and 12 keep the choice, in [PhoneAppearance.prefs]. */
    private const val KEY = "language"

    /**
     * The one of [all] that a tag from the system means, or [PHONE] for one the app has no words in. The system may add a
     * country or a script to it: es-MX is Spanish, and Chinese written in traditional characters is Taiwan's.
     */
    fun of(tag: String): String {
        val locale = Locale.forLanguageTag(tag)
        val exact = all.firstOrNull { it.tag.equals(locale.toLanguageTag(), ignoreCase = true) }
        if (exact != null) return exact.tag
        val language = locale.toLanguageTag().substringBefore('-')
        if (language == "zh") {
            val traditional = locale.script == "Hant" || locale.script.isEmpty() && locale.country in setOf("TW", "HK", "MO")
            return if (traditional) "zh-TW" else "zh-CN"
        }
        // Norwegian without a written form, and Nynorsk, which the app has no words in.
        if (language == "no" || language == "nn") return "nb"
        return all.firstOrNull { it.tag.substringBefore('-') == language }?.tag ?: PHONE
    }

    fun nameOf(tag: String): String = all.firstOrNull { it.tag == tag }?.name ?: SettingsCopy.SAME_AS_PHONE

    /** The tag of the language chosen for the app, or [PHONE]. */
    fun chosen(context: Context): String =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
            context.getSystemService(LocaleManager::class.java).applicationLocales.get(0)?.let { of(it.toLanguageTag()) } ?: PHONE
        else of(PhoneAppearance.prefs(context).getString(KEY, PHONE) ?: PHONE)

    /** Keeps the choice and shows it at once, on [context]'s own screen and in the notification. */
    fun choose(context: Context, tag: String) {
        if (tag != chosen(context)) keep(context, tag)
        made.value++
    }

    private fun keep(context: Context, tag: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.getSystemService(LocaleManager::class.java).applicationLocales = LocaleList.forLanguageTags(tag)
            return
        }
        PhoneAppearance.prefs(context).edit().putString(KEY, tag).apply()
        install(context.applicationContext)
        PhoneAccessibilityService.active?.languageChanged()
        activity(context)?.recreate()
    }

    /** At the process's start: the words in the chosen language, and a choice Android 12 kept handed to a newer system. */
    fun start(application: Context) {
        install(application)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val prefs = PhoneAppearance.prefs(application)
        val kept = prefs.getString(KEY, null) ?: return
        prefs.edit().remove(KEY).apply()
        if (chosen(application) == PHONE) choose(application, of(kept))
    }

    private fun install(application: Context) {
        Words.install(context(application))
        follow(application)
    }

    /** Keeps app names in the phone's own language, whenever either language changes. */
    fun follow(context: Context) {
        AppNames.phone = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) null
        else context.getSystemService(LocaleManager::class.java).takeUnless { it.applicationLocales.isEmpty }
            ?.let { Configuration().apply { setLocales(it.systemLocales) } }
    }

    /**
     * [base] in the chosen language, for a screen to be made in. From Android 13 it is in it already. Only the language and
     * its direction are set, so the text size and the dark theme stay the phone's.
     */
    fun context(base: Context): Context {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return base
        val tag = chosen(base).ifEmpty { return base }
        return base.createConfigurationContext(Configuration().apply {
            fontScale = 0f
            setLocales(LocaleList.forLanguageTags(tag))
        })
    }

    private tailrec fun activity(context: Context): android.app.Activity? = when (context) {
        is android.app.Activity -> context
        is ContextWrapper -> activity(context.baseContext)
        else -> null
    }
}
