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
        val wait = SettledWait({ if (clock.now() < 300) "B" else "" }, clock)
        assertEquals("B", wait.await("A"))
        val late = InstantSettle()
        val flicker = SettledWait({ if (late.now() in 200L until 400L) "" else "C" }, late)
        assertEquals("C", flicker.await("A"))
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
