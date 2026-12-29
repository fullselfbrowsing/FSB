package com.fullselfbrowsing.phone.autopilot

import org.json.JSONArray
import org.json.JSONObject

/**
 * A streamed chat reply, put back together as the reply that would have come in one piece, for [OpenRouterChat.read].
 *
 * Nothing is done with half a reply. It is streamed only so that a long one keeps the connection to FSB's server alive,
 * which gives up on a reply that says nothing for a minute.
 */
internal object StreamedReply {
    /** [text] is all that came. One that is no stream, such as a refusal, stays as it is. */
    fun whole(text: String): String {
        if (text.trimStart().startsWith("{")) return text
        var error: Any? = null
        var usage: JSONObject? = null
        var provider = ""
        var finish = ""
        val said = StringBuilder()
        val refusal = StringBuilder()
        val calls = mutableListOf<JSONObject>()
        val reasoning = mutableListOf<JSONObject>()
        for (line in text.lineSequence()) {
            // Between the events stand blank lines and comments, which keep the connection open.
            val event = if (line.startsWith("data:")) runCatching { JSONObject(line.substring(5)) }.getOrNull() ?: continue else continue
            event.optJSONObject("error")?.let { error = it }
            event.optJSONObject("usage")?.let { usage = it }
            if (provider.isEmpty()) provider = event.text("provider")
            val choice = event.optJSONArray("choices")?.optJSONObject(0) ?: continue
            choice.optJSONObject("error")?.let { error = it }
            choice.text("finish_reason").let { if (it.isNotEmpty()) finish = it }
            val delta = choice.optJSONObject("delta") ?: continue
            said.append(delta.text("content"))
            refusal.append(delta.text("refusal"))
            delta.optJSONArray("tool_calls")?.objects()?.forEach { calls.add(it) }
            delta.optJSONArray("reasoning_details")?.objects()?.forEach { reasoning.add(it) }
        }
        val whole = JSONObject().put("provider", provider)
        usage?.let { whole.put("usage", it) }
        if (error != null) return whole.put("error", error).toString()
        // Whoever breaks a stream off says so by leaving the end out.
        if (finish.isEmpty()) finish = "error"
        val message = JSONObject().put("content", said.toString()).put("refusal", refusal.toString())
        joinedCalls(calls).let { if (it.length() > 0) message.put("tool_calls", it) }
        joinedReasoning(reasoning).let { if (it.length() > 0) message.put("reasoning_details", it) }
        return whole.put("choices", JSONArray().put(JSONObject().put("finish_reason", finish).put("message", message))).toString()
    }

    private class Call(val index: Int, var id: String) {
        var name = ""
        val arguments = StringBuilder()
    }

    /** A call comes in pieces that share its number; its id and its name stand in the first of them. */
    private fun joinedCalls(pieces: List<JSONObject>): JSONArray {
        val calls = mutableListOf<Call>()
        for (piece in pieces) {
            val id = piece.text("id")
            val index = piece.optInt("index", -1)
            val mine = when {
                index >= 0 -> calls.firstOrNull { it.index == index }
                // A provider that numbers nothing begins a new call with a new id.
                id.isEmpty() || calls.lastOrNull()?.id == id -> calls.lastOrNull()
                else -> null
            } ?: Call(index, id).also { calls += it }
            if (mine.id.isEmpty()) mine.id = id
            val made = piece.optJSONObject("function") ?: continue
            if (mine.name.isEmpty()) mine.name = made.text("name")
            mine.arguments.append(made.text("arguments"))
        }
        return JSONArray(calls.map {
            JSONObject().put("id", it.id).put("type", "function").put("function", JSONObject().put("name", it.name).put("arguments", it.arguments.toString()))
        })
    }

    /** The pieces of one thought follow one another. It goes back to the model whole, as OpenRouter asks for. */
    private fun joinedReasoning(pieces: List<JSONObject>): JSONArray {
        val whole = mutableListOf<JSONObject>()
        for (piece in pieces) {
            val last = whole.lastOrNull()
            val field = when (piece.text("type")) {
                "reasoning.text" -> "text"
                "reasoning.summary" -> "summary"
                else -> null // a sealed one stands for itself
            }
            if (last == null || field == null || last.text("type") != piece.text("type") || last.opt("index") != piece.opt("index")) {
                whole += JSONObject(piece.toString())
                continue
            }
            val text = last.text(field) + piece.text(field)
            for (name in piece.keys()) if (last.text(name).isEmpty()) last.put(name, piece.get(name)) // a signature comes last
            last.put(field, text)
        }
        return JSONArray(whole)
    }
}
