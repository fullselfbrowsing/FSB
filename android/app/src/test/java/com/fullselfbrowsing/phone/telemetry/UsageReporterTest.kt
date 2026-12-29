package com.fullselfbrowsing.phone.telemetry

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UsageReporterTest {
    private val store = MemoryTelemetryStore()
    private val switches = Switches(store)
    private val post = FakePost(store)
    private var now = 1_797_854_425_123L
    private var agents = 0
    private val ids = Ids()
    private val reporter = UsageReporter(
        store, switches.gate, InstallIdentity(store) { INSTALL_ID }, post, { agents }, { now }, ids::next,
    )

    private fun events(at: Int = post.sent.lastIndex): List<JSONObject> = JSONObject(post.sent[at].json).getJSONArray("events").objects()
    private fun queue(): List<JSONObject> = store.map[TelemetryStore.USAGE_QUEUE]?.let { JSONArray(it).objects() }.orEmpty()
    private fun JSONObject.group() = listOf(getString("mcp_client"), getString("model"), getLong("tokens_in"), getLong("tokens_out"))

    private val tenKeys = setOf(
        "event_id", "install_uuid", "ts_minute", "mcp_client", "model", "tokens_in", "tokens_out", "active_agent_count",
        "event_type", "active_count_version",
    )

    @Test
    fun aBeatAddsUpByClientAndModelAndCarriesExactlyTheTenKeys() {
        agents = 1
        reporter.counted("claude-code", "claude-opus-5-5", 0, 40)
        reporter.counted("Claude", "claude-opus-5-5", 900, 0)
        reporter.counted("Codex", "gpt-5.5", 0, 7)
        reporter.counted("Codex", "gpt-5.5-mini", 3, 0)
        reporter.counted(null, "unknown", 5, 5)
        reporter.flush()
        assertEquals(1, post.sent.size)
        assertEquals("https://full-selfbrowsing.com/api/telemetry/events", post.sent[0].url)
        assertEquals(
            listOf(
                listOf("Claude", "claude-opus-5-5", 900L, 40L), listOf("Codex", "gpt-5.5", 0L, 7L),
                listOf("Codex", "gpt-5.5-mini", 3L, 0L), listOf("unknown", "unknown", 5L, 5L),
            ),
            events().map { it.group() },
        )
        assertEquals(setOf("events"), JSONObject(post.sent[0].json).keys().asSequence().toSet())
        for (event in events()) {
            assertEquals(tenKeys, event.keys().asSequence().toSet())
            assertEquals(INSTALL_ID, event.getString("install_uuid"))
            assertEquals("periodic", event.getString("event_type"))
            assertEquals(2, event.getInt("active_count_version"))
            assertEquals(1, event.getInt("active_agent_count"))
            assertEquals("the minute", now / 60_000 * 60_000, event.getLong("ts_minute"))
        }
        assertEquals("one id each", 4, events().map { it.getString("event_id") }.toSet().size)
        // Accepted: nothing is left, and the next beat starts from zero.
        assertEquals(0, queue().size)
        reporter.flush()
        assertEquals(listOf(listOf("unknown", "unknown", 0L, 0L)), events().map { it.group() })
    }

    @Test
    fun theFixtureIsWhatIsSent() {
        // The parity check runs FSB's own validator on this file.
        agents = 1
        reporter.announceOnce()
        reporter.counted("claude-code", "claude-opus-5-5", 3_412, 0)
        reporter.counted("claude-code", "claude-opus-5-5", 0, 128)
        reporter.counted("Codex", "gpt-5.5", 640, 32)
        post.answer = Outcome.Answered(503)
        reporter.flush()
        val fixture = javaClass.getResource("/telemetry/usage-batch.json")!!.readText()
        val sent = JSONObject().put("events", JSONArray(events(0) + events(1)))
        assertEquals(plain(JSONObject(fixture)), plain(sent))
    }

    @Test
    fun aHeartbeatGoesOnlyWithNothingCountedAndNothingWaiting() {
        reporter.flush()
        assertEquals(listOf(listOf("unknown", "unknown", 0L, 0L)), events().map { it.group() })
        // Refused: the heartbeat waits, and the next beat sends it instead of a second one.
        post.answer = Outcome.Answered(500)
        reporter.flush()
        val waiting = queue().single().getString("event_id")
        reporter.flush()
        assertEquals(listOf(waiting), events().map { it.getString("event_id") })
        assertEquals(1, queue().size)
    }

    @Test
    fun aLargeCountIsSplitAndNothingIsLost() {
        reporter.counted("Claude", "m", 25_000_000, 10_000_001)
        reporter.flush()
        assertEquals(
            listOf(10_000_000L to 10_000_000L, 10_000_000L to 1L, 5_000_000L to 0L),
            events().map { it.getLong("tokens_in") to it.getLong("tokens_out") },
        )
        // Fifty events at most for one group.
        reporter.counted("Claude", "m", Long.MAX_VALUE / 2, 0)
        reporter.flush()
        assertEquals(50, events().size)
        assertTrue(events().all { it.getLong("tokens_in") == 10_000_000L })
    }

    @Test
    fun theQueueKeepsTheNewestTwoHundredAndSendsTheOldestFiftyFirst() {
        post.answer = Outcome.Lost
        val sizes = mutableListOf<Int>()
        repeat(5) { round ->
            repeat(50) { reporter.counted("Claude", "m-$round-$it", 1, 0) }
            reporter.flush()
            sizes += queue().size
        }
        assertEquals(listOf(50, 100, 150, 200, 200), sizes)
        assertEquals("the first fifty went", "m-1-0", queue().first().getString("model"))
        assertEquals("m-4-49", queue().last().getString("model"))
        assertEquals((0 until 50).map { "m-1-$it" }, events().map { it.getString("model") })
        // Only what was sent moves on.
        post.answer = Outcome.Answered(204)
        reporter.flush()
        assertEquals(150, queue().size)
        assertEquals("m-2-0", queue().first().getString("model"))
        assertEquals("nobody else was tried again", setOf(0), queue().drop(50).map { it.getInt("attempts") }.toSet())
    }

    @Test
    fun aPostIsNeverOverThirtyKibibytes() {
        post.answer = Outcome.Lost
        val long = "m".repeat(200)
        // Wide characters: the limit is in bytes.
        repeat(50) { reporter.counted("Claude", "\u4e2d".repeat(118) + "%010d".format(it) + long, 1, 0) }
        reporter.flush()
        assertTrue(post.sent.single().json.toByteArray().size <= 30 * 1024)
        assertTrue("${events().size}", events().size in 1..49)
        assertTrue(events().all { it.getString("model").length == 128 })
        assertEquals(50, queue().size)
    }

    @Test
    fun fiveAttemptsAndThenItIsDropped() {
        post.answer = Outcome.Answered(400)
        reporter.counted("Claude", "m", 1, 0)
        reporter.flush()
        val id = events().single().getString("event_id")
        for (attempt in 2..5) {
            assertEquals(attempt - 1, queue().single().getInt("attempts"))
            reporter.flush()
            assertEquals(id, events().single().getString("event_id"))
            assertFalse("never on the wire", post.sent.last().json.contains("attempts"))
        }
        reporter.flush()
        assertFalse(id == events().single().getString("event_id"))
        assertEquals("unknown", events().single().getString("mcp_client"))
    }

    @Test
    fun anEventOlderThanADayIsDropped() {
        post.answer = Outcome.NeverLeft
        reporter.counted("Claude", "m", 1, 0)
        reporter.flush()
        val minute = queue().single().getLong("ts_minute")
        now = minute + 24 * 60 * 60 * 1000
        reporter.flush()
        assertEquals("m", events().single().getString("model"))
        now += 1
        reporter.flush()
        assertEquals("unknown", events().single().getString("model"))
    }

    @Test
    fun theQueueIsOnTheDiskBeforeThePostAndACountIsNeverMadeTwice() {
        reporter.counted("Claude", "m", 10, 2)
        reporter.flush()
        val disk = post.sent.single().disk
        assertNull(disk[TelemetryStore.USAGE_PENDING])
        assertEquals(listOf("m"), JSONArray(disk.getValue(TelemetryStore.USAGE_QUEUE)).objects().map { it.getString("model") })
        // A write that did not reach it sends nothing, and the count goes with the next beat.
        reporter.counted("Claude", "n", 10, 2)
        store.diskWorks = false
        reporter.flush()
        assertEquals(1, post.sent.size)
        store.diskWorks = true
        reporter.flush()
        assertEquals(listOf(listOf("Claude", "n", 10L, 2L)), events().map { it.group() })
    }

    @Test
    fun nothingCountedBeforeAFlipOrWhileOffIsSentAfterIt() {
        reporter.counted("Claude", "before", 1, 1)
        switches.usage = false
        reporter.counted("Claude", "while-off", 1, 1)
        reporter.flush()
        reporter.announceOnce()
        assertEquals("off: nothing goes", 0, post.sent.size)
        assertFalse("and no id is made", TelemetryStore.INSTALL in store.map)
        switches.usage = true
        reporter.counted("Claude", "after", 1, 1)
        reporter.flush()
        assertEquals(listOf("after"), events().map { it.getString("model") })
    }

    @Test
    fun aFlipJustBeforeThePostSendsNothing() {
        reporter.counted("Claude", "before", 1, 1)
        post.before = { switches.usage = false }
        reporter.flush()
        assertEquals(0, post.sent.size)
        assertEquals(0, queue().size)
        // Off and on again in that moment: usage is on, and what was counted before is still not sent.
        switches.usage = true
        reporter.counted("Claude", "before", 1, 1)
        post.before = {
            switches.usage = false
            switches.gate.check()
            switches.usage = true
        }
        reporter.flush()
        assertEquals(0, post.sent.size)
        assertEquals(0, queue().size)
        // A flip of diagnostics holds the POST back too, and costs the usage events nothing.
        reporter.counted("Claude", "kept", 1, 1)
        post.before = { switches.failures = false }
        reporter.flush()
        assertEquals(0, post.sent.size)
        assertEquals(0, queue().single().getInt("attempts"))
    }

    @Test
    fun theInstallIsAnnouncedOnceAndAlone() {
        post.answer = Outcome.Lost
        reporter.counted("Claude", "waiting", 1, 1)
        reporter.flush()
        reporter.counted("Claude", "pending", 1, 1)
        reporter.announceOnce()
        val announced = events().single()
        assertEquals("install_announce", announced.getString("event_type"))
        assertEquals(listOf("unknown", "unknown", 0L, 0L), announced.group())
        assertEquals(tenKeys, announced.keys().asSequence().toSet())
        // It did not arrive, so it waits for a beat, and no second one is made.
        reporter.announceOnce()
        assertEquals(2, post.sent.size)
        post.answer = Outcome.Answered(200)
        reporter.flush()
        assertEquals(listOf("periodic", "install_announce", "periodic"), events().map { it.getString("event_type") })
        reporter.announceOnce()
        reporter.flush()
        assertEquals(1, post.sent.map { it.json }.last().let { JSONObject(it).getJSONArray("events").length() })
        assertEquals("periodic", events().single().getString("event_type"))
    }

    @Test
    fun anotherInstallsEventsAndMalformedOnesAreDropped() {
        // The server refuses a whole batch over one bad event or a second install id.
        post.answer = Outcome.Lost
        reporter.counted("Claude", "m", 1, 1)
        reporter.flush()
        val good = queue().single()
        fun with(key: String, value: Any) = JSONObject(good.toString()).put(key, value)
        val rows = JSONArray(listOf(
            good, with("event_id", "x"), with("install_uuid", Ids().next()), with("tokens_in", -1), with("tokens_out", 10_000_001),
            with("active_agent_count", 65), with("event_type", "other"), with("ts_minute", "soon"), JSONObject(),
        )).put("text").put(7)
        store.map[TelemetryStore.USAGE_QUEUE] = rows.toString()
        reporter.flush()
        assertEquals(listOf(good.getString("event_id")), events().map { it.getString("event_id") })
        store.map[TelemetryStore.USAGE_QUEUE] = "not json"
        store.map[TelemetryStore.USAGE_PENDING] = """[{"client":"Claude","model":"m","in":-4,"out":1},{"client":"Claude"},3]"""
        reporter.flush()
        assertEquals("a heartbeat", listOf("unknown", "unknown", 0L, 0L), events().single().group())
    }

    @Test
    fun withNoInstallIdNothingIsSent() {
        store.diskWorks = false
        reporter.counted("Claude", "m", 1, 1)
        reporter.flush()
        reporter.announceOnce()
        assertEquals(0, post.sent.size)
        assertNull(store.map[TelemetryStore.ANNOUNCED])
    }

    @Test
    fun aClientIsOneOfTheFixedLabels() {
        val labels = mapOf(
            "claude" to "Claude", "Claude Code" to "Claude", "claude-code" to "Claude", "CODEX" to "Codex", " ChatGPT " to "ChatGPT",
            "Perplexity" to "Perplexity", "cursor" to "Cursor", "Antigravity" to "Antigravity", "OpenCode" to "OpenCode",
            "OpenClaw" to "OpenClaw", "OpenClaw \u2605" to "OpenClaw", "grok" to "Grok", "Gemini" to "Gemini", "Hermes" to "Hermes",
            "cline" to "Cline", "Muse" to "Muse", "grok bot" to "Grok Bot", "Grok-Bot" to "Grok Bot", "grokbot" to "Grok Bot",
            "Dots" to "Dots", "unknown" to "unknown", "" to "unknown", "My secret client" to "unknown", "claude2" to "unknown",
        )
        for ((client, label) in labels) assertEquals(client, label, UsageReporter.clientLabel(client))
        assertEquals("unknown", UsageReporter.clientLabel(null))
    }

    @Test
    fun aCallOfNothingWritesNothing() {
        reporter.counted("Claude", "m", 0, 0)
        reporter.counted("Claude", "m", -5, -5)
        assertNull(store.map[TelemetryStore.USAGE_PENDING])
    }
}
