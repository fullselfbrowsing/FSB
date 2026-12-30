package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Phase 13, plan 13-01 (D-01, D-31): the words the Settings redesign adds. Each is the design's English, each formatter
 * fills its places, and the 26 keys sit in one block right after the `settings_days` plural in all 15 files, so the
 * merge with Phase 12's string deletions stays clean.
 */
class SettingsWordsTest {
    /** The 26 new keys, in the order every file holds them (13-UI-SPEC.md, "New keys (26)"). */
    private val keys = listOf(
        "settings_privacy_data", "settings_developer", "settings_legal_title", "settings_on", "settings_back",
        "settings_round_trip", "settings_ms", "settings_this_phone", "settings_no_answer", "settings_no_terminal",
        "settings_link_over", "settings_all_languages", "settings_kill", "settings_approvals", "settings_locked_phone",
        "settings_calls", "settings_recordings", "settings_sharing", "settings_on_this_phone", "settings_px_wide",
        "settings_px_wide_more", "settings_open_accessibility", "settings_search_models", "settings_no_matching_models",
        "settings_close_menu", "settings_licence_unreadable",
    )

    /** English first, then the 14 other languages, by Android's folder names. */
    private val folders = listOf(
        "values", "values-ar", "values-de", "values-es", "values-fr", "values-in", "values-iw", "values-ja", "values-ko", "values-nb",
        "values-pt-rBR", "values-ru", "values-vi", "values-zh-rCN", "values-zh-rTW",
    )

    @Test
    fun theNewWordsAreTheDesigns() {
        val said = mapOf(
            SettingsCopy.PRIVACY_DATA to "Privacy and data",
            SettingsCopy.DEVELOPER to "Developer",
            SettingsCopy.LEGAL_TITLE to "Legal",
            SettingsCopy.ON to "On",
            SettingsCopy.BACK to "Back",
            SettingsCopy.ROUND_TRIP to "Round trip",
            SettingsCopy.THIS_PHONE to "This phone",
            SettingsCopy.NO_ANSWER to "No answer yet",
            SettingsCopy.NO_TERMINAL to "No terminal",
            SettingsCopy.ALL_LANGUAGES to "All languages",
            SettingsCopy.KILL to "Kill",
            SettingsCopy.APPROVALS to "Approvals",
            SettingsCopy.LOCKED_PHONE to "Locked phone",
            SettingsCopy.CALLS to "Calls",
            SettingsCopy.RECORDINGS to "Recordings",
            SettingsCopy.SHARING to "Sharing",
            SettingsCopy.ON_THIS_PHONE to "On this phone",
            SettingsCopy.OPEN_ACCESSIBILITY to "Open accessibility settings",
            SettingsCopy.SEARCH_MODELS to "Search models",
            SettingsCopy.NO_MATCHING_MODELS to "No matching models",
            SettingsCopy.CLOSE_MENU to "Close the menu",
            SettingsCopy.LICENCE_UNREADABLE to "This licence text could not be read on this phone.",
        )
        assertEquals(22, said.size)
        for ((shown, wanted) in said) assertEquals(wanted, shown)
        // "Legal" is the page; the outside link on it keeps its own words.
        assertEquals("Legal posture", SettingsCopy.LEGAL)
    }

    @Test
    fun theFormattersFillTheirPlaces() {
        assertEquals("24 ms", SettingsCopy.ms(24))
        // Held to what an Int shows, never a wrapped figure.
        assertEquals("0 ms", SettingsCopy.ms(-3))
        assertEquals("${Int.MAX_VALUE} ms", SettingsCopy.ms(Long.MAX_VALUE))
        assertEquals("Nearby terminal", SettingsCopy.NEARBY_TERMINAL)
        assertEquals("Nearby terminal, 24 ms", SettingsCopy.joined(listOf("Nearby terminal", "24 ms")))
        assertEquals("Nearby terminal", SettingsCopy.joined(listOf("Nearby terminal")))
        assertEquals("720 px wide", SettingsCopy.pxWide(720))
        assertEquals("1080 px wide", SettingsCopy.pxWide(1080))
        assertEquals("1080 px wide, more storage", SettingsCopy.pxWide(1080, more = true))
        // The address and the transport follow the existing rules: a private address over TLS is Wi-Fi, no dial is the cable.
        assertEquals("192.168.1.24:7227 · Wi-Fi", SettingsCopy.linkOver("wss://192.168.1.24:7227"))
        assertEquals("127.0.0.1:7225 · USB cable", SettingsCopy.linkOver(null))
        assertEquals("${SettingsCopy.address(null)} · ${SettingsCopy.transport(null)}", SettingsCopy.linkOver(null))
    }

    /** Where words read right to left, a figure keeps its unit beside it and an address keeps its own order. */
    @Test
    fun theFiguresAndTheAddressKeepTheirOrderRightToLeft() {
        val hebrew = StringsFile.read("values-iw").text
        for (key in listOf("settings_ms", "settings_px_wide", "settings_px_wide_more")) {
            val text = hebrew.getValue(key)
            assertTrue(key, text.contains("\u2066%1\$d ") && text.indexOf('\u2069') > text.indexOf('\u2066'))
        }
        Words.with(FolderWords("values-iw")) {
            assertEquals("\u206624 ms\u2069", SettingsCopy.ms(24))
            assertEquals("\u2066192.168.1.24:7227\u2069 · Wi-Fi", SettingsCopy.linkOver("wss://192.168.1.24:7227"))
        }
        Words.with(FolderWords("values-ar")) {
            assertEquals("\u2066127.0.0.1:7225\u2069 · كابل USB", SettingsCopy.linkOver(null))
        }
        // The card builds its second line in this order, so every language keeps it.
        for (folder in folders) assertEquals(folder, "%1\$s · %2\$s", StringsFile.read(folder).text.getValue("settings_link_over"))
    }

    @Test
    fun theNewKeysAreOneBlockAfterTheDaysPlural() {
        for (folder in folders) {
            val lines = repoFile("android/app/src/main/res/$folder/strings.xml").lines()
            val plural = lines.indexOfFirst { it.contains("<plurals name=\"settings_days\">") }
            assertTrue(folder, plural >= 0)
            val close = (plural until lines.size).first { lines[it].trim() == "</plurals>" }
            for ((i, key) in keys.withIndex()) {
                val line = lines[close + 1 + i]
                assertTrue("$folder line ${close + 2 + i}: $key", line.trim().startsWith("<string name=\"$key\">"))
            }
            // One blank line after the block, as before help_title, and each key only once.
            assertEquals(folder, "", lines[close + 1 + keys.size].trim())
            for (key in keys) assertEquals("$folder $key", 1, lines.count { it.contains("name=\"$key\"") })
        }
    }

    /**
     * 13-13 (D-28, D-31, D-37): the old tab's words are gone from every language: the Save bar's, the group titles,
     * Listed as, the old Detail and debug "on" hints, the Help caption, Help's Back and the licences dialog's Close. The
     * three that look as old stay in all 15 files, because something still reads each of them.
     *
     * 13-16: `common_accessibility` is gone too. 13-13 kept it for ConsentCopy.ACCESSIBILITY, and Phase 12's 12-09 kept it
     * for SettingsCopy.ACCESSIBILITY; each phase deleted the other reader, so after the merge nothing reads it.
     */
    @Test
    fun theRetiredKeysAreGone() {
        val retired = listOf(
            "shell_unsaved", "shell_discard", "shell_saved", "settings_connection", "settings_privacy", "settings_data",
            "settings_help", "settings_help_caption", "settings_listed_as", "settings_detail_hint", "settings_debug_hint_on",
            "help_back", "licences_close",
        )
        assertEquals(13, retired.size)
        val unreadAfterTheMerge = listOf("common_accessibility")
        // VaultCopy.SAVE, SettingsCopy.SCREENSHOT_HINT and OpenSourceLicences.LOADING.
        val kept = listOf("vault_save", "settings_screenshot_hint", "settings_loading_price_as")
        for (folder in folders) {
            val file = repoFile("android/app/src/main/res/$folder/strings.xml")
            for (key in retired + unreadAfterTheMerge) assertFalse("$folder $key", file.contains("name=\"$key\""))
            for (key in kept) assertEquals("$folder $key", 1, Regex("name=\"$key\"").findAll(file).count())
        }
        for (copy in listOf("ConsentCopy", "SettingsCopy")) {
            val source = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/$copy.kt")
            assertFalse(copy, source.contains("R.string.common_accessibility"))
        }
    }

    /** The words of one language folder, read as the app would in that language. */
    private class FolderWords(folder: String) : WordSource {
        private val file = StringsFile.read(folder)

        override fun text(id: Int): String = file.text.getValue(name(R.string::class.java, id))

        override fun count(id: Int, n: Int): String = file.plurals.getValue(name(R.plurals::class.java, id)).getValue("other")

        private fun name(type: Class<*>, id: Int): String = type.fields.first { it.getInt(null) == id }.name
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
