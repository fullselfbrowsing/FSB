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
        assertTrue(block, block.contains("badge.suppress(ownInFront() || gateVisible"))
        // A window that cannot be read yet only stands in as FSB's, and must not send the pill away (quick task 261224-3ps).
        assertTrue(service.contains("private fun ownInFront(): Boolean = foregroundInfo().let { it.packageName == packageName && !it.rootless }"))
        assertTrue(service.contains("badge.suppress(gateVisible || deviceUiVisible() || ownInFront() || locked(),\n                voice = approvalShowing() || locked())"))
        // FSB's own screen holds the pill back by its flag as well, and asks again once it has closed. The onboarding,
        // pairing included, is inside ConsentActivity (Phase 12, D-01), the one screen with this flag. The lock screen is
        // read once, for this and for sending the overlay away (quick task 261223-jov).
        assertTrue(block, block.contains("val locked = locked()"))
        // The voice pill has the only Stop over the control panel, so it leaves only for an approval and the lock screen.
        assertTrue(block, block.contains("ConsentActivity.showing || locked, voice = approvalShowing() || locked)"))
        val stop = repoFile("$MAIN/shell/ConsentActivity.kt").substringAfter("override fun onStop() {").substringBefore("\n    }\n")
        assertTrue(stop, stop.contains("if (!isChangingConfigurations) PhoneAccessibilityService.active?.ownScreenClosed()"))
        // The stop counts only this instance out, so another one started in front still holds the pill back, and the
        // service asks again after it. The count itself is StartedScreensTest's (review WR-56 and IN-59).
        assertTrue(stop, stop.indexOf("screens.stopped()") in 0 until stop.indexOf("ownScreenClosed()"))
        assertFalse(stop, stop.contains("showing = false"))
        for (gone in listOf("stopAgent(", "selfDisabled", "AppAccess.", ".permissioncontroller")) {
            assertFalse("the window-state block still holds $gone", block.contains(gone))
        }
    }

    @Test
    fun aRefusalStopsTheAgentOnlyForTheTwoStopCodes() {
        val block = service.substringAfter("client.onRefusal = { code ->").substringBefore("\n            }\n")
        assertTrue(block, block.contains("code == \"pairing_lost\" || code == \"advanced_protection\""))
        // Quick task 261223-30e: a call on a locked phone is refused, and the agent and its pairing stay.
        assertFalse(block, block.contains("\"locked\""))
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
