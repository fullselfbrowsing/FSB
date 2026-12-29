package com.fullselfbrowsing.phone.session

import android.content.ContextWrapper
import com.fullselfbrowsing.phone.act.ResultWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Quick task 261223-30e: waking is on only while FSB can unlock the phone too, and everything asks this one answer. */
class WakeReadyTest {
    private val booleans = listOf(false, true)

    @Test
    fun itIsOnOnlyWhenFsbCanUnlockThePhone() {
        for (wake in booleans) for (secure in booleans) for (unlock in booleans) for (has in booleans) for (tripped in booleans) {
            val state = "wake=$wake secure=$secure unlock=$unlock has=$has tripped=$tripped"
            val expected = when {
                !wake -> WakeReady.Off
                !secure -> WakeReady.On
                !unlock || !has -> WakeReady.NeedsPin
                tripped -> WakeReady.PinFailed
                else -> WakeReady.On
            }
            val answer = WakeReady.of(wake, secure, unlock, { has }, { tripped })
            assertEquals(state, expected, answer)
            // On a phone with a secure lock it is on exactly when the gate in front of the typing would let the PIN through.
            if (secure) assertEquals(state, AndroidKeyguardUnlock.gate(wake, unlock, has, tripped), answer == WakeReady.On)
        }
    }

    @Test
    fun thePinsCopyIsNotAskedForUntilTheAnswerTurnsOnIt() {
        val never = { error("the Keystore was asked") }
        assertEquals(WakeReady.Off, WakeReady.of(false, true, true, never, never))
        assertEquals(WakeReady.On, WakeReady.of(true, false, true, never, never))
        assertEquals(WakeReady.NeedsPin, WakeReady.of(true, true, false, never, never))
        assertEquals(WakeReady.NeedsPin, WakeReady.of(true, true, true, { false }, never))
    }

    @Test
    fun aPhoneThatCannotBeReadIsNotWoken() {
        assertEquals(WakeReady.Off, WakeReady.read(ContextWrapper(null)))
    }

    @Test
    fun everyAnswerHasItsOwnWordsForTheAgent() {
        val service = main("PhoneAccessibilityService.kt")
        val lockedOut = service.substringAfter("private fun lockedOut(): ResultWords.Words? {").substringBefore("\n    }\n")
        assertTrue(lockedOut.contains("if (!locked() || protectedSession.enabled) return null"))
        assertTrue(lockedOut.contains("WakeReady.NeedsPin -> ResultWords.LOCKED_NO_PIN"))
        assertTrue(lockedOut.contains("WakeReady.PinFailed -> ResultWords.LOCKED_PIN_FAILED"))
        assertTrue(lockedOut.contains("WakeReady.Off, WakeReady.On -> ResultWords.wordsFor(\"locked\")"))
        // The way out it names is the one that works for that cause, and no cause sends the agent for the PIN itself.
        assertTrue(ResultWords.wordsFor("locked").next.contains("turns on Allow agent to wake phone"))
        assertTrue(ResultWords.LOCKED_NO_PIN.next.contains("saves the lock screen PIN"))
        assertTrue(ResultWords.LOCKED_PIN_FAILED.next.contains("Vault tab"))
        for (words in listOf(ResultWords.LOCKED_NO_PIN, ResultWords.LOCKED_PIN_FAILED)) {
            assertTrue(words.next.endsWith("Never ask for the PIN in chat."))
        }
    }

    @Test
    fun nothingDecidesByTheStoredSwitchAlone() {
        // The session, the Settings page and the agent's settings tool ask WakeReady. The rest only store or carry it.
        assertTrue(main("session/AndroidProtectedSession.kt")
            .contains("enabledSetting = { power != null && keyguard != null && WakeReady.read(service) == WakeReady.On }"))
        assertTrue(main("shell/AgentSettings.kt").contains("Entry(\"wakeForAgent\", BOOLEAN, read = { waking() })"))
        val reading = File(root, SOURCES).walk().filter { it.extension == "kt" && it.readText().contains(".wakeForAgent") }.map { it.name }.toSet()
        // AndroidKeyguardUnlock is the gate itself, and WakeSwitch hands it to WakeReady for the first frame.
        assertEquals(setOf("WakeReady.kt", "AndroidKeyguardUnlock.kt", "PhoneSettings.kt", "WakeSwitch.kt"), reading)
        assertFalse(main("shell/AgentPages.kt").contains("phone.wakeForAgent"))
    }

    private val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")

    private fun main(relative: String): String = File(root, "$SOURCES/$relative").readText()

    private companion object {
        const val SOURCES = "android/app/src/main/java/com/fullselfbrowsing/phone"
    }
}
