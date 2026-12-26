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

    private fun chat(vararg answers: Any, delayMs: Long = 1, session: String = ""): OpenRouterChat {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            sent += chain.request()
            when (val answer = answers[minOf(asked.getAndIncrement(), answers.lastIndex)]) {
                is IOException -> throw answer
                is Pair<*, *> -> answer(chain.request(), answer.first as Int, answer.second as String)
                else -> answer(chain.request(), 200, answer as String)
            }
        }.build()
        return OpenRouterChat(http, "sk-or-test", "some/model", delayMs = delayMs, session = session)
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
}
