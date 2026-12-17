package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Quick task 261216-9nc (D-04, binding answer 7): the one-time notification permission ask. */
class NotificationAskTest {
    @Test
    fun theAskIsDueOnceOnAndroid13WhileTheServiceIsOff() {
        assertFalse(NotificationAsk.due(32, granted = false, askedBefore = false, serviceActive = false, serviceEnabled = false))
        assertTrue(NotificationAsk.due(33, granted = false, askedBefore = false, serviceActive = false, serviceEnabled = false))
        assertFalse(NotificationAsk.due(34, granted = true, askedBefore = false, serviceActive = false, serviceEnabled = false))
        assertFalse(NotificationAsk.due(33, granted = false, askedBefore = true, serviceActive = false, serviceEnabled = false))
        // Connected.
        assertFalse(NotificationAsk.due(33, granted = false, askedBefore = false, serviceActive = true, serviceEnabled = false))
        // Enabled in Accessibility settings but not connected yet, as on a cold start.
        assertFalse(NotificationAsk.due(33, granted = false, askedBefore = false, serviceActive = false, serviceEnabled = true))
        assertTrue(NotificationAsk.due(36, granted = false, askedBefore = false, serviceActive = false, serviceEnabled = false))
    }

    @Test
    fun theSettingsSwitchAsksOnlyWhenThePermissionWasNeverAsked() {
        // Quick task 261216-hhy: the service may be on. Since 261216-pn4 the dialog no longer stops the agent, and
        // agent requests are refused while the ask is open.
        assertTrue(NotificationAsk.askFromSettings(33, granted = false, askedBefore = false))
        assertTrue(NotificationAsk.askFromSettings(36, granted = false, askedBefore = false))
        assertFalse(NotificationAsk.askFromSettings(32, granted = false, askedBefore = false))
        assertFalse(NotificationAsk.askFromSettings(33, granted = true, askedBefore = false))
        assertFalse(NotificationAsk.askFromSettings(33, granted = false, askedBefore = true))
        assertFalse(NotificationAsk.askFromSettings(36, granted = true, askedBefore = true))
    }

    @Test
    fun theFlagLivesInTheHandsetPrefsWhichNothingClears() {
        assertEquals("handset", NotificationAsk.PREFS)
        assertEquals("notificationsAsked", NotificationAsk.ASKED_KEY)
        val handset = repoFile("$shell/HandsetState.kt")
        assertTrue(handset.contains("getSharedPreferences(\"handset\""))
        assertFalse(handset.contains(".clear()"))
        assertFalse(handset.contains("remove(\"notificationsAsked\")"))
        assertTrue(repoFile("android/app/src/main/AndroidManifest.xml")
            .contains("<uses-permission android:name=\"android.permission.POST_NOTIFICATIONS\" />"))
    }

    @Test
    fun theAccessibilitySettingNamesFsbInEitherForm() {
        val pkg = "com.fullselfbrowsing.phone"
        val cls = "com.fullselfbrowsing.phone.PhoneAccessibilityService"
        val enabled = listOf(
            // The full class name, and the short form relative to the package.
            "$pkg/$cls",
            "$pkg/.PhoneAccessibilityService",
            // Among other services, first, last and in the middle, with stray spaces.
            "com.example.reader/.Reader:$pkg/.PhoneAccessibilityService",
            "$pkg/$cls:com.example.reader/com.example.reader.Reader",
            "a.b/.C: $pkg/.PhoneAccessibilityService :d.e/.F",
            " $pkg/$cls ",
        )
        for (setting in enabled) assertTrue(setting, NotificationAsk.serviceEnabled(setting, pkg, cls))
        val off = listOf(
            null,
            "",
            ":",
            "com.example.reader/.Reader",
            "com.example.reader/.Reader:com.example.other/com.example.other.Other",
            // The same class name in another package, and another class in this one.
            "com.example.reader/.PhoneAccessibilityService",
            "com.example.reader/$cls",
            "$pkg/.PhoneAccessibilityServiceX",
            "$pkg/.Other",
            // An entry with no class, or no package.
            pkg,
            "$pkg/",
            "/$cls",
            // The short form only means the package's own class.
            "$pkg/PhoneAccessibilityService",
        )
        for (setting in off) assertFalse(setting.toString(), NotificationAsk.serviceEnabled(setting, pkg, cls))
    }

    @Test
    fun theAskStaysOpenUntilItsAnswerAndNeverPastTheLimit() {
        assertEquals(10 * 60_000L, NotificationAsk.OPEN_MS)
        val opened = 5_000_000L
        assertFalse("none open", NotificationAsk.open(0L, opened))
        assertTrue(NotificationAsk.open(opened, opened))
        assertTrue(NotificationAsk.open(opened, opened + NotificationAsk.OPEN_MS - 1))
        assertFalse("past the limit", NotificationAsk.open(opened, opened + NotificationAsk.OPEN_MS))
        assertFalse(NotificationAsk.open(opened, opened + 24 * 3_600_000L))
        assertFalse("a clock earlier than the opening, as after a reboot", NotificationAsk.open(opened, opened - 1))
    }

    @Test
    fun thePairingPageAsksOnceAfterTheSplashWithTheScreenInFrontAndOnlyWithTheServiceOff() {
        val consent = repoFile("$shell/ConsentActivity.kt")
        // The flag is set from the splash statement, with nothing between them.
        assertTrue(consent.contains("isTaskRoot)\n        splashPlays = splash\n"))
        val ask = consent.substringAfter("private fun AskForNotificationsOnce() {").substringBefore("\n    }\n")
        assertTrue(ask.contains("LaunchedEffect(Unit)"))
        val wait = ask.indexOf("if (splashPlays) delay(BrandFold.TOTAL_MS)")
        // After the splash, and only once this screen is resumed (review WR-02).
        val resumed = ask.indexOf("lifecycle.withResumed { askForNotificationsIfDue() }")
        assertTrue(wait >= 0 && resumed > wait)
        val due = consent.substringAfter("private fun askForNotificationsIfDue() {").substringBefore("\n    }\n")
        // Every check is read at the moment of asking: connected, and enabled in the owner's Accessibility setting.
        assertTrue(due.contains("PhoneAccessibilityService.active != null"))
        assertTrue(due.contains("NotificationAsk.serviceEnabled("))
        assertTrue(due.contains("Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)"))
        assertTrue(due.contains("packageName, PhoneAccessibilityService::class.java.name)"))
        assertFalse(consent.contains("getEnabledAccessibilityServiceList"))
        assertTrue(due.contains("checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED"))
        assertTrue(due.contains("NotificationAsk.due(Build.VERSION.SDK_INT, granted, prefs.getBoolean(NotificationAsk.ASKED_KEY, false),"))
        assertTrue(due.contains("getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE)"))
        // The flag is written, and the ask marked open, before the dialog starts.
        val asked = due.indexOf("putBoolean(NotificationAsk.ASKED_KEY, true)")
        val open = due.indexOf("notificationAskOpenedAt = SystemClock.elapsedRealtime()")
        val launch = due.indexOf("notificationAsk.launch(Manifest.permission.POST_NOTIFICATIONS)")
        assertTrue(asked in 0 until open)
        assertTrue(open in 0 until launch)
        // A launch that fails leaves nothing open.
        assertTrue(due.substringAfter("notificationAsk.launch(").contains("notificationAskOpenedAt = 0L"))
        // Called from the pairing page only, once, and not from the review of a scanned code.
        val pairing = consent.substringAfter("ShellScreen.Pairing ->").substringBefore("\n        }\n")
        assertTrue(pairing.contains("AskForNotificationsOnce()"))
        assertTrue(pairing.indexOf("AskForNotificationsOnce()") < pairing.indexOf("PairingPage("))
        assertFalse(consent.substringAfter("ShellScreen.Review ->").substringBefore("\n").contains("AskForNotificationsOnce"))
        assertEquals(1, Regex("(?<!fun )AskForNotificationsOnce\\(\\)").findAll(consent).count())
    }

    @Test
    fun theAskClosesOnEveryOutcomeAndTheServiceHonoursItOnlyWhileOpen() {
        val consent = repoFile("$shell/ConsentActivity.kt")
        // Granted, denied and dismissed all come back through the result: the ask closes once the screen has focus.
        val result = consent.substringAfter("private val notificationAsk = registerForActivityResult(ActivityResultContracts.RequestPermission()) {")
            .substringBefore("\n    }\n")
        assertTrue(result.contains("notificationAnswered = true"))
        assertTrue(result.contains("if (hasWindowFocus()) notificationAskOpenedAt = 0L"))
        val focus = consent.substringAfter("override fun onWindowFocusChanged(hasFocus: Boolean) {").substringBefore("\n    }\n")
        assertTrue(focus.contains("if (hasFocus && notificationAnswered) notificationAskOpenedAt = 0L"))
        // Destroyed for good, or answered and rotated before focus came back; an answered ask is not saved.
        val destroy = consent.substringAfter("override fun onDestroy() {").substringBefore("\n    }\n")
        assertTrue(destroy.contains("if (!isChangingConfigurations || notificationAnswered) notificationAskOpenedAt = 0L"))
        assertTrue(consent.contains("outState.putLong(NOTIFICATION_ASK, if (notificationAnswered) 0L else notificationAskOpenedAt)"))
        // And never past the limit: the flag the service reads is the open window, not the raw time.
        val flag = consent.substringAfter("internal val awaitingNotificationPermission: Boolean").substringBefore("\n    }\n")
        assertTrue(flag.contains("get() = NotificationAsk.open(notificationAskOpenedAt, SystemClock.elapsedRealtime())"))
        assertTrue(consent.contains("@Volatile private var notificationAskOpenedAt = 0L"))
        // The service counts FSB's own asks as a device screen, so the agent cannot act on the dialog. Since quick
        // task 261216-pn4 the dialog no longer stops the agent, so it needs no exemption.
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt")
        assertFalse(service.contains("pkg.endsWith(\".permissioncontroller\")"))
        // Review B IN-08: whatever its spelling, nothing in the window-state block stops the agent or names the screen.
        val windowState = service.substringAfter("if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {")
            .substringBefore("\n        }\n")
        for (gone in listOf("stopAgent(", "selfDisabled", "systemScreen(", "permissioncontroller")) {
            assertFalse(gone, windowState.contains(gone))
        }
        val visible = service.substringAfter("private fun deviceUiVisible(): Boolean =").substringBefore("\n\n")
        assertTrue(visible.contains("ConsentActivity.awaitingNotificationPermission"))
        assertTrue(visible.contains("PairScanActivity.awaitingCameraPermission"))
    }

    @Test
    fun theSettingsAskIsMarkedOpenBeforeItStartsAndFallsBackToTheSystemPage() {
        val consent = repoFile("$shell/ConsentActivity.kt")
        val ask = consent.substringAfter("internal fun askForNotificationsFromSettings() {").substringBefore("\n    }\n")
        assertTrue(ask.contains("getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE)"))
        // The flag, then the ask marked open, then the dialog: the service refuses agent requests before it can show.
        val asked = ask.indexOf("putBoolean(NotificationAsk.ASKED_KEY, true)")
        val answered = ask.indexOf("notificationAnswered = false")
        val open = ask.indexOf("notificationAskOpenedAt = SystemClock.elapsedRealtime()")
        val launch = ask.indexOf("notificationAsk.launch(Manifest.permission.POST_NOTIFICATIONS)")
        assertTrue(asked in 0 until answered)
        assertTrue(answered in 0 until open)
        assertTrue(open in 0 until launch)
        // A launch that fails leaves nothing open and opens the app's notification settings.
        val failed = ask.substringAfter("notificationAsk.launch(")
        assertTrue(failed.contains("catch (_: RuntimeException)"))
        assertTrue(failed.contains("notificationAskOpenedAt = 0L"))
        assertTrue(failed.indexOf("notificationAskOpenedAt = 0L") < failed.indexOf("Settings.ACTION_APP_NOTIFICATION_SETTINGS"))
        // It is the Settings tab's own path: the pairing page's ask and its checks are untouched.
        assertFalse(ask.contains("NotificationAsk.due("))
        assertTrue(repoFile("$shell/SettingsTab.kt").contains("activity.askForNotificationsFromSettings()"))
    }

    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
