package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BrandFoldTest {
    private val eps = 1e-4f

    /** Made-up advances in em, the shape a real face gives: F S B initials, then "ull ", "elf-", "rowsing". */
    private val metrics = BrandFold.Metrics(
        initials = floatArrayOf(.60f, .62f, .66f),
        tails = listOf(
            floatArrayOf(.58f, .26f, .26f, .25f),
            floatArrayOf(.55f, .26f, .36f, .33f),
            floatArrayOf(.38f, .57f, .80f, .52f, .26f, .57f, .58f),
        ),
        markF = .45f,
        markS = .62f,
        nameAscent = .93f,
        nameDescent = .24f,
        markAscent = 1.05f,
        markDescent = .35f,
    )

    private fun every(from: Long, to: Long, check: (Long, BrandFold.Frame) -> Unit) {
        for (t in from..to) check(t, BrandFold.frame(t, reduced = false))
    }

    private fun values(f: BrandFold.Frame): List<Float> {
        val letters = (0 until 7).flatMap { listOf(f.letterAlpha(it), f.letterBlur(it), f.letterMove(it)) }
        return listOf(f.layer, f.name, f.tail, f.cap, f.fText, f.fMark, f.scan, f.scanAlpha, f.sweep, f.sText, f.sMark,
            f.bText, f.bBlur, f.bMark, f.bTrace, f.bFill, f.bStroke) + letters
    }

    @Test fun thePhasesMakeTwoAndAHalfSecondsAndTheFoldKeepsTheSitesLength() {
        assertEquals(2500L, BrandFold.TOTAL_MS)
        assertEquals(660L, BrandFold.FOLD_MS)
        assertEquals(BrandFold.TOTAL_MS, BrandFold.FADE_OUT_AT_MS + BrandFold.FADE_OUT_MS)
        assertTrue(BrandFold.FADE_IN_MS < BrandFold.FOLD_AT_MS)
        assertTrue(BrandFold.FOLD_AT_MS + BrandFold.FOLD_MS < BrandFold.FADE_OUT_AT_MS)
        assertEquals(BrandFold.TOTAL_MS, BrandFold.endsAt(reduced = false, fadeFromMs = null))
        assertEquals(BrandFold.TOTAL_MS, BrandFold.endsAt(reduced = true, fadeFromMs = null))
    }

    @Test fun theNameFadesInThenHoldsUntilTheFold() {
        val first = BrandFold.frame(0, reduced = false)
        assertEquals(0f, first.name, eps)
        assertEquals(1f, first.layer, eps)
        assertEquals(1f, BrandFold.frame(250, reduced = false).name, eps)
        val held = BrandFold.frame(1199, reduced = false)
        assertEquals(1f, held.name, eps)
        assertEquals(1f, held.tail, eps)
        assertEquals(0f, held.cap, eps)
        assertEquals(1f, held.sText, eps)
        assertEquals(0f, held.sMark, eps)
        assertEquals(1f, held.bText, eps)
        assertEquals(0f, held.bMark, eps)
        assertEquals(0f, held.fText, eps)
        assertEquals(0f, held.fMark, eps)
        assertEquals(0f, held.sweep, eps)
        for (j in 0 until 7) assertEquals(1f, held.letterAlpha(j), eps)
    }

    @Test fun theMarkHoldsAfterTheFoldThenTheSplashFadesOut() {
        val mark = BrandFold.frame(1860, reduced = false)
        assertEquals(0f, mark.tail, eps)
        assertEquals(1f, mark.cap, eps)
        assertEquals(1f, mark.fText, eps)
        assertEquals(1f, mark.fMark, eps)
        assertEquals(0f, mark.scanAlpha, eps)
        assertEquals(0f, mark.sText, eps)
        assertEquals(1f, mark.sMark, eps)
        assertEquals(1f, mark.sScale, eps)
        assertEquals(0f, mark.bText, eps)
        assertEquals(1f, mark.bMark, eps)
        assertEquals(1f, mark.bTrace, eps)
        assertEquals(1f, mark.bFill, eps)
        assertEquals(0f, mark.bStroke, eps)
        for (j in 0 until 7) assertEquals(0f, mark.letterAlpha(j), eps)
        assertEquals(1f, BrandFold.frame(2250, reduced = false).layer, eps)
        val fading = BrandFold.frame(2375, reduced = false).layer
        assertTrue(fading > 0f && fading < 1f)
        assertEquals(0f, BrandFold.frame(2500, reduced = false).layer, eps)
    }

    @Test fun eachPartHoldsItsStartValueThroughItsDelay() {
        assertEquals(1f, BrandFold.frame(1228, reduced = false).tail, eps)
        assertTrue(BrandFold.frame(1229, reduced = false).tail < 1f)
        assertEquals(0f, BrandFold.frame(1266, reduced = false).cap, eps)
        assertTrue(BrandFold.frame(1267, reduced = false).cap > 0f)
        assertEquals(0f, BrandFold.frame(1365, reduced = false).fText, eps)
        assertEquals(0f, BrandFold.frame(1365, reduced = false).fMark, eps)
        assertEquals(0f, BrandFold.frame(1354, reduced = false).bMark, eps)
        assertEquals(1f, BrandFold.frame(1338, reduced = false).bText, eps)
        assertEquals(0f, BrandFold.frame(1596, reduced = false).bFill, eps)
        assertEquals(1f, BrandFold.frame(1722, reduced = false).bStroke, eps)
        // The fourth letter of a tail waits three staggers, 66 ms, before it moves.
        assertEquals(1f, BrandFold.frame(1266, reduced = false).letterAlpha(3), eps)
        assertTrue(BrandFold.frame(1267, reduced = false).letterAlpha(3) < 1f)
    }

    @Test fun theInkSweepsOverTheSOnlyInItsWindow() {
        every(1200, 1860) { t, f ->
            when {
                t <= 1277 -> assertEquals("t=$t", 0f, f.sweep, eps)
                t >= 1486 -> assertEquals("t=$t", 1f, f.sweep, eps)
                else -> assertTrue("t=$t", f.sweep > 0f && f.sweep < 1f)
            }
        }
    }

    @Test fun theSOvershootsOnlyInsideItsSettleAndEndsAtOne() {
        var peak = 0f
        every(0, 2500) { t, f ->
            if (t <= 1486 || t >= 1717) assertTrue("t=$t", f.sScale <= 1f + eps)
            peak = maxOf(peak, f.sScale)
        }
        assertTrue("peak $peak", peak > 1.005f && peak <= 1.01f)
        assertEquals(.9f, BrandFold.frame(1486, reduced = false).sScale, eps)
        assertEquals(1f, BrandFold.frame(1717, reduced = false).sScale, eps)
    }

    @Test fun theScanLineShowsOnlyWhileItRuns() {
        every(0, 2500) { t, f ->
            if (t <= 1365 || t >= 1613) assertEquals("t=$t", 0f, f.scanAlpha, eps)
            else assertTrue("t=$t", f.scanAlpha > 0f)
        }
        // 18% to 82% of the run is fully lit.
        assertEquals(1f, BrandFold.frame(1365 + 50, reduced = false).scanAlpha, eps)
        assertEquals(1f, BrandFold.frame(1365 + 200, reduced = false).scanAlpha, eps)
    }

    @Test fun theLastLetterOfBrowsingIsDoneAt1552() {
        assertTrue(BrandFold.frame(1551, reduced = false).letterMove(6) < 1f)
        assertEquals(1f, BrandFold.frame(1552, reduced = false).letterMove(6), eps)
        assertEquals(0f, BrandFold.frame(1497, reduced = false).letterAlpha(6), eps)
        assertEquals(1f, BrandFold.frame(1497, reduced = false).letterBlur(6), eps)
    }

    @Test fun everyValueButTheOvershootStaysBetweenZeroAndOne() {
        every(0, 2600) { t, f ->
            for ((i, v) in values(f).withIndex()) assertTrue("t=$t value $i = $v", v >= -eps && v <= 1f + eps)
            assertTrue("t=$t", f.sScale >= .9f - eps)
        }
    }

    @Test fun reducedMotionSwapsTheNameForTheMarkAtOnceAndCuts() {
        for (t in 0L..2600L) {
            val f = BrandFold.frame(t, reduced = true)
            for ((i, v) in values(f).withIndex()) assertTrue("t=$t value $i = $v", v == 0f || v == 1f)
            assertTrue(f.sScale == .9f || f.sScale == 1f)
            assertEquals(0f, f.scanAlpha, 0f)
            assertEquals(1f, f.name, 0f)
            assertEquals(if (t < 2500) 1f else 0f, f.layer, 0f)
            val folded = t >= 1200
            assertEquals(if (folded) 0f else 1f, f.tail, 0f)
            assertEquals(if (folded) 1f else 0f, f.cap, 0f)
            assertEquals(if (folded) 1f else 0f, f.sMark, 0f)
            assertEquals(if (folded) 0f else 1f, f.bText, 0f)
            assertEquals(if (folded) 1f else 0f, f.bFill, 0f)
        }
    }

    @Test fun onlyTheFirstTapWhileBoundStartsTheFade() {
        assertEquals(500L, BrandFold.tap(bound = true, elapsedMs = 500, fadeFromMs = null))
        assertNull(BrandFold.tap(bound = false, elapsedMs = 500, fadeFromMs = null))
        assertEquals(500L, BrandFold.tap(bound = true, elapsedMs = 700, fadeFromMs = 500))
        assertEquals(500L, BrandFold.tap(bound = false, elapsedMs = 700, fadeFromMs = 500))
    }

    @Test fun aBoundTapFadesTheSplashOutOverAQuarterSecond() {
        assertEquals(1f, BrandFold.layerAlpha(500, reduced = false, fadeFromMs = 500), eps)
        val mid = BrandFold.layerAlpha(625, reduced = false, fadeFromMs = 500)
        assertTrue(mid > 0f && mid < 1f)
        assertEquals(0f, BrandFold.layerAlpha(750, reduced = false, fadeFromMs = 500), eps)
        assertEquals(750L, BrandFold.endsAt(reduced = false, fadeFromMs = 500))
        // The fold keeps moving under the fade.
        assertEquals(BrandFold.frame(1300, reduced = false).cap, BrandFold.frame(1300, reduced = false, fadeFromMs = 1250).cap, 0f)
    }

    @Test fun aLateTapNeverBringsTheSplashBackOrRunsItLong() {
        for (tap in listOf(2250L, 2300L, 2499L)) {
            for (t in 2250L..2500L) {
                assertTrue("tap $tap t $t", BrandFold.layerAlpha(t, reduced = false, fadeFromMs = tap) <=
                    BrandFold.layerAlpha(t, reduced = false, fadeFromMs = null) + eps)
            }
            assertEquals(2500L, BrandFold.endsAt(reduced = false, fadeFromMs = tap))
        }
        assertEquals(2500L, BrandFold.endsAt(reduced = true, fadeFromMs = 2600))
    }

    @Test fun onlyAPressIsATap() {
        assertEquals(500L, BrandFold.onPointer(press = true, bound = true, elapsedMs = 500, fadeFromMs = null))
        assertNull(BrandFold.onPointer(press = false, bound = true, elapsedMs = 500, fadeFromMs = null))
        assertNull(BrandFold.onPointer(press = true, bound = false, elapsedMs = 500, fadeFromMs = null))
        assertEquals(300L, BrandFold.onPointer(press = true, bound = true, elapsedMs = 500, fadeFromMs = 300))
        assertEquals(300L, BrandFold.onPointer(press = false, bound = false, elapsedMs = 500, fadeFromMs = 300))
    }

    @Test fun animationsOffIsReducedMotion() {
        assertTrue(BrandFold.reducedMotion(animatorsEnabled = false))
        assertFalse(BrandFold.reducedMotion(animatorsEnabled = true))
    }

    @Test fun underReducedMotionABoundTapEndsTheSplashAtOnce() {
        assertEquals(400L, BrandFold.endsAt(reduced = true, fadeFromMs = 400))
        assertEquals(1f, BrandFold.layerAlpha(399, reduced = true, fadeFromMs = 400), 0f)
        assertEquals(0f, BrandFold.layerAlpha(400, reduced = true, fadeFromMs = 400), 0f)
    }

    @Test fun atRestTheNameIsItsLettersSideBySide() {
        val rest = BrandFold.layout(metrics, BrandFold.frame(0, reduced = false))
        val natural = metrics.tails.map { it.sum() }
        assertEquals(metrics.nameWidth, rest.width, eps)
        assertEquals(-rest.width / 2f, rest.capLeft[0], eps)
        for (i in 0 until 3) {
            assertEquals(metrics.initials[i], rest.capWidth[i], eps)
            assertEquals(rest.capLeft[i] + metrics.initials[i], rest.tailLeft[i], eps)
            assertEquals(natural[i], rest.tailWidth[i], eps)
            assertEquals(rest.tailLeft[i], rest.contentLeft[i], eps)
        }
        assertEquals(rest.tailLeft[0] + natural[0], rest.capLeft[1], eps)
        assertEquals(rest.tailLeft[1] + natural[1], rest.capLeft[2], eps)
    }

    @Test fun foldedTheLineIsTheMarksWidth() {
        val folded = BrandFold.layout(metrics, BrandFold.frame(1860, reduced = false))
        val b = .01f + .74f * 78f / 103f
        assertEquals((.45f - .02f) + (.62f - .02f) + b, folded.width, eps)
        assertEquals(.45f - .02f, folded.capWidth[0], eps)
        assertEquals(.62f - .02f, folded.capWidth[1], eps)
        assertEquals(b, folded.capWidth[2], eps)
        for (i in 0 until 3) assertEquals(0f, folded.tailWidth[i], eps)
    }

    @Test fun theLineStaysCentredAndTheTailsStayRightAlignedThroughTheFold() {
        every(1200, 1860) { t, f ->
            val l = BrandFold.layout(metrics, f)
            assertEquals("t=$t", -l.width / 2f, l.capLeft[0], eps)
            assertEquals("t=$t", l.width / 2f, l.tailLeft[2] + l.tailWidth[2], eps)
            for (i in 0 until 3) {
                assertEquals("t=$t", l.tailLeft[i] + l.tailWidth[i], l.contentLeft[i] + metrics.tails[i].sum(), eps)
            }
        }
    }

    @Test fun eachFacesLineBoxStartsWhereCssPutsIt() {
        assertEquals((1f + .93f - .24f) / 2f, metrics.nameTop, eps)
        assertEquals((1f + 1.05f - .35f) / 2f, metrics.markTop, eps)
        assertEquals(metrics.markTop, metrics.capTop, eps)
    }

    @Test fun selfCarriesOneGradientAcrossItsFourLetters() {
        val offsets = BrandFold.gradientOffsets(metrics)
        assertEquals(4, offsets.size)
        assertEquals(0f, offsets[0], eps)
        assertEquals(.62f, offsets[1], eps)
        assertEquals(.62f + .55f, offsets[2], eps)
        assertEquals(.62f + .55f + .26f, offsets[3], eps)
        assertEquals(.62f + .55f + .26f + .36f, BrandFold.gradientWidth(metrics), eps)
    }

    @Test fun theGradientRunsAt135DegreesCornerToCornerAsCssDrawsIt() {
        val square = BrandFold.gradientLine(1f, 1f)
        assertEquals(0f, square[0], eps)
        assertEquals(0f, square[1], eps)
        assertEquals(1f, square[2], eps)
        assertEquals(1f, square[3], eps)
        val wide = BrandFold.gradientLine(2f, 1f)
        assertEquals(.25f, wide[0], eps)
        assertEquals(-.25f, wide[1], eps)
        assertEquals(1.75f, wide[2], eps)
        assertEquals(1.25f, wide[3], eps)
        // The same formula at the CSS keyword angles: to right, then to bottom.
        val right = BrandFold.gradientLine(2f, 1f, 90f)
        assertEquals(0f, right[0], eps)
        assertEquals(.5f, right[1], eps)
        assertEquals(2f, right[2], eps)
        assertEquals(.5f, right[3], eps)
        val down = BrandFold.gradientLine(2f, 1f, 180f)
        assertEquals(1f, down[0], eps)
        assertEquals(0f, down[1], eps)
        assertEquals(1f, down[2], eps)
        assertEquals(1f, down[3], eps)
    }

    @Test fun theTypeFitsTheWidthUnderACapAndAQuarterOfTheHeight() {
        assertEquals(.84f * 1080f / 8.5f, BrandFold.fontPx(1080f, 2340f, 3f, 8.5f), eps)
        assertEquals(56f * 2f, BrandFold.fontPx(2400f, 2000f, 2f, 8.5f), eps)
        assertEquals(.25f * 400f, BrandFold.fontPx(2400f, 400f, 3f, 8.5f), eps)
    }

    @Test fun onlyAFreshLaunchFromTheHomeScreenPlaysTheSplash() {
        val main = "android.intent.action.MAIN"
        val launcher = setOf("android.intent.category.LAUNCHER")
        val default = setOf("android.intent.category.DEFAULT")
        assertTrue(BrandFold.playsSplash(main, launcher, restored = false, touchExploration = false, taskRoot = true))
        assertFalse(BrandFold.playsSplash(main, launcher, restored = true, touchExploration = false, taskRoot = true))
        assertFalse(BrandFold.playsSplash(null, null, restored = false, touchExploration = false, taskRoot = true))
        assertFalse(BrandFold.playsSplash(main, null, restored = false, touchExploration = false, taskRoot = true))
        assertFalse(BrandFold.playsSplash(main, default, restored = false, touchExploration = false, taskRoot = true))
        assertFalse(BrandFold.playsSplash(main, launcher, restored = false, touchExploration = true, taskRoot = true))
        // A launcher tap on a live task first opened from the notification: Android stacks a new screen on its root.
        assertFalse(BrandFold.playsSplash(main, launcher, restored = false, touchExploration = false, taskRoot = false))
    }

    @Test fun everyTrackIsOneSelectorAndProperty() {
        assertEquals(19, BrandFold.TRACKS.size)
        assertEquals(19, BrandFold.TRACKS.map { it.selector to it.property }.toSet().size)
    }
}
