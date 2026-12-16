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
    fun thePairingPageAsksOnceAfterTheSplashAndOnlyWithTheServiceOff() {
        val consent = repoFile("$shell/ConsentActivity.kt")
        assertTrue(consent.contains(
            "private val notificationAsk = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }"))
        // The flag is set from the splash statement, with nothing between them.
        assertTrue(consent.contains("isTaskRoot)\n        splashPlays = splash\n"))
        val ask = consent.substringAfter("private fun AskForNotificationsOnce() {").substringBefore("\n    }\n")
        assertTrue(ask.contains("LaunchedEffect(Unit)"))
        val wait = ask.indexOf("if (splashPlays) delay(BrandFold.TOTAL_MS)")
        assertTrue(wait >= 0)
        // Both service checks run after the wait: connected, and enabled in the owner's Accessibility setting.
        val connected = ask.indexOf("PhoneAccessibilityService.active != null")
        val enabled = ask.indexOf("Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES")
        assertTrue(connected > wait)
        assertTrue(enabled > wait)
        assertTrue(ask.contains("ComponentName.unflattenFromString("))
        assertTrue(ask.contains("ComponentName(this@ConsentActivity, PhoneAccessibilityService::class.java)"))
        assertFalse(ask.contains("getEnabledAccessibilityServiceList"))
        assertTrue(ask.contains("checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED"))
        assertTrue(ask.contains("NotificationAsk.due(Build.VERSION.SDK_INT, granted, prefs.getBoolean(NotificationAsk.ASKED_KEY, false),"))
        assertTrue(ask.contains("getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE)"))
        // The flag is written before the dialog opens, so whatever happens next it is not asked again.
        val asked = ask.indexOf("putBoolean(NotificationAsk.ASKED_KEY, true)")
        val launch = ask.indexOf("notificationAsk.launch(")
        assertTrue(asked in 0 until launch)
        assertTrue(ask.contains("notificationAsk.launch(Manifest.permission.POST_NOTIFICATIONS)"))
        // Called from the pairing page only, once, and not from the review of a scanned code.
        val pairing = consent.substringAfter("ShellScreen.Pairing ->").substringBefore("\n        }\n")
        assertTrue(pairing.contains("AskForNotificationsOnce()"))
        assertTrue(pairing.indexOf("AskForNotificationsOnce()") < pairing.indexOf("PairingPage(null, pairFailed, scan)"))
        assertFalse(consent.substringAfter("ShellScreen.Review ->").substringBefore("\n").contains("AskForNotificationsOnce"))
        assertEquals(1, Regex("(?<!fun )AskForNotificationsOnce\\(\\)").findAll(consent).count())
    }

    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
