package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.indicator.VisualSession
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AdaptedToolsTest {
    @Test
    fun coordinateFramesUseHubFieldsAndDropModifiers() {
        val harness = harness()
        harness.executor.execute(frame("cdpClickAt", """{"x":12.75,"y":18}"""))
        assertEquals(1, harness.sink.strokes)
        assertEquals(12, harness.sink.lastX)
        val drag = harness.executor.execute(frame("cdpDrag", """{"startX":1.9,"startY":2,"endX":3,"endY":4}"""))
        assertTrue(drag.success)
        assertEquals(1, harness.sink.lastStartX)
        harness.executor.execute(frame("cdpScrollAt", """{"x":1,"y":2,"deltaX":3,"deltaY":-4.8}"""))
        assertEquals(-4, harness.sink.lastDeltaY)
        val doubled = harness.executor.execute(frame("cdpDoubleClickAt", """{"x":5,"y":6,"ctrl":false,"shift":false,"alt":false}"""))
        assertTrue(doubled.success)
        val dropped = harness.executor.execute(frame("cdpDoubleClickAt", """{"x":5,"y":6,"ctrl":true}"""))
        assertEquals("dropped_modifier", dropped.errorCode)
        val key = harness.executor.execute(frame("keyPress", """{"key":"enter","ctrlKey":true}"""))
        assertEquals("dropped_modifier", key.errorCode)
        assertEquals(0, harness.sink.keyTaps)
        val strokes = harness.sink.strokes
        val snake = harness.executor.execute(frame("click_at", """{"ref":"e1"}"""))
        assertEquals(strokes, harness.sink.strokes)
        assertFalse(snake.success)
    }

    @Test
    fun variableSpeedUsesContinueStrokeAndRespectsCaps() {
        val harness = harness()
        val moved = harness.executor.execute(frame("cdpDragVariableSpeed", """{"startX":1,"startY":1,"endX":9,"endY":9,"steps":4,"minDelayMs":10,"maxDelayMs":20}"""))
        assertTrue(moved.success)
        assertEquals(1, harness.sink.continued)
        val capped = harness.executor.execute(frame("cdpDragVariableSpeed", """{"startX":1,"startY":1,"endX":2,"endY":2,"steps":21,"minDelayMs":1,"maxDelayMs":2}"""))
        assertEquals("stroke_cap", capped.errorCode)
        assertEquals(1, harness.sink.continued)
    }

    @Test
    fun openGatePerformsNoStroke() {
        val harness = harness()
        harness.supervisor.gate.open("click")
        harness.badge.setActing()
        val frozen = harness.executor.execute(frame("cdpClickAt", """{"x":1,"y":1}"""))
        assertEquals("confirmation_pending", frozen.errorCode)
        assertEquals(0, harness.sink.strokes)
        assertNotEquals("ff6600", harness.badge.currentHex())
    }

    @Test
    fun switchingRequiresAResolvedWindowId() {
        val harness = harness()
        val missing = harness.executor.execute(frame("switch_tab", """{"tabId":222}"""))
        assertEquals("tab_unavailable", missing.errorCode)
        assertEquals(0, harness.sink.launches)
        val switched = harness.executor.execute(frame("switch_tab", """{"tabId":19}"""))
        assertTrue(switched.success)
        assertEquals("com.example.mail", harness.sink.launchedPackage)
    }

    @Test
    fun thePillNamesTheAppTheAgentOpensByPackage() {
        val harness = harness()
        val opened = harness.executor.execute(
            """{"id":"1","type":"mcp:execute-action","payload":{"tool":"open_tab","params":{"url":"app://com.example.mail"},""" +
                """"visualSession":{"visualReason":"Opening com.example.mail","client":"Claude"}}}""",
        )
        assertTrue(opened.success)
        assertEquals("com.example.mail", harness.sink.launchedPackage)
        val session = OverlayBadge::class.java.getDeclaredField("session").apply { isAccessible = true }
        assertEquals("Opening Mail", (session.get(harness.badge) as VisualSession).view().status)
    }

    @Test
    fun aStepIsRecordedWithItsOwnLineAlsoWhenItEndsTheSessionOrRunsUnderFsbsOwnCard() {
        // Quick task 261221-84k: the recorder reads the pill as the action reports, which is after the call's line went on
        // it and before is_final takes it away.
        val harness = harness()
        val lines = ArrayList<String?>()
        fun open(reason: String, final: Boolean) = harness.executor.execute(
            """{"id":"1","type":"mcp:execute-action","payload":{"tool":"open_tab","params":{"url":"app://com.example.mail"},""" +
                """"visualSession":{"visualReason":"$reason","client":"Claude","isFinal":$final}}}""",
            onDispatched = { lines.add(harness.badge.recorded()?.status) },
        )
        assertTrue(open("Opening com.example.mail", final = false).success)
        // An approved action runs while the approval card holds the overlay back.
        harness.badge.suppress(true)
        assertTrue(open("Opening the reply", final = true).success)
        assertEquals(listOf("Opening Mail", "Opening the reply"), lines)
        assertEquals(null, harness.badge.recorded())
    }

    @Test
    fun navigateRefusesAnOffAppAndCloseTabGoesHome() {
        val harness = harness()
        AppAccess.use(AppAccessStore(MemoryPrefs()).apply { setMode("com.example.off", AppAccess.Mode.Off) })
        try {
            val result = harness.executor.execute(frame("navigate", """{"url":"com.example.off"}"""))
            assertEquals("app_off", result.errorCode)
        } finally {
            AppAccess.use(null)
        }
        assertEquals(0, harness.sink.launches)
        seed(harness.refs)
        val dropped = harness.executor.execute(frame("dragdrop", """{"sourceRef":"e1","targetRef":"e2"}"""))
        assertTrue(dropped.success)
        assertEquals("e1", harness.sink.sourceRef)
        val closed = harness.executor.execute(frame("close_tab", "{}"))
        assertEquals(1, harness.sink.homes)
        assertFalse(closed.status?.contains("force-stop") == true)
        val tabs = harness.executor.handle("""{"id":"1","type":"mcp:get-tabs","payload":{}}""")
        assertTrue(tabs.success)
        assertTrue(tabs.status?.contains("MAIN") == true)
        assertTrue(tabs.status?.contains("LAUNCHER") == true)
    }

    @Test
    fun navigateKeepsItsBrowserTabAndOpenTabTakesANewOne() {
        // Quick task 261221-6gm: each navigate used to leave one more tab open in Chrome.
        val harness = harness()
        fun go(tool: String, page: Int, agent: String = "a") {
            val result = harness.executor.execute(
                """{"id":"1","type":"mcp:execute-action","agentId":"$agent","payload":{"tool":"$tool","params":{"url":"https://example.com/$page"}}}""",
            )
            assertTrue("$tool $page", result.success)
        }
        go("navigate", 1)
        go("navigate", 2)
        go("navigate", 3)
        assertEquals("three pages, one tab", 1, harness.sink.tabs.toSet().size)
        go("open_tab", 4)
        go("navigate", 5)
        assertNotEquals(harness.sink.tabs[2], harness.sink.tabs[3])
        assertEquals("navigate stays in the tab just opened", harness.sink.tabs[3], harness.sink.tabs[4])
        go("navigate", 6, agent = "b")
        assertFalse("another agent's page is left alone", harness.sink.tabs[5] in harness.sink.tabs.take(5))
    }

    private fun frame(tool: String, params: String): String {
        return """{"id":"1","type":"mcp:execute-action","payload":{"tool":"$tool","params":$params}}"""
    }

    private fun seed(refs: RefTable) {
        refs.assign(UiNode(windowId = 1, resourceId = "a", className = "android.widget.Button", text = "A"))
        refs.assign(UiNode(windowId = 1, resourceId = "b", className = "android.widget.Button", text = "B"))
    }

    private fun harness(): AdaptedHarness {
        val sink = AdaptedSink()
        val refs = RefTable()
        val badge = OverlayBadge()
        val supervisor = SafetySupervisor()
        val catalog = AppCatalog(
            listOf(Launchable("com.example.mail", "Mail")),
        )
        val executor = ActionExecutor(
            supervisor = supervisor,
            sink = sink,
            refs = refs,
            badge = badge,
            sdk = 33,
            tree = { "tree" },
            catalog = catalog,
            windowPackage = { id -> if (id == 19) "com.example.mail" else null },
        )
        return AdaptedHarness(sink, refs, badge, supervisor, executor)
    }
}

class AdaptedHarness(
    val sink: AdaptedSink,
    val refs: RefTable,
    val badge: OverlayBadge,
    val supervisor: SafetySupervisor,
    val executor: ActionExecutor,
)

class AdaptedSink : GestureSink {
    var strokes = 0
    var continued = 0
    var launches = 0
    var launchedPackage = ""
    var homes = 0
    /** The browser tab each web address was sent to. */
    val tabs = ArrayList<String>()
    var keyTaps = 0
    var lastX = 0
    var lastStartX = 0
    var lastDeltaY = 0
    var sourceRef = ""
    var targetRef = ""

    override fun click() = Unit
    override fun longClick() = Unit
    override fun tapCentre() = Unit
    override fun setText(text: String) = true
    override fun imeCommit(text: String) = Unit
    override fun editorAction() = Unit
    override fun enterKey() = Unit
    override fun focus() = Unit
    override fun setSelection(start: Int, end: Int) = Unit
    override fun scroll(forward: Boolean) = Unit
    override fun globalBack() = Unit
    override fun cancelInFlight() = Unit
    override fun stroke(x: Int, y: Int, durationMs: Long) {
        strokes += 1
        lastX = x
    }

    override fun drag(startX: Int, startY: Int, endX: Int, endY: Int) {
        strokes += 1
        lastStartX = startX
    }

    override fun scrollAt(x: Int, y: Int, deltaX: Int, deltaY: Int) {
        strokes += 1
        lastDeltaY = deltaY
    }

    override fun continueStroke(steps: Int) {
        continued += 1
    }

    override fun home() {
        homes += 1
    }

    override fun launch(packageName: String) {
        launchedPackage = packageName
        launches += 1
    }

    override fun openUrl(url: String, tab: String) {
        tabs += tab
    }

    override fun dragRefs(source: String, target: String) {
        sourceRef = source
        targetRef = target
        strokes += 1
    }
}
