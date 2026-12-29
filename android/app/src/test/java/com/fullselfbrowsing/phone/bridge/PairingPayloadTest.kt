package com.fullselfbrowsing.phone.bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class PairingPayloadTest {
    private val now = 1_700_000_000_000L
    private val fp = "q".repeat(43)

    private fun qr(dial: String, purpose: String = PairingPayload.LAN, fingerprint: String? = fp): String {
        val field = if (fingerprint == null) "" else ""","fp":"$fingerprint""""
        return """{"v":1,"purpose":"$purpose","token":"tok-${dial.hashCode()}","exp":${now + 30_000L},"dial":"$dial"$field}"""
    }

    @Test
    fun aPrivateAddressWithAFingerprintIsAccepted() {
        val dials = mapOf(
            "wss://192.168.1.23:7227" to "192.168.1.23",
            "wss://10.0.0.5:7227" to "10.0.0.5",
            "wss://172.16.4.4:9000" to "172.16.4.4",
            "wss://172.31.255.255:1" to "172.31.255.255",
            "wss://169.254.1.1:7227" to "169.254.1.1",
            "wss://192.168.0.0:65535" to "192.168.0.0",
        )
        for ((dial, host) in dials) {
            val parsed = PairingPayload.parse(qr(dial), now)
            assertTrue(dial, parsed.ok)
            assertEquals(PairingPayload.LAN, parsed.purpose)
            assertEquals(dial, parsed.dial)
            assertEquals(fp, parsed.fingerprint)
            assertEquals(host, PairingPayload.lanHost(dial))
            assertTrue(PairingPayload.dialAllowed(PairingPayload.LAN, dial))
        }
    }

    @Test
    fun anythingButAPrivateAddressAndPortIsRefused() {
        val refused = listOf(
            "wss://8.8.8.8:7227",
            "wss://172.32.0.1:7227",
            "wss://172.15.0.1:7227",
            "wss://192.169.1.1:7227",
            "wss://169.253.1.1:7227",
            "wss://127.0.0.1:7227",
            "wss://0.0.0.0:7227",
            "wss://my-laptop.local:7227",
            "wss://localhost:7227",
            "ws://192.168.1.23:7227",
            "https://192.168.1.23:7227",
            "WSS://192.168.1.23:7227",
            "wss://192.168.1.23:7227/device",
            "wss://192.168.1.23:7227/",
            "wss://192.168.1.23:7227?x=1",
            "wss://192.168.1.23:7227#x",
            "wss://192.168.1.23",
            "wss://192.168.1.23:",
            "wss://192.168.1.23:0",
            "wss://192.168.1.23:70000",
            "wss://192.168.1.23:+7227",
            "wss://192.168.1.23:07227",
            "wss://192.168.1.23:72 27",
            "wss://192.168.1.256:7227",
            "wss://192.168.1:7227",
            "wss://192.168.1.23.4:7227",
            "wss://192.168.01.23:7227",
            "wss://192.168.1.+23:7227",
            "wss://192.168.1.23 :7227",
            "wss:// 192.168.1.23:7227",
            "wss://192.168.1.23:7227@evil.example",
            "wss://user@192.168.1.23:7227",
            "wss://192.168.1.23:7227:7227",
            "wss://[::ffff:192.168.1.23]:7227",
            "wss://3232235799:7227",
            "wss://0xC0.0xA8.1.23:7227",
            "wss://١٩٢.168.1.23:7227",
            "wss://192.168.1.23:7227\n",
            "",
        )
        for (dial in refused) {
            assertFalse(dial, PairingPayload.dialAllowed(PairingPayload.LAN, dial))
            assertNull(dial, PairingPayload.lanHost(dial))
        }
        // The dials a JSON string can carry are also refused by parse.
        for (dial in refused.filterNot { it.contains('\n') }) {
            assertFalse(dial, PairingPayload.parse(qr(dial), now).ok)
        }
    }

    @Test
    fun aWifiCodeNeedsAWellFormedFingerprint() {
        val dial = "wss://192.168.1.23:7227"
        assertFalse(PairingPayload.parse(qr(dial, fingerprint = null), now).ok)
        assertFalse(PairingPayload.parse(qr(dial, fingerprint = ""), now).ok)
        assertFalse(PairingPayload.parse(qr(dial, fingerprint = "q".repeat(42)), now).ok)
        assertFalse(PairingPayload.parse(qr(dial, fingerprint = "q".repeat(44)), now).ok)
        assertFalse(PairingPayload.parse(qr(dial, fingerprint = "q".repeat(42) + "+"), now).ok)
        assertFalse(PairingPayload.parse(qr(dial, fingerprint = "q".repeat(42) + "/"), now).ok)
        assertFalse(PairingPayload.parse(qr(dial, fingerprint = "q".repeat(42) + "="), now).ok)
        assertTrue(PairingPayload.parse(qr(dial, fingerprint = "Aa0_-".repeat(8) + "Zz9"), now).ok)
    }

    @Test
    fun theOtherPurposesKeepTheirOwnDials() {
        val wifi = "wss://192.168.1.23:7227"
        assertFalse(PairingPayload.parse(qr(wifi, PairingPayload.PURPOSE), now).ok)
        assertFalse(PairingPayload.dialAllowed(PairingPayload.PURPOSE, wifi))
        // A Wi-Fi code cannot name the loopback hub.
        assertFalse(PairingPayload.parse(qr(PairingPayload.LOOPBACK, PairingPayload.LAN), now).ok)

        val usb = PairingPayload.parse(qr(PairingPayload.LOOPBACK, PairingPayload.PURPOSE, fingerprint = null), now)
        assertTrue(usb.ok)
        assertEquals("", usb.fingerprint)
        // A fingerprint on a code that does not use one is ignored, not stored.
        assertEquals("", PairingPayload.parse(qr(PairingPayload.LOOPBACK, PairingPayload.PURPOSE), now).fingerprint)
    }

    @Test
    fun thereIsNoRemotePhone() {
        // The purpose an earlier build gave relay codes pairs with no address, and the
        // addresses that relay used pair under no purpose.
        val relay = "fsb-device-relay"
        val internet = listOf(
            "wss://fsb-server.fly.dev/device",
            "wss://full-selfbrowsing.com/device",
            "ws://127.0.0.1:3847/device",
        )
        for (dial in internet + listOf(PairingPayload.LOOPBACK, "wss://192.168.1.23:7227")) {
            assertFalse(dial, PairingPayload.parse(qr(dial, relay), now).ok)
            assertFalse(dial, PairingPayload.parse(qr(dial, relay, fingerprint = null), now).ok)
            assertFalse(dial, PairingPayload.dialAllowed(relay, dial))
        }
        for (dial in internet) {
            for (purpose in listOf(PairingPayload.PURPOSE, PairingPayload.LAN)) {
                assertFalse("$purpose $dial", PairingPayload.parse(qr(dial, purpose), now).ok)
                assertFalse("$purpose $dial", PairingPayload.dialAllowed(purpose, dial))
            }
        }
    }

    @Test
    fun aPendingWifiPairKeepsTheFingerprint() {
        val dir = Files.createTempDirectory("fsb-pending-lan").toFile()
        val dial = "wss://192.168.1.23:7227"
        PendingPair.save(dir, "token-1", dial, PairingPayload.LAN, fingerprint = fp)
        val taken = PendingPair.take(dir)
        assertEquals(dial, taken?.dial)
        assertEquals(PairingPayload.LAN, taken?.purpose)
        assertEquals(fp, taken?.fingerprint)
        assertNull(PendingPair.take(dir))
    }

    @Test
    fun aPendingWifiPairWithoutAFingerprintIsDropped() {
        val dir = Files.createTempDirectory("fsb-pending-nofp").toFile()
        val dial = "wss://192.168.1.23:7227"
        PendingPair.save(dir, "token-2", dial, PairingPayload.LAN)
        assertFalse(File(dir, "fsb-pending-pair").exists())
        PendingPair.save(dir, "token-2", dial, PairingPayload.LAN, fingerprint = "short")
        assertFalse(File(dir, "fsb-pending-pair").exists())

        File(dir, "fsb-pending-pair").writeText("token=token-3\ndial=$dial\npurpose=${PairingPayload.LAN}\ndisplayName=\nexp=\n")
        assertNull(PendingPair.take(dir))
        File(dir, "fsb-pending-pair").writeText("token=token-4\ndial=$dial\npurpose=${PairingPayload.LAN}\ndisplayName=\nexp=\nfp=bad+value\n")
        assertNull(PendingPair.take(dir))

        // The cable code carries no fingerprint and still round-trips.
        PendingPair.save(dir, "token-5", PairingPayload.LOOPBACK, PairingPayload.PURPOSE, fingerprint = fp)
        val usb = PendingPair.take(dir)
        assertEquals(PairingPayload.LOOPBACK, usb?.dial)
        assertEquals("", usb?.fingerprint)
    }

    @Test
    fun aPendingPairFromAnEarlierBuildLoadsOnlyForTheCableOrWifi() {
        val dir = Files.createTempDirectory("fsb-pending-old").toFile()
        val file = File(dir, "fsb-pending-pair")
        // A relay code an earlier build kept while a permission was granted is dropped, not dialled.
        file.writeText("token=token-6\ndial=wss://fsb-server.fly.dev/device\npurpose=fsb-device-relay\ndisplayName=agent.example\nexp=\nfp=\n")
        assertNull(PendingPair.take(dir))
        assertFalse(file.exists())
        // A cable code from that build still loads. Its displayName line is ignored.
        file.writeText("token=token-7\ndial=${PairingPayload.LOOPBACK}\npurpose=${PairingPayload.PURPOSE}\ndisplayName=agent.example\nexp=\nfp=\n")
        val usb = PendingPair.take(dir)
        assertEquals(PairingPayload.LOOPBACK, usb?.dial)
        assertEquals(PairingPayload.PURPOSE, usb?.purpose)
        // And nothing saves a relay code now.
        PendingPair.save(dir, "token-8", "wss://fsb-server.fly.dev/device", "fsb-device-relay")
        assertFalse(file.exists())
    }

    @Test
    fun theTokenStoreKeepsTheFingerprintWithTheBinding() {
        val dir = Files.createTempDirectory("fsb-store-lan").toFile()
        val store = TokenStore(dir)
        store.write("secret-1", "device-1", 9_000L, "wss://192.168.1.23:7227", PairingPayload.LAN, fp)
        assertEquals(fp, store.readFingerprint())
        assertEquals("wss://192.168.1.23:7227", store.readDial())
        assertEquals(PairingPayload.LAN, store.readPurpose())
        assertEquals("secret-1", store.readSecret())

        store.write("secret-2", "device-2", 9_000L)
        assertNull(store.readFingerprint())
        assertFalse(File(dir, "fsb-device-session").readText().contains("fp="))
    }

    // Quick task 261226-0b3: the phone follows its computer to another address.

    @Test
    fun onlyAPrivateIpv4AddressWrittenPlainlyHasOctets() {
        assertEquals(listOf(192, 168, 1, 23), PairingPayload.privateOctets("192.168.1.23"))
        assertEquals(listOf(10, 0, 0, 0), PairingPayload.privateOctets("10.0.0.0"))
        assertEquals(listOf(172, 31, 255, 255), PairingPayload.privateOctets("172.31.255.255"))
        assertEquals(listOf(169, 254, 1, 1), PairingPayload.privateOctets("169.254.1.1"))
        for (host in listOf(
            "8.8.8.8", "172.32.0.1", "172.15.0.1", "100.64.0.1", "127.0.0.1", "192.168.1", "192.168.1.23.4",
            "192.168.01.23", "192.168.1.256", "192.168.1.-1", " 192.168.1.23", "192.168.1.23 ", "studio.local", "",
        )) {
            assertNull(host, PairingPayload.privateOctets(host))
        }
    }

    @Test
    fun aFoundAddressBecomesADialOnlyWithAPrivateAddressAndAPort() {
        assertEquals("wss://10.0.0.7:7227", PairingPayload.lanDial("10.0.0.7", 7227))
        assertEquals(7227, PairingPayload.lanPort("wss://192.168.1.23:7227"))
        assertEquals(9000, PairingPayload.lanPort("wss://172.16.4.4:9000"))
        for (dial in listOf("", "ws://192.168.1.23:7227", "wss://8.8.8.8:7227", "wss://192.168.1.23", PairingPayload.LOOPBACK)) {
            assertNull(dial, PairingPayload.lanPort(dial))
        }
        for ((host, port) in listOf("8.8.8.8" to 7227, "studio.local" to 7227, "10.0.0.7" to 0, "10.0.0.7" to 65536,
            "10.0.0.7:1" to 7227, "10.0.0.7/x" to 7227, "" to 7227)) {
            assertNull("$host:$port", PairingPayload.lanDial(host, port))
        }
        // What it makes is what the pairing code's own check accepts.
        assertTrue(PairingPayload.dialAllowed(PairingPayload.LAN, PairingPayload.lanDial("192.168.43.2", 7227)!!))
    }

    @Test
    fun aComputersNameOnTheNetworkIsOneLabelAndLocal() {
        for (name in listOf("Studio-Mac.local", "a.local", "host7.local", "${"a".repeat(63)}.local")) {
            assertTrue(name, PairingPayload.lanNameAllowed(name))
        }
        for (name in listOf(
            "", "local", ".local", "studio", "Studio-Mac.local.", "studio.locals", "studio.LOCAL", "a.b.local",
            "studio.example.com", "-studio.local", "studio-.local", "studio mac.local", "studio_mac.local",
            "st\u00fcdio.local", "${"a".repeat(64)}.local", "studio.local\nsecret=x", "10.0.0.7",
        )) {
            assertFalse(name, PairingPayload.lanNameAllowed(name))
        }
    }
}
