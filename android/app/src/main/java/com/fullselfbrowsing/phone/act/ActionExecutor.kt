package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.indicator.VisualCall
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.safety.EffectClassifier
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.NoGoList
import com.fullselfbrowsing.phone.safety.PhoneAction
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.safety.TypedSecrets

class ActionEnvironment(
    val locked: Boolean = false,
    val pairingLost: Boolean = false,
    val packageName: String? = null,
)

class ActionExecutor(
    private val supervisor: SafetySupervisor,
    private val sink: GestureSink,
    private val refs: RefTable,
    private val badge: OverlayBadge,
    private val sdk: Int,
    private val tree: () -> String,
    private val catalog: AppCatalog = AppCatalog(emptyList()),
    private val nodeLookup: (String?) -> MaskNode? = { null },
    private val nodeAt: (Int, Int) -> MaskNode? = { _, _ -> null },
    private val focusedNode: () -> MaskNode? = { null },
    private val packageLookup: (String?) -> String? = { null },
    private val environment: () -> ActionEnvironment = { ActionEnvironment() },
    private val windowPackage: (Int) -> String? = { null },
    private val secrets: TypedSecrets = TypedSecrets(),
    private val clock: SettleClock = InstantSettle(),
    /** The node a ref names, for the overlay's highlight; calls without a ref get none, as in the extension. */
    private val targetLookup: (String) -> OverlayBadge.Target? = { null },
) {
    val logSink = StringBuilder()
    private var watch = StuckWatch()
    private var lastTool = ""

    /**
     * Runs one action. A call that carries visual_reason and client ticks the overlay's visual
     * session first, as the extension does once its ownership gate passes. The overlay shows the
     * action while it runs, and a call marked is_final ends the session once the action is over.
     */
    fun execute(
        raw: String,
        onDispatched: (ActionResult) -> Unit = {},
        whileConnected: (() -> ActionResult) -> ActionResult? = { it() },
    ): ActionResult {
        val call = VisualCall.of(raw)
        if (call != null) badge.tick(call)
        try {
            return run(raw, onDispatched, whileConnected)
        } finally {
            badge.clearActing(final = call?.isFinal == true)
        }
    }

    private fun run(
        raw: String,
        onDispatched: (ActionResult) -> Unit,
        whileConnected: (() -> ActionResult) -> ActionResult?,
    ): ActionResult {
        val tool = EnvelopeCodec.field(raw, "tool") ?: ""
        val ref = EnvelopeCodec.field(raw, "ref")
        // Without a ref there is nothing to bring on screen, and the phone has no CSS selectors to read.
        if (tool == "scrollToElement" && ref.isNullOrBlank()) {
            return ActionResult(success = false, errorCode = "invalid_arguments", tool = tool)
        }
        if (needsRef(tool) && refs.resolve(ref ?: "") == "refStale") {
            return ActionResult(success = false, errorCode = "refStale", tool = tool)
        }
        val looked = when (tool) {
            "cdpClickAt", "cdpDoubleClickAt", "cdpClickAndHold", "cdpScrollAt" -> nodeAt(coordinateValue(raw, "x"), coordinateValue(raw, "y"))
            "pressEnter", "cdpInsertText" -> if (ref.isNullOrBlank()) focusedNode() else nodeLookup(ref)
            else -> nodeLookup(ref)
        }
        val env = environment()
        val packageName = packageLookup(ref) ?: env.packageName
        val disconnected = ActionResult(false, "device_disconnected", tool)
        val permission = whileConnected {
            val decision = supervisor.decide(
                PhoneAction(
                    tool = tool,
                    frameType = "mcp:execute-action",
                    packageName = packageName,
                    nodeLabel = looked?.text?.ifBlank { looked.contentDescription },
                    node = looked,
                    ref = ref,
                    params = mapOf(
                        "text" to (EnvelopeCodec.field(raw, "text") ?: ""),
                        "locked" to env.locked,
                        "pairingLost" to env.pairingLost,
                    ),
                ),
            )
            ActionResult(decision.success, if (decision.success) null else decision.code, tool)
        } ?: disconnected
        if (!permission.success) {
            return permission
        }
        val watchKey = tool + "|" + (EnvelopeCodec.field(raw, "url") ?: "")
        if (watchKey != lastTool) {
            watch = StuckWatch()
            lastTool = watchKey
        }
        val stuck = watch.note(tree())
        if (stuck == "force-stop" || stuck == "stuck") {
            return ActionResult(success = false, errorCode = stuck, tool = tool)
        }
        // The highlight is drawing only: a lookup that fails leaves the action unhighlighted, never failed.
        badge.setActing(ref?.takeIf { it.isNotBlank() }?.let { runCatching { targetLookup(it) }.getOrNull() })
        val before = tree()
        val dispatched = whileConnected {
            sink.arm(ref, coordinateValue(raw, "x"), coordinateValue(raw, "y"))
            dispatch(tool, raw).also(onDispatched)
        }
        if (dispatched == null) return disconnected
        val after = SettledWait(tree, clock).await(before, SettledWait.firstChangeFor(tool, EnvelopeCodec.field(raw, "key")))
        val report = Verifier.diff(before, after)
        logSink.append("tool=").append(tool)
        return dispatched.copy(
            hadEffect = report.hadEffect,
            changeReport = report.fields,
        )
    }

    private fun dispatch(tool: String, raw: String): ActionResult {
        val text = EnvelopeCodec.field(raw, "text") ?: ""
        return when (tool) {
            "click", "toggleCheckbox" -> acted(tool) { sink.click() }
            "doubleClick" -> {
                sink.tapCentre()
                if (!sink.performed()) return ActionResult(success = false, errorCode = "not-ready", tool = tool)
                acted(tool) { sink.tapCentre() }
            }
            "cdpClickAndHold" -> acted(tool) { sink.longClick() }
            "type", "clearInput", "cdpInsertText" -> writeText(tool, if (tool == "clearInput") "" else text)
            "pressEnter" -> {
                sink.editorAction()
                ok(tool)
            }
            "focus" -> {
                sink.focus()
                ok(tool)
            }
            "selectTextRange" -> {
                val start = EnvelopeCodec.field(raw, "startOffset")?.toIntOrNull() ?: 0
                val end = EnvelopeCodec.field(raw, "endOffset")?.toIntOrNull() ?: 0
                sink.setSelection(start, end)
                ok(tool)
            }
            "scroll" -> {
                val amount = EnvelopeCodec.field(raw, "amount")?.toDoubleOrNull()?.toInt()?.coerceIn(0, MAX_SCROLL_PX) ?: 0
                acted(tool) { sink.scrollBy(EnvelopeCodec.field(raw, "direction") != "up", amount) }
            }
            "back" -> acted(tool, status = "sent") { sink.globalBack() }
            "go_back" -> acted(tool, status = "navigated") { sink.globalBack() }
            "cdpClickAt" -> coordinate(tool, raw, keyModifiers = true) {
                sink.stroke(coordinateValue(raw, "x"), coordinateValue(raw, "y"), 50)
            }
            "cdpDoubleClickAt" -> coordinate(tool, raw, keyModifiers = false) {
                sink.stroke(coordinateValue(raw, "x"), coordinateValue(raw, "y"), 40)
            }
            "cdpDrag" -> coordinate(tool, raw, keyModifiers = true) {
                sink.drag(coordinateValue(raw, "startX"), coordinateValue(raw, "startY"), coordinateValue(raw, "endX"), coordinateValue(raw, "endY"))
            }
            "cdpScrollAt" -> acted(tool) {
                sink.scrollAt(coordinateValue(raw, "x"), coordinateValue(raw, "y"), coordinateValue(raw, "deltaX"), coordinateValue(raw, "deltaY"))
            }
            "cdpDragVariableSpeed" -> {
                val steps = number(raw, "steps")
                val delay = number(raw, "maxDelayMs").toLong()
                if (steps > 20 || delay > 60_000L) {
                    return ActionResult(success = false, errorCode = "stroke_cap", tool = tool)
                }
                sink.armDrag(
                    coordinateValue(raw, "startX"),
                    coordinateValue(raw, "startY"),
                    coordinateValue(raw, "endX"),
                    coordinateValue(raw, "endY"),
                    steps,
                )
                sink.continueStroke(steps)
                if (!sink.performed()) return ActionResult(success = false, errorCode = "not-ready", tool = tool)
                ok(tool)
            }
            "dragdrop" -> {
                val source = EnvelopeCodec.field(raw, "sourceRef") ?: ""
                val target = EnvelopeCodec.field(raw, "targetRef") ?: ""
                if (refs.resolve(source) == "refStale" || refs.resolve(target) == "refStale") {
                    return ActionResult(success = false, errorCode = "refStale", tool = tool)
                }
                acted(tool) { sink.dragRefs(source, target) }
            }
            "keyPress" -> {
                if (flag(raw, "ctrlKey") || flag(raw, "shiftKey") || flag(raw, "altKey")) {
                    return ActionResult(success = false, errorCode = "dropped_modifier", tool = tool)
                }
                val name = EnvelopeCodec.field(raw, "key") ?: ""
                if (!sink.key(name)) {
                    return ActionResult(success = false, errorCode = "key_unavailable", tool = tool)
                }
                ok(tool, status = name)
            }
            "rightClick", "selectOption" -> {
                sink.click()
                ok(tool)
            }
            "scrollToTop", "scrollToBottom" -> acted(tool) { sink.scrollToEdge(tool == "scrollToBottom") }
            "scrollToElement" -> acted(tool) { sink.showOnScreen() }
            "navigate", "open_tab" -> launch(tool, raw)
            "switch_tab" -> {
                val tab = EnvelopeCodec.field(raw, "tabId")?.toIntOrNull()
                val pkg = tab?.let(windowPackage)
                    ?: return ActionResult(false, "tab_unavailable", tool)
                if (NoGoList.refuses(pkg)) return ActionResult(false, "no_go", tool)
                acted(tool, status = tab.toString()) { sink.launch(pkg) }
            }
            "close_tab" -> {
                sink.home()
                ok(tool, status = "went home")
            }
            else -> ActionResult(success = false, errorCode = "not-ready", tool = tool, status = "not-ready")
        }
    }

    private fun writeText(tool: String, text: String): ActionResult {
        secrets.remember(text)
        if (sink.setText(text)) return ok(tool)
        if (sdk >= 33) {
            sink.imeCommit(text)
            return ok(tool)
        }
        return ActionResult(success = false, errorCode = "ime_unavailable", tool = tool)
    }

    fun handle(raw: String): ActionResult {
        val type = EnvelopeCodec.field(raw, "type") ?: ""
        if (type == "mcp:get-tabs") {
            val names = catalog.list().joinToString(" ") { "${it.packageName} ${it.label}" }
            return ActionResult(success = true, tool = "list_tabs", status = "MAIN LAUNCHER $names")
        }
        return execute(raw)
    }

    private fun launch(tool: String, raw: String): ActionResult {
        val url = EnvelopeCodec.field(raw, "url") ?: ""
        val http = url.startsWith("http://") || url.startsWith("https://")
        val packageName = if (http) null else url.removePrefix("app://").substringBefore("/").ifBlank { null }
        if (packageName != null && NoGoList.refuses(packageName)) {
            return ActionResult(success = false, errorCode = "no_go", tool = tool)
        }
        if (EffectClassifier.classify(url, tool) != Effect.Ordinary) {
            supervisor.gate.open(tool, packageName)
            return ActionResult(success = false, errorCode = "confirmation_pending", tool = tool)
        }
        if (http) sink.openUrl(url) else if (packageName != null) sink.launch(packageName) else {
            return ActionResult(success = false, errorCode = "not-ready", tool = tool)
        }
        if (!sink.performed()) return ActionResult(success = false, errorCode = "not-ready", tool = tool)
        return ok(tool)
    }

    private fun acted(tool: String, status: String = "ok", block: () -> Unit): ActionResult {
        block()
        if (!sink.performed()) return ActionResult(success = false, errorCode = "not-ready", tool = tool)
        return ok(tool, status = status)
    }

    private fun coordinate(tool: String, raw: String, keyModifiers: Boolean, action: () -> Unit): ActionResult {
        val dropped = if (keyModifiers) {
            flag(raw, "ctrlKey") || flag(raw, "shiftKey") || flag(raw, "altKey")
        } else {
            flag(raw, "ctrl") || flag(raw, "shift") || flag(raw, "alt")
        }
        if (dropped) return ActionResult(success = false, errorCode = "dropped_modifier", tool = tool)
        action()
        if (!sink.performed()) return ActionResult(success = false, errorCode = "not-ready", tool = tool)
        return ok(tool)
    }

    private fun flag(raw: String, name: String): Boolean {
        return Regex(""""$name"\s*:\s*true""").containsMatchIn(raw)
    }

    private fun coordinateValue(raw: String, name: String): Int =
        EnvelopeCodec.field(raw, name)?.toDoubleOrNull()?.takeIf {
            it in Int.MIN_VALUE.toDouble()..Int.MAX_VALUE.toDouble()
        }?.toInt() ?: 0

    private fun number(raw: String, name: String): Int {
        return EnvelopeCodec.field(raw, name)?.toIntOrNull() ?: 0
    }

    private fun needsRef(tool: String): Boolean = tool in REF_KEYED

    private fun ok(tool: String, status: String = "ok"): ActionResult {
        return ActionResult(success = true, tool = tool, status = status)
    }

    companion object {
        private val REF_KEYED = setOf(
            "click",
            "doubleClick",
            "type",
            "clearInput",
            "toggleCheckbox",
            "focus",
            "selectTextRange",
            "scrollToElement",
        )
        private const val MAX_SCROLL_PX = 10_000
    }
}

data class ActionResult(
    val success: Boolean,
    val errorCode: String? = null,
    val tool: String = "",
    val status: String? = null,
    val hadEffect: Boolean = false,
    val changeReport: Map<String, Any?>? = null,
)
