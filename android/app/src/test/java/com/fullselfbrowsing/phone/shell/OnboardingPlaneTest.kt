package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.layout.AlignmentLine
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.constrainHeight
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * A step's plane as it measures its column (D-10; review CR-01 and CR-02), at density 1 with no insets. The column is a
 * stand-in that lays itself out as Compose's Column does with a weighted `.body`, so what the plane gives it decides
 * what the body gets.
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

        override val parentData: Any? = null
        override fun minIntrinsicHeight(width: Int) = least
        override fun maxIntrinsicHeight(width: Int) = least
        override fun minIntrinsicWidth(height: Int) = 0
        override fun maxIntrinsicWidth(height: Int) = 0

        override fun measure(constraints: Constraints): Placeable {
            given = constraints
            val shared = if (constraints.hasBoundedHeight) constraints.maxHeight else constraints.minHeight
            body = (shared - fixed).coerceAtLeast(0)
            return Laid(constraints.maxWidth, constraints.constrainHeight(fixed + body))
        }
    }

    private class Laid(width: Int, height: Int) : Placeable() {
        init {
            measuredSize = IntSize(width, height)
        }

        override fun get(alignmentLine: AlignmentLine) = AlignmentLine.Unspecified
        override fun placeAt(position: IntOffset, zIndex: Float, layerBlock: (GraphicsLayerScope.() -> Unit)?) = Unit
    }

    /** [step]'s plane in a window [width] x [height], inside its scroll: as high as the view at least, with no most. */
    private fun plane(step: ObStep, column: StepColumn, width: Int, height: Int): MeasureResult =
        with(PlanePolicy(PlanePads.of(step), .6f, WindowInsets(0, 0, 0, 0))) {
            scope.measure(listOf(column), Constraints(maxWidth = width, minHeight = height))
        }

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
}
