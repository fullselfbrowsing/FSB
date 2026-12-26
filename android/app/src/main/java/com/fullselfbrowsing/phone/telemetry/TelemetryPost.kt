package com.fullselfbrowsing.phone.telemetry

import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

/** What became of one POST. */
internal sealed interface Outcome {
    data class Answered(val status: Int) : Outcome

    /** The request provably never left the phone: no address, no connection, no route. */
    data object NeverLeft : Outcome

    /** It may or may not have arrived. */
    data object Lost : Outcome

    /** The owner's switches no longer allowed it, so it was not sent. */
    data object Withheld : Outcome
}

/** Sends [json] once. [allowed] is asked last, once the call can already be cancelled, and a no sends nothing. */
internal fun interface TelemetryPost {
    fun post(url: String, json: String, allowed: () -> Boolean): Outcome
}

/**
 * The three addresses and the client for them: the `fetch` calls of FSB's `extension/utils/telemetry-collector.js`,
 * `session-accounting.js` and `failure-diagnostics.js` at 83c8ca67. The client is its own, never the bridge's pinned
 * one. It keeps no cookies and no cache, follows no redirect, and gives up after 15 seconds.
 */
internal class HttpTelemetryPost(
    private val client: OkHttpClient = OkHttpClient.Builder()
        .callTimeout(TIMEOUT_S, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build(),
) : TelemetryPost {
    private class Active(val call: Call, val allowed: () -> Boolean)

    @Volatile private var active: Active? = null

    override fun post(url: String, json: String, allowed: () -> Boolean): Outcome {
        val call = client.newCall(Request.Builder().url(url).post(OnceBody(json.toByteArray())).build())
        active = Active(call, allowed)
        return try {
            if (!allowed()) Outcome.Withheld else call.execute().use { Outcome.Answered(it.code) }
        } catch (failed: IOException) {
            when (failed) {
                is UnknownHostException, is ConnectException, is NoRouteToHostException -> Outcome.NeverLeft
                else -> Outcome.Lost
            }
        } finally {
            active = null
        }
    }

    /** Cancels a POST in flight that the owner's switches no longer allow. */
    fun recheck() {
        active?.let { if (!it.allowed()) it.call.cancel() }
    }

    fun cancel() {
        active?.call?.cancel()
    }

    /** OkHttp never sends a one-shot body again, whatever the connection or the server does. */
    private class OnceBody(private val bytes: ByteArray) : RequestBody() {
        override fun contentType() = JSON
        override fun contentLength() = bytes.size.toLong()
        override fun isOneShot() = true
        override fun writeTo(sink: BufferedSink) {
            sink.write(bytes)
        }
    }

    companion object {
        const val EVENTS_URL = "https://full-selfbrowsing.com/api/telemetry/events"
        const val FAILURES_URL = "https://full-selfbrowsing.com/api/telemetry/failures/v1"
        const val TASKS_URL = "https://full-selfbrowsing.com/api/telemetry/tasks/v1"
        const val TIMEOUT_S = 15L
        private val JSON = "application/json".toMediaType()
    }
}
