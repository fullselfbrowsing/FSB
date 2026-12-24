package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.ceil

/** Quick task 261221-i94: the Overview fits the screen, whatever its size, and does not scroll. */
class OneScreenTest {
    // A graph, a gap and a button, as the page has them.
    private val least = listOf(84, 8, 48)
    private val full = listOf(156, 14, 48)

    @Test
    fun aShortPageTakesTheSameShareFromEveryPart() {
        assertEquals(full, shareHeight(least, full, 218))
        assertEquals(full, shareHeight(least, full, Int.MAX_VALUE))
        // Half of what there is to give up: 36 of the graph's 72 and 3 of the gap's 6. The button gives nothing.
        assertEquals(listOf(120, 11, 48), shareHeight(least, full, 179))
        assertEquals(least, shareHeight(least, full, 140))
        assertEquals(least, shareHeight(least, full, 0))
    }

    @Test
    fun thePartsNeverTakeMoreThanThereIs() {
        var before = least
        for (space in 0..400) {
            val now = shareHeight(least, full, space)
            assertTrue("$space", now.sum() <= maxOf(space, least.sum()))
            // To the pixel, but for one a part lost to rounding.
            assertTrue("$space", now.sum() > minOf(space, full.sum()) - least.size)
            for (i in least.indices) assertTrue("$space", now[i] in maxOf(least[i], before[i])..full[i])
            before = now
        }
    }

    /** 400 of cards and buttons, 120 lines of words' worth, and a column more to a row once the page is 340 wide. */
    private fun page(width: Int): Int = 400 + 20 * ceil(4_800.0 / width).toInt() + if (width < 340) 95 else 0

    @Test
    fun aPageIsDrawnAsLargeAsFits() {
        val width = 312
        assertEquals(1f, fitSize(page(width), width, .6f, ::page))
        for (space in 420 until page(width)) {
            val size = fitSize(space, width, .6f, ::page) ?: error("$space")
            fun height(size: Float) = page((width / size).toInt()) * size
            assertTrue("$space: $size", size in .6f..1f)
            assertTrue("$space: $size", height(size) <= space + .1f)
            // Three hundredths larger would not fit, or is full size already.
            assertTrue("$space: $size", size + .03f >= 1f || height(size + .03f) > space)
        }
    }

    @Test
    fun aPageTooSmallToReadIsNotDrawnThatSmall() {
        // Laid out for .6 the page is 520 wide and 600 high, which is 360 as it is drawn.
        assertEquals(600, page(520))
        assertEquals(.6f, fitSize(360, 312, .6f, ::page)!!, .001f)
        assertNull(fitSize(359, 312, .6f, ::page))
        // With the phone's text set larger, half its size is still easy to read. The search stops within a hundredth.
        assertEquals(.6f, fitSize(360, 312, .5f, ::page)!!, .005f)
        assertNull(fitSize(100, 312, .5f, ::page))
        // Half of a split screen can be shorter than the header alone.
        assertNull(fitSize(0, 312, .5f, ::page))
        assertNull(fitSize(-40, 312, .5f, ::page))
    }

    @Test
    fun onboardingStepsScaleAsTheSmallPagesDraw() {
        // Phase 12 (D-10, review CR-01): the five steps on the design's 360 x 640 Small pages, at density 1. The space is
        // the screen less the layer's padding, 68 over and 74 under (116 under on Done): 498, and 456 on Done. The width
        // is 360 less 36 and 24 (36 and 36 on Welcome and Done): 300, and 288. The design's own are 384 less the same:
        // 324, and 312. Each column's height depends on the width it is laid out at: at 288 and 300 it is the picture's
        // own (its space over its scale), and it drops where the words wrap less.
        assertEquals(.923f, planeScale(498, 288, 312, .6f) { if (it >= 312) 460 else 522 }!!, .002f)
        assertEquals(.731f, planeScale(498, 300, 324, .6f) { when { it >= 400 -> 639; it >= 314 -> 663; else -> 681 } }!!, .002f)
        assertEquals(.726f, planeScale(498, 300, 324, .6f) { if (it >= 402) 668 else 686 }!!, .002f)
        assertEquals(.741f, planeScale(498, 300, 324, .6f) { if (it >= 309) 638 else 672 }!!, .002f)
        assertEquals(.843f, planeScale(456, 288, 312, .6f) { 541 }!!, .002f)
        // Skipped, Done fits at 288 and is still drawn at the width's share, as Welcome is.
        assertEquals(.923f, planeScale(456, 288, 312, .6f) { 423 }!!, .002f)
        // The design's own 384 x 832, and a wider phone: full size.
        assertEquals(1f, planeScale(690, 324, 324, .6f) { 663 }!!, 0f)
        assertEquals(1f, planeScale(690, 351, 324, .6f) { 640 }!!, 0f)
        // Too tall even at the smallest: null, and the plane scrolls.
        assertNull(planeScale(300, 300, 324, .6f) { 1000 })
    }

    @Test
    fun theButtonsAreAsWideAsEachOtherUnlessAWordNeedsMore() {
        // Pair, Pause and Kill on a phone 384 dp wide, 8 dp apart. What rounding leaves goes to the last.
        assertEquals(listOf(Place(0, 0, 106), Place(1, 114, 106), Place(2, 228, 108)), abreast(listOf(82, 63, 42), 336, 8))
        // A long word takes from the other two, and they still get the same as each other.
        assertEquals(listOf(Place(0, 0, 121), Place(1, 129, 99), Place(2, 236, 100)), abreast(listOf(121, 60, 70), 336, 8))
        assertEquals(listOf(121, 110, 89), abreast(listOf(121, 110, 60), 336, 8).map { it.width })
        // More than the row has: every one of them the same, and the words break.
        assertEquals(listOf(106, 106, 108), abreast(listOf(150, 100, 90), 336, 8).map { it.width })
        // While paused there are two.
        assertEquals(listOf(Place(0, 0, 164), Place(1, 172, 164)), abreast(listOf(82, 42), 336, 8))
    }

    @Test
    fun aRowOfPartsFillsItsWidthAndBreaksNoWordItHasRoomFor() {
        for (width in 100..400) for (words in listOf(listOf(82, 63, 42), listOf(121, 60, 70), listOf(121, 110, 60), listOf(90, 90, 90), listOf(30, 160, 31)))
            for (gap in listOf(0, 8)) {
                val row = abreast(words, width, gap)
                assertEquals("$width $words", 0, row.first().x)
                assertEquals("$width $words", width, row.last().run { x + this.width })
                for ((one, next) in row.zipWithNext()) assertEquals("$width $words", one.x + one.width + gap, next.x)
                if (words.sum() + 2 * gap <= width) for (place in row) assertTrue("$width $words $row", place.width >= words[place.part])
            }
    }

    @Test
    fun theChipsTakeAnotherRowOnlyWhereTheyMust() {
        assertEquals(listOf(listOf(Place(0, 0, 70), Place(1, 76, 80), Place(2, 162, 90))), wrapped(listOf(70, 80, 90), 252, 6))
        assertEquals(listOf(listOf(Place(0, 0, 70), Place(1, 76, 80)), listOf(Place(2, 0, 90))), wrapped(listOf(70, 80, 90), 251, 6))
        // One wider than the page has the row to itself, and no wider than that.
        assertEquals(listOf(listOf(Place(0, 0, 60)), listOf(Place(1, 0, 60)), listOf(Place(2, 0, 60))), wrapped(listOf(70, 80, 90), 60, 6))
    }

    // English, in dp: the words of each figure with a pixel to spare.
    private val english = FigureWidths(tokens = 118, cost = 94, success = 88, binding = 60, replay = 104)

    private fun rows(asks: FigureWidths, width: Int) = figureRows(asks, width, narrow = 14, edge = 20, gap = 8, between = 12)

    @Test
    fun theUsageCardKeepsThreeColumnsOnANarrowPhone() {
        // 384 dp wide, less the page's edges: the design's own columns, inside its 20 dp.
        assertEquals(listOf(listOf(Place(0, 20, 192), Place(1, 212, 104)), listOf(Place(2, 20, 110), Place(3, 130, 82), Place(4, 212, 104))),
            rows(english, 336))
        // 360: the figures need 268, so the edges give up what they must and no more.
        assertEquals(20, rows(english, 312)[0][0].x)
        assertEquals(listOf(3, 18), rows(english, 304).let { listOf(it[1].size, it[0][0].x) })
        assertEquals(listOf(3, 14), rows(english, 296).let { listOf(it[1].size, it[0][0].x) })
        // Too narrow for three: two to a row, and the last alone.
        assertEquals(listOf(2, 2, 1), rows(english, 295).map { it.size })
        // Tokens in the millions need the first two columns to be wide enough for them.
        assertEquals(listOf(2, 2, 1), rows(english.copy(tokens = 190), 312).map { it.size })
    }

    @Test
    fun noFigureRunsIntoAnotherOrOffTheCard() {
        // The page is never laid out narrower than 160.
        for (width in 160..700) for (asks in listOf(english, english.copy(tokens = 190), english.copy(success = 150, binding = 110), english.copy(cost = 160))) {
            val rows = rows(asks, width)
            val asked = asks.run { listOf(tokens, cost, success, binding, replay) }
            assertEquals("$width", listOf(0, 1, 2, 3, 4), rows.flatten().map { it.part })
            for (row in rows) {
                assertTrue("$width", row.first().x >= 14)
                assertTrue("$width", row.last().run { x + this.width } <= width - 14)
                for ((one, next) in row.zipWithNext()) assertTrue("$width", one.x + one.width <= next.x)
            }
            // In three columns every figure has the room it asked for. Two to a row, a long one shrinks.
            if (rows.size == 2) for (place in rows.flatten()) assertTrue("$width: $place", place.width >= asked[place.part])
        }
    }
}
