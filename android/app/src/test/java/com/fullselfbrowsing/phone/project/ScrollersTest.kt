package com.fullselfbrowsing.phone.project

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** Review CR-01 of quick task 261216-0s3: which list a plain scroll moves. */
class ScrollersTest {
    private val page = Bounds(0, 300, 1080, 2200)

    private fun list(
        bounds: Bounds = page,
        forward: Boolean = true,
        backward: Boolean = false,
        horizontal: Boolean = false,
        id: String = "list",
        vararg children: UiNode,
    ) = UiNode(
        windowId = 1, className = "androidx.recyclerview.widget.RecyclerView", resourceId = id, bounds = bounds,
        scrollable = true, canScrollForward = forward, canScrollBackward = backward, horizontalOnly = horizontal,
        children = children.mapIndexed { i, child -> child.copy(index = i) },
    )

    private fun root(vararg children: UiNode) = UiNode(
        windowId = 1, className = "android.widget.FrameLayout", bounds = Bounds(0, 0, 1080, 2340),
        children = children.mapIndexed { i, child -> child.copy(index = i) },
    )

    private fun target(choice: ScrollChoice): ScrollChoice.Target {
        assertTrue(choice.toString(), choice is ScrollChoice.Target)
        return choice as ScrollChoice.Target
    }

    @Test
    fun aTabPagerAroundTheListIsNotWhatScrollsDown() {
        // WhatsApp's Chats, Updates and Calls: the pager is as large as the chat list it holds.
        val chats = list(id = "chats")
        val pager = list(id = "pager", horizontal = true, children = arrayOf(chats))
        val chosen = target(Scrollers.largest(root(pager), forward = true))
        assertEquals("chats", chosen.node.resourceId)
        assertEquals(listOf(0, 0), chosen.path)
    }

    @Test
    fun onEqualSizesTheInnerListWins() {
        val inner = list(id = "inner")
        val outer = list(id = "outer", children = arrayOf(inner))
        assertEquals("inner", target(Scrollers.largest(root(outer), forward = true)).node.resourceId)
    }

    @Test
    fun aListAtItsEndIsAtTheEdgeAndASmallCarouselDoesNotTakeOver() {
        // Review WR-10: once the feed is at the bottom, a small strip that can still move is not scrolled.
        val strip = list(Bounds(0, 400, 1080, 700), id = "strip", forward = true)
        val feed = list(id = "feed", forward = false, backward = true, children = arrayOf(strip))
        assertSame(ScrollChoice.AtEdge, Scrollers.largest(root(feed), forward = true))
        assertEquals("feed", target(Scrollers.largest(root(feed), forward = false)).node.resourceId)
    }

    @Test
    fun aNestedListOfAboutTheSameSizeMovesWhenTheOuterOneCannot() {
        val inner = list(Bounds(0, 400, 1080, 2200), id = "inner", forward = true)
        val outer = list(id = "outer", forward = false, backward = false, children = arrayOf(inner))
        assertEquals("inner", target(Scrollers.largest(root(outer), forward = true)).node.resourceId)
    }

    @Test
    fun aScreenWithNoListHasNoScroller() {
        val button = UiNode(windowId = 1, className = "android.widget.Button", clickable = true, bounds = Bounds(0, 0, 100, 100))
        assertSame(ScrollChoice.NoScroller, Scrollers.largest(root(button), forward = true))
        // Only a pager: a plain scroll has nothing to move up or down.
        assertSame(ScrollChoice.NoScroller, Scrollers.largest(root(list(horizontal = true)), forward = true))
        // An invisible list is not the one the person is looking at.
        assertSame(ScrollChoice.NoScroller, Scrollers.largest(root(list().copy(visible = false)), forward = true))
    }

    @Test
    fun aRefScrollsItsNearestListAndSkipsAPagerOnTheWay() {
        val row = UiNode(windowId = 1, className = "android.widget.TextView", text = "Row", bounds = Bounds(0, 500, 1080, 600))
        val chats = list(id = "chats", children = arrayOf(row))
        val pager = list(id = "pager", horizontal = true, children = arrayOf(chats))
        val tree = root(pager)
        val around = target(Scrollers.around(tree, listOf(0, 0, 0), forward = true)!!)
        assertEquals("chats", around.node.resourceId)
        assertSame(ScrollChoice.AtEdge, Scrollers.around(tree, listOf(0, 0, 0), forward = false))
        // Nothing around a node outside any list: the caller falls back to the list on screen.
        val loose = root(row)
        assertNull(Scrollers.around(loose, listOf(0), forward = true))
        assertNull(Scrollers.around(tree, listOf(0, 7), forward = true))
    }

    @Test
    fun orientationComesFromTheActionsTheCollectionAndThePagerClasses() {
        val down = android.R.id.accessibilityActionScrollDown
        val right = android.R.id.accessibilityActionScrollRight
        val pageRight = android.R.id.accessibilityActionPageRight
        assertFalse(WindowMapper.horizontalOnly("androidx.recyclerview.widget.RecyclerView", 1 to 5, listOf(down)))
        assertTrue(WindowMapper.horizontalOnly("android.view.View", null, listOf(right)))
        assertTrue(WindowMapper.horizontalOnly("androidx.viewpager2.widget.ViewPager2", null, listOf(pageRight)))
        // ViewPager2's inner page list: one row, several columns.
        assertTrue(WindowMapper.horizontalOnly("androidx.recyclerview.widget.RecyclerView", 1 to 3, emptyList()))
        assertFalse(WindowMapper.horizontalOnly("androidx.recyclerview.widget.RecyclerView", 40 to 1, emptyList()))
        assertFalse(WindowMapper.horizontalOnly("androidx.recyclerview.widget.RecyclerView", 1 to 1, emptyList()))
        assertTrue(WindowMapper.horizontalOnly("androidx.viewpager.widget.ViewPager", null, emptyList()))
        assertTrue(WindowMapper.horizontalOnly("android.widget.HorizontalScrollView", null, emptyList()))
        assertFalse(WindowMapper.horizontalOnly("android.widget.ScrollView", null, emptyList()))
    }

    @Test
    fun aListInsideAScreenSizedContainerIsWhatMoves() {
        // Quick task 261221-6gm: Samsung's settings put the list in a larger container that takes the scroll action
        // and stays where it is.
        val rows = list(Bounds(0, 400, 1080, 2200), id = "rows")
        val container = list(Bounds(0, 0, 1080, 2340), id = "container", children = arrayOf(rows))
        val chosen = target(Scrollers.largest(root(container), forward = true))
        assertEquals("rows", chosen.node.resourceId)
        assertEquals(listOf(0, 0), chosen.path)
        // Once the inner list is at its end the container is what is left, and a small strip never is.
        val ended = list(Bounds(0, 0, 1080, 2340), id = "container", children = arrayOf(rows.copy(canScrollForward = false)))
        assertEquals("container", target(Scrollers.largest(root(ended), forward = true)).node.resourceId)
        val strip = list(Bounds(0, 400, 1080, 700), id = "strip")
        val feed = list(id = "feed", children = arrayOf(strip))
        assertEquals("feed", target(Scrollers.largest(root(feed), forward = true)).node.resourceId)
    }

    @Test
    fun aListBesideTheChosenOneIsNotAskedToMove() {
        val left = list(Bounds(0, 300, 540, 2200), id = "left")
        val right = list(Bounds(540, 300, 1080, 2200), id = "right")
        val chosen = target(Scrollers.largest(root(left, right), forward = true))
        val chain = Scrollers.chain(root(left, right), chosen, forward = true, windowId = 7)!!
        assertEquals(listOf(chosen.node.resourceId), chain.map { it.target.node.resourceId })
        assertEquals(7, chain.single().target.windowId)
    }

    @Test
    fun theChainRunsFromTheInnerListOutAndTellsWhetherEachMoved() {
        fun rows(first: String, forward: Boolean = true) = list(
            Bounds(0, 400, 1080, 2200), id = "rows", forward = forward,
            children = arrayOf(UiNode(windowId = 1, className = "android.widget.TextView", text = first, bounds = Bounds(0, 400, 1080, 600))),
        )
        val strip = list(Bounds(0, 2200, 1080, 2300), id = "strip")
        fun screen(rows: UiNode) = root(list(Bounds(0, 0, 1080, 2340), id = "container", children = arrayOf(rows, strip)))
        val base = target(Scrollers.largest(screen(rows("Display")), forward = true))
        fun chain(tree: UiNode) = Scrollers.chain(tree, base, forward = true)
        val before = chain(screen(rows("Display")))!!
        assertEquals(listOf("rows", "container"), before.map { it.target.node.resourceId })
        assertTrue(before.all { it.canMove })
        assertEquals(before.map { it.print }, chain(screen(rows("Display")))!!.map { it.print })
        val after = chain(screen(rows("Battery", forward = false)))!!
        assertFalse(after.first().canMove)
        assertFalse(before.first().print == after.first().print)
        // The list that was chosen is gone, and so is the chain: what is left on the screen is not taken for it.
        assertNull(chain(root()))
        assertNull(chain(root(list(id = "another"))))
    }

    /** Quick task 261224-2y0: Chrome's box around a page is off screen after one scroll, and its rows still show. */
    @Test
    fun aListMovedWhenOnlyRowsInABoxOffScreenDid() {
        fun page(row: String) = root(list(children = arrayOf(
            UiNode(windowId = 1, visible = false, children = listOf(UiNode(windowId = 1, text = row))),
        )))
        val base = target(Scrollers.largest(page("Everest"), forward = true))
        fun print(row: String) = Scrollers.chain(page(row), base, forward = true)!!.single().print
        assertEquals(print("Everest"), print("Everest"))
        assertNotEquals(print("Everest"), print("K2"))
    }

    @Test
    fun aListIsFollowedWhenAHeaderLeavesTheScreenAboveIt() {
        // Traced on the S24 on 2026-12-21: Settings' app list went from child 5 of its container to another place after
        // one step, was lost, and the scroll answered "at the bottom" one page down.
        fun header(name: String) = UiNode(windowId = 1, className = "android.widget.TextView", text = name, bounds = Bounds(0, 100, 1080, 200))
        fun rows(top: Int) = list(Bounds(0, top, 1080, 2340), id = "apps")
        fun screen(vararg children: UiNode) = root(list(Bounds(0, 0, 1080, 2340), id = "container", children = arrayOf(*children)))
        val base = target(Scrollers.largest(screen(header("Apps"), header("Choose default apps"), rows(801)), forward = true))
        assertEquals(listOf(0, 2), base.path)
        val before = Scrollers.chain(screen(header("Apps"), header("Choose default apps"), rows(801)), base, forward = true)!!
        val scrolled = screen(rows(0))
        assertEquals(listOf(0, 0), Scrollers.follow(scrolled, base))
        val after = Scrollers.chain(scrolled, base, forward = true)!!
        assertEquals(listOf("apps", "container"), after.map { it.target.node.resourceId })
        assertEquals("the key is the list's, not its place's", before.map { it.key }, after.map { it.key })
        // Of two lists of one kind, side by side, it is the one that was there.
        val left = list(Bounds(0, 300, 540, 2200), id = "pane")
        val right = list(Bounds(540, 300, 1080, 2200), id = "pane")
        val pane = ScrollChoice.Target(1, listOf(2), right)
        assertEquals(listOf(1), Scrollers.follow(root(left, right), pane))
    }
}
