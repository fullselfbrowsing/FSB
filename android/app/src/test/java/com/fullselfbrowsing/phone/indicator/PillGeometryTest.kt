package com.fullselfbrowsing.phone.indicator

import com.fullselfbrowsing.phone.indicator.PillGeometry.Area
import com.fullselfbrowsing.phone.indicator.PillGeometry.Point
import com.fullselfbrowsing.phone.indicator.PillGeometry.Stage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The pill's shapes, slots and drag, from the extension's `_render`, `slot()` and `pill-position.js`. */
class PillGeometryTest {
    /** A 412 by 915 dp phone with a 24 dp status bar and a 48 dp navigation bar. */
    private val area = PillGeometry.area(412f, 915f, 0f, 24f, 0f, 48f)

    @Test
    fun theShapesAreTheExtensions() {
        assertEquals(PillGeometry.Size(56f, 36f), PillGeometry.size(Stage.SEED, 0f, 0f, 0f))
        // 12 + 32 + 10 + timer + 14, and 21 + the name when there is one, and 20 for the check.
        assertEquals(92f, PillGeometry.headWidth(false, 0f, false, 24f), 0f)
        assertEquals(153f, PillGeometry.headWidth(true, 40f, false, 24f), 0f)
        assertEquals(173f, PillGeometry.headWidth(true, 40f, true, 24f), 0f)
        assertEquals(58f, PillGeometry.fullHeight(1), 0f)
        assertEquals(75f, PillGeometry.fullHeight(2), 0f)
        assertEquals(153f, PillGeometry.fullWidth(153f, 100f, 300f), 0f)
        assertEquals(226f, PillGeometry.fullWidth(153f, 200f, 300f), 0f)
        assertEquals(300f, PillGeometry.fullWidth(153f, 400f, 300f), 0f)
    }

    @Test
    fun theCapIsEightyPercentOfThePortraitWidthAndTheLineRuleMovesWithIt() {
        assertEquals(329.6f, PillGeometry.cap(412f, 915f, area), .01f)
        // Turned sideways the cap stays the portrait one.
        assertEquals(329.6f, PillGeometry.cap(915f, 412f, PillGeometry.area(915f, 412f, 48f, 24f, 0f, 0f)), .01f)
        // Never wider than the safe area.
        assertEquals(200f, PillGeometry.cap(412f, 915f, Area(16f, 24f, 216f, 867f)), 0f)
        assertEquals(1, PillGeometry.lines(299.6f, 329.6f))
        assertEquals(2, PillGeometry.lines(299.7f, 329.6f))
    }

    @Test
    fun theStageFollowsTheBeats() {
        assertEquals(Stage.SEED, PillGeometry.stage(0, 0, false, true))
        assertEquals(Stage.HEAD, PillGeometry.stage(1, 0, false, true))
        assertEquals(Stage.FULL, PillGeometry.stage(2, 0, false, true))
        assertEquals(Stage.HEAD, PillGeometry.stage(2, 0, true, true))
        assertEquals(Stage.HEAD, PillGeometry.stage(2, 0, false, false))
        assertEquals(Stage.HEAD, PillGeometry.stage(2, 1, false, true))
        assertEquals(Stage.SEED, PillGeometry.stage(2, 2, false, true))
        assertEquals(Stage.SEED, PillGeometry.stage(2, 3, false, true))
    }

    @Test
    fun theSafeAreaKeepsSixteenFromEveryEdge() {
        assertEquals(Area(16f, 24f, 396f, 867f), area)
        assertEquals(Area(16f, 16f, 396f, 899f), PillGeometry.area(412f, 915f, 0f, 0f, 0f, 0f))
    }

    @Test
    fun twoEdgesBothCentredWithTheCentreClamped() {
        val w = 100f
        val h = 36f
        assertEquals(Point(140f, 0f), PillGeometry.slot(PillPosition.TOP, area, w, h, 206f))
        assertEquals(Point(140f, 807f), PillGeometry.slot(PillPosition.BOTTOM, area, w, h, 206f))
        // A centre that would push the pill out of the area is kept inside it.
        val lopsided = Area(300f, 24f, 396f, 867f)
        assertEquals(0f, PillGeometry.slot(PillPosition.TOP, lopsided, 80f, h, 206f).x, 0f)
    }

    @Test
    fun thePillGrowsAwayFromItsEdge() {
        assertEquals(Point(100f, 0f), PillGeometry.origin(PillPosition.TOP, 200f, 58f))
        assertEquals(Point(100f, 58f), PillGeometry.origin(PillPosition.BOTTOM, 200f, 58f))
        assertEquals(-16f, PillGeometry.enterY(PillPosition.TOP), 0f)
        assertEquals(16f, PillGeometry.enterY(PillPosition.BOTTOM), 0f)
        assertEquals(-6f, PillGeometry.detailY(PillPosition.TOP), 0f)
        assertEquals(6f, PillGeometry.detailY(PillPosition.BOTTOM), 0f)
    }

    @Test
    fun aPressBecomesADragAfterSixAndFollowsInsideTheArea() {
        assertFalse(PillGeometry.dragging(100f, 100f, 105.9f, 100f))
        assertTrue(PillGeometry.dragging(100f, 100f, 106f, 100f))
        assertTrue(PillGeometry.dragging(100f, 100f, 104f, 105f))
        assertEquals(Point(84f, 476f), PillGeometry.follow(110f, 510f, 10f, 10f, 100f, 36f, area))
        assertEquals(Point(0f, 0f), PillGeometry.follow(-50f, -50f, 10f, 10f, 100f, 36f, area))
        assertEquals(Point(280f, 807f), PillGeometry.follow(900f, 2000f, 10f, 10f, 100f, 36f, area))
    }

    @Test
    fun theNearestEdgeWinsAndTheTopWinsATie() {
        assertEquals(PillPosition.BOTTOM, PillGeometry.nearest(Point(30f, 700f), area, 100f, 36f, 206f))
        assertEquals(PillPosition.TOP, PillGeometry.nearest(Point(150f, 40f), area, 100f, 36f, 206f))
        assertEquals(PillPosition.TOP, PillGeometry.nearest(Point(140f, 403.5f), area, 100f, 36f, 206f))
        assertEquals(PillPosition.BOTTOM, PillGeometry.nearest(Point(140f, 404f), area, 100f, 36f, 206f))
    }

    @Test
    fun theTouchTargetIsAtLeastFortyFourTallAboutThePill() {
        assertEquals(Area(10f, 16f, 110f, 60f), PillGeometry.hitArea(10f, 20f, 100f, 36f))
        assertEquals(Area(10f, 20f, 110f, 95f), PillGeometry.hitArea(10f, 20f, 100f, 75f))
    }

    @Test
    fun theSavedEdgeAndTheEarlierSettings() {
        assertEquals(PillPosition.TOP, PillPosition.DEFAULT)
        assertEquals(listOf("top", "bottom"), PillPosition.entries.map { it.key })
        assertEquals(PillPosition.BOTTOM, PillPosition.stored("bottom", false))
        assertEquals(PillPosition.TOP, PillPosition.stored("top", true))
        // The six keys a build kept for a few hours on 2026-12-16 read as their edge.
        assertEquals(PillPosition.BOTTOM, PillPosition.stored("bottom-center", false))
        assertEquals(PillPosition.BOTTOM, PillPosition.stored("bottom-left", false))
        assertEquals(PillPosition.TOP, PillPosition.stored("top-right", true))
        // Before that, a switch.
        assertEquals(PillPosition.BOTTOM, PillPosition.stored(null, true))
        assertEquals(PillPosition.TOP, PillPosition.stored(null, false))
        assertEquals(PillPosition.TOP, PillPosition.stored("middle", false))
        assertEquals(PillPosition.BOTTOM, PillPosition.stored("middle", true))
        assertEquals(PillPosition.TOP, PillPosition.of("middle"))
        assertEquals(PillPosition.BOTTOM, PillPosition.of("bottom"))
    }

    @Test
    fun theTimerTakesTheRoomLeftAndOverflowsAtTheMinimumGap() {
        // A 200 wide head with no name: the timer sits at the right padding.
        assertEquals(200f - 14f - 24f, PillGeometry.timeX(200f, false, 0f, false, 24f), .001f)
        // Narrower than the row: the gap stays at 10.
        assertEquals(12f + 32f + 10f, PillGeometry.timeX(40f, false, 0f, false, 24f), .001f)
    }
}
