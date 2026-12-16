package com.fullselfbrowsing.phone.indicator

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The viewport glow's bead and ambient shadow, and the action highlight, as `visual-feedback.js` computes them. */
class GlowMathTest {
    @Test
    fun theEdgesShareThePerimeterByLength() {
        val s = GlowMath.segments(400f, 800f)
        assertEquals(400f / 2400f, s[0], 1e-6f)
        assertEquals(.5f, s[1], 1e-6f)
        assertEquals(1600f / 2400f, s[2], 1e-6f)
    }

    @Test
    fun theBeadSpansTwelvePercentWithTwoPercentRamps() {
        // On the top edge of a 400 by 800 screen the top is a sixth of the way round.
        val top = GlowMath.span(GlowMath.Bar.TOP, 0f, 400f, 800f)!!
        assertEquals(0f, top.start, 1e-5f)
        assertEquals(.72f, top.end, 1e-4f)
        assertEquals(0f, top.fadeStart, 1e-5f)
        assertEquals(.84f, top.fadeEnd, 1e-4f)
        assertNull(GlowMath.span(GlowMath.Bar.BOTTOM, 0f, 400f, 800f))
    }

    @Test
    fun theBeadWrapsFromTheLeftEdgeToTheTop() {
        assertNotNull(GlowMath.span(GlowMath.Bar.LEFT, .95f, 400f, 800f))
        val top = GlowMath.span(GlowMath.Bar.TOP, .95f, 400f, 800f)!!
        assertEquals(0f, top.start, 1e-5f)
        assertEquals(.07f / (400f / 2400f), top.end, 1e-4f)
    }

    @Test
    fun theBottomAndLeftBarsRunBackwards() {
        // On the bottom edge [0.5, 0.667) the bead at 0.52 covers 0.12 to 0.84 of it, read right to left.
        val bottom = GlowMath.span(GlowMath.Bar.BOTTOM, .52f, 400f, 800f)!!
        assertEquals(.16f, bottom.start, 1e-3f)
        assertEquals(.88f, bottom.end, 1e-3f)
    }

    @Test
    fun aStateChangeKeepsTheBeadWhereItIs() {
        assertEquals(.25f, GlowMath.lap(0L, 1_500L, 6_000L), 1e-6f)
        val start = GlowMath.keepPlace(0L, 1_500L, 6_000L, 4_000L)
        assertEquals(500L, start)
        assertEquals(.25f, GlowMath.lap(start, 1_500L, 4_000L), 1e-6f)
        assertEquals(0f, GlowMath.lap(0L, 6_000L, 6_000L), 1e-6f)
    }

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
