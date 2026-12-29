package com.fullselfbrowsing.phone.indicator

/**
 * Which motion a bridge frame starts on the pill: the extension's `_noteIconActivity`
 * (`ws/mcp-bridge-client.js`) and `resolveIconActivity` (`ai/tool-definitions.js`). A read orbits
 * a bead around the pill; any other work sweeps the track. Each call keeps its motion going for
 * [VisualSession.ACTIVITY_TTL_MS].
 */
internal object IconActivity {
    enum class Form(val periodMs: Long) {
        /** The track's 38% fill sweeps across, ease-in-out. */
        SWEEP(1200L),
        /** A bead travels the pill's outline, clockwise from the top centre. */
        ORBIT(4000L),
    }

    /** The frame types the extension reads as reading (`MCP_ICON_READ_MESSAGE_TYPES`). */
    val READ_FRAMES: Set<String> = setOf(
        "mcp:get-tabs", "mcp:get-dom", "mcp:read-page", "mcp:get-page-snapshot", "mcp:capture-screenshot",
        "mcp:stop-trigger", "mcp:get-trigger-status", "mcp:list-triggers",
        "mcp:task-status", "mcp:get-task-snapshot", "mcp:get-status", "mcp:get-config", "mcp:get-site-guides",
        "mcp:get-memory", "mcp:search-memory", "mcp:list-sessions", "mcp:get-session", "mcp:get-session-replay",
        "mcp:get-settings", "mcp:get-logs", "mcp:get-diagnostics", "mcp:capabilities-search", "mcp:list-agents",
        "mcp:list-credentials", "mcp:list-payments",
    )

    /** The tools `tool-definitions.js` marks `_readOnly`, by name. */
    val READ_ONLY_TOOLS: Set<String> = setOf(
        "wait_for_element", "wait_for_stable", "read_sheet", "capture_screenshot", "read_page", "get_text",
        "get_attribute", "get_dom_snapshot", "list_tabs", "get_page_snapshot", "get_site_guide", "search_memory",
        "report_progress", "complete_task", "partial_task", "fail_task", "stop_trigger", "get_trigger_status",
        "list_triggers",
    )

    /** The wire verbs of those tools: an action frame names the verb, not the tool. */
    val READ_ONLY_VERBS: Map<String, String> = mapOf(
        "waitForElement" to "wait_for_element", "waitForDOMStable" to "wait_for_stable", "readsheet" to "read_sheet",
        "cdpCaptureScreenshot" to "capture_screenshot", "readPage" to "read_page", "getText" to "get_text",
        "getAttribute" to "get_attribute",
    )

    /** Tools on the MCP surface that never reach the registry and only read (`ICON_READ_ONLY_EXTRAS`). */
    val READ_ONLY_EXTRAS: Set<String> = setOf(
        "search_capabilities", "get_task_status", "list_sessions", "get_session_detail", "get_logs",
        "get_memory_stats", "list_credentials", "list_payment_methods",
    )

    /** The motion one frame of [type] starts, or null for frames that start none. */
    fun of(type: String, tool: String?): Form? = when {
        !type.startsWith("mcp:") -> null
        // Keepalives are answered before routing, so they never reach `_noteIconActivity`.
        type == "mcp:ping" || type == "mcp:pong" -> null
        // A capability call has its own lifecycle in the extension, and the phone has none.
        type == "mcp:capabilities-invoke" -> null
        type == "mcp:execute-action" -> tool(tool)
        type in READ_FRAMES -> Form.ORBIT
        else -> Form.SWEEP
    }

    /** `resolveIconActivity`: a tool name or wire verb to orbit, sweep, or none. */
    fun tool(nameOrVerb: String?): Form? {
        val raw = nameOrVerb?.trim().orEmpty()
        if (raw.isEmpty()) return Form.SWEEP
        val name = READ_ONLY_VERBS[raw] ?: raw
        if (name == "invoke_capability") return null
        if (name in READ_ONLY_TOOLS || name in READ_ONLY_EXTRAS) return Form.ORBIT
        return Form.SWEEP
    }
}
