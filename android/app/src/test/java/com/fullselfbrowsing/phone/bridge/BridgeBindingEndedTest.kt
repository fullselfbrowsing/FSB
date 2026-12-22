package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.safety.SafetySupervisor
import okhttp3.Request
import okhttp3.WebSocket
import okio.ByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * The computer ended this phone's binding while the phone was connected (review VG-01). `pair --phone --forget` removes
 * the binding and a binding runs out; either is found at the computer's next send to the phone, which closes the
 * phone's authenticated socket with 1008, "Pairing ended" (vendor/fsb/mcp/src/bridge.ts `_closeUnpairedPhone`, from
 * `_preparePhoneSend`). Only that close of the binding's own current socket ends the binding: it is not dialled again,
 * nothing is said on it, and the service is told once, so that it unpairs. Every other close stays a drop and is
 * retried as before.
 */
class BridgeBindingEndedTest {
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

    private class Opened(val socket: Socket, val events: SocketEvents)

    private class Sockets : DeviceSocket {
        private val opened = mutableListOf<Opened>()

        @Synchronized
        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket =
            Socket(url).also { opened += Opened(it, events) }

        @Synchronized fun count(): Int = opened.size

        @Synchronized fun at(index: Int): Opened = opened[index]
    }

    /** What the bridge told the service. */
    private class Heard {
        var ended = 0
        var disconnected = 0
        var skipped = 0
        var refused = 0
        var failed = 0
    }

    /** A client with a stored binding, as a phone that paired has. */
    private fun client(sockets: Sockets, heard: Heard): BridgeClient {
        val dir: File = Files.createTempDirectory("fsb-binding-ended").toFile()
        TokenStore(dir).write("stored-secret", "device-1", Long.MAX_VALUE)
        return BridgeClient(TokenStore(dir), SafetySupervisor(), sockets).apply {
            onBindingEnded = { heard.ended++ }
            onDisconnected = { heard.disconnected++ }
            onReconnectSkipped = { heard.skipped++ }
            onPairRefused = { heard.refused++ }
            onPairFailed = { heard.failed++ }
        }
    }

    /** The binding's own socket, opened with its auth, as the service's start or a reconnect leaves it. */
    private fun connected(client: BridgeClient, sockets: Sockets): Socket {
        val auth = client.openAuth("device-1", "stored-secret") as Socket
        sockets.at(sockets.count() - 1).events.onOpen(auth)
        return auth
    }

    @Test fun theComputerEndingTheBindingIsReportedOnceAndNotRetriedAndNothingIsSaid() {
        assertEquals(1008, BridgeClient.BINDING_ENDED_CODE)
        assertEquals("Pairing ended", BridgeClient.BINDING_ENDED_REASON)
        // With Reconnect automatically on and off: an ended binding is neither retried nor left waiting for Reconnect.
        for (reconnect in listOf(true, false)) {
            val sockets = Sockets()
            val heard = Heard()
            val client = client(sockets, heard).apply { autoReconnect = { reconnect } }
            try {
                val auth = connected(client, sockets)
                val events = sockets.at(0).events
                // OkHttp reports the computer's close twice, closing and then closed, with the same code and reason.
                events.onClosed(auth, BridgeClient.BINDING_ENDED_CODE, BridgeClient.BINDING_ENDED_REASON)
                events.onClosed(auth, BridgeClient.BINDING_ENDED_CODE, BridgeClient.BINDING_ENDED_REASON)
                assertEquals("$reconnect", 1, heard.ended)
                // The session ended as at any close, once.
                assertEquals("$reconnect", 1, heard.disconnected)
                assertTrue("$reconnect", client.dropped)
                assertFalse("$reconnect", client.reconnectScheduled)
                assertEquals("$reconnect", 0, heard.skipped)
                // It is the binding's socket, not a pairing's: no code was refused and no pairing failed.
                assertEquals("$reconnect", 0, heard.refused + heard.failed)
                // Nothing was said on the socket the computer closed.
                assertTrue("$reconnect", auth.sent.isEmpty())
                // Nor when the service's Unpair unbinds next: the socket has dropped, so no device:unpaired is sent.
                client.unbind()
                assertTrue("$reconnect", auth.sent.isEmpty())
                // Nothing dialled the binding again, and the client stays usable for the next pairing.
                assertFalse("$reconnect", client.reconnectScheduled)
                assertEquals("$reconnect", 1, sockets.count())
                assertFalse("$reconnect", client.isShutDown)
                assertTrue("$reconnect", client.openPair("next-token") != null)
            } finally {
                client.shutDown()
            }
        }
    }

    @Test fun everyOtherCloseOfTheBindingIsADropAndIsRetried() {
        // First the brief's case: the same code with "authentication failed", which a secret the computer does not take
        // gets, and a handshake that timed out too. Then the same code with no reason or another one, the reason under
        // another code, the computer's other closes, and a failure with no close at all.
        val closes = listOf<Pair<Int?, String?>>(
            1008 to "authentication failed",
            1008 to null,
            1008 to "",
            1008 to "pairing ended",
            1008 to "Pairing ended.",
            1000 to "Pairing ended",
            1011 to "Pairing ended",
            1012 to "Moving to the hub",
            1001 to "Hub closed",
            null to null,
        )
        for ((code, reason) in closes) {
            val sockets = Sockets()
            val heard = Heard()
            val client = client(sockets, heard)
            try {
                val auth = connected(client, sockets)
                sockets.at(0).events.onClosed(auth, code, reason)
                assertEquals("$code $reason", 0, heard.ended)
                assertEquals("$code $reason", 1, heard.disconnected)
                assertTrue("$code $reason", client.dropped)
                assertTrue("$code $reason", client.reconnectScheduled)
            } finally {
                client.shutDown()
            }
        }

        // A binding's socket that never opened was not authenticated, so the close cannot be the end of its binding.
        run {
            val sockets = Sockets()
            val heard = Heard()
            val client = client(sockets, heard)
            try {
                val dialling = client.openAuth("device-1", "stored-secret")!!
                sockets.at(0).events.onClosed(dialling, BridgeClient.BINDING_ENDED_CODE, BridgeClient.BINDING_ENDED_REASON)
                assertEquals(0, heard.ended)
                assertTrue(client.reconnectScheduled)
            } finally {
                client.shutDown()
            }
        }

        // On a pairing's own socket the same close is the computer turning the code away (review IN-54), never the end
        // of a binding, and the binding from before is dialled again as before.
        run {
            val sockets = Sockets()
            val heard = Heard()
            val client = client(sockets, heard)
            try {
                val pairing = client.openPair("pair-token")!!
                sockets.at(0).events.onClosed(pairing, BridgeClient.BINDING_ENDED_CODE, BridgeClient.BINDING_ENDED_REASON)
                assertEquals(0, heard.ended)
                assertEquals(1, heard.refused)
                assertEquals(0, heard.failed)
                assertTrue(client.reconnectScheduled)
            } finally {
                client.shutDown()
            }
        }
    }

    @Test fun anEndOnASocketThatIsNoLongerCurrentIsIgnored() {
        // The phone's own Unpair said owner_unpaired and let the socket go. The computer's close that answers it is not
        // read: the phone has already unpaired.
        run {
            val sockets = Sockets()
            val heard = Heard()
            val client = client(sockets, heard)
            try {
                val auth = connected(client, sockets)
                client.unbind()
                assertTrue(auth.sent.single().contains(PairingEnd.FRAME))
                sockets.at(0).events.onClosed(auth, BridgeClient.BINDING_ENDED_CODE, BridgeClient.BINDING_ENDED_REASON)
                assertEquals(0, heard.ended)
                assertFalse(client.reconnectScheduled)
                assertEquals(1, auth.sent.size)
            } finally {
                client.shutDown()
            }
        }

        // A stop told the computer why, and the computer's answering close is not read either.
        run {
            val sockets = Sockets()
            val heard = Heard()
            val client = client(sockets, heard)
            try {
                val auth = connected(client, sockets)
                client.shutDown(PairingEnd.OWNER_STOPPED)
                sockets.at(0).events.onClosed(auth, BridgeClient.BINDING_ENDED_CODE, BridgeClient.BINDING_ENDED_REASON)
                assertEquals(0, heard.ended)
                assertFalse(client.reconnectScheduled)
            } finally {
                client.shutDown()
            }
        }

        // A re-pair moved the client to a new generation and replaced the binding's socket. The old socket's close,
        // arriving late, ends nothing, and the pairing goes on.
        run {
            val sockets = Sockets()
            val heard = Heard()
            val client = client(sockets, heard)
            try {
                val auth = connected(client, sockets)
                val before = client.connectionGeneration
                client.openPair("pair-token")!!
                assertTrue(client.connectionGeneration > before)
                sockets.at(0).events.onClosed(auth, BridgeClient.BINDING_ENDED_CODE, BridgeClient.BINDING_ENDED_REASON)
                assertEquals(0, heard.ended)
                assertFalse(client.dropped)
                assertFalse(client.reconnectScheduled)
                assertEquals(0, heard.refused + heard.failed)
            } finally {
                client.shutDown()
            }
        }
    }

    /**
     * The phone acts on the computer's exact words. If the server stops closing an ended binding this way, this fails,
     * rather than the phone silently going back to reconnecting forever.
     */
    @Test fun theComputerStillClosesAnEndedBindingWithThisCodeAndReason() {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val bridge = File(root, "vendor/fsb/mcp/src/bridge.ts").readText()
        val close = "close(${BridgeClient.BINDING_ENDED_CODE}, '${BridgeClient.BINDING_ENDED_REASON}')"
        // The close of a phone whose binding has ended.
        val unpaired = bridge.substringAfter("private _closeUnpairedPhone(slot: ExtensionSlot): void {", "").substringBefore("\n  }\n")
        assertTrue(unpaired, unpaired.contains("slot.socket.$close;"))
        // Every frame on its way to a phone asks for the binding first. An unreadable file keeps the phone; a binding
        // that is no longer live, removed by pair --phone --forget or run out, closes it.
        val prepare = bridge.substringAfter("private _preparePhoneSend<", "").substringBefore("\n  }\n")
        val unreadable = prepare.indexOf("if (binding.kind === 'unreadable') return { outcome: 'unreadable' };")
        val live = prepare.indexOf("if (!this._deviceBindingLive(")
        val closes = prepare.indexOf("this._closeUnpairedPhone(slot);")
        assertTrue(prepare, unreadable in 0 until live)
        assertTrue(prepare, live in 0 until closes)
        // No other close in the server gives this reason, so it names only an ended binding.
        val sources = File(root, "vendor/fsb/mcp/src").walk().filter { it.isFile && it.extension == "ts" }
        val saying = sources.flatMap { file ->
            Regex(Regex.escape("'${BridgeClient.BINDING_ENDED_REASON}'")).findAll(file.readText()).map { file.name }
        }.toList()
        assertEquals(listOf("bridge.ts"), saying)
        // A secret the computer does not take is closed with the same code under another reason.
        assertTrue(bridge.contains("private _closeDeviceUnauthenticated(ws: WsWebSocket, reason = 'authentication failed'): void {"))
    }
}
