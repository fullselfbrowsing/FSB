package com.fullselfbrowsing.phone.indicator

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The viewport glow's ambient shadow and the action highlight, as `visual-feedback.js` computes them. */
class GlowMathTest {
    @Test
    fun theInsetShadowIsHalfAtAnEdgeAndThreeQuartersInACorner() {
        assertEquals(.5f, GlowMath.inset(0f, 400f, 400f, 800f, 20f), 1e-3f)
        assertEquals(.75f, GlowMath.inset(0f, 0f, 400f, 800f, 20f), 1e-3f)
        assertTrue(GlowMath.inset(200f, 400f, 400f, 800f, 20f) < 1e-3f)
        assertEquals(.5, GlowMath.phi(0.0), 1e-7)
        assertEquals(.8413447, GlowMath.phi(1.0), 1e-6)
    }

    @Test
    fun aSpreadShadowsCornerFollowsCssBackgrounds() {
        assertEquals(12f, GlowMath.spreadRadius(10f, 2f), 1e-5f)
        assertEquals(0f, GlowMath.spreadRadius(0f, 4f), 1e-5f)
        assertEquals(5.5f, GlowMath.spreadRadius(2f, 4f), 1e-5f)
    }

    @Test
    fun theHighlightPadsKeepsOnScreenAndPicksItsRadius() {
        val button = GlowMath.highlight(50f, 50f, 150f, 80f, false, 400f, 800f, 1f)!!
        assertEquals(GlowMath.Box(44f, 46f, 156f, 84f, 8f), button)
        val field = GlowMath.highlight(50f, 50f, 150f, 100f, true, 400f, 800f, 1f)!!
        assertEquals(GlowMath.Box(46f, 46f, 154f, 104f, 10f), field)
        val tall = GlowMath.highlight(50f, 50f, 150f, 100f, false, 400f, 800f, 1f)!!
        assertEquals(GlowMath.Box(44f, 44f, 156f, 106f, 10f), tall)
        assertEquals(0f, GlowMath.highlight(2f, 2f, 40f, 30f, false, 400f, 800f, 1f)!!.left, 0f)
        assertNull(GlowMath.highlight(500f, 50f, 600f, 80f, false, 400f, 800f, 1f))
        assertNull(GlowMath.highlight(50f, 50f, 50f, 80f, false, 400f, 800f, 1f))
        // In pixels on a 3x screen.
        assertEquals(GlowMath.Box(132f, 138f, 468f, 252f, 24f), GlowMath.highlight(150f, 150f, 450f, 240f, false, 1200f, 2400f, 3f))
    }

    @Test
    fun thePulseAndTheAppearPop() {
        assertEquals(0f, GlowMath.pulse(0L), 1e-6f)
        assertEquals(.5f, GlowMath.pulse(375L), 1e-3f)
        assertEquals(1f, GlowMath.pulse(750L), 1e-6f)
        assertEquals(0f, GlowMath.pulse(1_500L), 1e-6f)
        assertEquals(1f, GlowMath.appear(0L), 1e-6f)
        assertEquals(1.03f, GlowMath.appear(120L), 1e-6f)
        assertEquals(1f, GlowMath.appear(300L), 1e-6f)
        assertTrue(GlowMath.appear(60L) in 1f..1.03f)
    }
}
