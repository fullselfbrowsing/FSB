package com.fullselfbrowsing.phone.autopilot

import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What goes to OpenRouter and what is read from it, with no network: an interceptor answers. */
class OpenRouterChatTest {
    private val sent = mutableListOf<Request>()
    private val asked = AtomicInteger()

    private fun chat(vararg answers: Any, delayMs: Long = 1, session: String = "", trial: Boolean = false): OpenRouterChat {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            sent += chain.request()
            when (val answer = answers[minOf(asked.getAndIncrement(), answers.lastIndex)]) {
                is IOException -> throw answer
                is Pair<*, *> -> answer(chain.request(), answer.first as Int, answer.second as String)
                else -> answer(chain.request(), 200, answer as String)
            }
        }.build()
        return if (trial) OpenRouterChat(http, "an-id", FsbTrial.CHAT.id, FsbTrial.CHAT_URL, delayMs = delayMs, session = session, trial = true)
        else OpenRouterChat(http, "sk-or-test", "some/model", delayMs = delayMs, session = session)
    }

    private fun answer(request: Request, status: Int, text: String): Response {
        val wait = text.substringAfter("wait=", "").ifEmpty { null }
        return Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("x")
            .apply { wait?.let { header("Retry-After", it) } }.body(text.toResponseBody("application/json".toMediaType())).build()
    }

    private fun request(vararg messages: Message, noCalls: Boolean = false, reasons: Boolean = true, tools: Boolean = true) =
        ChatRequest("Be brief", messages.toList(), if (tools) appTools.offered(false) else emptyList(), 4096, noCalls, reasons)

    private fun body() = Buffer().also { sent.last().body!!.writeTo(it) }.readUtf8().let(::JSONObject)
    private val fine = """{"choices":[{"finish_reason":"stop","message":{"content":"Hello"}}],"usage":{"prompt_tokens":12,"completion_tokens":3}}"""

    // ---- the request ----
    @Test
    fun theRequestCarriesTheKeyTheToolsAndTheWholeHistory() {
        val tap = call("click", "selector" to "e1")
        val reply = Message.Reply("Tapping", listOf(tap), false, JSONArray().put(JSONObject().put("type", "reasoning.text")))
        chat(fine).ask(request(Message.User("Task: x"), reply, Message.Result(tap.id, "click", "ok"), Message.User("Note: y")), 5_000, Halt())
        assertEquals("https://openrouter.ai/api/v1/chat/completions", sent.single().url.toString())
        assertEquals("Bearer sk-or-test", sent.single().header("Authorization"))
        val body = body()
        assertEquals("some/model", body.getString("model"))
        assertEquals(4096, body.getInt("max_tokens"))
        assertEquals("auto", body.getString("tool_choice"))
        assertFalse("the model reasons as it does by default", body.has("reasoning"))
        assertEquals(appTools.offered(false).size, body.getJSONArray("tools").length())
        val messages = body.getJSONArray("messages").objects()
        assertEquals(listOf("system", "user", "assistant", "tool", "user"), messages.map { it.getString("role") })
        val made = messages[2].getJSONArray("tool_calls").getJSONObject(0)
        assertEquals(tap.id, made.getString("id"))
        assertTrue("arguments go as text", made.getJSONObject("function").get("arguments") is String)
        assertEquals(1, messages[2].getJSONArray("reasoning_details").length())
        assertEquals(tap.id, messages[3].getString("tool_call_id"))
    }

    @Test
    fun nothingButTheRequestItselfGoesAlong() {
        chat(fine).ask(request(Message.User("x")), 5_000, Halt())
        assertEquals("no name of the app, of the phone or of its owner", setOf("Authorization"), sent.single().headers.names())
    }

    @Test
    fun aTalkNamesItselfAndAsksForAQuickProvider() {
        // With its id every request of a talk goes to the provider that answered the first, whose cache is warm then.
        chat(fine, session = "7f0c1d2e").ask(request(Message.User("x")), 5_000, Halt())
        assertEquals("7f0c1d2e", body().getString("session_id"))
        assertEquals("throughput", body().getJSONObject("provider").getString("sort"))
        assertEquals("the id is in the body, and no header was added for it", setOf("Authorization"), sent.last().headers.names())
        chat(fine).ask(request(Message.User("x")), 5_000, Halt())
        assertFalse("there is no id without a talk", body().has("session_id"))
        assertEquals("throughput", body().getJSONObject("provider").getString("sort"))
    }

    @Test
    fun aReplyWithoutCallsKeepsTheToolsAndAnUrgentOneDoesNotReason() {
        chat(fine).ask(request(Message.User("x"), noCalls = true, reasons = false), 5_000, Halt())
        assertEquals("none", body().getString("tool_choice"))
        assertEquals("none", body().getJSONObject("reasoning").getString("effort"))
        chat(fine).ask(request(Message.User("x"), tools = false), 5_000, Halt())
        assertFalse(body().has("tools") || body().has("tool_choice"))
    }

    @Test
    fun aPictureFollowsTheAnswersItIsAmong() {
        val (look, read) = call("capture_screenshot") to call("read_page")
        chat(fine).ask(request(Message.User("x"), reply(look, read), Message.Result(look.id, look.name, "ok", picture = Picture("QUJD", "image/png")), Message.Result(read.id, read.name, "ok")), 5_000, Halt())
        val messages = body().getJSONArray("messages").objects()
        assertEquals(listOf("system", "user", "assistant", "tool", "tool", "user"), messages.map { it.getString("role") })
        assertEquals("data:image/png;base64,QUJD", messages.last().getJSONArray("content").getJSONObject(1).getJSONObject("image_url").getString("url"))
    }

    // ---- the reply ----
    private fun said(text: String) = OpenRouterChat.read(200, text) as ChatReply.Said

    @Test
    fun aReplyIsReadWithItsCallsAndItsUsage() {
        val read = said("""{"choices":[{"finish_reason":"tool_calls","message":{"content":null,"tool_calls":[{"id":"a","function":{"name":"click","arguments":"{\"selector\":\"e1\"}"}},{"id":"b","function":{"name":"go_back","arguments":""}},{"id":"c","function":{"name":"click","arguments":"{\"sel"}}]}}],"usage":{"prompt_tokens":900,"completion_tokens":20}}""")
        assertEquals("", read.message.text)
        assertEquals(listOf("click", "go_back", "click"), read.message.calls.map { it.name })
        assertEquals("e1", read.message.calls[0].args.getString("selector"))
        assertNull(read.message.calls[1].broken)
        assertEquals("{\"sel", read.message.calls[2].broken)
        assertEquals(900 to 20, read.input to read.output)
        assertEquals("a reply that says no more than that", listOf<Any>(0, 0, "", 1), listOf(read.cached, read.reasoned, read.provider, read.tries))
    }

    @Test
    fun aReplySaysWhatWasCachedWhatWasReasoningAndWhoAnswered() {
        val read = said("""{"provider":"Fire works/EU 2","choices":[{"finish_reason":"stop","message":{"content":"Hi"}}],"usage":{"prompt_tokens":900,"completion_tokens":20,"prompt_tokens_details":{"cached_tokens":640},"completion_tokens_details":{"reasoning_tokens":12}}}""")
        assertEquals(listOf(900, 640, 20, 12), listOf(read.input, read.cached, read.output, read.reasoned))
        assertEquals("a name from the network is kept as one plain word", "Fire-works-EU-2", read.provider)
        val long = said("""{"provider":"${"x".repeat(80)}","choices":[{"finish_reason":"stop","message":{"content":"Hi"}}]}""")
        assertEquals(24, long.provider.length)
        val odd = said("""{"provider":{"name":"x"},"choices":[{"finish_reason":"stop","message":{"content":"Hi"}}],"usage":{"prompt_tokens_details":null,"completion_tokens_details":"none"}}""")
        assertEquals(listOf(0, 0), listOf(odd.cached, odd.reasoned))
        assertTrue(odd.provider, Regex("[A-Za-z0-9_-]{0,24}").matches(odd.provider))
    }

    @Test
    fun aReplySaysWhatItWasBilledAt() {
        fun billed(usage: String) = said("""{"choices":[{"finish_reason":"stop","message":{"content":"Hi"}}],"usage":$usage}""").usd
        assertEquals(0.0042, billed("""{"prompt_tokens":900,"completion_tokens":20,"cost":0.0042,"is_byok":false,"cost_details":{"upstream_inference_cost":null}}"""), 1e-12)
        assertEquals("a free model", 0.0, billed("""{"prompt_tokens":900,"completion_tokens":20,"cost":0}"""), 0.0)
        // With a provider's own key at OpenRouter `cost` is its fee alone.
        assertEquals(0.0212, billed("""{"cost":0.0012,"is_byok":true,"cost_details":{"upstream_inference_cost":0.02}}"""), 1e-12)
        assertEquals(0.0312, billed("""{"cost":0.0012,"is_byok":true,"cost_details":{"upstream_inference_cost":null,"upstream_inference_prompt_cost":0.01,"upstream_inference_completions_cost":0.02}}"""), 1e-12)
        assertEquals("what the provider took is part of the cost already", 0.03, billed("""{"cost":0.03,"is_byok":false,"cost_details":{"upstream_inference_cost":0.028}}"""), 1e-12)
        for (odd in listOf("{}", "null", """{"cost":"much"}""", """{"cost":-1}""", """{"cost":null,"cost_details":7,"is_byok":true}""")) assertEquals(odd, 0.0, billed(odd), 0.0)
    }

    @Test
    fun aCutOffReplyAndARefusalAreTold() {
        assertTrue(said("""{"choices":[{"finish_reason":"length","message":{"content":"Half a"}}]}""").message.cutOff)
        assertTrue(said("""{"choices":[{"finish_reason":"content_filter","message":{"content":""}}]}""").refused)
        val refused = said("""{"choices":[{"finish_reason":"stop","message":{"content":null,"refusal":"No."}}]}""")
        assertTrue(refused.refused)
        assertEquals("No.", refused.message.text)
    }

    @Test
    fun anErrorInsideAnAnswerOfTwoHundredIsAnError() {
        fun failed(status: Int, text: String) = (OpenRouterChat.read(status, text) as ChatReply.Failed).let { it.status to it.text }
        assertEquals(402 to "No credit", failed(200, """{"error":{"code":402,"message":"No credit"}}"""))
        assertEquals(503 to "Provider: overloaded", failed(200, """{"choices":[{"error":{"code":503,"message":"Provider","metadata":{"raw":"overloaded"}}}]}"""))
        assertEquals(401 to "HTTP 401", failed(401, "<html>"))
        assertEquals(502, failed(200, "{}").first)
        assertEquals(502, failed(200, """{"choices":[{"finish_reason":"error","message":{"content":"Hal"}}]}""").first)
    }

    // ---- trying again ----
    @Test
    fun whatPassesIsTriedAgainAndWhatDoesNotIsNot() {
        val third = chat(503 to "{}", IOException("reset"), fine).ask(request(Message.User("x")), 5_000, Halt()) as ChatReply.Said
        assertEquals("the reply says how many requests it took", 3, third.tries)
        assertEquals(3, asked.getAndSet(0))
        for (status in listOf(400, 401, 402, 403, 404)) {
            assertEquals(status, (chat(status to "{}").ask(request(Message.User("x")), 5_000, Halt()) as ChatReply.Failed).status)
            assertEquals("$status", 1, asked.getAndSet(0))
        }
        assertEquals(429, (chat(429 to "{}").ask(request(Message.User("x")), 5_000, Halt()) as ChatReply.Failed).status)
        assertEquals("the first and three more", 4, asked.get())
    }

    @Test
    fun aProviderThatAsksForALongWaitIsNotWaitedFor() {
        assertEquals(429, (chat(429 to "wait=120").ask(request(Message.User("x")), 60_000, Halt()) as ChatReply.Failed).status)
        assertEquals(1, asked.get())
    }

    @Test
    fun aStopEndsTheWaitBetweenTwoTries() {
        val halt = Halt()
        thread { Thread.sleep(60); halt.halt() }
        val from = System.nanoTime()
        assertTrue(chat(503 to "{}", delayMs = 20_000).ask(request(Message.User("x")), 60_000, halt) is ChatReply.Failed)
        assertTrue((System.nanoTime() - from) / 1_000_000 < 5_000)
        assertEquals(1, asked.get())
    }

    // ---- the free trial (D-17) ----
    /** One event for each of [events], with what OpenRouter puts between them. */
    private fun stream(vararg events: String) = events.joinToString("") { ": OPENROUTER PROCESSING\n\ndata: $it\n\n" } + "data: [DONE]\n\n"

    private val streamed = stream(
        """{"provider":"Deep Infra","choices":[{"index":0,"delta":{"role":"assistant","content":"","reasoning_details":[{"type":"reasoning.text","text":"The user ","format":"unknown","index":0}]},"finish_reason":null}]}""",
        """{"provider":"Deep Infra","choices":[{"index":0,"delta":{"content":"","reasoning_details":[{"type":"reasoning.text","text":"wants tea.","format":"unknown","index":0}]},"finish_reason":null}]}""",
        """{"choices":[{"index":0,"delta":{"content":"","reasoning_details":[{"type":"reasoning.text","text":"","signature":"s1","index":0},{"type":"reasoning.encrypted","data":"x","index":1},{"type":"reasoning.encrypted","data":"y","index":1}]}}]}""",
        """{"choices":[{"index":0,"delta":{"content":"On "}}]}""",
        """{"choices":[{"index":0,"delta":{"content":"it: \u2615","tool_calls":[{"index":0,"id":"a","type":"function","function":{"name":"click","arguments":""}}]}}]}""",
        """{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\"selector\":"}},{"index":1,"id":"b","type":"function","function":{"name":"go_back","arguments":"{}"}}]}}]}""",
        """{"choices":[{"index":0,"delta":{"content":null,"tool_calls":[{"index":0,"id":"","function":{"name":"","arguments":"\"e1\"}"}}]},"finish_reason":"tool_calls"}]}""",
        """{"provider":"Deep Infra","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}],"usage":{"prompt_tokens":900,"completion_tokens":20,"cost":0.0004,"prompt_tokens_details":{"cached_tokens":640},"completion_tokens_details":{"reasoning_tokens":12}}}""",
    )

    @Test
    fun theTrialIsAskedAtFsbsServerForAStreamAndForNoModelsProvider() {
        chat(streamed, session = "7f0c1d2e", trial = true).ask(request(Message.User("x"), reasons = false), 5_000, Halt())
        assertEquals("https://full-selfbrowsing.com/api/trial/v1/chat/completions", sent.single().url.toString())
        assertEquals("Bearer an-id", sent.single().header("Authorization"))
        assertEquals("7f0c1d2e", sent.single().header("x-session-id"))
        assertEquals(setOf("Authorization", "x-session-id"), sent.single().headers.names())
        val body = body()
        assertTrue(body.getBoolean("stream"))
        assertFalse("the server chooses who answers", body.has("provider") || body.has("session_id"))
        assertEquals("none", body.getJSONObject("reasoning").getString("effort"))
        chat(fine, session = "7f0c1d2e").ask(request(Message.User("x")), 5_000, Halt())
        assertFalse("the owner's own account is asked as before", body().has("stream"))
    }

    @Test
    fun aStreamIsReadAsTheReplyItWouldHaveBeenInOnePiece() {
        val read = chat(streamed, trial = true).ask(request(Message.User("x")), 5_000, Halt()) as ChatReply.Said
        assertEquals("On it: \u2615", read.message.text)
        assertEquals(listOf("a" to "click", "b" to "go_back"), read.message.calls.map { it.id to it.name })
        assertEquals("e1", read.message.calls[0].args.getString("selector"))
        assertNull(read.message.calls[0].broken)
        assertEquals(listOf(900, 640, 20, 12), listOf(read.input, read.cached, read.output, read.reasoned))
        assertEquals("Deep-Infra", read.provider)
        assertFalse(read.message.cutOff)
        // It goes back to the model whole, and a sealed part as it came.
        val thought = read.message.reasoning!!.objects()
        assertEquals(listOf("reasoning.text", "reasoning.encrypted", "reasoning.encrypted"), thought.map { it.getString("type") })
        assertEquals("The user wants tea." to "s1", thought[0].getString("text") to thought[0].getString("signature"))
        assertEquals(listOf("x", "y"), thought.drop(1).map { it.getString("data") })
    }

    @Test
    fun aStreamInOddShapesIsStillOneReply() {
        fun whole(text: String) = OpenRouterChat.read(200, StreamedReply.whole(text))
        val windows = whole(streamed.replace("\n", "\r\n")) as ChatReply.Said
        assertEquals("e1", windows.message.calls[0].args.getString("selector"))
        val numberless = whole(stream(
            """{"choices":[{"delta":{"tool_calls":[{"id":"a","function":{"name":"click","arguments":"{\"selector\":"}}]}}]}""",
            """{"choices":[{"delta":{"tool_calls":[{"id":"a","function":{"name":"click","arguments":"\"e1\"}"}},{"id":"b","function":{"name":"go_back","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}""",
        )) as ChatReply.Said
        assertEquals(listOf("click", "go_back"), numberless.message.calls.map { it.name })
        assertEquals("e1", numberless.message.calls[0].args.getString("selector"))
        assertTrue((whole(stream("""{"choices":[{"delta":{"content":"Half a"},"finish_reason":"length"}]}""")) as ChatReply.Said).message.cutOff)
        assertTrue((whole(stream("""{"choices":[{"delta":{"refusal":"No."},"finish_reason":"stop"}]}""")) as ChatReply.Said).refused)
        assertEquals("one that is no stream is read as it is", "Hello", (whole(fine) as ChatReply.Said).message.text)
    }

    @Test
    fun aStreamThatBreaksOffIsNoAnswer() {
        fun failed(text: String) = (OpenRouterChat.read(200, StreamedReply.whole(text)) as ChatReply.Failed).status
        assertEquals("the server ends a stream it cannot go on with", 502, failed("data: {\"choices\":[{\"delta\":{\"content\":\"Hal\"}}]}\n\n"))
        assertEquals(503, failed(stream("""{"choices":[{"delta":{"content":"Hal"}}]}""", """{"error":{"code":503,"message":"overloaded"},"choices":[{"delta":{"content":""},"finish_reason":"error"}]}""")))
        for (nothing in listOf("", "data: [DONE]\n\n", "<html>Sign in to this Wi-Fi", ": OPENROUTER PROCESSING\n\n")) assertEquals(502, failed(nothing))
        // It is asked for again, as any answer that did not come.
        val second = chat("data: {}\n\n", streamed, trial = true).ask(request(Message.User("x")), 5_000, Halt()) as ChatReply.Said
        assertEquals(2, second.tries)
    }

    @Test
    fun aRefusalOfTheTrialKeepsTheServersReasonAndIsNotAskedAgain() {
        fun refusal(reason: String) = """{"ok":false,"reason":"$reason","httpStatus":402,"resetsAt":null,"retryAfterMs":null,"error":{"message":"fsb_trial:$reason This free trial.","type":"fsb_trial","code":"$reason"}}"""
        fun reason(status: Int, text: String) = (chat(status to text, trial = true).ask(request(Message.User("x")), 5_000, Halt()) as ChatReply.Failed).reason
        val last = mapOf(
            "trial_spent" to (402 to FsbTrial.SPENT), "trial_expired" to (402 to FsbTrial.EXPIRED), "trial_paused" to (402 to FsbTrial.PAUSED),
            "new_id_limit" to (403 to FsbTrial.NEW_LIMIT), "disabled" to (503 to FsbTrial.UNAVAILABLE), "upstream_billing" to (502 to FsbTrial.UNAVAILABLE),
            "payload_too_large" to (413 to Ending.INTERNAL),
        )
        for ((code, told) in last) {
            assertEquals(code, told.second, reason(told.first, refusal(code)))
            assertEquals("$code is asked once", 1, asked.getAndSet(0))
        }
        assertEquals(FsbTrial.BUSY, reason(503, refusal("busy")))
        assertEquals("what passes is tried again", 4, asked.getAndSet(0))
        assertEquals(FsbTrial.NO_ANSWER, reason(504, refusal("timeout")))
        assertEquals(4, asked.getAndSet(0))
        assertEquals("the owner's own account has no such words", "", (chat(402 to refusal("trial_spent")).ask(request(Message.User("x")), 5_000, Halt()) as ChatReply.Failed).reason)
    }
}
