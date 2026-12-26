package com.fullselfbrowsing.phone.project

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScreenCaptureTest {
    /** A live node: what the phone would hand out, counted so that a test sees what was read and let go. */
    private class Node(val name: String, val visible: Boolean = true, val children: List<Node?> = emptyList())

    private class Phone : ScreenCapture.Source<Node> {
        val held = ArrayList<Node>()
        var failAt = ""

        override fun childCount(node: Node): Int = node.children.size
        override fun child(node: Node, index: Int): Node? = node.children[index]?.also { held.add(it) }
        override fun read(node: Node, windowId: Int, windowType: Int): UiNode {
            check(node.name != failAt)
            return UiNode(windowId = windowId, windowType = windowType, text = node.name, visible = node.visible)
        }
        override fun release(node: Node) {
            assertTrue("${node.name} was let go twice", held.remove(node))
        }
    }

    private val phone = Phone()

    private fun read(root: Node): CapturedScreen = ScreenCapture(phone).read(root, windowId = 1, windowType = 1)
        .also { assertTrue("nodes were kept: ${phone.held.size}", phone.held.isEmpty()) }

    private fun lines(nodes: List<UiNode>): List<String> = nodes.flatMap { listOf("${it.index}:${it.text}") + lines(it.children) }

    private fun many(name: String, count: Int, visible: Boolean = true) = List(count) { Node("$name$it", visible) }

    private fun chain(depth: Int): Node {
        var node = Node("d$depth")
        for (at in depth - 1 downTo 0) node = Node("d$at", children = listOf(node))
        return node
    }

    /** A page as a browser hands it over: a few rows on screen, and a long table of which the rest is not. */
    private fun page(shown: Int, rest: Int) = Node("page", children = listOf(
        Node("above", visible = false, children = many("a", 40, visible = false)),
        Node("table", children = many("row", shown)),
        Node("below", visible = false, children = many("b", rest, visible = false)),
    ))

    @Test fun aScreenThatFitsIsReadWholeInItsOwnOrder() {
        val screen = read(Node("root", children = listOf(
            Node("off", visible = false, children = listOf(Node("off child", visible = false), Node("pinned"))),
            null,
            Node("on", children = listOf(Node("first"), Node("second", visible = false))),
        )))
        assertFalse(screen.cut)
        assertFalse(screen.nodes.single().partial)
        // The gap a missing child leaves stays in the indexes, which are the way back to the live node.
        assertEquals(listOf("0:root", "0:off", "0:off child", "1:pinned", "2:on", "0:first", "1:second"), lines(screen.nodes))
        // Up to the limit, and not one more.
        assertFalse(read(Node("root", children = many("b", MAX_SCREEN_NODES - 1, visible = false))).nodes.single().partial)
        assertTrue(read(Node("root", children = many("b", MAX_SCREEN_NODES, visible = false))).nodes.single().partial)
    }

    @Test fun aPageTooLongIsReadAsWhatIsOnScreen() {
        val screen = read(page(shown = 300, rest = 7_500))
        assertFalse("nothing on screen is missing", screen.cut)
        assertTrue(screen.nodes.single().partial)
        val lines = lines(screen.nodes)
        assertEquals(listOf("0:page", "1:table", "0:row0"), lines.take(3))
        assertEquals(2 + 300, lines.size)
        // The same screen reads the same again, so its refs hold.
        assertEquals(screen, read(page(shown = 300, rest = 7_500)))
    }

    /** The owner's S24, 2026-12-24: Chrome's box around a page is one screen tall, and off screen after one scroll. */
    @Test fun whatShowsInABoxThatIsOffScreenIsReadOnALongPage() {
        val table = Node("table", visible = false, children = many("above", 3_000, visible = false) +
            Node("body", visible = false, children = many("row", 60)) + many("below", 4_500, visible = false))
        val screen = read(Node("web view", children = listOf(Node("page box", visible = false, children = listOf(table)))))
        assertFalse(screen.cut)
        assertEquals(
            listOf("0:web view", "0:page box", "0:table", "3000:body", "0:row0"),
            lines(screen.nodes).take(5),
        )
        assertEquals(4 + 60, lines(screen.nodes).size)
    }

    @Test fun whatNamesACodeStaysSoThatItsDigitsAreMasked() {
        val screen = read(Node("page", children = listOf(
            Node("message", children = listOf(Node("Your verification code", visible = false), Node("482913"))),
            Node("rest", visible = false, children = many("b", 7_500, visible = false)),
        )))
        assertEquals(listOf("0:page", "0:message", "0:Your verification code", "1:482913"), lines(screen.nodes))
        val snapshot = Projector().project(Fixture(screen.nodes, "com.example.app", "Example", ".Main")).snapshot
        assertFalse(snapshot, snapshot.contains("482913"))
    }

    @Test fun moreOnScreenThanTheLimitIsCutAndSaysSo() {
        val screen = read(Node("root", children = many("row", MAX_SCREEN_NODES + 10)))
        assertTrue(screen.cut)
        assertTrue(screen.nodes.single().partial)
        assertEquals(MAX_SCREEN_NODES, lines(screen.nodes).size)
        assertFalse(read(Node("root", children = many("row", MAX_SCREEN_NODES - 1))).cut)
    }

    @Test fun lookingHasAnEndAndWhatShowsUnderVisibleNodesComesFirst() {
        val most = MAX_SCREEN_NODES * ScreenCapture.LOOKS
        assertFalse(read(Node("root", children = many("b", most - 1, visible = false))).cut)
        val endless = read(Node("root", children = listOf(
            Node("off", visible = false, children = many("b", most, visible = false)),
            Node("on", children = many("row", 50)),
        )))
        assertTrue("something may be missing", endless.cut)
        assertEquals(2 + 50, lines(endless.nodes).size)
    }

    @Test fun aTreeIsFollowedOnlySoDeep() {
        val whole = read(chain(ScreenCapture.MAX_DEPTH))
        assertFalse(whole.cut)
        assertEquals(ScreenCapture.MAX_DEPTH + 1, lines(whole.nodes).size)
        val deep = read(chain(ScreenCapture.MAX_DEPTH + 1))
        assertTrue(deep.cut)
        assertEquals(ScreenCapture.MAX_DEPTH + 1, lines(deep.nodes).size)
    }

    @Test fun everyNodeIsLetGoWhenAReadFails() {
        phone.failAt = "b7"
        val failed = runCatching { read(page(shown = 5, rest = 20)) }.exceptionOrNull()
        assertTrue("$failed", failed is IllegalStateException)
        assertTrue(phone.held.isEmpty())
    }
}
