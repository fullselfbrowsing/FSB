package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.project.Fixture
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PerceptionTest {
    @Test
    fun readsAreMaskedAndDatamarked() {
        val perception = perception()
        val read = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        assertTrue(read.text.contains("<<untrusted-content>>"))
        assertFalse(read.text.contains("s3cret-views"))
        assertFalse(read.text.contains("482913"))
        assertNull(read.image)
        val text = perception.handle(frame("mcp:execute-action", "getText", """{"ref":"e1"}"""))
        assertTrue(text.success)
        assertEquals("<<untrusted-content>>••••<</untrusted-content>>", text.text)
        assertFalse(text.text.contains("482913"))
        assertFalse(text.text.contains("s3cret-views"))
        val attribute = perception.handle(frame("mcp:execute-action", "getAttribute", """{"ref":"e1","attribute":"id"}"""))
        assertTrue(attribute.success)
        assertEquals("<<untrusted-content>>secret<</untrusted-content>>", attribute.text)
        assertFalse(attribute.text.contains("s3cret-views"))
        val dom = perception.handle("""{"id":"1","type":"mcp:get-dom","payload":{"options":{"maxElements":10}}}""")
        assertTrue(dom.elementCount <= 10)
        assertFalse(dom.text.contains("482913"))
        assertTrue(dom.text, dom.text.contains("\"elementId\":\"e1\",\"type\":\"textbox\""))
        assertTrue(dom.text, dom.text.contains("\"implicitRole\":\"button\""))
        // Every element is named by a ref the agent can act on, and the password never leaves the phone.
        assertEquals(dom.elementCount, Regex("\"elementId\":\"e\\d+\"").findAll(dom.text).count())
        assertFalse(dom.text.contains("s3cret-views"))
        val uncapped = perception.handle("""{"id":"2","type":"mcp:get-dom","payload":{}}""")
        assertEquals(2000, uncapped.cap)
        assertFalse(perception.projector.logSink.contains("s3cret-views"))
        assertFalse(perception.projector.logSink.contains("see you at 7"))
    }

    @Test
    fun screenshotPredicatesCallDecideAndAGateBlocksCapture() {
        assertFalse(ScreenshotPolicy.shouldCapture(interactive = 2, expectedAbsent = false, unchanged = false, explicit = false))
        assertTrue(ScreenshotPolicy.shouldCapture(interactive = 0, expectedAbsent = false, unchanged = false, explicit = false))
        assertTrue(ScreenshotPolicy.shouldCapture(interactive = 2, expectedAbsent = true, unchanged = false, explicit = false))
        assertTrue(ScreenshotPolicy.shouldCapture(interactive = 2, expectedAbsent = false, unchanged = true, explicit = false))
        assertTrue(ScreenshotPolicy.shouldCapture(interactive = 2, expectedAbsent = false, unchanged = false, explicit = true))
        val perception = perception()
        perception.supervisor.gate.open("click")
        val blocked = perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals(0, perception.captures)
        assertEquals("confirmation_pending", blocked.errorCode)
        val open = perception()
        open.secure = true
        open.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals(0, open.captures)
        open.secure = false
        AppAccess.use(AppAccessStore(MemoryPrefs()).apply { setMode("com.example.off", AppAccess.Mode.Off) })
        try {
            open.packageName = "com.example.off"
            open.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
            assertEquals(0, open.captures)
        } finally {
            AppAccess.use(null)
        }
    }

    @Test
    fun aWindowBesideTheAppInFrontThatCannotBePaintedOutRefusesWithItsCode() {
        // Review CR-01 of quick task 261216-600: the app in front is Auto, and another window is not.
        val perception = perception()
        var grabbed = 0
        perception.captureSink = {
            grabbed += 1
            "jpeg"
        }
        perception.windowsRefusal = { "app_off" }
        val refused = perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals("app_off", refused.errorCode)
        assertFalse(refused.success)
        assertEquals(0, grabbed)
        perception.windowsRefusal = { null }
        assertTrue(perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}")).success)
        assertEquals(1, grabbed)
    }

    @Test
    fun theAgentsScreenshotHidesTheOverlayUnlessAskedToKeepIt() {
        // Review WR-15 of quick task 261216-0s3: the flag reaches the capture, as the extension reads it.
        val perception = perception()
        val asked = ArrayList<Boolean>()
        perception.captureSink = { overlays ->
            asked.add(overlays)
            "jpeg"
        }
        perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", """{"include_fsb_overlays":true}"""))
        perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", """{"include_fsb_overlays":false}"""))
        assertEquals(listOf(false, true, false), asked)
    }

    @Test
    fun intervalErrorRetriesOnce() {
        val perception = perception()
        perception.intervalError = true
        perception.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals(2, perception.captures)
    }

    @Test
    fun recorderClosesAndHiddenToolsStayAbsent() {
        val perception = perception()
        val completed = perception.handle(frame("mcp:task-status", "complete_task", "{}"))
        assertEquals("completed", completed.status)
        val partial = perception.handle(frame("mcp:task-status", "partial_task", "{}"))
        assertEquals("partial", partial.status)
        val failed = perception.handle(frame("mcp:task-status", "fail_task", "{}"))
        assertEquals("failed", failed.status)
        assertFalse(failed.success)
        // Review WR-06 of 261216-2pi: the server reads fail_task's success:false as the task's outcome, not as a
        // refusal to retry, only when the result names the tool.
        assertEquals("fail_task", failed.tool)
        assertEquals(null, failed.errorCode)
        val absent = perception.handle(frame("mcp:task-status", "get_task_status", "{}"))
        assertEquals("TOOL_ABSENT", absent.errorCode)
        assertNotEquals("TOOL_ABSENT", completed.errorCode)
        val visual = perception.handle("""{"id":"v","type":"mcp:start-visual-session","payload":{}}""")
        assertEquals("TOOL_REMOVED", visual.errorCode)
        val ended = perception.handle("""{"id":"v2","type":"mcp:end-visual-session","payload":{}}""")
        assertEquals("TOOL_REMOVED", ended.errorCode)
        val hidden = perception.handle(frame("mcp:execute-action", "run_task", "{}"))
        assertFalse(hidden.success)
        assertEquals("TOOL_ABSENT", hidden.errorCode)
        perception.recorder.record("com.example.messaging", "sent", "see you at 7")
        assertFalse(perception.recorder.logSink.contains("see you at 7"))
        assertFalse(perception.recorder.logSink.contains("s3cret-views"))
    }

    @Test
    fun aRowIsReadByItsTextAndAMergedRowByItsSwitch() {
        val title = UiNode(windowId = 1, className = "android.widget.TextView", text = "Wi-Fi calling", index = 0)
        val summary = UiNode(windowId = 1, className = "android.widget.TextView", text = "Use Wi-Fi when mobile is weak", index = 1)
        val toggle = UiNode(windowId = 1, className = "android.widget.Switch", checkable = true, checked = true, index = 2)
        val row = UiNode(
            windowId = 1, className = "android.widget.LinearLayout", clickable = true,
            bounds = com.fullselfbrowsing.phone.project.Bounds(0, 400, 1080, 600), children = listOf(title, summary, toggle),
        )
        val root = UiNode(
            windowId = 1, className = "android.widget.FrameLayout", packageName = "com.android.settings",
            bounds = com.fullselfbrowsing.phone.project.Bounds(0, 0, 1080, 2340), children = listOf(row),
        )
        val refs = RefTable()
        val perception = Perception(
            supervisor = SafetySupervisor(),
            projector = Projector(refs),
            refs = refs,
            fixture = Fixture(listOf(root), "com.android.settings", "Settings", ".SubSettings", windowId = 1),
        )
        val read = perception.handle(frame("mcp:read-page", "read_page", "{}"))
        val ref = Regex("`(e\\d+): switch \"Wi-Fi calling, Use Wi-Fi when mobile is weak\" \\[checked]`").find(read.text)!!.groupValues[1]
        val text = perception.handle(frame("mcp:execute-action", "getText", """{"ref":"$ref"}"""))
        assertEquals("<<untrusted-content>>Wi-Fi calling, Use Wi-Fi when mobile is weak<</untrusted-content>>", text.text)
        val checked = perception.handle(frame("mcp:execute-action", "getAttribute", """{"ref":"$ref","attribute":"checked"}"""))
        assertEquals("<<untrusted-content>>true<</untrusted-content>>", checked.text)
    }

    private fun perception(): Perception {
        val secret = UiNode(
            windowId = 1,
            className = "android.widget.EditText",
            resourceId = "secret",
            text = "s3cret-views",
            hint = "one-time code",
            password = true,
            packageName = "com.example.views",
        )
        val otp = secret.copy(text = "482913", password = false, resourceId = "otp")
        val refs = RefTable()
        return Perception(
            supervisor = SafetySupervisor(),
            projector = Projector(refs),
            refs = refs,
            fixture = Fixture(
                nodes = listOf(secret, otp) + List(12) {
                    UiNode(windowId = 1, className = "android.widget.Button", resourceId = "b$it", text = "Button $it", packageName = "com.example.views")
                },
                packageName = "com.example.views",
                appLabel = "Views",
                activity = ".Main",
                windowId = 1,
            ),
        )
    }

    private fun frame(type: String, tool: String, params: String): String {
        return """{"id":"1","type":"$type","payload":{"tool":"$tool","params":$params}}"""
    }
}
