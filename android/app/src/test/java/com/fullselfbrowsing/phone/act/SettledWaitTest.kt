package com.fullselfbrowsing.phone.act

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SettledWaitTest {
    @Test
    fun aChangeThatLandsLateIsCaught() {
        val clock = InstantSettle()
        val wait = SettledWait({ if (clock.now() >= 800) "after" else "before" }, clock)
        assertEquals("after", wait.await("before"))
        // It waited for the screen to go quiet after the change, then returned.
        assertTrue(clock.now() in 800L..1_200L)
    }

    @Test
    fun theWaitEndsWhenTheScreenHasBeenQuietForTheWindow() {
        // Quick task 261225-j9n. On the fixed grid this took two whole samples after the change, 200 ms.
        val clock = InstantSettle()
        val wait = SettledWait({ if (clock.now() >= 800) "after" else "before" }, clock)
        assertEquals("after", wait.await("before"))
        assertEquals(800 + SettledWait.QUIET_MS, clock.now())
    }

    @Test
    fun aReadThatTakesTimeIsNotFollowedByAWholeSample() {
        // Each read takes 20 ms, as on a phone.
        val clock = InstantSettle()
        val ends = ArrayList<Long>()
        var seen = -1L
        val wait = SettledWait({
            val shown = if (clock.now() >= 800) "after" else "before"
            clock.sleep(20)
            if (shown == "after" && seen < 0) seen = clock.now()
            ends.add(clock.now())
            shown
        }, clock)
        assertEquals("after", wait.await("before"))
        // The read a sample later finds the screen the same, but too early. The next one starts as the quiet
        // window ends, so the wait is the window and one read long. It was two samples and two reads.
        assertEquals(listOf(seen, seen + 120, seen + SettledWait.QUIET_MS + 20), ends.filter { it >= seen })
        assertEquals(seen + SettledWait.QUIET_MS + 20, clock.now())
    }

    @Test
    fun aSlowReadStillEndsTheWaitAtOnce() {
        // A read of 60 ms ends more than the quiet window after the change was seen, so it is the last one.
        val clock = InstantSettle()
        var reads = 0
        val wait = SettledWait({
            val shown = if (clock.now() >= 300) "after" else "before"
            clock.sleep(60)
            reads++
            shown
        }, clock)
        assertEquals("after", wait.await("before"))
        // Reads end at 60, 220, 380 (the change) and 540.
        assertEquals(4, reads)
        assertEquals(540L, clock.now())
    }

    @Test
    fun aScreenThatChangesAgainInTheWindowIsWaitedFor() {
        val clock = InstantSettle()
        val wait = SettledWait({
            when {
                clock.now() < 200 -> "before"
                clock.now() < 320 -> "opening"
                else -> "open"
            }
        }, clock)
        // "opening" is seen at 200, is the same at 300, and at 350 the screen is "open": the window starts again.
        assertEquals("open", wait.await("before"))
        assertEquals(350 + SettledWait.QUIET_MS, clock.now())
    }

    @Test
    fun aScreenSwitchGetsTheLongerWindow() {
        val clock = InstantSettle()
        val wait = SettledWait({ if (clock.now() >= 1_600) "launched" else "launcher" }, clock)
        assertEquals("launched", wait.await("launcher", SettledWait.firstChangeFor("navigate", null)))
        val short = InstantSettle()
        val missed = SettledWait({ if (short.now() >= 1_600) "launched" else "launcher" }, short)
        assertEquals("launcher", missed.await("launcher", SettledWait.firstChangeFor("click", null)))
    }

    @Test
    fun anActionThatChangesNothingCostsOnlyTheFirstWindow() {
        val clock = InstantSettle()
        assertEquals("same", SettledWait({ "same" }, clock).await("same"))
        assertEquals(SettledWait.FIRST_CHANGE_MS, clock.now())
    }

    @Test
    fun aScreenThatNeverSettlesStopsAtTheCap() {
        val clock = InstantSettle()
        var frame = 0
        val result = SettledWait({ "frame ${frame++}" }, clock).await("before")
        assertTrue(result.startsWith("frame "))
        assertEquals(SettledWait.MAX_MS, clock.now())
    }

    @Test
    fun anEmptySampleNeverCountsAsTheAnswer() {
        val clock = InstantSettle()
        assertEquals("before", SettledWait({ "" }, clock).await("before"))
    }

    @Test
    fun aFailedReadAfterAChangeKeepsTheChange() {
        // Review WR-06: "B" then a failed read used to answer with the screen from before the action.
        val clock = InstantSettle()
        val wait = SettledWait({ if (clock.now() < 120) "B" else "" }, clock)
        assertEquals("B", wait.await("A"))
        // The failed reads were reached: the wait went on past the first quiet window.
        assertTrue(clock.now() > SettledWait.QUIET_MS)
        val late = InstantSettle()
        val flicker = SettledWait({ if (late.now() in 120L until 260L) "" else "C" }, late)
        assertEquals("C", flicker.await("A"))
        assertTrue(late.now() > 260)
    }

    @Test
    fun theRealClockNeverRunsBackwards() {
        val clock = RealSettle()
        val first = clock.now()
        clock.sleep(2)
        assertTrue(clock.now() >= first)
    }

    @Test
    fun windowsFollowTheTool() {
        assertEquals(SettledWait.NAVIGATION_FIRST_CHANGE_MS, SettledWait.firstChangeFor("open_tab", null))
        assertEquals(SettledWait.NAVIGATION_FIRST_CHANGE_MS, SettledWait.firstChangeFor("go_back", null))
        assertEquals(SettledWait.NAVIGATION_FIRST_CHANGE_MS, SettledWait.firstChangeFor("keyPress", "Home"))
        assertEquals(SettledWait.NAVIGATION_FIRST_CHANGE_MS, SettledWait.firstChangeFor("keyPress", "recents"))
        // Escape goes to the focused app as a key, not to the system as Back.
        assertEquals(SettledWait.FIRST_CHANGE_MS, SettledWait.firstChangeFor("keyPress", "Escape"))
        assertEquals(SettledWait.FIRST_CHANGE_MS, SettledWait.firstChangeFor("keyPress", "Enter"))
        assertEquals(SettledWait.FIRST_CHANGE_MS, SettledWait.firstChangeFor("click", null))
    }
}
