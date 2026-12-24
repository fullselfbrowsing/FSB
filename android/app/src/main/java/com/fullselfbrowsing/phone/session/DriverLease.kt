package com.fullselfbrowsing.phone.session

/**
 * One agent drives the phone at a time (quick task 261221-5vr). A call that acts takes the lease for its agent, and
 * while it is held every other agent's calls are refused as `phone_in_use`, so two agents never work one screen. The
 * connection checks ([CallClass.PASS]) and list_tabs always pass. A read never takes the lease.
 *
 * The holder lets it go by ending its task, by sending nothing for [IDLE_MS], or when the socket drops ([clear]). Any
 * call of the holder's keeps it. A call that names no agent belongs to one unnamed agent, but for the listings the
 * server sends for every agent without a name, such as the vault lists and the logs: those may be the holder's own, and
 * they read nothing on the screen, so they pass and change nothing, as they do in a protected session.
 */
internal class DriverLease {
    private var holder: String? = null
    private var lastAt = 0L

    /** Whether the call must be refused as `phone_in_use`. Otherwise it may take, keep or end the lease. */
    @Synchronized
    fun refuses(type: String, tool: String?, agent: String?, now: Long): Boolean {
        val call = CallClass.of(type, tool)
        // The hub sends these too, for any agent or none, so they say nothing about who is driving.
        if (call == CallClass.PASS) return false
        val caller = agent.orEmpty()
        if (caller.isEmpty() && call == CallClass.OTHER) return false
        if (holder != null && now - lastAt >= IDLE_MS) holder = null
        if (holder != null && holder != caller) return type != LIST_TABS
        when {
            call == CallClass.TASK_END -> holder = null
            holder != null || acts(type, tool, call) -> {
                holder = caller
                lastAt = now
            }
        }
        return false
    }

    /** Whether an agent holds the phone at [now]. It changes nothing. */
    @Synchronized
    fun held(now: Long): Boolean = holder != null && now - lastAt < IDLE_MS

    /** The socket dropped: nobody holds the phone. */
    @Synchronized
    fun clear() {
        holder = null
    }

    private fun acts(type: String, tool: String?, call: CallClass): Boolean = when (call) {
        CallClass.OWNER -> true
        // The four screen reads are WAKE calls too, and three action verbs only read.
        CallClass.WAKE, CallClass.REF_ACTION -> type !in CallClass.READS && tool !in READ_VERBS
        else -> false
    }

    companion object {
        /** How long a quiet holder keeps the phone. */
        const val IDLE_MS = 120_000L
        const val LIST_TABS = "mcp:get-tabs"
        private val READ_VERBS = setOf("getText", "getAttribute", "capture_screenshot")
    }
}
