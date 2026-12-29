package com.fullselfbrowsing.phone.session

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The line and the tab against the owner's design (quick task 261222-me6), and on the screens it does not draw. */
class LockFrameTest {
    private fun page(name: String) =
        File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"), "android/design/locked/html/$name.html").readText()

    @Test
    fun bothPagesOutlinesAreTheDesignsToTheLetter() {
        for ((name, tab) in mapOf("TouchToLock" to LockFrame.TAB, "PrivacyScreen" to LockFrame.TAB_SHORT)) {
            val frame = LockFrame(384f, 832f, tab = tab)
            assertTrue(name, page(name).contains("<path d=\"${frame.fill}\" fill=\"#000000\"/>"))
            assertTrue(name, page(name).contains("<path d=\"${frame.line}\" stroke=\"#ffa43a\" stroke-width=\"2.5\""))
            // The tab's words are placed in a box from its corner, which the page writes on its own.
            val high = if (tab == LockFrame.TAB) 58 else 36
            val box = "left: ${frame.tabLeft.toInt()}px; top: ${frame.tabTop.toInt()}px; box-sizing: border-box; width: ${frame.tabWidth.toInt()}px; height: ${high}px"
            assertTrue(name, page(name).contains(box))
        }
    }

    @Test
    fun theLineFollowsTheScreensOwnCorners() {
        assertEquals(4f, LockFrame.line(0f))
        assertEquals(4f, LockFrame.line(5f))
        assertEquals(28.75f, LockFrame.line(30f))
        val frame = LockFrame(384f, 832f, LockFrame.Corners(30f, 40f, 24f, 0f))
        // Each corner is an arc of its own radius, one inset in from the edge.
        for (arc in listOf("A28.75 28.75 0 0 1 30 1.25", "A38.75 38.75 0 0 1 382.75 40", "A22.75 22.75 0 0 1 360 830.75", "A4 4 0 0 1 1.25 826.75")) {
            assertTrue(arc, frame.line.contains(arc))
        }
        assertEquals("the tab keeps its width", 246f, frame.tabWidth)
    }

    @Test
    fun theTabsFeetAndTheCornersNeverMeet() {
        for (width in listOf(280f, 320f, 360f, 384f, 412f, 600f, 915f)) for (corner in listOf(0f, 24f, 47f, 70f)) {
            val frame = LockFrame(width, 640f, LockFrame.Corners(corner, corner, corner, corner))
            val name = "$width dp, corner $corner"
            assertTrue(name, frame.tabWidth in minOf(LockFrame.TAB_MIN_W, width - 54.5f)..LockFrame.TAB_W)
            assertEquals(name, width / 2, (frame.tabLeft + frame.tabRight) / 2, .001f)
            // `H` along the bottom from the left foot to the left corner never turns back.
            val (foot, end) = Regex("^M(\\S+) \\S+H([\\d.]+)A").find(frame.line)!!.destructured
            assertTrue(name, foot.toFloat() >= end.toFloat() - .001f)
            assertTrue(name, end.toFloat() >= LockFrame.INSET + LockFrame.CORNER - .001f)
        }
    }

    @Test
    fun theTabOpensFromOneHeightToTheOther() {
        val half = LockFrame(384f, 832f, tab = 59f)
        assertEquals(773f, half.tabTop)
        assertTrue(half.line.contains("V795A22 22 0 0 0 293 773H91"))
    }
}
