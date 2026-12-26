package com.fullselfbrowsing.phone.bridge

data class Envelope(
    val id: String?,
    val type: String,
    val payload: Map<String, String>,
)

object EnvelopeCodec {
    fun field(text: String, name: String): String? {
        val frame = runCatching { org.json.JSONObject(text) }.getOrNull() ?: return null
        val payload = frame.optJSONObject("payload")
        val value = frame.opt(name) ?: payload?.opt(name) ?: payload?.optJSONObject("params")?.opt(name)
        return when (value) {
            is String -> value
            is Number -> value.toString()
            else -> null
        }
    }

    /** A yes/no field. Only a JSON true, or the text "true", counts as yes. */
    fun flag(text: String, name: String): Boolean {
        val frame = runCatching { org.json.JSONObject(text) }.getOrNull() ?: return false
        val payload = frame.optJSONObject("payload")
        val value = frame.opt(name) ?: payload?.opt(name) ?: payload?.optJSONObject("params")?.opt(name)
        return value == true || value == "true"
    }

    /** [text] with [name] set to [value] where a tool's own arguments are, or [text] itself when it is no frame. */
    fun withParam(text: String, name: String, value: String): String {
        val frame = runCatching { org.json.JSONObject(text) }.getOrNull() ?: return text
        val payload = frame.optJSONObject("payload") ?: return text
        (payload.optJSONObject("params") ?: payload).put(name, value)
        return frame.toString()
    }

    fun encode(id: String, type: String, payloadJson: String): String {
        return """{"id":"${escape(id)}","type":"${escape(type)}","payload":$payloadJson}"""
    }

    fun escape(value: String): String {
        return buildString {
            for (ch in value) {
                when (ch) {
                    '\\' -> append("\\\\")
                    '"' -> append("\\\"")
                    '\n' -> append("\\n")
                    '\r' -> append("\\r")
                    '\t' -> append("\\t")
                    else -> if (ch.code < 32) append("\\u%04x".format(ch.code)) else append(ch)
                }
            }
        }
    }
}
