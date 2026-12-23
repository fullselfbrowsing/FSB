package com.fullselfbrowsing.phone.session

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-tr0: real lock-screen PIN entry on the system bouncer. The node walk and the port act on live
 * Android nodes a JVM cannot run, so this is source-discipline: the clear-before-press and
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
    fun theAttemptLatchFiresAfterTheClearAndBeforeTheFirstDigitPress() {
        // tr0 BL-02: the breaker latch is set the instant before the first physical digit, never after the press.
        val clear = enter.indexOf("clearEntry(clear, MAX_ENTRY)")
        val latch = enter.indexOf("onAttempt()")
        val firstPress = enter.indexOf("press(service, node")
        assertTrue("latched after the field is cleared", clear in 0 until latch)
        assertTrue("latched before the first digit press", latch in 0 until firstPress)
    }

    @Test
    fun aDigitIsAcceptedOnlyFromAClickableKeyWhoseGlyphIsOneDigit() {
        // tr0 BL-03(a) + device finding 1: a digit comes only from a CLICKABLE key (never the entry field), read from
        // the key itself (stock Button) or from exactly one enclosed single-digit TextView (One UI's ViewGroup keycap).
        // The clock ("9:41"), notifications and non-clickable text can never win a digit slot.
        assertTrue("digit requires clickable and not the entry field", walker.contains("if (clickable && !isEntryNode) (digitOf(desc, text) ?: enclosedSingleDigit(node)) else null"))
        assertTrue("entry-ness is decided once, before digit detection", walker.contains("val isEntryNode = isEntry(node, cls, id)"))
        assertTrue("exactly one trimmed ASCII digit", walker.contains("if (s.length == 1 && s[0] in '0'..'9') return s[0]"))
        assertTrue("the full 0-9 set is required", walker.contains("(0..9).all { digits.containsKey('0' + it) }"))
        // The Button-only gate is gone; so are the old loose matchers.
        assertFalse("no Button-class digit gate", walker.contains("cls == BUTTON"))
        assertFalse("no leading-digit-then-nondigit match", walker.contains("s[1] !in '0'..'9'"))
        assertFalse("no resource-id digit regex", walker.contains("key|digit|num|pin"))
    }

    @Test
    fun anEnclosedDigitIsTakenOnlyFromExactlyOneSingleDigitTextView() {
        // tr0 device finding 1: One UI's key is a clickable ViewGroup whose glyph is a non-clickable TextView child.
        // The scan is bounded and refuses anything but a lone single-digit TextView, so a grid container that encloses
        // several keys can never be mapped to one digit, and a keycap with two digit glyphs is rejected.
        val fn = between(walker, "private fun enclosedSingleDigit(", "private fun digitOf(")
        assertTrue("only TextView descendants carry an enclosed digit", fn.contains("className?.toString()?.endsWith(\"TextView\") == true"))
        assertTrue("two different enclosed digits are rejected", fn.contains("if (found != null && found != d) return null"))
        assertTrue("the subtree scan is bounded", fn.contains("if (++seen > MAX_SUBTREE) return null"))
        assertTrue("MAX_SUBTREE is defined", walker.contains("private const val MAX_SUBTREE ="))
        assertTrue("its own node copies are recycled", fn.contains("child.recycle()"))
    }

    @Test
    fun aPressThatDoesNotAdvanceTheEntryIsAbandonedNotSubmitted() {
        // tr0 BL-03(b): a dispatched click / completed gesture is not proof a digit landed; verify progress where it is readable.
        assertTrue("non-empty after clear is abandoned before latching", enter.contains("if (baseline != null && baseline != 0) return KeyguardAttempt.NOT_READY"))
        assertTrue("each press must grow the count by one", enter.contains("if (baseline != null && progressOf(keypad.entry) != baseline + entered)"))
        assertTrue("a failed-to-advance press clears and aborts", enter.contains("clearEntry(clear, MAX_ENTRY)"))
        // CR-01: confirm/OK is pressed only on a POSITIVELY-confirmed full entry; a null progress count is not proof.
        assertTrue("confirm gated on a confirmed full entry", enter.contains("entryHoldsFullPin(keypad.entry, baseline, pin.size)"))
        assertTrue("the re-scan OK is gated on the fresh tree's full entry", enter.contains("entryHoldsFullPin(after.entry, baseline, pin.size)"))
        assertTrue("a null count is never treated as a full entry", walker.contains("baseline != null && progressOf(entry) == baseline + size"))
        assertFalse("the vacuous null-count branch is gone", walker.contains("baseline == null || progressOf"))
        // progressOf reads a FRESH node and returns a count only, never the entered value.
        assertTrue(walker.contains("runCatching { entry.refresh() }"))
    }

    @Test
    fun theConfirmAndClearMatchersAreExactNotLooseSubstrings() {
        // tr0 WR-02: no substring scan that would bind to the "Enter PIN" label or the entry field.
        assertFalse("no loose enter substring", walker.contains("\"enter\" in hay"))
        assertFalse("no loose clear substring", walker.contains("\"clear\" in hay"))
        assertFalse("no loose delete substring", walker.contains("\"delete\" in hay"))
        assertTrue("clear requires clickable", walker.contains("clear == null && clickable && isClear(desc, text, id)"))
        assertTrue("confirm requires clickable", walker.contains("confirm == null && clickable && isConfirm(desc, text, id)"))
        assertTrue("exact word match", walker.contains("if (s in words) return true"))
    }

    @Test
    fun theOkAndClearKeysAreKnownByTheirIdsInAnyLanguage() {
        // Quick task 261223-4ut: the labels follow the phone's language, the ids do not. key_enter_text and
        // delete_button are what the owner's S24 (One UI) logged on 2026-12-21, key_enter is stock Android's.
        fun id(name: String) = "com.android.systemui:id/$name"
        for (name in listOf("key_enter_text", "key_enter")) {
            assertTrue(name, KeyguardAutoUnlock.isConfirm("확인, 버튼", "확인", id(name)))
            assertTrue(name, KeyguardAutoUnlock.isConfirm(null, null, id(name)))
            assertFalse(name, KeyguardAutoUnlock.isClear("확인, 버튼", "확인", id(name)))
        }
        assertTrue(KeyguardAutoUnlock.isClear("삭제", null, id("delete_button")))
        assertFalse(KeyguardAutoUnlock.isConfirm("삭제", null, id("delete_button")))
        // The English words still find a key whose id is not known.
        assertTrue(KeyguardAutoUnlock.isConfirm("OK, Button", "OK", null))
        assertTrue(KeyguardAutoUnlock.isClear("Delete", null, null))
        // Nothing else on the lock screen is either key, a longer id that only begins like one included.
        for (name in (0..9).map { "key$it" } + listOf("digit_text", "pinEntry", "emergency_call_button",
            "device_entry_icon_view", "keyguard_message_area", "key_enter_text_container")) {
            assertFalse(name, KeyguardAutoUnlock.isConfirm("Enter PIN", "Enter PIN", id(name)))
            assertFalse(name, KeyguardAutoUnlock.isClear("Enter PIN", "Enter PIN", id(name)))
        }
        assertFalse(KeyguardAutoUnlock.isConfirm(null, null, null))
        assertFalse(KeyguardAutoUnlock.isClear(null, null, null))
    }

    @Test
    fun theWindowWalkKeepsLookingPastANotReadySystemUiWindow() {
        // tr0 WR-01: the bouncer may be a later systemui window; only SUBMITTED stops the loop, a NOT_READY continues.
        val attempt = between(walker, "fun attempt(service:", "private fun enter(")
        assertTrue("only SUBMITTED returns out of the loop", attempt.contains("== KeyguardAttempt.SUBMITTED) {"))
        assertFalse("never returns enter()'s result straight out of the loop", attempt.contains("return enter("))
    }

    @Test
    fun theDiagnosticsAreNodeMetadataWithNoDigitOrPin() {
        val logs = logCalls(walker)
        assertTrue("the walker emits a node dump", logs.isNotEmpty())
        for (call in logs) assertFalse("a log names the PIN: $call", namesTheDigits(call))
        // The guard catches a real leak, in every form it could take (strengthened per review IN-03-B).
        for (form in listOf(
            "Log.d(TAG, \"pin=\$pin\")",
            "Log.d(TAG, pin.concatToString())",
            "Log.w(TAG, \"entered \${pin[0]}\")",
            "Log.d(TAG, \"field=\${node.text}\")",
            "Log.d(TAG, \"desc=\${node.contentDescription}\")",
            "Log.d(TAG, \"d=\${digits[2]}\")",
        )) {
            assertTrue(form, namesTheDigits(logCalls(form).single()))
        }
        // The PIN-free metadata the walker does emit — a key COUNT, not a digit — is not a false positive.
        assertFalse("a key count is not a leak", namesTheDigits("Log.d(TAG, \"keys found=\${keypad.digitCount}\")"))
        // No screenshot of the bouncer (FLAG_SECURE blocks it anyway).
        assertFalse(walker.contains("takeScreenshot"))
    }

    @Test
    fun theRealPinGateIsTrueOnlyWhenEveryGuardHolds() {
        // tr0 WR-01-B: the single boolean that decides whether FSB types the owner's REAL PIN. Table-test all 16
        // combinations so dropping any conjunct (e.g. leaving only wakeForAgent) fails here instead of silently
        // entering the PIN whenever "Allow agent to wake phone" is on.
        for (mask in 0 until 16) {
            val wake = mask and 1 != 0
            val auto = mask and 2 != 0
            val has = mask and 4 != 0
            val tripped = mask and 8 != 0
            val expected = wake && auto && has && !tripped
            assertEquals("mask=$mask", expected, AndroidKeyguardUnlock.gate(wake, auto, has, tripped))
        }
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
        // The real PIN's name stays inside the copy's own file, the port that reads it, the Settings row that shows its
        // status, and the vault store whose reconcile is the copy's one writer (quick task 261216-tr0, plan 2). WakeReady
        // asks whether there is one that has not failed, and never for the PIN (quick task 261223-30e).
        val allowed = setOf("LockPinVault.kt", "AndroidKeyguardUnlock.kt", "LockPinRow.kt", "VaultStore.kt", "WakeReady.kt")
        assertEquals(setOf("has", "breakerTripped"),
            Regex("LockPinVault\\.(\\w+)\\(").findAll(main("session/WakeReady.kt")).map { it.groupValues[1] }.toSet())
        val naming = repoFile("android/app/src/main/java").walk()
            .filter { it.isFile && it.extension == "kt" }
            .filter { val text = it.readText(); text.contains("LockPinVault") || text.contains("lockpin") }
            .map { it.name }.toSet()
        assertEquals(emptySet<String>(), naming - allowed)
    }

    /** Every Log call in [source], from its name to its closing parenthesis. */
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

    /**
     * True when [call] references the PIN, an entered digit, or the entry text — by a common variable name
     * (pin/pins/digit/digits/presses), by a node text or description read (.text / contentDescription), or by indexing
     * a value into a string ([0]). Strengthened per review IN-03-B so a regression that logged a digit under a different
     * name is caught, while the PIN-free class/role/bounds/clickable/enabled/count metadata the walker does emit — e.g.
     * digitCount, which is a key COUNT, not a digit — is deliberately NOT matched.
     */
    private fun namesTheDigits(call: String): Boolean = LEAK_PATTERNS.containsMatchIn(call)

    private val LEAK_PATTERNS = Regex(
        """\bpins?\b|\bdigits?\b|\bpresses\b|\.text\b|contentDescription|\[\s*\d+\s*]""",
        RegexOption.IGNORE_CASE,
    )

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
