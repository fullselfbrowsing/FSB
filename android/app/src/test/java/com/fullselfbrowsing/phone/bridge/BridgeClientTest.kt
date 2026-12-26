package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.act.ActionExecutor
import com.fullselfbrowsing.phone.act.AdaptedSink
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.indicator.KillSwitch
import com.fullselfbrowsing.phone.record.SessionGrace
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import okhttp3.Request
import okhttp3.WebSocket
import okio.ByteString
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

/** The hub's answer to a phone's `mcp:ping`: no id, as `_handlePhoneMessage` sends it. */
private const val PONG = """{"type":"mcp:pong","ts":1}"""

class BridgeClientTest {
    @Test
    fun qrShapesAreSingleUseLoopbackAndSixtySeconds() {
        val now = 1_700_000_000_000L
        val good = qr(now + 30_000L, "ws://127.0.0.1:7225", "fsb-device-pair")
        val parsed = PairingPayload.parse(good, now)
        assertTrue(parsed.ok)
        assertEquals("fsb-device-pair", parsed.purpose)
        assertTrue(PairingPayload.consume(parsed.token))
        assertFalse(PairingPayload.consume(parsed.token))
        assertFalse(PairingPayload.parse(qr(now - 1L, "ws://127.0.0.1:7225", "fsb-device-pair"), now).ok)
        assertFalse(PairingPayload.parse(qr(now + 1_000L, "ws://192.168.1.8:7225", "fsb-device-pair"), now).ok)
        assertFalse(PairingPayload.parse(qr(now + 1_000L, "ws://127.0.0.1:7225", "adb-pair"), now).ok)
        assertTrue(PairingPayload.parse(qr(now + 1_000L, "ws://localhost:7225", "fsb-device-pair"), now).ok)
        // There is no remote phone: a relay code does not parse, whatever it names.
        assertFalse(PairingPayload.parse(qr(now + 1_000L, "wss://fsb-server.fly.dev/device", "fsb-device-relay", "agent.example"), now).ok)
        assertFalse(PairingPayload.parse(qr(now + 1_000L, "ws://fsb-server.fly.dev/device", "fsb-device-relay"), now).ok)
        assertFalse(PairingPayload.parse(qr(now + 1_000L, "wss://fsb-server.fly.dev/device", "fsb-device-pair"), now).ok)
        assertFalse(PairingPayload.parse(qr(now + 1_000L, "ws://127.0.0.1:7225", "fsb-device-relay"), now).ok)
        assertFalse(PairingPayload.parse(qr(now + 1_000L, "ws://127.0.0.1:3847/device", "fsb-device-relay"), now).ok)
    }

    @Test
    fun pendingConsentIsDiscardedAfterExpiration() {
        val dir = Files.createTempDirectory("fsb-expired-pair").toFile()
        PendingPair.save(dir, "token-2", PairingPayload.LOOPBACK, PairingPayload.PURPOSE, exp = 100)
        assertEquals(null, PendingPair.take(dir, now = 101))
        assertEquals(null, PendingPair.take(dir, now = 99))
    }

    @Test
    fun freshPairingUsesTheReviewedDialEvenWithAnOlderBinding() {
        val dir = Files.createTempDirectory("fsb-repair").toFile()
        val store = TokenStore(dir)
        store.write("previous-secret", "previous-device", 9_000L, PairingPayload.LOOPBACK, PairingPayload.PURPOSE)
        val dials = mutableListOf<String>()
        val listeners = mutableListOf<SocketEvents>()
        val fake = object : DeviceSocket {
            override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
                dials.add(url)
                listeners.add(events)
                return TestSocket(url)
            }
        }
        val client = BridgeClient(store, SafetySupervisor(), fake)
        client.pendingDial = wifiDial
        client.sessionPurpose = PairingPayload.LAN
        client.pendingFingerprint = wifiPin
        try {
            val pairing = client.openPair("fresh-token")!!
            listeners.single().onMessage(
                pairing,
                """{"id":"pair","type":"device:paired","payload":{"deviceId":"new-device","secret":"new-secret","expiresAt":90000}}""",
            )
            assertEquals(listOf(wifiDial, wifiDial), dials)
            assertEquals(wifiDial, store.readDial())
            assertEquals(PairingPayload.LAN, store.readPurpose())
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun pairAndAuthFramesStayOnTheEnvelope() {
        val pair = BridgeClient.pairFrame("one-time")
        assertEquals("device:pair", pair.type)
        assertFalse(pair.originPresent)
        assertFalse(pair.json.contains("secret"))
        val auth = BridgeClient.authFrame("device-1", "stored-secret")
        assertEquals("fsb-device://device-1", auth.origin)
        assertFalse(auth.json.contains("\"device\""))
        // Without a name the frame is the one every server so far has been sent.
        val plain = """{"id":"auth","type":"device:auth","payload":{"secret":"stored-secret","origin":"fsb-device://device-1"}}"""
        assertEquals(plain, auth.json)
        assertEquals(plain, BridgeClient.authFrame("device-1", "stored-secret", "").json)
        val name = "Zoë's \"big\" \\ phone 📱"
        val named = JSONObject(BridgeClient.authFrame("device-1", "stored-secret", name).json).getJSONObject("payload")
        assertEquals(setOf("secret", "origin", "name"), named.keys().asSequence().toSet())
        assertEquals(name, named.getString("name"))
        assertEquals("stored-secret", named.getString("secret"))
        assertEquals(25_000L, BridgeClient.PING_MS)
        assertEquals(2_000L, BridgeClient.FAST_PING_MS)
    }

    @Test
    fun reconnectDropsTheLastActionAndRevokeFailsAuth() {
        val dir = Files.createTempDirectory("fsb-bridge").toFile()
        val store = TokenStore(dir)
        store.write(secret = "stored-secret", deviceId = "device-1", expiresAt = 9_000L)
        val client = BridgeClient(store, SafetySupervisor())
        client.noteAction("action-9")
        val replay = client.reconnectPlan()
        assertFalse(replay.any { it.contains("action-9") })
        assertEquals(listOf(2_000L, 4_000L, 8_000L, 16_000L, 30_000L), client.backoffMs)
        KillSwitch.revoke(dir) {}
        assertFalse(File(dir, "fsb-device-session").readText().contains("secret="))
        assertFalse(client.reconnectAuth().ok)
        assertFalse(File(dir, "other-session").exists())
    }

    @Test
    fun actionHitsSupervisorBeforeSuccessAndTaskStatusIsNotAbsent() {
        val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-b2").toFile()), SafetySupervisor())
        val action = client.handle("""{"id":"a1","type":"mcp:execute-action","payload":{"tool":"click","confirmed":true}}""")
        assertTrue(client.supervisorSawActionBeforeResult)
        assertFalse(action.success)
        val complete = client.handle("""{"id":"t1","type":"mcp:task-status","payload":{"tool":"complete_task"}}""")
        assertNotEquals("TOOL_ABSENT", complete.errorCode)
        val missing = client.handle("""{"id":"t2","type":"mcp:execute-action","payload":{"tool":"get_task_status"}}""")
        assertEquals("TOOL_ABSENT", missing.errorCode)
        val run = client.handle("""{"id":"t3","type":"mcp:execute-action","payload":{"tool":"run_task"}}""")
        assertEquals("TOOL_ABSENT", run.errorCode)
        // There is no task runner on the phone, however it was paired. A session an earlier
        // build opened with the relay gets no placeholder handle either.
        for (purpose in listOf(PairingPayload.PURPOSE, PairingPayload.LAN, "fsb-device-relay")) {
            val paired = BridgeClient(TokenStore(Files.createTempDirectory("fsb-no-runner").toFile()), SafetySupervisor())
            var gestured = false
            paired.actionHandler = { _, _ ->
                gestured = true
                HandleResult(success = true, errorCode = null)
            }
            paired.sessionPurpose = purpose
            for (tool in listOf("run_task", "stop_task", "get_task_status")) {
                val refused = paired.handle("""{"id":"r1","type":"mcp:execute-action","payload":{"tool":"$tool","handle":"task-1"}}""")
                assertEquals("$purpose $tool", "TOOL_ABSENT", refused.errorCode)
            }
            val started = paired.handle("""{"id":"r2","type":"mcp:start-task","payload":{"handle":"task-1"}}""")
            assertFalse(purpose, started.success)
            assertFalse(purpose, started.payload.containsKey("handle"))
            assertFalse(purpose, gestured)
        }
        for (type in listOf("mcp:read-page", "mcp:get-dom", "mcp:get-tabs", "mcp:capture-screenshot")) {
            val result = client.handle("""{"id":"r","type":"$type","payload":{}}""")
            assertNotEquals("TOOL_ABSENT", result.errorCode)
        }
    }

    @Test
    fun anAllowedActionUsesTheInstalledHandler() {
        val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-b3").toFile()), SafetySupervisor())
        client.actionHandler = { _, _ ->
            HandleResult(success = true, errorCode = null, payload = mapOf("tool" to "scroll"))
        }
        val result = client.handle("""{"id":"a2","type":"mcp:execute-action","payload":{"tool":"scroll","params":{"direction":"down"}}}""")
        assertTrue(result.success)
        assertNotEquals("not-ready", result.errorCode)
    }

    @Test
    fun executorSideConfirmationIsPresentedOnce() {
        val supervisor = SafetySupervisor()
        val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-gate").toFile()), supervisor)
        var shown = 0
        client.onConfirmation = { shown++ }
        client.actionHandler = { _, _ ->
            supervisor.gate.open("cdpClickAt")
            HandleResult(false, "confirmation_pending")
        }
        val raw = """{"id":"native-gate","type":"mcp:execute-action","payload":{"tool":"cdpClickAt"}}"""
        assertTrue(client.handle(raw).hold)
        assertFalse(client.handle(raw).hold)
        assertEquals(1, shown)
    }

    @Test fun replayArgumentsDecodeAndroidEscapedSlashes() {
        val frame = """{"type":"mcp:execute-action","payload":{"tool":"navigate","params":{"url":"app:\/\/com.example.notes"}}}"""
        assertEquals("app://com.example.notes", EnvelopeCodec.field(frame, "url"))
    }

    @Test fun replacementEndsPreviousSessionExactlyOnceAndInvalidatesItsApprovals() {
        val listeners = mutableListOf<SocketEvents>()
        val sockets = object : DeviceSocket {
            override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
                listeners += events
                return TestSocket(url)
            }
        }
        val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-session").toFile()), SafetySupervisor(), sockets)
        var cleanups = 0
        client.onDisconnected = { cleanups++ }
        try {
            val old = client.openAuth("one", "secret")!!
            val generation = client.connectionGeneration
            client.openPair("next")
            listeners.first().onClosed(old)
            assertEquals(1, cleanups)
            assertFalse(client.withSession(generation) { true } == true)
            assertEquals(true, client.withSession(client.connectionGeneration) { true })
        } finally {
            client.shutDown()
        }
    }

    @Test fun disconnectDuringScreenReadPreventsDispatchAfterReconnect() {
        lateinit var listener: SocketEvents
        val sockets = object : DeviceSocket {
            override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
                listener = events
                return TestSocket(url)
            }
        }
        val supervisor = SafetySupervisor()
        val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-dispatch").toFile()), supervisor, sockets)
        val reading = CountDownLatch(1)
        val resume = CountDownLatch(1)
        val sink = AdaptedSink()
        val executor = ActionExecutor(supervisor, sink, RefTable(), OverlayBadge(), 33, tree = {
            reading.countDown()
            check(resume.await(5, TimeUnit.SECONDS))
            "screen"
        })
        client.actionHandler = { raw, generation ->
            val result = executor.execute(raw) { operation -> client.withSession(generation, operation) }
            HandleResult(result.success, result.errorCode)
        }
        val workers = Executors.newFixedThreadPool(2)
        try {
            val socket = client.openAuth("first", "secret")!!
            val first = listener
            val frame = """{"id":"tap","type":"mcp:execute-action","payload":{"tool":"cdpClickAt","params":{"x":12,"y":18}}}"""
            val action = workers.submit { first.onMessage(socket, frame) }
            assertTrue(reading.await(2, TimeUnit.SECONDS))
            workers.submit {
                first.onClosed(socket)
                client.openAuth("second", "secret")
            }.get(2, TimeUnit.SECONDS)
            resume.countDown()
            action.get(2, TimeUnit.SECONDS)
            assertEquals(0, sink.strokes)
        } finally {
            resume.countDown()
            workers.shutdownNow()
            client.shutDown()
        }
    }

    private class Opened(val url: String, val pin: String?, val events: SocketEvents, val socket: WebSocket)

    private class RecordingSockets : DeviceSocket {
        val opened = mutableListOf<Opened>()

        @Synchronized
        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
            val socket = TestSocket(url)
            opened += Opened(url, pin, events, socket)
            return socket
        }

        @Synchronized
        fun count(): Int = opened.size

        @Synchronized
        fun at(index: Int): Opened = opened[index]
    }

    /** A socket that records every text sent, calls [onSend] before it returns, and returns [accepts]. */
    private class PingSocket(private val url: String) : WebSocket {
        val sent = CopyOnWriteArrayList<String>()
        @Volatile var accepts = true
        @Volatile var onSend: (String) -> Unit = {}
        override fun request(): Request = Request.Builder().url(url).build()
        override fun queueSize(): Long = 0
        override fun send(text: String): Boolean {
            sent += text
            onSend(text)
            return accepts
        }
        override fun send(bytes: ByteString): Boolean = accepts
        override fun close(code: Int, reason: String?): Boolean = true
        override fun cancel() = Unit

        /** The `mcp:ping` frames this socket was given, sent or refused. */
        fun pings(): Int = sent.count { EnvelopeCodec.field(it, "type") == "mcp:ping" }
    }

    private class PingOpened(val events: SocketEvents, val socket: PingSocket)

    /** Every socket the client opened, each kept with its events so a test can open it, answer it and close it. */
    private class PingSockets : DeviceSocket {
        private val opened = mutableListOf<PingOpened>()

        @Synchronized
        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
            val socket = PingSocket(url)
            opened += PingOpened(events, socket)
            return socket
        }

        @Synchronized
        fun count(): Int = opened.size

        @Synchronized
        fun at(index: Int): PingOpened = opened[index]
    }

    private val wifiDial = "wss://192.168.1.23:7227"
    private val wifiPin = "q".repeat(43)
    private val pairedFrame =
        """{"id":"pair","type":"device:paired","payload":{"deviceId":"wifi-device","secret":"wifi-secret","expiresAt":${Long.MAX_VALUE}}}"""

    private fun wifiClient(sockets: DeviceSocket, dir: File = Files.createTempDirectory("fsb-wifi").toFile()): BridgeClient {
        return BridgeClient(TokenStore(dir), SafetySupervisor(), sockets).also {
            it.pendingDial = wifiDial
            it.sessionPurpose = PairingPayload.LAN
            it.pendingFingerprint = wifiPin
        }
    }

    @Test fun aWifiPairPinsTheFingerprintAndKeepsItForEveryLaterSocket() {
        val sockets = RecordingSockets()
        val client = wifiClient(sockets)
        var failed = 0
        client.onPairFailed = { failed++ }
        try {
            val pairing = client.openPair("wifi-token")!!
            assertEquals(wifiDial, sockets.at(0).url)
            assertEquals(wifiPin, sockets.at(0).pin)

            sockets.at(0).events.onMessage(pairing, pairedFrame)
            assertEquals(wifiPin, client.store.readFingerprint())
            assertEquals(wifiDial, client.store.readDial())
            assertEquals(PairingPayload.LAN, client.store.readPurpose())
            // The auth socket that follows device:paired is pinned to the same certificate.
            assertEquals(2, sockets.count())
            assertEquals(wifiDial, sockets.at(1).url)
            assertEquals(wifiPin, sockets.at(1).pin)

            // The pairing socket closing after it was replaced is not a failed pairing.
            sockets.at(0).events.onClosed(pairing)
            assertEquals(0, failed)

            // A later scan must not change the pin an existing binding reconnects with.
            client.pendingFingerprint = "z".repeat(43)
            client.openAuth("wifi-device", "wifi-secret")
            assertEquals(wifiPin, sockets.at(2).pin)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aScheduledReconnectOverWifiIsPinned() {
        val sockets = RecordingSockets()
        val dir = Files.createTempDirectory("fsb-wifi-reconnect").toFile()
        TokenStore(dir).write("wifi-secret", "wifi-device", Long.MAX_VALUE, wifiDial, PairingPayload.LAN, wifiPin)
        val client = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets)
        client.sessionPurpose = PairingPayload.LAN
        try {
            val first = client.openAuth("wifi-device", "wifi-secret")!!
            sockets.at(0).events.onClosed(first)
            val deadline = System.currentTimeMillis() + 6_000L
            while (sockets.count() < 2 && System.currentTimeMillis() < deadline) Thread.sleep(25)
            assertEquals(2, sockets.count())
            assertEquals(wifiDial, sockets.at(1).url)
            assertEquals(wifiPin, sockets.at(1).pin)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aWifiDialWithoutAFingerprintNeverOpensASocket() {
        for (missing in listOf(null, "", " ", "q".repeat(42), "q".repeat(42) + "+")) {
            val sockets = RecordingSockets()
            val client = wifiClient(sockets)
            client.pendingFingerprint = missing
            var failed = 0
            client.onPairFailed = { failed++ }
            try {
                assertEquals(null, client.openPair("wifi-token"))
                assertEquals(0, sockets.count())
                assertEquals(1, failed)
            } finally {
                client.shutDown()
            }
        }

        // A stored Wi-Fi binding that lost its fingerprint is not dialled either.
        val sockets = RecordingSockets()
        val dir = Files.createTempDirectory("fsb-wifi-nopin").toFile()
        TokenStore(dir).write("wifi-secret", "wifi-device", Long.MAX_VALUE, wifiDial, PairingPayload.LAN)
        val client = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets)
        var failed = 0
        client.onPairFailed = { failed++ }
        try {
            assertEquals(null, client.openAuth("wifi-device", "wifi-secret"))
            assertEquals(0, sockets.count())
            assertEquals(0, failed)
        } finally {
            client.shutDown()
        }
    }

    @Test fun theCableIsNeverPinned() {
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-nopin").toFile()), SafetySupervisor(), sockets)
        // A fingerprint left over from an earlier Wi-Fi scan must not reach the cable.
        client.pendingFingerprint = wifiPin
        try {
            val pairing = client.openPair("usb-token")!!
            assertEquals(PairingPayload.LOOPBACK, sockets.at(0).url)
            assertEquals(null, sockets.at(0).pin)
            sockets.at(0).events.onMessage(
                pairing,
                """{"id":"pair","type":"device:paired","payload":{"deviceId":"usb-device","secret":"usb-secret","expiresAt":90000}}""",
            )
            assertEquals(null, client.store.readFingerprint())
            assertEquals(PairingPayload.LOOPBACK, sockets.at(1).url)
            assertEquals(null, sockets.at(1).pin)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aPairingSocketThatClosesBeforePairedFailsExactlyOnce() {
        val sockets = RecordingSockets()
        val client = wifiClient(sockets)
        var failed = 0
        var paired = 0
        client.onPairFailed = { failed++ }
        client.onPaired = { paired++ }
        try {
            val pairing = client.openPair("wifi-token")!!
            // OkHttp reports a closing socket and then a closed one.
            sockets.at(0).events.onClosed(pairing)
            sockets.at(0).events.onClosed(pairing)
            assertEquals(1, failed)
            assertEquals(0, paired)
            assertEquals(null, client.store.readSecret())
            // Nothing is bound, so nothing reconnects.
            Thread.sleep(150)
            assertEquals(1, sockets.count())

            // A fresh scan starts a new attempt, and its own failure is reported once more.
            val again = client.openPair("wifi-token-2")!!
            sockets.at(1).events.onClosed(again)
            assertEquals(2, failed)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aFailedWifiPairResumesTheOlderBindingWithItsOwnPurpose() {
        val sockets = RecordingSockets()
        val dir = Files.createTempDirectory("fsb-wifi-older").toFile()
        TokenStore(dir).write("usb-secret", "usb-device", Long.MAX_VALUE, PairingPayload.LOOPBACK, PairingPayload.PURPOSE)
        val client = wifiClient(sockets, dir)
        try {
            val pairing = client.openPair("wifi-token")!!
            sockets.at(0).events.onClosed(pairing)
            val deadline = System.currentTimeMillis() + 6_000L
            while (sockets.count() < 2 && System.currentTimeMillis() < deadline) Thread.sleep(25)
            assertEquals(2, sockets.count())
            assertEquals(PairingPayload.LOOPBACK, sockets.at(1).url)
            assertEquals(null, sockets.at(1).pin)
            assertEquals(PairingPayload.PURPOSE, client.sessionPurpose)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aSavedRelayBindingIsDeletedAndNeverDialled() {
        val sockets = RecordingSockets()
        val dir = Files.createTempDirectory("fsb-old-relay").toFile()
        // What an earlier build saved after pairing with the relay.
        TokenStore(dir).write("relay-secret", "relay-device", Long.MAX_VALUE, "wss://fsb-server.fly.dev/device", "fsb-device-relay")
        val client = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets)
        try {
            assertEquals(null, client.openAuth("relay-device", "relay-secret"))
            assertEquals(0, sockets.count())
            assertFalse(File(dir, KillSwitch.SESSION_FILE).exists())
            assertFalse(client.reconnectAuth().ok)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aFailedWifiPairDoesNotResumeASavedRelayBinding() {
        val sockets = RecordingSockets()
        val dir = Files.createTempDirectory("fsb-wifi-old-relay").toFile()
        val saved = File(dir, KillSwitch.SESSION_FILE)
        TokenStore(dir).write("relay-secret", "relay-device", Long.MAX_VALUE, "wss://fsb-server.fly.dev/device", "fsb-device-relay")
        val client = wifiClient(sockets, dir)
        try {
            val pairing = client.openPair("wifi-token")!!
            sockets.at(0).events.onClosed(pairing)
            // The resume that follows finds the relay binding, deletes it and dials nothing.
            val deadline = System.currentTimeMillis() + 6_000L
            while (saved.exists() && System.currentTimeMillis() < deadline) Thread.sleep(25)
            assertFalse(saved.exists())
            assertEquals(1, sockets.count())
        } finally {
            client.shutDown()
        }
    }

    @Test fun onlyABindingThisBuildWouldNotDialIsForgotten() {
        val store = TokenStore(Files.createTempDirectory("fsb-forget").toFile())
        assertFalse(store.forgetDisallowed())
        store.write("usb-secret", "usb-device", Long.MAX_VALUE)
        assertFalse(store.forgetDisallowed())
        assertEquals("usb-secret", store.readSecret())
        store.write("wifi-secret", "wifi-device", Long.MAX_VALUE, wifiDial, PairingPayload.LAN, wifiPin)
        assertFalse(store.forgetDisallowed())
        assertEquals("wifi-secret", store.readSecret())
        // A cable binding cannot carry an internet address, and a Wi-Fi one cannot carry the hub's.
        store.write("odd-secret", "odd-device", Long.MAX_VALUE, "wss://fsb-server.fly.dev/device", PairingPayload.PURPOSE)
        assertTrue(store.forgetDisallowed())
        assertEquals(null, store.readSecret())
        store.write("odd-secret", "odd-device", Long.MAX_VALUE, PairingPayload.LOOPBACK, PairingPayload.LAN, wifiPin)
        assertTrue(store.forgetDisallowed())
        assertEquals(null, store.readDeviceId())
    }

    @Test fun aBindingThatKeepsFailingToReconnectReportsAStallOnce() {
        val sockets = RecordingSockets()
        val dir = Files.createTempDirectory("fsb-wifi-stall").toFile()
        TokenStore(dir).write("wifi-secret", "wifi-device", Long.MAX_VALUE, wifiDial, PairingPayload.LAN, wifiPin)
        val client = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets)
        var stalled = 0
        var opened = 0
        client.onReconnectStalled = { stalled++ }
        client.onAuthSocketOpened = { opened++ }
        try {
            // Each socket closes without opening. The client is told on the fifth close in a row.
            var socket = client.openAuth("wifi-device", "wifi-secret")!!
            for (attempt in 1..BridgeClient.STALLED_AFTER + 1) {
                sockets.at(sockets.count() - 1).events.onClosed(socket)
                assertEquals(if (attempt >= BridgeClient.STALLED_AFTER) 1 else 0, stalled)
                socket = client.openAuth("wifi-device", "wifi-secret")!!
            }
            // A socket that opens clears the count, so the next drop is not a stall.
            sockets.at(sockets.count() - 1).events.onOpen(socket)
            assertEquals(1, opened)
            sockets.at(sockets.count() - 1).events.onClosed(socket)
            assertEquals(1, stalled)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aReconnectTheOwnerAsksForIsCountedFromTheStart() {
        // Quick task 261225-x79: a phone long away, over the cable, is told once. The owner's own dial starts the count
        // over, so the phone does not say "Reconnecting" for good after it.
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-stall-again")), SafetySupervisor(), sockets)
        var stalled = 0
        client.onReconnectStalled = { stalled++ }
        fun fail() = sockets.at(sockets.count() - 1).let { it.events.onClosed(it.socket) }
        try {
            repeat(BridgeClient.STALLED_AFTER + 2) {
                client.openAuth("device-1", "stored-secret")
                fail()
            }
            assertEquals(1, stalled)
            assertTrue(client.reconnectNow())
            for (attempt in 1..BridgeClient.STALLED_AFTER + 1) {
                fail()
                assertEquals(if (attempt >= BridgeClient.STALLED_AFTER) 2 else 1, stalled)
                client.openAuth("device-1", "stored-secret")
            }
        } finally {
            client.shutDown()
        }
    }

    // Quick task 261216-hhy: Reconnect automatically, the Reconnect button and Unpair.

    private fun loopbackBinding(name: String): File =
        Files.createTempDirectory(name).toFile().also { TokenStore(it).write("stored-secret", "device-1", Long.MAX_VALUE) }

    @Test fun withReconnectOffADropIsNotRetriedAndTheOwnerIsToldOnce() {
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-no-retry")), SafetySupervisor(), sockets)
        var skipped = 0
        var stalled = 0
        client.autoReconnect = { false }
        client.onReconnectSkipped = { skipped++ }
        client.onReconnectStalled = { stalled++ }
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onOpen(socket)
            sockets.at(0).events.onClosed(socket)
            assertFalse(client.reconnectScheduled)
            assertEquals(1, skipped)
            assertTrue(client.dropped)
            assertFalse(client.isShutDown)
            assertEquals(1, sockets.count())
            // A skipped retry is not a failed one: however many drops, there is no stall.
            repeat(BridgeClient.STALLED_AFTER + 1) {
                val again = client.openAuth("device-1", "stored-secret")!!
                sockets.at(sockets.count() - 1).events.onClosed(again)
            }
            assertEquals(0, stalled)
            assertEquals(BridgeClient.STALLED_AFTER + 2, skipped)
            assertFalse(client.reconnectScheduled)
        } finally {
            client.shutDown()
        }
    }

    @Test fun withTheDefaultADropSchedulesARetry() {
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-retry")), SafetySupervisor(), sockets)
        var skipped = 0
        client.onReconnectSkipped = { skipped++ }
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onClosed(socket)
            assertTrue(client.reconnectScheduled)
            assertEquals(0, skipped)
        } finally {
            client.shutDown()
        }
        assertFalse(client.reconnectScheduled)
    }

    @Test fun turningReconnectOffCancelsARetryAlreadyQueued() {
        // Review A-IN-05: a retry scheduled before the switch went off does not dial, and the owner is told at once.
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-cancel-retry")), SafetySupervisor(), sockets)
        var on = true
        var skipped = 0
        client.autoReconnect = { on }
        client.onReconnectSkipped = { skipped++ }
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onOpen(socket)
            sockets.at(0).events.onClosed(socket)
            assertTrue(client.reconnectScheduled)
            on = false
            client.cancelRetry()
            assertFalse(client.reconnectScheduled)
            assertEquals(1, skipped)
            // Nothing queued any more: a second call tells no one again.
            client.cancelRetry()
            assertEquals(1, skipped)
            assertEquals(1, sockets.count())
            assertFalse(client.isShutDown)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aRetryWhoseTimeComesAfterTheSwitchWentOffDoesNotDial() {
        // The same, when the retry was already on its way: it reads the switch again before it dials.
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-late-retry")), SafetySupervisor(), sockets)
        val on = java.util.concurrent.atomic.AtomicBoolean(true)
        val skipped = java.util.concurrent.atomic.AtomicInteger()
        client.autoReconnect = { on.get() }
        client.onReconnectSkipped = { skipped.incrementAndGet() }
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onClosed(socket)
            assertTrue(client.reconnectScheduled)
            on.set(false)
            val deadline = System.currentTimeMillis() + 6_000L
            while (skipped.get() == 0 && System.currentTimeMillis() < deadline) Thread.sleep(25)
            assertEquals(1, skipped.get())
            assertEquals(1, sockets.count())
        } finally {
            client.shutDown()
        }
    }

    @Test fun aLiveSocketIsLeftAloneWhenTheSwitchGoesOff() {
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-live-off")), SafetySupervisor(), sockets)
        var skipped = 0
        client.onReconnectSkipped = { skipped++ }
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onOpen(socket)
            client.autoReconnect = { false }
            client.cancelRetry()
            assertEquals(0, skipped)
            assertFalse(client.dropped)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aFailedPairingWithReconnectOffHasNoBindingToWaitFor() {
        val sockets = RecordingSockets()
        val client = wifiClient(sockets)
        var skipped = 0
        var failed = 0
        client.autoReconnect = { false }
        client.onReconnectSkipped = { skipped++ }
        client.onPairFailed = { failed++ }
        try {
            val pairing = client.openPair("wifi-token")!!
            sockets.at(0).events.onClosed(pairing)
            assertEquals(1, failed)
            assertEquals(0, skipped)
            assertFalse(client.reconnectScheduled)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aFailedRePairOverAStoredBindingWithReconnectOffWaitsOnThatBinding() {
        // Review A-IN-06: a pairing socket that fails while a valid binding is stored leaves that binding waiting for
        // the Reconnect button, as its own drop would. Nothing is retried.
        val sockets = RecordingSockets()
        val dir = loopbackBinding("fsb-repair-off")
        val client = wifiClient(sockets, dir)
        var skipped = 0
        var failed = 0
        client.autoReconnect = { false }
        client.onReconnectSkipped = { skipped++ }
        client.onPairFailed = { failed++ }
        try {
            val pairing = client.openPair("wifi-token")!!
            sockets.at(0).events.onClosed(pairing)
            assertEquals(1, failed)
            assertEquals(1, skipped)
            assertFalse(client.reconnectScheduled)
            assertEquals(1, sockets.count())
            // The stored binding is the one the button would dial.
            assertEquals("stored-secret", client.store.readSecret())
        } finally {
            client.shutDown()
        }
    }

    @Test fun reconnectNowDialsTheStoredBindingOnce() {
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-reconnect-now")), SafetySupervisor(), sockets)
        client.autoReconnect = { false }
        try {
            assertTrue(client.reconnectNow())
            assertEquals(1, sockets.count())
            assertEquals(PairingPayload.LOOPBACK, sockets.at(0).url)
            // A live socket is not dialled again.
            assertFalse(client.reconnectNow())
            assertEquals(1, sockets.count())
            // After a drop that was not retried, the button dials once more.
            sockets.at(0).events.onClosed(sockets.at(0).socket)
            assertTrue(client.reconnectNow())
            assertEquals(2, sockets.count())
        } finally {
            client.shutDown()
        }
        // After a stop it dials nothing.
        assertFalse(client.reconnectNow())
        assertEquals(2, sockets.count())
    }

    @Test fun reconnectNowNeedsAStoredSecret() {
        val sockets = RecordingSockets()
        val dir = loopbackBinding("fsb-reconnect-revoked")
        KillSwitch.revoke(dir) {}
        val revoked = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets)
        val none = BridgeClient(TokenStore(Files.createTempDirectory("fsb-reconnect-none").toFile()), SafetySupervisor(), sockets)
        try {
            assertFalse(revoked.reconnectNow())
            assertFalse(none.reconnectNow())
            assertEquals(0, sockets.count())
        } finally {
            revoked.shutDown()
            none.shutDown()
        }
    }

    @Test fun unbindEndsTheSessionOnceAndKeepsTheClientForTheNextPairing() {
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-unbind")), SafetySupervisor(), sockets)
        var disconnected = 0
        var paired = 0
        client.onDisconnected = { disconnected++ }
        client.onPaired = { paired++ }
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onOpen(socket)
            val generation = client.connectionGeneration
            client.unbind()
            client.unbind()
            assertEquals(1, disconnected)
            assertFalse(client.isShutDown)
            assertTrue(client.dropped)
            assertTrue(client.connectionGeneration > generation)
            // The old socket reporting its close afterwards schedules nothing and reports nothing.
            sockets.at(0).events.onClosed(socket)
            assertFalse(client.reconnectScheduled)
            assertEquals(1, disconnected)
            // The same client pairs again and authenticates on the new binding's socket.
            val pairing = client.openPair("next-token")!!
            assertEquals(2, sockets.count())
            sockets.at(1).events.onMessage(
                pairing,
                """{"id":"pair","type":"device:paired","payload":{"deviceId":"device-2","secret":"new-secret","expiresAt":${Long.MAX_VALUE}}}""",
            )
            assertEquals(1, paired)
            assertEquals(3, sockets.count())
            val auth = client.openAuth("device-2", "new-secret")
            assertTrue(auth != null)
            assertEquals(4, sockets.count())
            assertFalse(client.dropped)
        } finally {
            client.shutDown()
        }
    }

    @Test fun aPairingThatLandsAfterUnbindWritesNoSecret() {
        // Review A-IN-01: Unpair unbinds before it revokes, so a device:paired already on its way stores nothing
        // after the revoke and dials nothing.
        val sockets = RecordingSockets()
        val dir = Files.createTempDirectory("fsb-unbind-pairing").toFile()
        val client = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets)
        var paired = 0
        client.onPaired = { paired++ }
        try {
            val pairing = client.openPair("pair-token")!!
            client.unbind()
            sockets.at(0).events.onMessage(
                pairing,
                """{"id":"pair","type":"device:paired","payload":{"deviceId":"device-9","secret":"late-secret","expiresAt":${Long.MAX_VALUE}}}""",
            )
            assertEquals(null, client.store.readSecret())
            assertEquals(0, paired)
            assertEquals(1, sockets.count())
        } finally {
            client.shutDown()
        }
    }

    @Test fun unbindCancelsARetryThatWasWaiting() {
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-unbind-retry")), SafetySupervisor(), sockets)
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onClosed(socket)
            assertTrue(client.reconnectScheduled)
            client.unbind()
            assertFalse(client.reconnectScheduled)
            assertFalse(client.isShutDown)
            assertEquals(1, sockets.count())
        } finally {
            client.shutDown()
        }
        assertTrue(client.schedulerStopped)
    }

    @Test fun aStopAfterUnbindStillStopsTheRetryAndPingThread() {
        // Review A-IN-03: after an Unpair there is no socket, and a Kill or FSB turned off must not leave the
        // fsb-phone thread running for the life of the process.
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-unbind-stop")), SafetySupervisor(), sockets)
        assertTrue(client.schedulerStopped)
        val socket = client.openAuth("device-1", "stored-secret")!!
        sockets.at(0).events.onOpen(socket)
        // The socket's ping runs on that thread.
        assertFalse(client.schedulerStopped)
        client.unbind()
        assertFalse(client.schedulerStopped)
        client.shutDown()
        assertTrue(client.schedulerStopped)
        // A stopped client dials nothing more, so nothing asks the stopped thread for a ping.
        assertEquals(null, client.openPair("late-token"))
        assertEquals(1, sockets.count())
        // A client that never dialled never started the thread, and a stop leaves it so.
        val idle = BridgeClient(TokenStore(Files.createTempDirectory("fsb-idle").toFile()), SafetySupervisor(), sockets)
        idle.shutDown()
        assertTrue(idle.schedulerStopped)
    }

    @Test fun aHeldRequestKnowsWhenItReachedThePhoneNotWhenItGotTheLock() {
        // Review A-WR-02: the server's wait started when the frame was sent, so a held action counts from its
        // arrival, before it waited behind another holder of the request lock.
        val sockets = RecordingSockets()
        val supervisor = SafetySupervisor()
        val now = java.util.concurrent.atomic.AtomicLong(5_000L)
        val reads = java.util.concurrent.atomic.AtomicInteger()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-arrival")), supervisor, sockets, clock = {
            reads.incrementAndGet()
            now.get()
        })
        var seen = -1L
        client.onConfirmation = { seen = client.requestArrivedAt }
        client.actionHandler = { _, _ ->
            supervisor.gate.open("cdpClickAt")
            HandleResult(false, "confirmation_pending")
        }
        val holding = CountDownLatch(1)
        val release = CountDownLatch(1)
        val workers = Executors.newFixedThreadPool(2)
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onOpen(socket)
            val holder = workers.submit {
                client.serializeRequest {
                    holding.countDown()
                    check(release.await(5, TimeUnit.SECONDS))
                }
            }
            assertTrue(holding.await(2, TimeUnit.SECONDS))
            val frame = """{"id":"tap","type":"mcp:execute-action","payload":{"tool":"cdpClickAt","params":{"x":12,"y":18}}}"""
            val delivered = workers.submit { sockets.at(0).events.onMessage(socket, frame) }
            val deadline = System.currentTimeMillis() + 2_000L
            while (reads.get() == 0 && System.currentTimeMillis() < deadline) Thread.sleep(5)
            assertEquals(1, reads.get())
            // Seven seconds pass behind the lock.
            now.addAndGet(7_000L)
            release.countDown()
            holder.get(2, TimeUnit.SECONDS)
            delivered.get(2, TimeUnit.SECONDS)
            assertEquals(5_000L, seen)
            assertEquals(5_000L, client.requestArrivedAt)
        } finally {
            release.countDown()
            workers.shutdownNow()
            client.shutDown()
        }
    }

    @Test fun aDropGetsOneMinuteHoweverManyReconnectsFail() {
        // Review CR-01 of quick task 261216-11l: every failed attempt reports the drop again. Restarting the
        // minute each time meant a session whose computer went away was never written.
        val sockets = RecordingSockets()
        val dir = Files.createTempDirectory("fsb-grace").toFile()
        TokenStore(dir).write("wifi-secret", "wifi-device", Long.MAX_VALUE, wifiDial, PairingPayload.LAN, wifiPin)
        val client = BridgeClient(TokenStore(dir), SafetySupervisor(), sockets)
        val scheduled = ArrayList<Runnable>()
        var closed = 0
        val grace = SessionGrace(
            schedule = { task, _ -> scheduled.add(task) },
            cancel = { task -> scheduled.remove(task) },
            expire = { client.serializeRequest { if (client.dropped) closed++ } },
        )
        client.onDisconnected = { if (!client.isShutDown) grace.dropped() }
        client.onAuthSocketOpened = { grace.back() }
        try {
            var socket = client.openAuth("wifi-device", "wifi-secret")!!
            sockets.at(sockets.count() - 1).events.onOpen(socket)
            sockets.at(sockets.count() - 1).events.onClosed(socket)
            repeat(BridgeClient.STALLED_AFTER + 2) {
                socket = client.openAuth("wifi-device", "wifi-secret")!!
                sockets.at(sockets.count() - 1).events.onClosed(socket)
            }
            assertEquals(1, scheduled.size)
            // The minute runs out while the bridge is down: the session is written.
            scheduled.removeAt(0).run()
            assertEquals(1, closed)

            // The next outage: the minute runs out while an attempt is under way, so nothing is closed yet,
            // and that attempt failing arms the minute again.
            socket = client.openAuth("wifi-device", "wifi-secret")!!
            sockets.at(sockets.count() - 1).events.onOpen(socket)
            sockets.at(sockets.count() - 1).events.onClosed(socket)
            assertEquals(1, scheduled.size)
            socket = client.openAuth("wifi-device", "wifi-secret")!!
            scheduled.removeAt(0).run()
            assertEquals(1, closed)
            sockets.at(sockets.count() - 1).events.onClosed(socket)
            assertEquals(1, scheduled.size)

            // Back within the minute: the session goes on and nothing is left to run.
            socket = client.openAuth("wifi-device", "wifi-secret")!!
            sockets.at(sockets.count() - 1).events.onOpen(socket)
            assertTrue(scheduled.isEmpty())
            assertFalse(grace.pending)
            assertEquals(1, closed)
        } finally {
            client.shutDown()
        }
    }

    @Test
    fun aResultIsMeteredOnlyWhenTheSocketTookItAtBothResultSites() {
        for (accepts in listOf(false, true)) {
            metered(accepts) { client, socket, events, inbound, results ->
                events.onMessage(socket, """{"id":"d1","type":"mcp:get-diagnostics","payload":{}}""")
                client.sendResult("r1", HandleResult(true, null), client.connectionGeneration)
                assertEquals(1, inbound.size)
                if (accepts) {
                    assertEquals(listOf("d1", "r1"), results.map { it.first })
                    // The JSON the meter is given is the text the socket was handed.
                    for ((_, json) in results) assertTrue(json, socket.sent.contains(json))
                    assertTrue(results[0].second.contains("\"ok\":true"))
                } else {
                    assertTrue("a refused send is not metered: $results", results.isEmpty())
                    assertTrue(socket.sent.any { it.contains("\"d1\"") })
                }
            }
        }
    }

    /** Quick task 261221-9he: only an action names its client, so a read counts as the one its agent last named. */
    @Test
    fun aReadCountsAsTheClientItsAgentLastNamedOnThisSocket() {
        metered(accepts = true) { client, socket, events, inbound, _ ->
            fun act(agent: String, label: String) = events.onMessage(socket, """{"id":"a","type":"mcp:execute-action","agentId":"$agent",""" +
                """"payload":{"tool":"run_task","params":{},"visualSession":{"client":"$label","visualReason":"r"}}}""")
            fun read(agent: String?) = events.onMessage(socket, """{"id":"b","type":"mcp:get-diagnostics",""" +
                (if (agent == null) "" else """"agentId":"$agent",""") + """"payload":{}}""")
            read("one")
            act("one", "Claude")
            read("one")
            // Another agent on the same socket is not taken for the first, and neither is a frame that names none.
            read("two")
            act("two", "Codex")
            read("two")
            read("one")
            read(null)
            assertEquals(listOf(null, "Claude", "Claude", null, "Codex", "Codex", "Claude", null), inbound.map { it.client })
            // The next socket starts with nobody named.
            client.openAuth("dev", "s")
            inbound.clear()
            read("one")
            assertEquals(listOf<String?>(null), inbound.map { it.client })
        }
    }

    /** Quick task 261221-8yq: what the failure counts are told, at both places a result leaves. */
    @Test
    fun anAnswerIsToldWithWhatWasAskedAndNeverWithTheArgumentsValues() {
        for (accepts in listOf(false, true)) {
            metered(accepts) { client, socket, events, _, _ ->
                val answered = mutableListOf<List<Any?>>()
                client.onAnswered = { type, tool, keys, result, _ -> answered += listOf(type, tool, keys, result.errorCode, result.success) }
                client.diagnosticsHandler = { raw -> if (raw.contains("held")) HandleResult(false, "locked", hold = true) else HandleResult(true, null) }
                events.onMessage(socket, """{"id":"p","type":"mcp:ping","payload":{}}""")
                events.onMessage(socket, """{"id":"a","type":"mcp:get-diagnostics","agentId":"x","payload":{"key":"v"}}""")
                events.onMessage(socket, """{"id":"b","type":"mcp:execute-action","payload":{"tool":"run_task","params":{"ref":"e4","text":"secret"}}}""")
                events.onMessage(socket, """{"id":"c","type":"mcp:get-diagnostics","payload":{"tool":"held","params":{"x":1,"y":null}}}""")
                val first = if (!accepts) emptyList() else listOf(
                    listOf("mcp:get-diagnostics", null, setOf("key"), null, true),
                    listOf("mcp:execute-action", "run_task", setOf("ref", "text"), "TOOL_ABSENT", false),
                )
                assertEquals("a held call is not answered yet", first, answered)
                // Answered later: its own type and arguments, once. An id nobody asked for is told as nothing.
                client.sendResult("c", HandleResult(false, "stuck"), client.connectionGeneration)
                client.sendResult("c", HandleResult(false, "stuck"), client.connectionGeneration)
                client.sendResult("z", HandleResult(false, "stuck"), client.connectionGeneration)
                val held = listOf(listOf("mcp:get-diagnostics", "held", setOf("x", "y"), "stuck", false))
                assertEquals(first + if (accepts) held else emptyList(), answered)
            }
        }
    }

    @Test
    fun theAnswerToldIsTheOneThatWasSentAndAHookThatThrowsCostsNothing() {
        metered(true) { client, socket, events, _, results ->
            val answered = mutableListOf<String?>()
            client.onAnswered = { _, _, _, result, _ -> answered += result.errorCode; error("no") }
            client.resultFilter = { _, _ -> HandleResult(false, "screen_off") }
            events.onMessage(socket, """{"id":"a","type":"mcp:get-diagnostics","payload":{}}""")
            client.sendResult("b", HandleResult(true, null), client.connectionGeneration)
            assertEquals(listOf<String?>("screen_off"), answered)
            assertEquals(listOf("a", "b"), results.map { it.first })
        }
    }

    @Test
    fun onlyAgentRequestsAreMeteredInbound() {
        metered(true) { _, socket, events, inbound, results ->
            events.onMessage(socket, """{"id":"p1","type":"mcp:ping","payload":{}}""")
            events.onMessage(socket, """{"id":"p2","type":"mcp:pong","payload":{}}""")
            events.onMessage(
                socket,
                """{"id":"x","type":"device:paired","payload":{"deviceId":"other","secret":"t","expiresAt":9}}""",
            )
            assertTrue("$inbound", inbound.isEmpty())
            // The ping's pong went out and is not a result of the agent's.
            assertTrue(socket.sent.any { it.contains("\"p1\"") && it.contains("\"pong\":true") })
            assertTrue("$results", results.isEmpty())

            val frame = """{"id":"d1","type":"mcp:get-diagnostics","client":"Claude","payload":{}}"""
            events.onMessage(socket, frame)
            assertEquals(listOf(Inbound("d1", "mcp:get-diagnostics", frame.length, "Claude")), inbound)
            assertEquals(listOf("d1"), results.map { it.first })
        }
    }

    @Test
    fun theClientIsReadAtTheTopLevelThenFromTheVisualSessionAndNeverFromParams() {
        metered(true) { _, socket, events, inbound, _ ->
            events.onMessage(
                socket,
                """{"id":"a","type":"mcp:get-diagnostics","payload":{"client":"Codex","params":{"client":"Codex"}}}""",
            )
            events.onMessage(
                socket,
                """{"id":"b","type":"mcp:get-diagnostics","payload":{"visualSession":{"visualReason":"look","client":"Cursor"}}}""",
            )
            events.onMessage(socket, """{"id":"c","type":"mcp:get-diagnostics","client":"   ","payload":{}}""")
            events.onMessage(socket, """{"id":"d","type":"mcp:get-diagnostics","client":"${"C".repeat(80)}","payload":{}}""")
            events.onMessage(socket, """{"id":"e","type":"mcp:get-diagnostics","client":42,"payload":{}}""")
            assertEquals(listOf(null, "Cursor", null, "C".repeat(64), null), inbound.map { it.client })
            assertEquals(listOf("a", "b", "c", "d", "e"), inbound.map { it.id })
        }
    }

    /** A client on [PingSockets] and a test clock, with every value [BridgeClient.onRoundTrip] was told. */
    private class PingRig(val client: BridgeClient, val sockets: PingSockets, val now: AtomicLong) {
        val trips: MutableList<Long?> = java.util.Collections.synchronizedList(mutableListOf<Long?>())

        /** The round trips published, without the resets. */
        val published: List<Long> get() = synchronized(trips) { trips.filterNotNull() }

        /** Dials the stored binding and opens it with its auth: the one socket a fast ping may go to. */
        fun authed(): PingOpened {
            client.openAuth("device-1", "stored-secret")!!
            val opened = sockets.at(sockets.count() - 1)
            opened.events.onOpen(opened.socket)
            return opened
        }

        fun pingAt(t: Long) {
            now.set(t)
            client.pingNow()
        }

        fun pongAt(t: Long, opened: PingOpened) {
            now.set(t)
            opened.events.onMessage(opened.socket, PONG)
        }
    }

    /**
     * Runs [block] on a bound client whose ticks only [BridgeClient.pingNow] drives (`autoPing = false`), so no
     * scheduled tick races the test clock. Reconnect is off, so a drop schedules no retry.
     */
    private fun pingTest(name: String, block: PingRig.() -> Unit) {
        val sockets = PingSockets()
        val now = AtomicLong(0L)
        val client = BridgeClient(
            TokenStore(loopbackBinding(name)),
            SafetySupervisor(),
            sockets,
            clock = { now.get() },
            autoPing = false,
        )
        client.autoReconnect = { false }
        val rig = PingRig(client, sockets, now)
        client.onRoundTrip = { rig.trips += it }
        try {
            rig.block()
        } finally {
            client.shutDown()
        }
    }

    @Test fun aTimedPingPublishesItsRoundTrip() = pingTest("fsb-rt-timed") {
        val auth = authed()
        pingAt(1_000L)
        assertEquals(1, auth.socket.pings())
        pongAt(1_024L, auth)
        assertEquals(listOf(24L), published)
    }

    @Test fun oneFastPingInFlightAtATime() = pingTest("fsb-rt-one") {
        client.pingEvery(BridgeClient.FAST_PING_MS)
        val auth = authed()
        pingAt(1_000L)
        assertEquals(1, auth.socket.pings())
        // The ping waits for its answer, so the next fast tick sends nothing.
        pingAt(1_500L)
        assertEquals(1, auth.socket.pings())
        pongAt(1_600L, auth)
        assertEquals(listOf(600L), published)
        pingAt(1_700L)
        assertEquals(2, auth.socket.pings())
    }

    @Test fun aRoundTripLongerThanTheIntervalIsStillPublished() = pingTest("fsb-rt-long") {
        client.pingEvery(BridgeClient.FAST_PING_MS)
        val auth = authed()
        pingAt(0L)
        pingAt(2_000L)
        pingAt(4_000L)
        assertEquals(1, auth.socket.pings())
        pongAt(4_500L, auth)
        assertEquals(listOf(4_500L), published)
        pingAt(6_000L)
        assertEquals(2, auth.socket.pings())
        pongAt(9_100L, auth)
        assertEquals(listOf(4_500L, 3_100L), published)
    }

    @Test fun aLostAnswerIsClearedAfterPingMs() = pingTest("fsb-rt-lost") {
        client.pingEvery(BridgeClient.FAST_PING_MS)
        val auth = authed()
        pingAt(1_000L)
        pingAt(1_000L + BridgeClient.PING_MS - 1L)
        assertEquals(1, auth.socket.pings())
        pingAt(1_000L + BridgeClient.PING_MS)
        assertEquals(2, auth.socket.pings())
        pongAt(1_000L + BridgeClient.PING_MS + 30L, auth)
        assertEquals(listOf(30L), published)
    }

    @Test fun aSlowPingWhileOneWaitsIsNotTimed() = pingTest("fsb-rt-slow") {
        val auth = authed()
        // The slow rate always sends, so the hub's 90 s liveness is as before.
        pingAt(1_000L)
        pingAt(2_000L)
        assertEquals(2, auth.socket.pings())
        pongAt(2_100L, auth)
        assertEquals(listOf(1_100L), published)
        // The untimed ping's answer: nothing waits for it.
        pongAt(2_200L, auth)
        assertEquals(listOf(1_100L), published)
    }

    @Test fun aPongWithNothingInFlightIsIgnored() = pingTest("fsb-rt-stray") {
        val auth = authed()
        pongAt(500L, auth)
        assertEquals(0, auth.socket.pings())
        assertTrue("$published", published.isEmpty())
    }

    @Test fun aFastPingGoesOnlyToTheAuthenticatedSocket() = pingTest("fsb-rt-authed-only") {
        client.pingEvery(BridgeClient.FAST_PING_MS)
        // A pairing socket, open or not, never gets a fast ping.
        val pairing = client.openPair("pair-token")!!
        sockets.at(0).events.onOpen(pairing)
        pingAt(1_000L)
        assertEquals(0, sockets.at(0).socket.pings())
        // Nor does the binding's socket while its auth frame has not opened it.
        client.openAuth("device-1", "stored-secret")!!
        val auth = sockets.at(1)
        pingAt(2_000L)
        assertEquals(0, auth.socket.pings())
        auth.events.onOpen(auth.socket)
        pingAt(3_000L)
        assertEquals(1, auth.socket.pings())
    }

    @Test fun aDropResetsAndPublishesNull() = pingTest("fsb-rt-drop") {
        client.pingEvery(BridgeClient.FAST_PING_MS)
        val auth = authed()
        pingAt(1_000L)
        assertEquals(1, auth.socket.pings())
        trips.clear()
        auth.events.onClosed(auth.socket)
        assertTrue("$trips", trips.isNotEmpty())
        assertEquals(listOf<Long?>(null), trips.distinct())
        pongAt(1_200L, auth)
        assertTrue("$published", published.isEmpty())
    }

    @Test fun aResetWhileAnAnswerIsPublishedEndsOnTheReset() = pingTest("fsb-rt-reset-race") {
        val auth = authed()
        pingAt(1_000L)
        val publishing = CountDownLatch(1)
        val finish = CountDownLatch(1)
        // The answer's publish is held half way, as a slow thread would be.
        client.onRoundTrip = { ms ->
            if (ms != null) {
                publishing.countDown()
                finish.await(2, TimeUnit.SECONDS)
            }
            trips += ms
        }
        trips.clear()
        now.set(1_024L)
        val pong = Thread { auth.events.onMessage(auth.socket, PONG) }.apply { start() }
        val reset = Thread { client.unbind() }
        try {
            assertTrue(publishing.await(2, TimeUnit.SECONDS))
            // An Unpair on another thread meanwhile: its null must not come before the old connection's answer
            // (review IN-03).
            reset.start()
            reset.join(200)
        } finally {
            finish.countDown()
            pong.join(2_000)
            reset.join(2_000)
        }
        assertFalse(pong.isAlive)
        assertFalse(reset.isAlive)
        val seen = synchronized(trips) { trips.toList() }
        assertEquals("$seen", 24L, seen.first())
        assertNull("the handset ends on the reset: $seen", seen.last())
    }

    @Test fun pingEveryKeepsTheScheduler() {
        // A client that never dialled has no ping to restart, so nothing starts the fsb-phone thread.
        val idle = BridgeClient(TokenStore(Files.createTempDirectory("fsb-rt-idle").toFile()), SafetySupervisor(), RecordingSockets())
        idle.pingEvery(BridgeClient.FAST_PING_MS)
        assertTrue(idle.schedulerStopped)
        idle.shutDown()
        assertTrue(idle.schedulerStopped)
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-rt-keep")), SafetySupervisor(), sockets)
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onOpen(socket)
            client.pingEvery(BridgeClient.FAST_PING_MS)
            assertFalse(client.schedulerStopped)
            client.pingEvery(BridgeClient.PING_MS)
            assertFalse(client.schedulerStopped)
            // Of two quick calls the last one wins.
            val slow = BridgeClient.PingPlan(BridgeClient.PING_MS, BridgeClient.PING_MS)
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1)
            while (client.pingPlan != slow && System.nanoTime() < deadline) Thread.sleep(5)
            assertEquals(slow, client.pingPlan)
            assertFalse(client.schedulerStopped)
        } finally {
            client.shutDown()
        }
        assertTrue(client.schedulerStopped)
    }

    @Test fun pingEveryNeverWaitsForTheClientLock() {
        // A phone tool call holds the client's lock for its whole length; the main thread and the ping must not wait.
        val sockets = RecordingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-rt-lock")), SafetySupervisor(), sockets)
        val holding = CountDownLatch(1)
        val release = CountDownLatch(1)
        val workers = Executors.newFixedThreadPool(2)
        try {
            val socket = client.openAuth("device-1", "stored-secret")!!
            sockets.at(0).events.onOpen(socket)
            val holder = workers.submit {
                synchronized(client) {
                    holding.countDown()
                    check(release.await(5, TimeUnit.SECONDS))
                }
            }
            assertTrue(holding.await(2, TimeUnit.SECONDS))
            workers.submit { client.pingEvery(BridgeClient.FAST_PING_MS) }.get(1, TimeUnit.SECONDS)
            val fast = BridgeClient.PingPlan(0L, BridgeClient.FAST_PING_MS)
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1)
            while (client.pingPlan != fast && System.nanoTime() < deadline) Thread.sleep(5)
            assertEquals(fast, client.pingPlan)
            // The lock was held the whole time.
            assertEquals(1L, release.count)
            release.countDown()
            holder.get(2, TimeUnit.SECONDS)
        } finally {
            release.countDown()
            workers.shutdownNow()
            client.shutDown()
        }
    }

    @Test fun aPongDuringTheSendStillAnswers() = pingTest("fsb-rt-during-send") {
        client.pingEvery(BridgeClient.FAST_PING_MS)
        val auth = authed()
        auth.socket.onSend = { text ->
            if (EnvelopeCodec.field(text, "type") == "mcp:ping") {
                now.addAndGet(7L)
                auth.events.onMessage(auth.socket, PONG)
            }
        }
        pingAt(1_000L)
        assertEquals(listOf(7L), published)
        // Nothing is left in flight, so the next tick sends at once, with no PING_MS stall.
        auth.socket.onSend = {}
        pingAt(1_100L)
        assertEquals(2, auth.socket.pings())
    }

    @Test fun aFailedSendLeavesNothingInFlight() = pingTest("fsb-rt-failed-send") {
        client.pingEvery(BridgeClient.FAST_PING_MS)
        val auth = authed()
        auth.socket.accepts = false
        pingAt(1_000L)
        assertEquals(1, auth.socket.pings())
        pongAt(1_050L, auth)
        assertTrue("$published", published.isEmpty())
        pingAt(1_100L)
        assertEquals(2, auth.socket.pings())
    }

    @Test fun theRateAfterTheHandshakeIsTheCurrentOne() {
        // Fast at the dial, let go of before the open: the ping waits PING_MS.
        pingTest("fsb-rt-handshake-slow") {
            client.pingEvery(BridgeClient.FAST_PING_MS)
            client.openAuth("device-1", "stored-secret")!!
            assertEquals(BridgeClient.PingPlan(2_000L, 2_000L), client.pingPlan)
            client.pingEvery(BridgeClient.PING_MS)
            val auth = sockets.at(0)
            auth.events.onOpen(auth.socket)
            assertEquals(BridgeClient.PingPlan(BridgeClient.PING_MS, BridgeClient.PING_MS), client.pingPlan)
            assertTrue(client.schedulerStopped)
        }
        // Slow at the dial, watched before the open: the first ping goes at once.
        pingTest("fsb-rt-handshake-fast") {
            client.openAuth("device-1", "stored-secret")!!
            assertEquals(BridgeClient.PingPlan(BridgeClient.PING_MS, BridgeClient.PING_MS), client.pingPlan)
            client.pingEvery(BridgeClient.FAST_PING_MS)
            val auth = sockets.at(0)
            auth.events.onOpen(auth.socket)
            assertEquals(BridgeClient.PingPlan(0L, BridgeClient.FAST_PING_MS), client.pingPlan)
            assertTrue(client.schedulerStopped)
        }
    }

    @Test fun noPingGoesAheadOfTheFirstFrameWhenTheWatchEndsDuringTheHandshake() = pingTest("fsb-rt-before-open") {
        // Watched at the dial, let go of before the open: the next tick is slow, and the hub would close a socket
        // whose first frame is a ping (review WR-01).
        client.pingEvery(BridgeClient.FAST_PING_MS)
        client.openAuth("device-1", "stored-secret")!!
        val auth = sockets.at(0)
        client.pingEvery(BridgeClient.PING_MS)
        pingAt(2_000L)
        pingAt(4_000L)
        assertEquals(0, auth.socket.pings())
        // Once device:auth went out, the slow ping goes as before.
        auth.events.onOpen(auth.socket)
        pingAt(6_000L)
        assertEquals(1, auth.socket.pings())
    }

    @Test fun aPairingSocketIsPingedOnlyAfterItsFirstFrame() = pingTest("fsb-rt-pair-before-open") {
        client.openPair("pair-token")!!
        val pairing = sockets.at(0)
        pingAt(1_000L)
        assertEquals(0, pairing.socket.pings())
        // device:pair went out: the slow ping keeps the hub's liveness, as before.
        pairing.events.onOpen(pairing.socket)
        pingAt(2_000L)
        assertEquals(1, pairing.socket.pings())
    }

    @Test fun aSocketInItsHandshakeGoesBackToTheSlowRateWhenTheWatchEnds() {
        val sockets = PingSockets()
        val client = BridgeClient(TokenStore(loopbackBinding("fsb-rt-handshake-restart")), SafetySupervisor(), sockets)
        client.autoReconnect = { false }
        try {
            client.pingEvery(BridgeClient.FAST_PING_MS)
            client.openAuth("device-1", "stored-secret")!!
            assertEquals(BridgeClient.PingPlan(2_000L, 2_000L), client.pingPlan)
            // The watch ends before the open: the dial's 2 s task does not go on at the slow rate (review WR-01).
            client.pingEvery(BridgeClient.PING_MS)
            val slow = BridgeClient.PingPlan(BridgeClient.PING_MS, BridgeClient.PING_MS)
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1)
            while (client.pingPlan != slow && System.nanoTime() < deadline) Thread.sleep(5)
            assertEquals(slow, client.pingPlan)
            assertEquals(0, sockets.at(0).socket.pings())
        } finally {
            client.shutDown()
        }
    }

    private data class Inbound(val id: String?, val type: String, val chars: Int, val client: String?)

    /** A bound client on a socket whose sends succeed only when [accepts], with its two meter hooks recorded. */
    private fun metered(
        accepts: Boolean,
        block: (BridgeClient, GatedSocket, SocketEvents, MutableList<Inbound>, MutableList<Pair<String, String>>) -> Unit,
    ) {
        val dir = Files.createTempDirectory("fsb-meter").toFile()
        val store = TokenStore(dir)
        store.write("s", "dev", Long.MAX_VALUE)
        val socket = GatedSocket(accepts)
        var captured: SocketEvents? = null
        val fake = object : DeviceSocket {
            override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
                captured = events
                return socket
            }
        }
        val client = BridgeClient(store, SafetySupervisor(), fake)
        client.diagnosticsHandler = { HandleResult(true, null, mapOf("ok" to true)) }
        val inbound = mutableListOf<Inbound>()
        val results = mutableListOf<Pair<String, String>>()
        client.onInbound = { id, type, chars, label -> inbound += Inbound(id, type, chars, label) }
        client.onResultSent = { id, _, json -> results += id to json }
        try {
            assertTrue(client.openAuth("dev", "s") === socket)
            block(client, socket, captured!!, inbound, results)
        } finally {
            client.shutDown()
        }
    }

    private class GatedSocket(private val accepts: Boolean) : WebSocket {
        val sent = mutableListOf<String>()
        override fun request(): Request = Request.Builder().url("ws://127.0.0.1:7225").build()
        override fun queueSize(): Long = 0
        override fun send(text: String): Boolean {
            sent += text
            return accepts
        }
        override fun send(bytes: ByteString): Boolean = accepts
        override fun close(code: Int, reason: String?): Boolean = true
        override fun cancel() = Unit
    }

    private fun qr(exp: Long, dial: String, purpose: String, name: String = ""): String {
        return """{"v":1,"purpose":"$purpose","token":"tok-$exp","exp":$exp,"dial":"$dial","name":"$name"}"""
    }

    private class TestSocket(private val url: String) : WebSocket {
        override fun request(): Request = Request.Builder().url(url).build()
        override fun queueSize(): Long = 0
        override fun send(text: String): Boolean = true
        override fun send(bytes: ByteString): Boolean = true
        override fun close(code: Int, reason: String?): Boolean = true
        override fun cancel() = Unit
    }
}
