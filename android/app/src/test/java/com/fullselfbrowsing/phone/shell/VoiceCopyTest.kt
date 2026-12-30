package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.autopilot.Ending
import com.fullselfbrowsing.phone.autopilot.FsbTrial
import com.fullselfbrowsing.phone.autopilot.VoiceFace.Line
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Test

class VoiceCopyTest {
    @Test
    fun theLinesAreTheDesigns() {
        assertEquals("Listening…", VoiceCopy.of(Line.Listening))
        assertEquals("“Set a 10 minute timer”", VoiceCopy.of(Line.Said("Set a 10 minute timer")))
        assertEquals("Got it. 20 minutes", VoiceCopy.of(Line.Took("20 minutes")))
        assertEquals("Got it", VoiceCopy.of(Line.Took(" ")))
        assertEquals("Stopped", VoiceCopy.of(Line.Stopped))
        assertEquals("Done", VoiceCopy.of(Line.Done))
        assertEquals("Can’t tell voices apart", VoiceCopy.of(Line.Unlocked))
        assertEquals("Listen to everyone", VoiceCopy.EVERYONE)
    }

    @Test
    fun aStepSaysTheModelsReasonOrWhatTheCallDoes() {
        assertEquals("Choosing 10 minutes", VoiceCopy.of(Line.Does("click", "Choosing 10 minutes")))
        assertEquals("Reading the screen", VoiceCopy.of(Line.Does("get_page_snapshot", "")))
        assertEquals("Reading the screen", VoiceCopy.of(Line.Does("read_page", "")))
        assertEquals("Looking at the screen", VoiceCopy.of(Line.Does("capture_screenshot", "")))
        assertEquals("Tapping", VoiceCopy.of(Line.Does("double_click", "")))
        assertEquals("Typing", VoiceCopy.of(Line.Does("type_text", "")))
        assertEquals("Opening an app", VoiceCopy.of(Line.Does("open_tab", "")))
        assertEquals("Scrolling", VoiceCopy.of(Line.Does("scroll_to_element", "")))
        assertEquals("Working", VoiceCopy.of(Line.Does("wait_for_element", "")))
    }

    /** No code reaches the user, and each reason the engine and the voice have is told in words of its own. */
    @Test
    fun everyReasonHasWords() {
        val other = VoiceCopy.why("something else")
        val known = listOf(
            Ending.STOPPED, Ending.STEPS, Ending.TIME, Ending.PAUSED, Ending.EMPTY, Ending.REFUSED, Ending.KEY, Ending.CREDIT,
            Ending.MODEL, Ending.BUSY, Ending.PROVIDER, Ending.PHONE, "auth", "billing", "missing_model", "timeout", "network",
            "unavailable", "rate_limited", "microphone",
        ) + FsbTrial.WORDS
        for (reason in known) assertNotEquals(reason, other, VoiceCopy.why(reason))
        for (reason in known + listOf(Ending.INTERNAL, "rejected", "invalid", "failing", "fail_task")) {
            assertFalse(reason, VoiceCopy.why(reason).contains('_'))
        }
        // Whoever has no key and no account hears nothing of either.
        assertEquals("each its own", FsbTrial.WORDS.size, FsbTrial.WORDS.map(VoiceCopy::why).toSet().size)
        for (reason in FsbTrial.WORDS) assertFalse(reason, Regex("refused the key|out of credit|OpenRouter (is busy|didn)").containsMatchIn(VoiceCopy.why(reason)))
    }

    @Test
    fun anAnswerLosesTheMarksOfMarkdown() {
        assertEquals("Two alarms\n7:00 and 8:30", VoiceCopy.of(Line.Answer("## Two alarms\n\n- **7:00** and `8:30`")))
        assertEquals("5 * 3 = 15", VoiceCopy.plain("5 * 3 = 15"))
        assertEquals("snake_case stays", VoiceCopy.plain("snake_case stays"))
    }
}
