package com.fullselfbrowsing.phone.safety

class SafetySupervisor(
    val gate: ConfirmationGate = ConfirmationGate(),
    val latch: PauseLatch = PauseLatch(),
    /** The app's access answer: app_off, app_ask, or null for Auto. Any code is a plain refusal; none stops the agent. */
    private val access: (String) -> String? = AppAccess::answer,
    /** Every access refusal: package, tool, code and effect kind. An app_ask queues a request. */
    private val onRefusal: (String, String, String, String) -> Unit = AppAccess::noteRefusal,
    /** Bypass permissions, read at each use: whether the owner lets the agent act without asking (quick task 261228-03e). */
    private val bypass: () -> Boolean = { false },
) {
    @Volatile var selfDisabled: Boolean = false
    @Volatile var onInjectionBlocked: () -> Unit = {}

    /** Whether nothing waits for the owner now. The approvals outside [decide] ask this: a web address, an option, a card. */
    val bypassing: Boolean get() = bypass()

    /**
     * What the check of some text ([InjectionHook]) refuses a call with, or null when it is clear. Only a clear attack
     * stops the agent. Text that may be meant for it, "Install updates automatically" say, is kept from it, and the
     * agent stays on (quick task 261224-2y0).
     */
    fun textRefusal(result: HookResult): String? = when (result) {
        HookResult.Clear -> null
        HookResult.Unsure -> UNSURE
        HookResult.Flag -> {
            val notify = synchronized(this) {
                if (selfDisabled) false else {
                    selfDisabled = true
                    true
                }
            }
            if (notify) onInjectionBlocked()
            "screen_injection"
        }
    }

    fun decide(action: PhoneAction, sink: () -> Unit = {}): Decision {
        val ignoredConfirmed = action.params["confirmed"]
        if (ignoredConfirmed != null) {
            // A model-set confirmed field is not an approval.
        }
        if (action.tool in ABSENT_TOOLS) return Decision.refuse("tool_absent")
        // The two tools whose prompts keep the gate's own 40 s window come as frames of their own, and their
        // controllers time those prompts. As an execute-action verb, which the server waits only 30 s for, one would
        // get that window with no timer to close it first. The phone runs no such verb, so it is refused before any
        // prompt opens, as the executor would refuse it after one (review A-IN-07).
        if (action.frameType == "mcp:execute-action" && action.tool in ConfirmationGate.OWN_DEADLINE_TOOLS) {
            return Decision.refuse("not-ready")
        }
        if (selfDisabled) return Decision.refuse("self_disabled")
        val phrase = listOfNotNull(action.nodeLabel, action.params["text"] as? String).joinToString(" ")
        textRefusal(InjectionHook.classify(phrase))?.let { return Decision.refuse(it) }
        if (latch.paused && isMutating(action.tool)) return Decision.refuse("paused")
        if (gate.refresh() && isMutating(action.tool)) return Decision.refuse("confirmation_pending")
        if (gate.matches(action.tool, action.packageName, action.ref)) {
            // A lock refuses the call and stops nothing: the owner unlocks the phone and the agent goes on (quick task
            // 261223-30e). The approval was for the screen before the lock, so it goes.
            if (action.params["locked"] == true) {
                gate.clearApproval()
                return Decision.refuse("locked")
            }
            if (action.params["pairingLost"] == true) {
                gate.clearApproval()
                selfDisabled = true
                return Decision.refuse("pairing_lost")
            }
            val approvedPackage = action.packageName
            val approvedCode = approvedPackage?.let(access)
            if (approvedPackage != null && approvedCode != null && !leaves(action)) {
                gate.clearApproval()
                onRefusal(approvedPackage, action.tool, approvedCode, effectName(action))
                return Decision.refuse(approvedCode)
            }
            val approvedNode = action.node
            if (approvedNode != null && isFill(action.tool) && PasswordMask.matchesOtp(approvedNode)) {
                gate.clearApproval()
                return Decision.refuse("otp_refused")
            }
            if (!stands(action)) {
                gate.clearApproval()
                return Decision.refuse("confirmation_target_changed")
            }
            gate.consumeApproval(action.tool, action.packageName, action.ref)
            if (isMutating(action.tool)) sink()
            return Decision.approved()
        }
        val packageName = action.packageName
        val code = packageName?.let(access)
        if (action.params["advancedProtection"] == true) {
            selfDisabled = true
            return Decision.refuse("advanced_protection")
        }
        if (action.params["locked"] == true) return Decision.refuse("locked")
        if (action.params["pairingLost"] == true) {
            selfDisabled = true
            return Decision.refuse("pairing_lost")
        }
        // Off and Ask are plain refusals, as a lock is: checked after the stop codes, and they never stop the agent.
        if (packageName != null && code != null && !leaves(action)) {
            onRefusal(packageName, action.tool, code, effectName(action))
            return Decision.refuse(code)
        }
        val node = action.node
        if (node != null && isFill(action.tool) && PasswordMask.matchesOtp(node)) {
            return Decision.refuse("otp_refused")
        }
        val effect = effectOf(action)
        if (effect != Effect.Ordinary) {
            // Bypass permissions skips the question and nothing else: every refusal above has had its turn.
            if (bypassing) {
                if (isMutating(action.tool)) sink()
                return Decision.bypassed(effect)
            }
            // The package installer's buttons also update and uninstall, so its own sheet names all three.
            val screenInstall = action.effect == null && effect == Effect.Install && screenEffect(action) == Effect.Install
            val description = action.confirmationDetails ?: when (effect) {
                Effect.Send -> "Send this message?"
                Effect.Purchase -> "Approve this purchase?"
                Effect.Delete -> "Approve this deletion?"
                Effect.AccountChange -> "Allow this account change?"
                Effect.Install -> if (screenInstall) "Allow this install, update or uninstall?" else "Allow this installation?"
                Effect.PermissionGrant -> "Allow this permission change?"
                else -> "Review the requested action on your phone."
            }
            val words = EffectClassifier.words(action.nodeLabel, action.node?.control, action.tool)
            gate.open(action.tool, action.packageName, action.ref, description, effect, words)
            return Decision.refuse("confirmation_pending")
        }
        if (isMutating(action.tool)) sink()
        return Decision.allow()
    }

    /**
     * Whether the owner's yes is for [action] as it is now: the same call in the same app and, for a press, the same kind
     * of thing by the same words. A menu that closed, a list that moved or a button that says something else by now would
     * get a yes the owner gave to what was there before.
     */
    fun stands(action: PhoneAction): Boolean {
        if (!gate.matches(action.tool, action.packageName, action.ref)) return false
        val approved = gate.approvedEffect
        if (action.tool !in EffectClassifier.PRESSES || approved == null) return true
        return approved == effectOf(action) &&
            gate.approvedWords?.let { EffectClassifier.says(it, action.nodeLabel, action.node?.control, action.tool) } != false
    }

    fun exposesConfirmedParameter(): Boolean = false

    /**
     * Whether [action] would wait for the owner's approval because it touches one of Android's two system screens
     * (screenEffect). The bridge and the executor refuse such an action on a screen that is not the app in front
     * before decide, as system_screen_not_in_front, since its sheet could never run (review WR-01).
     */
    fun holdsForScreen(action: PhoneAction): Boolean = screenEffect(action) != null

    /**
     * Whether [action] could press what a screen shows: every condition screenEffect holds an action on, whatever its
     * app. The executor refuses such an action decided for an app in front that cannot be read (quick task
     * 261216-pn4, re-review CR-01).
     */
    fun touchesScreen(action: PhoneAction): Boolean =
        action.frameType == "mcp:execute-action" && isMutating(action.tool) &&
            action.tool !in AppAccess.LEAVE_TOOLS && !leavingKey(action) &&
            action.tool !in SCREEN_QUIET && action.tool !in SCREEN_SCROLLS

    private fun isFill(tool: String): Boolean = tool in FILLS

    private fun isMutating(tool: String): Boolean = tool !in READS

    /** A tool that leaves the app in front without touching it. Its target is checked where it is opened. */
    private fun leaves(action: PhoneAction): Boolean = action.tool in AppAccess.LEAVE_TOOLS && action.ref.isNullOrBlank()

    /**
     * The effect of an agent's touch in one of Android's two system screens (EffectClassifier.systemScreen), used
     * ahead of the label because their buttons do not all name what they grant. Null unless [touchesScreen] answers
     * true, which needs every condition here:
     * - the frame is mcp:execute-action. Only an executed action has a held run the owner's approval releases; a
     *   vault_fill from VaultController, Perception's screenshot and guardRead's reads carry other frame types and
     *   have no held run behind them, so none of them opens a sheet here;
     * - the tool is mutating. A read only looks at the screen;
     * - the tool does not leave the screen. The leave tools (AppAccess.LEAVE_TOOLS) touch nothing there whatever their
     *   ref, and nor does a key press of Back, Home or Recents. The agent must always be able to leave. A key that can
     *   press a control (Enter, Space, the centre of the direction pad or any other) is held, and so is a tool the
     *   phone does not know, failing closed (review IN-04);
     * - the tool is not in SCREEN_QUIET, which never sends a touch, and not a list scroll (SCREEN_SCROLLS), whose
     *   only touch the gesture sink refuses on a screen the owner did not approve. A coordinate scroll (cdpScrollAt)
     *   is a stroke that starts where the agent chooses, and a short one inside a button presses it, so it is held
     *   like a tap (review CR-01).
     */
    private fun screenEffect(action: PhoneAction): Effect? =
        if (touchesScreen(action)) EffectClassifier.systemScreen(action.packageName) else null

    /** A key press that only leaves the screen: Back, Home or Recents, by the names PlatformGestureSink.key sends. */
    private fun leavingKey(action: PhoneAction): Boolean =
        action.tool == "keyPress" && (action.params["key"] as? String)?.lowercase() in LEAVE_KEYS

    /** What [action] does: as its own frame says, by the system screen it touches, or by the words on what it presses. */
    private fun effectOf(action: PhoneAction): Effect =
        action.effect ?: screenEffect(action) ?: EffectClassifier.of(action.nodeLabel, action.node?.control, action.tool)

    /** Only the kind of effect, never the label it was read from. */
    private fun effectName(action: PhoneAction): String =
        if (!isMutating(action.tool)) "read" else effectOf(action).name.lowercase()

    companion object {
        /** The code for text the check is unsure about. The call is refused and the agent stays on. */
        const val UNSURE = "screen_unsure"

        /** Whether an action only leaves the screen in front: a leave tool with no ref, or the Back, Home or Recents key. */
        fun leavesScreen(tool: String?, key: String?, ref: String?): Boolean =
            tool in AppAccess.LEAVE_TOOLS && ref.isNullOrBlank() || tool == "keyPress" && key?.lowercase() in LEAVE_KEYS

        /**
         * The tools that never send a touch to what a system screen shows, so screenEffect does not hold them: a
         * screenshot, and the node actions focus, set selection and show on screen.
         */
        private val SCREEN_QUIET = setOf(
            "capture_screenshot",
            "focus",
            "selectTextRange",
            "scrollToElement",
        )

        /**
         * The list scrolls, which screenEffect does not hold either. Each runs its list's own scroll action, which is
         * not a touch. Its swipe fallback is one, and the gesture sink's backstop (ShownWindows.touchRefused) refuses
         * it on every system-screen window the owner did not approve, so a scroll there moves a list or does nothing,
         * and never presses a button (review CR-01).
         */
        private val SCREEN_SCROLLS = setOf("scroll", "scrollToTop", "scrollToBottom")

        /** The key names PlatformGestureSink.key turns into the Back, Home and Recents global actions. */
        private val LEAVE_KEYS = setOf("back", "keycode_back", "home", "keycode_home", "recents", "keycode_app_switch")
        val ABSENT_TOOLS = setOf(
            "hover",
            "drop_file",
            "upload_file",
            "execute_js",
            "set_attribute",
            "fill_sheet",
            "read_sheet",
            "search",
            "go_forward",
            "refresh",
            "run_task",
            "stop_task",
            "get_task_status",
        )
        private val FILLS = setOf(
            "type_text",
            "insert_text",
            "ime_commit",
            "type",
            "cdpInsertText",
        )
        private val READS = setOf(
            "get_page_snapshot",
            "read_page",
            "get_text",
            "get_attribute",
            "getText",
            "getAttribute",
            "get_dom_snapshot",
            "list_tabs",
        )
    }
}

class PhoneAction(
    val tool: String,
    val frameType: String = "",
    val params: Map<String, Any?> = emptyMap(),
    val packageName: String? = null,
    val nodeLabel: String? = null,
    val node: MaskNode? = null,
    val ref: String? = null,
    val effect: Effect? = null,
    val confirmationDetails: String? = null,
)

/**
 * [approved] is true only when this decision consumed the owner's approval for the action (ConfirmationGate.matches), or
 * when Bypass permissions stood in for it, so the executor can let that one dispatch touch the system screen it was
 * approved for (review CR-02 of quick task 261216-pn4). [bypassed] is the effect the owner would then have been asked
 * about, for the audit row. It is null for every other decision.
 */
class Decision(val code: String, val success: Boolean, val approved: Boolean = false, val bypassed: Effect? = null) {
    companion object {
        fun allow() = Decision("allow", true)
        /** An action the owner approved on the phone, let through once. */
        fun approved() = Decision("allow", true, approved = true)
        /** An action with [effect] that Bypass permissions let through unasked. */
        fun bypassed(effect: Effect) = Decision("allow", true, approved = true, bypassed = effect)
        fun refuse(code: String) = Decision(code, false)
    }
}
