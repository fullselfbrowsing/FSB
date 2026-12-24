package com.fullselfbrowsing.phone.project

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScreenCaptureTest {
    /** A live node: what the phone would hand out, counted so that a test sees what was read and let go. */
    private class Node(val name: String, val visible: Boolean = true, val children: List<Node?> = emptyList())

    private class Phone : ScreenCapture.Source<Node> {
        var reads = 0
        val held = ArrayList<Node>()

        override fun childCount(node: Node): Int = node.children.size
        override fun child(node: Node, index: Int): Node? = node.children[index]?.also { held.add(it) }
        override fun read(node: Node, windowId: Int, windowType: Int): UiNode {
            reads += 1
            return UiNode(windowId = windowId, windowType = windowType, text = node.name, visible = node.visible)
        }
        override fun release(node: Node) {
            assertTrue("${node.name} was let go twice", held.remove(node))
        }
    }

    private var time = 1_000L
    private val large = LargeWindows { time }
    private val phone = Phone()

    private fun read(vararg roots: Node): CapturedScreen {
        val capture = ScreenCapture(phone, large)
        roots.forEachIndexed { at, root -> capture.add(root, windowId = at + 1, windowType = 1) }
        return capture.finish().also { assertTrue("nodes were kept: ${phone.held.size}", phone.held.isEmpty()) }
    }

    private fun lines(nodes: List<UiNode>): List<String> = nodes.flatMap { listOf("${it.index}:${it.text}") + lines(it.children) }

    private fun many(name: String, count: Int, visible: Boolean = true) = List(count) { Node("$name$it", visible) }

    private fun chain(depth: Int, visible: Boolean = true): Node {
        var node = Node("d$depth", visible)
        for (at in depth - 1 downTo 0) node = Node("d$at", visible, listOf(node))
        return node
    }

    /** A page as a browser hands it over: a few rows on screen, and a long table of which the rest is not. */
    private fun page(shown: Int, rest: Int) = Node("page", children = listOf(
        Node("above", visible = false, children = many("a", 40, visible = false)),
        Node("table", children = many("row", shown)),
        Node("below", visible = false, children = many("b", rest, visible = false)),
    ))

    @Test fun aScreenThatFitsIsReadWholeInItsOwnOrder() {
        val root = Node("root", children = listOf(
            Node("off", visible = false, children = listOf(Node("off child", visible = false), Node("pinned"))),
            null,
            Node("on", children = listOf(Node("first"), Node("second", visible = false))),
        ))
        val screen = read(root)
        assertFalse(screen.cut)
        assertFalse(screen.nodes.single().partial)
        // The gap a missing child leaves stays in the indexes, which are the way back to the live node.
        assertEquals(listOf("0:root", "0:off", "0:off child", "1:pinned", "2:on", "0:first", "1:second"), lines(screen.nodes))
    }

    @Test fun aPageTooLongIsReadAsWhatIsOnScreen() {
        val screen = read(page(shown = 300, rest = 7_500))
        assertFalse("nothing on screen is missing", screen.cut)
        assertTrue(screen.nodes.single().partial)
        val read = lines(screen.nodes)
        assertEquals(1 + 3 + 300, read.size)
        assertTrue("2:below" in read)
        assertFalse(read.any { it.endsWith(":a0") || it.endsWith(":b0") })
        // The same screen reads the same again, so its refs hold.
        time += LargeWindows.HOLD_MS
        assertEquals(screen, read(page(shown = 300, rest = 7_500)))
    }

    @Test fun whatWasTooLongIsNotTriedAgainForAWhile() {
        val long = page(shown = 300, rest = 7_500)
        read(long)
        assertEquals(MAX_SCREEN_NODES, phone.reads)
        phone.reads = 0
        time += LargeWindows.HOLD_MS - 1
        read(long)
        assertEquals(304, phone.reads)
        phone.reads = 0
        time += 1
        // Now a short page in that window is read whole again.
        assertEquals(1 + 3 + 40 + 300 + 5, lines(read(page(shown = 300, rest = 5)).nodes).size)
    }

    @Test fun moreOnScreenThanTheLimitIsCutAndSaysSo() {
        val screen = read(Node("root", children = many("row", MAX_SCREEN_NODES + 10)))
        assertTrue(screen.cut)
        assertEquals(MAX_SCREEN_NODES, lines(screen.nodes).size)
        assertFalse(read(Node("root", children = many("row", MAX_SCREEN_NODES - 1))).cut)
        // A window there was no room left for at all is missing too.
        val two = read(Node("root", children = many("row", MAX_SCREEN_NODES - 1)), Node("dialog"))
        assertTrue(two.cut)
        assertEquals(1, two.nodes.size)
    }

    @Test fun whatIsOnScreenIsReadHoweverMuchIsBesideIt() {
        // A long flat page, scrolled down: everything before the first row that shows is not on screen.
        val flat = Node("page", children = many("above", 6_000, visible = false) + many("row", 50) + many("below", 900, visible = false))
        val screen = read(flat)
        assertFalse(screen.cut)
        assertEquals(50, lines(screen.nodes).count { it.contains(":row") })
        // Looking has an end too, and then the screen says that something may be missing.
        val endless = read(Node("page", children = many("above", MAX_SCREEN_NODES * 2, visible = false) + many("row", 50)))
        assertTrue(endless.cut)
        assertTrue(endless.nodes.single().partial)
    }

    @Test fun aTreeIsFollowedOnlySoDeep() {
        val whole = read(chain(128))
        assertFalse(whole.cut)
        assertEquals(129, lines(whole.nodes).size)
        val deep = read(chain(129))
        assertTrue(deep.cut)
        assertEquals(129, lines(deep.nodes).size)
    }

    @Test fun somethingShownUnderAPartLeftOutCountsAsCut() {
        val long = Node("page", children = listOf(
            Node("holder", visible = false, children = listOf(Node("banner")) + many("b", 7_500, visible = false)),
        ))
        assertTrue(read(long).cut)
        // Also while the window is known to be too long and that part is not looked at.
        phone.reads = 0
        assertTrue(read(long).cut)
        assertEquals(2, phone.reads)
    }

    @Test fun aLongPageLeavesRoomForTheWindowsBesideIt() {
        val screen = read(page(shown = 300, rest = 7_500), Node("dialog", children = listOf(
            Node("off", visible = false, children = listOf(Node("off child", visible = false))),
        )))
        assertFalse(screen.cut)
        assertEquals(listOf("0:dialog", "0:off", "0:off child"), lines(listOf(screen.nodes[1])))
    }
}
