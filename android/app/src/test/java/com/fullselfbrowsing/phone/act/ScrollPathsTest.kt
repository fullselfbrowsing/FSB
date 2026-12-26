package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class ScrollPathsTest {
    // A 1080 x 2340 screen without its gesture edges: 56 px at the top and bottom, 32 px at the sides.
    private val safe = Area(32, 56, 1048, 2284)
    private val slop = 24
    private val minTravel = 2 * slop

    @Test
    fun aPositiveDeltaYScrollsDownLikeAWheel() {
        // Scrolling down shows what is below, so the finger moves up the screen.
        val down = ScrollPaths.wheel(540, 1500, 0, 700, safe, minTravel)!!
        assertEquals(DragPath(540, 1500, 540, 800), down)
        val up = ScrollPaths.wheel(540, 800, 0, -700, safe, minTravel)!!
        assertEquals(DragPath(540, 800, 540, 1500), up)
        val right = ScrollPaths.wheel(900, 1000, 400, 0, safe, minTravel)!!
        assertTrue(right.toX < right.fromX)
    }

    @Test
    fun bothEndsStayOffTheSystemGestureEdges() {
        // Review WR-04: a path from the bottom edge to the top edge is Home or Recents, not a scroll.
        val path = ScrollPaths.wheel(-50, 3000, 0, 5000, safe, minTravel)!!
        assertEquals(safe.left, path.fromX)
        assertEquals(safe.bottom - 1, path.fromY)
        assertEquals(safe.top, path.toY)
        val far = ScrollPaths.wheel(540, 2339, 0, Int.MAX_VALUE, safe, minTravel)!!
        assertTrue(far.fromY < 2340 - 50 && far.toY >= 56)
    }

    @Test
    fun aPathShorterThanTheSlopIsNeverSentBecauseItWouldBeATap() {
        // Review CR-02: a 5 px drag lifts as a click on whatever is under it.
        assertNull(ScrollPaths.wheel(540, 1000, 0, 0, safe, minTravel))
        assertNull(ScrollPaths.wheel(540, 1000, 0, 5, safe, minTravel))
        assertNull(ScrollPaths.wheel(540, 1000, 0, minTravel - 1, safe, minTravel))
        // Already at the top of the safe area and asked to go further up the screen: clamping leaves 3 px.
        assertNull(ScrollPaths.wheel(540, 59, 0, 300, safe, minTravel))
        val just = ScrollPaths.wheel(540, 1000, 0, minTravel, safe, minTravel)!!
        assertEquals(minTravel, just.fromY - just.toY)
        // An area too short for one swipe longer than the slop sends nothing.
        assertTrue(ScrollPaths.swipes(Area(0, 1000, 1080, 1040), true, 0, minTravel).paths.isEmpty())
    }

    @Test
    fun aDistanceWithNoSwipeIsOnePageForEachScreenHeightOfIt() {
        // Quick task 261221-5vr: a session FSB unlocked itself scrolls by the list's own action.
        assertEquals(1, ScrollPaths.pages(1, 2340))
        assertEquals(1, ScrollPaths.pages(2340, 2340))
        assertEquals(2, ScrollPaths.pages(2341, 2340))
        assertEquals(3, ScrollPaths.pages(7000, 2340))
        assertEquals(ScrollPaths.MAX_SWIPES, ScrollPaths.pages(Int.MAX_VALUE, 2340))
        assertEquals("a screen that says no height", 1, ScrollPaths.pages(5000, 0))
    }

    @Test
    fun aSwipeMovesTheFingerAgainstTheScrollAndAddsTheSlop() {
        val area = Area(0, 200, 1080, 2200)
        val forward = ScrollPaths.swipes(area, forward = true, amount = 0, minTravel = minTravel)
        assertEquals(1, forward.paths.size)
        // One page is three fifths of the list; the finger travels the slop further before the list moves.
        assertEquals(1200 + slop, forward.paths[0].fromY - forward.paths[0].toY)
        assertEquals(1200, forward.moved)
        val back = ScrollPaths.swipes(area, forward = false, amount = 0, minTravel = minTravel).paths.single()
        assertTrue(back.toY > back.fromY)
        val measured = ScrollPaths.swipes(area, forward = true, amount = 400, minTravel = minTravel)
        assertEquals(400 + slop, measured.paths.single().let { it.fromY - it.toY })
        assertEquals(400, measured.moved)
        // A tiny amount is one short swipe, never a tap.
        val tiny = ScrollPaths.swipes(area, forward = true, amount = 10, minTravel = minTravel).paths.single()
        assertTrue(tiny.travels(minTravel))
    }

    @Test
    fun aLongAmountIsSplitIntoSwipesAndSaysHowFarItWent() {
        // Review WR-03: one swipe covers at most nine tenths of the list, so 5000 px takes several.
        val area = Area(0, 200, 1080, 2200)
        val plan = ScrollPaths.swipes(area, forward = true, amount = 5000, minTravel = minTravel)
        assertTrue(plan.paths.size > 1)
        assertTrue(plan.paths.all { abs(it.fromY - it.toY) <= 1800 })
        assertTrue(plan.paths.all { it.fromY in area.top until area.bottom && it.toY in area.top..area.bottom })
        assertTrue(plan.moved >= 5000)
        // The swipe cap stops a very long amount, and the plan says how far that is.
        val capped = ScrollPaths.swipes(Area(0, 1000, 1080, 1200), forward = true, amount = 10_000, minTravel = minTravel)
        assertEquals(ScrollPaths.MAX_SWIPES, capped.paths.size)
        assertTrue(capped.moved < 10_000)
    }

    @Test
    fun anAreaIsCutToTheSafeArea() {
        assertEquals(Area(32, 56, 1048, 1000), Area(0, 0, 1080, 1000).inside(safe))
        assertNull(Area(0, 0, 1080, 40).inside(safe))
    }

    @Test
    fun aDragTakesHoldInsideTheElementAndOffTheSystemsEdges() {
        // Quick task 261221-6gm: `safe` is the screen without the strips where Android reads Back, Home and the shade.
        assertTrue(safe.holds(safe.left, safe.top))
        assertTrue(safe.holds(safe.right - 1, safe.bottom - 1))
        assertFalse(safe.holds(safe.left - 1, 1000))
        assertFalse(safe.holds(safe.right, 1000))
        assertFalse(safe.holds(500, safe.bottom))
        // An element clear of the edges is held by its middle.
        assertEquals(500 to 1000, ScrollPaths.grip(Area(400, 900, 600, 1100), safe))
        // One that starts on the edge is held inside it, further in than its own middle.
        val handle = Area(0, 900, 40, 1000)
        val (x, y) = ScrollPaths.grip(handle, safe)!!
        assertTrue("$x,$y", safe.holds(x, y) && handle.holds(x, y))
        assertNull(ScrollPaths.grip(Area(0, 900, safe.left, 1000), safe))
    }

    @Test
    fun theOverlayFlagReadsOnlyATrueValue() {
        val frame = { value: String -> """{"id":"1","type":"mcp:capture-screenshot","payload":{"include_fsb_overlays":$value}}""" }
        assertTrue(EnvelopeCodec.flag(frame("true"), "include_fsb_overlays"))
        assertTrue(EnvelopeCodec.flag(frame("\"true\""), "include_fsb_overlays"))
        assertFalse(EnvelopeCodec.flag(frame("false"), "include_fsb_overlays"))
        assertFalse(EnvelopeCodec.flag(frame("1"), "include_fsb_overlays"))
        assertFalse(EnvelopeCodec.flag("""{"id":"1","payload":{}}""", "include_fsb_overlays"))
        assertFalse(EnvelopeCodec.flag("not json", "include_fsb_overlays"))
    }
}
