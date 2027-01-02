package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.act.ActionExecutor
import com.fullselfbrowsing.phone.act.ResultWords
import org.json.JSONArray
import org.json.JSONObject

/** What the phone answered to one call: the payload of its result frame, or null when none came in time. */
internal class PhoneAnswer(
    val payload: JSONObject?,
    /** How long the user took over a question the phone asked them. It does not count against the run's time. */
    val askedMs: Long = 0,
)

/** What one call amounted to, in the words of the system prompt. */
internal class CallOutcome(val kind: Kind, val label: String, /** The same in one word, for the debug log. */ val word: String = kind.name.lowercase()) {
    enum class Kind { OK, SENT, UNKNOWN, FAILED }

    companion object {
        val READ = CallOutcome(Kind.OK, "ok", "read")
        val CHANGED = CallOutcome(Kind.OK, "ok · screen changed", "changed")
        val VALUE = CallOutcome(Kind.OK, "ok · value set", "value")
        val DONE = CallOutcome(Kind.OK, "ok · done", "done")
        val UNCHECKED = CallOutcome(Kind.OK, "ok · not checked", "unchecked")
        val SENT = CallOutcome(Kind.SENT, "sent · no change seen")
        val UNKNOWN = CallOutcome(Kind.UNKNOWN, "error: delivery unknown")

        fun failed(why: String) = CallOutcome(Kind.FAILED, "error: " + LoopContext.clip(why.replace(Regex("\\s+"), " ").trim().ifEmpty { "the action failed" }, 400))
    }
}

/**
 * The tools of the autopilot: what a terminal's agent has on this phone, less what only an agent that comes back later
 * can use. The table is written from FSB's own registry by `scripts/generate-autopilot-tools.mjs`, and a call becomes
 * the same frame a terminal's would be, so that every rule of the phone holds for both.
 */
internal class AutopilotTools(table: String) {
    class Tool(
        val name: String,
        val description: String,
        val parameters: JSONObject,
        /** The frame's type, and for an action the verb in it. */
        val type: String,
        val verb: String?,
        /** Fields the phone knows by another name. */
        val sentAs: Map<String, String>,
        val readOnly: Boolean,
        val timeoutMs: Long,
    ) {
        val fields: JSONObject = parameters.getJSONObject("properties")
        val required: List<String> = parameters.getJSONArray("required").let { list -> List(list.length()) { list.getString(it) } }
    }

    private val tools: Map<String, Tool> = JSONArray(table).let { list ->
        (0 until list.length()).map { list.getJSONObject(it) }.associate { one ->
            val name = one.getString("name")
            val sentAs = one.optJSONObject("sent_as")
            name to Tool(
                name, one.getString("description"), one.getJSONObject("parameters"), one.getString("type"),
                one.text("verb").ifEmpty { null },
                sentAs?.keys()?.asSequence()?.associateWith { sentAs.getString(it) }.orEmpty(),
                one.optBoolean("read_only"), one.optLong("timeout_ms", CALL_MS),
            )
        }
    }

    val names: Set<String> get() = tools.keys

    fun find(name: String): Tool? = tools[name]

    /** What the model is offered. One that takes no images is not offered a picture. */
    fun offered(images: Boolean): List<Tool> = tools.values.filter { images || it.name != SCREENSHOT }

    fun isRead(name: String): Boolean = tools[name]?.readOnly == true && name !in CLOSING

    /** May run while the user is still saying the task: reads, and what only looks around. */
    fun isEarly(name: String): Boolean = isRead(name) || name in EARLY

    /**
     * The arguments in the types the tool asks for, or what is wrong with them. Models send a number as text now and
     * then, which is taken for what it says.
     */
    fun check(call: ToolCall): Checked {
        call.broken?.let { return Checked(null, "the arguments were not valid JSON. Send the call again with complete arguments.") }
        val tool = tools[call.name] ?: return Checked(null, "unknown tool \"${call.name}\". Use one of the declared tools.")
        val args = JSONObject()
        for (name in call.args.keys()) {
            val shape = tool.fields.optJSONObject(name) ?: continue // not a field of this tool: the phone never sees it
            val given = call.args.opt(name)?.takeIf { it != JSONObject.NULL } ?: continue
            val value: Any? = when (shape.optString("type")) {
                "number", "integer" -> (given as? Number) ?: (given as? String)?.trim()?.toDoubleOrNull()?.takeIf(Double::isFinite)?.let { if (it % 1.0 == 0.0) it.toLong() else it }
                "boolean" -> (given as? Boolean) ?: (given as? String)?.trim()?.lowercase()?.toBooleanStrictOrNull()
                "object" -> (given as? JSONObject) ?: (given as? String)?.let { text -> runCatching { JSONObject(text) }.getOrNull() }
                else -> given.toString()
            }
            val allowed = shape.optJSONArray("enum")
            if (value == null) return Checked(null, "$name is not a ${shape.optString("type")}. Send the call again.")
            if (allowed != null && (0 until allowed.length()).none { allowed.get(it) == value }) return Checked(null, "$name must be one of ${allowed.join(", ")}.")
            args.put(name, value)
        }
        val missing = tool.required.filter { args.text(it).isBlank() }
        if ("visual_reason" in missing) return Checked(null, "visual_reason is missing. Send the call again with a few words on what it is for, for example \"Opening the clock\".")
        if (missing.isNotEmpty()) return Checked(null, "${missing.joinToString(" and ")} ${if (missing.size == 1) "is" else "are"} missing. Send the call again.")
        return Checked(args, null)
    }

    class Checked(val args: JSONObject?, val problem: String?)

    /** The frame the call is on its way to the phone, as the server would have sent it for an agent of its own. */
    fun frame(id: String, call: ToolCall, agent: String, client: String): String {
        val tool = tools.getValue(call.name)
        val params = JSONObject()
        for (name in call.args.keys()) {
            if (name == "visual_reason") continue
            val value = call.args.get(name)
            // An element goes by its ref. Anything else under "selector" is refused by the phone in its own words.
            val field = if (name == "selector" && REF.matches(value.toString())) "ref" else tool.sentAs[name] ?: name
            params.put(field, value)
        }
        val reason = LoopContext.reasonOf(call)
        val payload = when (tool.type) {
            ACTION -> JSONObject().put("tool", tool.verb).put("params", params).apply {
                if (reason.isNotEmpty()) put("visualSession", JSONObject().put("visualReason", reason).put("client", client).put("isFinal", false))
            }
            TASK_STATUS -> JSONObject().put("tool", tool.name).put("params", params)
            else -> params
        }
        return JSONObject().put("id", id).put("type", tool.type).put("agentId", agent).put("client", client).put("payload", payload).toString()
    }

    /** What the phone's [answer] says became of the call. */
    fun outcome(name: String, answer: JSONObject?): CallOutcome {
        if (answer == null) return CallOutcome.UNKNOWN
        val code = answer.text("errorCode")
        if (!answer.optBoolean("success")) {
            if (code == ResultWords.GESTURE_UNCONFIRMED || code == DISCONNECTED) return CallOutcome.UNKNOWN
            return CallOutcome.failed(answer.text("error").ifEmpty { ResultWords.wordsFor(code).why })
        }
        if (isRead(name)) return CallOutcome.READ
        if (answer.optBoolean("filled")) return CallOutcome.VALUE
        if (name == "invoke_capability") return CallOutcome.UNCHECKED
        if (answer.optBoolean("hadEffect")) {
            val inputs = answer.optJSONObject("change_report")?.optJSONObject("inputs_changed")
            return if (name in VALUES || (inputs?.length() ?: 0) > 0) CallOutcome.VALUE else CallOutcome.CHANGED
        }
        return when {
            answer.text("status") == ActionExecutor.AT_TOP || answer.text("status") == ActionExecutor.AT_BOTTOM -> CallOutcome.DONE
            name in MOVES -> CallOutcome.UNCHECKED
            else -> CallOutcome.SENT
        }
    }

    /** What else the model is told, under the outcome. [images] is whether it can be shown a picture of the screen. */
    fun detail(name: String, answer: JSONObject?, outcome: CallOutcome, images: Boolean = true): String {
        if (answer == null) return "No answer came back in time."
        if (outcome.kind == CallOutcome.Kind.FAILED) return hint(answer.text("errorCode"), answer.text("recoveryHint"))
        if (outcome.kind == CallOutcome.Kind.UNKNOWN) return answer.text("error")
        return when (name) {
            "get_page_snapshot" -> answer.text("snapshot")
            "read_page", "get_text", "get_attribute" -> answer.text("text")
            SCREENSHOT -> "The picture follows."
            "list_tabs" -> apps(answer)
            else -> if (find(name)?.type == ACTION) changes(answer, images) else rest(answer)
        }
    }

    /**
     * The phone's advice for a terminal's agent, in what this one can do: it cannot ask the user, see the connection or
     * pair a phone, so advice that needs one of those becomes "end the task and say so".
     */
    internal fun hint(code: String, advice: String, images: Boolean = true): String {
        val general = ResultWords.wordsFor(code).next
        // A code can come with advice for one case of it, as `confirmation_pending` does under FSB's own screen. That stands.
        val own = HINTS[code]?.takeIf { advice.isEmpty() || advice.startsWith(general) }
        // What the phone found for this one call, such as the options of a list, stands after the general advice.
        val found = if (advice.startsWith(general)) advice.removePrefix(general).trim() else ""
        val parts = if (own != null) listOf(own, found) else {
            val sentences = (if (advice.isEmpty()) general else advice).split(SENTENCE).filter { images || SCREENSHOT !in it }
            val (theirs, mine) = sentences.partition { FOR_A_TERMINAL.containsMatchIn(it) }
            mine + if (theirs.isEmpty()) emptyList() else listOf("If you cannot go on without the user, end with partial_task and say what they should do.")
        }
        return parts.filter(String::isNotEmpty).joinToString(" ").let { if (it.isEmpty()) "" else "hint: $it" }
    }

    private fun apps(answer: JSONObject): String {
        val lines = mutableListOf<String>()
        answer.optJSONArray("tabs")?.objects()?.forEach {
            lines += "window ${it.text("tabId")}${if (it.optBoolean("active")) " (in front)" else ""}: " +
                if (it.text("package").isEmpty()) "an app the user has not allowed" else "${it.text("title")} ${it.text("url")}"
        }
        val recent = answer.optJSONArray("recentApps")?.objects()?.map { "${it.text("title")} ${it.text("url")}" }.orEmpty()
        if (recent.isNotEmpty()) lines += "opened lately: " + recent.joinToString(", ")
        answer.text("launchableApps").takeIf(String::isNotEmpty)?.let { lines += "every app that opens:\n$it" }
        return lines.joinToString("\n")
    }

    /** The change report in lines: what opened, what a field holds, what was turned over, what came, and what to know. */
    private fun changes(answer: JSONObject, images: Boolean): String {
        val report = answer.optJSONObject("change_report")
        val lines = mutableListOf<String>()
        answer.text("status").takeIf { it == ActionExecutor.AT_TOP || it == ActionExecutor.AT_BOTTOM }?.let(lines::add)
        answer.text("selected").takeIf(String::isNotEmpty)?.let { lines += "chosen: $it" }
        report?.optJSONObject("url")?.takeIf { it.optBoolean("changed") }?.let { url ->
            val (from, to) = listOf("before", "after").map { url.text(it).substringBeforeLast('/') }
            if (from != to) lines += "app in front: $to"
        }
        report?.optJSONArray("dialogs_opened")?.objects()?.forEach { lines += "a dialog opened: \"${it.text("text")}\"" }
        report?.optJSONObject("inputs_changed")?.let { inputs ->
            for (ref in inputs.keys()) lines += "$ref now holds: \"${LoopContext.clip(inputs.getJSONObject(ref).text("after"), 200)}\""
        }
        report?.optJSONArray("attrs_changed")?.objects()?.forEach {
            if (it.text("attr") != "region") lines += "${it.text("selector")} ${it.text("attr")}: ${LoopContext.clip(it.text("before"), 60)} -> ${LoopContext.clip(it.text("after"), 60)}"
        }
        val came = report?.optJSONArray("nodes_added")?.objects()?.filter { it.text("text").isNotEmpty() }.orEmpty()
        if (came.isNotEmpty()) lines += "new: " + came.joinToString(", ") { "${it.text("selector")} ${it.text("tag")} \"${LoopContext.clip(it.text("text"), 60)}\"" }
        answer.text("note").takeIf(String::isNotEmpty)?.let { lines += hint("", it, images) }
        return lines.joinToString("\n")
    }

    private fun rest(answer: JSONObject): String {
        val shown = JSONObject()
        for (key in answer.keys()) if (key !in PLUMBING && answer.opt(key) != JSONObject.NULL) shown.put(key, answer.get(key))
        return if (shown.length() == 0) "" else shown.toString()
    }

    companion object {
        const val ASSET = "autopilot-tools.json"
        const val SCREENSHOT = "capture_screenshot"
        val CLOSING = setOf("complete_task", "partial_task", "fail_task")
        /** Reading the screen settles a "sent · no change seen". A picture does not: it may never reach the model. */
        val SCREEN_READS = setOf("get_page_snapshot", "read_page", "get_text", "get_attribute")
        /** Both return the screen as one text, and on a phone the same one. */
        val SCREENS = setOf("get_page_snapshot", "read_page")
        /** What only brings an app to the front. */
        val OPENERS = setOf("open_tab", "navigate", "switch_tab")
        val TYPING = setOf("type_text", "insert_text")
        private const val CALL_MS = 45_000L
        private const val ACTION = "mcp:execute-action"
        private const val TASK_STATUS = "mcp:task-status"
        private const val DISCONNECTED = "device_disconnected"
        private val REF = Regex("e\\d+")
        private val EARLY = setOf("open_tab", "navigate", "switch_tab", "go_back", "scroll", "scroll_to_top", "scroll_to_bottom", "scroll_to_element", "scroll_at")
        /** What only goes somewhere: no change seen means it was there already. */
        private val MOVES = setOf("open_tab", "navigate", "switch_tab", "close_tab", "go_back", "press_key")
        private val VALUES = setOf("type_text", "insert_text", "clear_input", "select_option", "check_box")
        private val PLUMBING = setOf("success", "tool", "errorCode", "error", "recoveryHint", "status", "hadEffect", "change_report")

        private val SENTENCE = Regex("(?<=[.?!])\\s+")
        private val FOR_A_TERMINAL = Regex("list_browsers|pair_phone|in chat|get_logs|_trigger|list_sessions|\\b(?:ask|tell) (?:the|them|whether)|the user (?:turns|unlocks|brings|taps|checks)|\\bowner\\b", RegexOption.IGNORE_CASE)

        /** Where the general rule in [hint] is not enough. */
        private val HINTS = mapOf(
            "confirmation_denied" to "The user said no, or did not answer. Do not try it another way. End with partial_task and say that it did not go ahead.",
            "confirmation_pending" to "Wait for it: call get_page_snapshot to see what happened.",
            "confirmation_target_changed" to "Call get_page_snapshot, go back to the screen you meant, and send the action again.",
            "app_off" to "The user has set this app to Off in FSB. Use another app, or end with partial_task and say that they can allow it in the FSB app, under Safeguard.",
            "app_ask" to "The user has set this app to Ask in FSB. End with partial_task and say that they can allow it in the FSB app, under Safeguard.",
            "phone_in_use" to "End with partial_task and say that another agent is using the phone.",
            "otp_refused" to "One-time codes are for the user to type. End with partial_task and say so.",
            "own_app" to "Use the settings tool to read FSB's settings. The rest of the app is the user's.",
        )
    }
}

internal fun JSONArray.objects(): List<JSONObject> = (0 until length()).mapNotNull { optJSONObject(it) }
