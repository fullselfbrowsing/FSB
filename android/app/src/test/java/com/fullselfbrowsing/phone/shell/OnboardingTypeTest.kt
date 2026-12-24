package com.fullselfbrowsing.phone.shell

import androidx.compose.ui.layout.AlignmentLine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Plan 12-10: the onboarding's type set where CSS sets it, found on the emulator against the owner's pictures. A heading
 * set tighter than its font keeps CSS's line box, and letter spacing sits after each letter as CSS puts it.
 */
class OnboardingTypeTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    @Test fun aTightLineKeepsCssBox() {
        // `.h2` 30/34 at density 2: Compose lays one line out 71 px high, 68 of line and 3 of pad, 2 of them on top.
        val one = CssLines.box(height = 71, first = 56, last = 56, line = 68f)!!
        assertEquals(68, one.height)
        assertEquals(2, one.lift)
        // Two lines: 136 of line and the same pads.
        val two = CssLines.box(height = 139, first = 56, last = 124, line = 68f)!!
        assertEquals(136, two.height)
        assertEquals(2, two.lift)
        // `.end .h2` 38/42 at 2.625: 110.25 px of line rounds up to 111, and 7 of pad puts 4 on top.
        val end = CssLines.box(height = 118, first = 85, last = 85, line = 110.25f)!!
        assertEquals(111, end.height)
        assertEquals(4, end.lift)
        // The large wordmark, 224 at `line-height:1` and density 2: Poppins stands 1.4em, 627 px of 448.
        val vast = CssLines.box(height = 627, first = 470, last = 470, line = 448f)!!
        assertEquals(448, vast.height)
        assertEquals(90, vast.lift)
    }

    @Test fun theFitMeasuresATightLineAsItIsLaidOut() {
        // Review IN-01: a step's fit asks for the heading's height before any baseline is known. It is the whole lines in
        // the height Compose would lay out, the box the measure finds from the baselines.
        assertEquals(68, CssLines.boxHeight(71, 68f))
        assertEquals(136, CssLines.boxHeight(139, 68f))
        assertEquals(111, CssLines.boxHeight(118, 110.25f))
        assertEquals(448, CssLines.boxHeight(627, 448f))
        for (lines in 1..4) {
            val height = lines * 68 + 3
            assertEquals(CssLines.box(height, 56, 56 + (lines - 1) * 68, 68f)!!.height, CssLines.boxHeight(height, 68f))
        }
        // Looser text, a height under one line, and no line height are left as they are.
        assertEquals(48, CssLines.boxHeight(48, 48f))
        assertEquals(152, CssLines.boxHeight(152, 76f))
        assertEquals(30, CssLines.boxHeight(30, 34f))
        assertEquals(20, CssLines.boxHeight(20, 0f))
    }

    @Test fun looserTextIsLeftAsItIs() {
        // `.sub` 15.5/24 and `.h1` 32/38 stand within their lines.
        assertNull(CssLines.box(height = 48, first = 33, last = 33, line = 48f))
        assertNull(CssLines.box(height = 152, first = 52, last = 128, line = 76f))
        assertNull(CssLines.box(height = 20, first = AlignmentLine.Unspecified, last = AlignmentLine.Unspecified, line = 20f))
        assertNull(CssLines.box(height = 20, first = 15, last = 15, line = 0f))
    }

    @Test fun theSpacingLeadIsMeasured() {
        // Half before each letter and half after: 4 letters spaced 10 add 40.
        assertEquals(.5f, ObSpacing.share(plain = 100f, spaced = 140f, letters = 4, each = 10f), 0f)
        // None at the line's ends: they add 30.
        assertEquals(0f, ObSpacing.share(plain = 100f, spaced = 130f, letters = 4, each = 10f), 0f)
        // Kept within 0 to .5, and a half when there is nothing to measure.
        assertEquals(.5f, ObSpacing.share(plain = 100f, spaced = 160f, letters = 4, each = 10f), 0f)
        assertEquals(0f, ObSpacing.share(plain = 100f, spaced = 120f, letters = 4, each = 10f), 0f)
        assertEquals(.5f, ObSpacing.share(plain = 0f, spaced = 0f, letters = 0, each = 10f), 0f)
    }

    @Test fun theTightAndSpacedTextsUseThem() {
        val parts = code(repoFile("$shell/OnboardingParts.kt"))
        val screen = code(repoFile("$shell/OnboardingScreen.kt"))
        val steps = code(repoFile("$shell/OnboardingSteps.kt"))
        val heading = parts.substringAfter("internal fun ObHeading(").substringBefore("\n}\n")
        assertTrue(heading.contains(".cssLineBox(style.lineHeight)"))
        // Its intrinsic heights are the box too, which the fit reads (review IN-01).
        assertTrue(parts.contains("CssLines.boxHeight(measurable.minIntrinsicHeight(width), line.toPx())"))
        assertTrue(parts.contains("CssLines.boxHeight(measurable.maxIntrinsicHeight(width), line.toPx())"))
        assertTrue(heading.contains(".cssSpacing(style.fontSize, style.letterSpacing.value, if (display == ObDisplay.H2) ObSpacing.lead else .5f)"))
        val eyebrow = parts.substringAfter("internal fun ObEyebrow(").substringBefore("\n}\n")
        assertTrue(eyebrow.contains(".cssSpacing(11.5.sp, .14f, ObSpacing.lead)"))
        val mark = screen.substringAfter("internal fun ObMark(").substringBefore("\n}\n")
        assertTrue(mark.contains("CssLines.box(text.height, first, first, em)"))
        assertTrue(mark.contains("val end = text.width + (1f - 2f * ObSpacing.lead) * spacing"))
        assertTrue(mark.contains("text.place((-ObSpacing.lead * spacing).roundToInt(), -lift)"))
        assertTrue(mark.contains("b.place((end - .1408f * em).roundToInt(), (baseline + .0718f * em).roundToInt() - b.height)"))
        assertTrue(screen.contains("val trailing = (11f * .16f * ObSpacing.lead).sp.roundToPx()"))
        assertTrue(screen.contains(".cssSpacedBox(12.sp, .1f)"))
        assertTrue(screen.contains(".cssSpacing(11.sp, .2f, .5f)"))
        assertTrue(steps.contains(".cssSpacing(11.sp, .18f, .5f)"))
        // The rest measured after the first draw draws again.
        assertTrue(screen.contains("if (item.restAt(cx, cy, fit)) tick.longValue++"))
    }

    private fun code(file: File): String = file.readLines().filterNot { line ->
        val trimmed = line.trim()
        trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")
    }.joinToString("\n")

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
