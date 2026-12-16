package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.project.Fixture
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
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
        assertFalse(dom.text.contains("\"implicitRole\":\"text\",\"selectors\":[]},{\"elementId\":\"secret\""))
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
        open.packageName = "com.google.android.youtube.kids"
        open.handle(frame("mcp:capture-screenshot", "capture_screenshot", "{}"))
        assertEquals(0, open.captures)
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
