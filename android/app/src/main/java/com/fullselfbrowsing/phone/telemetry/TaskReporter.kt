package com.fullselfbrowsing.phone.telemetry

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * The token total of each voice task, as FSB's `extension/utils/session-accounting.js` at 83c8ca67 reports those of the
 * extension's own autopilot: one receipt a task, with a random id, the minute it ended, the client `Autopilot` and the
 * tokens. No word of the task, no app, no model and no price.
 *
 * A voice task needs no terminal, and with none connected nothing is sent, so its receipt waits here for a beat (owner,
 * 2026-12-26). It goes once the server has it; sent twice, its id keeps it from counting twice. A receipt older than
 * seven days the server takes no more, so by then it goes unsent.
 */
internal class TaskReporter(
    private val store: TelemetryStore,
    private val gate: TelemetryGate,
    private val identity: InstallIdentity,
    private val post: TelemetryPost,
    private val clock: () -> Long = System::currentTimeMillis,
    private val mint: () -> String = { UUID.randomUUID().toString() },
    private val log: (String) -> Unit = {},
) {
    /**
     * A task is over. When not [whole], a request of it ended without its numbers and [tokens] is only what is known: the
     * receipt then says it is an estimate, in the one form the server takes.
     */
    fun ended(tokens: Long, cached: Long, whole: Boolean) = TelemetryGate.locked {
        if (tokens <= 0 || !gate.check().usage) return@locked
        val total = minOf(tokens, MAX_TOKENS)
        val none = JSONObject.NULL
        val receipt = JSONObject()
            .put("version", 1)
            .put(ID, mint())
            .put(MINUTE, clock() / MINUTE_MS * MINUTE_MS)
            .put("client", CLIENT)
            .put("task_type", "fsb_only")
            .put("source", if (whole) "measured" else "estimated")
            .put("tokens", total)
            .put("cached", if (whole) cached.coerceIn(0, total) else none)
            .put("estimator_version", if (whole) none else ESTIMATOR)
            .put("low", if (whole) none else total)
            .put("high", if (whole) none else total)
        keep((waiting() + receipt).takeLast(MAX_WAITING))
    }

    /** One beat: the oldest receipts, a POST each, until one does not get through. */
    fun flush() {
        val (batch, install, window) = TelemetryGate.locked {
            val now = gate.check()
            if (!now.usage) return@locked null
            val waiting = waiting()
            keep(waiting) // without the ones that are too old
            if (waiting.isEmpty()) return@locked null
            val install = identity.getOrCreate() ?: return@locked null
            Triple(waiting.take(MAX_A_BEAT), install, now.window)
        } ?: return
        var sent = 0
        var outcome: Outcome = Outcome.Withheld
        for (receipt in batch) {
            outcome = post.post(HttpTelemetryPost.TASKS_URL, JSONObject(receipt.toString()).put("install_uuid", install).toString()) {
                gate.check().let { it.usage && it.window == window }
            }
            if (!settled(outcome)) break
            sent += 1
            // A flip meanwhile took them all away, and then this one is not there.
            TelemetryGate.locked { keep(waiting().filter { it.getString(ID) != receipt.getString(ID) }) }
        }
        log("tasks: $sent of ${batch.size}, $outcome")
    }

    /** The server has it, or will never take it. A redirect, a full budget and a fault of the server's can pass. */
    private fun settled(outcome: Outcome): Boolean =
        outcome is Outcome.Answered && (outcome.status in 200..299 || outcome.status == 400 || outcome.status == 422)

    private fun waiting(): List<JSONObject> {
        val rows = store.get(TelemetryStore.TASKS)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: return emptyList()
        return (0 until rows.length()).mapNotNull { rows.optJSONObject(it) }
            .filter { InstallIdentity.valid(it.optString(ID)) && clock() - it.optLong(MINUTE) <= WEEK_MS }
    }

    private fun keep(receipts: List<JSONObject>) {
        val rows = if (receipts.isEmpty()) null else JSONArray(receipts).toString()
        if (rows != store.get(TelemetryStore.TASKS)) store.put(mapOf(TelemetryStore.TASKS to rows))
    }

    companion object {
        const val CLIENT = "Autopilot"
        const val MAX_WAITING = 200
        const val MAX_A_BEAT = 25
        const val MAX_TOKENS = 1_000_000_000L
        const val WEEK_MS = 7L * 24 * 60 * 60 * 1000
        private const val MINUTE_MS = 60_000L
        private const val ESTIMATOR = 1
        private const val ID = "task_id"
        private const val MINUTE = "completed_minute"
    }
}
