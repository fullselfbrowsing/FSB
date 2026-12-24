package com.fullselfbrowsing.phone.act

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quick task 261221-6gm: which browser tab a web address opens in. */
class WebTabsTest {
    private var made = 0
    private val tabs = WebTabs { "t${++made}" }

    @Test
    fun anAgentKeepsItsTabUntilItAsksForANewOne() {
        assertEquals("t1", tabs.idFor("a", fresh = false))
        assertEquals("t1", tabs.idFor("a", fresh = false))
        assertEquals("t2", tabs.idFor("a", fresh = true))
        assertEquals("t2", tabs.idFor("a", fresh = false))
        // An agent with no name is one of its own.
        assertEquals("t3", tabs.idFor(null, fresh = false))
        assertEquals("t3", tabs.idFor(null, fresh = false))
        assertEquals("t2", tabs.idFor("a", fresh = false))
    }

    @Test
    fun onlyAFewAgentsAreRememberedAndTheLeastRecentGoesFirst() {
        for (n in 0 until 16) tabs.idFor("agent$n", fresh = false)
        tabs.idFor("agent0", fresh = false)
        tabs.idFor("one more", fresh = false)
        assertEquals("t1", tabs.idFor("agent0", fresh = false))
        assertNotEquals("t2", tabs.idFor("agent1", fresh = false))
    }

    @Test
    fun theIdsAreNeverUsedAgain() {
        // After a restart an id from before it would replace the page in a tab the owner may still want.
        val first = WebTabs().idFor("a", fresh = false)
        assertNotEquals(first, WebTabs().idFor("a", fresh = false))
        assertTrue(first.startsWith("com.fullselfbrowsing.phone.tab."))
    }
}
