package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.Diagnostics
import com.fullselfbrowsing.phone.indicator.KillSwitch
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import okhttp3.Request
import okhttp3.WebSocket
import okio.ByteString
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * The phone's last word before it ends its own pairing (quick task 261221-i8r): the frame, which stop says what, and
 * that it is the last thing on the socket. The server's half is vendor/fsb/mcp/test/phone-pairing-end.test.ts.
 */
class PairingEndTest {
    private val sockets = Sockets()
    private val client = BridgeClient(
        TokenStore(Files.createTempDirectory("fsb-pairing-end").toFile()).also { it.write("secret", "device", Long.MAX_VALUE) },
        SafetySupervisor(),
        sockets,
    )

    @After fun stop() = client.shutDown()

    @Test fun theFrameIsTheReasonAndTheTimeAndNothingElse() {
        assertEquals(
            """{"id":"unpaired-5","type":"device:unpaired","payload":{"reason":"owner_unpaired","at":5}}""",
            PairingEnd.OWNER_UNPAIRED.frameJson(5),
        )
        for (end in PairingEnd.entries) {
            val frame = JSONObject(end.frameJson(1_797_000_000_000))
            assertEquals("device:unpaired", frame.getString("type"))
            val payload = frame.getJSONObject("payload")
            assertEquals(setOf("reason", "at"), payload.keys().asSequence().toSet())
            assertEquals(end.wire, payload.getString("reason"))
            assertEquals(1_797_000_000_000, payload.getLong("at"))
        }
    }

    @Test fun everyStopIsMappedAndALostConnectionSaysNothing() {
        val expected = mapOf(
            KillSwitch.BY_OWNER to PairingEnd.OWNER_STOPPED,
            KillSwitch.LOCKED to PairingEnd.LOCKED,
            KillSwitch.PROTECTION to PairingEnd.ADVANCED_PROTECTION,
            KillSwitch.PROTECTION_UNKNOWN to PairingEnd.ADVANCED_PROTECTION,
            KillSwitch.INSTRUCTIONS to PairingEnd.SCREEN_INJECTION,
            KillSwitch.UNVERIFIED to PairingEnd.SCREEN_INJECTION,
            KillSwitch.LOST to null,
        )
        for ((reason, end) in expected) assertEquals(reason, end, PairingEnd.ofStop(reason))
        // Every reason KillSwitch declares is above, so a new stop cannot go unmapped unseen.
        val declared = Regex("""const val [A-Z_]+ = "([A-Z][^"]*\.)"""").findAll(source("indicator/KillSwitch.kt"))
            .map { it.groupValues[1] }.toSet()
        assertEquals(expected.keys, declared)
        assertEquals(null, PairingEnd.ofStop("anything else"))
    }

    @Test fun anUnpairIsTheLastThingSentBeforeTheClose() {
        val socket = open()
        assertTrue(client.sendResult("r1", HandleResult(true, null)))
        client.unbind()
        assertEquals(listOf("sent mcp:result", "sent device:unpaired owner_unpaired", "closed 1000 unpaired"), socket.log)
        // The second Unpair has no socket to say it on.
        client.unbind()
        assertEquals(3, socket.log.size)
        assertFalse(client.isShutDown)
    }

    @Test fun aStopSaysWhyAndThenClosesInsteadOfCuttingTheSocketOff() {
        val socket = open()
        client.shutDown(PairingEnd.OWNER_STOPPED)
        assertEquals(listOf("sent device:unpaired owner_stopped", "closed 1000 stopped"), socket.log)
        assertTrue(client.isShutDown)
        assertTrue(client.schedulerStopped)
        // The service's own teardown follows a stop and adds nothing.
        client.shutDown()
        assertEquals(2, socket.log.size)
    }

    @Test fun nothingThatArrivesAfterAStopIsRunOrAnswered() {
        var ran = 0
        client.diagnosticsHandler = { ran++; HandleResult(true, null) }
        val socket = open()
        val events = sockets.events()
        client.shutDown(PairingEnd.OWNER_STOPPED)
        val said = socket.log.toList()
        // The socket is still closing, so the server can still reach it.
        events.onMessage(socket, """{"id":"d1","type":"${Diagnostics.TYPE}","payload":{}}""")
        events.onClosed(socket)
        assertEquals(0, ran)
        assertEquals(said, socket.log)
        assertFalse(client.reconnectScheduled)
        assertEquals(1, sockets.opened.size)
    }

    @Test fun aTeardownWithNoReasonCutsTheSocketOffAsBefore() {
        val socket = open()
        client.shutDown()
        assertEquals(listOf("cancelled"), socket.log)
    }

    @Test fun aSocketThatRefusesTheFrameIsCutOff() {
        val socket = open()
        socket.accepts = false
        client.shutDown(PairingEnd.LOCKED)
        assertEquals(listOf("cancelled"), socket.log)
    }

    @Test fun onlyTheBindingsOwnOpenSocketIsTold() {
        // Dialled and not open yet: the server knows no phone on it.
        val dialling = client.openAuth("device", "secret") as Socket
        client.unbind()
        assertEquals(listOf("closed 1000 unpaired"), dialling.log)

        // A pairing socket belongs to a binding that is not there yet.
        val pairing = client.openPair("token") as Socket
        sockets.events().onOpen(pairing)
        client.unbind()
        assertEquals(listOf("closed 1000 unpaired"), pairing.log)

        // One that dropped has nobody on the other end.
        val dropped = open()
        sockets.events().onClosed(dropped)
        client.shutDown(PairingEnd.OWNER_STOPPED)
        assertEquals(listOf("cancelled"), dropped.log)
    }

    @Test fun theServiceGivesItsStopsReasonAndATurnedOffServiceGivesNone() {
        val service = source("PhoneAccessibilityService.kt")
        val stop = service.substringAfter("internal fun stopAgent(").substringBefore("\n    }\n")
        // Told before the secret goes and before FSB turns itself off.
        assertTrue(stop.indexOf("bridge.shutDown(PairingEnd.ofStop(reason))") in 0 until stop.indexOf("KillSwitch.revoke("))
        // FSB turned off in Accessibility keeps its pairing and comes back, so the server is not told otherwise.
        val destroy = service.substringAfter("override fun onDestroy() {").substringBefore("\n    }\n")
        assertTrue(destroy.contains("bridge.shutDown()"))
        assertEquals(1, Regex("""PairingEnd\.""").findAll(service.substringAfter("class PhoneAccessibilityService")).count())
    }

    private fun source(name: String): String =
        File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/$name").readText()

    private fun open(): Socket {
        val socket = client.openAuth("device", "secret") as Socket
        sockets.events().onOpen(socket)
        return socket
    }

    private class Sockets : DeviceSocket {
        val opened = ArrayList<Pair<Socket, SocketEvents>>()

        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
            val socket = Socket()
            opened += socket to events
            return socket
        }

        fun events(): SocketEvents = opened.last().second
    }

    /** What was done to the socket, in order: each frame it took by its type and reason, a close, a cancel. */
    private class Socket : WebSocket {
        val log = ArrayList<String>()
        var accepts = true

        override fun request(): Request = Request.Builder().url("ws://127.0.0.1:7225").build()
        override fun queueSize(): Long = 0
        override fun send(text: String): Boolean {
            if (!accepts) return false
            val frame = JSONObject(text)
            val reason = frame.getJSONObject("payload").optString("reason")
            log += "sent ${frame.getString("type")} $reason".trim()
            return true
        }
        override fun send(bytes: ByteString): Boolean = true
        override fun close(code: Int, reason: String?): Boolean {
            log += "closed $code $reason"
            return true
        }
        override fun cancel() {
            log += "cancelled"
        }
    }
}
