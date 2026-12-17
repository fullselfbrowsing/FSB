package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.Diagnostics
import com.fullselfbrowsing.phone.act.HeldStart
import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import okhttp3.Request
import okhttp3.WebSocket
import okio.ByteString
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

/**
 * Quick task 261216-j18, C3 and D-05: the protected session's hooks on the bridge. The call filter is asked first,
 * the result filter sees every answer the session did not write, a held call is replayed once, and the phone's own
 * frame goes only on the socket that opened with the binding's auth.
 */
class BridgeFilterTest {
    private val sockets = Sockets()
    /** The bridge's clock, on which a replay's arrival is read. */
    private var now = 10_000L
    private val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-filter").toFile()), SafetySupervisor(), sockets, clock = { now })

    @Test
    fun theCallFilterRunsAfterPingAndBeforeTheOwnScreenCheck() {
        val asked = ArrayList<String>()
        client.privateSurfaceVisible = { true }
        var activity = 0
        client.onActivity = { activity += 1 }
        client.callFilter = { raw, type, generation, arrivedAt ->
            asked += type
            assertEquals(client.connectionGeneration, generation)
            assertEquals(client.requestArrivedAt, arrivedAt)
            assertEquals("s1", EnvelopeCodec.field(raw, "id"))
            HandleResult(false, "phone_waking")
        }
        val answer = client.handle(SNAPSHOT)
        assertEquals("phone_waking", answer.errorCode)
        assertEquals(listOf("mcp:get-page-snapshot"), asked)
        assertEquals("the filter answered before anything else read the frame", 0, activity)
        val pong = client.handle("""{"id":"p1","type":"mcp:ping","payload":{}}""")
        assertTrue(pong.success)
        assertEquals(true, pong.payload["pong"])
        assertEquals("ping never reaches the filter", 1, asked.size)
        // Unfiltered, or passed by the filter, the frame meets the own-screen check as before.
        assertEquals("confirmation_pending", client.handle(SNAPSHOT, filtered = false).errorCode)
        assertEquals(1, asked.size)
        client.callFilter = { _, _, _, _ -> null }
        assertEquals("confirmation_pending", client.handle(SNAPSHOT).errorCode)
    }

    @Test
    fun aHeldCallIsNotAnswered() {
        var filtered = 0
        client.callFilter = { _, _, _, _ -> HandleResult(false, null, hold = true) }
        client.resultFilter = { _, result ->
            filtered += 1
            result
        }
        try {
            val socket = open()
            sockets.events().onMessage(socket, SNAPSHOT)
            sockets.events().onMessage(socket, """{"id":"n1","type":"mcp:execute-action","payload":{"tool":"navigate"}}""")
            assertTrue(socket.sent.isEmpty())
            assertEquals(0, filtered)
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun theResultFilterCanHoldOrReplaceAnAnswer() {
        client.diagnosticsHandler = { HandleResult(true, null, mapOf("ok" to true)) }
        val seen = ArrayList<String>()
        client.resultFilter = { id, result ->
            seen += id
            when (id) {
                "d1" -> HandleResult(false, "phone_waking")
                "d2" -> HandleResult(false, null, hold = true)
                else -> result
            }
        }
        try {
            val socket = open()
            for (id in listOf("d1", "d2", "d3")) sockets.events().onMessage(socket, diagnostics(id))
            assertEquals(listOf("d1", "d2", "d3"), seen)
            assertEquals(listOf("d1", "d3"), socket.sent.map { JSONObject(it).getString("id") })
            val replaced = payloadOf(socket.sent[0])
            assertFalse(replaced.getBoolean("success"))
            assertEquals("phone_waking", replaced.getString("errorCode"))
            assertTrue(payloadOf(socket.sent[1]).getBoolean("ok"))
            // A later answer passes through it too.
            assertFalse(client.sendResult("d2", HandleResult(true, null)))
            assertTrue(client.sendResult("d1", HandleResult(true, null)))
            assertEquals("phone_waking", payloadOf(socket.sent.last()).getString("errorCode"))
            assertEquals(listOf("d1", "d2", "d3", "d2", "d1"), seen)
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun anUnfilteredAnswerSkipsTheResultFilter() {
        var filtered = 0
        client.resultFilter = { _, _ ->
            filtered += 1
            HandleResult(false, null, hold = true)
        }
        try {
            val socket = open()
            assertTrue(client.sendResult("r1", HandleResult(false, "unexpected_touch"), client.connectionGeneration, filtered = false))
            assertEquals(0, filtered)
            assertEquals("unexpected_touch", payloadOf(socket.sent.single()).getString("errorCode"))
            assertFalse(client.sendResult("r2", HandleResult(true, null)))
            assertEquals(1, filtered)
            assertEquals(1, socket.sent.size)
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun aReplayRunsTheCallWithoutTheFilterAndAnswersItOnce() {
        var asked = 0
        client.callFilter = { _, _, _, _ ->
            asked += 1
            HandleResult(false, null, hold = true)
        }
        val arrivals = ArrayList<Long>()
        client.snapshotProvider = {
            arrivals += client.requestArrivedAt
            HandleResult(true, null, mapOf("text" to "screen"))
        }
        val results = ArrayList<String>()
        client.resultFilter = { id, result ->
            results += id
            result
        }
        try {
            val socket = open()
            sockets.events().onMessage(socket, SNAPSHOT)
            assertEquals(1, asked)
            assertTrue(socket.sent.isEmpty())
            client.replay(SNAPSHOT, client.connectionGeneration, 4_242L)
            assertEquals("the replay does not ask the filter again", 1, asked)
            assertEquals(listOf(4_242L), arrivals)
            assertEquals(listOf("s1"), results)
            assertEquals("s1", JSONObject(socket.sent.single()).getString("id"))
            assertEquals("screen", payloadOf(socket.sent.single()).getString("text"))
            // A call held on a socket that has since been replaced does not run.
            client.replay(SNAPSHOT, client.connectionGeneration - 1, 5_000L)
            assertEquals(1, arrivals.size)
            assertEquals(1, socket.sent.size)
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun aReplayTheSessionNoLongerWantsRunsNothing() {
        // Review A-WR-01: an interruption between the unlock and the replay has answered the call already.
        var runs = 0
        client.snapshotProvider = {
            runs += 1
            HandleResult(true, null, mapOf("text" to "screen"))
        }
        try {
            val socket = open()
            var asked = 0
            client.replay(SNAPSHOT, client.connectionGeneration, 1L) {
                asked += 1
                false
            }
            assertEquals(1, asked)
            assertEquals(0, runs)
            assertTrue(socket.sent.isEmpty())
            client.replay(SNAPSHOT, client.connectionGeneration, 1L) { true }
            assertEquals(1, runs)
            assertEquals("s1", JSONObject(socket.sent.single()).getString("id"))
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun aReplayTooLateToAnswerInsideTheServersWaitDoesNotRun() {
        // Review A-IN-04: the replay can be held up behind other frames after the phone woke.
        var runs = 0
        client.snapshotProvider = {
            runs += 1
            HandleResult(true, null, mapOf("text" to "screen"))
        }
        now = 100_000L
        val edge = HeldStart.serverWaitMs(SNAPSHOT) - (HeldStart.budgetMs(SNAPSHOT) - HeldStart.FOREGROUND_WAIT_MS)
        try {
            val socket = open()
            client.replay(SNAPSHOT, client.connectionGeneration, now - edge)
            assertEquals("just in time, it runs", 1, runs)
            client.replay(SNAPSHOT, client.connectionGeneration, now - edge - 1)
            assertEquals("too late, it does not", 1, runs)
            assertEquals(2, socket.sent.size)
            val late = payloadOf(socket.sent.last())
            assertFalse(late.getBoolean("success"))
            assertEquals("wake_expired", late.getString("errorCode"))
            assertEquals(ResultWords.wordsFor("wake_expired").why, late.getString("error"))
            assertEquals(ResultWords.wordsFor("wake_expired").next, late.getString("recoveryHint"))
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun aReplayedRefusalStopsOnlyAfterItsReply() {
        client.contextProvider = { ActionContext(locked = true) }
        val framesAtStop = ArrayList<Int>()
        try {
            val socket = open()
            client.onRefusal = { code ->
                assertEquals("locked", code)
                framesAtStop += socket.sent.size
            }
            client.replay(SNAPSHOT, client.connectionGeneration, 1L)
            assertEquals(listOf(1), framesAtStop)
            assertEquals("locked", payloadOf(socket.sent.single()).getString("errorCode"))
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun aFrameGoesOnlyOnAnAuthenticatedSocket() {
        val frame = EnvelopeCodec.encode("interruption-1", "device:interruption", """{"status":"interrupted"}""")
        try {
            assertFalse("no socket", client.sendFrame(frame))
            val socket = client.openAuth("device", "secret") as Socket
            assertFalse("not opened yet", client.sendFrame(frame))
            sockets.events().onOpen(socket)
            assertTrue(client.sendFrame(frame))
            assertEquals(listOf(frame), socket.sent)
            socket.accepts = false
            assertFalse("the socket refused it", client.sendFrame(frame))
            socket.accepts = true
            sockets.events().onClosed(socket)
            assertFalse("dropped", client.sendFrame(frame))
            val pairing = client.openPair("token") as Socket
            sockets.events().onOpen(pairing)
            assertFalse("a pairing socket", client.sendFrame(frame))
            assertTrue(pairing.sent.isEmpty())
            val again = client.openAuth("device", "secret") as Socket
            sockets.events().onOpen(again)
            assertTrue(client.sendFrame(frame))
            client.shutDown()
            assertFalse("after the stop", client.sendFrame(frame))
            assertEquals(1, again.sent.size)
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun sendResultSaysWhetherItSent() {
        try {
            assertFalse("no socket yet", client.sendResult("r0", HandleResult(true, null)))
            val socket = open()
            assertTrue(client.sendResult("r1", HandleResult(true, null)))
            assertFalse("another connection", client.sendResult("r2", HandleResult(true, null), client.connectionGeneration + 1))
            assertFalse("a hold is never sent", client.sendResult("r3", HandleResult(false, null, hold = true)))
            socket.accepts = false
            assertFalse("the socket refused it", client.sendResult("r4", HandleResult(true, null)))
            socket.accepts = true
            client.supervisor.selfDisabled = true
            assertFalse("no success after a stop", client.sendResult("r5", HandleResult(true, null)))
            assertTrue("a refusal still goes", client.sendResult("r6", HandleResult(false, "self_disabled")))
            client.supervisor.selfDisabled = false
            sockets.events().onClosed(socket)
            assertFalse("dropped", client.sendResult("r7", HandleResult(true, null)))
            assertEquals(listOf("r1", "r6"), socket.sent.map { JSONObject(it).getString("id") })
        } finally {
            client.shutDown()
        }
    }

    private fun open(): Socket {
        val socket = client.openAuth("device", "secret") as Socket
        sockets.events().onOpen(socket)
        return socket
    }

    private fun diagnostics(id: String) = """{"id":"$id","type":"${Diagnostics.TYPE}","payload":{}}"""

    private fun payloadOf(json: String): JSONObject {
        val envelope = JSONObject(json)
        assertEquals("mcp:result", envelope.getString("type"))
        return envelope.getJSONObject("payload")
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

    private class Socket : WebSocket {
        val sent = ArrayList<String>()
        var accepts = true

        override fun request(): Request = Request.Builder().url("ws://127.0.0.1:7225").build()
        override fun queueSize(): Long = 0
        override fun send(text: String): Boolean {
            if (accepts) sent += text
            return accepts
        }
        override fun send(bytes: ByteString): Boolean = true
        override fun close(code: Int, reason: String?): Boolean = true
        override fun cancel() = Unit
    }

    private companion object {
        const val SNAPSHOT = """{"id":"s1","type":"mcp:get-page-snapshot","payload":{"agentId":"a"}}"""
    }
}
