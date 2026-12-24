package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.layout.AlignmentLine
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.constrainHeight
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A step's plane as it measures its column (D-10; review CR-01 and CR-02), at density 1 with no insets, and in the
 * emulator check's short window with its bars (review SB-01). The column is a stand-in that lays itself out as Compose's
 * Column does with a weighted `.body`, so what the plane gives it decides what the body gets.
 */
class OnboardingPlaneTest {
    private val scope = object : MeasureScope {
        override val density = 1f
        override val fontScale = 1f
        override val layoutDirection = LayoutDirection.Ltr
    }

    /**
     * A step's column: [fixed] high of buttons under a body that takes a weight of the rest, whose content needs [least]
     * in all at any width. A Column shares out its most height among its weights, or its least height when it has no
     * most (RowColumnMeasurePolicy's `targetSpace`), as it has inside the plane's scroll.
     */
    private class StepColumn(val least: Int, val fixed: Int) : Measurable {
        var given: Constraints? = null
        var body = 0
        var laid: Laid? = null

        override val parentData: Any? = null
        override fun minIntrinsicHeight(width: Int) = least
        override fun maxIntrinsicHeight(width: Int) = least
        override fun minIntrinsicWidth(height: Int) = 0
        override fun maxIntrinsicWidth(height: Int) = 0

        override fun measure(constraints: Constraints): Placeable {
            given = constraints
            val shared = if (constraints.hasBoundedHeight) constraints.maxHeight else constraints.minHeight
            body = (shared - fixed).coerceAtLeast(0)
            return Laid(constraints.maxWidth, constraints.constrainHeight(fixed + body)).also { laid = it }
        }
    }

    private class Laid(width: Int, height: Int) : Placeable() {
        var at: IntOffset? = null

        init {
            measuredSize = IntSize(width, height)
        }

        override fun get(alignmentLine: AlignmentLine) = AlignmentLine.Unspecified
        override fun placeAt(position: IntOffset, zIndex: Float, layerBlock: (GraphicsLayerScope.() -> Unit)?) {
            at = position
        }
    }

    /** [step]'s plane in a window [width] x [height], inside its scroll: as high as the view at least, with no most. */
    private fun plane(step: ObStep, column: StepColumn, width: Int, height: Int): MeasureResult =
        with(PlanePolicy(PlanePads.of(step), .6f, WindowInsets(0, 0, 0, 0))) {
            scope.measure(listOf(column), Constraints(maxWidth = width, minHeight = height))
        }

    /**
     * The emulator check's short window (review SB-01): 696 x 720 px at density 2, 348 x 360 dp, with a 24 dp status bar
     * above and a 24 dp gesture bar below, so 312 dp between them.
     */
    private val short = object : MeasureScope {
        override val density = 2f
        override val fontScale = 1f
        override val layoutDirection = LayoutDirection.Ltr
    }
    private val bars = WindowInsets(0, 48, 0, 48)

    /** [step]'s plane in the short window, inside its scroll. */
    private fun shortPlane(step: ObStep, column: StepColumn): MeasureResult =
        with(PlanePolicy(PlanePads.of(step), .6f, bars)) { short.measure(listOf(column), Constraints(maxWidth = 696, minHeight = 720)) }

    @Test fun aStepTooTallForTheSmallestSizeScrollsWholeInsteadOfBeingCrushed() {
        // Half of a split screen, 360 x 300: Access has 300 less 68 and 74, 158 high and 300 wide, and its column needs
        // 700, so no size down to .6 fits it and the plane scrolls (UI-SPEC "Shrink to fit", step 4).
        val access = StepColumn(least = 700, fixed = 120)
        val laid = plane(ObStep.Access, access, 360, 300)
        // The column is as tall as its content, so the weighted body keeps its own height and nothing in it is measured
        // at none; it is not cut to the 38 that the view would leave it.
        assertEquals(Constraints(minWidth = 300, maxWidth = 300, minHeight = 700), access.given)
        assertEquals(580, access.body)
        // The plane holds the whole column and its padding, so its scroll reaches the last card.
        assertEquals(68 + 700 + 74, laid.height)
    }

    @Test fun aStepThatFitsIsLaidOutAtTheDesignsWidthAndDrawnSmaller() {
        // Welcome on the 360 x 640 Small page: 288 wide against the design's 312, so it is drawn at .923 and laid out at
        // 312, the design's own width, and 498 / .923, rounded (review CR-01).
        val welcome = StepColumn(least = 522, fixed = 96)
        val laid = plane(ObStep.Welcome, welcome, 360, 640)
        assertEquals(Constraints.fixed(312, 540), welcome.given)
        assertEquals(640, laid.height)
        // Access on the same phone: its height decides, 498 / 681.
        val access = StepColumn(least = 681, fixed = 120)
        plane(ObStep.Access, access, 360, 640)
        assertEquals(Constraints.fixed(410, 681), access.given)
    }

    @Test fun aScrollingPlaneEndsWithItsLastControlOverTheBarsAndTheCue() {
        // Access in the short window needs 1200 px, far over the 340 left between the header's 68 dp and the cue's 74 dp
        // inside the bars, so the plane scrolls (review SB-01).
        val access = StepColumn(least = 1200, fixed = 240)
        val laid = shortPlane(ObStep.Access, access)
        // The plane counts the bars and the layer's padding at both ends, as the fitted layout does: 48 + 136 above the
        // column and 148 + 48 under it. Its column starts 24 dp in, under the bar and the header's room.
        assertEquals(48 + 136 + 1200 + 148 + 48, laid.height)
        laid.placeChildren()
        assertEquals(IntOffset(48, 48 + 136), access.laid?.at)
        // So at the scroll's end the column's foot, with its last control, is 148 over the gesture bar: over the cue,
        // which is 14 dp over the bar and at least 44 high, as at the foot of the fitted layout.
        val end = laid.height - 720
        val foot = 48 + 136 + 1200 - end
        assertEquals(720 - 48 - 148, foot)
        assertTrue(foot <= 720 - 48 - 2 * (14 + 44))
        // Done's layer leaves 116 dp under its column.
        val done = StepColumn(least = 1200, fixed = 240)
        assertEquals(48 + 136 + 1200 + 232 + 48, shortPlane(ObStep.Done, done).height)
    }

    @Test fun focusScrollsAControlIntoTheBandItsColumnIsLaidOutIn() {
        // The check's Access, scrolled by focus to Skip: 1300 px down the 720 px plane at offset 0, and 82 high. Against the
        // window, as by default, its foot stops at the window's: half under the gesture bar, under the cue (review SB-01).
        val window = object : BringIntoViewSpec {}
        assertEquals(1300f + 82f - 720f, window.calculateScrollDistance(1300f, 82f, 720f))
        // The plane's own: Skip's foot 148 + 48 over the window's, where the column ends at the scroll's end.
        val access = PlaneInView(PlanePads.of(ObStep.Access), bars, Density(2f))
        assertEquals(1300f + 82f - (720f - 148f - 48f), access.calculateScrollDistance(1300f, 82f, 720f))
        // A control under the header is brought down to where the column starts, 68 dp under the bar.
        assertEquals(100f - (48f + 136f), access.calculateScrollDistance(100f, 50f, 720f))
        // One already in the band stays, and so does one taller than the band that covers it.
        assertEquals(0f, access.calculateScrollDistance(200f, 100f, 720f))
        assertEquals(0f, access.calculateScrollDistance(150f, 500f, 720f))
        // Done's band ends 116 dp over the bar.
        val done = PlaneInView(PlanePads.of(ObStep.Done), bars, Density(2f))
        assertEquals(1300f + 82f - (720f - 232f - 48f), done.calculateScrollDistance(1300f, 82f, 720f))
        // A window with no band left between the two is taken whole.
        assertEquals(window.calculateScrollDistance(500f, 82f, 300f), access.calculateScrollDistance(500f, 82f, 300f))
    }
}
