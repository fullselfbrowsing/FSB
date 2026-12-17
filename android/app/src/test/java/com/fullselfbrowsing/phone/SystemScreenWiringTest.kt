package com.fullselfbrowsing.phone

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-pn4 (A-03): the approval-sheet net for Android's permission screen and package installer. The
 * supervisor holds an executed touch there, the executor refuses a coordinate point on such a window that is not
 * in front, and the sink's backstop for its own fallback tap refuses that point too. The service is not built in a
 * JVM test, so its wiring is pinned in the source.
 */
class SystemScreenWiringTest {
    private val phone = "android/app/src/main/java/com/fullselfbrowsing/phone"

    @Test fun theSupervisorHoldsOnlyAnExecutedTouchOnASystemScreen() {
        val source = repoFile("$phone/safety/SafetySupervisor.kt").readText()
        assertTrue("no screenEffect", source.contains("private fun screenEffect("))
        val body = source.substringAfter("private fun screenEffect(").substringBefore("\n\n")
        assertTrue(body, body.contains("action.frameType == \"mcp:execute-action\""))
        assertTrue(body, body.contains("EffectClassifier.systemScreen(action.packageName)"))
    }

    @Test fun theExecutorRefusesASystemScreenThatIsNotInFront() {
        val source = repoFile("$phone/act/ActionExecutor.kt").readText()
        assertTrue(source.contains("\"system_screen_not_in_front\""))
        assertTrue(source.contains("EffectClassifier.systemScreen("))
    }

    @Test fun theSinkBackstopRefusesASystemScreenThatIsNotInFront() {
        val source = repoFile("$phone/PhoneAccessibilityService.kt").readText()
        val marker = "platformSink.pointRefused = { x, y ->"
        assertTrue("no pointRefused", source.contains(marker))
        val body = source.substringAfter(marker).substringBefore("\n        }\n")
        assertTrue(body, body.contains("EffectClassifier.systemScreen("))
        assertTrue(body, body.contains("AppAccess.answer"))
        assertTrue(body, body.contains("foregroundInfo().packageName"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
