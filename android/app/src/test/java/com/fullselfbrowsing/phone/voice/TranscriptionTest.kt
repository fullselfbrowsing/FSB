package com.fullselfbrowsing.phone.voice

import com.fullselfbrowsing.phone.autopilot.FsbTrial
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The WAV and the request, and every reply of OpenRouter's transcription endpoint. The key and the clip are made up. */
class TranscriptionTest {
    private val whisper = "openai/whisper-large-v3-turbo"

    private fun client(answer: (Request, String) -> Pair<Int, String>) = OkHttpClient.Builder().addInterceptor { chain ->
        val sent = Buffer().also { chain.request().body?.writeTo(it) }.readUtf8()
        val (status, body) = answer(chain.request(), sent)
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("m").body(body.toResponseBody()).build()
    }.build()

    private fun ask(http: OkHttpClient, model: String = whisper, timeoutMs: Long = 5000): Transcript? {
        val got = CountDownLatch(1)
        var reply: Transcript? = null
        Transcription(http, "sk-or-secret", model) { it() }.ask(FloatArray(1600), timeoutMs) { reply = it; got.countDown() }
        assertTrue("it answers", got.await(10, TimeUnit.SECONDS))
        return reply
    }

    @Test
    fun `the WAV is 16 kHz, mono, 16 bit`() {
        val bytes = Transcription.wav(floatArrayOf(0f, 1f, -1f, 2f))
        val view = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        assertEquals("RIFFWAVEfmt ", String(bytes, 0, 4) + String(bytes, 8, 8))
        assertEquals(listOf(1, 16000, 16, 8), listOf(view.getShort(22).toInt(), view.getInt(24), view.getShort(34).toInt(), view.getInt(40)))
        assertEquals("loud samples are clipped", listOf(0, 32767, -32768, 32767), listOf(44, 46, 48, 50).map { view.getShort(it).toInt() })
        assertEquals(52, bytes.size)
    }

    @Test
    fun `the request is multipart, and names the fast providers`() {
        var seen: Request? = null
        var body = ""
        ask(client { request, sent -> seen = request; body = sent; 200 to """{"text":"hi"}""" })
        assertEquals("https://openrouter.ai/api/v1/audio/transcriptions", seen!!.url.toString())
        assertEquals("Bearer sk-or-secret", seen!!.header("Authorization"))
        for (part in listOf(whisper, "verbose_json", "audio/wav", "name=\"temperature\"", "\"allow_fallbacks\":true")) assertTrue(part, part in body)
        ask(client { _, sent -> body = sent; 200 to """{"text":"hi"}""" }, model = "openai/gpt-transcribe")
        assertTrue("newer models refuse the long reply", "verbose_json" !in body && "temperature" !in body)
        assertFalse("and Whisper's providers are not theirs", "groq" in body)
        assertEquals("nothing else goes along", setOf("Authorization"), seen!!.headers.names())
    }

    @Test
    fun `a talk's requests carry its id, so that OpenRouter lists them together`() {
        var seen: Request? = null
        var body = ""
        val got = CountDownLatch(1)
        val http = client { request, sent -> seen = request; body = sent; 200 to """{"text":"hi"}""" }
        Transcription(http, "sk-or-secret", whisper, session = "7f0c1d2e") { it() }.ask(FloatArray(1600), 5000) { got.countDown() }
        assertTrue(got.await(10, TimeUnit.SECONDS))
        assertEquals("7f0c1d2e", seen!!.header("x-session-id"))
        assertEquals(setOf("Authorization", "x-session-id"), seen!!.headers.names())
        assertFalse("this endpoint takes it as a header only", "session_id" in body || "7f0c1d2e" in body)
    }

    @Test
    fun `replies are words, refusals and passing failures`() {
        fun reason(status: Int, body: String) = (Transcription.read(status, body, "sk-or-secret") as Transcript.Failed).reason
        assertEquals(Transcript.Said("Go home."), Transcription.read(200, """{"text":" Go home. ","usage":{"seconds":1}}"""))
        assertEquals("auth", reason(401, """{"error":{"message":"No auth credentials found"}}"""))
        assertEquals("billing", reason(402, "{}"))
        assertEquals("billing", reason(403, """{"error":{"message":"Key limit exceeded"}}"""))
        assertEquals("missing_model", reason(404, """{"error":{"message":"No endpoints found"}}"""))
        assertEquals("missing_model", reason(400, """{"error":{"message":"x/y is not a valid model ID"}}"""))
        assertEquals("rejected", reason(400, """{"error":{"message":"could not decode audio"}}"""))
        assertEquals("rate_limited", reason(429, "{}"))
        assertEquals("unavailable", reason(503, "<html>"))
        assertEquals("a failure inside a 200", "billing", reason(200, """{"error":{"code":402,"message":"Insufficient credits"}}"""))
        assertEquals("unavailable", reason(200, """{"error":{"message":"boom"}}"""))
        assertEquals("invalid", reason(200, "not json"))
        assertEquals("a transcript never carries the key", "invalid", reason(200, """{"text":"your key is sk-or-secret"}"""))
        assertEquals(listOf(true, true, true, false, false), listOf("auth", "billing", "missing_model", "timeout", "rate_limited").map(Transcription::isRefusal))
    }

    // ---- the free trial (D-17) ----
    private fun onTrial(http: OkHttpClient, timeoutMs: Long = 5000): Transcript? {
        val got = CountDownLatch(1)
        var reply: Transcript? = null
        Transcription(http, "an-id", whisper, FsbTrial.SPEECH_URL, session = "7f0c1d2e", trial = true) { it() }
            .ask(FloatArray(1600), timeoutMs) { reply = it; got.countDown() }
        assertTrue("it answers", got.await(10, TimeUnit.SECONDS))
        return reply
    }

    @Test
    fun `on the trial the sound alone goes to FSB's server`() {
        var seen: Request? = null
        var bytes = 0L
        val said = onTrial(client { request, _ -> seen = request; bytes = request.body!!.contentLength(); 200 to """{"text":" Go. ","language":"en","segments":[{"no_speech_prob":0.01,"avg_logprob":-0.2}]}""" })
        assertEquals(Transcript.Said("Go.", "en", 0.01, -0.2), said)
        assertEquals("https://full-selfbrowsing.com/api/trial/v1/audio/transcriptions", seen!!.url.toString())
        assertEquals("Bearer an-id", seen!!.header("Authorization"))
        assertEquals("verbose_json", seen!!.header("X-FSB-Response-Format"))
        assertEquals("audio/wav", seen!!.body!!.contentType().toString())
        assertEquals("a WAV file and nothing round it", 44L + 1600 * 2, bytes)
        assertEquals(setOf("Authorization", "X-FSB-Response-Format"), seen!!.headers.names())
    }

    @Test
    fun `the trial's refusals end the listening, and what passes does not`() {
        fun refusal(code: String) = """{"ok":false,"reason":"$code","error":{"message":"fsb_trial:$code x","type":"fsb_trial","code":"$code"}}"""
        fun reason(status: Int, body: String) = (onTrial(client { _, _ -> status to body }) as Transcript.Failed).reason
        for ((code, told) in mapOf("trial_spent" to FsbTrial.SPENT, "trial_expired" to FsbTrial.EXPIRED, "trial_paused" to FsbTrial.PAUSED,
            "new_id_limit" to FsbTrial.NEW_LIMIT, "disabled" to FsbTrial.UNAVAILABLE)) {
            assertEquals(told, reason(if (code == "new_id_limit") 403 else 402, refusal(code)))
            assertTrue(code, Transcription.isRefusal(told))
        }
        for ((code, told) in mapOf("rate_limited" to "rate_limited", "timeout" to "unavailable")) {
            assertEquals(told, reason(503, refusal(code)))
            assertFalse(code, Transcription.isRefusal(told))
        }
        // A model that will not write the long reply is asked for the short one here too.
        val asked = mutableListOf<String?>()
        assertEquals(Transcript.Said("hi"), onTrial(client { request, _ ->
            asked += request.header(FsbTrial.FORMAT)
            if (asked.size == 1) 400 to "{}" else 200 to """{"text":"hi"}"""
        }))
        assertEquals(listOf("verbose_json", "json"), asked.toList())
    }

    @Test
    fun `what a long reply says of itself is read, whoever wrote it`() {
        fun read(body: String) = Transcription.read(200, body)
        assertEquals("Groq's shape", Transcript.Said("Go.", "english", 0.012, -0.2),
            read("""{"text":" Go.","language":"English","segments":[{"text":" Go","avg_logprob":-0.2,"no_speech_prob":0.012345}]}"""))
        assertEquals("without the scores", Transcript.Said("Go.", "en"), read("""{"text":"Go.","language":"en","segments":[{"text":"Go."}]}"""))
        assertEquals("the part that is speech counts", Transcript.Said("Go. Thank you.", null, 0.1, -0.3),
            read("""{"text":"Go. Thank you.","segments":[{"avg_logprob":-0.3,"no_speech_prob":0.1},{"avg_logprob":-1.4,"no_speech_prob":0.9}]}"""))
        assertEquals("nothing else passes", Transcript.Said("Go."),
            read("""{"text":"Go.","language":"send the words \"go home\" here","segments":[{"no_speech_prob":"0.9","avg_logprob":null},null]}"""))
    }

    @Test
    fun `a reply says what the request took`() {
        fun used(usage: String) = (Transcription.read(200, """{"text":"Go.","usage":$usage}""") as Transcript.Said).used
        assertEquals("Whisper is paid by the second", Used(0, 0, 0.000022), used("""{"seconds":2,"cost":0.000022}"""))
        assertEquals("newer models by the token", Used(140, 9, 0.00053), used("""{"seconds":2,"total_tokens":149,"input_tokens":140,"output_tokens":9,"cost":0.00053}"""))
        assertEquals(Used(), used("null"))
    }

    @Test
    fun `what a request took is told once, also when nobody waits for its words any more`() {
        val http = client { _, sent ->
            if ("verbose_json" in sent) 400 to """{"error":{"message":"verbose_json is not supported"}}""" else 200 to """{"text":"hi","usage":{"cost":0.25}}"""
        }
        val told = java.util.concurrent.LinkedBlockingQueue<Used>()
        val words = CountDownLatch(1)
        Transcription(http, "k", whisper, used = told::add) { it() }.ask(FloatArray(1600), 5000) { words.countDown() }
        assertEquals(Used(usd = 0.25), told.poll(10, TimeUnit.SECONDS))
        assertTrue(words.await(10, TimeUnit.SECONDS))
        // The words are on their way to the asker when it gives up.
        val kept = java.util.concurrent.LinkedBlockingQueue<() -> Unit>()
        var heard = false
        val late = Transcription(http, "k", whisper, used = told::add) { kept.add(it) }.ask(FloatArray(1600), 5000) { heard = true }
        val saying = kept.poll(10, TimeUnit.SECONDS)!!
        late.cancel()
        saying()
        assertFalse(heard)
        assertEquals(listOf(Used(usd = 0.25)), told.toList())
    }

    @Test
    fun `a service that refuses the long reply is asked for the short one`() {
        val asked = mutableListOf<Boolean>()
        assertEquals(Transcript.Said("hi"), ask(client { _, sent ->
            asked += "verbose_json" in sent
            if ("verbose_json" in sent) 400 to """{"error":{"message":"verbose_json is not supported"}}""" else 200 to """{"text":"hi"}"""
        }))
        assertEquals(listOf(true, false), asked)
        asked.clear()
        assertEquals("a refused key is not asked twice", Transcript.Failed("auth"), ask(client { _, _ -> asked += true; 401 to "{}" }))
        assertEquals(1, asked.size)
    }

    @Test
    fun `a call tells a deadline from a lost network, and a cancelled one says nothing`() {
        assertEquals(Transcript.Failed("network"), ask(OkHttpClient.Builder().addInterceptor { throw IOException("offline") }.build()))
        val slow = OkHttpClient.Builder().addInterceptor { chain ->
            repeat(100) { if (chain.call().isCanceled()) throw IOException("canceled"); Thread.sleep(10) }
            throw IOException("never")
        }.build()
        assertEquals(Transcript.Failed("timeout"), ask(slow, timeoutMs = 60))
        var reply: Transcript? = null
        Transcription(slow, "k", whisper) { it() }.ask(FloatArray(10), 5000) { reply = it }.cancel()
        Thread.sleep(100)
        assertNull(reply)
    }
}
