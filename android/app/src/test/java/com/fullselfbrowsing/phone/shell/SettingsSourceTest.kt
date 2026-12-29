package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * One source check across every file the Settings tab is drawn from (D-09, D-10, D-28, D-31): no Material switch,
 * dialog, menu, chip, card, sheet or ripple; no secret, unlock switch, saved PIN or build flag; every word from the
 * copy objects; and no emoji.
 */
class SettingsSourceTest {
    @Test fun noMaterialPiecesInSettings() {
        // FsbSwitch(, SwitchRow(, SettingsCard( and ConnectionCard( are the app's own; only the bare names are Material's.
        val material = listOf(Regex("(?<![A-Za-z])Switch\\("), Regex("(?<![A-Za-z])Card\\("), Regex(Regex.escape("AlertDialog")),
            Regex(Regex.escape("DropdownMenu")), Regex(Regex.escape("FilterChip")), Regex(Regex.escape("ripple(")),
            Regex(Regex.escape("ModalBottomSheet")), Regex(Regex.escape("dynamicColor")))
        for ((file, source) in sources) for (piece in material) {
            assertFalse("$file uses ${piece.pattern}", piece.containsMatchIn(source))
        }
    }

    @Test fun noSecretsOrUnlockInSettings() {
        for ((file, source) in sources) {
            for (never in listOf("readSecret", "readFingerprint", "autoUnlock", "saveAutoUnlock", "LockPin", "DevicePin", "BuildConfig")) {
                assertFalse("$file names $never", source.contains(never))
            }
        }
    }

    @Test fun everyWordComesFromTheCopy() {
        // Words come from SettingsCopy, HelpCopy, OverviewCopy, ShellCopy and OpenSourceLicences, each in 14 languages.
        for ((file, source) in sources) {
            assertFalse("$file draws a literal word", Regex("Text\\(\"[A-Za-z]").containsMatchIn(source))
            assertFalse("$file reads a string resource itself", source.contains("stringResource("))
        }
    }

    @Test fun noEmojiInSettingsSources() {
        for ((file, source) in sources) assertFalse(file, hasEmoji(source))
        // The check itself finds one.
        assertTrue(hasEmoji("ok \uD83D\uDE00"))
    }

    /** Every file the Settings tab is drawn from: the home, the host, the pages and their parts. */
    private val settingsFiles = listOf("SettingsTab.kt", "SettingsHost.kt", "SettingsPages.kt", "AgentPages.kt", "PriceAsPage.kt",
        "PrivacyPages.kt", "UpdatesPage.kt", "HelpPage.kt", "LicencePages.kt", "ConnectionCard.kt", "ConnectionTrace.kt", "SettingsParts.kt",
        "SettingsMenu.kt", "SettingsWrites.kt", "SettingsStack.kt", "SettingsPalette.kt")

    private val sources: Map<String, String> by lazy {
        settingsFiles.associateWith { repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/$it") }
    }

    /** Pictographs, symbols and dingbats, and the emoji presentation selector, built from code points, as SettingsCopyTest. */
    private fun hasEmoji(text: String): Boolean = text.codePoints().anyMatch { cp ->
        cp in 0x1F000..0x1FAFF || cp in 0x2600..0x27BF || cp == 0xFE0F || cp in 0x1F1E6..0x1F1FF
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val file = File(root, relative)
        assertTrue("$relative exists", file.isFile)
        return file.readText()
    }
}
