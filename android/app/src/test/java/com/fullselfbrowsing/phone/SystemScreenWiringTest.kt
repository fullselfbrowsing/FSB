package com.fullselfbrowsing.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-pn4 (A-03): the approval-sheet net for Android's permission screen and package installer. The
 * supervisor holds an executed touch there, the executor refuses a coordinate point on such a window that is not
 * in front (AppAccessActionsTest, by behaviour), and the sink's backstop refuses every touch on such a window that
 * the owner did not approve. The service is not built in a JVM test, so its wiring is pinned in the source.
 */
class SystemScreenWiringTest {
    private val phone = "android/app/src/main/java/com/fullselfbrowsing/phone"

    @Test fun theSupervisorHoldsOnlyAnExecutedTouchOnASystemScreen() {
        val source = repoFile("$phone/safety/SafetySupervisor.kt").readText()
        assertTrue("no screenEffect", source.contains("private fun screenEffect("))
        val body = source.substringAfter("private fun screenEffect(").substringBefore("\n\n")
        assertTrue(body, body.contains("if (touchesScreen(action)) EffectClassifier.systemScreen(action.packageName)"))
        val touches = source.substringAfter("fun touchesScreen(action: PhoneAction): Boolean =").substringBefore("\n\n")
        assertTrue(touches, touches.contains("action.frameType == \"mcp:execute-action\""))
    }

    @Test fun theSinkBackstopIsTheApprovedScreenRule() {
        // Review CR-02: the backstop is ShownWindows.touchRefused (ShownWindowsTouchTest), keyed on the screen the
        // owner approved, never on the window in front at gesture time. Re-review CR-01: it reads the windows once
        // the one at the point can be read, after the same brief wait the service gives a window in front.
        val source = repoFile("$phone/PhoneAccessibilityService.kt").readText()
        val marker = "platformSink.pointRefused = { x, y ->"
        assertTrue("no pointRefused", source.contains(marker))
        val body = source.substringAfter(marker).substringBefore("\n        }\n")
        assertEquals(
            "ShownWindows.touchRefused(settledWindows(x, y), x, y, AppAccess::answer, platformSink.approvedScreen)",
            body.trim(),
        )
        val unreadable = source.substringAfter("unreadableAt = { x, y, wait ->").substringBefore("\n            },")
        assertEquals(
            "ShownWindows.unreadableAt(if (wait) settledWindows(x, y) else shownWindows(), x, y)",
            unreadable.trim(),
        )
        val settled = source.substringAfter("private fun settledWindows(x: Int, y: Int): List<ShownWindow> =")
            .substringBefore("\n\n")
        assertTrue(settled, settled.contains("ShownWindows.settled({ shownWindows() }, x, y, ROOTLESS_RETRIES) {"))
        assertTrue(settled, settled.contains("if (Looper.myLooper() == Looper.getMainLooper()) {"))
        assertTrue(settled, settled.contains("SystemClock.sleep(ROOTLESS_WAIT_MS)"))
    }

    @Test fun anUnreadableWindowInFrontIsNeverFsbsOwnApp() {
        // Re-review CR-01: the window in front with no tree falls back to FSB's own package for display only. The
        // executor waits for it and is told it is unreadable; the bridge is told it is no app.
        val source = repoFile("$phone/PhoneAccessibilityService.kt").readText()
        val env = source.substringAfter("environment = {").substringBefore("\n            },")
        assertTrue(env, env.contains("val info = settledForeground()"))
        assertTrue(env, env.contains("packageName = info.packageName.takeUnless { info.rootless },"))
        assertTrue(env, env.contains("unreadable = info.rootless,"))
        val front = source.substringAfter("private fun foregroundInfo(): Foreground {").substringBefore("\n    }\n")
        assertTrue(front, front.contains("Foreground(packageName, \"Phone\", \".Service\", 0, rootless = true)"))
        assertTrue(front, front.contains("val rootless = root?.packageName.isNullOrEmpty()"))
    }

    @Test fun theStartIsCheckedAgainOnceThePillHasStoodAside() {
        // Re-review WR-01: the pill's wait comes after the first check, so a window that came to the front in it is
        // checked before the touch is sent. Every first stroke passes its start; only a continuation passes none.
        val sink = repoFile("$phone/act/PlatformGestureSink.kt").readText()
        val dispatch = sink.substringAfter("fun dispatch(gesture: GestureDescription").substringBefore("\n    }\n")
        val aside = dispatch.indexOf("hold(gesture, durationMs)")
        val check = dispatch.indexOf("pointRefusedNow(start.first, start.second)")
        assertTrue(dispatch, aside in 0 until check)
        assertTrue(dispatch, check < dispatch.indexOf("service.dispatchGesture("))
        assertTrue(dispatch, dispatch.contains("val sent = !stale && try {"))
        assertEquals(3, Regex(""", (x to y|path\.fromX to path\.fromY), seen\)""").findAll(sink).count())
        assertEquals(1, Regex("""start = null, seen = seen\)""").findAll(sink).count())
        // The re-check reads the windows once, with no wait (round 3, IN-02).
        val service = repoFile("$phone/PhoneAccessibilityService.kt").readText()
        val now = service.substringAfter("platformSink.pointRefusedNow = { x, y ->").substringBefore("\n        }\n")
        assertEquals(
            "ShownWindows.touchRefused(shownWindows(), x, y, AppAccess::answer, platformSink.approvedScreen)",
            now.trim(),
        )
    }

    @Test fun aStopInAnyWindowWaitSendsNothing() {
        // Round 3 WR-01: every check that may wait runs between the caller's read of the generation and the stop
        // checks, which are read last, just before the send. A stop, a pause or the owner's touch in a wait is seen.
        val sink = repoFile("$phone/act/PlatformGestureSink.kt").readText()
        val dispatch = sink.substringAfter("fun dispatch(gesture: GestureDescription").substringBefore("\n    }\n")
        assertFalse(dispatch, dispatch.contains("val seen = generation"))
        val check = dispatch.indexOf("pointRefusedNow(start.first, start.second)")
        val stale = dispatch.indexOf("val stale = refused || seen != generation || surfaceProtected()")
        assertTrue(dispatch, check in 0 until stale)
        assertTrue(dispatch, stale < dispatch.indexOf("service.dispatchGesture("))
        assertTrue(dispatch, dispatch.substringBefore("val stale =").contains("val refused = start != null &&"))
        // A tap waits for no window: what it presses was looked at, and a window that opened since was not (261228-prh).
        for ((caller, asks) in listOf("private fun dispatchTap(" to "Now", "private fun dispatchDoubleTap(" to "Now", "private fun dragPath(" to "")) {
            val body = sink.substringAfter(caller).substringBefore("\n    }\n")
            val seen = body.indexOf("val seen = generation")
            assertTrue("$caller reads the generation before its window check", seen in 0 until body.indexOf("pointRefused$asks("))
            assertEquals(caller, 1, Regex("pointRefused").findAll(body).count())
        }
    }

    @Test fun theBridgeIsToldTheAppInFrontBesideTheRefsOwnApp() {
        // Review WR-01: BridgeSystemScreenTest covers the rule; the service must hand it both apps.
        val source = repoFile("$phone/PhoneAccessibilityService.kt").readText()
        val body = source.substringAfter("private fun actionContext(raw: String)").substringBefore("\n    }\n")
        assertTrue(body, body.contains("val front = info.packageName.takeUnless { info.rootless }"))
        assertTrue(body, body.contains("packageName = liveTree.packageOf(ref) ?: front,"))
        assertTrue(body, body.contains("foreground = front,"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
