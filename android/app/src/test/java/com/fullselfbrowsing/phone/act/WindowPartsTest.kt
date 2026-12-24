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

    private fun app(id: Int, layer: Int = 0, frame: Bounds = Bounds(0, 0, 1080, 2340), app: String = "a") =
        WindowPart(id, layer, frame, AccessibilityWindowInfo.TYPE_APPLICATION, app)

    @Test
    fun thePageUnderAMenuIsRememberedFromBeforeItOpened() {
        val trail = WindowTrail()
        val page = app(1)
        val menu = app(2, frame = Bounds(496, 226, 1047, 957))
        assertEquals(emptyList<WindowPart>(), trail.under(listOf(page)))
        trail.note(listOf(page))
        assertEquals(emptyList<WindowPart>(), trail.under(listOf(page)))
        // Android lists the menu alone.
        trail.note(listOf(menu))
        assertEquals(listOf(page), trail.under(listOf(menu)))
        // A dialog over it, of another app too, stands over both.
        val dialog = app(3, app = "b")
        trail.note(listOf(dialog))
        trail.note(listOf(dialog))
        assertEquals(listOf(page, menu), trail.under(listOf(dialog)))
        // The keyboard or the shade alone changes nothing.
        trail.note(emptyList())
        assertEquals(listOf(page, menu), trail.under(listOf(dialog)))
        // Closed: the page is back, with nothing under it, and what stood over it is forgotten.
        trail.note(listOf(page))
        assertEquals(emptyList<WindowPart>(), trail.under(listOf(page)))
        trail.note(listOf(menu.copy(id = 4)))
        assertEquals(listOf(page), trail.under(listOf(menu.copy(id = 4))))
    }

    @Test
    fun theTrailKeepsTheirOrderAndForgetsTheOldest() {
        val trail = WindowTrail()
        // Two apps side by side, listed top first.
        trail.note(listOf(app(2, layer = 5), app(1, layer = 3)))
        trail.note(listOf(app(3)))
        assertEquals(listOf(1, 2), trail.under(listOf(app(3))).map { it.id })
        for (id in 4..9) trail.note(listOf(app(id)))
        assertEquals(listOf(5, 6, 7, 8), trail.under(listOf(app(9))).map { it.id })
    }

    @Test
    fun onlyAPictureWithAHoleAsksForWhatIsBehindIt() {
        assertFalse(WindowParts.open(1080, 2340) { _, _ -> 0xff })
        // The bars at the edges are not looked at.
        assertFalse(WindowParts.open(1080, 2340) { _, y -> if (y < 80 || y > 2260) 0 else 0xff })
        assertTrue(WindowParts.open(1080, 2340) { x, y -> if (x in 496..1047 && y in 226..957) 0xff else 0 })
        // A sheet dims what is behind it.
        assertTrue(WindowParts.open(1080, 2340) { _, y -> if (y > 1200) 0xff else 0x52 })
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
