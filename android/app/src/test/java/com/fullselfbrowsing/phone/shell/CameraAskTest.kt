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

    @Test fun aDismissedPromptIsAskedAgainAndOnlyARefusalAfterARefusalIsForGood() {
        // Review IN-55. Android 11 and later answer a dismissed prompt, a tap outside it or Back, as refused with no
        // rationale, the same as a camera refused for good, and show the prompt again at the next ask. At every answer
        // the Pair step shows Shut, which opens App info, exactly when Android would show no prompt at the next ask, and
        // Off, which asks again, while it would.
        val sequences = listOf(
            "dismiss", "dismiss dismiss dismiss", "refuse", "refuse dismiss", "refuse refuse", "refuse refuse dismiss",
            "dismiss refuse dismiss refuse", "allow", "dismiss allow", "refuse allow",
            // Taken back in Settings: Android shows the rationale before it asks again, so that refusal counts too.
            "allow revoke refuse", "allow revoke dismiss", "refuse allow revoke refuse refuse",
            // A grant for this time only ran out: Android asks as if never asked, and a grant forgot the refusal before.
            "allow expire dismiss", "refuse allow expire dismiss", "refuse allow expire refuse refuse",
        )
        for (sequence in sequences) {
            val camera = CameraPermission()
            val fsb = Fsb(camera)
            for ((at, step) in sequence.split(" ").withIndex()) {
                val where = "$sequence, step ${at + 1}"
                when (step) {
                    "revoke" -> camera.revoke()
                    "expire" -> camera.expire()
                    else -> {
                        val shown = fsb.ask(answer = when (step) { "allow" -> true; "refuse" -> false; else -> null })
                        val expected = when {
                            camera.granted -> ScanState.Live
                            camera.prompts -> ScanState.Off
                            else -> ScanState.Shut
                        }
                        assertEquals(where, expected, shown)
                    }
                }
            }
        }
        assertEquals("cameraRefused", CameraAsk.REFUSED_KEY)
        assertEquals("handset", NotificationAsk.PREFS)
    }

    /** The camera permission as Android 11 and later keep it for one app. */
    private class CameraPermission {
        var granted = false
            private set

        /** Refusals since the last grant: one shows the rationale, a second fixes it, and no prompt shows after. */
        private var refusals = 0

        val rationale: Boolean get() = !granted && refusals == 1
        val prompts: Boolean get() = !granted && refusals < 2

        /** An ask, answered if a prompt shows: true allows, false refuses, null dismisses. */
        fun ask(answer: Boolean?): Boolean {
            if (granted || !prompts) return granted
            when (answer) {
                true -> { granted = true; refusals = 0 }
                false -> refusals += 1
                null -> Unit
            }
            return granted
        }

        fun revoke() { granted = false; refusals = 1 }

        fun expire() { granted = false; refusals = 0 }
    }

    /** ConsentActivity's side, as requestCamera and the camera callback run it, with the flag the handset prefs keep. */
    private class Fsb(private val camera: CameraPermission) {
        private var refused = false

        fun ask(answer: Boolean?): ScanState {
            // requestCamera: a rationale before the prompt is a refusal made elsewhere.
            if (camera.rationale) refused = true
            val granted = camera.ask(answer)
            // The callback.
            val rationale = !granted && camera.rationale
            val forGood = CameraAsk.forGood(granted, rationale, refused)
            refused = CameraAsk.refusedAfter(granted, rationale, refused)
            // PairStep's LaunchedEffect on the answer.
            return when {
                granted -> ScanState.Live
                forGood -> ScanState.Shut
                else -> ScanState.Off
            }
        }
    }
}
