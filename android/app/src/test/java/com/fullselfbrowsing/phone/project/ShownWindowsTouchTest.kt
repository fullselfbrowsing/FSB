package com.fullselfbrowsing.phone.project

import android.view.accessibility.AccessibilityWindowInfo
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Review CR-02 of quick task 261216-pn4: the gesture sink's backstop is keyed on the one system screen the owner
 * approved the action for, not on the window in front. A touch decided for another app, a ref's fallback tap or a
 * scroll's swipe never lands on the permission screen or the package installer without that approval.
 */
class ShownWindowsTouchTest {
    private val app = AccessibilityWindowInfo.TYPE_APPLICATION
    private val permissions = "com.google.android.permissioncontroller"
    private val installer = "com.android.packageinstaller"
    private val codes = mapOf("com.example.off" to "app_off", "com.example.ask" to "app_ask")
    private val answer: (String) -> String? = { codes[it] }

    // An Auto app in full screen, a permission dialog over its lower half, an installer window at the bottom right,
    // an Off app's picture-in-picture window at the top right, and FSB's pill over everything.
    private val mail = ShownWindow("com.example.mail", app, 1, Bounds(0, 0, 1080, 2400))
    private val dialog = ShownWindow(permissions, app, 3, Bounds(0, 1200, 1080, 2000))
    private val install = ShownWindow(installer, app, 4, Bounds(700, 2100, 1080, 2400))
    private val off = ShownWindow("com.example.off", app, 2, Bounds(700, 0, 1080, 300))
    private val pill = ShownWindow(WindowFilter.OWN_PACKAGE, AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY, 9, Bounds(0, 0, 1080, 2400))
    private val windows = listOf(mail, dialog, install, off, pill)

    private fun refused(x: Int, y: Int, approved: String?) = ShownWindows.touchRefused(windows, x, y, answer, approved)

    @Test
    fun aPointOnTheApprovedScreenGoesAhead() {
        assertFalse(refused(500, 1500, permissions))
        assertFalse(refused(800, 2200, installer))
    }

    @Test
    fun aPointOnASystemScreenThatWasNotApprovedIsRefusedInFrontOrNot() {
        // Nothing approved: the dialog in front, as a touch decided for the app behind it would find it.
        assertTrue(refused(500, 1500, null))
        // Approved for another screen: the installer's window is refused while the permission dialog is approved.
        assertTrue(refused(800, 2200, permissions))
        assertTrue(refused(500, 1500, installer))
        // An approval for an ordinary app opens no system screen.
        assertTrue(refused(500, 1500, "com.example.mail"))
    }

    @Test
    fun aPointOnAnAppThatIsNotAutoIsRefusedWhateverWasApproved() {
        assertTrue(refused(800, 100, null))
        assertTrue(refused(800, 100, permissions))
    }

    @Test
    fun aPointOnAnAutoAppOrInNoReadableWindowGoesAhead() {
        // FSB's pill is passed over, so the Auto app under it is the window checked.
        assertFalse(refused(100, 100, null))
        assertFalse(refused(100, 2100, null))
        assertFalse(ShownWindows.touchRefused(listOf(mail.copy(pkg = null)), 100, 100, answer, null))
        assertFalse(ShownWindows.touchRefused(emptyList(), 100, 100, answer, null))
    }
}
