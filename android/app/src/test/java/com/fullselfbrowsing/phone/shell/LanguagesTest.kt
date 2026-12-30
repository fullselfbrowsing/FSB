package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.capability.CapabilityCatalog
import com.fullselfbrowsing.phone.indicator.KillSwitch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Locale

/** Every language says everything English does, with the same places for figures and names. */
class LanguagesTest {
    /** Each language's own `values` folder. Android's names for Indonesian and Hebrew are the old ones. */
    private val folders = mapOf(
        "en" to "values", "es" to "values-es", "de" to "values-de", "fr" to "values-fr", "nb" to "values-nb",
        "pt-BR" to "values-pt-rBR",
        "id" to "values-in", "vi" to "values-vi", "ru" to "values-ru", "he" to "values-iw", "ar" to "values-ar",
        "ja" to "values-ja", "ko" to "values-ko", "zh-CN" to "values-zh-rCN", "zh-TW" to "values-zh-rTW",
    )
    private val files = folders.mapValues { StringsFile.read(it.value) }
    private val english = files.getValue("en")
    private val translated = files - "en"

    /** The plural forms each language counts with (CLDR 47). */
    private val quantities = mapOf(
        "en" to "one other", "es" to "one many other", "de" to "one other", "fr" to "one many other", "nb" to "one other", "pt-BR" to "one many other",
        "id" to "other", "vi" to "other", "ru" to "one few many other", "he" to "one two other",
        "ar" to "zero one two few many other", "ja" to "other", "ko" to "other", "zh-CN" to "other", "zh-TW" to "other",
    ).mapValues { it.value.split(" ").toSet() }

    /** Forms that stand for exactly one number, so the words may say it instead of the figure. */
    private val exact = mapOf("he" to setOf("one", "two"), "ar" to setOf("zero", "one", "two"))

    private fun places(text: String) = Regex("%\\d\\$(?:02d|d|s)|%%").findAll(text).map { it.value }.sorted().toList()

    @Test fun `the dialog, the system's list and the folders hold the same languages`() {
        assertEquals(folders.keys, Languages.all.map { it.tag }.toSet())
        assertEquals(folders.size, Languages.all.size)
        val listed = Regex("android:name=\"([^\"]+)\"").findAll(File(StringsFile.res, "xml/locales_config.xml").readText())
            .map { it.groupValues[1] }.toList()
        assertEquals(Languages.all.map { it.tag }, listed)
        val made = StringsFile.res.listFiles().orEmpty().filter { File(it, "strings.xml").exists() }.map { it.name }.toSet()
        assertEquals(folders.values.toSet(), made)
        val manifest = File(StringsFile.res.parentFile, "AndroidManifest.xml").readText()
        assertTrue(manifest.contains("android:localeConfig=\"@xml/locales_config\""))
        assertTrue(manifest.contains("android:supportsRtl=\"true\""))
    }

    @Test fun `every language has every string and every plural form it counts with`() {
        for ((tag, file) in translated) {
            assertEquals(tag, emptySet<String>(), english.text.keys - file.text.keys)
            assertEquals(tag, emptySet<String>(), file.text.keys - english.text.keys)
            assertEquals(tag, english.plurals.keys, file.plurals.keys)
        }
        for ((tag, file) in files) for ((name, forms) in file.plurals) assertEquals("$tag $name", quantities[tag], forms.keys)
    }

    @Test fun `every language keeps the same places for figures and names`() {
        for ((tag, file) in translated) {
            for ((name, text) in file.text) assertEquals("$tag $name", places(english.text.getValue(name)), places(text))
            for ((name, forms) in file.plurals) for ((quantity, text) in forms) {
                val said = places(text)
                if (said.isEmpty() && quantity in exact[tag].orEmpty()) continue
                assertEquals("$tag $name $quantity", places(english.plurals.getValue(name).getValue("other")), said)
            }
        }
    }

    /** A percent sign that is not a place is written `%%` where the words are formatted, and as it is where they are not. */
    @Test fun `every string can be formatted`() {
        for ((tag, file) in files) for (text in file.every()) {
            val locale = Locale.forLanguageTag(file.text.getValue("language_tag"))
            val args = Regex("%(\\d)\\$(02d|d|s)").findAll(text).associate { it.groupValues[1].toInt() to it.groupValues[2] }
            if (args.isEmpty()) {
                assertFalse("$tag $text", text.contains('%'))
                continue
            }
            val values = (1..args.keys.max()).map { if (args[it] == "s") "x" else 7L }.toTypedArray<Any>()
            assertFalse("$tag $text", String.format(locale, text, *values).contains("%1"))
        }
    }

    @Test fun `every language keeps the accents, and says nothing with an exclamation mark or an emoji`() {
        for ((tag, file) in files) {
            for ((name, text) in file.text) {
                assertEquals("$tag $name", english.text.getValue(name).count { it == '*' }, text.count { it == '*' })
                assertFalse("$tag $name", text.isBlank())
            }
            for (text in file.every()) {
                assertFalse("$tag $text", text.any { it in "!¡！{}" })
                assertFalse("$tag $text", text.codePoints().anyMatch { it in 0x1F000..0x1FAFF || it in 0x2600..0x27BF })
            }
        }
    }

    /** What a command, a file or another product is called is the same in every language. FSB may go unsaid as a subject. */
    @Test fun `every language keeps the names`() {
        val names = listOf("Full Self Browsing", "pair --phone --forget", ".kdbx", "KeePass", "MCP", "USB", "MIT", "Android")
        for ((tag, file) in translated) for ((name, text) in english.text) for (kept in names) if (text.contains(kept))
            assertTrue("$tag $name: $kept", file.text.getValue(name).contains(kept))
    }

    @Test fun `each file names its own language, and Arabic asks for the digits 0 to 9`() {
        for ((tag, file) in files) assertEquals(tag, Languages.of(file.text.getValue("language_tag")))
        assertEquals("1,234", inLanguage("ar") { Figures.grouped(1234) })
    }

    @Test fun `a tag from the system is one of the app's languages, or the phone's own`() {
        for (language in Languages.all) assertEquals(language.tag, Languages.of(language.tag))
        val said = mapOf(
            "es-MX" to "es", "en-GB" to "en", "de-AT" to "de", "fr-CA" to "fr", "nb-NO" to "nb", "no" to "nb", "nn-NO" to "nb", "pt" to "pt-BR", "pt-PT" to "pt-BR",
            "in" to "id", "iw" to "he", "iw-IL" to "he", "ar-EG" to "ar", "ja-JP" to "ja", "ko-KR" to "ko",
            "zh" to "zh-CN", "zh-Hans-SG" to "zh-CN", "zh-Hans-HK" to "zh-CN", "zh-HK" to "zh-TW", "zh-Hant-HK" to "zh-TW",
            "it" to "", "nl-NL" to "", "" to "",
        )
        for ((tag, wanted) in said) assertEquals(tag, wanted, Languages.of(tag))
        assertEquals("Deutsch", Languages.nameOf("de"))
        assertEquals(SettingsCopy.SAME_AS_PHONE, Languages.nameOf(Languages.PHONE))
    }

    @Test fun `figures follow the language`() {
        inLanguage("de") {
            assertEquals("1.234.567", Figures.grouped(1_234_567))
            assertEquals("$1,2346", Figures.cost(1.23456))
            assertEquals("99,9\u00a0%", Figures.rate(1999, 2000))
            assertEquals("2,5", Figures.upTo(2.5, 2))
            assertEquals("2", Figures.upTo(2.0, 2))
        }
        assertEquals("99.9%", inLanguage("ja") { Figures.rate(1999, 2000) })
        // One sentence follows another with no space in Japanese and Chinese.
        assertEquals("a b", sentences("a", "b"))
        assertEquals("ab", inLanguage("zh-CN") { sentences("a", "b") })
    }

    /** These values are kept or sent in English, so each needs words of its own in the app's language. */
    @Test fun `every English value the app keeps has words in the app's language`() {
        val source = File(StringsFile.res.parentFile, "java/com/fullselfbrowsing/phone")
        val reasons = Regex("const val \\w+ = \"([A-Z][^\"]+\\.)\"")
            .findAll(File(source, "indicator/KillSwitch.kt").readText()).map { it.groupValues[1] }.toList()
        assertEquals(7, reasons.size)
        assertTrue(KillSwitch.BY_OWNER in reasons)
        val asked = Regex("\"([A-Z][^\"]+(?:\\?|on your phone\\.))\"")
            .findAll(File(source, "safety/SafetySupervisor.kt").readText()).map { it.groupValues[1] }.toList()
        assertEquals(8, asked.size)
        val done = Regex("(?:SessionStep\\([^\"]*\"\\w+\", |\\) |else )\"([A-Z][a-z][^\"]+)\"")
            .findAll(File(source, "record/SessionJournal.kt").readText()).map { it.groupValues[1] }.toSet()
        assertEquals(13, done.size)
        inLanguage("ko") {
            for (reason in reasons) assertNotEquals(reason, ShellCopy.stopReason(reason))
            for (question in asked) assertNotEquals(question, ApprovalCopy.details(question))
            for (summary in done) assertNotEquals(summary, PlaybackCopy.did(summary))
            for (tab in listOf("Overview", "Sessions", "Safeguard", "Vault", "Settings")) assertNotEquals(tab, ShellCopy.tab(tab))
            for (status in listOf("Bound", "Paused", "Reconnecting", "Away", "Disconnected", "Not paired", "FSB off", "Stopped"))
                assertNotEquals(status, ShellCopy.status(status))
            for (theme in listOf("System", "Dark", "Light")) assertNotEquals(theme, ShellCopy.theme(theme))
        }
    }

    /** Quick task 261228-03e: a recording made while every capability was approved says so, and still has its words. */
    @Test fun `a capability has the same words in an old recording and a new one`() {
        inLanguage("ko") {
            val said = PlaybackCopy.did("Invoked app capability")
            assertNotEquals("Invoked app capability", said)
            assertEquals(said, PlaybackCopy.did("Invoked approved app capability"))
        }
    }

    /** Quick task 261228-03e: what it lets through and what it leaves blocked is said in the words the owner taps. */
    @Test fun `Bypass permissions names each app setting, each tab and itself as the screen does`() {
        for ((tag, file) in files) {
            fun names(sentence: String, vararg shown: String) {
                for (name in shown) {
                    val said = file.text.getValue(name)
                    assertTrue("$tag $sentence: $said", file.text.getValue(sentence).contains(said))
                }
            }
            names("settings_bypass_note", "safeguard_off")
            names("settings_bypass_hint", "safeguard_off", "safeguard_ask", "safeguard_auto", "shell_tab_safeguard")
            names("safeguard_bypass", "settings_bypass", "shell_tab_settings", "safeguard_off", "safeguard_ask", "safeguard_auto")
            names("safeguard_system_asks", "safeguard_auto")
        }
    }

    /** The agent reads a capability in English. Its approval says it in the app's language, around the agent's own text. */
    @Test fun `every capability's approval is in the app's language`() {
        val does = CapabilityCatalog.staticCapabilities.map { it.description } + CapabilityCatalog.UNNAMED_SHORTCUT
        assertEquals(16, does.toSet().size)
        for (what in does) assertEquals("$what\nApp: com.example.app", ApprovalCopy.opens(what, "com.example.app"))
        assertEquals("Find a place in Google Maps\nApp: maps\n\nSearch: 50% off?", ApprovalCopy.opens("Find a place in Google Maps", "maps", "50% off?"))
        assertEquals("Send a reply using chat\nConversation selected in the app: Family\n\nMessage:\nOn my way", ApprovalCopy.reply("chat", "Family", "On my way"))
        for (tag in translated.keys) inLanguage(tag) {
            for (what in does) assertFalse("$tag $what", what in ApprovalCopy.opens(what, "com.example.app"))
            val search = ApprovalCopy.opens("Find a place in Google Maps", "maps", "50% off?")
            assertTrue(tag, search.endsWith("50% off?") && "maps" in search && "Search:" !in search)
            val reply = ApprovalCopy.reply("chat", "Family", "On my way")
            assertTrue(tag, reply.endsWith("\nOn my way") && "chat" in reply && "Family" in reply)
            for (english in listOf("Send a reply", "Conversation selected")) assertFalse("$tag $english", english in reply)
            // A shortcut an app names itself is shown as the app names it.
            assertTrue(tag, ApprovalCopy.opens("New chat with Ana", "chat").startsWith("New chat with Ana\n"))
        }
        // Nothing that reaches the sheet is written where the capability is resolved.
        val resolve = File(StringsFile.res.parentFile, "java/com/fullselfbrowsing/phone/capability/CapabilityCatalog.kt").readText()
            .substringAfter("fun resolve(").substringBefore("private fun activity(")
        assertEquals(3, Regex("ApprovalCopy\\.(opens|reply)\\(").findAll(resolve).count())
        assertEquals(emptyList<String>(), Regex("\"[^\"\n]*[A-Z][a-z]+[ :][^\"\n]*\"").findAll(resolve).map { it.value }.toList())
    }

    @Test fun `a card's last digits, a file ending and a size keep their order where words read right to left`() {
        for (tag in files.keys) inLanguage(tag) {
            val turned = tag == "ar" || tag == "he"
            assertEquals(tag, turned, Words.rightToLeft)
            assertEquals(tag, if (turned) "\u2066•••• 4242\u2069" else "•••• 4242", VaultCopy.lastFour("4242"))
            assertEquals(tag, turned, "\u2066.kdbx\u2069" in VaultCopy.EXPORT_KDBX)
        }
        for ((key, text) in files.getValue("he").text) if (Regex("(\\d|\\d\\$[ds]) (px|MB|KB)").containsMatchIn(text))
            assertTrue(key, "\u2066" in text)
    }

    @Test fun `the agent and the screens are told an app's name in the phone's language, read in one place`() {
        val readers = File(StringsFile.res.parentFile, "java/com/fullselfbrowsing/phone").walk().filter { it.extension == "kt" }
            .filter { Regex("getApplicationLabel\\(|\\bloadLabel\\(").containsMatchIn(it.readText()) }.map { it.name }.toList()
        assertEquals(listOf("AppNames.kt"), readers)
    }

    @Test fun `neither end of a row is squeezed out by the other`() {
        assertEquals(55 to 190, endWidths(290, 55, 190))
        assertEquals(100 to 190, endWidths(290, 100, 280))
        assertEquals(190 to 100, endWidths(290, 280, 100))
        assertEquals(145 to 145, endWidths(290, 200, 230))
        // A phone's name is one word, so it keeps its line and the label wraps.
        assertEquals(130 to 160, endWidths(290, 150, 160, startWord = 90, endWord = 160))
        assertEquals(145 to 145, endWidths(290, 200, 230, startWord = 150, endWord = 160))
    }

    private fun <T> inLanguage(tag: String, block: () -> T): T = Words.with(FileWords(files.getValue(tag)), block)
}

/** The words of one `strings.xml`, always in its last plural form. */
private class FileWords(private val file: StringsFile) : WordSource {
    override fun text(id: Int): String = file.text.getValue(name(R.string::class.java, id))
    override fun count(id: Int, n: Int): String = file.plurals.getValue(name(R.plurals::class.java, id)).getValue("other")
    private fun name(type: Class<*>, id: Int) = type.fields.first { it.getInt(null) == id }.name
}
