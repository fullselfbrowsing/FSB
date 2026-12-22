package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The onboarding's camera question, the rules ConsentActivity asks it by (D-20, Pattern 8). */
class CameraAskTest {
    @Test fun theQuestionClosesByItselfAtTheNotificationAsksLimit() {
        // Review WR-54: App info, or a prompt left for another app, sends nothing back while FSB is away, so the question
        // cannot keep the agent refused until FSB has focus again. It closes at the notification ask's limit.
        assertEquals(10 * 60_000L, NotificationAsk.OPEN_MS)
        val opened = 7_000_000L
        assertFalse("none open", CameraAsk.open(0L, opened))
        assertTrue(CameraAsk.open(opened, opened))
        assertTrue(CameraAsk.open(opened, opened + NotificationAsk.OPEN_MS - 1))
        assertFalse("left in App info past the limit", CameraAsk.open(opened, opened + NotificationAsk.OPEN_MS))
        assertFalse("hours later", CameraAsk.open(opened, opened + 3 * 3_600_000L))
        assertFalse("a clock earlier than the opening, as after a reboot", CameraAsk.open(opened, opened - 1))
        // A screen rebuilt after a configuration change carries the time it opened, so the limit still counts from there.
        val carried = opened
        assertTrue(CameraAsk.open(carried, opened + 60_000L))
        assertFalse(CameraAsk.open(carried, opened + NotificationAsk.OPEN_MS + 60_000L))
    }
}
