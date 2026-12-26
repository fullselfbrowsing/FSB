package com.fullselfbrowsing.phone.telemetry

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The token totals of voice tasks: one receipt a task, which waits for a terminal (owner, 2026-12-26). */
class TaskReporterTest {
    private val store = MemoryTelemetryStore()
    private val switches = Switches(store)
    private val post = FakePost(store)
    private val ids = Ids()

    /** 2026-12-26, 10:15:42 UTC. */
    private var now = 1_798_280_142_000L
    private val reporter = TaskReporter(store, switches.gate, InstallIdentity(store) { INSTALL_ID }, post, { now }, ids::next)

    private fun waiting(): List<JSONObject> = store.map[TelemetryStore.TASKS]?.let { JSONArray(it).objects() }.orEmpty()
    private fun sent() = post.sent.map { JSONObject(it.json) }
    private fun tokens(of: List<JSONObject>) = of.map { it.getLong("tokens") }

    @Test
    fun theFixtureIsWhatIsSent() {
        // tests/server-session-tokens.test.js puts the same file to the server's own rules.
        reporter.ended(41_200, 30_500, whole = true)
        now += 3 * 60_000
        reporter.ended(900, 200, whole = false)
        reporter.flush()
        assertEquals(List(2) { "https://full-selfbrowsing.com/api/telemetry/tasks/v1" }, post.sent.map { it.url })
        val fixture = JSONArray(javaClass.getResource("/telemetry/task-receipts.json")!!.readText())
        assertEquals(plain(fixture), sent().map(::plain))
        assertEquals("nothing is left once the server has them", 0, waiting().size)
    }

    @Test
    fun aReceiptWaitsForABeatAndGoesOnce() {
        reporter.ended(500, 0, whole = true)
        assertEquals("a task alone sends nothing", 0, post.sent.size)
        assertFalse("the install's id is not kept with it", INSTALL_ID in store.map.getValue(TelemetryStore.TASKS))
        // The process ended meanwhile. The next one reads it from the store.
        TaskReporter(store, switches.gate, InstallIdentity(store) { INSTALL_ID }, post, { now }, ids::next).flush()
        assertEquals(listOf(500L), tokens(sent()))
        reporter.flush()
        assertEquals(1, post.sent.size)
    }

    @Test
    fun whatDoesNotGetThroughWaitsWithItsIdAndNothingAfterItIsTried() {
        repeat(3) { reporter.ended(100L + it, 0, whole = true) }
        for (answer in listOf(Outcome.NeverLeft, Outcome.Lost, Outcome.Answered(429), Outcome.Answered(503), Outcome.Answered(302))) {
            post.sent.clear()
            post.answer = answer
            reporter.flush()
            assertEquals("$answer", 1, post.sent.size)
            assertEquals("$answer", 3, waiting().size)
        }
        val first = sent().single().getString("task_id")
        post.sent.clear()
        post.answer = Outcome.Answered(204)
        reporter.flush()
        assertEquals("the same id, so the server counts it once", first, sent().first().getString("task_id"))
        assertEquals(listOf(100L, 101L, 102L), tokens(sent()))
        assertEquals(0, waiting().size)
    }

    @Test
    fun oneTheServerWillNeverTakeDoesNotHoldTheOthersUp() {
        for (status in listOf(400, 422)) {
            reporter.ended(1, 0, whole = true)
            reporter.ended(2, 0, whole = true)
            post.answer = Outcome.Answered(status)
            reporter.flush()
            assertEquals("$status", 0, waiting().size)
        }
        assertEquals(4, post.sent.size)
    }

    @Test
    fun afterSevenDaysWithoutATerminalItGoesUnsent() {
        reporter.ended(100, 0, whole = true)
        now += 24 * 60 * 60_000L
        reporter.ended(200, 0, whole = true)
        now += 6 * 24 * 60 * 60_000L + 1
        reporter.flush()
        assertEquals(listOf(200L), tokens(sent()))
        reporter.ended(300, 0, whole = true)
        now += 8 * 24 * 60 * 60_000L
        reporter.flush()
        assertEquals("and leaves the phone", null, store.map[TelemetryStore.TASKS])
        assertEquals(1, post.sent.size)
    }

    @Test
    fun aBeatSendsTwentyFiveAndAtMostTwoHundredWait() {
        repeat(230) { reporter.ended(it + 1L, 0, whole = true) }
        assertEquals((31L..230L).toList(), tokens(waiting()))
        reporter.flush()
        assertEquals((31L..55L).toList(), tokens(sent()))
        assertEquals(175, waiting().size)
    }

    @Test
    fun aTaskThatUsedNothingHasNoReceiptAndTheNumbersKeepToTheServersLimits() {
        reporter.ended(0, 0, whole = true)
        reporter.ended(-5, 0, whole = false)
        assertNull(store.map[TelemetryStore.TASKS])
        reporter.ended(5_000_000_000, 6_000_000_000, whole = true)
        reporter.ended(10, 25, whole = true)
        reporter.ended(10, -1, whole = true)
        assertEquals(listOf(1_000_000_000L to 1_000_000_000L, 10L to 10L, 10L to 0L), waiting().map { it.getLong("tokens") to it.getLong("cached") })
    }

    @Test
    fun theUsageSwitchDecidesAndAFlipTakesWhatWaits() {
        reporter.ended(100, 0, whole = true)
        switches.usage = false
        reporter.flush()
        reporter.ended(200, 0, whole = true)
        assertEquals("nothing is sent, kept or counted while it is off", 0, waiting().size + post.sent.size)
        switches.usage = true
        reporter.flush()
        assertEquals("nor anything from before", 0, post.sent.size)

        // The diagnostics switch is another one.
        reporter.ended(300, 0, whole = true)
        switches.failures = false
        reporter.flush()
        assertEquals(listOf(300L), tokens(sent()))

        // A flip at the last moment holds the POST back, and what waited is gone with it.
        reporter.ended(400, 0, whole = true)
        reporter.ended(500, 0, whole = true)
        post.before = { switches.usage = false }
        reporter.flush()
        assertEquals(1, post.sent.size)
        assertEquals(0, waiting().size)
    }

    @Test
    fun aTaskThatEndsWhileOthersAreSentIsNotLost() {
        reporter.ended(100, 0, whole = true)
        post.before = { if (post.sent.isEmpty()) reporter.ended(200, 0, whole = true) }
        reporter.flush()
        assertEquals(listOf(100L), tokens(sent()))
        assertEquals(listOf(200L), tokens(waiting()))
    }

    @Test
    fun whatIsNoReceiptIsNotSent() {
        for (bad in listOf("[", "{}", "[7]", "[{\"task_id\":\"x\",\"completed_minute\":$now}]")) {
            store.map[TelemetryStore.TASKS] = bad
            reporter.flush()
            assertEquals(bad, 0, post.sent.size)
            reporter.ended(5, 0, whole = true)
            assertEquals(bad, listOf(5L), tokens(waiting()))
            store.map.remove(TelemetryStore.TASKS)
        }
    }

    @Test
    fun withoutAnInstallIdNothingGoesAndTheReceiptStays() {
        store.diskWorks = false
        reporter.ended(100, 0, whole = true)
        reporter.flush()
        assertEquals(0, post.sent.size)
        store.diskWorks = true
        reporter.flush()
        assertTrue(InstallIdentity.valid(sent().single().getString("install_uuid")))
    }
}
