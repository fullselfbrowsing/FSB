package com.fullselfbrowsing.phone.indicator

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Quick task 261223-30e: Resume agent tapped over the lock screen counts once, after the unlock, and only for a minute. */
class ResumeAskTest {
    private var now = 1_000L
    private val ask = ResumeAsk { now }

    @Test
    fun anUnlockResumesOnlyWhatWasAsked() {
        assertFalse("no tap", ask.take())
        ask.asked()
        now += 20_000
        assertTrue(ask.take())
        assertFalse("once", ask.take())
    }

    @Test
    fun aTapNobodyUnlockedForIsForgotten() {
        ask.asked()
        now += ResumeAsk.KEEP_MS
        assertTrue(ask.take())
        ask.asked()
        now += ResumeAsk.KEEP_MS + 1
        assertFalse(ask.take())
        // Asked again, it counts again.
        ask.asked()
        assertTrue(ask.take())
    }

    @Test
    fun theScreenAnyAppCanOpenResumesNothingByItself() {
        val service = source("PhoneAccessibilityService.kt")
        val unlocked = service.substringAfter("internal fun resumeUnlocked(): Boolean {").substringBefore("\n    }\n")
        assertTrue(unlocked.trimStart().startsWith("if (locked()) return false"))
        // Each of the two needs its own tap: the unlock for a waveform resumes no agent, and the other way round.
        assertTrue(unlocked.contains("val speaks = voiceAsk.take()") && unlocked.contains("val resumes = resumeAsk.take()"))
        assertTrue(unlocked.contains("if (speaks) runCatching { startService(VoiceService.intent(this, VoiceService.START)) }"))
        assertTrue(unlocked.contains("if (resumes) resumeAgent()"))
        assertTrue(Regex("voiceAsk\\.asked\\(\\)").findAll(service).count() == 1)
        // Only the service's own handling of the notification's tap makes one, and only behind the lock.
        assertTrue(service.substringAfter("private fun resumeAgent() {").substringBefore("return\n").contains("resumeAsk.asked()"))
        assertTrue(Regex("resumeAsk\\.asked\\(\\)").findAll(service).count() == 1)
        val screen = source("shell/ConsentActivity.kt").substringAfter("private fun askUnlockFrom(intent: Intent?) {").substringBefore("\n    }\n")
        assertTrue(screen.contains("if (PhoneAccessibilityService.active?.resumeUnlocked() == true) moveTaskToBack(true)"))
        for (never in listOf("protectedSession", "pauseLatch", "clearFromResumeControl")) assertFalse(never, screen.contains(never))
    }

    private fun source(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/$relative").readText()
    }
}
