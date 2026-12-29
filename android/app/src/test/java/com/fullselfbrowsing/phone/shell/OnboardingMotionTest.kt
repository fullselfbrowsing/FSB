package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.CubicBezier
import com.fullselfbrowsing.phone.indicator.FloatTransition
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The stage's own motion against the design's CSS (android/design/onboarding/html/Main.html lines 16-17, 150-161, 200-218,
 * 224 and 234): the glow's drift and progress shift, the cue's fill and fade, the rail ticks and the light plane fade,
 * each at its CSS base value under reduced motion (D-08, D-09).
 */
class OnboardingMotionTest {
    private fun assertPose(expected: GlowPose, actual: GlowPose, delta: Float = 1e-5f) {
        assertEquals("scale", expected.scale, actual.scale, delta)
        assertEquals("x", expected.dxFraction, actual.dxFraction, delta)
        assertEquals("y", expected.dyFraction, actual.dyFraction, delta)
        assertEquals("alpha", expected.alpha, actual.alpha, delta)
    }

    @Test fun theGlowDriftsThroughItsKeyframes() {
        assertPose(GlowPose(1f, 0f, 0f, 1f), ObMotion.glowDrift(0L, calm = false))
        assertPose(GlowPose(1.08f, .02f, -.03f, .85f), ObMotion.glowDrift(5_280L, calm = false))
        assertPose(GlowPose(.95f, -.02f, .02f, .9f), ObMotion.glowDrift(10_560L, calm = false))
        assertPose(ObMotion.GLOW_BASE, ObMotion.glowDrift(16_000L, calm = false))
        // ease-in-out in each interval: half way through 0%..33% is half way between the two keyframes.
        val half = ObMotion.glowDrift(2_640L, calm = false)
        assertEquals(1.04f, half.scale, 1e-4f)
        assertEquals(.925f, half.alpha, 1e-4f)
        // A quarter of the way, ease-in-out has not yet reached a quarter.
        val quarter = ObMotion.glowDrift(1_320L, calm = false)
        assertEquals(1f + .08f * CssMotion.EASE_IN_OUT.at(.25f), quarter.scale, 1e-5f)
        assertTrue(quarter.scale < 1.02f)
        // The loop repeats.
        assertPose(ObMotion.glowDrift(5_280L, calm = false), ObMotion.glowDrift(16_000L + 5_280L, calm = false))
    }

    @Test fun aCalmGlowStaysAtItsBase() {
        for (t in listOf(0L, 1_320L, 5_280L, 10_560L, 12_345L, 99_999L)) assertPose(GlowPose(1f, 0f, 0f, 1f), ObMotion.glowDrift(t, calm = true))
    }

    @Test fun theDriftMovesTheBoxByItsScaledTranslate() {
        val pose = ObMotion.glowDrift(5_280L, calm = false)
        // scale(1.08) translate(2%, -3%) of a 460.8 x 1064.96 box (384 x 832 with inset -14% -10%).
        assertEquals(1.08f * .02f * 460.8f, pose.dx(460.8f), 1e-3f)
        assertEquals(1.08f * -.03f * 1064.96f, pose.dy(1064.96f), 1e-3f)
        assertEquals(0f, ObMotion.GLOW_BASE.dx(460.8f), 0f)
    }

    @Test fun theGlowShiftsWithTheStep() {
        val box = 384f * 1.2f
        assertEquals(460.8f, box, 1e-4f)
        assertEquals(-36.86f, ObMotion.glowShiftX(0, box), .01f)
        assertEquals(-18.43f, ObMotion.glowShiftX(1, box), .01f)
        assertEquals(0f, ObMotion.glowShiftX(2, box), 1e-6f)
        assertEquals(36.86f, ObMotion.glowShiftX(4, box), .01f)
    }

    @Test fun theCueFillsAndGoes() {
        assertEquals(63f, ObMotion.cueFillWidth(.75f), 1e-5f)
        assertEquals(0f, ObMotion.cueFillWidth(Onboarding().cueFill), 0f)
        assertEquals(84f, ObMotion.cueFillWidth(Onboarding(step = ObStep.Done).cueFill), 0f)
        assertEquals(21f, ObMotion.cueFillWidth(Onboarding(step = ObStep.Access).cueFill), 1e-5f)
        assertEquals(0f, ObMotion.cueAwayAlpha(Onboarding(step = ObStep.Done).cueAway), 0f)
        assertEquals(1f, ObMotion.cueAwayAlpha(Onboarding(step = ObStep.Allow).cueAway), 0f)
    }

    @Test fun ticksAreWiderAndBrighterWhereTheStepIs() {
        val allow = Onboarding(step = ObStep.Allow, on = true, scan = ScanState.Found).ticks()
        assertEquals(listOf(10f, 10f, 10f, 18f, 10f), allow.map(ObMotion::tickWidth))
        assertEquals(listOf(.9f, .9f, .9f, 1f, .4f), allow.map(ObMotion::tickAlpha))
        // A skipped Done has passed nothing.
        val skipped = Onboarding().skip().ticks()
        assertEquals(listOf(.4f, .4f, .4f, .4f, 1f), skipped.map(ObMotion::tickAlpha))
    }

    @Test fun onlyTheLightThemeFadesThePlanesNotInFocus() {
        assertEquals(.3f, ObMotion.planeAlpha(current = false, light = true), 0f)
        assertEquals(1f, ObMotion.planeAlpha(current = true, light = true), 0f)
        assertEquals(1f, ObMotion.planeAlpha(current = false, light = false), 0f)
    }

    @Test fun transitionsTakeTheirTimeAndNoneWhenCalm() {
        assertEquals(300L, ObMotion.TICK_WIDTH.ms(calm = false))
        assertEquals(250L, ObMotion.TICK_OPACITY.ms(calm = false))
        assertEquals(250L, ObMotion.TICK_COLOR.ms(calm = false))
        assertEquals(350L, ObMotion.PLANE_FADE.ms(calm = false))
        assertEquals(1_600L, ObMotion.GLOW_SHIFT.ms(calm = false))
        assertEquals(700L, ObMotion.CUE_FILL.ms(calm = false))
        assertEquals(200L, ObMotion.CUE_AWAY.ms(calm = false))
        val all = listOf(ObMotion.TICK_WIDTH, ObMotion.TICK_OPACITY, ObMotion.TICK_COLOR, ObMotion.PLANE_FADE, ObMotion.GLOW_SHIFT,
            ObMotion.CUE_FILL, ObMotion.CUE_AWAY)
        for (transition in all) assertEquals(0L, transition.ms(calm = true))

        for (ease in listOf(ObMotion.TICK_WIDTH, ObMotion.TICK_OPACITY, ObMotion.TICK_COLOR, ObMotion.PLANE_FADE, ObMotion.CUE_AWAY)) {
            assertSame(CssMotion.EASE, ease.curve)
        }
        assertSame(CssMotion.TEXT_IN, ObMotion.GLOW_SHIFT.curve)
        assertSame(CssMotion.TEXT_IN, ObMotion.CUE_FILL.curve)
    }

    @Test fun aTransitionRunsItsCurveOrJumpsWhenCalm() {
        val fill = ObMotion.CUE_FILL
        assertEquals(21f, fill.value(21f, 42f, 0L, calm = false), 0f)
        assertEquals(21f + 21f * CssMotion.TEXT_IN.at(.5f), fill.value(21f, 42f, 350L, calm = false), 1e-4f)
        assertEquals(42f, fill.value(21f, 42f, 700L, calm = false), 0f)
        assertEquals(42f, fill.value(21f, 42f, 0L, calm = true), 0f)

        // Driving the app's CSS transition: a calm change snaps, a normal one takes the duration.
        val away = FloatTransition(1f)
        ObMotion.CUE_AWAY.drive(away, 0f, now = 1_000L, calm = false)
        assertEquals(1f, away.value(1_000L), 0f)
        assertEquals(1f - CssMotion.EASE.at(.5f), away.value(1_100L), 1e-4f)
        assertEquals(0f, away.value(1_200L), 0f)
        // On the app's stage it takes 35% less, on the same curve (quick task 261223-32z).
        val paced = FloatTransition(1f)
        ObMotion.CUE_AWAY.drive(paced, 0f, now = 1_000L, calm = false, pace = ObMotion.PACE)
        assertEquals(1f - CssMotion.EASE.at(.5f), paced.value(1_065L), 1e-4f)
        assertTrue(paced.value(1_129L) > 0f)
        assertEquals(0f, paced.value(1_130L), 0f)
        val calm = FloatTransition(1f)
        ObMotion.CUE_AWAY.drive(calm, 0f, now = 1_000L, calm = true)
        assertEquals(0f, calm.value(1_000L), 0f)
    }

    /** Each value above is the design's: read from Main.html's CSS, not from the code under test. */
    @Test fun stageMotionIsTheCss() {
        val css = repoFile("android/design/onboarding/html/Main.html").readLines()
        fun line(n: Int, text: String) = assertTrue("Main.html line $n has `$text`", css[n - 1].contains(text))

        line(16, ".glow{position:absolute;inset:-14% -10%;")
        line(200, ".glow{animation:obGlow 16s ease-in-out infinite}")
        line(205, "@keyframes obGlow{0%,100%{transform:scale(1) translate(0,0);opacity:1}33%{transform:scale(1.08) " +
            "translate(2%,-3%);opacity:.85}66%{transform:scale(.95) translate(-2%,2%);opacity:.9}}")
        line(212, ".glow{translate:calc((var(--prog,0) - .5) * 16%) 0;transition:translate 1.6s cubic-bezier(0.16,1,0.3,1)}")
        line(160, ".cl{display:block;position:relative;width:84px;")
        line(161, ".cf{position:absolute;left:0;top:0;bottom:0;")
        line(216, ".cf{transition:width .7s cubic-bezier(0.16,1,0.3,1)}")
        line(158, ".cue.away{opacity:0}")
        line(218, ".cue{transition:opacity .2s ease}")
        line(152, ".tick{display:block;width:10px;height:2px;border-radius:2px;background:var(--rail);opacity:0.4}")
        line(153, ".tk.past .tick{opacity:0.9}")
        line(154, ".tk.now .tick{width:18px;background:var(--primary);opacity:1}")
        line(213, ".tick,.nbox{transition:background-color .25s ease,border-color .25s ease,color .15s ease,transform .25s ease," +
            "width .3s ease,opacity .25s ease,box-shadow .25s ease}")
        line(224, ".ob[data-theme=light] .layer{transition:opacity .35s ease}.ob[data-theme=light] .layer[inert]{opacity:.3}")
        line(234, "@media (prefers-reduced-motion:reduce){.ob *{animation:none!important;transition-duration:.01s!important}")

        // The curves: CSS's own `ease` and `ease-in-out`, and the cubic-bezier the glow and the fill name.
        assertSameCurve(CubicBezier(.25f, .1f, .25f, 1f), CssMotion.EASE)
        assertSameCurve(CubicBezier(.42f, 0f, .58f, 1f), CssMotion.EASE_IN_OUT)
        assertSameCurve(CubicBezier(.16f, 1f, .3f, 1f), ObMotion.GLOW_SHIFT.curve)
        assertSameCurve(CubicBezier(.16f, 1f, .3f, 1f), ObMotion.CUE_FILL.curve)
    }

    @Test fun theSpinnerTurnsOnceASecondAndStopsWhenCalm() {
        assertEquals(90f, ObMotion.spinAngle(250L, calm = false), 1e-4f)
        assertEquals(270f, ObMotion.spinAngle(1_750L, calm = false), 1e-4f)
        assertEquals(0f, ObMotion.spinAngle(1_000L, calm = false), 1e-4f)
        assertEquals(0f, ObMotion.spinAngle(250L, calm = true), 0f)
    }

    @Test fun theSwitchHintPulsesOutAndBackAndNotWhenCalm() {
        val (startSpread, startAlpha) = ObMotion.pulse(0L, calm = false)
        assertEquals(0f, startSpread, 1e-5f)
        assertEquals(.45f, startAlpha, 1e-5f)
        val (midSpread, midAlpha) = ObMotion.pulse(950L, calm = false)
        assertEquals(8f, midSpread, 1e-5f)
        assertEquals(0f, midAlpha, 1e-5f)
        // ease-in-out in each half: a quarter of the loop is the curve's half way between 0% and 50%.
        val (quarterSpread, quarterAlpha) = ObMotion.pulse(475L, calm = false)
        assertEquals(8f * CssMotion.EASE_IN_OUT.at(.5f), quarterSpread, 1e-4f)
        assertEquals(.45f * (1f - CssMotion.EASE_IN_OUT.at(.5f)), quarterAlpha, 1e-4f)
        // Back at 100%, and round again.
        val (endSpread, endAlpha) = ObMotion.pulse(1_900L, calm = false)
        assertEquals(0f, endSpread, 1e-5f)
        assertEquals(.45f, endAlpha, 1e-5f)
        assertEquals(ObMotion.pulse(100L, calm = false), ObMotion.pulse(2_000L, calm = false))
        assertEquals(0f to 0f, ObMotion.pulse(950L, calm = true))
    }

    @Test fun theSwitchAndTheLargeMarkTakeTheirTimeOrNoneWhenCalm() {
        assertEquals(0f, ObMotion.knobProgress(0L, calm = false), 0f)
        assertEquals(CssMotion.EASE.at(.5f), ObMotion.knobProgress(125L, calm = false), 1e-6f)
        assertEquals(1f, ObMotion.knobProgress(250L, calm = false), 0f)
        assertEquals(1f, ObMotion.knobProgress(0L, calm = true), 0f)
        assertEquals(250L, ObMotion.KNOB.durationMs)
        assertSameCurve(CssMotion.EASE, ObMotion.KNOB.curve)

        assertEquals(0f, ObMotion.vastLit(0L, calm = false), 0f)
        assertEquals(CssMotion.EASE.at(.5f), ObMotion.vastLit(700L, calm = false), 1e-6f)
        assertEquals(1f, ObMotion.vastLit(1_400L, calm = false), 0f)
        assertEquals(1f, ObMotion.vastLit(0L, calm = true), 0f)
        assertEquals(1_400L, ObMotion.VAST.durationMs)
        assertSameCurve(CssMotion.EASE, ObMotion.VAST.curve)
    }

    /** The steps' loops and transitions, read from Main.html's CSS, not from the code under test. */
    @Test fun stepMotionIsTheCss() {
        val css = repoFile("android/design/onboarding/html/Main.html").readLines()
        fun line(n: Int, text: String) = assertTrue("Main.html line $n has `$text`", css[n - 1].contains(text))

        line(203, ".sw.hint{animation:obPulse 1.9s ease-in-out infinite}")
        line(204, ".spin{animation:obSpin 1s linear infinite}")
        line(208, "@keyframes obPulse{0%,100%{box-shadow:0 0 0 0 rgba(255,107,53,.45)}50%{box-shadow:0 0 0 8px rgba(255,107,53,0)}}")
        line(209, "@keyframes obSpin{to{transform:rotate(360deg)}}")
        line(213, ".sw,.sw i,.back,.go,")
        line(213, "{transition:background-color .25s ease,border-color .25s ease,")
        line(213, "transform .25s ease,")
        line(217, ".vast .mark{transition:color 1.4s ease}.vast .halo{transition:opacity 1.4s ease}")
        assertEquals(1_900L, ObMotion.PULSE_MS)
        assertEquals(1_000L, ObMotion.SPIN_MS)
    }

    /** Plan 12-05: the finder's beam, `obBeam` (lines 201 and 206), 1.8 s each way with `ease-in-out`. */
    @Test fun theBeamSweepsDownAndBackAndRestsAtItsTopWhenCalm() {
        assertEquals(0f, ObMotion.beamY(0L, calm = false), 1e-4f)
        assertEquals(100f, ObMotion.beamY(900L, calm = false), .01f)
        assertEquals(200f, ObMotion.beamY(1_800L, calm = false), 1e-4f)
        assertEquals(200f * CssMotion.EASE_IN_OUT.at(.25f), ObMotion.beamY(450L, calm = false), 1e-4f)
        // `alternate`: every other run comes back up the same way.
        assertEquals(100f, ObMotion.beamY(2_700L, calm = false), .01f)
        assertEquals(ObMotion.beamY(450L, calm = false), ObMotion.beamY(3_150L, calm = false), 1e-4f)
        assertEquals(0f, ObMotion.beamY(3_600L, calm = false), 1e-4f)
        assertEquals(ObMotion.beamY(450L, calm = false), ObMotion.beamY(3_600L + 450L, calm = false), 1e-4f)
        for (t in listOf(0L, 450L, 900L, 1_800L, 2_700L)) assertEquals(0f, ObMotion.beamY(t, calm = true), 0f)
    }

    /** Plan 12-05: the finder's recoil, `obRecoil` (lines 222 and 232), under a perspective blended from none (UD-15). */
    @Test fun theFinderRecoilsUnderItsPerspectiveAndNotWhenCalm() {
        // 22%: x -9, z -64 under 700, so the scale is 700 / 764.
        val first = ObMotion.recoil(121L, calm = false)
        assertEquals(-8.246f, first.x, .01f)
        assertEquals(.9162f, first.scale, .0005f)
        // 48%: x 7, z -28, so 700 / 728.
        val second = ObMotion.recoil(264L, calm = false)
        assertEquals(6.731f, second.x, .01f)
        assertEquals(.9615f, second.scale, .0005f)
        // 72%: x -3, z -8, so 700 / 708.
        val third = ObMotion.recoil(396L, calm = false)
        assertEquals(700f / 708f, third.scale, .0005f)
        assertEquals(-3f * 700f / 708f, third.x, .01f)
        // Inside the first interval x, z and the perspective's inverse all take the curve's value, so z / P goes as its
        // square: the perspective blends in from none.
        val f = CubicBezier(.3f, .6f, .3f, 1f).at(55f / 550f / .22f)
        val scale = 1f / (1f + 64f * f * (f / 700f))
        val early = ObMotion.recoil(55L, calm = false)
        assertEquals(scale, early.scale, 1e-5f)
        assertEquals(-9f * f * scale, early.x, 1e-4f)
        // Outside its run, and when calm, the finder stands still.
        for (t in listOf(-10L, 0L, 550L, 600L)) assertEquals(Recoil.NONE, ObMotion.recoil(t, calm = false))
        for (t in listOf(55L, 121L, 264L, 396L)) assertEquals(Recoil.NONE, ObMotion.recoil(t, calm = true))
        assertEquals(550L, ObMotion.RECOIL_MS)
        assertSameCurve(CubicBezier(.3f, .6f, .3f, 1f), ObMotion.RECOIL_CURVE)
    }

    /** Plan 12-05: the monogram's glitch, `obGlitch` (lines 221 and 231), with `steps(12, end)` in each interval (UD-16). */
    @Test fun theMonogramGlitchesInTwelveStepsAndNotWhenCalm() {
        assertGlitch(Glitch(1f, -1f, 1.12f, .7f, .6f), ObMotion.glitch(84L, calm = false))
        assertGlitch(Glitch(.5f, -.5f, 1.06f, .85f, .3f), ObMotion.glitch(42L, calm = false))
        // 84 ms over 12 steps is 7 ms a step: the first 7 ms hold the start, and the first step is a twelfth.
        assertGlitch(Glitch.NONE, ObMotion.glitch(6L, calm = false))
        assertGlitch(Glitch(1f / 12, -1f / 12, 1f + .12f / 12, 1f - .3f / 12, .6f / 12), ObMotion.glitch(7L, calm = false))
        assertGlitch(Glitch(11f / 12, -11f / 12, 1f + .12f * 11 / 12, 1f - .3f * 11 / 12, .6f * 11 / 12),
            ObMotion.glitch(83L, calm = false))
        // Every keyframe is met at its own moment.
        assertGlitch(Glitch(-1f, 1f, .9f, .45f, 1.6f), ObMotion.glitch(168L, calm = false))
        assertGlitch(Glitch(1f, 0f, 1.15f, .35f, 2.2f), ObMotion.glitch(252L, calm = false))
        assertGlitch(Glitch(-1f, -1f, .92f, .6f, 1.4f), ObMotion.glitch(336L, calm = false))
        assertGlitch(Glitch(0f, 1f, 1.06f, .8f, .8f), ObMotion.glitch(420L, calm = false))
        // The last interval, 75% to 100%, is 140 ms: half way is six steps of twelve.
        assertGlitch(Glitch(0f, .5f, 1.03f, .9f, .4f), ObMotion.glitch(490L, calm = false))
        for (t in listOf(0L, 560L, 700L)) assertEquals(Glitch.NONE, ObMotion.glitch(t, calm = false))
        for (t in listOf(7L, 42L, 84L, 300L)) assertEquals(Glitch.NONE, ObMotion.glitch(t, calm = true))
        assertEquals(560L, ObMotion.GLITCH_MS)
        assertEquals(12, ObMotion.GLITCH_STEPS)
    }

    /** Plan 12-05: the camera's blur-in, `.cam` (lines 214-215), timed from the moment the preview streams. */
    @Test fun theCameraBlursInOnceItStreamsAndIsSharpWhenCalm() {
        assertEquals(7f, ObMotion.camBlur(0L, calm = false), 0f)
        assertEquals(7f, ObMotion.camBlur(100L, calm = false), 0f)
        assertEquals(7f, ObMotion.camBlur(150L, calm = false), 0f)
        assertEquals(7f * (1f - CssMotion.EASE.at(.5f)), ObMotion.camBlur(500L, calm = false), 1e-5f)
        assertEquals(0f, ObMotion.camBlur(850L, calm = false), 0f)
        assertEquals(0f, ObMotion.camBlur(5_000L, calm = false), 0f)
        assertEquals(1.14f, ObMotion.camScale(0L, calm = false), 0f)
        assertEquals(1.14f - .14f * CssMotion.TEXT_IN.at(.5f), ObMotion.camScale(550L, calm = false), 1e-5f)
        assertEquals(1f, ObMotion.camScale(1_100L, calm = false), 0f)
        for (t in listOf(0L, 100L, 500L, 850L)) {
            assertEquals(0f, ObMotion.camBlur(t, calm = true), 0f)
            assertEquals(1f, ObMotion.camScale(t, calm = true), 0f)
        }
        // The finder's border and corners change with the same .25 s `ease` as the stage's other states (line 213).
        assertEquals(250L, ObMotion.FINDER.durationMs)
        assertEquals(0L, ObMotion.FINDER.ms(calm = true))
        assertSameCurve(CssMotion.EASE, ObMotion.FINDER.curve)
    }

    /** Plan 12-07: a live wire's dashes, `obWire` (lines 202 and 207), one 10 dp period every 600 ms, linear. */
    @Test fun theWireMovesTenEverySixHundredAndStandsWhenCalm() {
        assertEquals(5f, ObMotion.wireShift(300L, calm = false), 1e-5f)
        assertEquals(0f, ObMotion.wireShift(600L, calm = false), 1e-5f)
        assertEquals(0f, ObMotion.wireShift(0L, calm = false), 0f)
        // Linear: a quarter of the run is a quarter of the way.
        assertEquals(2.5f, ObMotion.wireShift(150L, calm = false), 1e-5f)
        assertEquals(9.9833f, ObMotion.wireShift(599L, calm = false), 1e-3f)
        // `infinite`: each run starts again from 0.
        assertEquals(ObMotion.wireShift(150L, calm = false), ObMotion.wireShift(750L, calm = false), 1e-5f)
        assertEquals(ObMotion.wireShift(450L, calm = false), ObMotion.wireShift(6_450L, calm = false), 1e-5f)
        for (t in listOf(0L, 150L, 300L, 599L, 750L)) assertEquals(0f, ObMotion.wireShift(t, calm = true), 0f)
        assertEquals(600L, ObMotion.WIRE_MS)
        assertEquals(10f, ObMotion.WIRE_TRAVEL, 0f)
    }

    /** Plan 12-07: the flow's accept, `obAccept` (lines 223 and 233), under a perspective blended from none (UD-15). */
    @Test fun theFlowAcceptsOnceUnderItsPerspectiveAndNotWhenCalm() {
        // 45%: z 30 under 700, so the scale is 700 / 670.
        assertEquals(1.0448f, ObMotion.accept(225L, calm = false), .0005f)
        assertEquals(700f / 670f, ObMotion.accept(225L, calm = false), 1e-5f)
        assertEquals(1f, ObMotion.accept(0L, calm = false), 0f)
        assertEquals(1f, ObMotion.accept(500L, calm = false), 0f)
        // In the first interval z and the perspective's inverse both take the curve's value, so z / P goes as its square.
        val curve = CubicBezier(.3f, .6f, .3f, 1f)
        val f = curve.at(100f / 225f)
        assertEquals(1f / (1f - 30f * f * (f / 700f)), ObMotion.accept(100L, calm = false), 1e-5f)
        // From 45% to 100% the curve runs again, from the keyframe back to none.
        val g = curve.at((400f / 500f - .45f) / .55f)
        assertEquals(1f / (1f - 30f * (1f - g) * ((1f - g) / 700f)), ObMotion.accept(400L, calm = false), 1e-5f)
        assertTrue(ObMotion.accept(400L, calm = false) in 1f..ObMotion.accept(225L, calm = false))
        // Outside its run, and when calm, the card stands as it is.
        for (t in listOf(-10L, 0L, 500L, 800L)) assertEquals(1f, ObMotion.accept(t, calm = false), 0f)
        for (t in listOf(100L, 225L, 400L)) assertEquals(1f, ObMotion.accept(t, calm = true), 0f)
        assertEquals(500L, ObMotion.ACCEPT_MS)
        assertEquals(700f, ObMotion.ACCEPT_PERSPECTIVE, 0f)
        assertEquals(30f, ObMotion.ACCEPT_Z, 0f)
        assertEquals(.45f, ObMotion.ACCEPT_AT, 0f)
        assertSameCurve(curve, ObMotion.ACCEPT_CURVE)
        // The core node's border and halo take .25 s `ease` (line 213), and none when calm.
        assertEquals(250L, ObMotion.NODE.durationMs)
        assertEquals(0L, ObMotion.NODE.ms(calm = true))
        assertSameCurve(CssMotion.EASE, ObMotion.NODE.curve)
    }

    private fun assertGlitch(expected: Glitch, actual: Glitch) {
        assertEquals("dx", expected.dx, actual.dx, 1e-5f)
        assertEquals("dy", expected.dy, actual.dy, 1e-5f)
        assertEquals("scale", expected.scale, actual.scale, 1e-5f)
        assertEquals("alpha", expected.alpha, actual.alpha, 1e-5f)
        assertEquals("blur", expected.blur, actual.blur, 1e-5f)
    }

    private fun assertSameCurve(expected: CubicBezier, actual: CubicBezier) {
        for (i in 1..9) assertEquals(expected.at(i / 10f), actual.at(i / 10f), 1e-6f)
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
