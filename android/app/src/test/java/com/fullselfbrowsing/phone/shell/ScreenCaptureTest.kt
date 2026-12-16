package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The phone's owner can take a screenshot of every screen in the app but the vault. The agent
 * still cannot: its capture is refused in the accessibility service, and the recent apps card is blank.
 */
class ScreenCaptureTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val secureFlag = "LayoutParams.FLAG_SECURE"
    private val recentsCall = "blankRecentsPreview()"

    @Test
    fun everyScreenEitherBlocksCaptureOrBlanksItsRecentsCard() {
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        val screens = Regex("""<activity\s+android:name="com\.fullselfbrowsing\.phone\.shell\.(\w+)"""")
            .findAll(manifest).map { it.groupValues[1] }.toList()
        assertTrue(screens.containsAll(listOf(
            "ConsentActivity", "PairScanActivity", "ConfirmationActivity", "ReplyGrantActivity", "VaultActivity",
        )))
        for (screen in screens) {
            val source = repoFile("$shell/$screen.kt").readText()
            // Exactly one of the two, so a new screen cannot be added without choosing.
            assertTrue(screen, source.contains(secureFlag) != source.contains(recentsCall))
        }
    }

    @Test
    fun theVaultIsTheOnlyScreenTheOwnerCannotCapture() {
        val main = repoFile("android/app/src/main/java")
        val secure = main.walk().filter { it.isFile && it.readText().contains(secureFlag) }.map { it.name }.toList()
        assertEquals(listOf("VaultActivity.kt"), secure)
        val vault = repoFile("$shell/VaultActivity.kt").readText()
        assertTrue(vault.contains("window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)"))
        for (screen in listOf("ConsentActivity", "PairScanActivity", "ConfirmationActivity", "ReplyGrantActivity")) {
            assertTrue(screen, repoFile("$shell/$screen.kt").readText().contains(recentsCall))
        }
    }

    @Test
    fun theRecentsCardIsBlankedFromAndroid13() {
        val helper = repoFile("$shell/RecentsPreview.kt").readText()
            .substringAfter("internal fun Activity.blankRecentsPreview()")
        assertTrue(helper.contains("Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU"))
        assertTrue(helper.contains("setRecentsScreenshotEnabled(false)"))
    }

    @Test
    fun theAgentsCaptureStillRefusesEveryScreen() {
        // Without the secure flag on these screens, these checks alone keep the agent's screenshot off them.
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        val visible = service.substringAfter("private fun deviceUiVisible(): Boolean =").substringBefore("\n\n")
        for (screen in listOf("vaultSurfaceProtected()", "ReplyGrantActivity.isShowing()", "ConsentActivity.showing", "PairScanActivity.showing")) {
            assertTrue(screen, visible.contains(screen))
        }
        // The confirmation sheet is gateVisible.
        assertTrue(service.contains("perception.sheetVisible = { gateVisible || deviceUiVisible() }"))
        val sink = service.substringAfter("perception.captureSink = {").substringBefore("perception.sheetVisible")
        // Checked before the grab and again after it.
        assertEquals(2, Regex("""deviceUiVisible\(\)""").findAll(sink).count())
        val still = service.substringAfter("private fun stillRefusal(): String? {").substringBefore("\n    }\n")
        assertTrue(still.contains("pkg == packageName"))
        assertTrue(still.contains("deviceUiVisible()"))
        assertTrue(still.contains("ConfirmationActivity.isShowing()"))
        val capture = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/act/Perception.kt").readText()
            .substringAfter("private fun capture(raw: String): PerceptionResult {")
        val refusal = capture.indexOf("if (sheetVisible())")
        assertTrue(refusal >= 0 && refusal < capture.indexOf("captureSink?.invoke()"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root")
            ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
