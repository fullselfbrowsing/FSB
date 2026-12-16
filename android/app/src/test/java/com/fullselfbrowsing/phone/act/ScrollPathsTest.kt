package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ScrollPathsTest {
    @Test
    fun aPositiveDeltaYScrollsDownLikeAWheel() {
        // Scrolling down shows what is below, so the finger moves up the screen.
        val down = ScrollPaths.wheel(540, 1500, 0, 700, 0, 0, 1080, 2340)!!
        assertEquals(DragPath(540, 1500, 540, 800), down)
        val up = ScrollPaths.wheel(540, 800, 0, -700, 0, 0, 1080, 2340)!!
        assertEquals(DragPath(540, 800, 540, 1500), up)
        val right = ScrollPaths.wheel(900, 1000, 400, 0, 0, 0, 1080, 2340)!!
        assertTrue(right.toX < right.fromX)
    }

    @Test
    fun bothEndsStayOnTheScreen() {
        val path = ScrollPaths.wheel(-50, 3000, 0, 5000, 0, 0, 1080, 2340)!!
        assertEquals(0, path.fromX)
        assertEquals(2339, path.fromY)
        assertEquals(0, path.toY)
        assertEquals(DragPath(540, 2339, 540, 0), ScrollPaths.wheel(540, 2339, 0, Int.MAX_VALUE, 0, 0, 1080, 2340))
    }

    @Test
    fun noMovementIsNeverSentAsATap() {
        assertNull(ScrollPaths.wheel(540, 1000, 0, 0, 0, 0, 1080, 2340))
        // Already at the top edge and asked to go further up the screen.
        assertNull(ScrollPaths.wheel(540, 0, 0, 300, 0, 0, 1080, 2340))
        assertNull(ScrollPaths.swipe(540, 10, 0, true, 0))
    }

    @Test
    fun aSwipeMovesTheFingerAgainstTheScroll() {
        val forward = ScrollPaths.swipe(540, 1200, 2000, forward = true, amount = 0)!!
        assertEquals(1200 + 600, forward.fromY)
        assertEquals(1200 - 600, forward.toY)
        val back = ScrollPaths.swipe(540, 1200, 2000, forward = false, amount = 0)!!
        assertTrue(back.toY > back.fromY)
        val measured = ScrollPaths.swipe(540, 1200, 2000, forward = true, amount = 400)!!
        assertEquals(400, measured.fromY - measured.toY)
        // A distance longer than the list is cut to nine tenths of it.
        val capped = ScrollPaths.swipe(540, 1200, 2000, forward = true, amount = 9000)!!
        assertEquals(1800, capped.fromY - capped.toY)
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
