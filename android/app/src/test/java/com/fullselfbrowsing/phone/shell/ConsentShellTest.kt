package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ConsentShellTest {
    @Test
    fun consentCopyNamesTheFourFacts() {
        assertTrue(ConsentCopy.whatWillRun.isNotBlank())
        assertTrue(ConsentCopy.task.isNotBlank())
        assertTrue(ConsentCopy.allowedPackages.isNotBlank())
        assertTrue(ConsentCopy.duration.isNotBlank())
        val task = ConsentCopy.task.lowercase()
        assertTrue(task.contains("nearby"))
        assertTrue(task.contains("coding agent"))
        assertTrue(task.contains("stdio"))
    }

    @Test
    fun relayConsentNamesTheClientAndNearbyStaysNearby() {
        assertEquals("Nearby terminal", ConsentCopy.labelFor("fsb-device-pair", "agent.example"))
        assertEquals("agent.example", ConsentCopy.labelFor("fsb-device-relay", "agent.example"))
    }

    @Test
    fun wifiConsentNamesTheComputersAddress() {
        val label = ConsentCopy.labelFor("fsb-device-lan", "")
        assertEquals("Nearby terminal", label)
        // A Wi-Fi code cannot rename the agent. Only the relay carries a client name.
        assertEquals("Nearby terminal", ConsentCopy.labelFor("fsb-device-lan", "agent.example"))
        assertEquals(
            "A nearby coding agent over Wi-Fi at 192.168.1.23.",
            ConsentCopy.taskFor(label, "fsb-device-lan", "wss://192.168.1.23:7227"),
        )
        // A dial the allowlist refuses is never echoed into the consent text.
        assertEquals(ConsentCopy.task, ConsentCopy.taskFor(label, "fsb-device-lan", "wss://evil.example:7227"))
    }

    @Test
    fun theOtherTransportsKeepTheirTaskWording() {
        assertEquals(ConsentCopy.task, ConsentCopy.taskFor("Nearby terminal"))
        assertEquals(ConsentCopy.task, ConsentCopy.taskFor("Nearby terminal", "fsb-device-pair", "ws://127.0.0.1:7225"))
        assertEquals(
            "A remote coding agent over the relay.",
            ConsentCopy.taskFor("agent.example", "fsb-device-relay", "wss://fsb-server.fly.dev/device"),
        )
        // The cable code cannot borrow the Wi-Fi wording by naming a Wi-Fi dial.
        assertEquals(ConsentCopy.task, ConsentCopy.taskFor("Nearby terminal", "fsb-device-pair", "wss://192.168.1.23:7227"))
    }

    @Test
    fun aFailedWifiPairTellsThePersonToScanAFreshCode() {
        assertEquals("Could not reach the computer on this Wi-Fi. Scan a fresh code.", ConsentCopy.pairFailed)
        assertEquals(ConsentCopy.pairFailed, ConsentCopy.pairingStatus("Pairing request sent.", failed = true))
        assertEquals("Pairing request sent.", ConsentCopy.pairingStatus("Pairing request sent.", failed = false))
        assertEquals("", ConsentCopy.pairingStatus("", failed = false))
        assertEquals(ConsentCopy.pairFailed, ConsentCopy.reconnectingText(unreachable = true))
        assertEquals("The phone is reconnecting to the paired terminal.", ConsentCopy.reconnectingText(unreachable = false))
    }

    @Test
    fun wifiPairingAddsNoPermissionAndNoCleartextRule() {
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        assertFalse(manifest.contains("CHANGE_WIFI_MULTICAST_STATE"))
        assertFalse(manifest.contains("NEARBY_WIFI_DEVICES"))
        assertFalse(manifest.contains("ACCESS_FINE_LOCATION"))
        val network = repoFile("android/app/src/main/res/xml/network_security_config.xml").readText()
        // Cleartext stays limited to loopback. The Wi-Fi path is TLS.
        assertTrue(network.contains("127.0.0.1"))
        assertFalse(network.contains("192.168"))
        assertFalse(Regex("cleartextTrafficPermitted=\"true\"").findAll(network).count() > 1)
    }

    @Test
    fun productAccentIsNotTheOverlayAccent() {
        assertEquals("ff6b35", FsbTokens.productAccent)
        assertEquals("ff8c00", FsbTokens.overlayAccent)
        assertNotEquals(FsbTokens.productAccent, FsbTokens.overlayAccent)
        assertFalse(FsbTokens.dynamicColor)
    }

    @Test
    fun restrictedSettingsNamesTheAppInfoTap() {
        val copy = ConsentCopy.restrictedSettings.lowercase()
        assertTrue(copy.contains("app info"))
        assertTrue(copy.contains("allow restricted settings"))
        assertFalse(copy.contains("adb skips"))
        assertFalse(copy.contains("skips restricted"))
    }

    @Test
    fun serviceXmlHasTheRequiredFlags() {
        val xml = repoFile("android/app/src/main/res/xml/accessibility_service_config.xml").readText()
        assertTrue(xml.contains("canRetrieveWindowContent"))
        assertTrue(xml.contains("canPerformGestures"))
        assertTrue(xml.contains("canTakeScreenshot"))
        assertTrue(xml.contains("flagRetrieveInteractiveWindows"))
        assertTrue(xml.contains("flagReportViewIds"))
        assertFalse(xml.contains("is" + "Accessibility" + "Tool"))
        assertFalse(xml.contains("flagInputMethodEditor"))
        assertFalse(xml.contains("flagRequest" + "FilterKeyEvents"))
    }

    @Test
    fun manifestQueriesLauncherAndKeepsCleartextLocal() {
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        assertTrue(manifest.contains("com.fullselfbrowsing.phone"))
        assertTrue(manifest.contains("android.intent.action.MAIN"))
        assertTrue(manifest.contains("android.intent.category.LAUNCHER"))
        assertTrue(manifest.contains("connectedDevice"))
        assertTrue(manifest.contains("accessibility_service_config"))
        assertFalse(manifest.contains("usesCleartextTraffic"))
        assertFalse(manifest.contains("is" + "Accessibility" + "Tool"))
        assertFalse(manifest.contains("QUERY_" + "ALL_" + "PACKAGES"))
    }

    @Test
    fun cameraSettingsAreOpenedUnderTheSamePermissionFlagAsThePrompt() {
        // App info's Permissions page is the permission controller, which would otherwise stop the agent.
        val scan = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt").readText()
        val opener = scan.substringAfter("private fun openCameraSettings()").substringBefore("\n    }\n")
        val flag = opener.indexOf("awaitingCameraPermission = true")
        val launch = opener.indexOf("ACTION_APPLICATION_DETAILS_SETTINGS")
        assertTrue(flag >= 0 && launch > flag)
        assertEquals(1, Regex("ACTION_APPLICATION_DETAILS_SETTINGS").findAll(scan).count())
        assertTrue(scan.contains("if (needsSettings) openCameraSettings() else requestCamera()"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root")
            ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
