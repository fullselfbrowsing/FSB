package com.fullselfbrowsing.phone.autopilot

import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * One sign-in with OpenRouter in the owner's browser. The browser comes back to an address on this phone, where this
 * waits for it on a port of its own, with a code that only this sign-in can turn into a key: the code is bound to a
 * secret that never leaves the app (PKCE), and the address carries a word that only this browser page was given.
 *
 * It opens no way in: it listens on the phone's own loopback, reads one address and answers with a line of text.
 */
internal class OpenRouterSignIn private constructor(private val server: ServerSocket) {
    private val verifier = random()
    private val state = random()
    @Volatile private var over = false

    /** The page to open in the browser. */
    val url: String = OpenRouterApi.signInUrl("http://localhost:${server.localPort}/openrouter?state=$state", challenge(verifier))

    /**
     * Waits for the browser, and gives the key to [keep] before it answers it with [page], so that the page is right.
     * False when there is no key kept: the owner said no, took too long or gave it up ([cancel]), or OpenRouter did not
     * take the code.
     */
    fun wait(api: OpenRouterApi, keep: (String) -> Boolean, page: (went: Boolean) -> String): Boolean {
        val until = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(WAIT_MS)
        try {
            while (!over) {
                val left = TimeUnit.NANOSECONDS.toMillis(until - System.nanoTime())
                if (left <= 0) return false
                server.soTimeout = left.toInt()
                server.accept().use { socket ->
                    val asked = asked(socket)
                    if (asked == null) {
                        answer(socket, 404, "") // the page's icon, or somebody else
                        return@use
                    }
                    val kept = asked.ifEmpty { null }?.let { api.exchange(it, verifier) }?.let(keep) == true
                    answer(socket, 200, page(kept))
                    return kept
                }
            }
        } catch (_: SocketTimeoutException) {
        } catch (_: IOException) { // closed by cancel
        } finally {
            cancel()
        }
        return false
    }

    fun cancel() {
        over = true
        runCatching { server.close() }
    }

    /** The code in the browser's request, empty when the owner said no, or null when it is not this sign-in's. */
    private fun asked(socket: Socket): String? {
        socket.soTimeout = READ_MS
        val line = runCatching { line(socket) }.getOrNull() ?: return null
        val path = line.split(' ').takeIf { it.size == 3 && it[0] == "GET" }?.get(1) ?: return null
        val url = "http://localhost$path".toHttpUrlOrNull()?.takeIf { it.encodedPath == "/openrouter" } ?: return null
        if (url.queryParameterValues("state").none { it != null && MessageDigest.isEqual(it.toByteArray(), state.toByteArray()) }) return null
        return url.queryParameter("code").orEmpty()
    }

    /** The first line of a request, and no more of it than an address can be long. */
    private fun line(socket: Socket): String {
        val input = socket.getInputStream()
        val text = StringBuilder()
        while (text.length < LINE_MAX) {
            val next = input.read()
            if (next < 0 || next == '\n'.code) break
            text.append(next.toChar())
        }
        return text.trim().toString()
    }

    private fun answer(socket: Socket, status: Int, text: String) {
        val page = if (text.isEmpty()) "" else
            "<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><title>FSB</title>" +
                "<body style=\"font:18px system-ui;margin:30vh 24px 0;text-align:center;color-scheme:light dark\">" +
                text.replace("&", "&amp;").replace("<", "&lt;")
        val body = page.encodeToByteArray()
        runCatching {
            socket.getOutputStream().run {
                write(("HTTP/1.1 $status ${if (status == 200) "OK" else "Not Found"}\r\nContent-Type: text/html; charset=utf-8\r\n" +
                    "Content-Length: ${body.size}\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n").encodeToByteArray())
                write(body)
                flush()
            }
        }
    }

    companion object {
        /** OpenRouter's code is good for ten minutes. */
        const val WAIT_MS = 600_000L
        private const val READ_MS = 5_000
        private const val LINE_MAX = 4_096

        /** Null when the phone gives no port. */
        fun begin(): OpenRouterSignIn? = runCatching { OpenRouterSignIn(ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"))) }.getOrNull()

        private fun random(): String = encoded(ByteArray(32).also(SecureRandom()::nextBytes))
        internal fun challenge(verifier: String): String = encoded(MessageDigest.getInstance("SHA-256").digest(verifier.encodeToByteArray()))
        private fun encoded(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }
}
