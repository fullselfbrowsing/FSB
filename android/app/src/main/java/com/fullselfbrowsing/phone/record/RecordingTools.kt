package com.fullselfbrowsing.phone.record

import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.safety.ConfirmationGate
import org.json.JSONObject

/** The session read tools. Reading a session never acts on the phone. */
internal class RecordingTools(
    private val journal: SessionJournal,
    private val gate: ConfirmationGate,
    private val blocked: () -> Boolean,
    /** Whether a session can be watched on the phone, and its size. The recording itself is never sent. */
    private val recordingOf: (String) -> Map<String, Any?>,
) {
    fun handle(raw: String): HandleResult? {
        val type = EnvelopeCodec.field(raw, "type")
        if (type !in tools) return null
        if (blocked()) return fail("recording_unavailable")
        if (gate.isPending) return fail("confirmation_pending")
        val frame = runCatching { JSONObject(raw) }.getOrNull() ?: return fail("invalid_arguments")
        val payload = frame.optJSONObject("payload") ?: return fail("invalid_arguments")
        val id = payload.optString("sessionId")
        return when (type) {
            "mcp:list-sessions" -> ok(mapOf("sessions" to journal.list(payload.optInt("limit", 30)).map {
                it + ("recording" to recordingOf(it["sessionId"].toString()))
            }))
            "mcp:get-session" -> {
                val detail = journal.detail(id) ?: return fail("session_not_found")
                // A session still in progress can grow, so it is not final.
                val final = (detail["outcome"] as? Map<*, *>)?.get("status") != SessionJournal.RUNNING
                if (payload.optString("format") == "text") {
                    val text = journal.logs(id, 200).orEmpty().joinToString("\n") { it["text"].toString() }
                    ok(mapOf("text" to text, "final" to final))
                } else ok(mapOf("session" to detail + ("recording" to recordingOf(id)), "final" to final))
            }
            else -> {
                val logs = journal.logs(id.ifBlank { null }, payload.optInt("count", 50))
                    ?: return fail("session_not_found")
                ok(mapOf("logs" to logs))
            }
        }
    }

    companion object {
        private val tools = setOf("mcp:list-sessions", "mcp:get-session", "mcp:get-logs")
        private fun ok(payload: Map<String, Any?>) = HandleResult(true, null, payload)
        private fun fail(code: String) = HandleResult(false, code)
    }
}
