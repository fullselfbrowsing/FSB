package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.act.ResultWords
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class AutopilotToolsTest {
    private fun yes(vararg fields: Pair<String, Any?>) = JSONObject().put("success", true).apply { fields.forEach { (key, value) -> put(key, value) } }
    private fun no(code: String) = JSONObject().put("success", false).put("errorCode", code).put("error", ResultWords.wordsFor(code).why).put("recoveryHint", ResultWords.wordsFor(code).next)

    // ---- the table ----
    @Test
    fun everyOfferedToolIsOneThePhoneAnswers() {
        val phone = File(System.getProperty("fsb.repo.root")!!, "android/app/src/main/java/com/fullselfbrowsing/phone").walk().filter { it.extension == "kt" && "autopilot" !in it.path }.joinToString("\n") { it.readText() }
        for (tool in appTools.offered(images = true)) {
            assertTrue("no answer to ${tool.type}", "\"${tool.type}\"" in phone)
            tool.verb?.let { assertTrue("no answer to $it", "\"$it\"" in phone) }
        }
    }

    @Test
    fun whatOnlyATerminalCanUseIsNotOffered() {
        val names = appTools.names
        listOf("run_task", "stop_task", "get_task_status", "trigger", "get_logs", "list_browsers", "pair_phone", "get_dom_snapshot", "execute_js").forEach { assertFalse(it, it in names) }
        listOf("open_tab", "click", "type_text", "get_page_snapshot", "complete_task", "fill_credential").forEach { assertTrue(it, it in names) }
        assertFalse(appTools.offered(images = false).any { it.name == AutopilotTools.SCREENSHOT })
        assertEquals(names.size - 1, appTools.offered(images = false).size)
    }

    @Test
    fun aRequiredFieldIsAField() = appTools.offered(images = true).forEach { tool ->
        tool.required.forEach { assertTrue("${tool.name}.$it", tool.fields.has(it)) }
        tool.sentAs.keys.forEach { assertTrue("${tool.name}.$it", tool.fields.has(it)) }
    }

    @Test
    fun whatMayRunBeforeTheSentenceIsOverChangesNothing() {
        listOf("get_page_snapshot", "list_tabs", "open_tab", "scroll").forEach { assertTrue(it, appTools.isEarly(it)) }
        listOf("click", "type_text", "complete_task", "fill_credential", "invoke_capability", "press_key", "close_tab").forEach { assertFalse(it, appTools.isEarly(it)) }
    }

    @Test
    fun theTwoReadsOfAScreenSayThatTheyReturnTheSame() {
        // Quick task 261225-rqs: on a phone both return one text. A model that is told to confirm with the second is fed
        // the screen twice.
        val snapshot = appTools.find("get_page_snapshot")!!.description
        assertTrue(snapshot, snapshot.startsWith("List what is on the screen now:") && "after it changes or scrolls" in snapshot)
        assertEquals("The same text as get_page_snapshot returns. One of the two is enough.", appTools.find("read_page")!!.description)
        assertEquals(setOf("get_page_snapshot", "read_page"), AutopilotTools.SCREENS)
    }

    // ---- arguments ----
    @Test
    fun argumentsAreTakenInTheTypesTheToolAsksFor() {
        val at = appTools.check(call("click_at", "x" to "120", "y" to 40.5, "made_up" to true))
        assertNull(at.problem)
        assertEquals(120L, at.args!!.get("x"))
        assertFalse("a field the tool does not have never reaches the phone", at.args.has("made_up"))
        assertEquals("x is not a number. Send the call again.", appTools.check(call("click_at", "x" to "left", "y" to 1)).problem)
        assertEquals("x is missing. Send the call again.", appTools.check(call("click_at", "x" to JSONObject.NULL, "y" to 1)).problem)
    }

    @Test
    fun aValueOutsideItsListIsRefusedWithTheList() {
        val (tool, field) = appTools.offered(true).firstNotNullOf { tool -> tool.fields.keys().asSequence().firstOrNull { tool.fields.getJSONObject(it).has("enum") }?.let { tool to it } }
        val problem = appTools.check(call(tool.name, field to "sideways")).problem.orEmpty()
        assertTrue(problem, problem.startsWith("$field must be one of "))
    }

    // ---- frames ----
    @Test
    fun anActionIsTheFrameATerminalSends() {
        val frame = JSONObject(appTools.frame("7", call("type_text", "selector" to "e4", "text" to "Bread", "visual_reason" to "Adding bread"), "fsb-voice", "FSB Voice"))
        assertEquals("mcp:execute-action", frame.getString("type"))
        assertEquals("7", frame.getString("id"))
        assertEquals("fsb-voice", frame.getString("agentId"))
        val payload = frame.getJSONObject("payload")
        assertEquals("type", payload.getString("tool"))
        assertEquals(setOf("ref", "text"), payload.getJSONObject("params").keys().asSequence().toSet())
        assertEquals("Adding bread", payload.getJSONObject("visualSession").getString("visualReason"))
        assertFalse(payload.getJSONObject("visualSession").getBoolean("isFinal"))
    }

    @Test
    fun aDragNamesBothItsEnds() {
        val params = JSONObject(appTools.frame("1", call("drag_drop", "sourceSelector" to "e1", "targetSelector" to "e2"), "a", "c")).getJSONObject("payload").getJSONObject("params")
        assertEquals(setOf("sourceRef", "targetRef"), params.keys().asSequence().toSet())
    }

    @Test
    fun aReadSendsItsFieldsAloneAndAnEndingItsTool() {
        val read = JSONObject(appTools.frame("1", call("get_page_snapshot"), "a", "c")).getJSONObject("payload")
        assertEquals(0, read.length())
        val end = JSONObject(appTools.frame("1", call("complete_task", "summary" to "Done"), "a", "c")).getJSONObject("payload")
        assertEquals("complete_task", end.getString("tool"))
        assertEquals("Done", end.getJSONObject("params").getString("summary"))
    }

    // ---- outcomes ----
    @Test
    fun theOutcomeSaysWhatWasSeenAndNoMore() {
        fun label(name: String, answer: JSONObject?) = appTools.outcome(name, answer).label
        assertEquals("ok · screen changed", label("click", yes("hadEffect" to true)))
        assertEquals("sent · no change seen", label("click", yes("hadEffect" to false)))
        assertEquals("ok · value set", label("type_text", yes("hadEffect" to true)))
        assertEquals("ok · value set", label("click", yes("hadEffect" to true, "change_report" to JSONObject().put("inputs_changed", JSONObject().put("e1", JSONObject().put("after", "on"))))))
        assertEquals("ok · not checked", label("open_tab", yes("hadEffect" to false)))
        assertEquals("ok · value set", label("fill_credential", yes("filled" to true)))
        assertEquals("ok", label("read_page", yes("text" to "Hello")))
        assertEquals("error: delivery unknown", label("click", null))
        assertEquals("error: delivery unknown", label("click", no(ResultWords.GESTURE_UNCONFIRMED)))
        assertEquals("ok · done", label("scroll_to_bottom", yes("hadEffect" to false, "status" to com.fullselfbrowsing.phone.act.ActionExecutor.AT_BOTTOM)))
        assertTrue(label("click", no("text_not_found")).startsWith("error: "))
    }

    @Test
    fun aChangeReportBecomesLines() {
        val answer = yes("hadEffect" to true, "change_report" to JSONObject()
            .put("url", JSONObject().put("changed", true).put("before", "app://com.a/Main").put("after", "app://com.b/Main"))
            .put("dialogs_opened", JSONArray().put(JSONObject().put("text", "Discard draft?")))
            .put("inputs_changed", JSONObject().put("e3", JSONObject().put("after", "Bread")))
            .put("nodes_added", JSONArray().put(JSONObject().put("selector", "e9").put("tag", "button").put("text", "Undo"))))
        val lines = appTools.detail("click", answer, appTools.outcome("click", answer)).lines()
        assertEquals(listOf("app in front: app://com.b", "a dialog opened: \"Discard draft?\"", "e3 now holds: \"Bread\"", "new: e9 button \"Undo\""), lines)
    }

    @Test
    fun aTapWhereThePhoneListsNothingSaysSoInWhatThisAgentCanDo() {
        // It cannot ask the user, and a model that takes no images is not offered a picture. The rest stands.
        val answer = yes("hadEffect" to false, "status" to "ok", "note" to ResultWords.UNSEEN)
        val outcome = appTools.outcome("click_at", answer)
        assertEquals("sent · no change seen", outcome.label)
        val blind = "FSB sees no control or text at this point, so it cannot tell if the tap did anything."
        val hidden = "If nothing changed, Android may be hiding the control from FSB and ignoring its taps."
        val end = "If you cannot go on without the user, end with partial_task and say what they should do."
        assertEquals("hint: $blind Call capture_screenshot to check. $hidden $end", appTools.detail("click_at", answer, outcome, images = true))
        assertEquals("hint: $blind $hidden $end", appTools.detail("click_at", answer, outcome, images = false))
        assertEquals("", appTools.detail("click_at", yes("hadEffect" to false), outcome))
    }

    @Test
    fun noHintAsksForWhatOnlyATerminalsAgentCanDo() {
        val theirs = Regex("list_browsers|pair_phone|get_logs|list_sessions|stop_trigger|\\bin chat\\b|\\bask (?:the|them) ", RegexOption.IGNORE_CASE)
        for (code in ResultWords.codes) {
            val hint = appTools.hint(code, ResultWords.wordsFor(code).next)
            assertFalse("$code: $hint", theirs.containsMatchIn(hint))
            assertTrue("$code has no next step", hint.startsWith("hint: "))
        }
    }

    @Test
    fun whatThePhoneFoundForThisCallStaysInTheHint() {
        val next = ResultWords.wordsFor("app_off").next
        assertTrue(appTools.hint("app_off", "$next It offers: Email, Phone.").endsWith("under Safeguard. It offers: Email, Phone."))
    }
}
