package com.fullselfbrowsing.phone.record

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Review WR-03 of quick task 261216-11l: agents that take turns do not end each other's session. */
class RunFollowerTest {
    @Test
    fun onlyTheSameAgentsNewRunEndsTheSession() {
        val runs = RunFollower()
        assertFalse(runs.follow("agent-a", "run-1"))
        assertFalse(runs.follow("agent-b", "run-9"))
        assertFalse(runs.follow("agent-a", "run-1"))
        assertFalse(runs.follow("agent-b", "run-9"))
        assertTrue(runs.follow("agent-a", "run-2"))
        assertFalse(runs.follow("agent-b", "run-9"))
    }

    @Test
    fun aMissingOrOversizedRunIsIgnored() {
        val runs = RunFollower()
        assertFalse(runs.follow("agent-a", "run-1"))
        assertFalse(runs.follow("agent-a", null))
        assertFalse(runs.follow("agent-a", " "))
        assertFalse(runs.follow("agent-a", "x".repeat(129)))
        assertTrue(runs.follow("agent-a", "run-2"))
        // A frame with no agent id is its own agent.
        assertFalse(runs.follow(null, "run-3"))
        assertTrue(runs.follow(null, "run-4"))
    }

    @Test
    fun forgettingStartsAgainAndTheMapIsBounded() {
        val runs = RunFollower(maxAgents = 2)
        runs.follow("a", "1")
        runs.follow("b", "1")
        runs.follow("c", "1")
        // "a" was dropped to keep the bound, so its next run is a first run.
        assertFalse(runs.follow("a", "2"))
        runs.clear()
        assertFalse(runs.follow("b", "2"))
    }
}
