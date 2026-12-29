package com.fullselfbrowsing.phone.telemetry

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FailureReporterTest {
    private val store = MemoryTelemetryStore()
    private val switches = Switches(store)
    private val post = FakePost(store)
    private val reporter = FailureReporter(store, switches.gate, post, "0.1.0")
    private val stale = FailureRow("browser_action", "click", "target_not_found", method = "reference")
    private val offline = FailureRow("connection", "other", "bridge_unavailable")

    private fun stored(): List<JSONObject> = store.map[TelemetryStore.FAILURE_COUNTS]?.let { JSONArray(it).objects() }.orEmpty()
    private fun JSONObject.rows() = getJSONArray("failures").objects()
    private fun counts() = stored().flatMap { it.rows() }.map { it.getInt("count") }

    /** The [n]th of many different valid rows. */
    private fun row(n: Int): FailureRow {
        val reasons = FailureSchema.REASONS.toList()
        val tools = FailureSchema.TOOLS.toList()
        return FailureRow("setup", tools[n % tools.size], reasons[n / tools.size])
    }

    @Test
    fun theSameFailureIsOneRowCountedUp() {
        repeat(3) { reporter.record(stale) }
        reporter.record(offline)
        reporter.record(stale.copy(method = "coordinates"))
        assertEquals(listOf(3, 1, 1), counts())
        assertEquals(1, stored().size)
        val rows = JSONArray(store.map[TelemetryStore.FAILURE_COUNTS])
        rows.getJSONObject(0).getJSONArray("failures").getJSONObject(0).put("count", 65_535)
        store.map[TelemetryStore.FAILURE_COUNTS] = rows.toString()
        reporter.record(stale)
        assertEquals("no further than the schema allows", 65_535, counts().first())
    }

    @Test
    fun theFixtureIsWhatIsSent() {
        // The parity check runs FSB's own schema on this file.
        repeat(2) { reporter.record(stale) }
        reporter.record(offline)
        reporter.record(FailureRow("task", "task", "task_failed"))
        reporter.record(FailureRow("effect_verification", "click", "effect_uncertain", method = "coordinates"))
        reporter.flush()
        assertEquals("https://full-selfbrowsing.com/api/telemetry/failures/v1", post.sent.single().url)
        val fixture = javaClass.getResource("/telemetry/failure-batch.json")!!.readText()
        assertEquals(plain(JSONObject(fixture)), plain(JSONObject(post.sent.single().json)))
        assertTrue(FailureSchema.validBatch(JSONObject(post.sent.single().json)))
    }

    @Test
    fun fiftyRowsABatchAndFourBatches() {
        repeat(200) { reporter.record(row(it)) }
        assertEquals(listOf(50, 50, 50, 50), stored().map { it.rows().size })
        // Full: a new kind is dropped, one already there still counts.
        reporter.record(row(200))
        reporter.record(row(120))
        assertEquals(200, counts().size)
        assertEquals(201, counts().sum())
        // One batch a beat, the oldest first.
        reporter.flush()
        assertEquals(1, post.sent.size)
        assertEquals("click", JSONObject(post.sent[0].json).rows().first().getString("tool"))
        assertEquals(3, stored().size)
        reporter.record(row(200))
        assertEquals(4, stored().size)
    }

    @Test
    fun theBatchHasLeftTheDiskBeforeThePost() {
        reporter.record(stale)
        reporter.flush()
        assertNull(post.sent.single().disk[TelemetryStore.FAILURE_COUNTS])
        // With nothing counted, nothing is sent.
        reporter.flush()
        assertEquals(1, post.sent.size)
        // A claim that did not reach the disk sends nothing, and the count is not lost.
        reporter.record(stale)
        store.diskWorks = false
        reporter.flush()
        assertEquals(1, post.sent.size)
        assertEquals(listOf(1), counts())
        store.diskWorks = true
        reporter.flush()
        assertEquals(2, post.sent.size)
    }

    @Test
    fun aBatchComesBackOnlyWhenItNeverLeftThePhone() {
        for (answer in listOf(Outcome.Answered(200), Outcome.Answered(503), Outcome.Answered(302), Outcome.Lost)) {
            reporter.record(stale)
            post.answer = answer
            reporter.flush()
            assertEquals("$answer", 0, stored().size)
        }
        post.answer = Outcome.NeverLeft
        reporter.record(stale)
        reporter.record(offline)
        reporter.flush()
        assertEquals(listOf(1, 1), counts())
        post.answer = Outcome.Answered(200)
        reporter.flush()
        assertEquals(2, JSONObject(post.sent.last().json).rows().size)
        assertEquals(0, stored().size)
    }

    @Test
    fun aBatchDoesNotComeBackOverAFullStoreOrAFlip() {
        repeat(200) { reporter.record(row(it)) }
        post.answer = Outcome.NeverLeft
        // While it was being tried another kind failed and took its place.
        post.before = { reporter.record(row(200)) }
        reporter.flush()
        assertEquals(4, stored().size)
        assertEquals(listOf(50, 50, 50, 1), stored().map { it.rows().size })
        val flipping = object : TelemetryPost {
            override fun post(url: String, json: String, allowed: () -> Boolean): Outcome {
                assertTrue(allowed())
                switches.failures = false
                switches.gate.check()
                switches.failures = true
                return Outcome.NeverLeft
            }
        }
        FailureReporter(store, switches.gate, flipping, "0.1.0").flush()
        assertEquals("counted before the flip", 0, stored().size)
    }

    @Test
    fun nothingIsCountedOrSentWhileEitherSwitchIsOff() {
        for (off in listOf<(Boolean) -> Unit>({ switches.usage = it }, { switches.failures = it })) {
            reporter.record(stale)
            off(false)
            reporter.record(offline)
            reporter.flush()
            assertEquals(0, stored().size)
            off(true)
            reporter.flush()
            assertEquals("nothing from before the flip", 0, post.sent.size)
        }
        // And a flip at the last moment holds the POST back.
        reporter.record(stale)
        post.before = { switches.usage = false }
        reporter.flush()
        assertEquals(0, post.sent.size)
        assertEquals(0, stored().size)
    }

    @Test
    fun countsOfAnotherWindowAndMalformedOnesAreDropped() {
        reporter.record(stale)
        val good = store.map.getValue(TelemetryStore.FAILURE_COUNTS)
        store.map[TelemetryStore.FAILURE_WINDOW] = "another"
        reporter.flush()
        assertEquals(0, post.sent.size)
        for (bad in listOf("[", "{}", "[7]", good.replace("click", "com.example.app"), good.replace("0.1.0", "x"), JSONArray(List(5) { JSONArray(good).getJSONObject(0) }).toString())) {
            store.map[TelemetryStore.FAILURE_WINDOW] = switches.gate.check().window
            store.map[TelemetryStore.FAILURE_COUNTS] = bad
            reporter.flush()
            assertEquals(bad, 0, post.sent.size)
            reporter.record(offline)
            assertEquals(bad, listOf(1), counts())
        }
    }

    @Test
    fun theVersionIsTheNumericStartOfTheAppsOwnAndABatchHoldsOne() {
        for ((name, version) in mapOf("0.1.0" to "0.1.0", "1.2.3-debug" to "1.2.3", "2" to "2", "1.2.3.4.5" to "1.2.3.4")) {
            store.map.remove(TelemetryStore.FAILURE_COUNTS)
            FailureReporter(store, switches.gate, post, name).record(stale)
            assertEquals(name, version, stored().single().getString("fsb_version"))
        }
        for (name in listOf("", "dev", "v1.0", "01.2", "70000.1")) {
            store.map.remove(TelemetryStore.FAILURE_COUNTS)
            FailureReporter(store, switches.gate, post, name).record(stale)
            assertEquals(name, 0, stored().size)
        }
        // Counts from before an update keep the version they were made with.
        reporter.record(stale)
        FailureReporter(store, switches.gate, post, "0.2.0").record(stale)
        assertEquals(listOf("0.1.0", "0.2.0"), stored().map { it.getString("fsb_version") })
        assertEquals(listOf(1, 1), counts())
    }

    @Test
    fun aRowTheSchemaRefusesIsNeverStored() {
        reporter.record(stale.copy(reason = "text_not_found"))
        reporter.record(stale.copy(tool = "com.example.app"))
        reporter.record(offline.copy(method = "reference"))
        assertFalse(TelemetryStore.FAILURE_COUNTS in store.map)
    }
}
