package com.fullselfbrowsing.phone.session

import com.fullselfbrowsing.phone.Diagnostics
import org.junit.Assert.assertEquals
import org.junit.Test

/** Quick task 261216-j18, D-02 and C2: which frames may wake the phone, and which never do. */
class CallClassTest {
    @Test
    fun eachFrameFallsInTheClassTheOwnerChose() {
        val rows = listOf(
            // Connection checks read no screen.
            Triple("mcp:ping", null, CallClass.PASS),
            Triple(Diagnostics.TYPE, null, CallClass.PASS),
            // A fresh screen read.
            Triple("mcp:get-page-snapshot", null, CallClass.WAKE),
            Triple("mcp:read-page", null, CallClass.WAKE),
            Triple("mcp:get-dom", null, CallClass.WAKE),
            Triple("mcp:capture-screenshot", null, CallClass.WAKE),
            // An app launch, and get_text (C2), which then reads its ref as stale.
            Triple("mcp:execute-action", "navigate", CallClass.WAKE),
            Triple("mcp:execute-action", "open_tab", CallClass.WAKE),
            Triple("mcp:execute-action", "switch_tab", CallClass.WAKE),
            Triple("mcp:execute-action", "getText", CallClass.WAKE),
            Triple("mcp:execute-action", "capture_screenshot", CallClass.WAKE),
            // Actions on refs never wake.
            Triple("mcp:execute-action", "click", CallClass.REF_ACTION),
            Triple("mcp:execute-action", "type", CallClass.REF_ACTION),
            Triple("mcp:execute-action", "scroll", CallClass.REF_ACTION),
            Triple("mcp:execute-action", "keyPress", CallClass.REF_ACTION),
            Triple("mcp:execute-action", "getAttribute", CallClass.REF_ACTION),
            Triple("mcp:execute-action", null, CallClass.REF_ACTION),
            Triple("mcp:go-back", null, CallClass.REF_ACTION),
            // The task ends.
            Triple("mcp:task-status", "complete_task", CallClass.TASK_END),
            Triple("mcp:task-status", "partial_task", CallClass.TASK_END),
            Triple("mcp:task-status", "fail_task", CallClass.TASK_END),
            // Calls that need the owner on the phone.
            Triple("mcp:fill-credential", null, CallClass.OWNER),
            Triple("mcp:use-payment-method", null, CallClass.OWNER),
            Triple("mcp:capabilities-invoke", null, CallClass.OWNER),
            // Discovery, listings, triggers, memory, guides and visual sessions.
            Triple("mcp:get-tabs", null, CallClass.OTHER),
            Triple("mcp:list-credentials", null, CallClass.OTHER),
            Triple("mcp:list-payments", null, CallClass.OTHER),
            Triple("mcp:capabilities-search", null, CallClass.OTHER),
            Triple("mcp:trigger", null, CallClass.OTHER),
            Triple("mcp:list-triggers", null, CallClass.OTHER),
            Triple("mcp:search-memory", null, CallClass.OTHER),
            Triple("mcp:get-memory", null, CallClass.OTHER),
            Triple("mcp:get-site-guides", null, CallClass.OTHER),
            Triple("mcp:list-sessions", null, CallClass.OTHER),
            Triple("mcp:get-logs", null, CallClass.OTHER),
            Triple("mcp:start-visual-session", null, CallClass.OTHER),
            Triple("mcp:end-visual-session", null, CallClass.OTHER),
            Triple("", null, CallClass.OTHER),
        )
        for ((type, tool, expected) in rows) assertEquals("$type $tool", expected, CallClass.of(type, tool))
        // A wake tool's name on another frame type does not make it a wake.
        assertEquals(CallClass.OTHER, CallClass.of("mcp:get-tabs", "navigate"))
        assertEquals(CallClass.TASK_END, CallClass.of("mcp:task-status", "navigate"))
    }
}
