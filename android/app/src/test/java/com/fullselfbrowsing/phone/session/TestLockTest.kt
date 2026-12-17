package com.fullselfbrowsing.phone.session

import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.SecureRandom
import java.util.Locale

/**
 * Quick task 261216-j18, D-07: the test lock screen, its synthetic PIN and Auto-Login. How the session uses the port is
 * ProtectedSessionControllerTest's; this is the port, the screen and the PIN.
 */
class TestLockTest {
    private val sixDigits = Regex("[0-9]{6}")

    @Test
    fun theTestPinIsSixDigitsFromSecureRandomAndStaysTheSame() {
        val prefs = CountingPrefs()
        // Reading never makes one.
        assertNull(TestLockPin.read(prefs))
        assertEquals(0, prefs.commits)
        val pin = TestLockPin.ensure(prefs, seeded(42L))
        assertTrue(pin, sixDigits.matches(pin))
        assertEquals(pin, TestLockPin.read(prefs))
        // Kept after that, whatever the random source would give next.
        assertEquals(pin, TestLockPin.ensure(prefs, seeded(7L)))
        assertEquals(1, prefs.commits)
        assertEquals(0, prefs.applies)
        assertEquals("test-lock", TestLockPin.PREFS)

        // Leading zeros are kept, and the digits are ASCII on a phone whose language has its own digits.
        val small = object : SecureRandom() {
            override fun nextInt(bound: Int): Int {
                assertEquals(1_000_000, bound)
                return 42
            }
        }
        val before = Locale.getDefault()
        try {
            for (tag in listOf("en-US", "ar-EG", "fa-IR", "hi-IN-u-nu-deva")) {
                Locale.setDefault(Locale.forLanguageTag(tag))
                val zeros = CountingPrefs()
                assertEquals(tag, "000042", TestLockPin.ensure(zeros, small))
                assertEquals(tag, "000042", TestLockPin.read(zeros))
                assertEquals(tag, 1, zeros.commits)
                assertEquals(tag, 0, zeros.applies)
            }
        } finally {
            Locale.setDefault(before)
        }

        // A stored value that is not six digits, or of another type, reads as none and is replaced.
        for (bad in listOf("12345", "1234567", "12a456", "", "٠١٢٣٤٥")) {
            val damaged = CountingPrefs()
            damaged.edit().putString("pin", bad).commit()
            assertNull(bad, TestLockPin.read(damaged))
            assertTrue(bad, sixDigits.matches(TestLockPin.ensure(damaged, seeded(3L))))
        }
        val wrongType = object : SharedPreferences by MemoryPrefs() {
            override fun getString(key: String?, defValue: String?): String? = throw ClassCastException("an Int")
        }
        assertNull(TestLockPin.read(wrongType))
    }

    @Test
    fun theTestPinIsReadOnlyByTheLockItsFillerAndSettings() {
        val allowed = setOf("TestLockPin.kt", "TestLockActivity.kt", "TestLockScreen.kt", "AutoLogin.kt", "TestPinRow.kt", "SettingsTab.kt")
        val naming = repoFile("android/app/src/main/java").walk()
            .filter { it.isFile && it.extension == "kt" && it.readText().contains("TestLockPin") }
            .map { it.name }.toSet()
        assertEquals(emptySet<String>(), naming - allowed)
        assertTrue("$naming", naming.containsAll(listOf("TestLockPin.kt", "TestLockActivity.kt", "TestLockScreen.kt", "TestPinRow.kt", "SettingsTab.kt")))

        // The new files: nothing that could carry the digits off the phone or write them down, and nothing of the vault.
        val forbidden = listOf(
            Regex("""EnvelopeCodec"""), Regex("""\bLog\."""), Regex("""AuditLog"""), Regex("""UsageMeter"""),
            Regex("""import com\.fullselfbrowsing\.phone\.vault"""), Regex("""println\("""), Regex("""HandsetState"""),
            Regex("""bridge\."""),
        )
        val fresh = listOf("session/TestLockPin.kt", "session/TestLockActivity.kt", "session/TestLockScreen.kt",
            "session/AutoLogin.kt", "shell/TestPinRow.kt")
        for (name in fresh) {
            val source = main(name)
            for (needle in forbidden) assertFalse("$name: $needle", needle.containsMatchIn(source))
        }

        // Settings already holds the usage meter for Price as (plan check W-C): only the block and the save's new line
        // are held to the same rule, and those are the only places it names the PIN.
        val tab = main("shell/SettingsTab.kt")
        val block = between(tab, "private fun ProtectedSessions(", "\n}\n")
        for (needle in forbidden) assertFalse("ProtectedSessions: $needle", needle.containsMatchIn(block))
        assertFalse(block.contains("TestLockPin"))
        val ensure = "        if (phone.testLock) TestLockPin.ensure(context)\n"
        for (needle in forbidden) assertFalse("save: $needle", needle.containsMatchIn(ensure))
        val named = tab.lines().filter { it.contains("TestLockPin") }.map { it.trim() }
        assertEquals(listOf("import com.fullselfbrowsing.phone.session.TestLockPin", ensure.trim()), named)

        // Nothing of the vault names the test lock.
        val vault = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/vault").walk().filter { it.isFile }
        for (file in vault) {
            val text = file.readText()
            for (name in listOf("TestLock", "AutoLogin", "test-lock")) assertFalse("${file.name}: $name", text.contains(name))
        }
    }

    @Test
    fun aPassIsForgottenOnShowAndOnDismiss() {
        val port = main("session/TestLockScreen.kt")
        val show = between(port, "override fun show() {", "\n    }\n")
        assertTrue(show.indexOf("TestLockActivity.reset()") in 0 until show.indexOf("startActivity("))
        // Wanted before the start is posted, so a dismiss that comes first still ends the screen.
        assertTrue(show.indexOf("TestLockActivity.wanted = true") in 0 until show.indexOf("main.post {"))
        assertTrue(show.contains("if (!TestLockActivity.wanted) return@post"))
        assertTrue(show.contains("Intent.FLAG_ACTIVITY_NEW_TASK"))
        val dismiss = between(port, "override fun dismiss() {", "\n    }\n")
        assertTrue(dismiss.indexOf("TestLockActivity.reset()") in 0 until dismiss.indexOf("TestLockActivity.finishIfShowing()"))
        // The switches go through PhoneSettings.read, which reads them as off in a release build.
        assertTrue(port.contains("override val armed: Boolean get() = PhoneSettings.read(service).testLock"))
        assertTrue(port.contains("override val autoLogin: Boolean get() = PhoneSettings.read(service).autoLogin"))
        assertTrue(port.contains("override val showing: Boolean get() = TestLockActivity.showing"))
        assertTrue(port.contains("override val passed: Boolean get() = TestLockActivity.passed"))
        assertTrue(port.contains("override fun autoFill(): Boolean = TestLockPin.read(service)?.let { AutoLogin.fill(service, it) } ?: false"))
        // The service hands the session the real port.
        assertTrue(main("PhoneAccessibilityService.kt").contains("lazy { AndroidProtectedSession(this, TestLockScreen(this)) }"))

        val screen = main("session/TestLockActivity.kt")
        assertTrue(between(screen, "fun reset() {", "\n        }\n").contains("passed = false"))
        // A pass counts only for the screen the session asked for.
        assertTrue(between(screen, "private fun pass() {", "\n    }\n").contains("if (wanted && current?.get() === this) passed = true"))
        // A finished test lock stops counting as shown at once, as the wake screen does (Task 2's handoff).
        val finish = between(screen, "fun finishIfShowing() {", "\n        }\n")
        assertTrue(finish.contains("wanted = false"))
        assertTrue(finish.indexOf("showing = false") in 0 until finish.indexOf("activity.finish()"))
        assertTrue(between(screen, "override fun onPause() {", "\n    }\n").contains("if (isFinishing && current?.get() === this) showing = false"))
        assertTrue(between(screen, "override fun onResume() {", "\n    }\n").contains("if (!wanted) {"))

        // The JVM's copy of the companion: a dismiss with no screen up clears every flag. Each flag is set first, so a
        // dismiss or a reset that cleared nothing fails here (review B-IN-08).
        TestLockActivity.wanted = true
        setFlag("showing", true)
        setFlag("passed", true)
        assertTrue(TestLockActivity.showing)
        assertTrue(TestLockActivity.passed)
        TestLockActivity.finishIfShowing()
        assertFalse(TestLockActivity.wanted)
        assertFalse(TestLockActivity.showing)
        // Finishing the screen leaves the pass alone; the port's dismiss resets it first.
        assertTrue(TestLockActivity.passed)
        TestLockActivity.reset()
        assertFalse(TestLockActivity.passed)
    }

    @Test
    fun autoLoginFillsOnlyFsbsOwnTestLockByNodeActions() {
        val fill = main("session/AutoLogin.kt")
        val body = between(fill, "fun fill(service: PhoneAccessibilityService, pin: String): Boolean {", "\n    }\n")
        // FSB stopped: nothing is pressed.
        assertTrue(body.trimStart().startsWith("if (service.supervisor.selfDisabled) return false"))
        // Only an app window of FSB's own package, never another app or the system's lock screen.
        assertTrue(body.contains("if (window.type != AccessibilityWindowInfo.TYPE_APPLICATION) continue"))
        assertTrue(body.contains("if (root.packageName?.toString() != service.packageName) continue"))
        // Every key is found before any is pressed; a keypad not there yet answers false, which the session retries.
        val missing = body.indexOf("if (unlock == null || delete == null || presses.size != pin.length) continue")
        assertTrue(missing in 0 until body.indexOf("performAction("))
        assertTrue(body.trimEnd().endsWith("return false\n        } finally {\n            windows.forEach { it.recycle() }\n        }"))
        // Node clicks on the keys the screen describes, then Unlock.
        assertTrue(body.contains("AccessibilityNodeInfo.ACTION_CLICK"))
        assertTrue(body.contains("keys[TestLockActivity.DIGIT + digit]"))
        assertTrue(body.indexOf("for (key in presses)") < body.indexOf("return unlock.performAction(AccessibilityNodeInfo.ACTION_CLICK)"))
        assertEquals("Digit ", TestLockActivity.DIGIT)
        assertEquals("Unlock", TestLockActivity.UNLOCK)
        val screen = main("session/TestLockActivity.kt")
        // Review B-IN-05: the screen reads the PIN again after each write, so one that opened before the first save's
        // commit was done does not refuse every entry, Auto-Login's included.
        val content = between(screen, "setContent {", "Surface(Modifier.fillMaxSize()) {")
        assertTrue(content.contains("val written by TestLockPin.written.collectAsState()"))
        assertTrue(content.contains("val read by produceState<Pair<Boolean, String?>>(false to null, written) {"))
        assertTrue(content.contains("withContext(Dispatchers.IO) { TestLockPin.read(applicationContext) }"))
        assertTrue(screen.contains("Key(digit.toString(), TestLockActivity.DIGIT + digit) { press(digit) }"))
        assertTrue(screen.contains("Key(\"0\", TestLockActivity.DIGIT + \"0\") { press('0') }"))
        assertTrue(screen.contains(".semantics { contentDescription = TestLockActivity.UNLOCK }"))
        assertTrue(screen.contains(".semantics { contentDescription = description }"))
        // No gesture, no typing into a field, no keyguard, and nothing written down.
        for (needle in listOf("dispatchGesture", "GestureDescription", "ACTION_SET_TEXT", "Keyguard", "Log.", "EnvelopeCodec")) {
            assertFalse(needle, fill.contains(needle))
        }
    }

    @Test
    fun theTestLockBlocksCaptureAndIsPortrait() {
        val screen = main("session/TestLockActivity.kt")
        val create = between(screen, "override fun onCreate(savedInstanceState: Bundle?) {", "\n    }\n")
        val secure = create.indexOf("window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)")
        assertTrue(secure in 0 until create.indexOf("setContent {"))
        // A release build never shows it, and a dismissed one ends at once.
        assertTrue(create.contains("if (!BuildConfig.DEBUG || !wanted) {"))
        assertTrue(create.contains("title = HEADING"))
        assertEquals("Test lock screen", TestLockActivity.HEADING)
        // Back does nothing.
        assertTrue(create.contains("override fun handleOnBackPressed() = Unit"))
        // The entry is drawn as dots only, and a wrong one is cleared. No text call in the screen names the entry or the
        // PIN in any argument, in any form (review B-IN-08).
        val drawn = textCalls(screen)
        assertTrue("$drawn", drawn.size >= 5)
        for (call in drawn) assertFalse(call, namesTheDigits(call))
        for (form in listOf("Text(text = pin)", "Text(\"\$entry\")", "BasicText(entry)", "Text(\"\${pin}\", color = ink)",
            "OutlinedTextField(value = entry, onValueChange = {})", "Text(entry.take(3))")) {
            assertTrue(form, namesTheDigits(textCalls(form).single()))
        }
        assertTrue(screen.contains("entry = \"\"\n            wrong = true"))
        assertEquals("Wrong PIN", TestLockActivity.WRONG_PIN)
        // The screen never shows over the lock screen and never turns the display on: the wake screen does that.
        for (needle in listOf("setShowWhenLocked", "setTurnScreenOn", "requestDismissKeyguard")) assertFalse(needle, screen.contains(needle))

        val manifest = file("android/app/src/main/AndroidManifest.xml")
        val element = between(manifest, "android:name=\"com.fullselfbrowsing.phone.session.TestLockActivity\"", "/>")
        assertTrue(element.contains("android:screenOrientation=\"portrait\""))
        assertTrue(element.contains("android:exported=\"false\""))
        assertTrue(element.contains("android:excludeFromRecents=\"true\""))
        assertTrue(element.contains("android:taskAffinity=\"com.fullselfbrowsing.phone.testlock\""))
        assertFalse(element.contains("intent-filter"))
    }

    private fun seeded(seed: Long): SecureRandom = SecureRandom.getInstance("SHA1PRNG").apply { setSeed(seed) }

    /** Sets one of the companion's flags, whose setters are private, as the screen itself would. */
    private fun setFlag(name: String, value: Boolean) {
        TestLockActivity::class.java.getDeclaredField(name).apply { isAccessible = true }.setBoolean(null, value)
    }

    /** Every call of a text composable in [source], from its name to its closing parenthesis. */
    private fun textCalls(source: String): List<String> =
        Regex("""\b(?:Basic|Outlined)?Text(?:Field)?\s*\(""").findAll(source).map { match ->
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

    /** True when [call] names the entry or the PIN as a word anywhere in its arguments. */
    private fun namesTheDigits(call: String): Boolean = Regex("""\b(?:entry|pin)\b""").containsMatchIn(call)

    /** The text after [start] and before the next [end]. Both must be there, so a renamed anchor fails the pin. */
    private fun between(text: String, start: String, end: String): String {
        val from = text.indexOf(start)
        assertTrue("missing: $start", from >= 0)
        val rest = text.substring(from + start.length)
        val to = rest.indexOf(end)
        assertTrue("missing after $start: $end", to >= 0)
        return rest.substring(0, to)
    }

    private fun main(relative: String): String = file("android/app/src/main/java/com/fullselfbrowsing/phone/$relative")

    private fun file(relative: String): String = repoFile(relative).readText()

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
