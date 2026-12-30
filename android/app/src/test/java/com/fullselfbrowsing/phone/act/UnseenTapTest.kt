package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.Element
import com.fullselfbrowsing.phone.project.Fixture
import com.fullselfbrowsing.phone.project.MAX_SCREEN_NODES
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.toHandle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A tap at a point where FSB lists nothing. Android leaves a protected control out of the tree FSB reads, so the screen
 * reads the same whatever the tap did, and only a picture shows the control.
 *
 * The page is Developer options on a Galaxy S24 with Android 17, as FSB listed it for an agent that was asked to turn
 * Wireless debugging off. "Stay awake" (from y 343), "USB debugging" (from y 1833) and "Wireless debugging" (from y 2016)
 * stood on that screen and in no list.
 */
class UnseenTapTest {
    /** The page, and what FSB reads once a touch was sent: the same page, another, or null for one it may not read. */
    private class Rig(private val after: Fixture? = PAGE, before: Fixture? = PAGE) {
        val sink = RecordingSink()
        private val refs = RefTable()
        private val projector = Projector(refs)
        private val shown: () -> Fixture? = { if (sink.total() == 0) before else after }
        val executor = ActionExecutor(
            supervisor = SafetySupervisor(), sink = sink, refs = refs, badge = OverlayBadge(), sdk = 36,
            tree = { shown()?.let { projector.project(it).snapshot }.orEmpty() },
            elements = { shown()?.let { projector.collect(it, MAX_SCREEN_NODES).elements }.orEmpty() },
        )

        fun send(tool: String, params: String): ActionResult = executor.execute(
            """{"id":"1","type":"mcp:execute-action","payload":{"tool":"$tool","params":$params}}""",
        )

        fun tap(x: Int, y: Int, tool: String = "cdpClickAt"): ActionResult = send(tool, """{"x":$x,"y":$y}""")
    }

    private fun note(result: ActionResult): Any? = result.toHandle(changes = true).payload["note"]

    @Test
    fun aTapWhereFsbListsNothingSaysSo() {
        for (tool in listOf("cdpClickAt", "cdpDoubleClickAt", "cdpClickAndHold")) {
            val rig = Rig()
            val result = rig.tap(940, 2060, tool)
            assertTrue(tool, result.success)
            assertFalse(tool, result.hadEffect)
            assertEquals("$tool was sent", 1, rig.sink.strokes.size)
            assertEquals(tool, ResultWords.UNSEEN, note(result))
        }
    }

    @Test
    fun theListsThatHoldTheRowsAreNotWhatStandsThere() {
        // Both lists cover the point the agent tapped, and nothing else FSB listed did.
        fun covers(line: Element) = with(line.bounds) { 940 in left until right && 2060 in top until bottom }
        val there = Projector().collect(PAGE, MAX_SCREEN_NODES).elements.filter(::covers)
        assertEquals(listOf("list", "list"), there.map { it.role })
        assertFalse(there.any { it.standsAt(940, 2060) })
    }

    @Test
    fun theNoteEndsWhereARowOrAHeadingBegins() {
        for ((y, unseen) in listOf(342 to false, 343 to true, 547 to true, 548 to false, 1832 to false, 1833 to true, 2196 to true, 2197 to false)) {
            assertEquals("y $y", if (unseen) ResultWords.UNSEEN else null, note(Rig().tap(540, y)))
        }
    }

    @Test
    fun aTapOnWhatFsbListsDoesNot() {
        for ((name, at) in mapOf("a row" to (500 to 2250), "a switch" to (960 to 1150), "a heading" to (100 to 1770), "a button" to (60 to 150))) {
            val result = Rig().tap(at.first, at.second)
            assertTrue(name, result.success)
            assertFalse(name, result.hadEffect)
            assertNull(name, note(result))
        }
    }

    @Test
    fun aTapThatChangedTheScreenDoesNot() {
        val result = Rig(after = page(updates = false)).tap(940, 2060)
        assertTrue(result.hadEffect)
        assertNull(note(result))
    }

    @Test
    fun aTapThatWasNotSentDoesNot() {
        val rig = Rig()
        rig.sink.performedOk = false
        val result = rig.tap(940, 2060)
        assertEquals("not-ready", result.errorCode)
        assertNull(note(result))
    }

    @Test
    fun aDragAndAScrollDoNot() {
        for ((tool, params) in listOf(
            "cdpDrag" to """{"startX":940,"startY":2060,"endX":940,"endY":1900}""",
            "cdpScrollAt" to """{"x":940,"y":2060,"deltaY":300}""",
            "scroll" to """{"direction":"down"}""",
        )) {
            val result = Rig().send(tool, params)
            assertTrue(tool, result.success)
            assertNull(tool, note(result))
        }
    }

    @Test
    fun aScreenFsbMayNotReadDoesNot() {
        // The tap opened an app that is set to Off, or the screen could not be read to begin with: nothing is known of it.
        assertNull(note(Rig(after = null).tap(940, 2060)))
        assertNull(note(Rig(after = null, before = null).tap(940, 2060)))
    }

    @Test
    fun aScreenWithNothingToListIsOneFsbSeesNothingOn() {
        // An app can protect a whole page, such as its sign-in, and FSB then reads a window with nothing in it.
        val blank = PAGE.copy(nodes = listOf(PAGE.nodes.single().copy(children = emptyList())))
        assertEquals(emptyList<Element>(), Projector().collect(blank, MAX_SCREEN_NODES).elements)
        assertEquals(ResultWords.UNSEEN, note(Rig(after = blank, before = blank).tap(540, 1200)))
    }

    private companion object {
        private const val APP = "com.android.settings"

        private fun node(kind: String, box: Bounds, vararg children: UiNode) = UiNode(
            windowId = 1, className = "android.$kind", packageName = APP, bounds = box, children = children.toList(),
        )

        private fun text(words: String, top: Int, bottom: Int) = node("widget.TextView", Bounds(28, top, 860, bottom)).copy(text = words)

        /** A row, which FSB names by its title and its summary. */
        private fun row(title: String, top: Int, bottom: Int, summary: String? = null, switch: UiNode? = null): UiNode {
            val middle = (top + bottom) / 2
            val texts = listOfNotNull(text(title, top, middle), summary?.let { text(it, middle, bottom) })
            return node("widget.LinearLayout", Bounds(28, top, 1052, bottom), *texts.toTypedArray(), *listOfNotNull(switch).toTypedArray())
                .copy(clickable = true)
        }

        private fun list(id: String, vararg children: UiNode) = node("widget.ScrollView", Bounds(0, 0, 1080, 2340), *children)
            .copy(resourceId = "$APP:id/$id", scrollable = true, canScrollForward = true, canScrollBackward = true)

        fun page(updates: Boolean = true): Fixture {
            val switch = node("widget.Switch", Bounds(900, 1121, 1052, 1177)).copy(clickable = true, checkable = true, checked = updates)
            val rows = arrayOf(
                row("Bug report", 14, 160),
                row("Desktop backup password", 160, 343, "Desktop full backups aren't currently protected"),
                // "Stay awake" stands here.
                row("Running services", 548, 730, "View and control currently running services"),
                row("WebView implementation", 730, 912, "Android System WebView"),
                row("WebView DevTools", 912, 1058),
                row("Auto update system", 1058, 1240, "Apply updates when the phone restarts.", switch),
                row("Demo mode", 1240, 1386),
                row("Quick settings developer tiles", 1386, 1532),
                row("Grammatical gender", 1532, 1714, "Set how you prefer to be addressed"),
                text("Debugging", 1714, 1833).copy(heading = true),
                // "USB debugging" and "Wireless debugging" stand here.
                row("Revoke adb debugging authorizations", 2197, 2340),
            )
            val up = node("widget.ImageButton", Bounds(0, 108, 147, 255)).copy(contentDescription = "Navigate up", clickable = true)
            val root = node("widget.FrameLayout", Bounds(0, 0, 1080, 2340), list("content_frame", list("recycler_view", *rows)), up)
            return Fixture(listOf(root), APP, "Settings", ".DevelopmentSettings", viewport = "1080x2340", windowId = 1)
        }

        val PAGE = page()
    }
}
