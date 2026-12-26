package com.fullselfbrowsing.phone.telemetry

import com.fullselfbrowsing.phone.bridge.HandleResult

/**
 * Turns a failed call into fixed labels: FSB's `extension/utils/failure-classifier.js` at 83c8ca67, with the phone's
 * own result codes in place of the browser's. Only the labels made here leave it. It reads the frame's type, its tool,
 * which argument names it had, and the result's code; never an argument's value, the screen or an error's words.
 */
internal object FailureClassifier {
    private val FAMILIES = mapOf(
        "click" to "click", "click_at" to "click", "right_click" to "click", "double_click" to "click",
        "double_click_at" to "click", "click_and_hold" to "click",
        "type" to "type", "type_text" to "type", "insert_text" to "type", "clear_input" to "type",
        "capture_screenshot" to "screenshot", "navigate" to "navigate", "refresh" to "navigate",
        "go_back" to "navigate", "go_forward" to "navigate", "open_tab" to "open_tab", "close_tab" to "close_tab",
        "read_page" to "read_page", "get_text" to "read_page", "get_attribute" to "read_page",
        "get_dom_snapshot" to "snapshot", "get_page_snapshot" to "snapshot", "execute_js" to "execute_js",
        "run_task" to "task", "fail_task" to "task", "partial_task" to "task", "complete_task" to "task",
    )

    private val MESSAGE_TOOLS = mapOf(
        "mcp:get-dom" to "get_dom_snapshot", "mcp:get-page-snapshot" to "get_page_snapshot",
        "mcp:read-page" to "read_page", "mcp:capture-screenshot" to "capture_screenshot",
        "mcp:start-automation" to "run_task",
    )

    /**
     * The wire verbs that lead to a family. Upstream looks them up in its tool registry, which the phone does not
     * carry; FailureClassifierTest holds this to the vendored one.
     */
    internal val VERBS = mapOf(
        "type" to "type_text", "rightClick" to "right_click", "doubleClick" to "double_click", "cdpClickAt" to "click_at",
        "cdpDoubleClickAt" to "double_click_at", "cdpClickAndHold" to "click_and_hold", "cdpInsertText" to "insert_text",
        "clearInput" to "clear_input", "readPage" to "read_page", "getText" to "get_text", "getAttribute" to "get_attribute",
        "cdpCaptureScreenshot" to "capture_screenshot",
    )

    private val EXCLUDED = setOf(
        "mcp:task-accounting", "mcp:get-task-snapshot", "mcp:get-diagnostics", "mcp:get-status", "mcp:stop-automation",
        "mcp:stop-agent", "mcp:stop-trigger", "mcp:ping", "mcp:pong",
    )

    /** A stop, a question to the owner, the owner's own decision, or another agent's turn: none is a failure. */
    internal val IGNORED = setOf(
        "confirmation_denied", "approval_expired", "vault_approval_denied", "confirmation_pending", "confirmation_required",
        "approval_required", "paused", "self_disabled", "idle_timeout", "task_complete", "phone_in_use", "another_agent",
        "unexpected_touch",
    )

    /** By what each code means in act/ResultWords.kt. Every code not here is `unknown`. */
    internal val REASONS: Map<String, String> = listOf(
        "target_not_found" to listOf("text_not_found", "option_not_found", "refStale"),
        "invalid_arguments" to listOf(
            "invalid_arguments", "invalid_condition", "invalid_extraction", "invalid_timeout", "invalid_trigger_id",
            "selector_not_ref", "stable_locator_required", "text_ambiguous",
        ),
        "permission_denied" to listOf(
            "app_off", "app_ask", "otp_refused", "capture_refused", "advanced_protection", "gesture_blocked", "screen_unsure",
        ),
        "restricted_page" to listOf("own_app", "no_go"),
        "route_unavailable" to listOf(
            "TOOL_ABSENT", "capability_unavailable", "capability_not_found", "watch_not_supported",
            "blocking_watch_not_supported", "key_unavailable", "attribute_unavailable",
        ),
        "bridge_unavailable" to listOf(
            "device_disconnected", "connection_lost", "pairing_lost", "service_restart", "not-ready",
        ),
        "foreground_required" to listOf(
            "locked", "screen_off", "phone_asleep", "phone_waking", "system_screen_not_in_front",
        ),
        "page_unresponsive" to listOf("stuck", "observation_unavailable"),
        "timeout" to listOf("wake_expired", "authentication_timeout"),
        "effect_uncertain" to listOf("gesture_unconfirmed"),
    ).flatMap { (reason, codes) -> codes.map { it to reason } }.toMap()

    private val SETUP = setOf(
        "tab_ownership", "active_tab_guard", "restricted_page", "invalid_arguments", "permission_denied", "route_unavailable",
    )

    /** The labels for a call that failed, or null when it did not, or when it is not a failure to count. */
    fun row(type: String, tool: String?, argKeys: Set<String>, result: HandleResult): FailureRow? {
        if (!type.startsWith("mcp:") || type in EXCLUDED || result.success || result.hold) return null
        if (type == TASK_STATUS && tool == "fail_task" && result.payload["status"] == "failed") {
            return FailureRow("task", "task", "task_failed")
        }
        val code = result.errorCode
        if (code in IGNORED) return null
        val name = when (type) {
            ACTION -> VERBS[tool] ?: tool
            TASK_STATUS -> tool
            else -> MESSAGE_TOOLS[type]
        }
        val family = FAMILIES[name] ?: "other"
        val reason = REASONS[code] ?: "unknown"
        val stage = when {
            reason == "effect_uncertain" -> "effect_verification"
            reason == "bridge_unavailable" -> "connection"
            reason in SETUP || name == "run_task" -> "setup"
            else -> "browser_action"
        }
        val targeted = stage in FailureSchema.TARGETED_STAGES && family in FailureSchema.TARGETED_TOOLS
        return FailureRow(stage, family, reason, method = if (targeted) method(family, argKeys) else null)
    }

    private fun method(family: String, argKeys: Set<String>): String? = when {
        "selector" in argKeys -> "selector"
        REFERENCES.any { it in argKeys } -> "reference"
        "x" in argKeys && "y" in argKeys -> "coordinates"
        "text" in argKeys && family == "click" -> "other"
        else -> null
    }

    private const val ACTION = "mcp:execute-action"
    private const val TASK_STATUS = "mcp:task-status"
    private val REFERENCES = setOf("ref", "elementId", "element_id")
}
