package com.fullselfbrowsing.phone.telemetry

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.BufferedInputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class TelemetryPostTest {
    /** One request as it came over the wire. */
    private class Heard(val head: String, val body: String)

    /** Answers each connection with [answer], or hangs up when it is null, and keeps what it heard. */
    private class Server(private val answer: (Int) -> String?) : AutoCloseable {
        val heard = LinkedBlockingQueue<Heard>()
        private val socket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
        val url = "http://127.0.0.1:${socket.localPort}/api/telemetry/events"
        private val worker = thread(isDaemon = true) {
            var n = 0
            while (true) {
                val client = runCatching { socket.accept() }.getOrNull() ?: return@thread
                client.use { heard += read(it); answer(n++)?.let { text -> it.getOutputStream().apply { write(text.toByteArray()); flush() } } }
            }
        }

        private fun read(client: Socket): Heard {
            val input = BufferedInputStream(client.getInputStream())
            val head = StringBuilder()
            while (!head.endsWith("\r\n\r\n")) head.append(input.read().toChar())
            val length = Regex("(?i)content-length: (\\d+)").find(head)?.groupValues?.get(1)?.toInt() ?: 0
            return Heard(head.toString(), String(input.readNBytes(length)))
        }

        override fun close() {
            socket.close()
            worker.join(2_000)
        }
    }

    private fun reply(status: String, vararg headers: String) =
        "HTTP/1.1 $status\r\n" + headers.joinToString("") { "$it\r\n" } + "Content-Length: 0\r\nConnection: close\r\n\r\n"

    @Test
    fun itPostsTheBodyAsJsonAndNothingThatNamesAPerson() {
        Server { reply("200 OK", "Set-Cookie: id=1") }.use { server ->
            val post = HttpTelemetryPost()
            repeat(2) { assertEquals(Outcome.Answered(200), post.post(server.url, """{"events":[]}""") { true }) }
            repeat(2) {
                val request = server.heard.poll(2, TimeUnit.SECONDS)!!
                assertTrue(request.head.startsWith("POST /api/telemetry/events HTTP/1.1\r\n"))
                assertEquals("""{"events":[]}""", request.body)
                val headers = request.head.lines().drop(1).filter { it.isNotEmpty() }.associate { it.substringBefore(": ").lowercase() to it.substringAfter(": ") }
                // The cookie of the first answer is not sent back.
                assertEquals(setOf("content-type", "content-length", "host", "connection", "accept-encoding", "user-agent"), headers.keys)
                assertEquals("application/json", headers["content-type"])
            }
        }
    }

    @Test
    fun nothingIsSentTwiceAndNoRedirectIsFollowed() {
        for (status in listOf("503 Busy", "408 Timeout", "302 Found", "307 Moved")) {
            Server { reply(status, "Retry-After: 0", "Location: /elsewhere") }.use { server ->
                assertEquals(status, Outcome.Answered(status.take(3).toInt()), HttpTelemetryPost().post(server.url, "{}") { true })
                Thread.sleep(50)
                assertEquals(status, 1, server.heard.size)
            }
        }
        // Heard, then hung up without a word: it may have been counted, so it is not sent again.
        Server { null }.use { server ->
            assertEquals(Outcome.Lost, HttpTelemetryPost().post(server.url, "{}") { true })
            Thread.sleep(50)
            assertEquals(1, server.heard.size)
        }
    }

    @Test
    fun aRequestThatNeverLeftSaysSo() {
        val closed = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        assertEquals(Outcome.NeverLeft, HttpTelemetryPost().post("http://127.0.0.1:$closed/", "{}") { true })
        assertEquals(Outcome.NeverLeft, HttpTelemetryPost().post("http://no-such-host.invalid/", "{}") { true })
    }

    @Test
    fun aNoSendsNothing() {
        Server { reply("200 OK") }.use { server ->
            assertEquals(Outcome.Withheld, HttpTelemetryPost().post(server.url, "{}") { false })
            Thread.sleep(50)
            assertEquals(0, server.heard.size)
        }
    }

    @Test
    fun aPostInFlightIsCancelledOnceItIsNoLongerAllowed() {
        val held = CountDownLatch(1)
        Server { held.await(5, TimeUnit.SECONDS); null }.use { server ->
            val post = HttpTelemetryPost()
            var allowed = true
            val outcome = LinkedBlockingQueue<Outcome>()
            thread { outcome += post.post(server.url, "{}") { allowed } }
            assertTrue(server.heard.poll(2, TimeUnit.SECONDS) != null)
            post.recheck()
            assertFalse("still allowed, still going", outcome.poll(100, TimeUnit.MILLISECONDS) != null)
            allowed = false
            post.recheck()
            assertEquals(Outcome.Lost, outcome.poll(2, TimeUnit.SECONDS))
            held.countDown()
        }
        HttpTelemetryPost().apply { recheck(); cancel() }
    }
}
