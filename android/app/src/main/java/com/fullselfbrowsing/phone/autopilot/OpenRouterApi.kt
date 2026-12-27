package com.fullselfbrowsing.phone.autopilot

import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/**
 * What Settings asks of OpenRouter: whether a key is good, which models there are, and a key for the code a sign-in came
 * back with. Every call blocks. Nothing here logs.
 */
internal class OpenRouterApi(private val http: OkHttpClient = client, private val base: String = BASE) {
    enum class Check { GOOD, REFUSED, NO_ANSWER }

    /** Asks for the key's own record, which costs nothing. */
    fun check(key: String): Check {
        // A header takes no other characters, and no key has any.
        if (key.isEmpty() || key.any { it <= ' ' || it > '~' }) return Check.REFUSED
        val status = ask(Request.Builder().url("$base/key").header("Authorization", "Bearer $key").build())?.first
        return when (status) {
            200 -> Check.GOOD
            401, 403 -> Check.REFUSED
            else -> Check.NO_ANSWER
        }
    }

    /** The models that can drive the phone: they write text and call tools. Null when no list came. */
    fun chatModels(): List<RouterModel>? = models("$base/models")?.filter { model ->
        model.optJSONArray("supported_parameters").has("tools") && model.optJSONObject("architecture")?.optJSONArray("output_modalities").has("text")
    }?.map(::read)

    /** The models that write speech down. OpenRouter lists them only when asked for them. */
    fun voiceModels(): List<RouterModel>? = models("$base/models?output_modalities=transcription")?.map(::read)

    private fun models(url: String): List<JSONObject>? {
        val (status, text) = ask(Request.Builder().url(url).build()) ?: return null
        if (status != 200) return null
        val list = runCatching { JSONObject(text).optJSONArray("data") }.getOrNull() ?: return null
        // One that answers within a day is no use to somebody who is waiting.
        return list.objects().filter { it.text("id").isNotEmpty() && !it.text("id").endsWith(":batch") }
    }

    private fun read(model: JSONObject) = RouterModel(
        id = model.text("id"),
        // "NVIDIA: Nemotron 3.5 Lightning": the id under it names the maker already.
        name = model.text("name").substringAfter(": ").ifEmpty { model.text("id") },
        window = model.optInt("context_length"),
        images = model.optJSONObject("architecture")?.optJSONArray("input_modalities").has("image"),
    )

    /** The key OpenRouter made for this phone, or null when it did not take the code. */
    fun exchange(code: String, verifier: String): String? {
        val body = JSONObject().put("code", code).put("code_verifier", verifier).put("code_challenge_method", "S256")
        val (status, text) = ask(Request.Builder().url("$base/auth/keys").post(body.toString().toRequestBody(JSON)).build()) ?: return null
        return if (status == 200) runCatching { JSONObject(text).text("key") }.getOrNull()?.ifEmpty { null } else null
    }

    private fun ask(request: Request): Pair<Int, String>? = try {
        http.newCall(request).execute().use { it.code to it.body.string() }
    } catch (_: IOException) {
        null
    }

    companion object {
        const val BASE = "https://openrouter.ai/api/v1"
        private val JSON = "application/json".toMediaType()

        /** One for everything that goes to OpenRouter, so that its connections are kept open between requests. */
        val client: OkHttpClient by lazy { OkHttpClient.Builder().callTimeout(20, TimeUnit.SECONDS).build() }

        /** Where the owner signs in, and what it sends them back to. */
        fun signInUrl(callback: String, challenge: String): String = "https://openrouter.ai/auth".toHttpUrl().newBuilder()
            .addQueryParameter("callback_url", callback)
            .addQueryParameter("code_challenge", challenge)
            .addQueryParameter("code_challenge_method", "S256")
            .addQueryParameter("key_label", "FSB for Android")
            .build().toString()

        private fun org.json.JSONArray?.has(value: String): Boolean = this != null && (0 until length()).any { optString(it) == value }
    }
}
