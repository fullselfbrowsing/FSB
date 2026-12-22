package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.safety.SafetySupervisor
import okhttp3.Request
import okhttp3.WebSocket
import okio.ByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * A pairing the computer refused is told apart from one nothing answered (review IN-54): the computer closes a refused
 * pairing socket with 1008, "Pairing token rejected", on the hub and on the Wi-Fi listener alike
 * (vendor/fsb/mcp/src/bridge.ts `_closeDeviceUnauthenticated`, lan-listener.ts `_reject`). Only that close of the
 * pairing's own socket is a refusal; every other close and every failure stays a failed pairing.
 */
class BridgePairRefusedTest {
    private class Socket(private val url: String) : WebSocket {
        override fun request(): Request = Request.Builder().url(url).build()
        override fun queueSize(): Long = 0
        override fun send(text: String): Boolean = true
        override fun send(bytes: ByteString): Boolean = true
        override fun close(code: Int, reason: String?): Boolean = true
        override fun cancel() = Unit
    }

    private class Sockets : DeviceSocket {
        private val opened = mutableListOf<Pair<WebSocket, SocketEvents>>()

        @Synchronized
        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket =
            Socket(url).also { opened += it to events }

        @Synchronized fun count(): Int = opened.size

        @Synchronized fun events(index: Int): SocketEvents = opened[index].second
    }

    private class Answers {
        var refused = 0
        var failed = 0
    }

    private fun client(dir: File, sockets: Sockets, answers: Answers) =
        BridgeClient(TokenStore(dir), SafetySupervisor(), sockets).apply {
            onPairRefused = { answers.refused++ }
            onPairFailed = { answers.failed++ }
            // No retry is queued on the scheduler thread while a test runs.
            autoReconnect = { false }
        }

    @Test fun aCodeTheComputerRefusedIsARefusalAndNotAFailure() {
        assertEquals(1008, BridgeClient.PAIR_REFUSED)
        val sockets = Sockets()
        val answers = Answers()
        val client = client(Files.createTempDirectory("fsb-refused").toFile(), sockets, answers)
        try {
            val pairing = client.openPair("pair-token")!!
            // OkHttp reports the computer's close twice, closing and then closed, with the same code.
            sockets.events(0).onClosed(pairing, BridgeClient.PAIR_REFUSED)
            sockets.events(0).onClosed(pairing, BridgeClient.PAIR_REFUSED)
            assertEquals(1, answers.refused)
            assertEquals(0, answers.failed)
            assertTrue(client.dropped)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aPairingNothingAnsweredStaysAFailure() {
        // A failure has no close code; the computer's other closes are its own trouble, not the code's.
        for (code in listOf(null, 1000, 1001, 1011, 1013)) {
            val sockets = Sockets()
            val answers = Answers()
            val client = client(Files.createTempDirectory("fsb-failed").toFile(), sockets, answers)
            try {
                val pairing = client.openPair("pair-token")!!
                sockets.events(0).onClosed(pairing, code)
                assertEquals("$code", 0, answers.refused)
                assertEquals("$code", 1, answers.failed)
            } finally {
                client.shutDown()
            }
        }
    }

    @Test fun onlyThePairingsOwnSocketReportsARefusal() {
        val dir = Files.createTempDirectory("fsb-refused-auth").toFile()
        TokenStore(dir).write("stored-secret", "device-1", Long.MAX_VALUE)
        val sockets = Sockets()
        val answers = Answers()
        val client = client(dir, sockets, answers)
        try {
            // The binding's own socket closed with the same code is a dropped binding, not a refused code.
            val auth = client.openAuth("device-1", "stored-secret")!!
            sockets.events(0).onOpen(auth)
            sockets.events(0).onClosed(auth, BridgeClient.PAIR_REFUSED)
            assertTrue(client.dropped)
            // A pairing withdrawn by Don't pair is past the fence: its refusal, arriving late, is not read.
            val pairing = client.openPair("pair-token")!!
            assertTrue(client.cancelPair())
            assertEquals(3, sockets.count())
            sockets.events(1).onClosed(pairing, BridgeClient.PAIR_REFUSED)
            assertEquals(0, answers.refused)
            assertEquals(0, answers.failed)
        } finally {
            client.shutDown()
        }
    }
}
