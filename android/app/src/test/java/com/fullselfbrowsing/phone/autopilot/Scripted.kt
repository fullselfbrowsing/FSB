package com.fullselfbrowsing.phone.autopilot

import java.io.File
import org.json.JSONObject

/** The tool table of the app, wherever the tests are started from. */
internal val appTools: AutopilotTools by lazy {
    val table = listOf("src/main/assets", "app/src/main/assets", "android/app/src/main/assets").map { File(it, AutopilotTools.ASSET) }.first(File::exists)
    AutopilotTools(table.readText())
}

/** A model that answers from a list, one after another, and keeps what it was asked. */
internal class ScriptedChat : Chat {
    val requests = mutableListOf<ChatRequest>()
    private val script = ArrayDeque<(ChatRequest) -> ChatReply>()

    fun then(reply: (ChatRequest) -> ChatReply) = apply { script += reply }
    fun then(vararg replies: Message.Reply) = apply { replies.forEach { one -> script += { said(one) } } }

    override fun ask(request: ChatRequest, timeoutMs: Long, halt: Halt): ChatReply {
        requests += request
        return (script.removeFirstOrNull() ?: error("asked more often than scripted: ${requests.size}"))(request)
    }

    val left get() = script.size

    /** What the calls of the newest reply were answered in request [index]. */
    fun answers(index: Int): List<String> = requests[index].messages.drop(requests[index].messages.indexOfLast { it is Message.Reply } + 1).filterIsInstance<Message.Result>().map { it.text }

    /** What stands after the answers there: notes, and what the user said. */
    fun notes(index: Int): List<String> = requests[index].messages.drop(requests[index].messages.indexOfLast { it is Message.Reply } + 1).filterIsInstance<Message.User>().map { it.text }
}

internal fun said(reply: Message.Reply, input: Int = 0) = ChatReply.Said(reply, input, 10)

private var made = 0
internal fun call(name: String, vararg args: Pair<String, Any?>) = ToolCall("call_${++made}", name, JSONObject().apply {
    args.forEach { (key, value) -> put(key, value) }
    val tool = appTools.find(name)
    if (tool != null && "visual_reason" in tool.required && !has("visual_reason")) put("visual_reason", "Going on")
})
internal fun reply(vararg calls: ToolCall, text: String = "", cutOff: Boolean = false) = Message.Reply(text, calls.toList(), cutOff)
internal fun click(ref: String) = call("click", "selector" to ref)
internal fun done(summary: String = "Done") = reply(call("complete_task", "summary" to summary))
internal fun partial(summary: String = "Some of it", blocker: String = "It stops here") = reply(call("partial_task", "summary" to summary, "blocker" to blocker))
internal fun failed(reason: String = "It cannot be done") = reply(call("fail_task", "reason" to reason))

/** A phone that answers each verb as told, and every other call with a change. */
internal class ScriptedPhone : PhoneHands {
    val frames = mutableListOf<JSONObject>()
    val on = mutableMapOf<String, (JSONObject) -> PhoneAnswer>()
    @Volatile var app = "Clock (com.clock)"
    var secretRef: String? = null
    var resumes = true
    var waitedForUser = 0

    override fun front() = app
    override fun secret(ref: String?) = ref == secretRef
    override fun resumed(halt: Halt): Boolean { waitedForUser += 1; return resumes }

    override fun send(id: String, frame: String, timeoutMs: Long, halt: Halt): PhoneAnswer {
        val sent = JSONObject(frame)
        frames += sent
        val payload = sent.getJSONObject("payload")
        val verb = payload.text("tool").ifEmpty { sent.getString("type") }
        return on[verb]?.invoke(payload) ?: when (verb) {
            "mcp:get-page-snapshot" -> ok("snapshot" to "# Clock\n`e1: button \"Start\"`")
            "mcp:read-page" -> ok("text" to "Timers")
            else -> changed()
        }
    }

    val verbs get() = frames.map { it.getJSONObject("payload").text("tool").ifEmpty { it.getString("type") } }

    companion object {
        fun ok(vararg fields: Pair<String, Any?>) = PhoneAnswer(JSONObject().put("success", true).apply { fields.forEach { (key, value) -> put(key, value) } })
        fun changed() = ok("hadEffect" to true, "status" to "ok")
        fun noEffect() = ok("hadEffect" to false, "status" to "ok")
        fun refused(code: String) = PhoneAnswer(JSONObject().put("success", false).put("errorCode", code).apply {
            com.fullselfbrowsing.phone.act.ResultWords.fields(code).forEach { (key, value) -> put(key, value) }
        })
    }
}
