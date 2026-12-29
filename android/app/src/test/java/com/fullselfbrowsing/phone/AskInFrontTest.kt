package com.fullselfbrowsing.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Review WR-04 of quick task 261216-600: an app set to Ask is not named until the owner grants it (binding
 * answer 6). list_tabs blanks its window, and memory search and site guides never default to an app in front that
 * is not Auto.
 */
class AskInFrontTest {
    @Test
    fun anAskWindowIsListedWithoutItsNameAndNeverActive() {
        var read = 0
        val asked = tabRow(7, "com.example.ask", active = true, asked = true) { read += 1; "Ask app" }
        assertEquals(mapOf("id" to 7, "tabId" to 7, "package" to "", "title" to "", "url" to "", "active" to false), asked)
        assertEquals(0, read)
        assertFalse(asked.values.any { it.toString().contains("com.example.ask") })
        val named = tabRow(8, "com.example.mail", active = true, asked = false) { read += 1; "Mail" }
        assertEquals(
            mapOf("id" to 8, "tabId" to 8, "package" to "com.example.mail", "title" to "Mail", "url" to "app://com.example.mail", "active" to true),
            named,
        )
        assertEquals(1, read)
    }

    @Test
    fun theServiceBlanksAskTabsAndKeepsTheFrontAppOutOfDefaults() {
        val service = service()
        val list = service.substringAfter("private fun listAppWindows(): HandleResult {").substringBefore("\n    }\n")
        assertTrue(list.contains("tabRow(window.id, window.pkg, window.active, AppAccess.answer(window.pkg) == AppAccess.APP_ASK)"))
        val observation = service.substringAfter("private fun dispatchObservation(raw: String): HandleResult? {")
            .substringBefore("\n    }\n")
        assertTrue(observation.contains("val front = pkg.takeIf { answer == null }"))
        assertTrue(observation.contains("val requested = domain ?: front"))
        assertTrue(observation.contains("prefer = front)"))
        assertFalse(observation.contains("prefer = pkg"))
        assertFalse(observation.contains("domain ?: pkg"))
    }

    private fun service(): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
    }
}
