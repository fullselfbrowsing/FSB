package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.shell.SettingsRoute.Agent
import com.fullselfbrowsing.phone.shell.SettingsRoute.Home
import com.fullselfbrowsing.phone.shell.SettingsRoute.Legal
import com.fullselfbrowsing.phone.shell.SettingsRoute.LicenceText
import com.fullselfbrowsing.phone.shell.SettingsRoute.Licences
import com.fullselfbrowsing.phone.shell.SettingsRoute.PriceAs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Settings host (D-29, D-15): it drops the saved state of every page that leaves the stack, routes each route to its
 * page with no fallback, holds the fast ping for the home and Nearby terminal only, and reads no secret. ControlPanel
 * keeps the stack and the holder above the player and the Unpair effect, with no Save bar and no draft (D-28).
 */
class SettingsHostTest {
    @Test fun settleDropsOnlyThePagesThatLeft() {
        val removed = ArrayList<String>()
        val next = listOf(Home, Agent)
        val settled = settleStack(listOf(Home, Agent, PriceAs), next) { removed += it }
        assertEquals(listOf("PriceAs"), removed)
        assertEquals(next, settled)

        removed.clear()
        val home = SettingsStack.home()
        assertEquals(home, settleStack(listOf(Home, Legal, Licences, LicenceText("OkHttp")), home) { removed += it })
        assertEquals(listOf("Legal", "Licences", "LicenceText:OkHttp"), removed)

        // A push removes nothing: the page under the new one keeps its place.
        removed.clear()
        assertEquals(listOf(Home, Agent, PriceAs), settleStack(next, listOf(Home, Agent, PriceAs)) { removed += it })
        assertEquals(emptyList<String>(), removed)

        assertTrue(host.contains("settleStack(stack, next) { removeState(it) }"))
    }

    @Test fun everyRouteHasItsPage() {
        val pages = host.substringAfter("pages.SaveableStateProvider(top.key) {")
        assertTrue(pages != host)
        for (page in listOf("SettingsTab(", "TerminalPage(", "AppearancePage(", "LanguagePage(", "AgentPage(", "PriceAsPage(",
            "ReplayPage(", "PrivacyPage(", "DeveloperPage(", "HelpPage(", "LegalPage(", "LicencesPage(", "LicenceTextPage(")) {
            assertEquals(page, 1, Regex("(?<![A-Za-z])" + Regex.escape(page)).findAll(pages).count())
        }
        // Exhaustive over the sealed routes: a new route fails to compile rather than falling to some page.
        assertFalse(pages.contains("else ->"))
        assertTrue(pages.contains("is SettingsRoute.LicenceText -> LicenceTextPage(status, scroll, back, top.entry)"))
        // Each page's scroll is its own, kept under its key.
        assertTrue(pages.contains("val scroll = rememberScrollState()"))
        // Back pops one page, and leaves the home to the panel's own handlers.
        assertTrue(host.contains("BackHandler(stack.size > 1) { back() }"))
        // After an Unpair on Nearby terminal the stack returns to the home.
        assertTrue(host.contains("serviceOn, bound) { go(SettingsStack.home()) }"))
    }

    @Test fun theFastPingIsHeldForTheHomeAndTheTerminalOnly() {
        assertTrue(host.contains("if (top == SettingsRoute.Home || top == SettingsRoute.Terminal) WatchRoundTrip()"))
        assertEquals(1, Regex(Regex.escape("WatchRoundTrip()")).findAll(code(host)).count())
        // No page holds one of its own.
        for (page in listOf("SettingsTab.kt", "SettingsPages.kt", "AgentPages.kt", "PriceAsPage.kt", "PrivacyPages.kt",
            "HelpPage.kt", "LicencePages.kt")) {
            assertFalse(page, code(repoFile("$shell/$page")).contains("WatchRoundTrip()"))
        }
    }

    @Test fun theHostReadsNoSecret() {
        val read = "TokenStore(context.filesDir).let { it.readDial() to it.readDeviceId() }"
        assertEquals(1, Regex(Regex.escape(read)).findAll(host).count())
        val at = host.indexOf(read)
        assertTrue("the binding is read inside withContext(Dispatchers.IO)", blocks(host, "withContext(Dispatchers.IO) {").any { at in it })
        for (never in listOf("readSecret", "readFingerprint", "readExpiresAt")) assertFalse(never, host.contains(never))
    }

    @Test fun thePanelHoldsTheStackAboveThePlayer() {
        val panel = repoFile("$shell/ControlPanel.kt")
        val player = panel.indexOf("RecordingPlayer(open)")
        // The Unpair effect sends the stack home, so the stack is declared before it (Phase 12 D-02).
        val unpaired = panel.indexOf("LaunchedEffect(unpairs)")
        assertTrue(player > 0 && unpaired > 0)
        for (held in listOf("rememberSaveable(stateSaver = SettingsStack.Saver)", "rememberSaveableStateHolder()")) {
            val at = panel.indexOf(held)
            assertTrue(held, at in 0 until minOf(player, unpaired))
        }
        assertTrue(panel.contains("else if (tab == \"Settings\") SettingsHost("))
        assertTrue(panel.contains("if (name == \"Settings\" && tab == \"Settings\") settings = settingsPages.settle(settings, SettingsStack.home())"))
        for (gone in listOf("savedSettings", "draft", "helping", "guided", "ShellCopy.UNSAVED", "ShellCopy.DISCARD", "ShellCopy.SAVED",
            "ShellCopy.SAVE", "HelpScreen(")) {
            assertFalse(gone, panel.contains(gone))
        }
    }

    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val host by lazy { repoFile("$shell/SettingsHost.kt") }

    /** [source] without its comments, so a KDoc that names a call is not taken for the call. */
    private fun code(source: String): String =
        source.replace(Regex("/\\*[\\s\\S]*?\\*/"), "").lines().joinToString("\n") { it.substringBefore("//") }

    /** The ranges of the brace blocks that each [opener], which ends in `{`, starts. */
    private fun blocks(source: String, opener: String): List<IntRange> {
        val found = ArrayList<IntRange>()
        var from = 0
        while (true) {
            val at = source.indexOf(opener, from)
            if (at < 0) break
            val open = at + opener.length - 1
            var depth = 0
            var end = open
            while (end < source.length) {
                if (source[end] == '{') depth++
                if (source[end] == '}' && --depth == 0) break
                end++
            }
            found += open..end
            from = open + 1
        }
        return found
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
