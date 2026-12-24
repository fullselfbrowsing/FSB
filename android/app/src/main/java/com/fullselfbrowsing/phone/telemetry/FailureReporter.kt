package com.fullselfbrowsing.phone.telemetry

import org.json.JSONArray
import org.json.JSONObject

/**
 * Counts of failed calls, sent a batch at a time: FSB's `extension/utils/failure-diagnostics.js` at 83c8ca67. A batch
 * leaves the store before its POST, so a lost answer or a restart never counts it twice. It goes back only when the
 * request provably never left the phone, which stands in for upstream's `navigator.onLine` check.
 */
internal class FailureReporter(
    private val store: TelemetryStore,
    private val gate: TelemetryGate,
    private val post: TelemetryPost,
    versionName: String,
    private val log: (String) -> Unit = {},
) {
    /** The version's numeric start, as the schema takes it. Without one nothing is counted. */
    private val version: String? = NUMERIC.find(versionName)?.value?.takeIf(FailureSchema::validVersion)

    fun record(row: FailureRow) = TelemetryGate.locked {
        val now = gate.check()
        if (!now.failures || version == null || !FailureSchema.validRow(row.json(1))) return@locked
        val batches = batches(now.window).toMutableList()
        val mine = batches.filter { it.getString("fsb_version") == version }.map { it.getJSONArray("failures") }
        val same = mine.flatMap(::rows).firstOrNull { sameFailure(it, row) }
        if (same != null) {
            same.put("count", minOf(FailureSchema.MAX_COUNT, same.getInt("count") + 1))
        } else {
            val open = mine.firstOrNull { it.length() < FailureSchema.MAX_ROWS } ?: JSONArray().also { rows ->
                if (batches.size >= MAX_BATCHES) return@locked
                batches += JSONObject().put("schema_version", 1).put("fsb_version", version).put("failures", rows)
            }
            open.put(row.json(1))
        }
        keep(batches, now.window)
    }

    fun flush() {
        val (batch, window) = TelemetryGate.locked {
            val now = gate.check()
            if (!now.failures) return@locked null
            val batches = batches(now.window)
            val first = batches.firstOrNull() ?: return@locked null
            if (keep(batches.drop(1), now.window, durable = true)) return@locked first to now.window
            // The claim may not have reached the disk, so nothing is sent, and the batch waits as it was.
            keep(batches, now.window)
            null
        } ?: return
        val outcome = post.post(HttpTelemetryPost.FAILURES_URL, batch.toString()) {
            gate.check().let { it.failures && it.window == window }
        }
        log("failures: ${batch.getJSONArray("failures").length()}, $outcome")
        if (outcome != Outcome.NeverLeft) return
        TelemetryGate.locked {
            val now = gate.check()
            val batches = batches(now.window)
            if (now.failures && now.window == window && batches.size < MAX_BATCHES) keep(listOf(batch) + batches, window)
        }
    }

    /** The batches counted in [window]. Anything else that is stored, or malformed, is as good as nothing. */
    private fun batches(window: String): List<JSONObject> {
        if (store.get(TelemetryStore.FAILURE_WINDOW) != window) return emptyList()
        val stored = store.get(TelemetryStore.FAILURE_COUNTS)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: return emptyList()
        return if (stored.length() <= MAX_BATCHES && rows(stored).size == stored.length() && rows(stored).all(FailureSchema::validBatch)) {
            rows(stored)
        } else emptyList()
    }

    private fun keep(batches: List<JSONObject>, window: String, durable: Boolean = false): Boolean = store.put(
        mapOf(
            TelemetryStore.FAILURE_COUNTS to if (batches.isEmpty()) null else JSONArray(batches).toString(),
            TelemetryStore.FAILURE_WINDOW to if (batches.isEmpty()) null else window,
        ),
        durable,
    )

    private fun rows(array: JSONArray): List<JSONObject> = (0 until array.length()).mapNotNull { array.optJSONObject(it) }

    private fun sameFailure(stored: JSONObject, row: FailureRow): Boolean =
        stored.opt("stage") == row.stage && stored.opt("tool") == row.tool && stored.opt("reason") == row.reason &&
            stored.opt("recovery") == row.recovery && stored.opt("target_method") == row.method

    companion object {
        const val MAX_BATCHES = 4
        private val NUMERIC = Regex("^\\d+(?:\\.\\d+){0,3}")
    }
}
