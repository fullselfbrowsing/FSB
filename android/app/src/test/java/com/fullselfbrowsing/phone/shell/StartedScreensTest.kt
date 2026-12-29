package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Review WR-56: FSB's own screen counts as in front while any of its instances is started, so the stop of one that is
 * going away cannot hide another that is in front. PhoneAccessibilityService reads it as `ConsentActivity.showing`.
 */
class StartedScreensTest {
    @Test
    fun theScreenShowsUntilItsLastInstanceStops() {
        val screens = StartedScreens()
        assertFalse(screens.any)
        screens.started()
        assertTrue(screens.any)
        // A new instance starts before the one it replaces stops, as a launch that recreates the screen in front does.
        screens.started()
        screens.stopped()
        assertTrue("the old instance's stop hid the new one in front", screens.any)
        screens.stopped()
        assertFalse(screens.any)
    }

    @Test
    fun aRotationLeavesTheScreenShowingOnceTheNewInstanceStarts() {
        val screens = StartedScreens()
        screens.started()
        // A configuration change stops the old instance before the new one starts.
        screens.stopped()
        assertFalse(screens.any)
        screens.started()
        assertTrue(screens.any)
    }

    @Test
    fun aStrayStopCannotHideAScreenThatStartsLater() {
        val screens = StartedScreens()
        screens.stopped()
        screens.stopped()
        assertFalse(screens.any)
        screens.started()
        assertTrue(screens.any)
        screens.stopped()
        assertFalse(screens.any)
    }
}
