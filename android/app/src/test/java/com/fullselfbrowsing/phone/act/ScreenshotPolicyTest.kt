package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.record.VisionTokens
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Quick task 261216-hhy (answer 6): Screenshot detail sets the agent capture's short edge and never scales a smaller
 * screen up. Recording stills keep their width of 720.
 */
class ScreenshotPolicyTest {
    @Test
    fun theAgentsCaptureSetsTheShortEdge() {
        // Portrait: the width is the short edge.
        assertEquals(720 to 1560, ScreenshotPolicy.agentSize(1080, 2340, 720))
        assertEquals(1080 to 2340, ScreenshotPolicy.agentSize(1080, 2340, 1080))
        assertEquals(1080 to 2340, ScreenshotPolicy.agentSize(1440, 3120, 1080))
        // Landscape: the height is, so the picture is as sharp as in portrait, not 720 x 332.
        assertEquals(1560 to 720, ScreenshotPolicy.agentSize(2340, 1080, 720))
        // Square.
        assertEquals(720 to 720, ScreenshotPolicy.agentSize(1080, 1080, 720))
    }

    @Test
    fun aSmallerScreenIsNeverScaledUp() {
        assertEquals(600 to 1280, ScreenshotPolicy.agentSize(600, 1280, 720))
        assertEquals(600 to 1280, ScreenshotPolicy.agentSize(600, 1280, 1080))
        assertEquals(720 to 1600, ScreenshotPolicy.agentSize(720, 1600, 720))
        assertEquals(1280 to 600, ScreenshotPolicy.agentSize(1280, 600, 720))
    }

    @Test
    fun stillsKeepTheirWidthOf720AsBefore() {
        assertEquals(720 to 332, ScreenshotPolicy.stillSize(2340, 1080))
        assertEquals(720 to 1560, ScreenshotPolicy.stillSize(1080, 2340))
        assertEquals(720 to 1536, ScreenshotPolicy.stillSize(600, 1280))
        assertEquals(720 to 1600, ScreenshotPolicy.stillSize(720, 1600))
    }

    @Test
    fun aSharperStillIsAsWideAsAskedAndNoWiderThanTheScreen() {
        assertEquals(1080 to 2340, ScreenshotPolicy.stillSize(1440, 3120, 1080))
        assertEquals(1080 to 498, ScreenshotPolicy.stillSize(2340, 1080, 1080))
        // Nothing is gained above the screen's own pixels, and a small screen's still is what it always was.
        assertEquals(900 to 1950, ScreenshotPolicy.stillSize(900, 1950, 1080))
        assertEquals(720 to 1536, ScreenshotPolicy.stillSize(600, 1280, 1080))
    }

    @Test
    fun theSharperSizeCostsAboutTwiceOnHighResolutionModelsOnly() {
        // The Overview meter reads the JPEG's own bounds, so its count follows the size that was sent.
        assertEquals(1_456, tokens(720, 1560, VisionTokens.HIGH_RESOLUTION))
        assertEquals(1_456, tokens(720, 1560, VisionTokens.STANDARD))
        assertEquals(3_276, tokens(1080, 2340, VisionTokens.HIGH_RESOLUTION))
        assertEquals(1_456, tokens(1080, 2340, VisionTokens.STANDARD))
    }

    @Test
    fun aPartIsCutToTheScreenAndNoPartOffItIsAPicture() {
        val screen = Bounds(0, 0, 1080, 2340)
        assertEquals(Bounds(100, 200, 500, 900), ScreenshotPolicy.inside(Bounds(100, 200, 500, 900), screen))
        assertEquals(Bounds(0, 2200, 1080, 2340), ScreenshotPolicy.inside(Bounds(-20, 2200, 1100, 2500), screen))
        assertNull(ScreenshotPolicy.inside(Bounds(0, 2340, 1080, 2500), screen))
        assertNull(ScreenshotPolicy.inside(Bounds(10, 10, 10, 50), screen))
        // A small part keeps its own pixels, and a large one is scaled as the whole screen is.
        assertEquals(400 to 700, ScreenshotPolicy.agentSize(400, 700, 720))
        assertEquals(720 to 1440, ScreenshotPolicy.agentSize(1000, 2000, 720))
    }

    private fun tokens(w: Int, h: Int, tier: VisionTokens.Tier): Int =
        VisionTokens.resized(w, h, tier).let { (rw, rh) -> VisionTokens.count(rw, rh) }
}
