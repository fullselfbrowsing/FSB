package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.safety.SafetySupervisor
import java.nio.file.Files
import java.util.concurrent.CopyOnWriteArrayList
import okhttp3.Request
import okhttp3.WebSocket
import okio.ByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The voice autopilot's calls, which come on no socket and are handled as a terminal's are (Phase 14, D-06). */
class LocalSessionTest {
    private class Socket : WebSocket {
        val sent = CopyOnWriteArrayList<String>()
        override fun request(): Request = Request.Builder().url("ws://127.0.0.1:7225").build()
        override fun queueSize() = 0L
        override fun send(text: String) = sent.add(text)
        override fun send(bytes: ByteString) = true
        override fun close(code: Int, reason: String?) = true
        override fun cancel() = Unit
    }

    private val supervisor = SafetySupervisor()
    private val opened = mutableListOf<SocketEvents>()
    private val socket = Socket()
    private val sockets = object : DeviceSocket {
        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
            opened += events
            return socket
        }
    }
    private val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-local").toFile()), supervisor, sockets).apply {
        actionHandler = { _, _ -> HandleResult(true, null, mapOf("hadEffect" to true)) }
    }
    private val answers = mutableListOf<Pair<String, HandleResult>>()

    private fun begin(): Boolean = client.holdLocal("fsb-voice") && client.openLocal { id, result -> answers += id to result }
    private fun tap(id: String = "a", agent: String = "fsb-voice") =
        """{"id":"$id","type":"mcp:execute-action","agentId":"$agent","payload":{"tool":"scroll","params":{"direction":"down"}}}"""
    private fun codeOf(id: String) = socket.sent.firstOrNull { EnvelopeCodec.field(it, "id") == id }?.let { EnvelopeCodec.field(it, "errorCode") }

    @Test
    fun aPhoneThatWasNeverPairedWorksForItsOwnAutopilot() {
        assertNull("no task, no call", client.runLocal(tap()))
        assertFalse("nor a task before voice is on", client.openLocal { _, _ -> })
        assertTrue(begin())
        assertEquals(BridgeClient.LOCAL, client.driver)
        assertTrue(client.runLocal(tap())!!.success)
        assertFalse("one task at a time", client.openLocal { _, _ -> })
        client.closeLocal()
        assertNull(client.runLocal(tap()))
        assertTrue("the next one of the same talk", client.openLocal { _, _ -> })
        client.shutDown()
        assertNull("Kill ends it", client.runLocal(tap()))
        assertFalse(client.holdLocal("fsb-voice"))
    }

    @Test
    fun aTerminalsAgentWaitsWhileVoiceIsOnAndADropIsNotTheAutopilots() {
        client.openAuth("one", "secret")
        opened.single().onOpen(socket)
        assertTrue(begin())
        val events = opened.single()
        events.onMessage(socket, tap("t1", agent = "claude"))
        assertEquals("phone_in_use", codeOf("t1"))
        client.closeLocal()
        events.onMessage(socket, tap("t2", agent = "claude"))
        assertEquals("between two tasks of the talk too", "phone_in_use", codeOf("t2"))
        assertTrue(client.openLocal { id, result -> answers += id to result })
        events.onClosed(socket)
        assertTrue(client.dropped)
        assertFalse("its link is not the socket's", client.linkLost)
        assertTrue("it goes on without a terminal", client.runLocal(tap())!!.success)
        assertTrue(client.lease.held(0))
        client.closeLocal()
        assertTrue(client.linkLost)
        client.releaseLocal()
        assertFalse(client.lease.held(0))
        client.shutDown()
    }

    @Test
    fun aTerminalsAgentThatHasThePhoneKeepsIt() {
        client.openAuth("one", "secret")
        opened.single().onOpen(socket)
        opened.single().onMessage(socket, tap("t1", agent = "claude"))
        assertFalse(begin())
        assertNull(client.runLocal(tap()))
        client.shutDown()
    }

    @Test
    fun aCallTheOwnerDecidedAboutIsAnsweredToTheTaskAndNotToTheTerminal() {
        client.openAuth("one", "secret")
        opened.single().onOpen(socket)
        assertTrue(begin())
        client.onConfirmation = {}
        client.actionHandler = { _, _ -> supervisor.gate.open("scroll"); HandleResult(false, "confirmation_pending") }
        assertTrue(client.runLocal(tap("held"))!!.hold)
        assertTrue(client.sendResult("held", HandleResult(true, null), BridgeClient.LOCAL))
        assertEquals("held", answers.single().first)
        assertTrue(socket.sent.none { "held" in it })
        client.closeLocal()
        assertFalse("nobody waits any more", client.sendResult("held", HandleResult(true, null), BridgeClient.LOCAL))
        client.shutDown()
    }

    @Test
    fun aLockedPhoneOnlyLetsATaskEnd() {
        client.keyguardUp = { true }
        client.perceptionHandler = { HandleResult(true, null) }
        assertTrue(begin())
        assertEquals("locked", client.runLocal(tap())!!.errorCode)
        assertTrue(client.runLocal("""{"id":"e","type":"mcp:task-status","agentId":"fsb-voice","payload":{"tool":"complete_task"}}""")!!.success)
        client.shutDown()
    }
}
