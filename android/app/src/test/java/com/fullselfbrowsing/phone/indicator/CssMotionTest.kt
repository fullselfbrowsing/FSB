package com.fullselfbrowsing.phone.indicator

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The overlay's motion follows CSS timing functions, transitions and keyframes, as the extension's does. */
class CssMotionTest {
    private val linear = CubicBezier(0f, 0f, 1f, 1f)

    @Test
    fun curvesHitTheirEndsAndCssValues() {
        for (curve in listOf(CssMotion.EASE, CssMotion.EASE_IN, CssMotion.EASE_OUT, CssMotion.EASE_IN_OUT,
            CssMotion.POP, CssMotion.MORPH, CssMotion.SHRINK, CssMotion.EXIT, CssMotion.TEXT_IN)) {
            assertEquals(0f, curve.at(0f), 0f)
            assertEquals(1f, curve.at(1f), 0f)
        }
        // `ease` at its midpoint, as browsers evaluate cubic-bezier(0.25, 0.1, 0.25, 1).
        assertEquals(.8024f, CssMotion.EASE.at(.5f), .001f)
        assertEquals(.5f, CssMotion.EASE_IN_OUT.at(.5f), .001f)
        assertEquals(.5f, linear.at(.5f), .001f)
    }

    @Test
    fun theSpawnAndMorphCurvesOvershootAndTheShrinkDoesNot() {
        fun peak(curve: CubicBezier) = (0..1000).maxOf { curve.at(it / 1000f) }
        assertTrue(peak(CssMotion.POP) > 1.05f)
        assertTrue(peak(CssMotion.MORPH) > 1.02f)
        assertTrue(peak(CssMotion.SHRINK) <= 1f)
        assertTrue(peak(CssMotion.TEXT_IN) <= 1f)
    }

    @Test
    fun aTransitionHoldsThroughItsDelayAndRunsFromTheCurrentValue() {
        val t = FloatTransition(0f)
        t.set(1f, 0L, 1000L, 200L, linear)
        assertEquals(0f, t.value(100L), 0f)
        assertTrue(t.running(100L))
        assertEquals(.5f, t.value(700L), .001f)
        // A new target starts from where the value is now, with the new style's timing.
        t.set(2f, 700L, 1000L, 0L, linear)
        assertEquals(.5f, t.value(700L), .001f)
        assertEquals(1.25f, t.value(1200L), .001f)
        assertEquals(2f, t.value(1700L), 0f)
        assertFalse(t.running(1700L))
    }

    @Test
    fun goingStraightBackIsShortenedByHowFarItGot() {
        val t = FloatTransition(0f)
        t.set(1f, 0L, 1000L, 0L, linear)
        t.set(0f, 500L, 1000L, 0L, linear)
        // Half way there, so half the time back.
        assertEquals(.5f, t.value(500L), .001f)
        assertEquals(.25f, t.value(750L), .001f)
        assertEquals(0f, t.value(1000L), 0f)
        assertFalse(t.running(1000L))
    }

    @Test
    fun aChangeToTheValueAlreadyShownCancelsTheTransition() {
        val t = FloatTransition(0f)
        t.set(1f, 0L, 1000L, 0L, linear)
        t.set(.5f, 500L, 1000L, 0L, linear)
        assertFalse(t.running(500L))
        assertEquals(.5f, t.value(900L), 0f)
        // So does a zero duration.
        t.set(3f, 900L, 0L, 0L, linear)
        assertEquals(3f, t.value(900L), 0f)
    }

    @Test
    fun keyframesEaseEachIntervalAndOnceEnds() {
        val wave = Keyframes(floatArrayOf(0f, .5f, 1f), floatArrayOf(0f, 1f, 0f), CssMotion.EASE_IN_OUT)
        assertEquals(.5f, wave.at(.25f), .001f)
        assertEquals(1f, wave.at(.5f), 0f)
        assertEquals(.5f, wave.at(.75f), .001f)
        assertEquals(0f, CssMotion.once(0L, 400L, linear)!!, 0f)
        assertEquals(.5f, CssMotion.once(200L, 400L, linear)!!, .001f)
        assertNull(CssMotion.once(400L, 400L, linear))
    }

    @Test
    fun blursConvertTheWayBrowsersDrawThem() {
        // filter: blur(r) is a Gaussian of sigma r; a box-shadow blur b is sigma b / 2.
        assertEquals(3f, CssMotion.shadowSigma(6f), 0f)
        assertEquals((4f - .5f) / .57735f, CssMotion.skiaRadius(4f), .001f)
        assertEquals(0f, CssMotion.skiaRadius(.5f), 0f)
    }

    @Test
    fun coloursMixPremultipliedAndBrightenClamps() {
        val orange = 0xffff8c00.toInt()
        // Toward transparent, a premultiplied mix fades the orange instead of darkening it.
        val half = CssMotion.mix(0x00000000, orange, .5f)
        assertEquals(0x80, half ushr 24)
        assertEquals(0xff, (half shr 16) and 0xff)
        assertEquals(0x8c, (half shr 8) and 0xff)
        assertEquals(0x80, CssMotion.fade(orange, .5f) ushr 24)
        assertEquals(0xffffda00.toInt(), CssMotion.brighten(orange, 1.56f))
    }
}
