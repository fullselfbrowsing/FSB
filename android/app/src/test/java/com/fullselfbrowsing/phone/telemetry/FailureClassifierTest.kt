package com.fullselfbrowsing.phone.telemetry

import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.bridge.HandleResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class FailureClassifierTest {
    private val action = "mcp:execute-action"
    private fun failed(code: String?, payload: Map<String, Any?> = emptyMap()) = HandleResult(false, code, payload)
    private fun row(code: String?, tool: String? = "click", keys: Set<String> = setOf("ref"), type: String = action) =
        FailureClassifier.row(type, tool, keys, failed(code))

    /** The plan's table, row by row, with the stage upstream's rule gives each reason. */
    @Test
    fun everyRowOfTheTable() {
        val table = mapOf(
            ("target_not_found" to "browser_action") to listOf("text_not_found", "option_not_found", "refStale"),
            ("invalid_arguments" to "setup") to listOf("invalid_arguments", "invalid_condition", "invalid_extraction", "invalid_timeout",
                "invalid_trigger_id", "selector_not_ref", "stable_locator_required", "text_ambiguous"),
            ("permission_denied" to "setup") to listOf("app_off", "app_ask", "otp_refused", "capture_refused", "advanced_protection",
                "gesture_blocked"),
            ("restricted_page" to "setup") to listOf("own_app", "no_go"),
            ("route_unavailable" to "setup") to listOf("TOOL_ABSENT", "capability_unavailable", "capability_not_found",
                "watch_not_supported", "blocking_watch_not_supported", "key_unavailable", "attribute_unavailable"),
            ("bridge_unavailable" to "connection") to listOf("device_disconnected", "connection_lost", "pairing_lost", "service_restart",
                "not-ready"),
            ("foreground_required" to "browser_action") to listOf("locked", "screen_off", "phone_asleep", "phone_waking",
                "system_screen_not_in_front"),
            ("page_unresponsive" to "browser_action") to listOf("stuck", "observation_unavailable"),
            ("timeout" to "browser_action") to listOf("wake_expired", "authentication_timeout"),
            ("effect_uncertain" to "effect_verification") to listOf("gesture_unconfirmed"),
        )
        for ((expected, codes) in table) for (code in codes) {
            val (reason, stage) = expected
            val made = row(code)!!
            assertEquals(code, reason, made.reason)
            assertEquals(code, stage, made.stage)
            assertEquals(code, "click", made.tool)
            assertEquals(code, "unknown", made.recovery)
            assertEquals(code, if (stage == "browser_action" || stage == "effect_verification") "reference" else null, made.method)
            assertTrue("$code is one the app words", code in ResultWords.codes)
        }
        assertEquals("nothing else is mapped", table.values.flatten().toSet(), FailureClassifier.REASONS.keys)
    }

    @Test
    fun whatTheOwnerOrAStopDecidedIsNoFailure() {
        val ignored = setOf("confirmation_denied", "approval_expired", "vault_approval_denied", "confirmation_pending",
            "confirmation_required", "approval_required", "paused", "self_disabled", "idle_timeout", "task_complete", "phone_in_use",
            "another_agent", "unexpected_touch")
        assertEquals(ignored, FailureClassifier.IGNORED)
        for (code in ignored) {
            assertNull(code, row(code))
            assertTrue("$code is one the app words", code in ResultWords.codes)
        }
        assertNull("a success", FailureClassifier.row(action, "click", emptySet(), HandleResult(true, null)))
        assertNull("still held", FailureClassifier.row(action, "click", emptySet(), HandleResult(false, "not-ready", hold = true)))
    }

    @Test
    fun everyOtherCodeTheAppSendsIsUnknownAndEveryRowIsValid() {
        for (code in ResultWords.codes + listOf(null, "never heard of it", "com.example.secret")) {
            val made = row(code) ?: continue
            if (code !in FailureClassifier.REASONS) assertEquals("$code", FailureRow("browser_action", "click", "unknown", method = "reference"), made)
            for (tool in listOf("click", "type", "navigate", "readPage", "vault", null)) for (keys in listOf(emptySet(), setOf("text"), setOf("x", "y"))) {
                val any = row(code, tool, keys)!!
                assertTrue("$code $tool $any", FailureSchema.validRow(any.json(1)))
            }
        }
        for (vault in listOf("vault_empty", "vault_timed_out", "trigger_cap", "task_failed")) assertEquals(vault, "unknown", row(vault)!!.reason)
    }

    @Test
    fun aToolIsItsFamilyOrOther() {
        val families = mapOf(
            "click" to "click", "cdpClickAt" to "click", "rightClick" to "click", "doubleClick" to "click", "cdpDoubleClickAt" to "click",
            "cdpClickAndHold" to "click", "type" to "type", "cdpInsertText" to "type", "clearInput" to "type",
            "cdpCaptureScreenshot" to "screenshot", "capture_screenshot" to "screenshot", "navigate" to "navigate", "refresh" to "navigate",
            "go_back" to "navigate", "go_forward" to "navigate", "open_tab" to "open_tab", "close_tab" to "close_tab", "readPage" to "read_page",
            "getText" to "read_page", "getAttribute" to "read_page", "execute_js" to "execute_js", "scroll" to "other", "pressEnter" to "other",
            "com.example.app" to "other", "" to "other",
        )
        for ((tool, family) in families) assertEquals(tool, family, row("stuck", tool)!!.tool)
        assertEquals("other", row("stuck", null)!!.tool)
        val messages = mapOf(
            "mcp:get-dom" to "snapshot", "mcp:get-page-snapshot" to "snapshot", "mcp:read-page" to "read_page",
            "mcp:capture-screenshot" to "screenshot", "mcp:start-automation" to "task", "mcp:list-credentials" to "other",
            "mcp:go-back" to "other",
        )
        // The type decides, whatever tool the frame names.
        for ((type, family) in messages) assertEquals(type, family, row("stuck", "click", type = type)!!.tool)
        assertEquals("setup", row("stuck", null, type = "mcp:start-automation")!!.stage)
        for (type in listOf("mcp:get-diagnostics", "mcp:ping", "mcp:pong", "mcp:get-status", "mcp:stop-trigger", "mcp:stop-automation",
            "device:pair", "", "click")) assertNull(type, row("stuck", type = type))
    }

    /** Upstream reads its registry for this; the vendored copy is the same file. */
    @Test
    fun theVerbsAreTheRegistrysOwn() {
        val lines = File(System.getProperty("fsb.repo.root")!!, "vendor/fsb/mcp/ai/tool-definitions.cjs").readLines()
        val verbs = LinkedHashMap<String, String>()
        var tool = ""
        for (line in lines) {
            Regex("^    name: '([a-z_]+)',").find(line)?.let { tool = it.groupValues[1] }
            Regex("^    _(?:contentVerb|cdpVerb): '([A-Za-z]+)'").find(line)?.let { verbs[it.groupValues[1]] = tool }
        }
        assertTrue("found ${verbs.size}", verbs.size > 25)
        fun family(tool: String) = row("stuck", tool)!!.tool
        // A verb leads to its tool's family, and the table has the verbs that need it and no others.
        for ((verb, name) in verbs) assertEquals(verb, family(name), family(verb))
        assertEquals(verbs.filter { (verb, name) -> verb != name && family(name) != "other" }, FailureClassifier.VERBS)
    }

    @Test
    fun howATargetWasNamedIsReadFromTheArgumentNamesAlone() {
        fun method(tool: String, vararg keys: String) = row("stuck", tool, keys.toSet())!!.method
        assertEquals("selector", method("click", "selector", "ref", "x", "y", "text"))
        assertEquals("reference", method("click", "ref", "x", "y"))
        assertEquals("reference", method("click", "elementId"))
        assertEquals("reference", method("type", "element_id", "text"))
        assertEquals("coordinates", method("cdpClickAt", "x", "y", "text"))
        assertEquals("other", method("click", "text"))
        assertNull("text is what a type types", method("type", "text"))
        assertNull(method("click", "x"))
        assertNull(method("click"))
        assertNull("no target to name", method("navigate", "ref"))
        assertNull(method("scroll", "ref"))
    }

    @Test
    fun aFailedTaskIsAFailureOfTheTask() {
        val task = FailureRow("task", "task", "task_failed")
        val payload = mapOf("status" to "failed", "tool" to "fail_task")
        assertEquals(task, FailureClassifier.row("mcp:task-status", "fail_task", setOf("reason"), failed(null, payload)))
        // The same call refused is that refusal.
        assertEquals("foreground_required", row("locked", "fail_task", type = "mcp:task-status")!!.reason)
        assertNull(FailureClassifier.row("mcp:task-status", "partial_task", emptySet(), HandleResult(true, null, mapOf("status" to "partial"))))
        assertNull(row("task_complete", "complete_task", type = "mcp:task-status"))
    }
}
