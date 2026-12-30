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
        val manual = repoFile("mcp/src/tools/manual.ts").readText()
        val wait = Regex("""\? 150_000 : ([0-9_]+)""").find(manual)?.groupValues?.get(1)?.replace("_", "")?.toLong()
        assertEquals(HeldStart.SERVER_WAIT_MS, wait)
        // An execute-action frame goes to a phone with upstream's timeout, not a phone tool's own.
        val adapt = repoFile("mcp/src/phone/adapt.ts").readText()
        val action = adapt.substringAfter("export function adaptForPhone")
            .substringAfter("if (type === 'mcp:execute-action') {").substringBefore("\n  }\n")
        assertEquals(2, Regex(""", timeout \}""").findAll(action).count())
        assertFalse(action.contains("timeoutMs"))
        // The only tools the server waits longer for are not offered on a phone.
        assertTrue(manual.contains("new Set(['fill_sheet', 'read_sheet'])"))
        val hidden = repoFile("mcp/src/phone/tool-surface.ts").readText()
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

    /** Quick task 261228-prh: a web address names no app, and an app's address one that is not open yet. */
    @Test
    fun anApprovedAddressNeedsNoAppInFrontAndATouchNeedsItsOwn() {
        for (raw in listOf(held("open_tab", """{"url":"https://shop.example.com/pay"}"""), held("navigate", """{"url":"app://com.example.pay"}"""))) {
            assertTrue(raw, HeldStart.opens(raw))
            assertTrue(raw, HeldStart.inPlace(raw, target = "com.example.mail", front = "com.example.home"))
            assertTrue(raw, HeldStart.inPlace(raw, target = null, front = "com.example.home"))
        }
        for (raw in listOf(click, held("cdpClickAt", """{"x":10,"y":20}"""), held("switch_tab", """{"tabId":7}"""))) {
            assertFalse(raw, HeldStart.opens(raw))
            assertTrue(raw, HeldStart.inPlace(raw, target = "com.example.mail", front = "com.example.mail"))
            assertFalse(raw, HeldStart.inPlace(raw, target = "com.example.mail", front = "com.example.home"))
        }
        // Only an executed action opens an address, whatever else a frame calls itself.
        assertFalse(HeldStart.opens("""{"id":"held","type":"mcp:invoke-capability","payload":{"tool":"open_tab"}}"""))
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

    /** Quick task 261228-prh: what the owner approved can need a moment to be back, and that moment is never the answer's. */
    @Test
    fun anApprovedPressWaitsOnlyForAsLongAsItCanStillAnswer() {
        for (raw in listOf(click, hold, held("rightClick"), held("selectOption"))) {
            val cutoff = HeldStart.cutoffMs(raw)
            // The owner said yes at once.
            assertEquals(raw, HeldStart.BACK_WAIT_MS, HeldStart.backWaitMs(5_000L, 5_000L, raw))
            assertEquals(raw, HeldStart.BACK_WAIT_MS, HeldStart.backWaitMs(5_000L, 5_000L + cutoff, raw))
            for (waited in listOf(0L, 200L, 1_000L, HeldStart.FOREGROUND_WAIT_MS)) {
                // At the last moment, and FSB's own screen took this long to leave the front.
                val start = cutoff + waited
                val back = HeldStart.backWaitMs(5_000L, 5_000L + start, raw)
                assertEquals(raw, HeldStart.FOREGROUND_WAIT_MS - waited, back)
                assertTrue(raw, start + back + ActionExecutor.longestRunMs(raw) + SettledWait.MAX_MS + HeldStart.MARGIN_MS <= HeldStart.SERVER_WAIT_MS)
            }
            assertEquals(raw, 0L, HeldStart.backWaitMs(5_000L, 90_000L, raw))
        }
    }

    /** Quick task 261228-prh: the run of an action the owner approved does that or nothing, and a stop takes the yes back. */
    @Test
    fun theServiceTellsTheExecutorWhichRunTheOwnerApproved() {
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        fun body(start: String) = service.substringAfter(start).substringBefore("\n    }\n")
        // It is handed on, since the owner can take their yes back at any moment. Looked up again, the run would be a new call.
        assertTrue(service.contains("ready -> dispatchAction(pending.raw, pending.generation, held = pending)"))
        val dispatch = body("private fun dispatchAction(raw: String, generation: Long, held: PendingAction? = null): HandleResult {")
        assertEquals("only to see whether it still holds", 1, Regex("approvedAction").findAll(dispatch).count())
        val held = dispatch.indexOf("val backWaitMs = held?.let { HeldStart.backWaitMs(it.arrivedAt, SystemClock.elapsedRealtime(), raw) }\n")
        val runs = dispatch.indexOf("executor.execute(raw, backWaitMs = backWaitMs, ")
        assertTrue(held in 0 until runs)
        // Asked at each look and once more as the touch goes out, before either.
        val gone = dispatch.indexOf("if (held != null && approvedAction !== held) return@withSession ActionResult(false, \"confirmation_denied\", tool.orEmpty())")
        assertTrue(gone in runs until dispatch.indexOf("val outcome = operation()"))
        // The owner stopped the spoken task, or the link went away. A yes left in the gate would be used by the next such call.
        val drops = body("private fun dropApproval() {")
        for (line in listOf("approvedAction = null", "supervisor.gate.clearApproval()", "supervisor.gate.cancel()")) assertTrue(line, drops.contains(line))
        assertTrue(body("private fun dropWaiting() {").contains("dropApproval()"))
        assertTrue(service.substringAfter("override fun letGo() = mainExecutor.execute {").substringBefore("\n        }\n").contains("dropApproval()"))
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
        // Round 3 IN-02: three waits a call. For a tap the window in front twice and its point, for a drag that window, its
        // start and the sink's first check.
        assertEquals(3, ActionExecutor.WINDOW_READS)
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
