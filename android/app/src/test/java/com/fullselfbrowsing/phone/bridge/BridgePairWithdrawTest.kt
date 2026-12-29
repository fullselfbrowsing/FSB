package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.safety.SafetySupervisor
import okhttp3.Request
import okhttp3.WebSocket
import okio.ByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * Don't pair withdraws a pairing still in flight (review CR-51 and IN-59, D-24), driven through a fake socket: the
 * bridge moves past the pairing's generation, so a device:paired that lands afterwards writes no secret and reports
 * no pairing, nothing is said on a socket that has no binding's auth, and a binding from before dials again. Only the
 * pairing's own socket is withdrawn.
 */
class BridgePairWithdrawTest {
    /** A socket that keeps what was sent on it and how it was closed. */
    private class Socket(private val url: String) : WebSocket {
        val sent = mutableListOf<String>()
        var closedWith: Int? = null
        override fun request(): Request = Request.Builder().url(url).build()
        override fun queueSize(): Long = 0
        override fun send(text: String): Boolean = true.also { sent += text }
        override fun send(bytes: ByteString): Boolean = true
        override fun close(code: Int, reason: String?): Boolean = true.also { closedWith = code }
        override fun cancel() = Unit
    }

    private class Opened(val socket: Socket, val firstFrame: String, val events: SocketEvents)

    private class Sockets : DeviceSocket {
        private val opened = mutableListOf<Opened>()

        @Synchronized
        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket =
            Socket(url).also { opened += Opened(it, firstFrame, events) }

        @Synchronized fun count(): Int = opened.size

        @Synchronized fun at(index: Int): Opened = opened[index]
    }

    /** The computer's answer to a pairing, arriving on the pairing's socket. */
    private val pairedFrame =
        """{"id":"pair","type":"device:paired","payload":{"deviceId":"late-device","secret":"late-secret","expiresAt":${Long.MAX_VALUE}}}"""

    private fun stored(name: String): File =
        Files.createTempDirectory(name).toFile().also { TokenStore(it).write("stored-secret", "device-1", Long.MAX_VALUE) }

    @Test fun aWithdrawnPairingStoresNothingWhenItsAnswerLandsLate() {
        val sockets = Sockets()
        val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-withdraw").toFile()), SafetySupervisor(), sockets)
        var paired = 0
        var failed = 0
        client.onPaired = { paired++ }
        client.onPairFailed = { failed++ }
        try {
            val pairing = client.openPair("pair-token")!!
            assertTrue(client.cancelPair())
            // A pairing socket has no binding's auth, so nothing is said on it: it is only closed.
            assertTrue(sockets.at(0).socket.sent.isEmpty())
            assertEquals(1000, sockets.at(0).socket.closedWith)
            // The computer's answer lands afterwards: no secret is written and no pairing is reported.
            sockets.at(0).events.onMessage(pairing, pairedFrame)
            assertNull(client.store.readSecret())
            assertNull(client.store.readDeviceId())
            assertEquals(0, paired)
            // No socket is opened for it, and there was no binding from before to dial again.
            assertEquals(1, sockets.count())
            // Its close, when it comes, is not a failed pairing, and nothing is retried.
            sockets.at(0).events.onClosed(pairing)
            assertEquals(0, failed)
            assertFalse(client.reconnectScheduled)
            // It is withdrawn once; the client stays usable for the next pairing.
            assertFalse(client.cancelPair())
            assertFalse(client.isShutDown)
            assertTrue(client.openPair("next-token") != null)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aWithdrawnRePairDialsTheBindingFromBeforeAgain() {
        val sockets = Sockets()
        val client = BridgeClient(TokenStore(stored("fsb-withdraw-repair")), SafetySupervisor(), sockets)
        var paired = 0
        var disconnected = 0
        client.onPaired = { paired++ }
        client.onDisconnected = { disconnected++ }
        try {
            // The binding's own socket, which the pairing ends.
            val auth = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onOpen(auth)
            val pairing = client.openPair("pair-token")!!
            assertEquals(1, disconnected)
            assertTrue(client.cancelPair())
            // The pairing's session ends once, and the binding from before dials again with its own auth.
            assertEquals(2, disconnected)
            assertEquals(3, sockets.count())
            assertTrue(sockets.at(2).firstFrame.contains("\"device:auth\""))
            assertTrue(sockets.at(2).firstFrame.contains("fsb-device://device-1"))
            assertFalse(client.dropped)
            // The pairing's answer lands late and changes nothing.
            sockets.at(1).events.onMessage(pairing, pairedFrame)
            assertEquals("stored-secret", client.store.readSecret())
            assertEquals("device-1", client.store.readDeviceId())
            assertEquals(0, paired)
            assertEquals(3, sockets.count())
            // Nothing was said on the pairing socket, and its close is not the new socket's drop.
            assertTrue(sockets.at(1).socket.sent.isEmpty())
            sockets.at(1).events.onClosed(pairing)
            assertFalse(client.dropped)
            assertEquals(2, disconnected)
        } finally {
            client.shutDown()
        }
    }

    @Test fun onlyThePairingsOwnSocketIsWithdrawn() {
        val sockets = Sockets()
        val client = BridgeClient(TokenStore(stored("fsb-withdraw-only")), SafetySupervisor(), sockets)
        try {
            // Nothing was opened.
            assertFalse(client.cancelPair())
            assertEquals(0, sockets.count())
            // An authenticated session is the binding's, not a pairing's: it is left alone, and told nothing.
            val auth = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onOpen(auth)
            val authGeneration = client.connectionGeneration
            assertFalse(client.cancelPair())
            assertEquals(authGeneration, client.connectionGeneration)
            assertFalse(client.dropped)
            assertTrue(sockets.at(0).socket.sent.isEmpty())
            assertNull(sockets.at(0).socket.closedWith)

            // A pairing whose device:paired was read is over: the authenticated socket it opened is left alone.
            val pairing = client.openPair("pair-token")!!
            sockets.at(1).events.onMessage(pairing, pairedFrame)
            assertEquals("late-secret", client.store.readSecret())
            assertEquals(3, sockets.count())
            val pairedGeneration = client.connectionGeneration
            assertFalse(client.cancelPair())
            assertEquals(pairedGeneration, client.connectionGeneration)
            assertNull(sockets.at(2).socket.closedWith)
            assertEquals("late-secret", client.store.readSecret())

            // A pairing that closed before any answer has nothing left in flight.
            val closed = client.openPair("pair-token-2")!!
            sockets.at(3).events.onClosed(closed)
            assertFalse(client.cancelPair())

            // A stopped client withdraws nothing.
            client.openPair("pair-token-3")
            client.shutDown()
            assertFalse(client.cancelPair())
        } finally {
            client.shutDown()
        }
    }
}
