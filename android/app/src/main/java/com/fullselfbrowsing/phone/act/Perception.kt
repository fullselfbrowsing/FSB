package com.fullselfbrowsing.phone.act

import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.project.DomProjector
import com.fullselfbrowsing.phone.project.Fixture
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.WindowFilter
import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.record.SessionRecorder
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.PasswordMask
import com.fullselfbrowsing.phone.safety.PhoneAction
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.safety.TypedSecrets

class Perception(
    val supervisor: SafetySupervisor,
    private val fixture: Fixture,
    val projector: Projector = Projector(),
    val recorder: SessionRecorder = SessionRecorder(),
    private val live: (() -> Fixture)? = null,
    private val secrets: TypedSecrets = TypedSecrets(),
    private val refs: RefTable? = null,
) {
    var captures: Int = 0
    var secure: Boolean = false
    var intervalError: Boolean = false
    var passwordVisible: Boolean = false
    var packageName: String = fixture.packageName
    /** Takes the agent's screenshot. The argument is true when the agent asked to keep FSB's overlay in it. */
    var captureSink: ((overlays: Boolean) -> String?)? = null
    var beforeCapture: () -> Unit = {}
    var sheetVisible: () -> Boolean = { false }
    var screenGuard: (Fixture) -> String? = { null }
    /**
     * Why the windows on screen besides the one in front refuse a screenshot, as an access code or capture_refused,
     * or null when the capture may go ahead with those windows painted black (review CR-01 of quick task 261216-600).
     */
    var windowsRefusal: () -> String? = { null }

    fun handle(raw: String): PerceptionResult {
        val type = EnvelopeCodec.field(raw, "type") ?: ""
        val tool = EnvelopeCodec.field(raw, "tool") ?: ""
        if (type == "mcp:start-visual-session" || type == "mcp:end-visual-session") {
            return PerceptionResult(success = false, errorCode = "TOOL_REMOVED", text = "")
        }
        if (tool in SafetySupervisor.ABSENT_TOOLS) {
            return PerceptionResult(success = false, errorCode = "TOOL_ABSENT", text = "")
        }
        if (type == "mcp:task-status") {
            val closed = recorder.close(tool)
            return PerceptionResult(
                success = closed.success,
                errorCode = null,
                status = closed.status,
                text = closed.status,
                tool = closed.tool,
            )
        }
        val current = live?.invoke() ?: fixture
        screenGuard(current)?.let { return PerceptionResult(false, "", errorCode = it) }
        if (tool == "getText" || tool == "getAttribute") return readNode(current, raw, tool)
        if (type == "mcp:get-dom") {
            val cap = DomProjector.cap(raw)
            val elements = projector.collect(current, cap).elements
            return PerceptionResult(success = true, text = DomProjector.render(elements), elementCount = elements.size, cap = cap)
        }
        if (type == "mcp:capture-screenshot" || tool == "capture_screenshot") {
            return capture(raw)
        }
        val projected = projector.project(current)
        return PerceptionResult(success = true, text = projected.snapshot, image = null)
    }

    private fun readNode(fixture: Fixture, raw: String, tool: String): PerceptionResult {
        val reference = EnvelopeCodec.field(raw, "ref")
        val table = refs
        val key = reference?.let { table?.keyFor(it) }
        if (key == null || table == null) return PerceptionResult(false, "", errorCode = "refStale")
        val node = table.locate(fixture.nodes, key)?.takeIf { found ->
            WindowFilter.keep(found) && found.visible &&
                (found.windowType == AccessibilityWindowInfo.TYPE_APPLICATION || found.windowId == fixture.windowId)
        } ?: return PerceptionResult(false, "", errorCode = "refStale")
        val masked = PasswordMask.maskNode(node, secrets, otpContext = true)
        // A row merged with its switch or radio shows that control's state, so its state is read from there.
        val control = Projector.controlOf(node)
        val value = if (tool == "getText") projector.readableText(node) else {
            when (EnvelopeCodec.field(raw, "attribute")) {
                "text", "value" -> masked.text
                "contentDescription", "aria-label" -> masked.contentDescription
                "hint" -> masked.hint
                "id", "resourceId" -> secrets.redactVault(node.resourceId)
                "class", "className" -> secrets.redactVault(node.className)
                "checked" -> control.checked.toString()
                "disabled" -> (!node.enabled || !control.enabled).toString()
                "enabled" -> (node.enabled && control.enabled).toString()
                "selected" -> (node.selected || control.selected).toString()
                "clickable" -> node.clickable.toString()
                else -> return PerceptionResult(false, "", errorCode = "attribute_unavailable")
            }
        }
        return PerceptionResult(true, DataMark.wrap(value.take(2_048)))
    }

    private fun capture(raw: String): PerceptionResult {
        beforeCapture()
        if (sheetVisible()) {
            return PerceptionResult(success = false, errorCode = "capture_refused", text = "")
        }
        val decision = supervisor.decide(PhoneAction(tool = "capture_screenshot", packageName = packageName))
        if (!decision.success) {
            return PerceptionResult(success = false, errorCode = decision.code, text = "")
        }
        if (secure || passwordVisible || AppAccess.answer(packageName) != null) {
            return PerceptionResult(success = false, errorCode = "capture_refused", text = "")
        }
        windowsRefusal()?.let { return PerceptionResult(success = false, errorCode = it, text = "") }
        val explicit = raw.contains("mcp:capture-screenshot") || raw.contains("capture_screenshot")
        if (!ScreenshotPolicy.shouldCapture(interactive = 0, expectedAbsent = false, unchanged = false, explicit = explicit)) {
            return PerceptionResult(success = false, errorCode = "capture_refused", text = "")
        }
        val overlays = EnvelopeCodec.flag(raw, "include_fsb_overlays")
        val image = captureSink?.invoke(overlays)
        if (captureSink != null && image == null) {
            return PerceptionResult(success = false, errorCode = "capture_refused", text = "")
        }
        captures += 1
        if (intervalError) {
            intervalError = false
            captures += 1
            captureSink?.invoke(overlays)
        }
        return PerceptionResult(
            success = true,
            text = "",
            image = image ?: "jpeg",
            mimeType = "image/jpeg",
        )
    }
}

data class PerceptionResult(
    val success: Boolean,
    val text: String,
    val errorCode: String? = null,
    val status: String? = null,
    val image: String? = null,
    val mimeType: String? = null,
    val elementCount: Int = 0,
    val cap: Int = 0,
    /** Named on a task's close only (complete_task, partial_task, fail_task). */
    val tool: String? = null,
)
