package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** The onboarding says, word for word, what the owner's design of 2026-12-22 says (12-UI-SPEC, Copywriting Contract). */
class OnboardingCopyTest {
    @Test
    fun sharedWelcomeAndAccessWordsAreTheDesigns() {
        // Constants, not resources: the same in every language.
        assertEquals("FSB", OnboardingCopy.FSB)
        assertEquals("Full Self Browsing", OnboardingCopy.FULL_NAME)
        assertEquals("USB", OnboardingCopy.USB)
        assertEquals("node", OnboardingCopy.NODE)

        // Shared and navigation.
        assertEquals("Onboarding", OnboardingCopy.TAG)
        assertEquals("FSB onboarding. Swipe or use the arrow keys to move between steps.", OnboardingCopy.STAGE)
        assertEquals("Onboarding steps", OnboardingCopy.RAIL)
        assertEquals(listOf("Welcome", "Access", "Pair", "Allow", "Done"), (0..4).map { OnboardingCopy.name(it) })
        assertThrows(IllegalArgumentException::class.java) { OnboardingCopy.name(5) }
        assertEquals("Access, step 2 of 5", OnboardingCopy.railNow("Access", 2, 5))
        assertEquals("Go to Pair", OnboardingCopy.railGo("Pair"))
        assertEquals("Back to Welcome", OnboardingCopy.railBack("Welcome"))
        assertEquals("Allow, not reached yet", OnboardingCopy.railShut("Allow"))
        assertEquals("Begin", OnboardingCopy.CUE_BEGIN)
        assertEquals("Turn on FSB to continue", OnboardingCopy.nudge(1))
        assertEquals("Scan a code to continue", OnboardingCopy.nudge(2))
        assertEquals("Allow pairing to continue", OnboardingCopy.nudge(3))
        for (none in listOf(-1, 0, 4, 5)) assertEquals("$none", "", OnboardingCopy.nudge(none))
        assertEquals("Skip setup for now", OnboardingCopy.SKIP)
        assertEquals("Back", OnboardingCopy.BACK)

        // Welcome.
        assertEquals("The future of *autonomous* browsing.", OnboardingCopy.WELCOME_TITLE)
        assertEquals(2, OnboardingCopy.WELCOME_TITLE.count { it == '*' })
        assertEquals(
            "You made the right call. Your agents are about to get the best phone of their lifetime.",
            OnboardingCopy.WELCOME_LEAD,
        )
        assertEquals("Uses your apps for you", OnboardingCopy.FEATURE_APPS)
        assertEquals("Taps, types and uses app shortcuts.", OnboardingCopy.FEATURE_APPS_TEXT)
        assertEquals("Asks you first", OnboardingCopy.FEATURE_ASKS)
        assertEquals("Before it sends, buys or deletes.", OnboardingCopy.FEATURE_ASKS_TEXT)
        assertEquals("Works with your agent", OnboardingCopy.FEATURE_AGENT)
        assertEquals("Claude Code, Codex, Cursor and more.", OnboardingCopy.FEATURE_AGENT_TEXT)
        assertEquals("Get started", OnboardingCopy.GET_STARTED)

        // Access.
        assertEquals("This Phone / Accessibility", OnboardingCopy.ACCESS_EYEBROW)
        assertEquals("Turn on FSB", OnboardingCopy.ACCESS_TITLE)
        assertEquals(
            "One switch in Android’s settings lets FSB read the screen and tap for your agent. Nothing runs until you pair.",
            OnboardingCopy.ACCESS_LEAD,
        )
        assertEquals("Settings", OnboardingCopy.CRUMB_SETTINGS)
        assertEquals("Accessibility", OnboardingCopy.CRUMB_ACCESSIBILITY)
        assertEquals("On", OnboardingCopy.ON)
        assertEquals("Off", OnboardingCopy.OFF)
        assertEquals("Other app", OnboardingCopy.OTHER_APP)
        assertEquals("Android asks you to confirm. Choose Allow.", OnboardingCopy.CONFIRM)
        assertEquals("FSB is on", OnboardingCopy.FSB_ON)
        assertEquals("Switch blocked?", OnboardingCopy.BLOCKED)
        assertEquals("Open *App info*, tap x and choose Allow restricted settings.", OnboardingCopy.blockedHow("x"))
        assertEquals(
            "Open *App info*, tap More options and choose Allow restricted settings.",
            OnboardingCopy.blockedHow(OnboardingCopy.MORE_OPTIONS),
        )
        assertEquals("More options", OnboardingCopy.MORE_OPTIONS)
        assertEquals("Notifications", OnboardingCopy.NOTIFICATIONS)
        assertEquals("A Kill button while your agent works", OnboardingCopy.NOTIFICATIONS_TEXT)
        assertEquals("Open settings", OnboardingCopy.OPEN_SETTINGS)
        assertEquals("Continue", OnboardingCopy.CONTINUE)
    }
}
