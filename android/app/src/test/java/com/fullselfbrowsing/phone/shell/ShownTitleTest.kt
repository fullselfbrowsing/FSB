package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.IndexEntry
import com.fullselfbrowsing.phone.vault.VaultKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import java.io.File

/** An imported login with no title still has a name on its row and in its confirm (B-IN-04). */
class ShownTitleTest {
    private fun entry(title: String, username: String = "ada", apps: List<String> = listOf("com.example.mail"),
        kind: VaultKind = VaultKind.Login) = IndexEntry(id = "1", apps = apps, kind = kind, title = title,
        username = username, group = "", groupId = "r", groupIds = listOf("r"), hidden = false)

    @Test fun anUntitledLoginFallsBackToItsAppThenItsUsernameThenUntitled() {
        val labels = mapOf("com.example.mail" to "Mail")
        assertEquals("Work mail", shownTitle(entry("Work mail"), labels))
        assertEquals("Mail", shownTitle(entry(""), labels))
        assertEquals("ada", shownTitle(entry(""), emptyMap()))
        assertEquals("ada", shownTitle(entry("", apps = emptyList()), labels))
        assertEquals(VaultCopy.UNTITLED, shownTitle(entry("", username = "", apps = emptyList()), labels))
        assertEquals(VaultCopy.CARD, shownTitle(entry("", kind = VaultKind.Card), labels))
        assertEquals("Delete saved credential for \"Mail\"? This cannot be undone.", VaultCopy.loginDeleteBody(shownTitle(entry(""), labels)))
    }

    @Test fun theRowTheConfirmAndThePromptsAllUseIt() {
        val cards = File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCards.kt").readText()
        assertEquals(5, Regex("shownTitle\\((entry|doomed), labels\\)").findAll(cards).count())
        assertFalse(cards.contains("ops.operate(prompt, entry.title"))
        assertFalse(cards.contains("doomed.title"))
    }
}
