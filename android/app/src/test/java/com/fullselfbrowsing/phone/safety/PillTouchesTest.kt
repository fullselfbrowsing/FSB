package com.fullselfbrowsing.phone.safety

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PillTouchesTest {
    private val latch = PauseLatch()
    private val touches = PillTouches(latch)

    /** Android reports a touch, as the service hears it. */
    private fun reported(at: Long) {
        if (touches.onPill(at)) return
        touches.pauses(at)
        latch.trip()
    }

    @Test
    fun aTouchOnThePillPausesNothingInEitherOrder() {
        touches.touched(10_000)
        reported(10_040)
        assertFalse(latch.paused)

        reported(20_000)
        assertTrue(latch.paused)
        touches.touched(20_040)
        assertFalse(latch.paused)
    }

    @Test
    fun aTouchOnThePhonePauses() {
        reported(10_000)
        assertTrue(latch.paused)
        // Long after a touch on the pill too.
        latch.clearFromResumeControl()
        touches.touched(20_000)
        reported(20_400)
        assertTrue(latch.paused)
    }

    @Test
    fun aTouchOnThePillLeavesAnOlderPauseAlone() {
        reported(10_000)
        // Reported before the pill hears of it, which is where the pause used to end.
        reported(15_000)
        touches.touched(15_040)
        assertTrue(latch.paused)
        // And after.
        touches.touched(20_000)
        reported(20_040)
        assertTrue(latch.paused)
        // However often.
        reported(25_000)
        touches.touched(25_040)
        assertTrue(latch.paused)
    }

    @Test
    fun aPauseFromTheAppStandsToo() {
        latch.trip()
        reported(10_000)
        touches.touched(10_040)
        assertTrue(latch.paused)
    }

    @Test
    fun aDoubleTapOnThePillPausesNothing() {
        // One report for both taps, and the click with the second.
        reported(10_000)
        touches.touched(10_350)
        assertFalse(latch.paused)
        // One report for each tap.
        reported(20_000)
        reported(20_350)
        touches.touched(20_450)
        assertFalse(latch.paused)
    }

    @Test
    fun aDoubleTapOnThePillLeavesAnOlderPauseAlone() {
        reported(10_000)
        reported(15_000)
        reported(15_350)
        touches.touched(15_450)
        assertTrue(latch.paused)
    }

    @Test
    fun aTouchPausesAgainOnceTheAgentWentOn() {
        reported(10_000)
        latch.clearFromResumeControl()
        reported(20_000)
        assertTrue(latch.paused)
        touches.touched(20_040)
        assertFalse(latch.paused)
    }

    /** The touch is noted before the latch trips: after it, every touch would look like one during a pause. */
    @Test
    fun theServiceNotesATouchBeforeItPauses() {
        val service = File(
            System.getProperty("fsb.repo.root"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt",
        ).readText()
        val event = service.substringAfter("if (!tabPrompt && !localApproval && !onPill) {").substringBefore("}")
        val noted = event.indexOf("pillTouches.pauses(now)")
        assertTrue(noted >= 0 && noted < event.indexOf("PhoneEventWiring.onAccessibilityEvent(type, gestureSink, pauseLatch)"))
        assertTrue(service.contains("override fun touched() = pillTouches.touched(SystemClock.uptimeMillis())"))
    }
}
