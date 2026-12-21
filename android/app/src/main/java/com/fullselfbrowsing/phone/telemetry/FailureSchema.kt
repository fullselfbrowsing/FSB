package com.fullselfbrowsing.phone.telemetry

import org.json.JSONArray
import org.json.JSONObject

/**
 * One kind of failure, in fixed labels. [method] says how the target was named, never what it was.
 */
internal data class FailureRow(
    val stage: String,
    val tool: String,
    val reason: String,
    val recovery: String = "unknown",
    val method: String? = null,
) {
    fun json(count: Int): JSONObject = JSONObject()
        .put("stage", stage).put("tool", tool).put("reason", reason).put("recovery", recovery).put("count", count)
        .apply { if (method != null) put("target_method", method) }
}

/**
 * The only labels a failure report may hold, and the check of a whole batch: FSB's
 * `extension/shared/failure-diagnostics-schema.js` at 83c8ca67, which its server runs too. One field is left out,
 * `active_close_override`, which goes with a browser tab another agent owns. A phone has none, so a row with it is
 * refused here.
 */
internal object FailureSchema {
    const val MAX_ROWS = 50
    const val MAX_COUNT = 65_535

    val STAGES = setOf("setup", "connection", "browser_action", "effect_verification", "task")
    val TOOLS = setOf(
        "click", "type", "screenshot", "navigate", "open_tab", "close_tab", "read_page", "snapshot", "execute_js",
        "provider", "task", "other",
    )
    val REASONS = setOf(
        "target_not_found", "target_not_ready", "target_not_editable", "restricted_page", "tab_ownership",
        "active_tab_guard", "invalid_arguments", "permission_denied", "route_unavailable", "bridge_unavailable",
        "page_unresponsive", "timeout", "effect_uncertain", "debugger_busy", "foreground_required", "script_policy",
        "provider_auth", "provider_request", "provider_error", "task_failed", "unknown",
    )
    val RECOVERY = setOf("confirmed", "unverified", "unknown")
    val TARGETED_TOOLS = setOf("click", "type", "read_page")
    val TARGET_METHODS = setOf("selector", "reference", "coordinates", "other")
    val TARGETED_STAGES = setOf("browser_action", "effect_verification")

    private val ROW_FIELDS = setOf("stage", "tool", "reason", "recovery", "count")
    private val BATCH_FIELDS = setOf("schema_version", "fsb_version", "failures")
    private val VERSION = Regex("^(?:0|[1-9]\\d{0,4})(?:\\.(?:0|[1-9]\\d{0,4})){0,3}$")

    fun validRow(row: JSONObject?): Boolean {
        val keys = row?.keys()?.asSequence()?.toSet() ?: return false
        if (keys - "target_method" != ROW_FIELDS) return false
        if (row.opt("stage") !in STAGES || row.opt("tool") !in TOOLS || row.opt("reason") !in REASONS) return false
        if (row.opt("recovery") !in RECOVERY || whole(row.opt("count")) !in 1..MAX_COUNT) return false
        return "target_method" !in keys || row.opt("tool") in TARGETED_TOOLS &&
            row.opt("target_method") in TARGET_METHODS && row.opt("stage") in TARGETED_STAGES
    }

    fun validBatch(batch: JSONObject?): Boolean {
        if (batch?.keys()?.asSequence()?.toSet() != BATCH_FIELDS) return false
        if (whole(batch.opt("schema_version")) != 1 || !validVersion(batch.opt("fsb_version") as? String)) return false
        val rows = batch.opt("failures") as? JSONArray ?: return false
        return rows.length() in 1..MAX_ROWS && (0 until rows.length()).all { validRow(rows.optJSONObject(it)) }
    }

    fun validVersion(version: String?): Boolean =
        version != null && VERSION.matches(version) && version.split('.').all { it.toInt() <= 65_535 }

    private fun whole(value: Any?): Int? = when (value) {
        is Int -> value
        is Long -> value.takeIf { it in Int.MIN_VALUE..Int.MAX_VALUE }?.toInt()
        else -> null
    }
}
