package com.fullselfbrowsing.phone.act

import android.graphics.Rect
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Regressions for the review of quick task 261216-0s3: each case is an action the first version got wrong. */
class ActionReviewTest {
    private class Rig(sdk: Int = 33) {
        val sink = RecordingSink()
        val refs = RefTable()
        val supervisor = SafetySupervisor()
        var samples = 0
        val pressedAt = ArrayList<Pair<Int, Int>>()
        var under: MaskNode? = null
        val executor = ActionExecutor(
            supervisor = supervisor,
            sink = sink,
            refs = refs,
            badge = OverlayBadge(),
            sdk = sdk,
            tree = {
                samples += 1
                "same"
            },
            nodeAt = { x, y ->
                pressedAt.add(x to y)
                under
            },
            targetLookup = { OverlayBadge.Target(Rect(), editable = false) },
        )

        fun seed() = repeat(5) { index ->
            refs.assign(UiNode(windowId = 1, resourceId = "n$index", className = "android.widget.Button", text = "n$index"))
        }
    }

    private fun frame(tool: String, params: String) =
        """{"id":"1","type":"mcp:execute-action","payload":{"tool":"$tool","params":$params}}"""

    @Test
    fun aRefusedActionDoesNotWaitForTheScreen() {
        // Review WR-05: a refusal or a sheet to confirm returned at once, not after a two-second wait.
        val rig = Rig()
        rig.sink.performedOk = false
        val before = rig.samples
        val result = rig.executor.execute(frame("scroll", """{"direction":"down"}"""))
        assertEquals("not-ready", result.errorCode)
        // One reading before the action, for the stuck check and for what changed (quick task 261225-j9n: it was
        // two, one straight after the other), and nothing after the dispatch.
        assertEquals(before + 1, rig.samples)
        AppAccess.use(AppAccessStore(MemoryPrefs()).apply { setMode("com.example.off", AppAccess.Mode.Off) })
        try {
            val refused = Rig()
            val sent = refused.samples
            val off = refused.executor.execute(frame("navigate", """{"url":"com.example.off"}"""))
            assertEquals("app_off", off.errorCode)
            assertEquals(sent + 1, refused.samples)
        } finally {
            AppAccess.use(null)
        }
    }

    @Test
    fun anActionThatWasSentSaysWhereItsTimeWent() {
        // Quick task 261225-j9n: Debug mode's log gets these three numbers, and none for an action that was not sent.
        val rig = Rig()
        val times = ArrayList<List<Long>>()
        val note = { read: Long, send: Long, settle: Long -> times.add(listOf(read, send, settle)); Unit }
        rig.sink.performedOk = false
        assertEquals("not-ready", rig.executor.execute(frame("scroll", """{"direction":"down"}"""), timed = note).errorCode)
        assertTrue(times.isEmpty())
        rig.sink.performedOk = true
        assertTrue(rig.executor.execute(frame("scroll", """{"direction":"down"}"""), timed = note).success)
        // This clock moves only while the wait sleeps, and the screen stayed as it was for the whole first window.
        assertEquals(listOf(listOf(0L, 0L, SettledWait.FIRST_CHANGE_MS)), times)
    }

    @Test
    fun aListAlreadyAtItsEndIsAScrollWithNothingToDo() {
        // Review WR-02: at the edge nothing is swiped, and the browser's answer is a scroll that is done.
        val rig = Rig()
        rig.sink.performedOk = false
        rig.sink.edgeOk = true
        val down = rig.executor.execute(frame("scroll", """{"direction":"down"}"""))
        assertTrue(down.success)
        assertEquals(ActionExecutor.AT_BOTTOM, down.status)
        assertFalse(down.hadEffect)
        val top = rig.executor.execute(frame("scrollToTop", "{}"))
        assertTrue(top.success)
        assertEquals(ActionExecutor.AT_TOP, top.status)
        // A click is not a scroll: the edge flag does not turn a failed tap into a success.
        rig.seed()
        assertEquals("not-ready", rig.executor.execute(frame("click", """{"ref":"e5"}""")).errorCode)
    }

    @Test
    fun aGestureThePhoneNeverConfirmedSaysItMayHaveRun() {
        // Review WR-08: not "not-ready", which invites the agent to tap "Send" a second time.
        val rig = Rig()
        rig.seed()
        rig.sink.performedOk = false
        rig.sink.unconfirmedOk = true
        val result = rig.executor.execute(frame("click", """{"ref":"e5"}"""))
        assertEquals(ResultWords.GESTURE_UNCONFIRMED, result.errorCode)
        val words = ResultWords.fields(result.errorCode)
        assertTrue(words["error"].toString().contains("may have run"))
        assertFalse(words.values.joinToString(" ").contains("timeout", ignoreCase = true))
        assertFalse(words.values.joinToString(" ").contains("not found", ignoreCase = true))
        assertEquals(StaleRef.fields("refStale"), ResultWords.fields("refStale"))
        // Every refusal has words since quick task 261216-2pi; only a call without a code has none.
        assertTrue(ResultWords.fields("not-ready")["recoveryHint"].toString().contains("get_page_snapshot"))
        assertEquals(emptyMap<String, Any?>(), ResultWords.fields(null))
    }

    @Test
    fun everyGesturePathChecksThatItRan() {
        // Review WR-13: these used to answer ok whatever the phone did.
        val rig = Rig()
        rig.seed()
        rig.sink.performedOk = false
        for (tool in listOf("pressEnter", "focus", "selectTextRange", "rightClick", "close_tab", "cdpDoubleClickAt", "cdpDrag", "cdpDragVariableSpeed")) {
            val result = rig.executor.execute(frame(tool, """{"ref":"e5","x":5,"y":6,"startX":1,"startY":1,"endX":300,"endY":300}"""))
            assertEquals(tool, "not-ready", result.errorCode)
        }
        // select_option without a reading of the screen first, so there is nothing to tell its options by.
        val choose = rig.executor.execute(frame("selectOption", """{"ref":"e5","value":"English"}"""))
        assertEquals("not-ready", choose.errorCode)
        assertEquals(0, rig.sink.clicks)
        val ime = Rig(sdk = 33)
        ime.seed()
        ime.sink.setTextOk = false
        ime.sink.performedOk = false
        assertEquals("not-ready", ime.executor.execute(frame("type", """{"ref":"e5","text":"hi"}""")).errorCode)
    }

    @Test
    fun aDoubleClickIsOneDoubleTap() {
        // Review WR-11: two separately resolved taps land as two single taps.
        val rig = Rig()
        rig.seed()
        val result = rig.executor.execute(frame("doubleClick", """{"ref":"e5"}"""))
        assertTrue(result.success)
        assertEquals(1, rig.sink.doubleTaps)
        assertEquals(0, rig.sink.tapCentres)
    }

    @Test
    fun aDragIsCheckedAgainstWhatIsUnderItsStart() {
        // Review CR-02: a drag that starts on "Buy" presses it, so the gate reads that node.
        val rig = Rig()
        rig.executor.execute(frame("cdpDrag", """{"startX":120,"startY":340,"endX":600,"endY":340}"""))
        assertEquals(120 to 340, rig.pressedAt.last())
        rig.executor.execute(frame("cdpDragVariableSpeed", """{"startX":40,"startY":50,"endX":600,"endY":340,"steps":5}"""))
        assertEquals(40 to 50, rig.pressedAt.last())
    }

    @Test
    fun aVariableSpeedDragNeedsTwoStepsAndDefaultsToTwenty() {
        // Review WR-14: one step was a tap at the start point.
        val rig = Rig()
        val one = rig.executor.execute(frame("cdpDragVariableSpeed", """{"startX":1,"startY":1,"endX":300,"endY":300,"steps":1}"""))
        assertEquals("invalid_arguments", one.errorCode)
        val defaulted = rig.executor.execute(frame("cdpDragVariableSpeed", """{"startX":1,"startY":1,"endX":300,"endY":300}"""))
        assertTrue(defaulted.success)
    }

    @Test
    fun aScrollOnlyTakesUpOrDownAndNoNegativeAmount() {
        // Review IN-06: "left" used to scroll down, and -5 scrolled a whole page.
        val rig = Rig()
        assertEquals("invalid_arguments", rig.executor.execute(frame("scroll", """{"direction":"left"}""")).errorCode)
        assertEquals("invalid_arguments", rig.executor.execute(frame("scroll", """{"direction":"down","amount":-5}""")).errorCode)
        assertEquals("invalid_arguments", rig.executor.execute(frame("scroll", """{"direction":"down","amount":"far"}""")).errorCode)
        assertEquals(0, rig.sink.scrolls)
        assertTrue(rig.executor.execute(frame("scroll", """{"direction":"up","amount":null}""")).success)
        assertEquals(0, rig.sink.lastScrollAmount)
    }

    @Test
    fun aLongScrollCutShortSaysHowFarItWent() {
        val rig = Rig()
        rig.sink.noteText = "moved about 1560 of 10000 px"
        val result = rig.executor.execute(frame("scroll", """{"direction":"down","amount":10000}"""))
        assertTrue(result.success)
        assertEquals("moved about 1560 of 10000 px", result.status)
    }

    @Test
    fun aHoldKeepsWithinALongPress() {
        val rig = Rig()
        rig.executor.execute(frame("cdpClickAndHold", """{"x":1,"y":2}"""))
        assertEquals(1_000L, rig.sink.strokes.last().third)
        rig.executor.execute(frame("cdpClickAndHold", """{"x":1,"y":2,"holdMs":999999}"""))
        assertEquals(10_000L, rig.sink.strokes.last().third)
    }
}
