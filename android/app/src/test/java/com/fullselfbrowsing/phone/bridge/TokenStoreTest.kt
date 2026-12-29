package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.indicator.KillSwitch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * Quick task 261226-0b3: two lines of a stored Wi-Fi binding may change while it is in use, the computer's name on the
 * network and the address it was found at. Nothing else of the binding changes with them, and nothing is written back
 * once the secret is gone.
 */
class TokenStoreTest {
    private val pin = "q".repeat(43)
    private val home = "wss://192.168.1.23:7227"

    private fun dir(name: String): File = Files.createTempDirectory(name).toFile()

    private fun wifi(name: String): Pair<File, TokenStore> {
        val dir = dir(name)
        return dir to TokenStore(dir).also { it.write("the-secret", "device-1", 9_000L, home, PairingPayload.LAN, pin) }
    }

    private fun session(dir: File) = File(dir, KillSwitch.SESSION_FILE)

    private fun everythingElse(store: TokenStore) =
        listOf(store.readSecret(), store.readDeviceId(), store.readExpiresAt(), store.readPurpose(), store.readFingerprint())

    @Test fun theNameIsKeptBesideAWifiBindingAndNothingElseChanges() {
        val (dir, store) = wifi("fsb-host")
        val before = everythingElse(store)
        assertNull(store.readHost())
        assertTrue(store.writeHost("Studio-Mac.local"))
        assertEquals("Studio-Mac.local", store.readHost())
        assertEquals(before, everythingElse(store))
        assertEquals(home, store.readDial())
        // The same name again writes nothing, and another one replaces it.
        val written = session(dir).readText()
        assertTrue(store.writeHost("Studio-Mac.local"))
        assertEquals(written, session(dir).readText())
        assertTrue(store.writeHost("Other-Mac.local"))
        assertEquals("Other-Mac.local", store.readHost())
        assertEquals(1, session(dir).readLines().count { it.startsWith("host=") })
        assertEquals(before, everythingElse(store))
    }

    @Test fun whatIsNoNameIsNotKeptAndNotRead() {
        val (dir, store) = wifi("fsb-host-refused")
        for (name in listOf("", "studio", "studio.example.com", "studio mac.local", "a.b.local", "x.local\nsecret=other")) {
            assertFalse(name, store.writeHost(name))
        }
        assertNull(store.readHost())
        assertEquals("the-secret", store.readSecret())
        // A line that reached the file some other way is not a name either.
        session(dir).appendText("host=studio.example.com\n")
        assertNull(store.readHost())
    }

    @Test fun theAddressTheComputerWasFoundAtReplacesTheSavedOneAndNothingElse() {
        val (dir, store) = wifi("fsb-dial")
        store.writeHost("Studio-Mac.local")
        val before = everythingElse(store)
        assertTrue(store.writeDial("wss://10.0.0.7:7227"))
        assertEquals("wss://10.0.0.7:7227", store.readDial())
        assertEquals("Studio-Mac.local", store.readHost())
        assertEquals(before, everythingElse(store))
        assertEquals(1, session(dir).readLines().count { it.startsWith("dial=") })
        // Only a private address behind TLS is ever a Wi-Fi dial.
        for (dial in listOf("", "ws://10.0.0.7:7227", "wss://8.8.8.8:7227", "wss://studio.local:7227", PairingPayload.LOOPBACK)) {
            assertFalse(dial, store.writeDial(dial))
        }
        assertEquals("wss://10.0.0.7:7227", store.readDial())
        assertFalse(store.forgetDisallowed())
    }

    @Test fun aBindingOverTheCableKeepsNeither() {
        val dir = dir("fsb-cable")
        val store = TokenStore(dir).also { it.write("the-secret", "device-1", 9_000L) }
        val written = session(dir).readText()
        assertFalse(store.writeHost("Studio-Mac.local"))
        assertFalse(store.writeDial("wss://10.0.0.7:7227"))
        assertEquals(written, session(dir).readText())
        assertEquals(PairingPayload.LOOPBACK, store.readDial())
    }

    @Test fun withoutABindingNothingIsWritten() {
        val dir = dir("fsb-none")
        val store = TokenStore(dir)
        assertFalse(store.writeHost("Studio-Mac.local"))
        assertFalse(store.writeDial("wss://10.0.0.7:7227"))
        assertFalse(session(dir).exists())
    }

    @Test fun aNewPairingForgetsTheNameOfTheComputerBeforeIt() {
        val (_, store) = wifi("fsb-repair")
        store.writeHost("Studio-Mac.local")
        store.write("next-secret", "device-2", 9_000L, "wss://192.168.1.40:7227", PairingPayload.LAN, pin)
        assertNull(store.readHost())
        assertEquals("wss://192.168.1.40:7227", store.readDial())
    }

    @Test fun onceTheSecretIsGoneNothingIsWrittenBack() {
        val (dir, store) = wifi("fsb-revoked")
        store.writeHost("Studio-Mac.local")
        KillSwitch.revoke(dir)
        val left = session(dir).readText()
        assertFalse(left.contains("secret="))
        assertFalse(store.writeHost("Other-Mac.local"))
        assertFalse(store.writeDial("wss://10.0.0.7:7227"))
        assertEquals(left, session(dir).readText())
        assertNull(store.readSecret())
    }

    /**
     * A write reads the file and writes it back. Between the two, a stop or an Unpair may remove the secret, and the
     * write must not put it back. Both hold one lock, so whichever comes second sees what the first one did.
     */
    @Test fun aStopThatRacesAWriteStillRemovesTheSecret() {
        repeat(200) { round ->
            val (dir, store) = wifi("fsb-race")
            val go = AtomicBoolean(false)
            val writer = thread {
                while (!go.get()) Thread.onSpinWait()
                repeat(20) { store.writeHost(if (it % 2 == 0) "Studio-Mac.local" else "Other-Mac.local") }
            }
            val mover = thread {
                while (!go.get()) Thread.onSpinWait()
                repeat(20) { store.writeDial("wss://10.0.0.${it + 2}:7227") }
            }
            go.set(true)
            KillSwitch.revoke(dir)
            writer.join()
            mover.join()
            assertFalse("round $round", session(dir).readText().contains("secret="))
            assertNull(store.readSecret())
            dir.deleteRecursively()
        }
    }
}
