package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.voice.Transcription
import com.fullselfbrowsing.phone.voice.Used
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.math.min
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject

/** One request to the model. */
internal class ChatRequest(
    val system: String,
    val messages: List<Message>,
    val tools: List<AutopilotTools.Tool> = emptyList(),
    val maxTokens: Int,
    /** The tools stay in the request, which a provider may have cached, and none may be called. */
    val noCalls: Boolean = false,
    /** False asks for no reasoning before the answer, for one that is needed at once. */
    val reasons: Boolean = true,
)

internal sealed interface ChatReply {
    /**
     * [refused]: the model or its provider declined to answer. The rest is for the usage figures and the debug log, and
     * none of it is a word of the talk: [cached] of the [input] tokens came from the provider's cache, [reasoned] of the
     * [output] tokens were reasoning, [usd] is what the reply was billed at, [provider] is who answered, and [tries] is
     * how many requests it took.
     */
    class Said(
        val message: Message.Reply,
        val input: Int,
        val output: Int,
        val refused: Boolean = false,
        val cached: Int = 0,
        val reasoned: Int = 0,
        val provider: String = "",
        val tries: Int = 1,
        val usd: Double = 0.0,
    ) : ChatReply

    /**
     * [status] is the HTTP status, or 0 when no answer came. [reason] is one of [Ending]'s when whoever answered named one,
     * which then goes before the status.
     */
    class Failed(val status: Int, val text: String, val reason: String = "") : ChatReply
}

/** The model. [ask] blocks until its whole reply is there, the time is up, or the halt comes. */
internal fun interface Chat {
    fun ask(request: ChatRequest, timeoutMs: Long, halt: Halt): ChatReply
}

/**
 * OpenRouter's chat completions with tools, with the owner's own key. The reply is not streamed: nothing can be done with
 * half a tool call. A 429, a 5xx and a dropped connection are tried again. Nothing here logs.
 *
 * With [trial] it asks FSB's server, which has the same form ([FsbTrial]). That one chooses the model and its provider
 * itself, says in a word of its own why it refuses, and is asked for a stream ([StreamedReply]).
 *
 * [session] is a random id for one talk. With it OpenRouter keeps every request of the talk with the provider that
 * answered the first, whose cache then holds the tools and the history: without it a provider is kept only once its
 * cache was seen to hit, and the first calls of a talk go to several. OpenRouter says it passes no raw id on.
 */
internal class OpenRouterChat(
    private val http: OkHttpClient,
    private val key: String,
    private val model: String,
    private val url: String = URL,
    private val retries: Int = RETRIES,
    private val delayMs: Long = DELAY_MS,
    private val session: String = "",
    private val trial: Boolean = false,
) : Chat {
    override fun ask(request: ChatRequest, timeoutMs: Long, halt: Halt): ChatReply {
        val endsAt = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        fun left() = TimeUnit.NANOSECONDS.toMillis(endsAt - System.nanoTime())
        val body = body(request).toString().toRequestBody(JSON)
        var tries = 0
        while (true) {
            if (halt.halted) return ChatReply.Failed(0, "stopped")
            val time = left()
            if (time <= 0) return failed(0, "the provider did not answer in time", trial)
            val call = http.newBuilder().callTimeout(time, TimeUnit.MILLISECONDS).readTimeout(time, TimeUnit.MILLISECONDS).build()
                .newCall(Request.Builder().url(url).header("Authorization", "Bearer $key")
                    .apply { if (trial && session.isNotEmpty()) header(Transcription.SESSION, session) }.post(body).build())
            var wait = min(delayMs shl tries, DELAY_MAX_MS)
            val reply = try {
                halt.during({ call.cancel() }) {
                    call.execute().use { response ->
                        retryAfter(response)?.let { wait = it }
                        val text = response.body.string()
                        read(response.code, if (trial) StreamedReply.whole(text) else text, tries + 1, trial)
                    }
                }
            } catch (_: IOException) {
                failed(0, "the connection to the provider failed", trial)
            }
            if (reply !is ChatReply.Failed || tries >= retries || !passes(reply) || wait > DELAY_MAX_MS || halt.halted) return reply
            tries += 1
            pause(min(wait, left()), halt)
        }
    }

    private fun pause(ms: Long, halt: Halt) {
        val gate = java.util.concurrent.CountDownLatch(1)
        halt.during(gate::countDown) { if (ms > 0) gate.await(ms, TimeUnit.MILLISECONDS) }
    }

    private fun retryAfter(response: Response): Long? = response.header("Retry-After")?.trim()?.toDoubleOrNull()?.let { (it * 1000).toLong() }

    internal fun body(request: ChatRequest): JSONObject = JSONObject().apply {
        put("model", model)
        put("messages", messages(request))
        put("max_tokens", request.maxTokens)
        put("temperature", 0)
        if (trial) put("stream", true) else {
            if (session.isNotEmpty()) put("session_id", session)
            put("provider", JSONObject().put("sort", SORT))
        }
        if (!request.reasons) put("reasoning", JSONObject().put("effort", "none"))
        if (request.tools.isNotEmpty()) {
            put("tools", JSONArray(request.tools.map {
                JSONObject().put("type", "function").put("function", JSONObject().put("name", it.name).put("description", it.description).put("parameters", it.parameters))
            }))
            put("tool_choice", if (request.noCalls) "none" else "auto")
        }
    }

    private fun messages(request: ChatRequest): JSONArray {
        val sent = JSONArray().put(JSONObject().put("role", "system").put("content", request.system))
        val pictures = mutableListOf<Picture>()
        // A tool's answer is text only in this format, so a picture follows the answers it is among.
        fun flush() {
            if (pictures.isEmpty()) return
            val content = JSONArray().put(JSONObject().put("type", "text").put("text", "The picture from the tool result:"))
            pictures.forEach { content.put(JSONObject().put("type", "image_url").put("image_url", JSONObject().put("url", "data:${it.mimeType};base64,${it.base64}"))) }
            sent.put(JSONObject().put("role", "user").put("content", content))
            pictures.clear()
        }
        for (message in request.messages) {
            if (message !is Message.Result) flush()
            when (message) {
                is Message.User -> sent.put(JSONObject().put("role", "user").put("content", message.text))
                is Message.Reply -> sent.put(JSONObject().put("role", "assistant").put("content", message.text.ifEmpty { JSONObject.NULL }).apply {
                    if (message.calls.isNotEmpty()) put("tool_calls", JSONArray(message.calls.map {
                        JSONObject().put("id", it.id).put("type", "function").put("function", JSONObject().put("name", it.name).put("arguments", it.args.toString()))
                    }))
                    message.reasoning?.let { put("reasoning_details", it) }
                })
                is Message.Result -> {
                    sent.put(JSONObject().put("role", "tool").put("tool_call_id", message.callId).put("content", message.text))
                    message.picture?.let(pictures::add)
                }
            }
        }
        flush()
        return sent
    }

    companion object {
        const val URL = "https://openrouter.ai/api/v1/chat/completions"
        private const val RETRIES = 3
        private const val DELAY_MS = 1_000L
        private const val DELAY_MAX_MS = 30_000L
        private val JSON = "application/json".toMediaType()

        /**
         * Which of a model's providers OpenRouter prefers. The reply is waited for whole, so its whole time counts, and
         * OpenRouter's throughput is the output over that time, the wait for the first token included.
         */
        const val SORT = "throughput"

        /** Another try can help with these. */
        private fun passes(failed: ChatReply.Failed) = failed.status.let { status ->
            if (failed.reason.isNotEmpty()) FsbTrial.passes(failed.reason) else status == 0 || status == 408 || status == 429 || status >= 500
        }

        /** [code] is the reason FSB's server names. OpenRouter's own codes are numbers, and stand in the [status]. */
        private fun failed(status: Int, text: String, trial: Boolean, code: String = "") =
            ChatReply.Failed(status, text, if (trial) FsbTrial.word(code, status) else "")

        /** OpenRouter reports some failures as HTTP 200 with an error object, in the reply or in its choice. */
        fun read(status: Int, text: String, tries: Int = 1, trial: Boolean = false): ChatReply {
            val body = runCatching { JSONObject(text) }.getOrNull()
            val choice = body?.optJSONArray("choices")?.optJSONObject(0)
            val error = body?.optJSONObject("error") ?: choice?.optJSONObject("error")
            if (error != null || status != 200) {
                val code = if (status != 200) status else error?.optInt("code") ?: 0
                val detail = error?.optJSONObject("metadata")?.text("raw").orEmpty()
                val said = listOf(error?.text("message") ?: "", detail).filter(String::isNotBlank).joinToString(": ")
                return failed(code, LoopContext.clip(said.ifEmpty { "HTTP $code" }, 1_000), trial, (error?.opt("code") as? String).orEmpty())
            }
            val message = choice?.optJSONObject("message") ?: return failed(502, "the reply had no message", trial)
            val finish = choice.text("finish_reason")
            if (finish == "error") return failed(502, "the provider broke off its reply", trial)
            val calls = message.optJSONArray("tool_calls")?.objects().orEmpty().mapIndexed { at, call ->
                val made = call.optJSONObject("function") ?: JSONObject()
                val written = made.text("arguments").ifBlank { "{}" }
                val args = runCatching { JSONObject(written) }.getOrNull()
                ToolCall(call.text("id").ifEmpty { "call_$at" }, made.text("name"), args ?: JSONObject(), if (args == null) written else null)
            }
            val usage = body.optJSONObject("usage")
            val refusal = message.text("refusal")
            return ChatReply.Said(
                Message.Reply(message.text("content").ifEmpty { refusal }.trim(), calls, finish == "length", message.optJSONArray("reasoning_details")),
                input = usage?.optInt("prompt_tokens") ?: 0,
                output = usage?.optInt("completion_tokens") ?: 0,
                refused = finish == "content_filter" || (refusal.isNotEmpty() && calls.isEmpty()),
                cached = usage?.optJSONObject("prompt_tokens_details")?.optInt("cached_tokens") ?: 0,
                reasoned = usage?.optJSONObject("completion_tokens_details")?.optInt("reasoning_tokens") ?: 0,
                provider = plainWord(body.text("provider")),
                tries = tries,
                usd = Used.billed(usage),
            )
        }
    }
}
