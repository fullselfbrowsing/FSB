package com.fullselfbrowsing.phone.indicator

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The pill's spawn starts on its first frame in view. On the S24 (2026-12-16) the overlay's first
 * frames reached the display about 130 ms after the spawn was asked for. The pop ran out unseen.
 */
class FirstFrameClockTest {
    @Test
    fun theClockWaitsAtTheStartUntilAFrameIsDrawnInView() {
        val clock = FirstFrameClock()
        clock.start(1_000L)
        // A state applied before the first frame lands at the start.
        assertEquals(1_000L, clock.at(1_000L))
        // Frames drawn while held clear do not count: the clock stays at the start.
        assertEquals(1_000L, clock.frame(1_050L, inView = false))
        assertEquals(1_000L, clock.frame(1_100L, inView = false))
        // The first frame in view is the spawn's first frame.
        assertEquals(1_000L, clock.frame(1_130L, inView = true))
        assertEquals(130L, clock.lag)
        // From then on it runs, trailing the frame clock by the wait, held frames included.
        assertEquals(1_016L, clock.frame(1_146L, inView = true))
        assertEquals(1_070L, clock.frame(1_200L, inView = false))
        assertEquals(1_400L, clock.at(1_530L))
    }

    @Test
    fun aFirstFrameInViewAtOnceCostsNothing() {
        val clock = FirstFrameClock()
        clock.start(5_000L)
        assertEquals(5_000L, clock.frame(5_000L, inView = true))
        assertEquals(0L, clock.lag)
        assertEquals(5_008L, clock.frame(5_008L, inView = true))
    }

    @Test
    fun aNewStartForgetsTheLastWait() {
        val clock = FirstFrameClock()
        clock.start(1_000L)
        clock.frame(1_200L, inView = true)
        assertEquals(200L, clock.lag)
        clock.start(9_000L)
        assertEquals(0L, clock.lag)
        assertEquals(9_000L, clock.at(9_000L))
        assertEquals(9_000L, clock.frame(9_040L, inView = true))
        assertEquals(40L, clock.lag)
    }

    @Test
    fun aFrameStampedBeforeTheStartNeverRunsTheClockBackwards() {
        val clock = FirstFrameClock()
        clock.start(2_000L)
        // A frame whose time was taken just before the start: no negative wait.
        assertEquals(1_990L, clock.frame(1_990L, inView = true))
        assertEquals(0L, clock.lag)
    }
}
