package com.fullselfbrowsing.phone.act

import android.view.accessibility.AccessibilityEvent
import com.fullselfbrowsing.phone.PhoneEventWiring
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.PauseLatch
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ActionExecutorTest {
    @Test
    fun hubVerbsDispatchAndASnakeCaseNameDoesNot() {
        val harness = harness()
        seed(harness.refs)
        val verbs = listOf(
            "click",
            "doubleClick",
            "type",
            "clearInput",
            "toggleCheckbox",
            "focus",
            "selectTextRange",
        )
        for (verb in verbs) {
            val before = harness.sink.total()
            harness.executor.execute(frame(verb, """{"ref":"e5","text":"hi","startOffset":1,"endOffset":2}"""))
            assertTrue(harness.sink.total() > before)
        }
        val hold = harness.executor.execute(frame("cdpClickAndHold", """{"x":10,"y":20,"holdMs":40}"""))
        // Review WR-12: the hold presses the point asked for, never the focused field, for at least a long press.
        assertEquals(0, harness.sink.longClicks)
        assertEquals(Triple(10, 20, 600L), harness.sink.strokes.last())
        assertTrue(hold.success)
        val inserted = harness.executor.execute(frame("cdpInsertText", """{"text":"hi"}"""))
        assertTrue(inserted.success)
        val scrolled = harness.executor.execute(frame("scroll", """{"direction":"down"}"""))
        assertEquals(1, harness.sink.scrolls)
        assertTrue(scrolled.success)
        val entered = harness.executor.execute(frame("pressEnter", "{}"))
        assertTrue(entered.success)
        assertTrue(harness.sink.editorActions > 0)
        val back = harness.executor.execute(frame("back", "{}"))
        val goBack = harness.executor.execute(frame("go_back", "{}"))
        assertEquals("sent", back.status)
        assertNotEquals(back.status, goBack.status)
        val editors = harness.sink.editorActions
        val snake = harness.executor.execute(frame("press_enter", "{}"))
        assertEquals(editors, harness.sink.editorActions)
        assertFalse(snake.success)
        assertNotEquals("sent", snake.status)
    }

    @Test
    fun theHighlightLooksUpOnlyARefAndItsFailureNeverFailsTheAction() {
        val asked = mutableListOf<String>()
        val harness = harness(targetLookup = { ref ->
            asked.add(ref)
            error("the node went away")
        })
        seed(harness.refs)
        val clicked = harness.executor.execute(frame("click", """{"ref":"e5"}"""))
        assertTrue(clicked.success)
        assertEquals(1, harness.sink.total())
        assertEquals(listOf("e5"), asked)
        // The extension highlights only a call that names its element.
        harness.executor.execute(frame("pressEnter", "{}"))
        harness.executor.execute(frame("scroll", """{"direction":"down"}"""))
        assertEquals(listOf("e5"), asked)
    }

    @Test
    fun missingRefAndOpenGateDoNotGesture() {
        val harness = harness()
        val miss = harness.executor.execute(frame("click", """{"ref":"e5"}"""))
        assertEquals("refStale", miss.errorCode)
        assertEquals(0, harness.sink.total())
        val hold = harness.executor.execute(frame("cdpClickAndHold", """{"x":1,"y":2,"holdMs":3}"""))
        assertNotEquals("refStale", hold.errorCode)
        harness.supervisor.gate.open("click")
        harness.badge.setActing()
        val frozen = harness.executor.execute(frame("pressEnter", "{}"))
        assertEquals("confirmation_pending", frozen.errorCode)
        assertEquals(0, harness.sink.editorActions)
        assertNotEquals("ff6600", harness.badge.currentHex())
    }

    @Test
    fun api30DoesNotTapKeysAndApi33MayCommit() {
        val low = harness(sdk = 30)
        seed(low.refs)
        low.sink.setTextOk = false
        val failed = low.executor.execute(frame("type", """{"ref":"e5","text":"hi"}"""))
        assertEquals("ime_unavailable", failed.errorCode)
        assertEquals(0, low.sink.keyTaps)
        assertEquals(0, low.sink.imeCommits)
        val high = harness(sdk = 33)
        seed(high.refs)
        high.sink.setTextOk = false
        high.executor.execute(frame("type", """{"ref":"e5","text":"hi"}"""))
        assertEquals(1, high.sink.imeCommits)
        assertEquals(0, high.sink.keyTaps)
    }

    @Test
    fun stuckWatchStopsAndATextChangeReportsEffect() {
        val watch = StuckWatch()
        assertEquals("continue", watch.note("same"))
        assertEquals("continue", watch.note("same"))
        assertEquals("stuck", watch.note("same"))
        assertEquals("stuck", watch.note("same"))
        assertEquals("force-stop", watch.note("same"))
        val harness = harness()
        seed(harness.refs)
        harness.tree = "before"
        harness.sink.onClick = { harness.tree = "after" }
        val result = harness.executor.execute(frame("click", """{"ref":"e5"}"""))
        assertTrue(result.hadEffect)
        assertTrue(result.changeReport?.containsKey("nodes_added") == true)
        assertFalse(harness.executor.logSink.contains("s3cret-views"))
        assertFalse(harness.executor.logSink.contains("see you at 7"))
    }

    @Test
    fun scrollsReachTheListAndSayWhenNothingMoved() {
        val harness = harness()
        harness.executor.execute(frame("scroll", """{"direction":"up","amount":450.5}"""))
        assertEquals(450, harness.sink.lastScrollAmount)
        assertEquals(false, harness.sink.lastForward)
        harness.executor.execute(frame("scroll", """{"direction":"down"}"""))
        assertEquals(0, harness.sink.lastScrollAmount)
        assertEquals(true, harness.sink.lastForward)
        harness.executor.execute(frame("scrollToBottom", "{}"))
        harness.executor.execute(frame("scrollToTop", "{}"))
        assertEquals(listOf(true, false), harness.sink.edges)
        // Nothing to bring on screen without a ref, and no gesture is sent.
        val noRef = harness.executor.execute(frame("scrollToElement", "{}"))
        assertEquals("invalid_arguments", noRef.errorCode)
        assertEquals(0, harness.sink.shown)
        seed(harness.refs)
        val shown = harness.executor.execute(frame("scrollToElement", """{"ref":"e5"}"""))
        assertTrue(shown.success)
        assertEquals(1, harness.sink.shown)
        // A gesture the phone did not carry out is not reported as done.
        harness.sink.performedOk = false
        for (tool in listOf("scroll", "scrollToTop", "scrollToElement", "cdpScrollAt", "cdpClickAndHold", "doubleClick", "dragdrop")) {
            val result = harness.executor.execute(frame(tool, """{"ref":"e5","x":5,"y":6,"deltaY":100,"sourceRef":"e1","targetRef":"e2"}"""))
            assertEquals(tool, "not-ready", result.errorCode)
            assertFalse(tool, result.success)
        }
    }

    @Test
    fun touchStartCancelsThroughTheServiceHandler() {
        val sink = RecordingSink()
        val latch = PauseLatch()
        PhoneEventWiring.onAccessibilityEvent(
            AccessibilityEvent.TYPE_TOUCH_INTERACTION_START,
            sink,
            latch,
        )
        assertEquals(1, sink.cancelled)
        assertTrue(latch.paused)
        val service = java.io.File(
            System.getProperty("fsb.repo.root"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt",
        ).readText()
        assertTrue(service.contains("TYPE_TOUCH_INTERACTION_START"))
        assertTrue(service.contains("PlatformGestureSink"))
        assertFalse(service.contains("SpyGestureSink"))
    }

    private fun frame(tool: String, params: String): String {
        return """{"id":"1","type":"mcp:execute-action","payload":{"tool":"$tool","params":$params}}"""
    }

    private fun seed(refs: RefTable) {
        repeat(5) { index ->
            refs.assign(UiNode(windowId = 1, resourceId = "n$index", className = "android.widget.Button", text = "n$index"))
        }
    }

    private fun harness(sdk: Int = 33, targetLookup: (String) -> OverlayBadge.Target? = { null }): Harness {
        val sink = RecordingSink()
        val refs = RefTable()
        val badge = OverlayBadge()
        val supervisor = SafetySupervisor()
        val holder = Harness(sink, refs, badge, supervisor, sdk)
        holder.executor = ActionExecutor(
            supervisor = supervisor,
            sink = sink,
            refs = refs,
            badge = badge,
            sdk = sdk,
            tree = { holder.tree },
            targetLookup = targetLookup,
        )
        return holder
    }
}

class Harness(
    val sink: RecordingSink,
    val refs: RefTable,
    val badge: OverlayBadge,
    val supervisor: SafetySupervisor,
    val sdk: Int,
) {
    lateinit var executor: ActionExecutor
    var tree: String = "same"
}

class RecordingSink : GestureSink {
    var clicks = 0
    var longClicks = 0
    var tapCentres = 0
    var imeCommits = 0
    var editorActions = 0
    var enterKeys = 0
    var focuses = 0
    var selections = 0
    var scrolls = 0
    var globalBacks = 0
    var cancelled = 0
    var keyTaps = 0
    var setTextCalls = 0
    var setTextOk = true
    var doubleTaps = 0
    var onClick: () -> Unit = {}
    val strokes = ArrayList<Triple<Int, Int, Long>>()
    var edgeOk = false
    var unconfirmedOk = false
    var noteText: String? = null

    override fun doubleTap() { doubleTaps += 1 }
    override fun stroke(x: Int, y: Int, durationMs: Long) { strokes.add(Triple(x, y, durationMs)) }
    override fun atEdge(): Boolean = edgeOk
    override fun unconfirmed(): Boolean = unconfirmedOk
    override fun note(): String? = noteText

    override fun click() {
        clicks += 1
        onClick()
    }

    override fun longClick() { longClicks += 1 }
    override fun tapCentre() { tapCentres += 1 }
    override fun setText(text: String): Boolean {
        setTextCalls += 1
        return setTextOk
    }

    override fun imeCommit(text: String) { imeCommits += 1 }
    override fun editorAction() { editorActions += 1 }
    override fun enterKey() { enterKeys += 1 }
    override fun focus() { focuses += 1 }
    override fun setSelection(start: Int, end: Int) { selections += 1 }
    override fun scroll(forward: Boolean) { scrolls += 1 }
    var lastScrollAmount = -1
    var lastForward: Boolean? = null
    val edges = ArrayList<Boolean>()
    var shown = 0
    var performedOk = true
    override fun scrollBy(forward: Boolean, amount: Int) {
        scrolls += 1
        lastScrollAmount = amount
        lastForward = forward
    }
    override fun scrollToEdge(forward: Boolean) { edges.add(forward) }
    override fun showOnScreen() { shown += 1 }
    override fun performed(): Boolean = performedOk
    override fun globalBack() { globalBacks += 1 }
    override fun cancelInFlight() { cancelled += 1 }

    fun total(): Int {
        return clicks + longClicks + tapCentres + setTextCalls + imeCommits +
            editorActions + enterKeys + focuses + selections + scrolls + globalBacks + doubleTaps + strokes.size
    }
}
