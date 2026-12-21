package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The phone's owner can take a screenshot of every screen in the app but the vault, the debug test lock screen and
 * Settings' test PIN while it is shown. The Lock screen PIN is typed and shown only in the Vault tab, under its block;
 * Settings shows only its status (quick task 261216-tr0, plan 2). The agent still cannot capture: its capture is
 * refused in the accessibility service, and the recent apps card is blank.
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
            "ConsentActivity", "PairScanActivity", "ConfirmationActivity", "ReplyGrantActivity",
        )))
        for (screen in screens) {
            val source = repoFile("$shell/$screen.kt").readText()
            // Exactly one of the two, so a new screen cannot be added without choosing.
            assertTrue(screen, source.contains(secureFlag) != source.contains(recentsCall))
        }
    }

    @Test
    fun theVaultAndTheTestLockAreTheOnlyScreensTheOwnerCannotCapture() {
        val main = repoFile("android/app/src/main/java")
        val secure = main.walk().filter { it.isFile && it.readText().contains(secureFlag) }.map { it.name }.toList()
        // Quick task 261216-tr0, plan 2 (P-10): the Lock screen PIN is typed and shown in the Vault tab, under its
        // block. Settings' row only reads its status, so it takes no digits, needs no block, and writes no copy.
        assertEquals(listOf("TestLockActivity.kt", "TestPinRow.kt", "VaultTab.kt"), secure.sorted())
        val lockPin = repoFile("$shell/LockPinRow.kt").readText()
        for (never in listOf("FLAG_SECURE", "OutlinedTextField", "LockPinVault.sync(", "LockPinVault.clear(")) {
            assertFalse(never, lockPin.contains(never))
        }
        // The Vault tab blocks capture while it is shown and lifts the block when it leaves the screen.
        val tab = repoFile("$shell/VaultTab.kt").readText()
        assertTrue(tab.contains("activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)"))
        assertTrue(tab.contains("onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }"))
        // Quick task 261216-j18: the debug test lock screen, and Settings' test PIN while it is shown, do the same.
        val testLock = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/session/TestLockActivity.kt").readText()
        assertTrue(testLock.contains("window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)"))
        val pin = repoFile("$shell/TestPinRow.kt").readText()
        assertTrue(pin.contains("activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)"))
        assertEquals(1, Regex(Regex.escape("DisposableEffect(")).findAll(pin).count())
        assertTrue(pin.indexOf("if (shown || held) {") in 0 until pin.indexOf("DisposableEffect("))
        // The flag goes when the effect leaves, and the digits stop waiting on it first.
        val dispose = pin.substringAfter("onDispose {\n").substringBefore("\n            }\n")
        assertEquals(
            listOf("secured = false", "activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)"),
            dispose.lines().map { it.trim() },
        )
        // Review B-IN-04: turning Show test PIN off removes the digits at once and keeps the effect, and so the flag,
        // for two more frames, so a frame without the digits is drawn before the flag goes.
        val hold = pin.substringAfter("LaunchedEffect(shown) {").substringBefore("\n    }\n")
        assertTrue(hold.contains("if (shown) {\n            held = true"))
        val late = hold.substringAfter("} else if (held) {")
        assertEquals(2, Regex(Regex.escape("withFrameNanos {}")).findAll(late).count())
        assertTrue(late.lastIndexOf("withFrameNanos {}") in 0 until late.indexOf("held = false"))
        assertTrue(pin.contains("if (shown && secured) {"))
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
        assertTrue(refusal >= 0 && refusal < capture.indexOf("captureSink?.invoke("))
    }

    @Test
    fun theAgentsScreenshotHidesTheOverlayUnlessItAsksForIt() {
        val root = "android/app/src/main/java/com/fullselfbrowsing/phone"
        val service = repoFile("$root/PhoneAccessibilityService.kt").readText()
        val sink = service.substringAfter("perception.captureSink = { overlays, part ->").substringBefore("perception.sheetVisible")
        assertTrue(sink.contains("badge.quietly(request)"))
        assertTrue(sink.contains("if (overlays) layerOnly else quiet"))
        val perception = repoFile("$root/act/Perception.kt").readText()
        assertTrue(perception.contains("EnvelopeCodec.flag(raw, \"include_fsb_overlays\")"))
        assertEquals(2, Regex("""captureSink\?\.invoke\(overlays, part\)""").findAll(perception).count())
        val grab = repoFile("$root/act/ScreenshotGrab.kt").readText()
            .substringAfter("fun grab(").substringBefore("internal fun still(")
        assertTrue(grab.contains("quietly { resume ->"))
        assertTrue(grab.contains("gate.stamp()"))
        // The pill is cleared along with the glow, and comes back afterwards.
        val quiet = repoFile("$root/indicator/OverlayBadge.kt").readText()
            .substringAfter("internal fun quietly(").substringBefore("\n    fun show(")
        assertTrue(quiet.contains("val drawn = pill?.takeIf { it.isShown }"))
        assertTrue(quiet.contains("listOfNotNull(surface, drawn)"))
        assertTrue(quiet.contains("it.alpha = 0f"))
        assertTrue(quiet.contains("it.alpha = 1f"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root")
            ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
