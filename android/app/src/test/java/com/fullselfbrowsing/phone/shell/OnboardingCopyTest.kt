package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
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
        // Without a computer the fourth step is Voice, and no other step has another name.
        assertEquals(listOf("Welcome", "Access", "Pair", "Voice", "Done"), (0..4).map { OnboardingCopy.name(it, voice = true) })
        assertEquals("Turn on voice to continue", OnboardingCopy.nudge(3, voice = true))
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
            "One switch in Android’s settings lets FSB read the screen and tap for your agent. Nothing runs until you pair or turn on voice.",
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

    @Test
    fun pairAllowAndDoneWordsAreTheDesigns() {
        // Pair.
        assertEquals("Almost There", OnboardingCopy.PAIR_EYEBROW)
        assertEquals("Just ask your agent", OnboardingCopy.PAIR_TITLE)
        assertEquals("\u201cPair my phone\u2019s FSB\u201d", OnboardingCopy.PAIR_PHRASE)
        assertEquals("Both devices should be on the same network or connected with USB.", OnboardingCopy.PAIR_NOTE)
        assertEquals("FSB can’t see the code. Allow the camera to scan it.", OnboardingCopy.CAMERA_OFF)
        assertEquals("FSB can’t see the code. Turn on Camera in its permissions.", OnboardingCopy.CAMERA_SHUT)
        assertEquals("Then scan the code it shows you.", OnboardingCopy.SCAN_WAIT)
        assertEquals("Point the camera at the code.", OnboardingCopy.SCAN_LOOK)
        assertEquals("This code doesn’t work. Ask for a new one.", OnboardingCopy.SCAN_BAD)
        assertEquals("Scan code", OnboardingCopy.SCAN_CODE)
        assertEquals("Looking for a code", OnboardingCopy.LOOKING)
        assertEquals("Code read", OnboardingCopy.CODE_READ)
        assertEquals("Scan again", OnboardingCopy.SCAN_AGAIN)
        assertEquals("Try again", OnboardingCopy.TRY_AGAIN)

        // Allow.
        assertEquals("Code Scanned / Wi-Fi", OnboardingCopy.scanned("Wi-Fi"))
        assertEquals("Code Scanned / USB", OnboardingCopy.scanned(OnboardingCopy.USB))
        assertEquals("Pair with this computer?", OnboardingCopy.ALLOW_TITLE)
        assertEquals("Check that it’s your computer’s address.", OnboardingCopy.CHECK_WIFI)
        assertEquals("It’s the one on the other end of the cable.", OnboardingCopy.CHECK_USB)
        assertEquals("Not Paired / Wi-Fi", OnboardingCopy.LOST_EYEBROW)
        assertEquals("Can’t find the computer", OnboardingCopy.LOST_TITLE)
        assertEquals("Check these, then ask for a new code.", OnboardingCopy.LOST_LEAD)
        assertEquals("Computer", OnboardingCopy.COMPUTER)
        assertEquals("over Wi-Fi", OnboardingCopy.OVER_WIFI)
        assertEquals("over USB", OnboardingCopy.OVER_USB)
        assertEquals("Paired", OnboardingCopy.PAIRED)
        assertEquals("No answer", OnboardingCopy.NO_ANSWER)
        assertEquals("This phone", OnboardingCopy.THIS_PHONE)
        assertEquals("Reads the screen and taps", OnboardingCopy.FACT_TAPS)
        assertEquals("In every app but authenticator apps. Change that in Safeguard.", OnboardingCopy.FACT_TAPS_TEXT)
        // The promise the old consent page made (TS-CONSENT), now on Allow: no no-go list, authenticator apps aside.
        assertTrue(OnboardingCopy.FACT_TAPS_TEXT.contains("every app but authenticator apps"))
        assertTrue(OnboardingCopy.FACT_TAPS_TEXT.contains("Safeguard"))
        assertFalse(OnboardingCopy.FACT_TAPS_TEXT.contains("no-go"))
        assertEquals("Lasts 60 days", OnboardingCopy.FACT_DAYS)
        assertEquals("Or until you unpair it.", OnboardingCopy.FACT_DAYS_TEXT)
        assertEquals("Stops when you say so", OnboardingCopy.FACT_STOPS)
        assertEquals("Press volume down three times, or tap Kill in the notification.", OnboardingCopy.FACT_STOPS_TEXT)
        assertEquals("Share one network", OnboardingCopy.LOST_NETWORK)
        assertEquals("Put this phone and the computer on the same Wi-Fi.", OnboardingCopy.LOST_NETWORK_TEXT)
        assertEquals("Or connect with USB", OnboardingCopy.LOST_USB)
        assertEquals("Best on guest or work Wi-Fi. Ask your agent to pair over USB.", OnboardingCopy.LOST_USB_TEXT)
        assertEquals("Check the firewall", OnboardingCopy.LOST_FIREWALL)
        assertEquals("If your computer asks, let node accept connections.", OnboardingCopy.lostFirewall("node"))
        assertEquals(OnboardingCopy.lostFirewall("node"), OnboardingCopy.lostFirewall(OnboardingCopy.NODE))
        assertEquals("This code expired. Ask for a new one.", OnboardingCopy.EXPIRED)
        assertEquals("Pairing", OnboardingCopy.PAIRING)
        assertEquals("Don’t pair", OnboardingCopy.DONT_PAIR)
        assertEquals("FSB, over Wi-Fi", OnboardingCopy.fsbNamed(OnboardingCopy.OVER_WIFI))
        assertEquals("FSB, over USB", OnboardingCopy.fsbNamed(OnboardingCopy.OVER_USB))
        assertEquals("FSB, x", OnboardingCopy.fsbNamed("x"))

        // Done.
        assertEquals("You’re all set.", OnboardingCopy.DONE_TITLE)
        assertEquals("FSB is ready. Here’s your setup. Change anything later in Settings.", OnboardingCopy.DONE_LEAD)
        assertEquals("Connection", OnboardingCopy.GROUP_CONNECTION)
        assertEquals("Computer", OnboardingCopy.GROUP_COMPUTER)
        assertEquals("Access", OnboardingCopy.GROUP_ACCESS)
        assertEquals("Paired until", OnboardingCopy.GROUP_UNTIL)
        assertEquals("Granted", OnboardingCopy.GRANTED)
        assertEquals("Wi-Fi", OnboardingCopy.WIFI)
        assertEquals("Set up later.", OnboardingCopy.LATER_TITLE)
        assertEquals("Your agent can’t use this phone yet. Tap Pair on Overview when you’re ready.", OnboardingCopy.LATER_LEAD)
        assertEquals("Not paired", OnboardingCopy.NOT_PAIRED)
        assertEquals("Explore FSB", OnboardingCopy.EXPLORE)
        assertEquals("FSB is running", OnboardingCopy.RUNNING)
        assertEquals("Now ask your agent to use your phone.", OnboardingCopy.MORE)
        assertEquals("Version 0.1.0", OnboardingCopy.version("0.1.0"))

        // Reused, with the same words in the same role.
        assertEquals("Allow pairing", OnboardingCopy.ALLOW_PAIRING)
        assertEquals("Scan a fresh code", OnboardingCopy.SCAN_FRESH)
        assertEquals("Could not start the camera.", OnboardingCopy.CAMERA_FAILED)
        assertEquals("Allow camera", OnboardingCopy.ALLOW_CAMERA)
        assertEquals("Pairing request sent.", OnboardingCopy.SENT)
        assertEquals("Code expires in 0:47", OnboardingCopy.expiresIn(47))
        assertEquals("Code expires in 1:00", OnboardingCopy.expiresIn(60))
        assertEquals("This phone could not open that settings page.", SettingsCopy.NO_SETTINGS_PAGE)
    }

    /** The step for somebody without a computer (owner, 2026-12-26), which the design does not have. */
    @Test
    fun voiceWords() {
        assertEquals("No computer? Talk to FSB", OnboardingCopy.NO_COMPUTER)
        assertEquals("No Computer Needed", OnboardingCopy.VOICE_EYEBROW)
        assertEquals("Talk to FSB", OnboardingCopy.VOICE_TITLE)
        assertEquals("Tap the waveform in FSB’s notification and say what you want done.", OnboardingCopy.VOICE_LEAD)
        assertEquals("Limited usage, and they expire within 14 days. You need no account and no key.", OnboardingCopy.voiceTrial(14))
        assertEquals("Where your words go", OnboardingCopy.VOICE_WHERE_TITLE)
        assertEquals("Turn on voice", OnboardingCopy.VOICE_TURN_ON)
        assertEquals("Voice is on", OnboardingCopy.VOICE_ON)
        assertEquals("Shows the waveform you tap to talk to FSB", OnboardingCopy.VOICE_NOTIFICATIONS_TEXT)
        assertEquals("Runs on", OnboardingCopy.GROUP_RUNS)
        // The days are the server's, and no amount of money is named (owner, 2026-12-26).
        for (folder in folders) {
            val words = StringsFile.read(folder).text.getValue("onboarding_voice_trial_text")
            assertTrue("$folder $words", "%1\$s" in words)
            assertFalse("$folder $words", Regex("[0-9$]").containsMatchIn(words.replace("%1\$s", "")))
        }
    }

    /** A translation cannot rename what the person checks against: the agents, the links and FSB itself (T-12-07). */
    @Test
    fun onboardingKeysKeepProductNamesInEveryLanguage() {
        val names = listOf("Claude Code", "Codex", "Cursor", "USB", "Wi-Fi", "FSB")
        val english = StringsFile.read("values").text.filterKeys { it.startsWith("onboarding_") }
        assertEquals(114, english.size)
        val named = english.filterValues { text -> names.any { it in text } }
        // The keys the pin covers: 16 say FSB, 4 USB, 5 Wi-Fi (one says both) and 1 the agents' names.
        assertEquals(25, named.size)
        for (folder in folders) {
            val text = StringsFile.read(folder).text
            for ((key, words) in named) for (name in names) if (name in words)
                assertTrue("$folder $key: $name", text.getValue(key).contains(name))
        }
    }

    /** "Wi-Fi" is a name in the onboarding, German included (D-21, R-12). The rest of the app is left as it is. */
    @Test
    fun wifiIsWifiInEveryLanguage() {
        for (folder in folders) {
            val text = StringsFile.read(folder).text
            assertEquals(folder, "Wi-Fi", text.getValue("onboarding_wifi"))
            for ((key, words) in text) if (key.startsWith("onboarding_")) assertFalse("$folder $key", "WLAN" in words)
        }
    }

    private val folders = listOf(
        "values", "values-es", "values-de", "values-fr", "values-nb", "values-pt-rBR", "values-in", "values-vi",
        "values-ru", "values-iw", "values-ar", "values-ja", "values-ko", "values-zh-rCN", "values-zh-rTW",
    )
}
