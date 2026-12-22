package com.fullselfbrowsing.phone.act

import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.project.Bounds
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** A picture put together from windows, behind the privacy screen (quick task 261222-me6). */
class WindowPartsTest {
    @Test
    fun fsbsCoverIsNeverOneOfThem() {
        assertFalse(WindowParts.drawn(AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY))
        assertFalse(WindowParts.drawn(AccessibilityWindowInfo.TYPE_MAGNIFICATION_OVERLAY))
        for (type in listOf(AccessibilityWindowInfo.TYPE_APPLICATION, AccessibilityWindowInfo.TYPE_INPUT_METHOD)) {
            assertTrue(WindowParts.drawn(type))
            assertTrue(WindowParts.needed(type))
        }
        // A status bar that cannot be taken leaves a black strip, not a refusal.
        assertTrue(WindowParts.drawn(AccessibilityWindowInfo.TYPE_SYSTEM))
        assertFalse(WindowParts.needed(AccessibilityWindowInfo.TYPE_SYSTEM))
    }

    @Test
    fun aWindowGoesWhereItsContentIs() {
        val screen = Bounds(0, 0, 1080, 2340)
        assertEquals(screen, WindowParts.place(1080, 2340, screen))
        // A dialog's picture has room for its shadow on all four sides.
        val dialog = Bounds(100, 900, 980, 1400)
        assertEquals(Bounds(52, 852, 1028, 1448), WindowParts.place(976, 596, dialog))
        // An app the phone draws scaled is scaled to its place, and so is one drawn small.
        val half = Bounds(0, 1180, 1080, 2340)
        assertEquals(half, WindowParts.place(720, 773, half))
        assertEquals(half, WindowParts.place(1440, 1546, half))
    }
}
