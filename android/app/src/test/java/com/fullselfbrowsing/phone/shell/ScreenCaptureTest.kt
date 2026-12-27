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
 * refused in the accessibility service, and the recent apps card is blank. Before Android 13, which can blank that
 * card only with FLAG_SECURE, the onboarding's finder is also secure while it holds a frozen pairing code (review
 * IN-58).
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
            "ConsentActivity", "ConfirmationActivity", "ReplyGrantActivity",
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
        val secure = main.walk().filter { it.isFile && it.readText().contains(secureFlag) }.map { it.name }.toSet()
        // RecentsPreview.kt holds the flag only for a frozen pairing code before Android 13 (review IN-58), below.
        assertEquals(setOf("VaultTab.kt", "RecentsPreview.kt"), secure)
        // Quick task 261216-tr0, plan 2 (P-10): the Lock screen PIN is typed and shown only inside the Vault tab, under
        // its block, dialogs included. Phase 11, step 8, moved its switch there too, so Settings names none of it.
        val shows = main.walk().filter { it.isFile && Regex("""(?<!fun )(UnlockSwitch|DevicePinRow|PinDialogs)\(""").containsMatchIn(it.readText()) }
            .map { it.name }.toSet()
        assertEquals(setOf("VaultTab.kt", "VaultCards.kt"), shows)
        assertFalse(repoFile("$shell/SettingsTab.kt").readText().contains("DevicePin"))
        // The Vault tab blocks capture while it is shown and lifts the block when it leaves the screen.
        val tab = repoFile("$shell/VaultTab.kt").readText()
        assertTrue(tab.contains("activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)"))
        assertTrue(tab.contains("onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }"))
        for (screen in listOf("ConsentActivity", "ConfirmationActivity", "ReplyGrantActivity")) {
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
    fun beforeAndroid13AFrozenPairingCodeKeepsTheWindowSecure() {
        // Review IN-58: the code the finder freezes at a read is a live token for up to 60 s, and before Android 13 only
        // FLAG_SECURE keeps it off the recent apps card. Only there, and only while the frame is held.
        for (sdk in 30..32) {
            assertTrue("$sdk", RecentsCard.secure(sdk, held = true))
            assertFalse("$sdk", RecentsCard.secure(sdk, held = false))
        }
        for (sdk in listOf(33, 34, 36, 37)) assertFalse("$sdk", RecentsCard.secure(sdk, held = true))
        // Added and cleared by the same effect, keyed on whether it is on, so a frame let go, or a Pair step that
        // leaves, clears it. The activity and the scanner hold no flag of their own.
        val preview = repoFile("$shell/RecentsPreview.kt").readText()
        val keep = preview.substringAfter("internal fun KeepCodeOffRecents(held: Boolean) {").substringBefore("\n}\n")
        assertTrue(keep.contains("val secure = RecentsCard.secure(Build.VERSION.SDK_INT, held)"))
        assertTrue(keep.contains("DisposableEffect(activity, secure) {\n" +
            "        if (secure) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)\n" +
            "        onDispose { if (secure) activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }"))
        assertEquals(1, Regex("addFlags\\(").findAll(preview).count())
        // Held is the frozen frame itself: Found or Bad on Pair, and on its flight to Allow until it is let go.
        val main = repoFile("android/app/src/main/java")
        val callers = main.walk().filter { it.isFile && it.readText().contains("KeepCodeOffRecents(held") }.map { it.name }.toSet()
        assertEquals(setOf("OnboardingPair.kt", "RecentsPreview.kt"), callers)
        assertTrue(repoFile("$shell/OnboardingPair.kt").readText().contains("    KeepCodeOffRecents(held = model.frozen != null)\n"))
        for (screen in listOf("ConsentActivity.kt", "OnboardingScanner.kt")) {
            assertFalse(screen, repoFile("$shell/$screen").readText().contains("FLAG_SECURE"))
        }
    }

    @Test
    fun theAgentsCaptureStillRefusesEveryScreen() {
        // Without the secure flag on these screens, these checks alone keep the agent's screenshot off them.
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        val visible = service.substringAfter("private fun deviceUiVisible(): Boolean =").substringBefore("\n\n")
        for (screen in listOf("vaultSurfaceProtected()", "ReplyGrantActivity.isShowing()", "ConsentActivity.showing")) {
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
        // The pill, the voice pill as well, is cleared along with the glow, and comes back afterwards.
        val quiet = repoFile("$root/indicator/OverlayBadge.kt").readText()
            .substringAfter("internal fun quietly(").substringBefore("\n    fun show(")
        assertTrue(quiet.contains("val drawn = listOfNotNull(pill, voicePill).filter { it.isShown }"))
        assertTrue(quiet.contains("listOfNotNull(surface) + drawn"))
        assertTrue(quiet.contains("it.alpha = 0f"))
        assertTrue(quiet.contains("it.alpha = 1f"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root")
            ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
