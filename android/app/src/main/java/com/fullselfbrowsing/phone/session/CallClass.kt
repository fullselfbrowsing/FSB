package com.fullselfbrowsing.phone.session

/**
 * What an agent frame means to a protected session (quick task 261216-j18, D-02 and C2). Read from the frame's type
 * and its payload's tool only, so it never reads the screen.
 *
 * - [PASS]: a connection check. It reads no screen, so it passes in every state, an interruption included.
 * - [WAKE]: an app launch or a fresh screen read, which may wake an asleep or locked phone. `getText` is one (C2): its
 *   replay then answers refStale against the cleared refs, which tells the agent the phone is awake.
 * - [REF_ACTION]: an action on a ref, which never wakes the phone: its refs went stale with the screen.
 * - [TASK_END]: complete_task, partial_task or fail_task, which ends a session cleanly.
 * - [OWNER]: a call that needs the owner on the phone, so a session runs it only while Bypass permissions is on.
 * - [OTHER]: everything else: discovery, listings, triggers, memory, site guides and visual sessions.
 */
internal enum class CallClass {
    PASS, WAKE, REF_ACTION, TASK_END, OWNER, OTHER;

    companion object {
        private val PASSING = setOf("mcp:ping", "mcp:get-diagnostics")
        internal val READS = setOf("mcp:get-page-snapshot", "mcp:read-page", "mcp:get-dom", "mcp:capture-screenshot")
        private val WAKING_TOOLS = setOf("navigate", "open_tab", "switch_tab", "getText", "capture_screenshot")
        private val OWNERS = setOf("mcp:fill-credential", "mcp:use-payment-method", "mcp:capabilities-invoke")

        fun of(type: String, tool: String?): CallClass = when {
            type in PASSING -> PASS
            type in READS -> WAKE
            type == "mcp:execute-action" -> if (tool in WAKING_TOOLS) WAKE else REF_ACTION
            type == "mcp:go-back" -> REF_ACTION
            type == "mcp:task-status" -> TASK_END
            type in OWNERS -> OWNER
            else -> OTHER
        }
    }
}
