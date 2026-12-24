package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.safety.ConfirmationGate
import com.fullselfbrowsing.phone.shell.PhoneSettings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Review A-WR-02 of quick task 261216-hhy: an approved held action starts only while it can still answer inside the
 * server's wait, counting the foreground wait, its own longest run and the settle wait.
 */
class HeldStartTest {
    private fun held(tool: String, params: String = "{}") =
        """{"id":"held","type":"mcp:execute-action","payload":{"tool":"$tool","params":$params}}"""

    private val click = held("click", """{"ref":"e4"}""")
    private val reads = ActionExecutor.WINDOW_READS * ActionExecutor.WINDOW_READ_WAIT_MS
    // The sink's first check comes after the prompt; the other waits can come before it.
    private val waitOnce = ActionExecutor.WINDOW_READ_WAIT_MS
    private val hold = held("cdpClickAndHold", """{"x":10,"y":20,"holdMs":10000}""")

    @Test
    fun theServersWaitIsManualTsDefaultAndThePhoneAdapterKeepsItForHeldFrames() {
        val manual = repoFile("vendor/fsb/mcp/src/tools/manual.ts").readText()
        val wait = Regex("""\? 150_000 : ([0-9_]+)""").find(manual)?.groupValues?.get(1)?.replace("_", "")?.toLong()
        assertEquals(HeldStart.SERVER_WAIT_MS, wait)
        // An execute-action frame goes to a phone with upstream's timeout, not a phone tool's own.
        val adapt = repoFile("vendor/fsb/mcp/src/phone/adapt.ts").readText()
        val action = adapt.substringAfter("export function adaptForPhone")
            .substringAfter("if (type === 'mcp:execute-action') {").substringBefore("\n  }\n")
        assertEquals(2, Regex(""", timeout \}""").findAll(action).count())
        assertFalse(action.contains("timeoutMs"))
        // The only tools the server waits longer for are not offered on a phone.
        assertTrue(manual.contains("new Set(['fill_sheet', 'read_sheet'])"))
        val hidden = repoFile("vendor/fsb/mcp/src/phone/tool-surface.ts").readText()
            .substringAfter("export const HIDDEN_PHONE_TOOLS = [").substringBefore("] as const")
        assertTrue(hidden.contains("'fill_sheet'") && hidden.contains("'read_sheet'"))
    }

    @Test
    fun anOrdinaryActionApprovedInsideAnyOfferedWindowStillStarts() {
        // Up to 1 s for the prompt to open after the frame arrives, then the owner's whole window.
        val open = 1_000L
        val longest = PhoneSettings.APPROVAL_CHOICES.max() * 1000L
        assertEquals(ConfirmationGate.TIMEOUT_MS, longest)
        for (raw in listOf(
            click,
            held("type", """{"ref":"e4","text":"hello"}"""),
            held("cdpClickAt", """{"x":10,"y":20}"""),
            held("doubleClick", """{"ref":"e4"}"""),
            held("navigate", """{"url":"app://com.example.mail"}"""),
            held("cdpDrag", """{"startX":10,"startY":20,"endX":10,"endY":900}"""),
            held("cdpDragVariableSpeed", """{"startX":10,"startY":20,"endX":10,"endY":900,"steps":20}"""),
        )) {
            for (seconds in PhoneSettings.APPROVAL_CHOICES) {
                assertFalse("$raw at $seconds s", HeldStart.late(0L, open + seconds * 1000L, raw))
                // Round 3 IN-02: the executor's own waits before it opens the prompt, for the window in front and the
                // start, come out of that second first, and the approval still starts.
                assertFalse("$raw at $seconds s", HeldStart.late(0L, open + (reads - waitOnce) + seconds * 1000L, raw))
            }
        }
    }

    @Test
    fun aHoldCountsAtItsCapAndOneThatCouldNoLongerAnswerDoesNotStart() {
        val run = ActionExecutor.MAX_HOLD_MS + ActionExecutor.BADGE_INPUT_WAIT_MS + reads +
            PlatformGestureSink.GESTURE_GRACE_MS
        assertEquals(run, ActionExecutor.longestRunMs(hold))
        // The caller chose a short hold, and it still counts at the cap.
        assertEquals(run, ActionExecutor.longestRunMs(held("cdpClickAndHold", """{"x":10,"y":20,"holdMs":600}""")))
        val cutoff = HeldStart.SERVER_WAIT_MS - HeldStart.FOREGROUND_WAIT_MS - run - SettledWait.MAX_MS - HeldStart.MARGIN_MS
        assertEquals(cutoff, HeldStart.cutoffMs(hold))
        assertFalse(HeldStart.late(5_000L, 5_000L + cutoff, hold))
        assertTrue(HeldStart.late(5_000L, 5_000L + cutoff + 1, hold))
        // The same lateness lets an ordinary tap through.
        assertFalse(HeldStart.late(5_000L, 5_000L + cutoff + 1, click))
    }

    @Test
    fun aScrollCountsEverySwipeAndAScrollToAnEdgeItsTimeLimit() {
        val tap = ActionExecutor.longestRunMs(click)
        val scroll = ActionExecutor.longestRunMs(held("scroll", """{"direction":"down","amount":5000}"""))
        val edge = ActionExecutor.longestRunMs(held("scrollToBottom", """{"ref":"e2"}"""))
        assertEquals(edge, ActionExecutor.longestRunMs(held("scrollToTop", """{"ref":"e2"}""")))
        assertTrue(tap < scroll && tap < edge)
        val grace = PlatformGestureSink.GESTURE_GRACE_MS
        // The waits for an unreadable window count once a call, not once a swipe.
        assertEquals(ScrollPaths.MAX_SWIPES * (tap - reads - grace) + reads + grace, scroll)
        // Its own time limit, and the step it may be in when that runs out.
        val drag = tap - reads - grace
        assertEquals(PlatformGestureSink.EDGE_MAX_MS + drag + PlatformGestureSink.EDGE_PAUSE_MS + reads + grace, edge)
        // A select_option is two touches with a wait for its list between them.
        val select = ActionExecutor.longestRunMs(held("selectOption", """{"ref":"e2","value":"English"}"""))
        assertEquals(2 * drag + SettledWait.MAX_MS + reads + reads + grace, select)
        val press = ActionExecutor.longestRunMs(held("rightClick", """{"ref":"e2"}"""))
        assertEquals(PlatformGestureSink.MAX_LONG_PRESS_MS + ActionExecutor.BADGE_INPUT_WAIT_MS + reads + grace, press)
        // Counted at the longest Touch and hold delay, it can still start for as long as any approval window lasts.
        assertTrue(HeldStart.cutoffMs(held("rightClick", """{"ref":"e2"}""")) >= PhoneSettings.APPROVAL_CHOICES.max() * 1000L)
        // Even the longest still has a moment to be approved in.
        assertTrue(HeldStart.cutoffMs(held("scrollToBottom", """{"ref":"e2"}""")) > 0)
    }

    @Test
    fun anActionStartedAtItsCutoffAnswersInsideTheServersWaitCountingItsOwnTime() {
        for (raw in listOf(click, hold, held("scroll"), held("scrollToTop"), held("cdpDragVariableSpeed"), held("selectOption"), held("rightClick"))) {
            val answer = HeldStart.cutoffMs(raw) + HeldStart.FOREGROUND_WAIT_MS + ActionExecutor.longestRunMs(raw) +
                SettledWait.MAX_MS
            assertTrue(raw, answer + HeldStart.MARGIN_MS <= HeldStart.SERVER_WAIT_MS)
            assertTrue(raw, ActionExecutor.longestRunMs(raw) > PlatformGestureSink.GESTURE_GRACE_MS)
        }
    }

    @Test
    fun theTimesAreThePhonesOwn() {
        val main = "android/app/src/main/java/com/fullselfbrowsing/phone"
        // The pill's wait before each gesture, private to OverlayBadge.kt.
        val badge = repoFile("$main/indicator/OverlayBadge.kt").readText()
        assertTrue(badge.contains("private const val INPUT_WAIT_MS = ${ActionExecutor.BADGE_INPUT_WAIT_MS}L"))
        val sink = repoFile("$main/act/PlatformGestureSink.kt").readText()
        assertTrue(sink.contains("val end = wait.await(durationMs + GESTURE_GRACE_MS)"))
        assertTrue(sink.contains("STEP_MS * steps"))
        assertTrue(sink.contains("maxSteps = EDGE_STEPS"))
        val executor = repoFile("$main/act/ActionExecutor.kt").readText()
        assertTrue(executor.contains(".coerceIn(MIN_HOLD_MS, MAX_HOLD_MS)"))
        assertTrue(executor.contains("if (steps > MAX_VARIABLE_STEPS || delay > 60_000L)"))
        // Only the hold and the variable-speed drag take a length from the caller.
        assertEquals(1, Regex("""field\(raw, "holdMs"\)""").findAll(executor).count())
        val settle = repoFile("$main/act/SettledWait.kt").readText()
        assertTrue(settle.contains("if (elapsed >= MAX_MS)"))
        // The service waits for the foreground with this constant, not a number of its own.
        val service = repoFile("$main/PhoneAccessibilityService.kt").readText()
        assertTrue(service.contains("SystemClock.elapsedRealtime() + HeldStart.FOREGROUND_WAIT_MS"))
        // One wait for a window with no tree yet, private to the service (re-review CR-01 of quick task 261216-pn4).
        fun constant(name: String): Long =
            Regex("""private const val $name = (\d+)L?\n""").find(service)?.groupValues?.get(1)?.toLong() ?: 0L
        assertEquals(ActionExecutor.WINDOW_READ_WAIT_MS, constant("ROOTLESS_RETRIES") * constant("ROOTLESS_WAIT_MS"))
        // Round 3 IN-02: three waits a call, the window in front, a point's start and the sink's first check.
        assertEquals(3, ActionExecutor.WINDOW_READS)
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
