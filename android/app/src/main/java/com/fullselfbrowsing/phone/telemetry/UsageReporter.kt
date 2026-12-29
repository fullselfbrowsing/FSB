package com.fullselfbrowsing.phone.telemetry

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Usage beats: token counts by MCP client and model. It ports FSB's `extension/utils/telemetry-collector.js` at
 * 83c8ca67, with its limits, its order and its ten fields. Where upstream sums a log it reads at each beat, the phone
 * adds up each call as it happens ([counted]), so a call made while reporting is off is never counted at all.
 *
 * `tokens_in` is what the model read and `tokens_out` what it wrote, the split the app's own usage meter prices.
 */
internal class UsageReporter(
    private val store: TelemetryStore,
    private val gate: TelemetryGate,
    private val identity: InstallIdentity,
    private val post: TelemetryPost,
    /** How many agents drive the phone now: one at most. */
    private val activeAgents: () -> Int,
    private val clock: () -> Long = System::currentTimeMillis,
    private val mint: () -> String = { UUID.randomUUID().toString() },
    private val log: (String) -> Unit = {},
) {
    private class Group(val client: String, val model: String, val tokensIn: Long, val tokensOut: Long)

    private class Event(
        val id: String,
        val install: String,
        val minute: Long,
        val client: String,
        val model: String,
        val tokensIn: Long,
        val tokensOut: Long,
        val agents: Int,
        val type: String,
        val attempts: Int = 0,
    ) {
        /** Exactly the ten fields the server takes. [attempts] stays on the phone. */
        fun wire(): JSONObject = JSONObject()
            .put("event_id", id)
            .put("install_uuid", install)
            .put("ts_minute", minute)
            .put("mcp_client", client)
            .put("model", model)
            .put("tokens_in", tokensIn)
            .put("tokens_out", tokensOut)
            .put("active_agent_count", agents)
            .put("event_type", type)
            .put("active_count_version", ACTIVE_COUNT_VERSION)

        fun stored(attempts: Int = this.attempts): JSONObject = wire().put(ATTEMPTS, attempts)

        companion object {
            /** A stored event, or null for one the server would refuse, which would take its whole batch with it. */
            fun parse(o: JSONObject?): Event? = runCatching {
                requireNotNull(o)
                Event(
                    o.getString("event_id"), o.getString("install_uuid"), o.getLong("ts_minute"), clientLabel(o.getString("mcp_client")),
                    modelLabel(o.getString("model")), o.getLong("tokens_in"), o.getLong("tokens_out"), o.getInt("active_agent_count"),
                    o.getString("event_type"), o.optInt(ATTEMPTS, 0),
                ).takeIf {
                    InstallIdentity.valid(it.id) && it.minute >= 0 && it.tokensIn in 0..MAX_TOKENS && it.tokensOut in 0..MAX_TOKENS &&
                        it.agents in 0..MAX_AGENTS && (it.type == PERIODIC || it.type == ANNOUNCE)
                }
            }.getOrNull()
        }
    }

    /** What one call's request or result came to. The client is the label the hub named, or null. */
    fun counted(client: String?, model: String, modelInput: Long, modelOutput: Long) = TelemetryGate.locked {
        if ((modelInput <= 0 && modelOutput <= 0) || !gate.check().usage) return@locked
        val label = clientLabel(client)
        val name = modelLabel(model)
        val groups = pending().toMutableList()
        val at = groups.indexOfFirst { it.client == label && it.model == name }
        val before = groups.getOrNull(at) ?: Group(label, name, 0, 0)
        val sum = Group(label, name, before.tokensIn + maxOf(0, modelInput), before.tokensOut + maxOf(0, modelOutput))
        if (at < 0) groups += sum else groups[at] = sum
        val rows = JSONArray()
        for (g in groups) rows.put(JSONObject().put("client", g.client).put("model", g.model).put("in", g.tokensIn).put("out", g.tokensOut))
        store.put(mapOf(TelemetryStore.USAGE_PENDING to rows.toString()))
    }

    /**
     * Tells FSB once that this install exists. Only the announcement is sent here: there may be no terminal connected,
     * and then nothing else goes out. One that does not arrive waits in the queue for the next beat.
     */
    fun announceOnce() {
        val agents = activeAgents()
        val batch = TelemetryGate.locked {
            val now = gate.check()
            if (!now.usage || store.get(TelemetryStore.ANNOUNCED) != null) return@locked null
            val install = identity.getOrCreate() ?: return@locked null
            val event = event(install, UNKNOWN, UNKNOWN, 0, 0, agents, ANNOUNCE)
            val kept = keep(queue(install) + event, TelemetryStore.ANNOUNCED to true.toString())
            if (kept) Batch(listOf(event), now.window) else null
        } ?: return
        send(batch)
    }

    /** One beat, in upstream's order: drop, add up, heartbeat, cap, keep, and then send one batch. */
    fun flush() {
        val agents = activeAgents()
        val batch = TelemetryGate.locked {
            val now = gate.check()
            if (!now.usage) return@locked null
            val install = identity.getOrCreate() ?: return@locked null
            val waiting = queue(install)
            val beat = pending().flatMap { split(install, it, agents) }.ifEmpty {
                if (waiting.isEmpty()) listOf(event(install, UNKNOWN, UNKNOWN, 0, 0, agents, PERIODIC)) else emptyList()
            }
            val queue = (waiting + beat).takeLast(MAX_QUEUE)
            // On the disk before the POST: after a crash the same tokens would otherwise be counted under a new id.
            if (!keep(queue, TelemetryStore.USAGE_PENDING to null)) return@locked null
            Batch(select(queue), now.window)
        } ?: return
        send(batch)
    }

    private class Batch(val events: List<Event>, val window: String)

    private fun send(batch: Batch) {
        if (batch.events.isEmpty()) return
        val outcome = post.post(HttpTelemetryPost.EVENTS_URL, body(batch.events).toString()) {
            gate.check().let { it.usage && it.window == batch.window }
        }
        log("events: ${batch.events.size}, $outcome")
        if (outcome == Outcome.Withheld) return
        val taken = outcome is Outcome.Answered && outcome.status in 200..299
        val sent = batch.events.map { it.id }.toSet()
        // A flip meanwhile emptied the queue, and then there is nothing of this batch left to settle.
        TelemetryGate.locked {
            val rows = JSONArray()
            for (event in stored()) {
                if (event.id !in sent) rows.put(event.stored()) else if (!taken) rows.put(event.stored(event.attempts + 1))
            }
            store.put(mapOf(TelemetryStore.USAGE_QUEUE to rows.toString()))
        }
    }

    /** The queued events still worth sending: under a day old, under five attempts, and of this install. */
    private fun queue(install: String): List<Event> =
        stored().filter { clock() - it.minute <= STALE_MS && it.attempts < MAX_ATTEMPTS && it.install == install }

    private fun stored(): List<Event> = rows(TelemetryStore.USAGE_QUEUE).mapNotNull(Event::parse)

    private fun pending(): List<Group> = rows(TelemetryStore.USAGE_PENDING).mapNotNull { row ->
        runCatching { Group(clientLabel(row.getString("client")), modelLabel(row.getString("model")), row.getLong("in"), row.getLong("out")) }
            .getOrNull()?.takeIf { it.tokensIn >= 0 && it.tokensOut >= 0 }
    }

    private fun rows(key: String): List<JSONObject> {
        val rows = store.get(key)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: return emptyList()
        return (0 until rows.length()).mapNotNull { rows.optJSONObject(it) }
    }

    private fun keep(queue: List<Event>, also: Pair<String, String?>): Boolean {
        val rows = JSONArray()
        queue.forEach { rows.put(it.stored()) }
        return store.put(mapOf(TelemetryStore.USAGE_QUEUE to rows.toString(), also), durable = true)
    }

    /** As few events as hold the group, none over the server's limit for one. */
    private fun split(install: String, group: Group, agents: Int): List<Event> {
        var tokensIn = minOf(group.tokensIn, MAX_TOKENS * MAX_CHUNKS)
        var tokensOut = minOf(group.tokensOut, MAX_TOKENS * MAX_CHUNKS)
        return buildList {
            do {
                add(event(install, group.client, group.model, minOf(tokensIn, MAX_TOKENS), minOf(tokensOut, MAX_TOKENS), agents, PERIODIC))
                tokensIn = maxOf(0, tokensIn - MAX_TOKENS)
                tokensOut = maxOf(0, tokensOut - MAX_TOKENS)
            } while (tokensIn > 0 || tokensOut > 0)
        }
    }

    private fun event(install: String, client: String, model: String, tokensIn: Long, tokensOut: Long, agents: Int, type: String) =
        Event(mint(), install, clock() / MINUTE_MS * MINUTE_MS, client, model, tokensIn, tokensOut, agents.coerceIn(0, MAX_AGENTS), type)

    /** The oldest events that fit one POST. */
    private fun select(queue: List<Event>): List<Event> {
        var size = minOf(queue.size, MAX_POST_EVENTS)
        while (size > 0 && body(queue.take(size)).toString().toByteArray().size > MAX_POST_BYTES) size -= 1
        return queue.take(size)
    }

    private fun body(events: List<Event>): JSONObject =
        JSONObject().put("events", JSONArray().apply { events.forEach { put(it.wire()) } })

    companion object {
        const val MAX_QUEUE = 200
        const val MAX_ATTEMPTS = 5
        const val MAX_AGENTS = 64
        const val MAX_TOKENS = 10_000_000L
        const val MAX_CHUNKS = 50
        const val MAX_POST_EVENTS = 50
        const val MAX_POST_BYTES = 30 * 1024
        const val ACTIVE_COUNT_VERSION = 2
        const val STALE_MS = 24L * 60 * 60 * 1000
        const val MINUTE_MS = 60_000L
        const val PERIODIC = "periodic"
        const val ANNOUNCE = "install_announce"
        private const val UNKNOWN = "unknown"
        private const val ATTEMPTS = "attempts"
        private const val MAX_MODEL = 128

        /**
         * Upstream's `MCP_CLIENT_LABELS`, matched on ASCII letters and digits alone, as Pricing.modelFor matches a
         * client. So its entry with a symbol in the name needs none here, and every spelling of a name is one entry.
         */
        private val CLIENTS = listOf(
            "Claude", "Codex", "ChatGPT", "Perplexity", "Cursor", "Antigravity", "OpenCode", "OpenClaw", "Grok", "Gemini",
            "Hermes", "Cline", "Muse", "Grok Bot", "Dots",
        ).associateBy(::letters) + ("claudecode" to "Claude")

        fun clientLabel(client: String?): String = CLIENTS[letters(client.orEmpty())] ?: UNKNOWN

        private fun modelLabel(model: String): String = model.trim().take(MAX_MODEL).ifEmpty { UNKNOWN }

        private fun letters(text: String): String = text.lowercase().filter { it in 'a'..'z' || it in '0'..'9' }
    }
}
