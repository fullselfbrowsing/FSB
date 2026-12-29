package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.safety.TypedSecrets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What a snapshot says of the part of a list that is below the screen, and what it no longer prints (quick task
 * 261225-rqs). The boxes are those the emulator gave: in Chrome and under a ScrollView, what is below the screen keeps its
 * real top and takes the list's lower edge as its bottom, what is above keeps its real bottom, and what is beside the
 * screen keeps its real place.
 */
class ProjectorBelowTest {
    private val list = Bounds(0, 210, 1080, 2340)

    private fun shown(label: String, top: Int) = UiNode(
        windowId = 1, className = "android.view.View", text = label, clickable = true, webRole = "link",
        bounds = Bounds(28, top, 1052, top + 130),
    )

    /** A link below the list's lower edge, as Chrome hands it over. */
    private fun under(label: String, top: Int, pkg: String = "") = UiNode(
        windowId = 1, className = "android.view.View", text = label, clickable = true, webRole = "link", visible = false,
        bounds = Bounds(28, top, 1052, list.bottom), packageName = pkg,
    )

    private fun page(vararg children: UiNode, forward: Boolean = true, backward: Boolean = false) = UiNode(
        windowId = 1, className = "android.webkit.WebView", scrollable = true, canScrollForward = forward,
        canScrollBackward = backward, bounds = list, children = children.toList(),
    )

    private fun screen(vararg children: UiNode, window: Int = 1) = UiNode(
        windowId = window, className = "android.widget.FrameLayout", bounds = Bounds(0, 0, 1080, 2400),
        packageName = "com.android.chrome", children = children.toList(),
    )

    private fun fixture(vararg roots: UiNode, window: Int = 1) = Fixture(
        nodes = roots.toList(), packageName = "com.android.chrome", appLabel = "Chrome", activity = ".Main",
        viewport = "1080x2400", windowId = window,
    )

    private fun body(fixture: Fixture, projector: Projector = Projector()): String =
        projector.project(fixture).snapshot.removePrefix("<<untrusted-content>>").removeSuffix("<</untrusted-content>>")

    private fun line(out: String): String? = out.lineSequence().firstOrNull { it.startsWith("[...content continues below") }

    @Test
    fun aPageNamesTheControlsBelowTheScreenNearestFirst() {
        val out = body(
            fixture(
                screen(
                    page(
                        shown("Orders", 300),
                        shown("Profile", 500),
                        under("Gift cards", 4144),
                        under("Saved items", 4016),
                        under("Settings", 4276),
                        // Plain text below is not a control, and names nothing.
                        UiNode(windowId = 1, className = "android.widget.TextView", text = "Shortcuts", visible = false, bounds = Bounds(28, 3874, 1052, list.bottom)),
                    ),
                ),
            ),
        )
        assertEquals("[...content continues below -- scroll down to reach: \"Saved items\", \"Gift cards\", \"Settings\"]", line(out))
        assertFalse(out, out.contains("Shortcuts"))
        // No ref for what is not on screen: a ref is something to act on.
        assertFalse(out, Regex("`e\\d+: link \"(Saved items|Gift cards|Settings)\"").containsMatchIn(out))
        assertTrue(out, out.contains("| Scroll: scrollable | atTop |"))
    }

    @Test
    fun aRowBelowIsNamedByTheFirstTextInsideIt() {
        fun row(title: String, summary: String, top: Int) = UiNode(
            windowId = 1, className = "android.widget.LinearLayout", clickable = true, visible = false,
            bounds = Bounds(0, top, 1080, list.bottom),
            children = listOf(
                UiNode(windowId = 1, className = "android.widget.TextView", text = title, visible = false, bounds = Bounds(189, top + 54, 595, list.bottom)),
                UiNode(windowId = 1, className = "android.widget.TextView", text = summary, visible = false, bounds = Bounds(189, top + 125, 685, list.bottom)),
            ),
        )
        val scroller = UiNode(
            windowId = 1, className = "android.widget.ScrollView", scrollable = true, canScrollForward = true, bounds = list,
            children = listOf(shown("Battery", 300), row("Wallpaper & style", "Colors, themed icons", 2553), row("Accessibility", "Display, interaction", 2784)),
        )
        val out = body(fixture(screen(scroller)))
        assertEquals("[...content continues below -- scroll down to reach: \"Wallpaper & style\", \"Accessibility\"]", line(out))
    }

    @Test
    fun whatIsBesideOrAboveTheListIsNotBelowIt() {
        val out = body(
            fixture(
                screen(
                    page(
                        // A link moved off the screen for screen readers, a drawer that is slid out, the next cards of a
                        // carousel, and what was scrolled past.
                        UiNode(windowId = 1, className = "android.widget.TextView", text = "Skip to main content", clickable = true, visible = false, bounds = Bounds(-26223, 275, -25788, 336)),
                        UiNode(windowId = 1, className = "android.view.View", text = "Drawer orders", clickable = true, visible = false, bounds = Bounds(-351, 210, -2, 341)),
                        // A long drawer reaches below the screen as well, and no scroll of the list brings it in.
                        UiNode(windowId = 1, className = "android.view.View", text = "Drawer help", clickable = true, visible = false, bounds = Bounds(-351, 2600, -2, list.bottom)),
                        UiNode(windowId = 1, className = "android.widget.Button", text = "Chip 9", clickable = true, visible = false, bounds = Bounds(1596, 606, 1792, 750)),
                        UiNode(windowId = 1, className = "android.view.View", text = "Scrolled past", clickable = true, visible = false, bounds = Bounds(28, 210, 1052, 161)),
                        shown("Orders", 300),
                    ),
                ),
            ),
        )
        assertEquals(Projector.MORE_BELOW, line(out))
        for (name in listOf("Skip to main content", "Drawer orders", "Drawer help", "Chip 9", "Scrolled past")) assertFalse(name, out.contains(name))
    }

    @Test
    fun aListThatLoadsItsRowsSaysOnlyThatThereIsMore() {
        val out = body(fixture(screen(page(shown("Calendar", 300), shown("Camera", 500), backward = true))))
        assertEquals(Projector.MORE_BELOW, line(out))
        assertEquals(1, Regex("content continues below").findAll(out).count())
        // The extension's own words, so that an agent of both reads one marker.
        assertEquals("[...content continues below -- scroll down and observe]", Projector.MORE_BELOW)
    }

    @Test
    fun atTheEndOfAListAndWithoutOneNothingIsSaid() {
        val end = body(fixture(screen(page(shown("Privacy", 300), under("Stale", 2600), forward = false, backward = true))))
        assertTrue(end, end.contains("| Scroll: scrollable | atBottom |"))
        assertFalse(end, end.contains("continues below"))
        assertFalse(end, end.contains("Stale"))
        val still = body(fixture(screen(shown("Only link", 300))))
        assertTrue(still, still.contains("| Scroll: none |"))
        assertFalse(still, still.contains("continues below"))
    }

    @Test
    fun aNameAMaskHidIsLeftOut() {
        val secrets = TypedSecrets().apply { remember("hunter2-typed"); rememberVaultValue("vault-value-9") }
        val out = body(
            fixture(
                screen(
                    page(
                        shown("Orders", 300),
                        UiNode(windowId = 1, className = "android.widget.EditText", editable = true, password = true, hint = "Password", text = "s3cret-pass", visible = false, bounds = Bounds(28, 2500, 1052, list.bottom)),
                        under("Enter verification code", 2700),
                        under("482913", 2900),
                        under("hunter2-typed", 3100),
                        // A mask past the place where a name is cut hides the name as well.
                        under("The account this page is signed in to is vault-value-9", 3200),
                        under("Help", 3300),
                    ),
                ),
            ),
            Projector(secrets = secrets),
        )
        assertEquals("[...content continues below -- scroll down to reach: \"Help\"]", line(out))
        for (secret in listOf("s3cret-pass", "Password", "verification", "482913", "hunter2", "vault-value", "The account")) assertFalse(secret, out.contains(secret))
    }

    @Test
    fun aViewOfAnAppSetToOffIsNotNamed() {
        AppAccess.use(AppAccessStore(MemoryPrefs()).apply { setMode("com.example.off", AppAccess.Mode.Off) })
        try {
            val out = body(fixture(screen(page(shown("Orders", 300), under("Pay with Off", 2600, pkg = "com.example.off"), under("Help", 2800)))))
            assertEquals("[...content continues below -- scroll down to reach: \"Help\"]", line(out))
            assertFalse(out, out.contains("Pay with Off"))
        } finally {
            AppAccess.use(null)
        }
    }

    @Test
    fun theLineKeepsToItsLengthAndCountsTheRest() {
        val many = List(40) { under("Link number ${it + 1} with a fairly long name", 2600 + it * 130) }
        // The same link again, in other letters: two links of one name are one.
        val out = body(fixture(screen(page(shown("Orders", 300), *many.toTypedArray(), under("LINK NUMBER 1 WITH A FAIRLY LONG NAME", 9000)))))
        val found = line(out)!!
        assertTrue(found, found.length <= Projector.BELOW_CHARS)
        // A name is cut at 30 characters.
        assertTrue(found, found.startsWith("[...content continues below -- scroll down to reach: \"Link number 1 with a fairly...\", \"Link number 2 with a fairly...\", "))
        val listed = Regex("\"([^\"]*)\"").findAll(found).map { it.groupValues[1] }.toList()
        assertTrue(found, listed.all { it.length <= 30 })
        assertEquals(found, 5, listed.size)
        // What did not fit is counted, so the number of names and the count are all there is below.
        val more = Regex(", and (\\d+) more]$").find(found)!!.groupValues[1].toInt()
        assertEquals(found, 40, listed.size + more)
        // One more name would have passed the limit.
        assertTrue(found, found.length + "\"Link number 6 with a fairly...\", ".length > Projector.BELOW_CHARS)
    }

    @Test
    fun aNameCannotEndTheLineOrItsQuotes() {
        val out = body(fixture(screen(page(shown("Orders", 300), under("say \"hi\" `now`\nplease", 2600)))))
        assertEquals("[...content continues below -- scroll down to reach: \"say 'hi' 'now' please\"]", line(out))
    }

    @Test
    fun theLineFollowsTheLastLineOfItsList() {
        // Chrome's own bar comes after the page in the tree. The line belongs to the page, not to the bar.
        val bar = UiNode(windowId = 1, className = "android.widget.ImageButton", contentDescription = "Open the home page", clickable = true, bounds = Bounds(0, 2340, 160, 2400))
        val out = body(fixture(screen(page(shown("Orders", 300), shown("Profile", 500), under("Help", 2600)), bar)))
        val lines = out.lines()
        val at = lines.indexOfFirst { it.startsWith("[...content continues below") }
        assertTrue(out, lines[at - 1].contains("link \"Profile\""))
        assertTrue(out, lines[at + 1].contains("button \"Open the home page\""))
    }

    @Test
    fun aListInADialogKeepsItsLineInTheDialog() {
        val app = screen(shown("Behind the dialog", 300))
        val sheet = UiNode(
            windowId = 2, className = "android.widget.FrameLayout", bounds = Bounds(100, 600, 980, 1800), packageName = "com.android.chrome",
            children = listOf(
                UiNode(
                    windowId = 2, className = "android.widget.ListView", scrollable = true, canScrollForward = true, bounds = Bounds(100, 600, 980, 1800),
                    children = listOf(UiNode(windowId = 2, className = "android.widget.TextView", text = "English", clickable = true, bounds = Bounds(100, 600, 980, 760))),
                ),
            ),
        )
        val out = body(fixture(app, sheet, window = 2))
        val dialog = out.substringAfter("## Dialog").substringBefore("\n## ")
        assertTrue(out, dialog.contains(Projector.MORE_BELOW))
        assertFalse(out, out.substringAfter("## Main Content").contains("continues below"))
    }

    @Test
    fun whenTheCapCutsTheListTheLineStillStands() {
        fun buttons(count: Int) = List(count) { UiNode(windowId = 1, className = "android.widget.Button", text = "Item $it", clickable = true, bounds = Bounds(0, 300 + it * 10, 100, 310 + it * 10)) }
        // The list's own line and 149 of its buttons fit. The line follows the last of them, before the count of the rest.
        val cut = body(fixture(screen(page(*buttons(160).toTypedArray(), under("Help", 2600))))).lines().filter { it.isNotBlank() }
        assertTrue(cut[cut.size - 3], cut[cut.size - 3].contains("button \"Item 148\""))
        assertEquals("[...content continues below -- scroll down to reach: \"Help\"]", cut[cut.size - 2])
        assertEquals("[11 more elements not shown]", cut.last())
        // Nothing of the list fits: the line still says that the screen goes on.
        val none = body(fixture(screen(*buttons(150).toTypedArray(), page(shown("Orders", 2000), under("Help", 2600))))).lines().filter { it.isNotBlank() }
        assertEquals("[...content continues below -- scroll down to reach: \"Help\"]", none[none.size - 2])
        assertEquals("[2 more elements not shown]", none.last())
    }

    @Test
    fun aSectionWithNoLineIsNotPrinted() {
        val out = body(fixture(screen(shown("Only link", 300))))
        assertEquals(listOf("## Main Content"), out.lines().filter { it.startsWith("## ") })
        assertFalse(out, out.contains("(none)"))
        // The keyboard is in the header, once.
        assertEquals(1, Regex("Keyboard").findAll(out).count())
        assertTrue(out, out.contains("| Keyboard: hidden |"))
    }

    @Test
    fun aScreenWithNothingToListSaysSo() {
        val out = body(fixture(screen()))
        assertTrue(out, out.endsWith("\n## Main Content\n(none)\n"))
        assertEquals(1, out.lines().count { it.startsWith("## ") })
    }

    @Test
    fun aRowTheEdgeCutsIsNamedByItsOwnText() {
        fun row(top: Int, vararg texts: UiNode) = UiNode(
            windowId = 1, className = "android.widget.LinearLayout", clickable = true, bounds = Bounds(0, top, 1080, list.bottom), children = texts.toList(),
        )
        val scroller = UiNode(
            windowId = 1, className = "android.widget.ScrollView", scrollable = true, canScrollForward = true, bounds = list,
            children = listOf(
                shown("Sound & vibration", 2000),
                // A strip of the row shows. Its two texts begin below the edge.
                row(
                    2322,
                    UiNode(windowId = 1, className = "android.widget.TextView", text = "Display & touch", visible = false, bounds = Bounds(189, 2376, 553, list.bottom)),
                    UiNode(windowId = 1, className = "android.widget.TextView", text = "Dark theme, font size", visible = false, bounds = Bounds(189, 2447, 643, list.bottom)),
                ),
            ),
        )
        val out = body(fixture(screen(scroller)))
        assertTrue(out, Regex("`e\\d+: button \"Display & touch, Dark theme, font size\"`").containsMatchIn(out))
        assertFalse(out, Regex("`e\\d+: button`").containsMatchIn(out))
    }

    @Test
    fun textHiddenForAnotherReasonNamesNoRow() {
        // Not visible, in a whole box: something covers it or it is drawn clear. It is not what an edge cut off.
        val row = UiNode(
            windowId = 1, className = "android.widget.LinearLayout", clickable = true, bounds = Bounds(0, 400, 1080, 560),
            children = listOf(UiNode(windowId = 1, className = "android.widget.TextView", text = "Loading", visible = false, bounds = Bounds(40, 410, 900, 470))),
        )
        val out = body(fixture(screen(row)))
        assertTrue(out, Regex("`e\\d+: button`").containsMatchIn(out))
        assertFalse(out, out.contains("Loading"))
    }
}
