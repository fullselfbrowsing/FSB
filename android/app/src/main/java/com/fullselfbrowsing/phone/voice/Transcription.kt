package com.fullselfbrowsing.phone.voice

import com.fullselfbrowsing.phone.autopilot.Ending
import com.fullselfbrowsing.phone.autopilot.FsbTrial
import com.fullselfbrowsing.phone.autopilot.text
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject

/** What came back for one clip. */
internal sealed interface Transcript {
    /**
     * The words, with what else the reply says of them; which fields come depends on who runs the model. [language] as it
     * was named: "en" or "english". [noSpeech] and [logprob] are of the segment that is most surely speech: how likely it
     * is no speech, and how sure Whisper is of its words. [used] is what the request took.
     */
    data class Said(
        val text: String,
        val language: String? = null,
        val noSpeech: Double? = null,
        val logprob: Double? = null,
        val used: Used = Used(),
    ) : Transcript

    data class Failed(val reason: String) : Transcript
}

/** Something under way that can be given up. */
internal fun interface Pending {
    fun cancel()
}

/** Turns a clip into words. [done] is called once, on the thread the asker listens on, and not after a cancel. */
internal fun interface Transcriber {
    fun ask(clip: FloatArray, timeoutMs: Long, done: (Transcript) -> Unit): Pending
}

/**
 * Speech to words with the owner's own OpenRouter key: one request, and its reply. The endpoint does not stream, so the
 * sentence so far is sent again while it is spoken ([VoiceHost]).
 *
 * The request, its replies and the reasons are those of FSB's extension (`extension/utils/voice-transcribe.js`). Nothing
 * here logs: not the key, not the sound, not a word.
 *
 * With [trial] it asks FSB's server instead ([FsbTrial]), which takes the sound alone, chooses the model itself and says in
 * a word of its own why it refuses.
 *
 * [session] is the talk's random id. For speech OpenRouter only lists the requests that carry it together.
 *
 * [used] is told what each reply cost, on any thread, also of one that comes too late to be read: it was billed all the
 * same.
 */
internal class Transcription(
    private val http: OkHttpClient,
    private val key: String,
    private val model: String,
    private val url: String = URL,
    private val session: String = "",
    private val used: (Used) -> Unit = {},
    private val trial: Boolean = false,
    /** Puts what came back on the asker's thread. */
    private val post: (() -> Unit) -> Unit,
) : Transcriber {
    override fun ask(clip: FloatArray, timeoutMs: Long, done: (Transcript) -> Unit): Pending {
        val job = Job(wav(clip), timeoutMs, done)
        job.send(brief = false)
        return job
    }

    private inner class Job(private val sound: ByteArray, private val timeoutMs: Long, private val done: (Transcript) -> Unit) : Pending {
        private val endsAt = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        @Volatile private var over = false
        @Volatile private var call: Call? = null

        override fun cancel() {
            over = true
            call?.cancel()
        }

        private fun finish(reply: Transcript) = post {
            if (!over) {
                over = true
                done(reply)
            }
        }

        fun send(brief: Boolean) {
            val left = TimeUnit.NANOSECONDS.toMillis(endsAt - System.nanoTime())
            if (left <= 0) return finish(Transcript.Failed("timeout"))
            val sent = http.newBuilder().callTimeout(left, TimeUnit.MILLISECONDS).build().newCall(request(sound, brief))
            call = sent
            if (over) return sent.cancel()
            sent.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) =
                    finish(Transcript.Failed(if (System.nanoTime() >= endsAt - SLACK) "timeout" else "network"))

                override fun onResponse(call: Call, response: Response) {
                    val reply = try {
                        response.use { read(it.code, it.body.string(), key, trial) }
                    } catch (e: IOException) {
                        return onFailure(call, e)
                    }
                    if (reply is Transcript.Said) used(reply.used)
                    // Whoever runs the model today may not write long replies. The words matter more.
                    val refused = reply is Transcript.Failed && (reply.reason == "rejected" || reply.reason == "missing_model")
                    if (refused && !brief && saysMore(model)) send(brief = true) else finish(reply)
                }
            })
        }
    }

    internal fun request(sound: ByteArray, brief: Boolean): Request {
        val format = if (saysMore(model) && !brief) "verbose_json" else "json"
        if (trial) return Request.Builder().url(url).header("Authorization", "Bearer $key").header(FsbTrial.FORMAT, format)
            .post(sound.toRequestBody("audio/wav".toMediaType())).build()
        val body = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("file", "speech.wav", sound.toRequestBody("audio/wav".toMediaType()))
            .addFormDataPart("model", model)
            .addFormDataPart("response_format", format)
        if (saysMore(model)) body.addFormDataPart("temperature", "0").addFormDataPart("provider", PROVIDERS)
        return Request.Builder().url(url).header("Authorization", "Bearer $key")
            .apply { if (session.isNotEmpty()) header(SESSION, session) }.post(body.build()).build()
    }

    companion object {
        const val URL = "https://openrouter.ai/api/v1/audio/transcriptions"
        const val SESSION = "x-session-id"

        /** While the sentence is spoken, it is sent again this often. */
        const val PARTIAL_EVERY_MS = 700
        const val PARTIAL_TIMEOUT_MS = 8_000L
        const val FINAL_TIMEOUT_MS = 20_000L

        /** The fast ones for Whisper; the others follow if these fail. */
        private const val PROVIDERS = """{"order":["groq","deepinfra","primeintellect"],"allow_fallbacks":true}"""
        private const val TEXT_MAX_CHARS = 20_000
        private val SLACK = TimeUnit.MILLISECONDS.toNanos(50)

        /** Whisper says how sure it is, and which language it heard, in its long reply. Newer models refuse to write one. */
        private fun saysMore(model: String) = model.contains("whisper", ignoreCase = true)

        /** Another try will not help with these: the key, the credit or the model has to change, or the trial cannot be used. */
        fun isRefusal(reason: String) =
            reason == "auth" || reason == "billing" || reason == "missing_model" || (reason in FsbTrial.WORDS && !FsbTrial.passes(reason))

        /** Why FSB's server did not write a clip down, in the words [VoiceHost] goes on by where the trial itself can go on. */
        private fun ofTrial(status: Int, body: JSONObject?): String =
            when (val word = FsbTrial.word(body?.optJSONObject("error")?.text("code").orEmpty(), status)) {
                FsbTrial.NO_ANSWER -> "unavailable"
                FsbTrial.BUSY -> "rate_limited"
                Ending.INTERNAL -> "rejected"
                else -> word
            }

        /** Mono samples from -1 to 1 as a 16-bit WAV file. */
        fun wav(samples: FloatArray): ByteArray {
            val bytes = ByteBuffer.allocate(44 + samples.size * 2).order(ByteOrder.LITTLE_ENDIAN)
            bytes.put("RIFF".toByteArray()).putInt(36 + samples.size * 2).put("WAVEfmt ".toByteArray()).putInt(16)
                .putShort(1) // PCM
                .putShort(1) // one channel
                .putInt(SAMPLE_RATE).putInt(SAMPLE_RATE * 2).putShort(2).putShort(16)
                .put("data".toByteArray()).putInt(samples.size * 2)
            for (sample in samples) {
                val value = sample.coerceIn(-1f, 1f)
                bytes.putShort((value * if (value < 0) 0x8000 else 0x7fff).toInt().toShort())
            }
            return bytes.array()
        }

        private val ABOUT_MODEL = Regex("model", RegexOption.IGNORE_CASE)
        private val NO_SUCH = Regex("not found|not exist|unknown|invalid|no endpoints|not a valid|not available|unsupported", RegexOption.IGNORE_CASE)
        private val LIMIT = Regex("\\blimit\\b|\\bcredits?\\b|\\bquota\\b", RegexOption.IGNORE_CASE)
        private val QUOTA = Regex("insufficient_quota|exceeded your current quota", RegexOption.IGNORE_CASE)

        fun classify(status: Int, text: String): String {
            val aboutModel = ABOUT_MODEL.containsMatchIn(text) && NO_SUCH.containsMatchIn(text)
            return when {
                status == 401 -> "auth"
                status == 402 -> "billing"
                status == 403 -> if (aboutModel) "missing_model" else if (LIMIT.containsMatchIn(text)) "billing" else "auth"
                status == 404 -> "missing_model"
                status == 400 && aboutModel -> "missing_model"
                status == 408 -> "timeout"
                status == 429 -> if (QUOTA.containsMatchIn(text)) "billing" else "rate_limited"
                status in 400..499 -> "rejected"
                else -> "unavailable"
            }
        }

        private fun errorText(error: Any?): String = if (error is JSONObject) {
            listOf("message", "code", "type").mapNotNull { error.opt(it) as? String }.joinToString(" ")
        } else error?.toString().orEmpty()

        private val LANGUAGE = Regex("\\p{L}[\\p{L} -]{0,30}")

        /** Only a model that is paid by the token names tokens. Whisper is paid by the second. */
        private fun used(usage: JSONObject?) = Used(usage?.optInt("input_tokens") ?: 0, usage?.optInt("output_tokens") ?: 0, Used.billed(usage))

        /** OpenRouter can report a failure as HTTP 200 with an error object. */
        fun read(status: Int, text: String, key: String = "", trial: Boolean = false): Transcript {
            val body = runCatching { JSONObject(text) }.getOrNull() // else judged by its status
            val error = body?.opt("error")?.takeIf { it != JSONObject.NULL }
            if (trial && (status != 200 || error != null)) return Transcript.Failed(ofTrial(status, body))
            if (status != 200) return Transcript.Failed(classify(status, if (error != null) errorText(error) else text))
            if (error != null) {
                val code = (error as? JSONObject)?.opt("code") as? Int
                return Transcript.Failed(if (code != null) classify(code, errorText(error)) else "unavailable")
            }
            val said = body?.opt("text") as? String
            if (said == null || said.length > TEXT_MAX_CHARS || (key.isNotEmpty() && key in said)) return Transcript.Failed("invalid")
            val segments = body.optJSONArray("segments")
            fun all(field: String): List<Double> {
                val objects = (0 until (segments?.length() ?: 0)).mapNotNull { segments?.opt(it) as? JSONObject }
                val numbers = objects.mapNotNull { (it.opt(field) as? Number)?.toDouble()?.takeIf(Double::isFinite) }
                return if (numbers.size == objects.size) numbers else emptyList()
            }
            fun round(value: Double) = (value * 1000).roundToInt() / 1000.0
            return Transcript.Said(
                text = said.trim(),
                language = (body.opt("language") as? String)?.takeIf(LANGUAGE::matches)?.lowercase(),
                noSpeech = all("no_speech_prob").minOrNull()?.let(::round),
                logprob = all("avg_logprob").maxOrNull()?.let(::round),
                used = used(body.optJSONObject("usage")),
            )
        }
    }
}
