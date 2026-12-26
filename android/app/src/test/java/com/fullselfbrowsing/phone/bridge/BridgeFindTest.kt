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
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

/**
 * Quick task 261226-0b3: a phone paired over Wi-Fi follows its computer to another address. It asks the computer what
 * it is called, asks the network for that name when the saved address stops answering, and saves the address it found
 * only once the computer there has shown the pinned certificate.
 */
class BridgeFindTest {
    private val home = "wss://192.168.1.23:7227"
    private val pin = "q".repeat(43)
    private val name = "Studio-Mac.local"

    private class Sent(private val url: String) : WebSocket {
        val frames = CopyOnWriteArrayList<String>()
        override fun request(): Request = Request.Builder().url(url).build()
        override fun queueSize(): Long = 0
        override fun send(text: String): Boolean {
            frames += text
            return true
        }
        override fun send(bytes: ByteString): Boolean = true
        override fun close(code: Int, reason: String?): Boolean = true
        override fun cancel() = Unit

        fun questions(): List<String> = frames.filter { EnvelopeCodec.field(it, "type") == BridgeClient.LAN_NAME_FRAME }
    }

    private class Opened(val url: String, val pin: String?, val events: SocketEvents, val socket: Sent) {
        fun open() = events.onOpen(socket)
        fun close() = events.onClosed(socket)
        fun say(frame: String) = events.onMessage(socket, frame)
    }

    private class Sockets : DeviceSocket {
        private val opened = CopyOnWriteArrayList<Opened>()

        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
            val socket = Sent(url)
            opened += Opened(url, pin, events, socket)
            return socket
        }

        fun count(): Int = opened.size
        fun at(index: Int): Opened = opened[index]
        fun last(): Opened = opened[opened.size - 1]
    }

    /** The network, as a test says it is. */
    private class Network(var here: String = "10.0.0.5/24", var answers: List<String> = emptyList()) : ComputerFinder {
        val asked = CopyOnWriteArrayList<String>()
        val looked = AtomicInteger()

        override fun networks(): String {
            looked.incrementAndGet()
            return here
        }

        override fun find(name: String): List<String> {
            asked += name
            return answers
        }
    }

    private fun wifiBinding(host: String? = name): File = Files.createTempDirectory("fsb-find").toFile().also {
        val store = TokenStore(it)
        store.write("the-secret", "device-1", Long.MAX_VALUE, home, PairingPayload.LAN, pin)
        if (host != null) assertTrue(store.writeHost(host))
    }

    private fun client(dir: File, sockets: Sockets, network: Network?, clock: (() -> Long)? = null): BridgeClient =
        (if (clock == null) BridgeClient(TokenStore(dir), SafetySupervisor(), sockets)
        else BridgeClient(TokenStore(dir), SafetySupervisor(), sockets, clock)).also {
            it.sessionPurpose = PairingPayload.LAN
            it.finder = network
        }

    private fun nameFrame(value: String) = """{"type":"${BridgeClient.LAN_NAME_FRAME}","payload":{"name":"$value"}}"""

    private fun waitFor(what: String, ms: Long = 6_000, check: () -> Boolean) {
        val deadline = System.nanoTime() + ms * 1_000_000
        while (!check()) {
            assertTrue(what, System.nanoTime() < deadline)
            Thread.sleep(10)
        }
    }

    @Test fun aSignInOverWifiAsksWhatTheComputerIsCalled() {
        val sockets = Sockets()
        val bridge = client(wifiBinding(host = null), sockets, null)
        try {
            bridge.openAuth("device-1", "the-secret")!!
            // Not before the socket opened: the first frame on it is the sign-in.
            assertEquals(0, sockets.at(0).socket.frames.size)
            sockets.at(0).open()
            val questions = sockets.at(0).socket.questions()
            assertEquals(1, questions.size)
            assertEquals("""{"id":"lan-name","type":"device:lan-name","payload":{}}""", questions[0])
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun overTheCableNothingIsAskedAndNoNameIsKept() {
        val dir = Files.createTempDirectory("fsb-find-cable").toFile().also {
            TokenStore(it).write("the-secret", "device-1", Long.MAX_VALUE)
        }
        val sockets = Sockets()
        val network = Network(answers = listOf("10.0.0.7"))
        val bridge = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets).also { it.finder = network }
        bridge.autoReconnect = { false }
        try {
            bridge.openAuth("device-1", "the-secret")!!
            sockets.at(0).open()
            assertEquals(0, sockets.at(0).socket.questions().size)
            sockets.at(0).say(nameFrame(name))
            assertNull(bridge.store.readHost())
            // The owner's Reconnect dials the phone's own loopback, and asks no network.
            sockets.at(0).close()
            assertTrue(bridge.reconnectNow())
            assertEquals(PairingPayload.LOOPBACK, sockets.at(1).url)
            assertEquals(0, network.asked.size)
            assertEquals(0, network.looked.get())
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun theNameIsKeptOnlyWhenItIsOneAndIsAnsweredByNothing() {
        val sockets = Sockets()
        val bridge = client(wifiBinding(host = null), sockets, null)
        var handled = 0
        bridge.phoneToolHandler = { handled++; null }
        bridge.actionHandler = { _, _ -> handled++; HandleResult(false, "not-expected") }
        bridge.perceptionHandler = { handled++; HandleResult(false, "not-expected") }
        try {
            bridge.openAuth("device-1", "the-secret")!!
            val socket = sockets.at(0)
            socket.open()
            for (other in listOf("", "studio", "studio.example.com", "studio mac.local", "a.b.local", "10.0.0.7")) {
                socket.say(nameFrame(other))
                assertNull(other, bridge.store.readHost())
            }
            socket.say("""{"type":"device:lan-name","payload":{}}""")
            socket.say("""{"type":"device:lan-name","payload":{"name":7}}""")
            assertNull(bridge.store.readHost())
            socket.say(nameFrame(name))
            assertEquals(name, bridge.store.readHost())
            // A later one replaces it: the computer was renamed.
            socket.say(nameFrame("Other-Mac.local"))
            assertEquals("Other-Mac.local", bridge.store.readHost())
            // The frame is the bridge's own. No handler saw it, and nothing was sent back but the one question.
            assertEquals(0, handled)
            assertEquals(1, socket.socket.frames.size)
            assertEquals(home, bridge.store.readDial())
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun aNameFromASocketThatIsNotTheConnectionIsNotKept() {
        val sockets = Sockets()
        val bridge = client(wifiBinding(host = null), sockets, null)
        bridge.autoReconnect = { false }
        try {
            bridge.openAuth("device-1", "the-secret")!!
            sockets.at(0).open()
            sockets.at(0).close()
            sockets.at(0).say(nameFrame(name))
            assertNull(bridge.store.readHost())
            // The socket that replaced it, before it opened and after.
            assertTrue(bridge.reconnectNow())
            sockets.at(0).say(nameFrame(name))
            assertNull(bridge.store.readHost())
            sockets.at(1).open()
            sockets.at(1).say(nameFrame(name))
            assertEquals(name, bridge.store.readHost())
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun aPairingSocketKeepsNoName() {
        val dir = Files.createTempDirectory("fsb-find-pair").toFile()
        val sockets = Sockets()
        val bridge = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets).also {
            it.pendingDial = home
            it.sessionPurpose = PairingPayload.LAN
            it.pendingFingerprint = pin
        }
        try {
            bridge.openPair("the-code")!!
            sockets.at(0).open()
            assertEquals(0, sockets.at(0).socket.questions().size)
            sockets.at(0).say(nameFrame(name))
            assertNull(bridge.store.readHost())
            assertFalse(File(dir, "fsb-device-session").exists())
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun theOwnersReconnectAsksTheNetworkAndDialsWhereTheComputerAnswered() {
        val dir = wifiBinding()
        val sockets = Sockets()
        val network = Network(answers = listOf("10.0.0.7"))
        val bridge = client(dir, sockets, network)
        var moved = 0
        bridge.onDialMoved = { moved++ }
        // Reconnect automatically is off, and the owner asked.
        bridge.autoReconnect = { false }
        try {
            assertTrue(bridge.reconnectNow())
            assertEquals(listOf(name), network.asked.toList())
            assertEquals(1, sockets.count())
            assertEquals("wss://10.0.0.7:7227", sockets.at(0).url)
            // The same certificate is asked for at the new address.
            assertEquals(pin, sockets.at(0).pin)
            // Nothing is saved for an address that has not answered yet.
            assertEquals(home, bridge.store.readDial())
            assertEquals(0, moved)
            sockets.at(0).open()
            assertEquals("wss://10.0.0.7:7227", bridge.store.readDial())
            assertEquals(1, moved)
            assertEquals(name, bridge.store.readHost())
            assertEquals("the-secret", bridge.store.readSecret())
            assertEquals(pin, bridge.store.readFingerprint())
            // From now on that is the saved address: found there again, it is not "another" one.
            sockets.at(0).close()
            assertTrue(bridge.reconnectNow())
            assertEquals("wss://10.0.0.7:7227", sockets.at(1).url)
            sockets.at(1).open()
            assertEquals(1, moved)
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun anAddressThatDoesNotAnswerIsNeverSaved() {
        val sockets = Sockets()
        val network = Network(answers = listOf("10.0.0.7"))
        val bridge = client(wifiBinding(), sockets, network)
        var moved = 0
        bridge.onDialMoved = { moved++ }
        bridge.autoReconnect = { false }
        try {
            assertTrue(bridge.reconnectNow())
            assertEquals("wss://10.0.0.7:7227", sockets.at(0).url)
            // Nobody there, or another certificate: the socket closes without ever opening.
            sockets.at(0).close()
            assertEquals(home, bridge.store.readDial())
            assertEquals(0, moved)
            // With nothing found the next time, the saved address is dialled as it always was.
            network.answers = emptyList()
            assertTrue(bridge.reconnectNow())
            assertEquals(home, sockets.at(1).url)
            assertEquals(pin, sockets.at(1).pin)
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun onlyAPrivateAddressOtherThanTheSavedOneIsDialledInItsPlace() {
        val sockets = Sockets()
        val network = Network()
        val bridge = client(wifiBinding(), sockets, network)
        var moved = 0
        bridge.onDialMoved = { moved++ }
        bridge.autoReconnect = { false }
        try {
            val answers = listOf(
                // Nothing answered.
                emptyList(),
                // The computer is where it was.
                listOf("192.168.1.23"),
                listOf("10.0.0.7", "192.168.1.23"),
                // Not an address a home or office network hands out, and not an address at all.
                listOf("8.8.8.8"),
                listOf("studio.example.com", "10.0.0.7:1", "", "256.1.1.1"),
            )
            for ((index, answer) in answers.withIndex()) {
                network.answers = answer
                assertTrue(bridge.reconnectNow())
                assertEquals(answer.toString(), home, sockets.at(index).url)
                sockets.at(index).open()
                sockets.at(index).close()
            }
            assertEquals(answers.size, network.asked.size)
            assertEquals(home, bridge.store.readDial())
            assertEquals(0, moved)
            // The first usable one of several.
            network.answers = listOf("8.8.8.8", "10.0.0.7", "10.0.0.8")
            assertTrue(bridge.reconnectNow())
            assertEquals("wss://10.0.0.7:7227", sockets.last().url)
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun withoutANameOrOnNoLocalNetworkNothingIsAsked() {
        val sockets = Sockets()
        val network = Network(answers = listOf("10.0.0.7"))
        // The computer runs a server from before this, which never says its name.
        val unnamed = client(wifiBinding(host = null), sockets, network)
        unnamed.autoReconnect = { false }
        try {
            assertTrue(unnamed.reconnectNow())
            assertEquals(home, sockets.at(0).url)
            assertEquals(0, network.asked.size)
        } finally {
            unnamed.shutDown()
        }
        // Mobile data only.
        network.here = ""
        val away = client(wifiBinding(), sockets, network)
        away.autoReconnect = { false }
        try {
            assertTrue(away.reconnectNow())
            assertEquals(home, sockets.at(1).url)
            assertEquals(0, network.asked.size)
        } finally {
            away.shutDown()
        }
    }

    @Test fun aLiveConnectionIsNeitherDialledAgainNorAskedAbout() {
        val sockets = Sockets()
        val network = Network(answers = listOf("10.0.0.7"))
        val bridge = client(wifiBinding(), sockets, network)
        try {
            bridge.openAuth("device-1", "the-secret")!!
            sockets.at(0).open()
            assertFalse(bridge.reconnectNow())
            assertEquals(1, sockets.count())
            assertEquals(0, network.asked.size)
        } finally {
            bridge.shutDown()
        }
        // After a stop nothing is asked either.
        assertFalse(bridge.reconnectNow())
        assertEquals(0, network.asked.size)
    }

    @Test fun theRetryAfterADropAsksTheNetworkFirst() {
        val sockets = Sockets()
        val network = Network(answers = listOf("10.0.0.7"))
        val bridge = client(wifiBinding(), sockets, network)
        var moved = 0
        bridge.onDialMoved = { moved++ }
        try {
            bridge.openAuth("device-1", "the-secret")!!
            // The first dial goes to the saved address, unasked.
            assertEquals(home, sockets.at(0).url)
            assertEquals(0, network.asked.size)
            sockets.at(0).close()
            assertTrue(bridge.reconnectScheduled)
            waitFor("the retry dials") { sockets.count() == 2 }
            assertEquals(listOf(name), network.asked.toList())
            assertEquals("wss://10.0.0.7:7227", sockets.at(1).url)
            sockets.at(1).open()
            assertEquals("wss://10.0.0.7:7227", bridge.store.readDial())
            assertEquals(1, moved)
        } finally {
            bridge.shutDown()
        }
    }

    /**
     * The computer's system answers for its name as soon as the computer is on the network. The server listens only
     * once an agent is started there, which can be minutes later, and by then the three questions may be over.
     */
    @Test fun whatTheNetworkSaidIsTriedAgainBetweenTwoQuestions() {
        val now = AtomicLong(1_000)
        val sockets = Sockets()
        val network = Network(answers = listOf("10.0.0.7"))
        val bridge = client(wifiBinding(), sockets, network, now::get)
        val found = "wss://10.0.0.7:7227"
        try {
            // Asked at once, and the answer is tried.
            assertEquals(found, bridge.lookForComputer(asked = false))
            assertEquals(1, network.asked.size)
            // Nobody listens there yet. Every two seconds the phone dials: the address it knows, then the one it was
            // told, in turn, and the network is not asked again.
            val dials = (1..20).map {
                now.addAndGet(2_000)
                bridge.lookForComputer(asked = false)
            }
            assertEquals((1..20).map { if (it % 2 == 1) null else found }, dials)
            assertEquals(1, network.asked.size)
            // The second question is lost on the way. What the first one said still stands.
            network.answers = emptyList()
            now.addAndGet(20_000)
            assertNull(bridge.lookForComputer(asked = false))
            assertEquals(2, network.asked.size)
            now.addAndGet(2_000)
            assertNull(bridge.lookForComputer(asked = false))
            now.addAndGet(2_000)
            assertEquals(found, bridge.lookForComputer(asked = false))
            assertEquals(2, network.asked.size)
            // Nothing was saved for an address that never answered.
            assertEquals(home, bridge.store.readDial())
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun whatTheNetworkSaidIsForgottenOnAnotherNetworkAndOnceTheComputerIsReached() {
        val now = AtomicLong(1_000)
        val sockets = Sockets()
        val network = Network(answers = listOf("10.0.0.7"))
        val bridge = client(wifiBinding(), sockets, network, now::get)
        val found = "wss://10.0.0.7:7227"
        try {
            assertEquals(found, bridge.lookForComputer(asked = false))
            // The phone left that network: an address from there is not dialled on the next one.
            network.here = "172.20.10.2/28"
            network.answers = emptyList()
            assertNull(bridge.lookForComputer(asked = false))
            assertEquals(2, network.asked.size)
            repeat(6) {
                now.addAndGet(2_000)
                assertNull(bridge.lookForComputer(asked = false))
            }
            // Back where it was, it asks again and does not go by what it heard before it left.
            network.here = "10.0.0.5/24"
            assertNull(bridge.lookForComputer(asked = false))
            assertEquals(3, network.asked.size)
            repeat(6) {
                now.addAndGet(2_000)
                assertNull(bridge.lookForComputer(asked = false))
            }
            // An answer that says the computer is where it always was leaves nothing to try in its place.
            now.addAndGet(60_000)
            network.answers = listOf("10.0.0.7")
            assertEquals(found, bridge.lookForComputer(asked = false))
            now.addAndGet(120_000)
            network.answers = listOf("192.168.1.23")
            assertNull(bridge.lookForComputer(asked = false))
            repeat(6) {
                now.addAndGet(2_000)
                assertNull(bridge.lookForComputer(asked = false))
            }
            // The computer is reached at the found address: that is the saved one now, and nothing else is tried.
            network.answers = listOf("10.0.0.7")
            bridge.autoReconnect = { false }
            assertTrue(bridge.reconnectNow())
            assertEquals(found, sockets.last().url)
            sockets.last().open()
            assertEquals(found, bridge.store.readDial())
            bridge.autoReconnect = { true }
            network.answers = emptyList()
            val asked = network.asked.size
            assertNull(bridge.lookForComputer(asked = false))
            assertEquals(asked + 1, network.asked.size)
            repeat(6) {
                now.addAndGet(2_000)
                assertNull(bridge.lookForComputer(asked = false))
            }
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun withReconnectAutomaticallyOffNothingTheNetworkSaidIsTried() {
        val now = AtomicLong(1_000)
        val network = Network(answers = listOf("10.0.0.7"))
        val bridge = client(wifiBinding(), Sockets(), network, now::get)
        var automatic = true
        bridge.autoReconnect = { automatic }
        try {
            assertEquals("wss://10.0.0.7:7227", bridge.lookForComputer(asked = false))
            automatic = false
            repeat(6) {
                now.addAndGet(2_000)
                assertNull(bridge.lookForComputer(asked = false))
            }
            assertEquals(1, network.asked.size)
            assertEquals(1, network.looked.get())
        } finally {
            bridge.shutDown()
        }
    }

    @Test fun withReconnectAutomaticallyOffARetryThatWaitedAsksNothing() {
        val sockets = Sockets()
        val network = Network(answers = listOf("10.0.0.7"))
        val bridge = client(wifiBinding(), sockets, network)
        var automatic = true
        var skipped = 0
        bridge.autoReconnect = { automatic }
        bridge.onReconnectSkipped = { skipped++ }
        try {
            bridge.openAuth("device-1", "the-secret")!!
            sockets.at(0).close()
            assertTrue(bridge.reconnectScheduled)
            // Turned off while the retry waits. The service cancels it; here it runs, and still asks nothing.
            automatic = false
            waitFor("the retry is skipped") { skipped > 0 }
            assertEquals(0, network.asked.size)
            assertEquals(0, network.looked.get())
            assertEquals(1, sockets.count())
        } finally {
            bridge.shutDown()
        }
    }

    /**
     * The two ends agree on the frame and on what a name is, and the computer says its name only to a phone that came
     * over Wi-Fi.
     */
    @Test fun theServerSaysTheSameFrameAndTheSameKindOfName() {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val server = File(root, "mcp/src/phone/lan-name.ts").readText()
        assertTrue(server.contains("export const LAN_NAME_FRAME = '${BridgeClient.LAN_NAME_FRAME}';"))
        val label = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
        assertTrue(server.contains("const LABEL = /^$label$/;"))
        val phone = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt").readText()
        assertTrue(phone.contains("""Regex("$label\\.local")"""))
        val bridge = File(root, "mcp/src/bridge.ts").readText()
        assertTrue(bridge.contains("if (from?.kind === 'android' && from.deviceId && from.link === 'wifi') this._sayLanName(ws);"))
        assertTrue(bridge.contains("ws.send(JSON.stringify({ type: LAN_NAME_FRAME, payload: { name } }));"))
    }
}
