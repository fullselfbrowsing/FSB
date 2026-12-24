package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.Modifier

/**
 * Help as a Settings page (13-11, D-25 and Help's share of D-26): its rows in the design's order, each outside page
 * opened from one place across Help and Legal, Guided setup on the panel's guide, Discord shown but inert, and none of
 * the old screen's tiles, buttons or Back row.
 */
class HelpPageTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val help by lazy { repoFile("$shell/HelpPage.kt") }

    @Test
    fun eachLinkOpensFromOnePlace() {
        val links = HelpLinks::class.java.declaredFields.filter { Modifier.isStatic(it.modifiers) && it.type == String::class.java }
            .map { it.name }
        assertEquals(19, links.size)
        val privacy = repoFile("$shell/PrivacyPages.kt")
        val legal = blocks(privacy, "internal fun LegalPage(status: String, scroll: ScrollState, back: () -> Unit, licences: () -> Unit) {")
            .single().let { privacy.substring(it.first, it.last + 1) }
        val pages = help + legal + repoFile("$shell/UpdatesPage.kt")
        for (name in links) {
            assertEquals(name, 1, Regex("HelpLinks\\.$name\\b").findAll(pages).count())
        }
        // The two policies are on Legal now and the release notes on Updates; Help has the sixteen others, each in a row of its own.
        assertFalse(help.contains("HelpLinks.PRIVACY"))
        assertFalse(help.contains("HelpLinks.LEGAL"))
        assertFalse(help.contains("HelpLinks.UPDATES"))
        assertEquals(16, help.lines().count { it.contains("HelpLinks.") })
        // Each is opened only through the guarded openLink, never started here.
        assertEquals(16, Regex("""openLink\(context, HelpLinks\.[A-Z_]+\)""").findAll(help).count())
        assertFalse(help.contains("startActivity("))
    }

    @Test
    fun guidedSetupCallsGuide() {
        assertEquals(1, Regex("onClick = guide\\b").findAll(help).count())
        val row = call(help, Regex("""\w+\(HelpCopy\.SETUP\b"""))
        assertTrue(row, row.startsWith("SettingsRow(HelpCopy.SETUP, icon = R.drawable.ic_route, note = HelpCopy.SETUP_CAPTION"))
        assertTrue(row, row.contains("onClick = guide"))
        // An in-app row: no external-link icon, so not an OutsideRow.
        assertFalse(row, row.contains("OutsideRow") || row.contains("ic_external"))
        assertFalse(help.contains("ic_external"))
    }

    @Test
    fun discordIsShownButOpensNothing() {
        val row = call(help, Regex("""\w+\(HelpCopy\.DISCORD\b"""))
        assertTrue(row, row.startsWith("SettingsRow(HelpCopy.DISCORD, icon = R.drawable.ic_discord"))
        assertTrue(row, row.contains("note = HelpCopy.DISCORD_CAPTION"))
        assertTrue(row, row.contains("enabled = false"))
        assertTrue(row, row.contains("onClick = null"))
        assertFalse(help.contains("discord.g"))
        assertFalse(help.contains("HelpLinks.DISCORD"))
    }

    @Test
    fun theOldTilesAreGone() {
        for (gone in listOf("Tile(", "TextButton", "HelpCopy.BACK", "ic_back", "ic_shield_half", "AlertDialog", "ripple(",
            "HelpCopy.PRIVACY", "IconButton", "Surface(")) {
            assertFalse(gone, help.contains(gone))
        }
        // All posts is a row of the Blog card now, not a button beside its heading.
        val allPosts = call(help, Regex("""\w+\(HelpCopy\.ALL_POSTS\b"""))
        assertTrue(allPosts, allPosts.startsWith("OutsideRow(HelpCopy.ALL_POSTS, icon = R.drawable.ic_st_newspaper)"))
    }

    @Test
    fun theSectionsAreInOrder() {
        val order = listOf("HelpCopy.START", "HelpCopy.PROJECT", "HelpCopy.RESEARCH", "HelpCopy.BLOG", "HelpCopy.COMMUNITY")
            .map { word -> Regex(Regex.escape(word) + "\\b").find(help)?.range?.first ?: -1 }
        assertTrue("$order", order.all { it >= 0 })
        assertEquals(order.sorted(), order)
        // Each group heading once, Research's 2 above its note, and every card's rows divided 56 to 16.
        for (heading in listOf("PROJECT", "BLOG", "COMMUNITY")) {
            assertEquals(heading, 1, help.split("GroupHeading(HelpCopy.$heading)").size - 1)
        }
        assertEquals(1, help.split("GroupHeading(HelpCopy.RESEARCH, bottom = 2.dp)").size - 1)
        assertTrue(help.contains("Text(HelpCopy.RESEARCH_BODY, Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp)"))
        assertEquals(13, help.split("CardDivider(listDivider)").size - 1)
        assertTrue(help.contains("val listDivider = SettingsSizes.DIVIDER_ICON_START"))
        assertFalse(help.contains("CardDivider()"))
        // The rows' order inside the cards, as Help.html draws them.
        val rows = listOf("START", "SETUP", "SUPPORT", "SOURCE", "ISSUES", "RELEASES", "STATS", "LICENSE", "LATTICE", "CONCIERGE",
            "PHANTOM_STREAM", "PROMETHEUS", "POST_RESEARCH", "POST_WEBWRIGHT", "POST_GROK", "ALL_POSTS", "X", "DISCORD")
            .map { name -> Regex("""Row\(HelpCopy\.$name\b""").find(help)?.range?.first ?: -1 }
        assertTrue("$rows", rows.all { it >= 0 })
        assertEquals(rows.sorted(), rows)
    }

    @Test
    fun thePageIsDrawnThroughTheSettingsParts() {
        assertTrue(help.contains(
            "internal fun HelpPage(status: String, scroll: ScrollState, back: () -> Unit, guide: () -> Unit)"))
        assertTrue(help.contains("SettingsPage(status, HelpCopy.TITLE, back, scroll) {"))
        // The Prometheus mark is the existing two-weight letters, hidden from TalkBack, its name beside it.
        assertTrue(help.contains("Text(wordmark(\"P\", \"M\"), Modifier.clearAndSetSemantics { }"))
        assertTrue(help.contains("family = wordmarkFonts()"))
        // PhantomStream has its own drawing in each theme, untinted.
        assertTrue(help.contains("if (dark) R.drawable.ic_phantomstream else R.drawable.ic_phantomstream_light"))
        assertTrue(help.contains("tint = Color.Unspecified"))
        // No word is typed into the page: every one comes from HelpCopy.
        assertFalse(Regex("""Text\("[A-Za-z]""").containsMatchIn(help))
        assertFalse(help.contains("stringResource("))
    }

    /** The call [start] finds, from its name to its closing parenthesis, as SettingsCopyTest reads one. */
    private fun call(source: String, start: Regex): String {
        val at = start.find(source)?.range?.first ?: error("no ${start.pattern}")
        var depth = 0
        var end = source.indexOf('(', at)
        while (end < source.length) {
            if (source[end] == '(') depth++
            if (source[end] == ')' && --depth == 0) break
            end++
        }
        assertTrue("${start.pattern} is closed", end < source.length)
        return source.substring(at, end + 1)
    }

    /** The ranges of the brace blocks that each [opener], which ends in `{`, starts, as LicencesTest finds them. */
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
