package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.indicator.VisualCall
import com.fullselfbrowsing.phone.project.ControlText
import com.fullselfbrowsing.phone.project.Element
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.WindowFilter
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.EffectClassifier
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.PasswordMask
import com.fullselfbrowsing.phone.safety.PhoneAction
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.safety.TypedSecrets

class ActionEnvironment(
    val locked: Boolean = false,
    val pairingLost: Boolean = false,
    val packageName: String? = null,
    /**
     * The window in front could not be read, even after a brief wait. [packageName] is then null, never FSB's own
     * package, and a touch decided for the app in front is refused (quick task 261216-pn4, re-review CR-01).
     */
    val unreadable: Boolean = false,
)

class ActionExecutor(
    private val supervisor: SafetySupervisor,
    private val sink: GestureSink,
    private val refs: RefTable,
    private val badge: OverlayBadge,
    private val sdk: Int,
    private val tree: () -> String,
    private val catalog: AppCatalog = AppCatalog(emptyList()),
    /** The element a ref names, or null when it is not on screen. A JVM test that says nothing else has a control for every ref. */
    private val nodeLookup: (String?) -> MaskNode? = { ref -> ref?.let { MaskNode("", takesClick = true, takesHold = true) } },
    private val nodeAt: (Int, Int) -> MaskNode? = { _, _ -> null },
    private val focusedNode: () -> MaskNode? = { null },
    private val packageLookup: (String?) -> String? = { null },
    private val environment: () -> ActionEnvironment = { ActionEnvironment() },
    private val windowPackage: (Int) -> String? = { null },
    private val secrets: TypedSecrets = TypedSecrets(),
    private val clock: SettleClock = InstantSettle(),
    /** The node a ref names, for the overlay's highlight; calls without a ref get none, as in the extension. */
    private val targetLookup: (String) -> OverlayBadge.Target? = { null },
    /** The packages that would open a web address (UrlHandlers.of on the phone); none in a JVM test. */
    private val urlHandlers: (String) -> List<String> = { emptyList() },
    /**
     * The app of the window a touch at a point reaches, or null when no window there can be read. The coordinate
     * tools are checked against it, not only against the app in front (review CR-01 of quick task 261216-600).
     */
    private val windowPackageAt: (Int, Int) -> String? = { _, _ -> null },
    /**
     * Whether a touch at a point would reach a window the phone cannot read (ShownWindows.unreadableAt), after a brief
     * wait for it when the last argument is true. A coordinate tool's point there is refused (quick task 261216-pn4,
     * re-review CR-01). Only a stroke's start is waited for; a drag's end is read once (round 3, IN-02).
     */
    private val unreadableAt: (Int, Int, Boolean) -> Boolean = { _, _, _ -> false },
    /**
     * The screen as [tree] reads it, with no wait for a window in front that has no tree yet. The reads before the
     * gesture use it, since [environment] has just waited for that window: one call waits for it once (round 3,
     * IN-02). The settle wait after the gesture still uses [tree].
     */
    private val treeNow: () -> String = tree,
    /**
     * Whether a package the agent names in an app:// address is installed. One that is not is refused as not-ready
     * before any request is queued or audit row written, so made-up names flood neither (review WR-02).
     */
    private val installed: (String) -> Boolean = { true },
    /**
     * Every line the screen in front lists now, past the snapshot's own cap, for the option select_option chooses and
     * for what stands where a tap went. Empty when that screen may not be read.
     */
    private val elements: () -> List<Element> = { emptyList() },
    /** The browser tab each agent's web address goes to. */
    private val webTabs: WebTabs = WebTabs(),
) {
    val logSink = StringBuilder()
    private var watch = StuckWatch()
    private var lastTool = ""

    /** What the call under way was let through with by Bypass permissions, or null. One call runs at a time. */
    private var bypassed: Bypassed? = null

    /**
     * Runs one action. A call that carries visual_reason and client ticks the overlay's visual
     * session first, as the extension does once its ownership gate passes. A package in the reason
     * shows as the app's name. The overlay shows the action while it runs, and a call marked
     * is_final ends the session once the action is over.
     *
     * [timed] is told, for an action that was sent and waited for, how many milliseconds went to the reading of the
     * screen before it, to the touch, and to the wait for the screen after it.
     *
     * [backWaitMs] is given for the run of an action the owner approved, and for no other. Such a run does what they
     * approved or nothing, and a press may wait that long for it to be back on the screen ([HeldStart]).
     */
    fun execute(
        raw: String,
        onDispatched: (ActionResult) -> Unit = {},
        timed: (readMs: Long, sendMs: Long, settleMs: Long) -> Unit = { _, _, _ -> },
        backWaitMs: Long? = null,
        whileConnected: (() -> ActionResult) -> ActionResult? = { it() },
    ): ActionResult {
        val call = VisualCall.of(raw)?.named(catalog::label)
        if (call != null) badge.tick(call)
        bypassed = null
        try {
            return run(raw, onDispatched, timed, backWaitMs, whileConnected).copy(bypassed = bypassed)
        } finally {
            badge.clearActing(final = call?.isFinal == true)
        }
    }

    private fun run(
        raw: String,
        onDispatched: (ActionResult) -> Unit,
        timed: (readMs: Long, sendMs: Long, settleMs: Long) -> Unit,
        backWaitMs: Long?,
        whileConnected: (() -> ActionResult) -> ActionResult?,
    ): ActionResult {
        val tool = EnvelopeCodec.field(raw, "tool") ?: ""
        val ref = EnvelopeCodec.field(raw, "ref")
        targetRefusal(tool, ref, raw)?.let { return ActionResult(success = false, errorCode = it, tool = tool) }
        if (invalidArguments(tool, raw)) {
            return ActionResult(success = false, errorCode = "invalid_arguments", tool = tool)
        }
        if (needsRef(tool) && refs.resolve(ref ?: "") == "refStale") {
            return ActionResult(success = false, errorCode = "refStale", tool = tool)
        }
        // The screen before the action, read once: the stuck check and the report of what changed both take it. The
        // overlay's highlight comes after it and is not in it, as none of this app's windows is.
        var readMs = 0L
        fun read(): String {
            val from = clock.now()
            return treeNow().also { readMs = clock.now() - from }
        }
        // What a press reaches is looked at right before it, so its screen is read first: that takes seconds on a page of
        // many thousand rows, and a dialog can open meanwhile. A locked or unpaired phone refuses the call unread.
        val held = backWaitMs != null && !HeldStart.opens(raw)
        val from = clock.now()
        var early: String?
        var known: Set<String>
        var lookFrom: Long
        var judged: Judged
        while (true) {
            val roundFrom = clock.now()
            early = if (tool in EffectClassifier.PRESSES && environment().run { !locked && !pairingLost }) read() else null
            known = if (early != null && tool == "selectOption") elements().mapTo(HashSet()) { it.ref } else emptySet()
            lookFrom = clock.now()
            // Another round takes as long as this one, and it is to end in time as well.
            val wait = early != null && lookFrom - from + (lookFrom - roundFrom) < (backWaitMs ?: 0L)
            judged = judged(tool, raw, ref, whileConnected, held, wait)
            // The keyboard leaves while a sheet is up. Until it is back and the app has made room for it again, something
            // else can stand where the owner approved a press.
            if (!judged.awaited) break
            clock.sleep(BACK_STEP_MS)
        }
        judged.refusal?.let { return it }
        // What let a press through is looked at once more. An app's list of its elements is not whole at every moment: for
        // some milliseconds after a sheet over it had closed, Settings listed a switch without its title.
        if (early != null && !judged.approved && clock.now() - from <= LOOK_AGAIN_MS) {
            clock.sleep((LOOKS_APART_MS - (clock.now() - lookFrom)).coerceAtLeast(0))
            judged = judged(tool, raw, ref, whileConnected)
            judged.refusal?.let { return it }
        }
        val packageName = judged.packageName
        val disconnected = ActionResult(false, "device_disconnected", tool)
        val watchKey = tool + "|" + (EnvelopeCodec.field(raw, "url") ?: "")
        if (watchKey != lastTool) {
            watch = StuckWatch()
            lastTool = watchKey
        }
        val before = early ?: read()
        // Leaving a screen that is not read, one of an app that is not Auto, FSB's own or one the text check is unsure
        // about: it reads as nothing each time, which is not the same screen again, so a run of Back out of a back
        // stack is never stuck (review WR-01).
        val leaving = SafetySupervisor.leavesScreen(tool, EnvelopeCodec.field(raw, "key"), ref) &&
            (before.isEmpty() || judged.front == WindowFilter.OWN_PACKAGE || judged.front?.let(AppAccess::answer) != null)
        // An address that waits for the owner is theirs to judge each time, as a tap is. Neither the question nor the run
        // they approve is the agent repeating itself.
        val asks = tool in HeldStart.ADDRESS_TOOLS && !supervisor.bypassing &&
            addressEffect(tool, EnvelopeCodec.field(raw, "url") ?: "") != null
        val stuck = if (leaving || asks) null else watch.note(before)
        if (stuck == "force-stop" || stuck == "stuck") {
            return ActionResult(success = false, errorCode = stuck, tool = tool)
        }
        // The highlight is drawing only: a lookup that fails leaves the action unhighlighted, never failed.
        badge.setActing(ref?.takeIf { it.isNotBlank() }?.let { runCatching { targetLookup(it) }.getOrNull() })
        // Only the action the owner approved on one of Android's two system screens may touch that screen, or one that
        // Bypass permissions let through there. The sink's backstop refuses every other touch in a system-screen
        // window, in front or not (review CR-02).
        val screen = packageName?.takeIf { judged.approved && EffectClassifier.systemScreen(it) != null }
        // The screen the last touch was sent on, which the wait after it compares with.
        var touched = before
        val sendFrom = clock.now()
        val dispatched = if (tool == "selectOption") {
            selectOption(raw, ref.orEmpty(), before, known, screen, whileConnected) { touched = it }?.also(onDispatched)
        } else {
            send(ref, raw, screen, whileConnected) { dispatch(tool, raw, judged.looked).also(onDispatched) }
        }
        val settleFrom = clock.now()
        if (dispatched == null) return disconnected
        // Nothing was sent, so there is nothing to wait for: a refusal, a sheet to confirm, or a list at its end.
        if (!dispatched.success || sink.atEdge()) return dispatched
        val after = SettledWait(tree, clock).await(touched, SettledWait.firstChangeFor(tool, EnvelopeCodec.field(raw, "key")))
        timed(readMs, settleFrom - sendFrom, clock.now() - settleFrom)
        val report = Verifier.diff(before, after)
        logSink.append("tool=").append(tool)
        val note = if (!report.hadEffect && tappedUnseen(tool, raw)) mapOf("note" to ResultWords.UNSEEN) else emptyMap()
        return dispatched.copy(
            hadEffect = report.hadEffect,
            changeReport = report.fields,
            detail = dispatched.detail + note,
        )
    }

    /**
     * What a call was found to reach, in which app, with [front] the one in front, and what was decided on it: [refusal]
     * when it may not run. [awaited] when nothing was decided, since what the owner approved can still come back.
     */
    private class Judged(
        val looked: MaskNode?,
        val front: String?,
        val packageName: String?,
        val approved: Boolean,
        val refusal: ActionResult?,
        val awaited: Boolean,
    )

    /**
     * Looks at what the call reaches now and decides on it. One that is [held] ran into a question the owner has said yes
     * to by now. It is not decided on for as long as it would do anything else, and with [wait] that can still change.
     */
    private fun judged(
        tool: String,
        raw: String,
        ref: String?,
        whileConnected: (() -> ActionResult) -> ActionResult?,
        held: Boolean = false,
        wait: Boolean = false,
    ): Judged {
        // Both wait briefly for a window that is just opening or closing, so they come before anything is looked at. Right
        // after a sheet closes, the phone lists it with nothing in it, and the app under it not yet.
        val env = environment()
        val unread = !env.locked && !env.pairingLost && unreadablePoint(tool, raw)
        val looked = when (tool) {
            "cdpClickAt", "cdpDoubleClickAt", "cdpClickAndHold", "cdpScrollAt" -> nodeAt(coordinateValue(raw, "x"), coordinateValue(raw, "y"))
            // A drag presses where it starts, so what is there is what the confirmation gate reads.
            "cdpDrag", "cdpDragVariableSpeed" -> nodeAt(coordinateValue(raw, "startX"), coordinateValue(raw, "startY"))
            "pressEnter", "cdpInsertText" -> if (ref.isNullOrBlank()) focusedNode() else nodeLookup(ref)
            else -> nodeLookup(ref)
        }
        val pressed = pressed(tool, ref, looked)
        val packageName = packageLookup(ref) ?: env.packageName
        var approved = false
        var awaited = false
        val permission = whileConnected connected@{
            val action = PhoneAction(
                tool = tool,
                frameType = "mcp:execute-action",
                packageName = packageName,
                nodeLabel = looked?.text?.ifBlank { looked.contentDescription },
                node = pressed,
                ref = ref,
                params = mapOf(
                    "text" to (EnvelopeCodec.field(raw, "text") ?: ""),
                    "key" to EnvelopeCodec.field(raw, "key"),
                    "locked" to env.locked,
                    "pairingLost" to env.pairingLost,
                ),
            )
            // A touch that would reach a window the phone cannot read (re-review CR-01), or a coordinate point, or a
            // ref, on a system screen that is not the app in front (review WR-01 for the ref). The unreadable check
            // ran first: its wait lets a dialog that has just opened be read, and the system-screen check then reads
            // it as the screen it is (round 3, IN-01). A locked or unpaired phone goes on to decide, which
            // refuses it in its own words, and stops the agent for the pairing.
            if (!env.locked && !env.pairingLost && (unread || unreadableFront(tool, raw, action, env) ||
                    systemScreenBehind(tool, raw, packageName) ||
                    packageName != env.packageName && supervisor.holdsForScreen(action))
            ) {
                return@connected ActionResult(success = false, errorCode = "system_screen_not_in_front", tool = tool)
            }
            if (held && !env.locked && !env.pairingLost && !supervisor.stands(action)) {
                awaited = wait
                if (!wait) supervisor.gate.clearApproval()
                return@connected ActionResult(success = false, errorCode = "confirmation_target_changed", tool = tool)
            }
            val decision = supervisor.decide(action)
            approved = decision.approved
            bypassed = decision.bypassed?.let { Bypassed(packageName, it) }
            if (!decision.success) ActionResult(false, decision.code, tool)
            else pointRefusal(tool, raw, looked) ?: ActionResult(true, null, tool)
        } ?: ActionResult(false, "device_disconnected", tool)
        // An element that was gone when it was looked at was not judged, so it is not pressed, should it be back by now.
        val gone = pressed == null && needsRef(tool) && tool in EffectClassifier.PRESSES
        val refusal = if (!permission.success) permission else ActionResult(false, "refStale", tool).takeIf { gone }
        return Judged(looked, env.packageName, packageName, approved, refusal, awaited)
    }

    /**
     * [looked], with the words on what a press of [ref] reaches (quick task 261228-prh). An element that does not take the
     * press itself, such as a line of plain text, is tapped in its middle, as every double click is, and that presses
     * whatever stands there. A web page hands it to the control around the element instead, so both count, that one first:
     * the bridge has asked about it. A point is looked up as it is, so its node has those words already. Null when the
     * element or its place is not there to be looked at.
     */
    private fun pressed(tool: String, ref: String?, looked: MaskNode?): MaskNode? {
        if (tool !in EffectClassifier.PRESSES || ref.isNullOrBlank() || looked == null) return looked
        val taken = if (tool == "rightClick") looked.takesHold else looked.takesClick && tool != "doubleClick"
        if (taken) return looked
        val box = runCatching { targetLookup(ref) }.getOrNull()?.bounds ?: return null
        val middle = nodeAt((box.left + box.right) / 2, (box.top + box.bottom) / 2) ?: return looked
        val there = middle.control ?: ControlText(middle.text.ifBlank { middle.contentDescription })
        return looked.copy(control = looked.control?.copy(others = listOf(there) + there.others) ?: there)
    }

    /**
     * Whether a tap went to a point where the phone lists no control and no text. Android keeps some protected controls,
     * such as switches in its own Settings, out of the tree FSB reads, and newer versions drop FSB's taps on them too. The
     * screen then reads the same whatever the tap did, so "no effect" alone would say more than FSB knows.
     */
    private fun tappedUnseen(tool: String, raw: String): Boolean {
        if (tool !in EffectClassifier.POINT_TAPS) return false
        val shown = elements()
        // No line at all is a screen with nothing FSB can list, or one it may not read, such as an app that is not Auto
        // which the tap has just opened. Of that one it knows nothing.
        if (shown.isEmpty() && treeNow().isEmpty()) return false
        return points(tool, raw).none { (x, y) -> shown.any { it.standsAt(x, y) } }
    }

    /** One touch on [ref], while the connection holds. [screen] is the system screen the owner approved it on, if any. */
    private fun send(
        ref: String?,
        raw: String,
        screen: String?,
        whileConnected: (() -> ActionResult) -> ActionResult?,
        action: () -> ActionResult,
    ): ActionResult? = whileConnected {
        sink.arm(ref, coordinateValue(raw, "x"), coordinateValue(raw, "y"))
        sink.approvedScreen = screen
        try {
            action()
        } finally {
            sink.approvedScreen = null
        }
    }

    /**
     * select_option (quick task 261221-6gm): clicks the field, waits for its list, and clicks the option whose text is
     * the value asked for. Only what appeared after the click is an option. With no such option the list is closed
     * with Back, and only when one opened: Back on an unchanged screen would leave it.
     *
     * The option is a second touch, so it is decided like one. The field's approval never covers it: an option whose
     * label or screen needs the owner is not pressed. The list stays open and the answer names the option's ref, for a
     * `click` that asks the owner as any click does. With Bypass permissions there is nobody to ask, so it is pressed
     * here. [known] are the refs on the screen before the click, and [settleFrom] is given the screen with the list open.
     */
    private fun selectOption(
        raw: String,
        ref: String,
        before: String,
        known: Set<String>,
        screen: String?,
        whileConnected: (() -> ActionResult) -> ActionResult?,
        settleFrom: (String) -> Unit,
    ): ActionResult? {
        val tool = "selectOption"
        // With no reading of the screen before the click, everything after it would pass for an option.
        if (known.isEmpty()) return ActionResult(false, "not-ready", tool)
        val opened = send(ref, raw, screen, whileConnected) { acted(tool) { sink.click() } } ?: return null
        if (!opened.success) return opened
        val list = SettledWait(tree, clock).await(before, SettledWait.FIRST_CHANGE_MS)
        settleFrom(list)
        val options = elements().filter { it.ref !in known }
        val option = when (val match = TextTarget.find(EnvelopeCodec.field(raw, "value").orEmpty(), options)) {
            is TextMatch.One -> match.element
            is TextMatch.Several ->
                return ActionResult(false, "text_ambiguous", tool, detail = TextTarget.ambiguous(ResultWords.SEVERAL_OPTIONS, match.elements))
            TextMatch.None -> {
                if (options.isEmpty()) {
                    return ActionResult(false, "option_not_found", tool, detail = ResultWords.fieldsOf(ResultWords.NO_LIST))
                }
                send(null, raw, screen, whileConnected) { acted(tool) { sink.globalBack() } } ?: return null
                val shown = options.filter { it.interactive }.ifEmpty { options }.map { it.name }.filter { it.isNotBlank() }
                val more = if (shown.size > MAX_OPTIONS) " and ${shown.size - MAX_OPTIONS} more" else ""
                val seen = DataMark.wrap(shown.take(MAX_OPTIONS).joinToString(" | ") { it.take(MAX_OPTION_CHARS) } + more)
                return ActionResult(false, "option_not_found", tool, detail = ResultWords.fieldsWith("option_not_found", "The list showed: $seen"))
            }
        }
        val env = environment()
        val packageName = packageLookup(option.ref) ?: env.packageName
        val node = pressed(tool, option.ref, nodeLookup(option.ref))
        val action = PhoneAction(
            tool = tool,
            frameType = "mcp:execute-action",
            packageName = packageName,
            nodeLabel = option.name,
            node = node,
            ref = option.ref,
            params = mapOf("locked" to env.locked, "pairingLost" to env.pairingLost),
        )
        if (packageName == null) return ActionResult(false, "system_screen_not_in_front", tool)
        val labels = listOf(option.name, node?.text.orEmpty(), node?.contentDescription.orEmpty())
        val onScreen = if (supervisor.holdsForScreen(action)) EffectClassifier.systemScreen(packageName) else null
        val effect = onScreen ?: labels.map { EffectClassifier.of(it, node?.control, tool) }.firstOrNull { it != Effect.Ordinary }
        if (effect != null && !supervisor.bypassing) {
            return ActionResult(
                false, "option_needs_approval", tool,
                detail = ResultWords.fieldsWith("option_needs_approval", "The option's ref is ${option.ref}."),
            )
        }
        // As for the field in [run]: a system screen that is not the app in front is not touched.
        if (onScreen != null && packageName != env.packageName) return ActionResult(false, "system_screen_not_in_front", tool)
        var approved = false
        val allowed = whileConnected {
            val decision = supervisor.decide(action)
            approved = decision.approved
            if (decision.success) ok(tool) else ActionResult(false, decision.code, tool)
        } ?: return null
        if (!allowed.success) return allowed
        if (node == null) return ActionResult(false, "refStale", tool)
        if (effect != null) bypassed = Bypassed(packageName, effect)
        badge.setActing(runCatching { targetLookup(option.ref) }.getOrNull())
        return send(option.ref, raw, packageName.takeIf { approved && onScreen != null }, whileConnected) { acted(tool, status = "selected") { sink.click() } }
            ?.let { if (it.success) it.copy(detail = mapOf("selected" to DataMark.wrap(option.name))) else it }
    }

    /** [looked] is the node the call was decided on: the ref's, or the focused field's for a call with no ref. */
    private fun dispatch(tool: String, raw: String, looked: MaskNode?): ActionResult {
        val text = EnvelopeCodec.field(raw, "text") ?: ""
        return when (tool) {
            "click", "toggleCheckbox" -> acted(tool) { sink.click() }
            "doubleClick" -> acted(tool) { sink.doubleTap() }
            // A press at the point asked for, never the focused field, held for holdMs within a long press's range.
            "cdpClickAndHold" -> {
                val holdMs = (EnvelopeCodec.field(raw, "holdMs")?.toDoubleOrNull()?.toLong() ?: DEFAULT_HOLD_MS)
                    .coerceIn(MIN_HOLD_MS, MAX_HOLD_MS)
                coordinate(tool, raw, keyModifiers = true) {
                    sink.stroke(coordinateValue(raw, "x"), coordinateValue(raw, "y"), holdMs)
                }
            }
            "type", "clearInput", "cdpInsertText" -> writeText(tool, if (tool == "clearInput") "" else text, looked)
            "pressEnter" -> acted(tool) { sink.editorAction() }
            "focus" -> acted(tool) { sink.focus() }
            "selectTextRange" -> {
                val start = EnvelopeCodec.field(raw, "startOffset")?.toIntOrNull() ?: 0
                val end = EnvelopeCodec.field(raw, "endOffset")?.toIntOrNull() ?: 0
                acted(tool) { sink.setSelection(start, end) }
            }
            "scroll" -> {
                val forward = EnvelopeCodec.field(raw, "direction") != "up"
                val amount = scrollAmount(raw).coerceIn(0.0, MAX_SCROLL_PX.toDouble()).toInt()
                acted(tool, edgeStatus = edgeStatus(forward)) { sink.scrollBy(forward, amount) }
            }
            "back" -> acted(tool, status = "sent") { sink.globalBack() }
            "go_back" -> acted(tool, status = "navigated") { sink.globalBack() }
            "cdpClickAt" -> coordinate(tool, raw, keyModifiers = true) {
                sink.stroke(coordinateValue(raw, "x"), coordinateValue(raw, "y"), 50)
            }
            "cdpDoubleClickAt" -> coordinate(tool, raw, keyModifiers = false) {
                sink.doubleTapAt(coordinateValue(raw, "x"), coordinateValue(raw, "y"))
            }
            "cdpDrag" -> coordinate(tool, raw, keyModifiers = true) {
                sink.drag(coordinateValue(raw, "startX"), coordinateValue(raw, "startY"), coordinateValue(raw, "endX"), coordinateValue(raw, "endY"))
            }
            "cdpScrollAt" -> acted(tool) {
                sink.scrollAt(coordinateValue(raw, "x"), coordinateValue(raw, "y"), coordinateValue(raw, "deltaX"), coordinateValue(raw, "deltaY"))
            }
            "cdpDragVariableSpeed" -> {
                val steps = variableSteps(raw)
                val delay = number(raw, "maxDelayMs").toLong()
                if (steps > MAX_VARIABLE_STEPS || delay > 60_000L) {
                    return ActionResult(success = false, errorCode = "stroke_cap", tool = tool)
                }
                sink.armDrag(
                    coordinateValue(raw, "startX"),
                    coordinateValue(raw, "startY"),
                    coordinateValue(raw, "endX"),
                    coordinateValue(raw, "endY"),
                    steps,
                )
                acted(tool) { sink.continueStroke(steps) }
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
            // A long press is what opens a context menu on a phone.
            "rightClick" -> acted(tool) { sink.longClick() }
            "scrollToTop", "scrollToBottom" -> {
                val forward = tool == "scrollToBottom"
                acted(tool, edgeStatus = edgeStatus(forward)) { sink.scrollToEdge(forward) }
            }
            "scrollToElement" -> acted(tool) { sink.showOnScreen() }
            "navigate", "open_tab" -> launch(tool, raw)
            "switch_tab" -> {
                val tab = EnvelopeCodec.field(raw, "tabId")?.toIntOrNull()
                val pkg = tab?.let(windowPackage)
                    ?: return ActionResult(false, "tab_unavailable", tool)
                if (pkg == WindowFilter.OWN_PACKAGE) return ActionResult(false, "own_app", tool)
                AppAccess.answerTarget(pkg)?.let { code ->
                    AppAccess.noteRefusal(pkg, tool, code, "ordinary")
                    return ActionResult(false, code, tool)
                }
                acted(tool, status = tab.toString()) { sink.launch(pkg) }
            }
            "close_tab" -> acted(tool, status = "went home") { sink.home() }
            else -> ActionResult(success = false, errorCode = "not-ready", tool = tool, status = "not-ready")
        }
    }

    /**
     * A coordinate tool whose point, or a drag's start or end, lands in a window of an app that is not Auto: split
     * screen, a pop-up window or picture in picture. It is refused with that app's code, which is noted as any
     * refusal is, and it never stops the agent. Null when every point may be touched.
     */
    private fun pointRefusal(tool: String, raw: String, looked: MaskNode?): ActionResult? {
        val (pkg, code) = points(tool, raw).firstNotNullOfOrNull { (x, y) ->
            windowPackageAt(x, y)?.let { pkg -> AppAccess.answer(pkg)?.let { code -> pkg to code } }
        } ?: return null
        val effect = EffectClassifier.of(looked?.text?.ifBlank { looked.contentDescription }, looked?.control, tool)
        AppAccess.noteRefusal(pkg, tool, code, effect.name.lowercase())
        return ActionResult(false, code, tool)
    }

    /**
     * Whether a coordinate tool's point, or a drag's start or end, lands in a window of Android's permission screen or
     * package installer (EffectClassifier.systemScreen) that is not [active], the app the action is decided for. That
     * happens in split screen or a pop-up window. The approval sheet could not help: the approved run starts only while
     * the foreground is the gate's package (PhoneAccessibilityService's held run), so a sheet for a window that is not
     * in front could never run. The point is refused before decide instead, failing closed without asking the owner
     * for nothing. A cdpScrollAt is checked like a tap: its stroke starts at its point (review CR-01).
     */
    private fun systemScreenBehind(tool: String, raw: String, active: String?): Boolean =
        points(tool, raw).any { (x, y) ->
            val pkg = windowPackageAt(x, y)
            pkg != null && EffectClassifier.systemScreen(pkg) != null && pkg != active
        }

    /**
     * Whether the touch would reach a window the phone cannot read, at its start even after a brief wait, as a
     * dialog's is right after it opens. Such a window may be the permission screen, the package installer or an app
     * that is not Auto, so the touch is refused as system_screen_not_in_front, never let through as FSB's own app
     * (quick task 261216-pn4, re-review CR-01). A coordinate tool is checked at its points, whatever is in front.
     */
    private fun unreadablePoint(tool: String, raw: String): Boolean =
        // The start is waited for, since it takes the stroke; a drag's end is read once.
        points(tool, raw).withIndex().any { (index, point) -> unreadableAt(point.first, point.second, index == 0) }

    /**
     * As [unreadablePoint], for any other touch (SafetySupervisor.touchesScreen) with no ref of its own, which is checked
     * against the app in front. Leaving, reading and a list's scroll are never refused here; a scroll's swipe meets the
     * gesture sink's backstop.
     */
    private fun unreadableFront(tool: String, raw: String, action: PhoneAction, env: ActionEnvironment): Boolean =
        points(tool, raw).isEmpty() && env.unreadable && action.packageName == null && supervisor.touchesScreen(action)

    /** The screen points a coordinate tool touches: its point, or a drag's start and end. None for any other tool. */
    private fun points(tool: String, raw: String): List<Pair<Int, Int>> = when (tool) {
        "cdpClickAt", "cdpDoubleClickAt", "cdpClickAndHold", "cdpScrollAt" ->
            listOf(coordinateValue(raw, "x") to coordinateValue(raw, "y"))
        "cdpDrag", "cdpDragVariableSpeed" -> listOf(
            coordinateValue(raw, "startX") to coordinateValue(raw, "startY"),
            coordinateValue(raw, "endX") to coordinateValue(raw, "endY"),
        )
        else -> emptyList()
    }

    /**
     * Why a call names no element the phone can act on, or null when it names one or needs none (quick task
     * 261221-6gm). The server turns an `eN` selector into a ref, so a selector that is left is a CSS one, which a
     * phone app has nothing to match. A click by text comes here with its ref ([TextTarget.resolve]); one that does
     * not was asked on a screen that could not be read. `refStale` is kept for a ref that is gone.
     */
    private fun targetRefusal(tool: String, ref: String?, raw: String): String? = when {
        tool == "dragdrop" -> notARef(EnvelopeCodec.field(raw, "sourceRef")) ?: notARef(EnvelopeCodec.field(raw, "targetRef"))
        !ref.isNullOrBlank() -> if (needsRef(tool)) notARef(ref) else null
        !EnvelopeCodec.field(raw, "selector").isNullOrBlank() -> "selector_not_ref"
        !needsRef(tool) -> null
        tool == "click" && !EnvelopeCodec.field(raw, "text").isNullOrBlank() -> "text_not_found"
        else -> "invalid_arguments"
    }

    private fun notARef(value: String?): String? = when {
        value.isNullOrBlank() -> "invalid_arguments"
        !REF.matches(value) -> "selector_not_ref"
        else -> null
    }

    /**
     * Arguments the phone cannot act on, refused before anything else so they never count as a stuck repeat:
     * a scroll that is not up or down, or by a negative or unreadable amount; a variable-speed drag of fewer
     * than two steps, which would be a tap; and select_option with no value to choose.
     */
    private fun invalidArguments(tool: String, raw: String): Boolean = when (tool) {
        "scroll" -> EnvelopeCodec.field(raw, "direction").let { it != null && it != "up" && it != "down" } ||
            scrollAmount(raw) < 0.0
        "cdpDragVariableSpeed" -> variableSteps(raw) < 2
        "selectOption" -> EnvelopeCodec.field(raw, "value").isNullOrBlank()
        else -> false
    }

    /** The scroll amount in pixels: 0 when none was given (one page), -1 when it cannot be read. */
    private fun scrollAmount(raw: String): Double =
        EnvelopeCodec.field(raw, "amount")?.let { it.toDoubleOrNull() ?: -1.0 } ?: 0.0

    private fun variableSteps(raw: String): Int =
        EnvelopeCodec.field(raw, "steps")?.toDoubleOrNull()?.toInt() ?: DEFAULT_VARIABLE_STEPS

    /**
     * The text is remembered as a secret only when it goes into a password or one-time-code field. A field the ref
     * names but the phone can no longer read is judged by the focused one, where the keyboard would put the text.
     */
    private fun writeText(tool: String, text: String, looked: MaskNode?): ActionResult {
        val field = looked ?: focusedNode()
        if (field != null && PasswordMask.secretField(field)) secrets.remember(text)
        if (sink.setText(text)) return ok(tool)
        if (sdk >= 33) return acted(tool) { sink.imeCommit(text) }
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

    private fun web(url: String): Boolean = url.startsWith("http://") || url.startsWith("https://")

    /** The app an address opens by its package, or null for a web address. */
    private fun appOf(url: String): String? =
        if (web(url)) null else url.removePrefix("app://").substringBefore("/").ifBlank { null }

    /**
     * What opening an address does that the owner is asked about, or null. Opening Android's permission screen or package
     * installer touches nothing there, and a tap inside it asks the owner, so the word "install" in its name asks nothing.
     */
    private fun addressEffect(tool: String, url: String): Effect? =
        EffectClassifier.classify(url, tool).takeIf { it != Effect.Ordinary && EffectClassifier.systemScreen(appOf(url)) == null }

    private fun launch(tool: String, raw: String): ActionResult {
        val url = EnvelopeCodec.field(raw, "url") ?: ""
        val http = web(url)
        val packageName = appOf(url)
        val effect = EffectClassifier.classify(url, tool)
        // The agent may leave FSB's app and never opens it: the settings tool is its way to FSB's settings.
        if (packageName == WindowFilter.OWN_PACKAGE) return ActionResult(success = false, errorCode = "own_app", tool = tool)
        if (packageName != null) {
            if (!installed(packageName)) return ActionResult(success = false, errorCode = "not-ready", tool = tool)
            AppAccess.answerTarget(packageName)?.let { code ->
                AppAccess.noteRefusal(packageName, tool, code, effect.name.lowercase())
                return ActionResult(success = false, errorCode = code, tool = tool)
            }
        }
        // A web address is checked against the app that would open it, or every candidate when the system would ask.
        if (http) {
            AppAccess.refusingHandler(urlHandlers(url))?.let { (pkg, code) ->
                AppAccess.noteRefusal(pkg, tool, code, effect.name.lowercase())
                return ActionResult(success = false, errorCode = code, tool = tool)
            }
        }
        if (addressEffect(tool, url) != null) {
            // The owner's yes is for this address, and once. The sheet names it, since nothing on the screen does.
            if (supervisor.bypassing) {
                bypassed = Bypassed(packageName, effect)
            } else if (!supervisor.gate.consumeApproval(tool, packageName, url)) {
                supervisor.gate.open(tool, packageName, ref = url, details = if (http) shownAddress(url) else null, effect = effect)
                return ActionResult(success = false, errorCode = "confirmation_pending", tool = tool)
            }
        }
        if (http) sink.openUrl(url, webTabs.idFor(EnvelopeCodec.field(raw, "agentId"), fresh = tool == "open_tab")) else if (packageName != null) sink.launch(packageName) else {
            return ActionResult(success = false, errorCode = "not-ready", tool = tool)
        }
        if (!sink.performed()) return ActionResult(success = false, errorCode = "not-ready", tool = tool)
        return ok(tool)
    }

    private fun acted(tool: String, status: String = "ok", edgeStatus: String? = null, block: () -> Unit): ActionResult {
        block()
        return outcome(tool, status, edgeStatus)
    }

    /**
     * What the sink did, as a result. A list already at its end is a scroll that had nothing to do, which the
     * browser reports as done. A gesture the platform never confirmed may have run, so it gets its own code
     * and words, and the agent reads the screen before sending it again. One a session does not send was not sent, and
     * neither was a drag given a point on an edge that is the system's.
     */
    private fun outcome(tool: String, status: String = "ok", edgeStatus: String? = null): ActionResult {
        if (sink.performed()) return ok(tool, status = sink.note() ?: status)
        if (edgeStatus != null && sink.atEdge()) return ok(tool, status = edgeStatus)
        sink.outside()?.let { clear ->
            val range = "The range that is clear is x ${clear.left} to ${clear.right} and y ${clear.top} to ${clear.bottom}."
            return ActionResult(false, "edge_gesture", tool, detail = ResultWords.fieldsWith("edge_gesture", range))
        }
        if (sink.unconfirmed()) return ActionResult(success = false, errorCode = ResultWords.GESTURE_UNCONFIRMED, tool = tool)
        if (sink.blocked()) return ActionResult(success = false, errorCode = "gesture_blocked", tool = tool)
        return ActionResult(success = false, errorCode = "not-ready", tool = tool)
    }

    private fun edgeStatus(forward: Boolean): String = if (forward) AT_BOTTOM else AT_TOP

    private fun coordinate(tool: String, raw: String, keyModifiers: Boolean, action: () -> Unit): ActionResult {
        val dropped = if (keyModifiers) {
            flag(raw, "ctrlKey") || flag(raw, "shiftKey") || flag(raw, "altKey")
        } else {
            flag(raw, "ctrl") || flag(raw, "shift") || flag(raw, "alt")
        }
        if (dropped) return ActionResult(success = false, errorCode = "dropped_modifier", tool = tool)
        action()
        return outcome(tool)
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
            "rightClick",
            "selectOption",
        )
        private val REF = Regex("e\\d+")
        private const val MAX_OPTIONS = 20
        private const val MAX_OPTION_CHARS = 60
        private const val MAX_SCROLL_PX = 10_000
        // upstream's drag_variable_speed default
        private const val DEFAULT_VARIABLE_STEPS = 20
        // A long press on a phone. The browser's 5 s default would start drag modes on a phone, so a call
        // without holdMs gets one second, and any holdMs is kept within a long press and ten seconds.
        private const val DEFAULT_HOLD_MS = 1_000L
        private const val MIN_HOLD_MS = 600L
        internal const val MAX_HOLD_MS = 10_000L
        // The most slices a variable-speed drag may take, as the sink also refuses more.
        internal const val MAX_VARIABLE_STEPS = 20
        // How long the reading of the screen and the first look at what is pressed may take for a second look. Both take
        // seconds on a page of many thousand rows, and another look there would bring the answer past the server's wait.
        private const val LOOK_AGAIN_MS = 3_000L
        // From one look to the next, about two frames of the app: by then it has listed what it had not yet.
        private const val LOOKS_APART_MS = 35L
        // How often an approved press looks whether what the owner approved is back.
        private const val BACK_STEP_MS = 100L
        // How much of an address the approval sheet shows.
        private const val MAX_HOST_CHARS = 60
        private const val MAX_ADDRESS_CHARS = 100

        /**
         * A web address as the approval sheet shows it: the site and the path, without what a query or a fragment may
         * hold. What stands before an @ is not the site, and a browser reads a backslash as a slash. Of a long site name
         * the end says whose it is, so that end is what is kept.
         */
        internal fun shownAddress(url: String): String {
            val plain = url.filterNot { it.isISOControl() || it.category == CharCategory.FORMAT }.replace('\\', '/')
            val address = plain.substringAfter("://").trimStart('/').substringBefore('?').substringBefore('#')
            val host = address.substringBefore('/').substringAfterLast('@')
            val site = if (host.length > MAX_HOST_CHARS) "\u2026" + host.takeLast(MAX_HOST_CHARS) else host
            val shown = site + address.substring(address.substringBefore('/').length)
            return if (shown.length > MAX_ADDRESS_CHARS) shown.take(MAX_ADDRESS_CHARS) + "\u2026" else shown
        }

        const val AT_TOP = "already at the top"
        const val AT_BOTTOM = "already at the bottom"

        /**
         * How long the pill's drag window may hold up a gesture before it is sent: OverlayBadge's INPUT_WAIT_MS,
         * which is private to that file. A test reads it there.
         */
        internal const val BADGE_INPUT_WAIT_MS = 150L

        /**
         * How long one read of the windows may wait for a window with no tree yet: the service's ROOTLESS_RETRIES
         * times ROOTLESS_WAIT_MS, which are private to PhoneAccessibilityService.kt. A test reads them there.
         */
        internal const val WINDOW_READ_WAIT_MS = 300L

        /**
         * The reads one approved call may wait in (quick task 261216-pn4, re-review CR-01, round 3 IN-02): the app in
         * front, in [environment], for a press once before the screen is read and once as it is decided; a coordinate
         * tool's point or a drag's start, before the call is decided; and the window under a drag's start, in the sink's
         * first check. Nothing else waits for a window: the reads before the gesture use [treeNow], a drag's end, a tap in
         * the sink and the check just before the send read once, and a window unreadable there is refused. Each counts once
         * a call, not once a gesture. A wait ends as soon as its window can be read, and a window still unreadable after it
         * refuses the touch, which ends the call's gestures.
         */
        internal const val WINDOW_READS = 3

        /**
         * The longest one call may run on the phone, from the reads that decide it to its result and before the
         * settle wait, for the check before an approved held action starts ([HeldStart], review A-WR-02).
         *
         * A length the caller chooses counts at its cap: a click-and-hold at [MAX_HOLD_MS], a variable-speed drag at
         * [MAX_VARIABLE_STEPS] slices. A scroll counts every swipe it may take. A scroll to an edge counts its own time
         * limit and the step it may be in when that runs out. A right click counts the longest long press. A
         * select_option is two touches with a settle wait between them, and reads the windows three times more.
         * Every other call is at most one drag, the longest of the single gestures. Each gesture may first wait
         * [BADGE_INPUT_WAIT_MS] for the pill to stand aside. The waits for an unreadable window count [WINDOW_READS]
         * times. A gesture whose result never comes is waited for GESTURE_GRACE_MS past its length and ends the call,
         * so that grace counts once.
         */
        fun longestRunMs(raw: String): Long {
            val aside = BADGE_INPUT_WAIT_MS
            // A drag is its move, then a still tail that keeps the list from flinging on.
            val drag = PlatformGestureSink.DRAG_MS + aside + PlatformGestureSink.HOLD_MS + aside
            val run = when (EnvelopeCodec.field(raw, "tool")) {
                "cdpClickAndHold" -> MAX_HOLD_MS + aside
                "cdpDragVariableSpeed" ->
                    MAX_VARIABLE_STEPS * PlatformGestureSink.STEP_MS + aside + PlatformGestureSink.HOLD_MS + aside
                "scroll" -> ScrollPaths.MAX_SWIPES * drag
                "scrollToTop", "scrollToBottom" ->
                    PlatformGestureSink.EDGE_MAX_MS + drag + PlatformGestureSink.EDGE_PAUSE_MS
                "rightClick" -> PlatformGestureSink.MAX_LONG_PRESS_MS + aside
                "selectOption" -> 2 * drag + SettledWait.MAX_MS + WINDOW_READS * WINDOW_READ_WAIT_MS
                else -> drag
            }
            return run + WINDOW_READS * WINDOW_READ_WAIT_MS + PlatformGestureSink.GESTURE_GRACE_MS
        }
    }
}

data class ActionResult(
    val success: Boolean,
    val errorCode: String? = null,
    val tool: String = "",
    val status: String? = null,
    val hadEffect: Boolean = false,
    val changeReport: Map<String, Any?>? = null,
    /** What this answer says beyond its code and status, such as the safe range or the options seen. */
    val detail: Map<String, Any?> = emptyMap(),
    /** Set when Bypass permissions let the action through unasked. For the audit row only: the agent is not told. */
    val bypassed: Bypassed? = null,
)

/** What the owner would have been asked about: the app, none for a web address, and the kind of effect. */
data class Bypassed(val packageName: String?, val effect: Effect)
