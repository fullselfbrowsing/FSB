package com.fullselfbrowsing.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-pn4 (A-03): the approval-sheet net for Android's permission screen and package installer. The
 * supervisor holds an executed touch there, the executor refuses a coordinate point on such a window that is not
 * in front, and the sink's backstop refuses every touch on such a window that the owner did not approve. The
 * service is not built in a JVM test, so its wiring is pinned in the source.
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

    @Test fun theSinkBackstopIsTheApprovedScreenRule() {
        // Review CR-02: the backstop is ShownWindows.touchRefused (ShownWindowsTouchTest), keyed on the screen the
        // owner approved, never on the window in front at gesture time.
        val source = repoFile("$phone/PhoneAccessibilityService.kt").readText()
        val marker = "platformSink.pointRefused = { x, y ->"
        assertTrue("no pointRefused", source.contains(marker))
        val body = source.substringAfter(marker).substringBefore("\n        }\n")
        assertEquals(
            "ShownWindows.touchRefused(shownWindows(), x, y, AppAccess::answer, platformSink.approvedScreen)",
            body.trim(),
        )
    }

    @Test fun theBridgeIsToldTheAppInFrontBesideTheRefsOwnApp() {
        // Review WR-01: BridgeSystemScreenTest covers the rule; the service must hand it both apps.
        val source = repoFile("$phone/PhoneAccessibilityService.kt").readText()
        val body = source.substringAfter("private fun actionContext(raw: String)").substringBefore("\n    }\n")
        assertTrue(body, body.contains("packageName = liveTree.packageOf(ref) ?: info.packageName,"))
        assertTrue(body, body.contains("foreground = info.packageName,"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
