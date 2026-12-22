package com.fullselfbrowsing.phone.session

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The privacy screen on the screens the design does not draw (quick task 261222-me6). */
class PrivacyGridTest {
    /** Phones, a fold, a tablet, and a phone on its side, in dp. */
    private val screens = listOf(
        384f to 832f, 360f to 640f, 320f to 568f, 360f to 800f, 412f to 915f, 412f to 1000f, 673f to 841f, 800f to 1280f,
        832f to 384f, 915f to 412f, 1280f to 800f, 640f to 360f,
    )

    @Test
    fun theDesignsScreenIsTheDesigns() {
        val grid = PrivacyGrid(384f, 832f)
        assertEquals(25, grid.columns)
        assertEquals(55, grid.rows)
        assertEquals(15.36f, grid.pitch, .001f)
        assertEquals(0, grid.right)
        assertEquals(0, grid.down)
        // The light behind the letter: 504 high from 78.24.
        assertEquals(78.24f + 252f, grid.letterY, .01f)
        assertEquals(192f, grid.letterX, .001f)
        // In pixels the same: the grid has no unit of its own.
        val real = PrivacyGrid(1440f, 3120f)
        assertEquals(listOf(25, 55, 0, 0), listOf(real.columns, real.rows, real.right, real.down))
    }

    @Test
    fun aWholeLetterFitsOverTheTabOnEveryScreen() {
        for ((width, height) in screens) {
            val name = "$width by $height"
            val grid = PrivacyGrid(width, height)
            assertEquals(name, 1, grid.columns % 2)
            val top = grid.y(PrivacyGrid.LETTER_ROW + grid.down)
            val bottom = grid.y(PrivacyGrid.LETTER_ROW + PrivacyGrid.LETTER_ROWS + grid.down)
            assertTrue("$name: $top", top >= 24f)
            assertTrue("$name: $bottom", bottom <= height - LockFrame.TAB_SHORT)
            // Columns 5 to 19 of the design's 25, in the middle of the screen.
            assertEquals(name, width / 2, (grid.x(5 + grid.right) + grid.x(19 + grid.right) + grid.side) / 2, grid.pitch * .02f)
            assertTrue(name, grid.x(5 + grid.right) >= 0f)
        }
    }

    @Test
    fun theGroundReachesEveryEdgeOnEveryScreen() {
        for ((width, height) in screens) {
            val grid = PrivacyGrid(width, height)
            val name = "$width by $height"
            val ground = PrivacyPixels.off.map { grid.spread(it.cells) }
            assertEquals("$name: each place once", grid.columns * grid.rows, ground.sumOf { it.size / 2 })
            val pixels = ground.flatMap { places -> places.toList().chunked(2).map { it[0] to it[1] } }
            assertEquals(name, grid.columns * grid.rows, pixels.distinct().size)
            assertTrue(name, pixels.minOf { it.first } < grid.pitch && pixels.maxOf { it.first } + grid.pitch >= width)
            assertTrue(name, pixels.minOf { it.second } < grid.pitch && pixels.maxOf { it.second } + grid.pitch >= height)
        }
        // On the design's own screen the ground is the design's, in its order.
        val grid = PrivacyGrid(384f, 832f)
        for (one in PrivacyPixels.off) assertEquals(grid.place(one.cells, 0, 0).toList().chunked(2).toSet(), grid.spread(one.cells).toList().chunked(2).toSet())
    }

    @Test
    fun thePatchIsWhereTheAgentActs() {
        val tap = PrivacyPixels.groups.filter { group -> group.moves.all { it.frames.startsWith("fw") } }
        assertEquals(8, tap.size)
        // On the design's screen its Start button, 24 to 360 across and 560 to 624 down, is what the agent taps.
        val design = PrivacyGrid(384f, 832f)
        assertEquals(PixelsView.TAP_COLUMN, design.columnAt(192f))
        assertEquals(PixelsView.TAP_ROW, design.rowAt(592f))
        for ((width, height) in screens) for ((x, y) in listOf(width / 2 to height / 2, 2f to 2f, width - 1 to height - 1)) {
            val grid = PrivacyGrid(width, height)
            val right = grid.columnAt(x) - PixelsView.TAP_COLUMN
            val down = grid.rowAt(y) - PixelsView.TAP_ROW
            val places = tap.flatMap { grid.place(it.cells, right, down).toList().chunked(2) }
            val name = "$x, $y on $width by $height"
            assertTrue("$name: some of it is always on the screen", places.isNotEmpty())
            assertTrue(name, places.all { it[0] > -grid.pitch && it[0] < width && it[1] >= 0f && it[1] < height })
            // The pixel under the point is one of them, or one of its neighbours is.
            assertTrue(name, places.any { x - it[0] in -grid.pitch..2 * grid.pitch && y - it[1] in -grid.pitch..2 * grid.pitch })
        }
    }
}
