package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.nio.file.Files
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The phone's client against the real Wi-Fi listener of the server in `mcp`.
 * android/scripts/check-lan-interop.mjs starts that listener, prints a pairing code
 * into FSB_LAN_INTEROP_QR, and runs this test. Without that variable the test
 * is skipped, so an ordinary unit-test run opens no socket.
 */
class LanInteropTest {
    private fun changed(pin: String): String = (if (pin[0] == 'A') 'B' else 'A') + pin.substring(1)

    @Test
    fun thePhoneClientPairsWithTheRealListenerOverPinnedTls() {
        val text = System.getenv("FSB_LAN_INTEROP_QR")
        assumeTrue("Run through android/scripts/check-lan-interop.mjs", !text.isNullOrBlank())
        val qr = PairingPayload.parse(text!!, System.currentTimeMillis())
        assertTrue("the listener's code was refused by the phone's allowlist", qr.ok)
        assertEquals(PairingPayload.LAN, qr.purpose)

        // A code that names another certificate: the handshake is refused, so the token is never sent.
        val strangerDir = Files.createTempDirectory("fsb-interop-stranger").toFile()
        val stranger = BridgeClient(TokenStore(strangerDir), SafetySupervisor())
        val refused = CountDownLatch(1)
        stranger.onPairFailed = { refused.countDown() }
        stranger.pendingDial = qr.dial
        stranger.sessionPurpose = qr.purpose
        stranger.pendingFingerprint = changed(qr.fingerprint)
        try {
            assertNotNull(stranger.openPair(qr.token))
            assertTrue("a wrong fingerprint was not refused", refused.await(15, TimeUnit.SECONDS))
            assertNull(TokenStore(strangerDir).readSecret())
        } finally {
            stranger.shutDown()
        }

        // The code as scanned. The token is still unspent, so this pairing succeeds.
        val dir = Files.createTempDirectory("fsb-interop").toFile()
        val client = BridgeClient(TokenStore(dir), SafetySupervisor())
        val paired = CountDownLatch(1)
        val authed = CountDownLatch(1)
        val answered = CountDownLatch(1)
        val dropped = CountDownLatch(1)
        val failed = AtomicBoolean(false)
        client.onPaired = { paired.countDown() }
        client.onAuthSocketOpened = { authed.countDown() }
        client.onResultSent = { _, _, _ -> answered.countDown() }
        client.onDisconnected = { if (authed.count == 0L) dropped.countDown() }
        client.onPairFailed = { failed.set(true) }
        // The harness asks the question list_browsers asks a phone. On the JVM there is
        // no service to answer it, so this stands in, with a value the harness checks.
        client.diagnosticsHandler = { HandleResult(success = true, errorCode = null, payload = mapOf("deviceName" to "lan-interop")) }
        // The harness checks that the server has the name this client signs in with.
        client.deviceName = { "Zoë's \"interop\" phone" }
        client.pendingDial = qr.dial
        client.sessionPurpose = qr.purpose
        client.pendingFingerprint = qr.fingerprint
        try {
            assertNotNull(client.openPair(qr.token))
            assertTrue("device:paired never arrived", paired.await(15, TimeUnit.SECONDS))
            // The auth socket dials the stored address with the stored fingerprint.
            assertTrue("the auth socket never opened", authed.await(15, TimeUnit.SECONDS))
            val store = TokenStore(dir)
            assertNotNull(store.readSecret())
            assertNotNull(store.readDeviceId())
            assertEquals(qr.fingerprint, store.readFingerprint())
            assertEquals(qr.dial, store.readDial())
            assertEquals(PairingPayload.LAN, store.readPurpose())
            // The client asked the computer what it is called on the network, and kept the answer beside the binding
            // (quick task 261226-0b3). The harness says which name the real server reads on this computer; on one
            // with no usable name it says none, the server answers nothing, and nothing is kept.
            val named = System.getenv("FSB_LAN_INTEROP_NAME").orEmpty()
            if (named.isNotEmpty()) {
                val until = System.nanoTime() + 10_000_000_000L
                while (store.readHost() != named && System.nanoTime() < until) Thread.sleep(50)
                assertEquals("the computer's name on the network was not kept", named, store.readHost())
            }
            assertEquals("the saved address changed though the computer did not move", qr.dial, store.readDial())
            // The harness sends this phone a request. Once it is answered, the owner presses Kill: the harness checks
            // that both the answer and the reason reached the server before the socket closed.
            assertTrue("the listener never asked this client anything", answered.await(30, TimeUnit.SECONDS))
            client.shutDown(PairingEnd.OWNER_STOPPED)
            assertTrue("the stop did not end the session", dropped.await(5, TimeUnit.SECONDS))
            assertFalse(failed.get())
        } finally {
            client.shutDown()
        }
    }
}
