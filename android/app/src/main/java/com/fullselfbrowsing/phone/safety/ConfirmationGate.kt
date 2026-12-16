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
    private var approvedTool: String? = null
    private var approvedPackage: String? = null
    private var approvedRef: String? = null
    private var openedAt: Long = 0L
    var onResolved: ((Boolean) -> Unit)? = null

    val isPending: Boolean
        get() = pendingTool != null && now() - openedAt < TIMEOUT_MS

    fun refresh(): Boolean {
        if (pendingTool == null) return false
        if (now() - openedAt < TIMEOUT_MS) return true
        clearPending()
        approvedTool = null
        approvedPackage = null
        approvedRef = null
        onResolved?.invoke(false)
        return false
    }

    fun open(tool: String, packageName: String? = null, ref: String? = null, details: String? = null, effect: Effect? = null) {
        pendingTool = tool
        pendingPackage = packageName
        pendingRef = ref
        pendingDetails = details
        pendingEffect = effect
        approvedTool = null
        approvedPackage = null
        approvedRef = null
        openedAt = now()
        promptId = java.util.UUID.randomUUID().toString()
    }

    fun resolve(confirm: Boolean) {
        val tool = pendingTool
        val pkg = pendingPackage
        val ref = pendingRef
        val open = tool != null && now() - openedAt < TIMEOUT_MS
        clearPending()
        if (confirm && open) {
            approvedTool = tool
            approvedPackage = pkg
            approvedRef = ref
        } else {
            approvedTool = null
            approvedPackage = null
            approvedRef = null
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
        approvedTool = null
        approvedPackage = null
        approvedRef = null
        return true
    }

    fun clearApproval() {
        approvedTool = null
        approvedPackage = null
        approvedRef = null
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
    }

    companion object {
        const val TIMEOUT_MS = 60_000L
        val process = ConfirmationGate()
    }
}
