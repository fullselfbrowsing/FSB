package com.fullselfbrowsing.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-pn4 (D-05): no app coming to the front stops the agent. Off and Ask only refuse, and no_go is
 * no longer produced, so the stops that existed only for it are gone. Locked phone, pairing lost and Advanced
 * Protection still stop the agent. Source pins, because the service cannot run in a unit test.
 */
class AppAccessStopsTest {
    private val service = repoFile("$MAIN/PhoneAccessibilityService.kt")

    @Test
    fun aWindowComingToTheFrontOnlySuppressesTheBadge() {
        val block = service.substringAfter("if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {")
            .substringBefore("\n        }\n")
        assertTrue(block, block.contains("badge.suppress(pkg == packageName"))
        // FSB's own screens hold the pill back by their flags as well, and each asks again once it has closed. The
        // onboarding, pairing included, is inside ConsentActivity (Phase 12, D-01).
        assertTrue(block, block.contains("ConsentActivity.showing || locked()"))
        for (screen in listOf("ConsentActivity")) {
            val stop = repoFile("$MAIN/shell/$screen.kt").substringAfter("override fun onStop() {").substringBefore("\n    }\n")
            assertTrue(screen, stop.contains("if (!isChangingConfigurations) PhoneAccessibilityService.active?.ownScreenClosed()"))
            // The stop counts only this instance out, so another one started in front still holds the pill back (review
            // WR-56, StartedScreensTest), and the service asks again after it.
            assertTrue(screen, stop.indexOf("screens.stopped()") in 0 until stop.indexOf("ownScreenClosed()"))
            assertFalse(screen, stop.contains("showing = false"))
        }
        for (gone in listOf("stopAgent(", "selfDisabled", "AppAccess.", ".permissioncontroller")) {
            assertFalse("the window-state block still holds $gone", block.contains(gone))
        }
    }

    @Test
    fun aRefusalStopsTheAgentOnlyForTheThreeStopCodes() {
        val block = service.substringAfter("client.onRefusal = { code ->").substringBefore("\n            }\n")
        assertTrue(block, block.contains("code == \"locked\" || code == \"pairing_lost\" || code == \"advanced_protection\""))
        for (code in listOf("\"locked\"", "\"pairing_lost\"", "\"advanced_protection\"")) {
            assertTrue("onRefusal is missing $code", block.contains(code))
        }
        assertFalse(block, block.contains("\"no_go\""))
        assertEquals(block, 1, Regex("stopAgent\\(").findAll(block).count())
    }

    @Test
    fun theServiceNoLongerStopsForABlockedApp() {
        assertFalse(service.contains("A blocked app came to the front."))
        assertFalse(service.contains("AppAccess.NO_GO"))
        // FSB's own permission asks still count as a device screen, so the agent cannot act on the dialog (A-04).
        val visible = service.substringAfter("private fun deviceUiVisible(): Boolean =").substringBefore("\n\n")
        assertTrue(visible, visible.contains("ConsentActivity.awaitingCameraPermission"))
        assertTrue(visible, visible.contains("ConsentActivity.awaitingNotificationPermission"))
    }

    @Test
    fun theSupervisorHasNoNoGoBranch() {
        val supervisor = repoFile("$MAIN/safety/SafetySupervisor.kt")
        assertFalse(supervisor.contains("AppAccess.NO_GO"))
        assertFalse(supervisor.contains("refuse(\"no_go\")"))
    }

    @Test
    fun appAccessNeverAnswersNoGo() {
        val access = repoFile("$MAIN/safety/AppAccess.kt")
        val refusal = access.substringAfter("fun refusal(").substringBefore("\n    }\n")
        assertTrue(refusal, refusal.contains("Mode.Off -> APP_OFF"))
        assertFalse(refusal, refusal.contains("NO_GO"))
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }

    private companion object {
        const val MAIN = "android/app/src/main/java/com/fullselfbrowsing/phone"
    }
}
