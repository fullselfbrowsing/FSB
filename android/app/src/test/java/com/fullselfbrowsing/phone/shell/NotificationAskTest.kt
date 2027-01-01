package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Quick task 261216-9nc (D-04, binding answer 7): the one-time notification permission ask. */
class NotificationAskTest {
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

    /** Back from the question or from Android's settings, whichever allowed it: what was posted before is lost. */
    @Test
    fun theNotificationComesOnceItMayShow() {
        val resumed = repoFile("$shell/ConsentActivity.kt").substringAfter("override fun onResume() {", "").substringBefore("\n    }\n")
        assertTrue(resumed.contains("PhoneAccessibilityService.active?.refreshNotification()"))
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
        assertTrue(visible.contains("ConsentActivity.awaitingCameraPermission"))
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
        // It is the only ask: FSB never asks on its own (D-14).
        assertEquals(1, Regex("notificationAsk\\.launch\\(").findAll(consent).count())
        assertTrue(repoFile("$shell/SettingsTab.kt").contains("activity.askForNotificationsFromSettings()"))
    }

    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
