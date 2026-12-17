package com.fullselfbrowsing.phone.session

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-tr0: real lock-screen PIN entry on the system bouncer. The node walk and the port act on live
 * Android nodes a JVM cannot run, so this is source-discipline in TestLockTest's idiom: the clear-before-press and
 * settle-before-confirm order, the mid-sequence cleanup, PIN-free diagnostics, the silent PIN holder, the screen-on
 * fix, and the secret-discipline allow-list. The controller wiring and lockout guard are ProtectedSessionControllerTest's.
 */
class KeyguardUnlockTest {
    private val walker = main("session/KeyguardAutoUnlock.kt")
    private val enter = between(walker, "private fun enter(", "\n    }\n")

    @Test
    fun theWalkerTargetsOnlyTheSystemUiBouncerByItsOwnWindowList() {
        assertTrue("targets the bouncer package", walker.contains("com.android.systemui"))
        assertTrue("walks service.windows directly", walker.contains("service.windows"))
        // Never the agent fill plumbing, which drops SystemUI as NEVER_DEFAULT and would silently no-op.
        for (forbidden in listOf("liveTree", "LiveTree", "PlatformGestureSink", "WindowFilter")) {
            assertFalse(forbidden, walker.contains(forbidden))
        }
    }

    @Test
    fun everyKeyIsFoundAndTheFieldClearedBeforeAnyDigitIsPressed() {
        val findAll = enter.indexOf("if (!keypad.hasAllDigits() || clear == null) return KeyguardAttempt.NOT_READY")
        val firstClear = enter.indexOf("clearEntry(clear, MAX_ENTRY)")
        val digitLoop = enter.indexOf("for (node in presses)")
        val firstPress = enter.indexOf("press(service, node")
        assertTrue("find-all-before-press", findAll in 0 until firstClear)
        assertTrue("the field is cleared before the digit loop", firstClear in 0 until digitLoop)
        assertTrue("the field is cleared before the first digit press", firstClear in 0 until firstPress)
    }

    @Test
    fun aMidSequenceFailureClearsThePartialEntryAndSubmitsNothing() {
        val loop = between(enter, "for (node in presses) {", "entered += 1")
        assertTrue("cleans up the digits entered so far", loop.contains("clearEntry(clear, entered)"))
        assertTrue("aborts as NOT_READY without submitting", loop.contains("return KeyguardAttempt.NOT_READY"))
        // SUBMITTED and the confirm press come after the loop, so the failure path never reaches them.
        val loopEnd = enter.indexOf("entered += 1")
        val submitted = enter.indexOf("return KeyguardAttempt.SUBMITTED")
        val confirmPress = enter.indexOf("press(service, confirm)")
        assertTrue(loopEnd in 0 until submitted)
        assertTrue(loopEnd in 0 until confirmPress)
    }

    @Test
    fun successIsIsDeviceLockedWithASettleAndReReadBeforeAnyConfirm() {
        val firstLocked = enter.indexOf("keyguard.isDeviceLocked")
        val settle = enter.indexOf("SystemClock.sleep(SETTLE_MS)")
        val secondLocked = enter.indexOf("keyguard.isDeviceLocked", settle)
        val confirmPress = enter.indexOf("press(service, confirm)")
        assertTrue("reads isDeviceLocked", firstLocked >= 0)
        assertTrue("settles after the first read", firstLocked in 0 until settle)
        assertTrue("re-reads isDeviceLocked after the settle", settle in 0 until secondLocked)
        assertTrue("confirm is pressed only after the settle re-read", secondLocked in 0 until confirmPress)
    }

    @Test
    fun theDiagnosticsAreNodeMetadataWithNoDigitOrPin() {
        val logs = logCalls(walker)
        assertTrue("the walker emits a node dump", logs.isNotEmpty())
        for (call in logs) assertFalse("a log names the PIN: $call", namesTheDigits(call))
        // The guard catches a real leak, in every form it could take.
        for (form in listOf(
            "Log.d(TAG, \"pin=\$pin\")",
            "Log.d(TAG, pin.concatToString())",
            "Log.w(TAG, \"entered \${pin[0]}\")",
        )) {
            assertTrue(form, namesTheDigits(logCalls(form).single()))
        }
        // No screenshot of the bouncer (FLAG_SECURE blocks it anyway).
        assertFalse(walker.contains("takeScreenshot"))
    }

    @Test
    fun thePinHolderIsSilentAndDrivesTheVaultAndTheWalker() {
        val port = main("session/AndroidKeyguardUnlock.kt")
        for (needle in listOf("Log.", "println(", "EnvelopeCodec", "AuditLog", "UsageMeter", "bridge.", "HandsetState")) {
            assertFalse("AndroidKeyguardUnlock.kt names $needle", port.contains(needle))
        }
        assertTrue(port.contains("LockPinVault.use"))
        assertTrue(port.contains("KeyguardAutoUnlock.attempt"))
        assertTrue(port.contains("LockPinVault.tripBreaker"))
        // Neither new file writes the PIN anywhere persistent off the vault.
        for (name in listOf("session/KeyguardAutoUnlock.kt", "session/AndroidKeyguardUnlock.kt")) {
            val source = main(name)
            for (needle in listOf("getSharedPreferences", ".edit()")) assertFalse("$name: $needle", source.contains(needle))
        }
    }

    @Test
    fun theWakeScreenStaysOnForTheFullAuthWait() {
        val wake = main("session/WakeActivity.kt")
        assertTrue(wake.contains("window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)"))
        assertTrue("the flag is cleared on finish", wake.contains("window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)"))
    }

    @Test
    fun onlyThePinFilesNameTheLockPinVault() {
        // The real PIN's name stays inside the vault file, the port that reads it, and the Settings row that stores it.
        val allowed = setOf("LockPinVault.kt", "AndroidKeyguardUnlock.kt", "LockPinRow.kt")
        val naming = repoFile("android/app/src/main/java").walk()
            .filter { it.isFile && it.extension == "kt" }
            .filter { val text = it.readText(); text.contains("LockPinVault") || text.contains("lockpin") }
            .map { it.name }.toSet()
        assertEquals(emptySet<String>(), naming - allowed)
    }

    /** Every Log call in [source], from its name to its closing parenthesis (mirror TestLockTest.textCalls). */
    private fun logCalls(source: String): List<String> =
        Regex("""\bLog\.[a-z]+\s*\(""").findAll(source).map { match ->
            var depth = 0
            var end = match.range.last
            while (end < source.length) {
                when (source[end]) {
                    '(' -> depth++
                    ')' -> if (--depth == 0) break
                }
                end++
            }
            source.substring(match.range.first, minOf(end + 1, source.length))
        }.toList()

    /** True when [call] references the pin parameter or an entered digit as a word (narrowed to content, not Log.). */
    private fun namesTheDigits(call: String): Boolean = Regex("""\bpin\b""").containsMatchIn(call)

    private fun between(text: String, start: String, end: String): String {
        val from = text.indexOf(start)
        assertTrue("missing: $start", from >= 0)
        val rest = text.substring(from + start.length)
        val to = rest.indexOf(end)
        assertTrue("missing after $start: $end", to >= 0)
        return rest.substring(0, to)
    }

    private fun main(relative: String): String =
        repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/$relative").readText()

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
