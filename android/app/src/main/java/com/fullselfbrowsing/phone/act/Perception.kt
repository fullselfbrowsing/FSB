package com.fullselfbrowsing.phone.act

import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.project.Bounds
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
import com.fullselfbrowsing.phone.safety.WebAddress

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
    /**
     * Takes the agent's screenshot. The first argument is true when the agent asked to keep FSB's overlay in it, the
     * second is the part of the screen to keep, or null for all of it (quick task 261221-6gm).
     */
    var captureSink: ((overlays: Boolean, part: Bounds?) -> Captured?)? = null
    /** The screen in real pixels, or null when it cannot be read. */
    var screenBounds: () -> Bounds? = { null }
    /** Where the node a ref names is on screen, or null when it is gone. */
    var boundsOf: (String) -> Bounds? = { null }
    var beforeCapture: () -> Unit = {}
    var sheetVisible: () -> Boolean = { false }
    var screenGuard: (Fixture) -> String? = { null }
    /**
     * Why the windows on screen besides the one in front refuse a screenshot, as an access code or capture_refused,
     * or null when the capture may go ahead with those windows painted black (review CR-01 of quick task 261216-600).
     */
    var windowsRefusal: () -> String? = { null }

    /** Why nothing can be pictured under FSB's privacy screen on this phone, or null when it can or there is none. */
    var coverRefusal: () -> String? = { null }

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
            val elements = projector.collect(current, cap, addresses = true).elements
            return PerceptionResult(success = true, text = DomProjector.render(elements), elementCount = elements.size, cap = cap)
        }
        if (type == "mcp:capture-screenshot" || tool == "capture_screenshot") {
            return capture(raw, current.cut)
        }
        val projected = projector.project(current)
        return PerceptionResult(success = true, text = projected.snapshot, image = null)
    }

    private fun readNode(fixture: Fixture, raw: String, tool: String): PerceptionResult {
        val reference = EnvelopeCodec.field(raw, "ref")
        if (reference.isNullOrBlank()) {
            val selector = EnvelopeCodec.field(raw, "selector")
            return PerceptionResult(false, "", errorCode = if (selector.isNullOrBlank()) "invalid_arguments" else "selector_not_ref")
        }
        val table = refs
        val key = table?.keyFor(reference)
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
                // A link's address is its href and an image's or video's its src, as in the browser. A node without
                // one, native or web, and an address the phone holds back (WebAddress) read as empty, as a hint does
                // on a node without one. The snapshot's own rule decides, so both reads give the same address.
                "href" -> WebAddress.of(node, secrets, PasswordMask.codeAround(fixture.nodes, node)).href
                "src" -> WebAddress.of(node, secrets, PasswordMask.codeAround(fixture.nodes, node)).src
                else -> return PerceptionResult(false, "", errorCode = "attribute_unavailable")
            }
        }
        return PerceptionResult(true, DataMark.wrap(value.take(2_048)))
    }

    /** [cut]: part of what is on screen was not read, so nothing has checked what a picture would show there. */
    private fun capture(raw: String, cut: Boolean): PerceptionResult {
        beforeCapture()
        if (sheetVisible()) {
            return PerceptionResult(success = false, errorCode = "capture_refused", text = "")
        }
        val decision = supervisor.decide(PhoneAction(tool = "capture_screenshot", packageName = packageName))
        if (!decision.success) {
            return PerceptionResult(success = false, errorCode = decision.code, text = "")
        }
        if (cut) return shotRefused("capture_refused", ResultWords.TOO_MUCH)
        if (secure || passwordVisible || AppAccess.answer(packageName) != null) {
            return PerceptionResult(success = false, errorCode = "capture_refused", text = "")
        }
        windowsRefusal()?.let { return PerceptionResult(success = false, errorCode = it, text = "") }
        coverRefusal()?.let { return shotRefused("capture_refused", it) }
        val explicit = raw.contains("mcp:capture-screenshot") || raw.contains("capture_screenshot")
        if (!ScreenshotPolicy.shouldCapture(interactive = 0, expectedAbsent = false, unchanged = false, explicit = explicit)) {
            return PerceptionResult(success = false, errorCode = "capture_refused", text = "")
        }
        val ask = ScreenshotAsk.of(raw)
        ask.refusal?.let { (code, reason) -> return shotRefused(code, reason) }
        val screen = screenBounds()
        val part = when (ask.mode) {
            ScreenshotAsk.REGION -> ask.region?.takeIf { screen == null || it.right <= screen.right && it.bottom <= screen.bottom }
                ?: return shotRefused(
                    ScreenshotAsk.OUTSIDE,
                    "The region reaches past the phone's screen, which is ${screen?.right} by ${screen?.bottom} pixels.",
                )
            ScreenshotAsk.ELEMENT -> {
                val bounds = ask.ref?.takeIf { refs?.keyFor(it) != null }?.let(boundsOf) ?: return shotRefused("refStale", null)
                if (screen == null) bounds else ScreenshotPolicy.inside(bounds, screen) ?: return shotRefused(ScreenshotAsk.TARGET_GONE, null)
            }
            else -> null
        }
        val overlays = EnvelopeCodec.flag(raw, "include_fsb_overlays")
        val shot = captureSink?.invoke(overlays, part)
        if (captureSink != null && shot == null) {
            return PerceptionResult(success = false, errorCode = "capture_refused", text = "")
        }
        captures += 1
        if (intervalError) {
            intervalError = false
            captures += 1
            captureSink?.invoke(overlays, part)
        }
        return PerceptionResult(
            success = true,
            text = "",
            image = shot?.image ?: "jpeg",
            mimeType = "image/jpeg",
            detail = mapOf("metadata" to metadata(ask, part ?: screen, shot)),
        )
    }

    private fun shotRefused(code: String, reason: String?) =
        PerceptionResult(false, "", errorCode = code, detail = if (reason == null) emptyMap() else mapOf("error" to reason))

    /** What the picture is of, under the names the extension uses: the part of the screen, its size, and warnings. */
    private fun metadata(ask: ScreenshotAsk, part: Bounds?, shot: Captured?): Map<String, Any?> = buildMap {
        put("mode", ask.mode)
        part?.let { put("css_rect", mapOf("x" to it.left, "y" to it.top, "width" to it.right - it.left, "height" to it.bottom - it.top)) }
        shot?.takeIf { it.width > 0 }?.let {
            put("output_width", it.width)
            put("output_height", it.height)
        }
        put("mime_type", "image/jpeg")
        put("warnings", ask.warnings)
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
    /** A screenshot's metadata, or the reason of a refusal that has one of its own. */
    val detail: Map<String, Any?> = emptyMap(),
)
