package com.fullselfbrowsing.phone.project

import android.view.accessibility.AccessibilityWindowInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Review CR-01 of quick task 261216-600: an Off, Ask or no-go app on screen beside the app in front, in split screen,
 * a pop-up window or picture in picture, is painted out of every screenshot and still, and no touch lands in it.
 */
class ShownWindowsTest {
    private val app = AccessibilityWindowInfo.TYPE_APPLICATION
    private val codes = mapOf("com.example.off" to "app_off", "com.example.ask" to "app_ask", "com.google.android.gm" to "no_go")
    private val answer: (String) -> String? = { codes[it] }

    // Split screen: an Auto app on top, an Off app below, the status bar, FSB's pill over both.
    private val top = ShownWindow("com.example.mail", app, 2, Bounds(0, 0, 1080, 1170))
    private val bottom = ShownWindow("com.example.off", app, 1, Bounds(0, 1200, 1080, 2400))
    private val bar = ShownWindow("com.android.systemui", AccessibilityWindowInfo.TYPE_SYSTEM, 5, Bounds(0, 0, 1080, 80))
    private val pill = ShownWindow(WindowFilter.OWN_PACKAGE, AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY, 9, Bounds(0, 0, 1080, 2400))

    @Test
    fun aScreenshotPaintsOutEveryWindowThatIsNotAuto() {
        assertEquals(CaptureMask.Paint(listOf(bottom.bounds!!)), ShownWindows.mask(listOf(bar, top, bottom, pill), answer))
        // A picture-in-picture window of an Ask app over the Auto app is painted out too.
        val pip = ShownWindow("com.example.ask", app, 3, Bounds(700, 1800, 1050, 2000))
        assertEquals(CaptureMask.Paint(listOf(pip.bounds!!)), ShownWindows.mask(listOf(top, pip), answer))
        // Only Auto windows: nothing to paint.
        assertEquals(CaptureMask.NONE, ShownWindows.mask(listOf(bar, top, pill), answer))
    }

    @Test
    fun aWindowThatIsNotAutoWithBoundsThatCannotBeReadRefusesWithItsCode() {
        assertEquals(CaptureMask.Refuse("app_off"), ShownWindows.mask(listOf(top, bottom.copy(bounds = null)), answer))
        assertEquals(CaptureMask.Refuse("no_go"), ShownWindows.mask(listOf(top, ShownWindow("com.google.android.gm", app, 1, Bounds(0, 0, 0, 0))), answer))
        // An Auto window with no bounds paints nothing and refuses nothing.
        assertEquals(CaptureMask.NONE, ShownWindows.mask(listOf(top.copy(bounds = null)), answer))
    }

    @Test
    fun anApplicationWindowThatCannotBeReadOrRecentsRefusesTheScreenshot() {
        val rootless = ShownWindow(null, app, 1, Bounds(0, 1200, 1080, 2400))
        assertEquals(CaptureMask.Refuse(ShownWindows.UNREADABLE), ShownWindows.mask(listOf(top, rootless), answer))
        // A system window with no tree is not an app's.
        assertEquals(CaptureMask.NONE, ShownWindows.mask(listOf(top, rootless.copy(type = AccessibilityWindowInfo.TYPE_SYSTEM)), answer))
        val recents = ShownWindow("com.example.launcher", app, 1, Bounds(0, 0, 1080, 2400), overview = true)
        assertEquals(CaptureMask.Refuse(ShownWindows.UNREADABLE), ShownWindows.mask(listOf(recents), answer))
        // The app's own code wins over an unreadable window.
        assertEquals(CaptureMask.Refuse("app_off"), ShownWindows.mask(listOf(rootless, bottom.copy(bounds = null)), answer))
    }

    @Test
    fun aTouchReachesTheTopWindowUnderItAndPassesOverTheOverlays() {
        assertEquals("com.example.off", ShownWindows.at(listOf(pill, bar, top, bottom), 500, 1500)?.pkg)
        assertEquals("com.example.mail", ShownWindows.at(listOf(pill, bar, top, bottom), 500, 600)?.pkg)
        assertEquals("com.android.systemui", ShownWindows.at(listOf(pill, bar, top, bottom), 500, 40)?.pkg)
        // The gap at the divider is in no window, and a right or bottom edge is outside.
        assertNull(ShownWindows.at(listOf(pill, top, bottom), 500, 1180))
        assertNull(ShownWindows.at(listOf(top), 1080, 100))
        // Picture in picture on top of the Auto app takes the touch.
        val pip = ShownWindow("com.example.ask", app, 3, Bounds(700, 800, 1050, 1000))
        assertEquals("com.example.ask", ShownWindows.at(listOf(top, pip), 800, 900)?.pkg)
        assertEquals("com.example.ask", ShownWindows.at(listOf(pip, top), 800, 900)?.pkg)
        val magnifier = ShownWindow("com.android.systemui", AccessibilityWindowInfo.TYPE_MAGNIFICATION_OVERLAY, 10, Bounds(0, 0, 1080, 2400))
        assertEquals("com.example.mail", ShownWindows.at(listOf(magnifier, top), 10, 10)?.pkg)
    }

    @Test
    fun aWindowTakesATouchWhereTheWindowListSaysAndNotWhereItsRootReaches() {
        // Quick task 261228-prh, measured on Android 15: a keyboard's root starts under the status bar, over the whole app.
        val keys = Bounds(0, 1499, 1080, 2274)
        val keyboard = AccessibilityWindowInfo.TYPE_INPUT_METHOD
        assertTrue(ShownWindows.mayTake(keyboard, keys, 540, 1499))
        for ((x, y) in listOf(540 to 1498, 540 to 2274, 1080 to 1600, -1 to 1600)) assertFalse("$x, $y", ShownWindows.mayTake(keyboard, keys, x, y))
        assertFalse(ShownWindows.mayTake(keyboard, null, 540, 1600))
        // Another app's accessibility overlay can have a button, though it is not the app a touch there is checked for.
        val overlay = AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY
        assertTrue(ShownWindows.mayTake(overlay, keys, 540, 1600))
        assertNull(ShownWindows.at(listOf(ShownWindow("com.example.menu", overlay, 9, keys)), 540, 1600))
        assertFalse(ShownWindows.mayTake(AccessibilityWindowInfo.TYPE_MAGNIFICATION_OVERLAY, keys, 540, 1600))
    }

    @Test
    fun theFirstPointInAWindowThatIsNotAutoNamesItsAppAndCode() {
        val windows = listOf(pill, bar, top, bottom)
        assertNull(ShownWindows.refusalAt(windows, listOf(500 to 600), answer))
        assertEquals("com.example.off" to "app_off", ShownWindows.refusalAt(windows, listOf(500 to 1500), answer))
        // A drag that starts in the Auto app and ends in the Off app.
        assertEquals("com.example.off" to "app_off", ShownWindows.refusalAt(windows, listOf(500 to 600, 500 to 1500), answer))
        assertNull(ShownWindows.refusalAt(windows, emptyList(), answer))
    }

    @Test
    fun screenRectanglesArePlacedOnTheScaledPictureRoundedOutward() {
        val rects = listOf(Bounds(0, 1200, 1080, 2400), Bounds(701, 801, 1049, 999))
        assertEquals(
            listOf(Bounds(0, 400, 360, 800), Bounds(233, 267, 350, 333)),
            ShownWindows.pixels(rects, 1080, 2400, 360, 800),
        )
        // Clipped to the picture, and a rectangle wholly off it is dropped.
        assertEquals(listOf(Bounds(0, 0, 100, 100)), ShownWindows.pixels(listOf(Bounds(-50, -50, 500, 500), Bounds(200, 200, 300, 300)), 100, 100, 100, 100))
        assertEquals(emptyList<Bounds>(), ShownWindows.pixels(emptyList(), 0, 0, 0, 0))
        assertNull(ShownWindows.pixels(rects, 0, 2400, 360, 800))
        assertNull(ShownWindows.pixels(rects, 1080, 2400, 0, 800))
    }

    @Test
    fun theServiceChecksEveryWindowForScreenshotsStillsAndTouches() {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val service = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        assertTrue(service.contains("ScreenshotGrab.grab(this, if (overlays) layerOnly else quiet, ::captureMask, PhoneSettings.read(this).screenshotPx, part, underOverlay(kept = overlays))"))
        assertTrue(service.contains("ScreenshotGrab.still(this, { asked -> val request = protectedSession.quietly(asked); mainExecutor.execute { badge.quietly(request) } }, taken, ::captureMask,"))
        assertTrue(service.contains("perception.windowsRefusal = { (captureMask() as? CaptureMask.Refuse)?.code }"))
        assertTrue(service.contains("windowPackageAt = { x, y -> ShownWindows.at(shownWindows(), x, y)?.pkg }"))
        assertTrue(service.contains("platformSink.pointRefused = { x, y ->"))
        val still = service.substringAfter("private fun stillRefusal(): String? {").substringBefore("\n    }\n")
        assertTrue(still.contains("captureMask() is CaptureMask.Refuse -> RecordingTimeline.BLOCKED_APP"))
        val mask = service.substringAfter("private fun captureMask(): CaptureMask {").substringBefore("\n    }\n")
        assertTrue(mask.contains("ShownWindows.mask(shownWindows(overview = true), AppAccess::answer)"))
    }
}
