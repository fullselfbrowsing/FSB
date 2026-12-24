package com.fullselfbrowsing.phone.project

import android.view.accessibility.AccessibilityWindowInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Review CR-02 of quick task 261216-pn4: the gesture sink's backstop is keyed on the one system screen the owner
 * approved the action for, not on the window in front. A touch decided for another app, a ref's fallback tap or a
 * scroll's swipe never lands on the permission screen or the package installer without that approval. A window
 * whose tree cannot be read yet is waited for briefly and then refused (the re-review's CR-01).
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
    fun aPointOnAnAutoAppGoesAhead() {
        // FSB's pill is passed over, so the Auto app under it is the window checked.
        assertFalse(refused(100, 100, null))
        assertFalse(refused(100, 2100, null))
        // A game or a canvas: its root can be read, even with nothing under it, so it is an ordinary readable window.
        val game = ShownWindow("com.example.game", app, 5, Bounds(0, 0, 1080, 2400))
        assertFalse(ShownWindows.touchRefused(listOf(game, pill), 500, 1500, answer, null))
    }

    @Test
    fun aPointOnAWindowThatCannotBeReadIsRefused() {
        // Re-review CR-01: a dialog right after it opens is listed before its tree can be read, and it may be the
        // permission screen. Whatever was approved, nothing touches it.
        val opening = dialog.copy(pkg = null)
        assertTrue(ShownWindows.touchRefused(listOf(mail.copy(pkg = null)), 100, 100, answer, null))
        assertTrue(ShownWindows.touchRefused(listOf(mail, opening, pill), 500, 1500, answer, null))
        assertTrue(ShownWindows.touchRefused(listOf(mail, opening, pill), 500, 1500, answer, permissions))
        // No window could be listed at all.
        assertTrue(ShownWindows.touchRefused(emptyList(), 100, 100, answer, null))
        // The readable app beside it is still touched.
        assertFalse(ShownWindows.touchRefused(listOf(mail, opening, pill), 500, 600, answer, null))
        // A system window such as the status bar is not an app's, as for screenshots.
        val bar = ShownWindow(null, AccessibilityWindowInfo.TYPE_SYSTEM, 8, Bounds(0, 0, 1080, 80))
        assertFalse(ShownWindows.touchRefused(listOf(mail, bar), 500, 40, answer, null))
        assertTrue(ShownWindows.unreadableAt(listOf(mail, opening), 500, 1500))
        assertFalse(ShownWindows.unreadableAt(listOf(mail, opening), 500, 600))
    }

    @Test
    fun aWindowThatBecomesReadableWithinTheWaitIsCheckedAsItIs() {
        // The dialog's tree arrives on the second read: the touch is decided on what it turned out to be.
        var reads = 0
        var pauses = 0
        val lists = listOf(listOf(mail, dialog.copy(pkg = null), pill), windows)
        val read = { lists[minOf(reads++, lists.size - 1)] }
        val settled = ShownWindows.settled(read, 500, 1500, 3) { pauses += 1; true }
        assertEquals(2, reads)
        assertEquals(1, pauses)
        assertTrue(ShownWindows.touchRefused(settled, 500, 1500, answer, null))
        assertFalse(ShownWindows.touchRefused(settled, 500, 1500, answer, permissions))
        // An ordinary app's window that arrives in time is touched.
        reads = 0
        val app = listOf(listOf(mail.copy(pkg = null)), listOf(mail.copy(pkg = null)), listOf(mail))
        val arrived = ShownWindows.settled({ app[minOf(reads++, app.size - 1)] }, 100, 100, 3) { true }
        assertEquals(3, reads)
        assertFalse(ShownWindows.touchRefused(arrived, 100, 100, answer, null))
    }

    @Test
    fun aWindowStillUnreadableAfterTheWaitIsRefusedAndAReadableOneIsNotWaitedFor() {
        var reads = 0
        var pauses = 0
        val stuck = listOf(mail, dialog.copy(pkg = null), pill)
        val settled = ShownWindows.settled({ reads += 1; stuck }, 500, 1500, 3) { pauses += 1; true }
        assertEquals(4, reads)
        assertEquals(3, pauses)
        assertTrue(ShownWindows.touchRefused(settled, 500, 1500, answer, permissions))
        // On the main thread the pause answers false: one read, no wait, and the touch is still refused.
        reads = 0
        val main = ShownWindows.settled({ reads += 1; stuck }, 500, 1500, 3) { false }
        assertEquals(1, reads)
        assertTrue(ShownWindows.touchRefused(main, 500, 1500, answer, null))
        // A readable window, or an unreadable one elsewhere on screen, costs no wait.
        reads = 0
        pauses = 0
        ShownWindows.settled({ reads += 1; stuck }, 500, 600, 3) { pauses += 1; true }
        ShownWindows.settled({ reads += 1; windows }, 500, 1500, 3) { pauses += 1; true }
        assertEquals(2, reads)
        assertEquals(0, pauses)
    }
}
