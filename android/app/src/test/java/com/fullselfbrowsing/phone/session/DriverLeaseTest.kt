package com.fullselfbrowsing.phone.session

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quick task 261221-5vr: one agent drives the phone at a time. */
class DriverLeaseTest {
    private var now = 1_000L
    private val lease = DriverLease()

    private fun refused(type: String, tool: String? = null, agent: String? = "a") = lease.refuses(type, tool, agent, now)
    private fun act(tool: String, agent: String? = "a") = refused("mcp:execute-action", tool, agent)
    private fun read(agent: String? = "a") = refused("mcp:get-page-snapshot", agent = agent)

    @Test
    fun aCallThatActsTakesThePhoneAndEveryOtherAgentIsRefused() {
        assertFalse(act("click"))
        for (agent in listOf("b", null, "")) {
            assertTrue("$agent", act("click", agent))
            assertTrue("$agent", read(agent))
            assertTrue("$agent", refused("mcp:task-status", "complete_task", agent))
            assertTrue("$agent", refused("mcp:fill-credential", agent = agent))
        }
        assertTrue(refused("mcp:trigger", agent = "b"))
        assertTrue(refused("mcp:get-settings", agent = "b"))
        assertFalse("the holder goes on", read())
        assertFalse(act("type"))
    }

    /** Quick task 261221-8yq: the usage beat's active agent count. */
    @Test
    fun thePhoneIsHeldWhileItsAgentIsNotIdle() {
        assertFalse(lease.held(now))
        read()
        assertFalse("a read takes nothing", lease.held(now))
        act("click")
        assertTrue(lease.held(now))
        assertTrue(lease.held(now + DriverLease.IDLE_MS - 1))
        assertFalse(lease.held(now + DriverLease.IDLE_MS))
        assertTrue("asking changed nothing", lease.held(now))
        refused("mcp:task-status", "complete_task")
        assertFalse(lease.held(now))
        act("click")
        lease.clear()
        assertFalse(lease.held(now))
        // An agent with no name holds it too.
        act("click", null)
        assertTrue(lease.held(now))
    }

    /** Quick task 261223-uld: an update restarts FSB, so it waits for an agent that only reads too. */
    @Test
    fun aReadUsesThePhoneThoughItHoldsNothing() {
        assertFalse(lease.inUse(now))
        read("b")
        assertFalse(lease.held(now))
        assertTrue(lease.inUse(now + DriverLease.IDLE_MS - 1))
        assertFalse(lease.inUse(now + DriverLease.IDLE_MS))
        refused("mcp:task-status", "complete_task", "b")
        assertFalse("its task is over", lease.inUse(now))
        // The hub's own checks, and the listings it asks for with no agent's name, are nobody's work.
        for (type in listOf("mcp:ping", "mcp:get-diagnostics")) refused(type)
        refused("mcp:list-sessions", agent = null)
        assertFalse(lease.inUse(now))
        act("click")
        assertTrue(lease.inUse(now))
        // Another agent's task ends, and the holder goes on.
        refused("mcp:task-status", "complete_task", "b")
        assertTrue(lease.inUse(now))
        lease.clear()
        assertFalse(lease.inUse(now))
    }

    @Test
    fun theConnectionChecksAndListTabsAlwaysPass() {
        act("click")
        for (type in listOf("mcp:ping", "mcp:get-diagnostics", "mcp:get-tabs")) assertFalse(type, refused(type, agent = "b"))
        // A diagnostics call of the holder's own keeps nothing: the hub sends one for list_browsers on its own.
        now += DriverLease.IDLE_MS - 1
        assertFalse(refused("mcp:get-diagnostics"))
        now += 1
        assertFalse(act("click", "b"))
    }

    @Test
    fun aListingTheServerSendsWithNoNameIsNobodysAndPasses() {
        // tools/vault.ts and tools/observability.ts name no agent, so the holder's own list_credentials looks like this.
        act("click")
        for (type in listOf("mcp:list-credentials", "mcp:list-payments", "mcp:get-logs", "mcp:list-sessions", "mcp:get-session", "mcp:search-memory")) {
            assertFalse(type, refused(type, agent = null))
            assertTrue(type, refused(type, agent = "b"))
        }
        assertFalse("and the holder still holds it", act("click"))
        assertTrue(act("click", "b"))
    }

    @Test
    fun readsNeverTakeThePhone() {
        for (type in CallClass.READS) assertFalse(type, refused(type, agent = "a"))
        for (tool in listOf("getText", "getAttribute", "capture_screenshot")) assertFalse(tool, act(tool, "a"))
        assertFalse(refused("mcp:get-tabs"))
        assertFalse(refused("mcp:search-memory"))
        assertFalse(refused("mcp:task-status", "complete_task"))
        assertFalse("nobody holds it", act("click", "b"))
        assertTrue(act("click", "a"))
    }

    @Test
    fun everyOtherActionAWakeAndAnOwnersCallTakeIt() {
        val calls = listOf(
            "mcp:execute-action" to "navigate", "mcp:execute-action" to "open_tab", "mcp:execute-action" to "switch_tab",
            "mcp:execute-action" to "close_tab", "mcp:execute-action" to "keyPress", "mcp:execute-action" to "cdpClickAt",
            "mcp:execute-action" to "scroll", "mcp:go-back" to null, "mcp:fill-credential" to null,
            "mcp:use-payment-method" to null, "mcp:capabilities-invoke" to null,
        )
        for ((type, tool) in calls) {
            val fresh = DriverLease()
            assertFalse(fresh.refuses(type, tool, "a", now))
            assertTrue("$type $tool", fresh.refuses("mcp:execute-action", "click", "b", now))
        }
    }

    @Test
    fun theHoldersTaskEndLetsItGo() {
        for (tool in listOf("complete_task", "partial_task", "fail_task")) {
            assertFalse(act("click", "a"))
            assertTrue(refused("mcp:task-status", tool, "b"))
            assertTrue("another agent's end changes nothing", act("click", "b"))
            assertFalse(refused("mcp:task-status", tool, "a"))
            assertFalse(tool, act("click", "b"))
            assertFalse(refused("mcp:task-status", tool, "b"))
        }
    }

    @Test
    fun twoQuietMinutesLetItGoAndAnyCallOfTheHoldersKeepsIt() {
        act("click")
        now += DriverLease.IDLE_MS - 1
        assertTrue(act("click", "b"))
        assertFalse("a read keeps it", read())
        now += DriverLease.IDLE_MS - 1
        assertTrue("and a refused call did not", act("click", "b"))
        now += 1
        assertFalse(act("click", "b"))
        assertTrue(act("click", "a"))
    }

    @Test
    fun aHolderThatWentQuietAndOnlyReadsAgainDoesNotTakeItBack() {
        act("click")
        now += DriverLease.IDLE_MS
        assertFalse(read())
        assertFalse(act("click", "b"))
    }

    @Test
    fun aDroppedSocketLetsItGo() {
        act("click")
        lease.clear()
        assertFalse(act("click", "b"))
    }

    @Test
    fun callsWithNoNameAreOneAgent() {
        assertFalse(act("click", null))
        assertFalse(act("click", ""))
        assertFalse(read(null))
        assertTrue(act("click", "a"))
        assertFalse(refused("mcp:task-status", "complete_task", null))
        assertFalse(act("click", "a"))
    }

    /** Phase 14: the phone's own voice autopilot holds it for as long as voice is on. */
    @Test
    fun theVoiceAutopilotHoldsItUntilItLetsGo() {
        var changes = 0
        lease.onHolder = { changes += 1 }
        assertTrue(lease.pin("fsb-voice", now))
        assertTrue(lease.held(now + 10 * DriverLease.IDLE_MS))
        assertEquals("it is no terminal's agent", 0L, lease.heldByTerminal(now))
        now += 10 * DriverLease.IDLE_MS
        assertTrue(act("click"))
        assertTrue(read())
        assertTrue("a task end of another's changes nothing", refused("mcp:task-status", "complete_task"))
        lease.clear()
        assertTrue("nor does a dropped socket", lease.held(now))
        lease.unpin()
        assertFalse(lease.held(now))
        assertEquals("the terminals' agents changed nothing", 0, changes)
        assertFalse(act("click"))
        assertEquals(1, changes)
    }

    @Test
    fun aTerminalsAgentKeepsItFromTheVoiceAutopilotAndSaysForHowLong() {
        var changes = 0
        lease.onHolder = { changes += 1 }
        act("click")
        assertEquals(DriverLease.IDLE_MS, lease.heldByTerminal(now))
        assertFalse(lease.pin("fsb-voice", now))
        lease.unpin()
        now += 1_000
        assertEquals("letting go what was never held changes nothing", DriverLease.IDLE_MS - 1_000, lease.heldByTerminal(now))
        now += DriverLease.IDLE_MS
        assertEquals(0L, lease.heldByTerminal(now))
        assertTrue(lease.pin("fsb-voice", now))
        lease.unpin()
        act("click")
        refused("mcp:task-status", "complete_task")
        assertEquals("taken, taken again and ended", 3, changes)
    }

    @Test
    fun noTerminalPassesForTheVoiceAutopilotByTakingItsName() {
        assertTrue(lease.pin("fsb-voice", now))
        assertTrue(lease.refuses("mcp:execute-action", "click", "fsb-voice", now))
        assertTrue(lease.refuses("mcp:task-status", "complete_task", "fsb-voice", now))
        assertTrue(lease.held(now))
    }
}
