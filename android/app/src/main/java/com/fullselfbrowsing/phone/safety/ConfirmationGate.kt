package com.fullselfbrowsing.phone.safety

class ConfirmationGate(
    private val now: () -> Long = { System.currentTimeMillis() },
) {
    @Volatile var promptId: String? = null
        private set
    var pendingTool: String? = null
        private set
    var pendingPackage: String? = null
        private set
    var pendingDetails: String? = null
        private set
    /** The effect kind of the action waiting for the owner, for the audit row of its answer. */
    var pendingEffect: Effect? = null
        private set
    private var pendingRef: String? = null
    private var pendingWords: String? = null
    private var approvedTool: String? = null
    private var approvedPackage: String? = null
    private var approvedRef: String? = null
    /** The effect of the action the owner approved, until that approval is used or cleared. */
    var approvedEffect: Effect? = null
        private set
    /** The words that action was asked about ([EffectClassifier.words]). They are only compared, and never kept or logged. */
    var approvedWords: String? = null
        private set
    private var openedAt: Long = 0L
    /** How long the open prompt waits, captured when it opened, so a Save while it is open does not move it. */
    private var windowMs: Long = TIMEOUT_MS
    var onResolved: ((Boolean) -> Unit)? = null

    /**
     * The owner's approval timeout from Settings, read once when a prompt opens and clamped to at most
     * [TIMEOUT_MS]. It applies to every prompt but a card payment's and a capability's, which keep [OWN_DEADLINE_MS].
     */
    var timeoutMs: () -> Long = { TIMEOUT_MS }

    /**
     * How the last prompt closed, for its audit row (review IN-04): [APPROVED], [DECLINED] when the owner said no,
     * [TIMEOUT] when no one answered in time, or [CANCELLED] when the phone closed it, as a dropped socket does. Set
     * before [onResolved] runs, so that callback reads the word of the prompt it answers.
     */
    @Volatile var closedAs: String = DECLINED
        private set

    val isPending: Boolean
        get() = pendingTool != null && now() - openedAt < windowMs

    fun refresh(): Boolean {
        if (pendingTool == null) return false
        if (now() - openedAt < windowMs) return true
        clearPending()
        clearApproval()
        closedAs = TIMEOUT
        onResolved?.invoke(false)
        return false
    }

    fun open(
        tool: String,
        packageName: String? = null,
        ref: String? = null,
        details: String? = null,
        effect: Effect? = null,
        words: String? = null,
    ) {
        pendingTool = tool
        pendingPackage = packageName
        pendingRef = ref
        pendingDetails = details
        pendingEffect = effect
        pendingWords = words
        clearApproval()
        // Card payments and capabilities keep 40 s. Their controllers' own timers fire first:
        // VaultController.FILL_TIMEOUT_MS (40 s, counted from before the prompt opens) and
        // CapabilityController.APPROVAL_MS (35 s). So an unanswered card approval still ends as vault_timed_out, under
        // the server's 42 s and 40 s waits. Every other prompt uses the owner's Settings choice, which stays under the
        // server's 30 s wait for a held phone action.
        windowMs = if (tool in OWN_DEADLINE_TOOLS) {
            OWN_DEADLINE_MS
        } else {
            runCatching { timeoutMs() }.getOrDefault(TIMEOUT_MS).coerceIn(1_000L, TIMEOUT_MS)
        }
        openedAt = now()
        promptId = java.util.UUID.randomUUID().toString()
    }

    /** How long the open prompt has left, or 0 with nothing pending. */
    fun remainingMs(): Long {
        if (pendingTool == null) return 0L
        return (windowMs - (now() - openedAt)).coerceAtLeast(0L)
    }

    /**
     * The owner's answer. One that comes after the prompt's window, captured when it opened, closes the prompt as
     * [TIMEOUT] and approves nothing.
     */
    fun resolve(confirm: Boolean) = close(confirm, null)

    /** Closes the prompt unanswered because no one answered before a caller's own deadline. */
    fun timeOut() = close(false, TIMEOUT)

    /** Closes the prompt unanswered because the phone ended it, as on a dropped socket: not the owner's no. */
    fun cancel() = close(false, CANCELLED)

    private fun close(confirm: Boolean, reason: String?) {
        val tool = pendingTool
        val pkg = pendingPackage
        val ref = pendingRef
        val effect = pendingEffect
        val words = pendingWords
        val open = tool != null && now() - openedAt < windowMs
        closedAs = reason ?: when {
            tool == null -> CANCELLED
            !open -> TIMEOUT
            confirm -> APPROVED
            else -> DECLINED
        }
        clearPending()
        if (confirm && open) {
            approvedTool = tool
            approvedPackage = pkg
            approvedRef = ref
            approvedEffect = effect
            approvedWords = words
        } else {
            clearApproval()
        }
        onResolved?.invoke(confirm && approvedTool != null)
    }

    fun resolvePrompt(id: String, confirm: Boolean) {
        if (promptId == id) resolve(confirm)
    }

    fun matches(tool: String, packageName: String? = null, ref: String? = null): Boolean {
        val approved = approvedTool ?: return false
        if (approved != tool) return false
        val expectedPackage = approvedPackage
        if (expectedPackage != null && expectedPackage != packageName) return false
        val expectedRef = approvedRef
        if (expectedRef != null && expectedRef != ref) return false
        return true
    }

    fun consumeApproval(tool: String, packageName: String? = null, ref: String? = null): Boolean {
        if (!matches(tool, packageName, ref)) return false
        clearApproval()
        return true
    }

    fun clearApproval() {
        approvedTool = null
        approvedPackage = null
        approvedRef = null
        approvedEffect = null
        approvedWords = null
    }

    fun back() {
        resolve(false)
    }

    private fun clearPending() {
        promptId = null
        pendingTool = null
        pendingPackage = null
        pendingRef = null
        pendingDetails = null
        pendingEffect = null
        pendingWords = null
    }

    companion object {
        /**
         * The longest an ordinary prompt waits, and its default: 20 s plus the 5.5 s an approved action may still
         * need stays under the server's 30 s wait in mcp/src/tools/manual.ts.
         */
        const val TIMEOUT_MS = 20_000L
        /** The fixed window of a card payment's or a capability's prompt, which their own shorter timers close first. */
        const val OWN_DEADLINE_MS = 40_000L
        /**
         * The prompts that keep [OWN_DEADLINE_MS]. Only their controllers open them: SafetySupervisor refuses an
         * execute-action frame that names one, which no controller times (review A-IN-07).
         */
        internal val OWN_DEADLINE_TOOLS = setOf("use_payment_method", "invoke_capability")
        const val APPROVED = "approved"
        const val DECLINED = "declined"
        const val TIMEOUT = "timeout"
        const val CANCELLED = "cancelled"
        val process = ConfirmationGate()
    }
}
