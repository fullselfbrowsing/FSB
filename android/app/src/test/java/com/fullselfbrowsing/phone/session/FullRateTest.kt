package com.fullselfbrowsing.phone.session

import com.fullselfbrowsing.phone.session.FullRate.Mode
import org.junit.Assert.assertEquals
import org.junit.Test

/** The frame rate FSB asks for over a locked phone (quick task 261223-32z). */
class FullRateTest {
    @Test
    fun itIsTheHighestTheDisplayHasAtItsSize() {
        // The owner's S24, whatever the rate it is at just then.
        val s24 = listOf(120f, 80f, 60f, 48f, 30f, 24f, 10f).map { Mode(1080, 2340, it) }
        for (now in s24) assertEquals(120f, FullRate.of(now, s24), 0f)
        assertEquals(60f, FullRate.of(Mode(1080, 1920, 60f), listOf(Mode(1080, 1920, 60f))), 0f)
    }

    @Test
    fun itNeverAsksForAnotherResolution() {
        val modes = listOf(Mode(1440, 3120, 60f), Mode(1080, 2340, 60f), Mode(1080, 2340, 120f), Mode(720, 1560, 144f))
        assertEquals(60f, FullRate.of(modes[0], modes), 0f)
        assertEquals(120f, FullRate.of(modes[1], modes), 0f)
    }

    @Test
    fun aDisplayThatSaysNothingGivesNone() {
        assertEquals(0f, FullRate.of(Mode(1080, 2340, 60f), emptyList()), 0f)
        assertEquals(0f, FullRate.of(null), 0f)
    }
}
