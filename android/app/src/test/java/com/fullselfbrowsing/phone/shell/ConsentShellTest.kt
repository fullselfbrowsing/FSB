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
    fun everyPairingIsWithANearbyTerminal() {
        assertEquals("Nearby terminal", ConsentCopy.agentLabel)
    }

    @Test
    fun wifiConsentNamesTheComputersAddress() {
        assertEquals(
            "A nearby coding agent over Wi-Fi at 192.168.1.23.",
            ConsentCopy.taskFor("fsb-device-lan", "wss://192.168.1.23:7227"),
        )
        // A dial the allowlist refuses is never echoed into the consent text.
        assertEquals(ConsentCopy.task, ConsentCopy.taskFor("fsb-device-lan", "wss://evil.example:7227"))
    }

    @Test
    fun theOtherTransportsKeepTheirTaskWording() {
        assertEquals(ConsentCopy.task, ConsentCopy.taskFor())
        assertEquals(ConsentCopy.task, ConsentCopy.taskFor("fsb-device-pair", "ws://127.0.0.1:7225"))
        // There is no remote wording: the relay's purpose gets the nearby sentence like any other.
        assertEquals(ConsentCopy.task, ConsentCopy.taskFor("fsb-device-relay", "wss://fsb-server.fly.dev/device"))
        assertFalse(ConsentCopy.taskFor("fsb-device-relay", "wss://fsb-server.fly.dev/device").contains("remote"))
        // The cable code cannot borrow the Wi-Fi wording by naming a Wi-Fi dial.
        assertEquals(ConsentCopy.task, ConsentCopy.taskFor("fsb-device-pair", "wss://192.168.1.23:7227"))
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
        // App info's Permissions page is the permission controller, so agent requests are refused while it shows.
        val scan = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt").readText()
        val opener = scan.substringAfter("private fun openCameraSettings()").substringBefore("\n    }\n")
        val flag = opener.indexOf("awaitingCameraPermission = true")
        val launch = opener.indexOf("ACTION_APPLICATION_DETAILS_SETTINGS")
        assertTrue(flag >= 0 && launch > flag)
        assertEquals(1, Regex("ACTION_APPLICATION_DETAILS_SETTINGS").findAll(scan).count())
        assertTrue(scan.contains("if (needsSettings) openCameraSettings() else requestCamera()"))
    }

    @Test
    fun theBlockedSummarysLabelPromisesOnlyWhatTheRulesDo() {
        // Review IN-08: the summary names apps the owner can switch under Rules, which a launcher icon can still open.
        // Quick task 261216-9nc moved the row from the deleted Bound page to the control panel's Overview.
        val consent = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt").readText()
        val panel = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt").readText()
        assertTrue(panel.contains("\"Kept from the agent\" to blockedSummary"))
        assertFalse(consent.contains("Never opened by the agent"))
        assertFalse(panel.contains("Never opened by the agent"))
        val readme = repoFile("README.md").readText()
        assertFalse(readme.contains("new apps follow a default"))
        assertTrue(readme.contains("an app you have not set follows a default you choose"))
        // Quick task 261216-pn4: every app is Auto out of the box, nothing is blocked, and the shade's limit is
        // stated once, in the README.
        assertFalse(readme.contains("The permission screen and the package installer are always blocked."))
        assertTrue(readme.contains("Off or Ask"))
        assertEquals(1, readme.lines().count { it.contains("shade") })
        assertTrue(ConsentCopy.allowedPackages.contains("Off or Ask"))
        assertFalse(ConsentCopy.allowedPackages.contains("always blocked"))
        assertFalse(ConsentCopy.allowedPackages.contains("start Off"))
        assertFalse(consent.contains("a blocked app comes to the front"))
        val ask = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt").readText()
        assertFalse(ask.contains("always blocked"))
        assertFalse(ask.contains("would stop the agent"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root")
            ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
