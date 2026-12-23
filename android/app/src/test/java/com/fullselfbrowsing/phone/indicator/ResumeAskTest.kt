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
        assertTrue(unlocked.trimStart().startsWith("if (locked() || !resumeAsk.take()) return false"))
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
