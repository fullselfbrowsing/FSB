package com.fullselfbrowsing.phone.session

/**
 * One agent drives the phone at a time (quick task 261221-5vr). A call that acts takes the lease for its agent, and
 * while it is held every other agent's calls are refused as `phone_in_use`, so two agents never work one screen. The
 * connection checks ([CallClass.PASS]) and list_tabs always pass. A read never takes the lease.
 *
 * The voice autopilot takes it for as long as it is on ([pin]), and the terminals' agents wait.
 *
 * The holder lets it go by ending its task, by sending nothing for [IDLE_MS], or when the socket drops ([clear]). Any
 * call of the holder's keeps it. A call that names no agent belongs to one unnamed agent, but for the listings the
 * server sends for every agent without a name, such as the vault lists and the logs: those may be the holder's own, and
 * they read nothing on the screen, so they pass and change nothing, as they do in a protected session.
 */
internal class DriverLease {
    @Volatile private var holder: String? = null
    private var lastAt = 0L

    /** When any agent last called, a read included. Null once a task ended, or with no socket. */
    private var calledAt: Long? = null

    /** The holder is the phone's own autopilot (Phase 14): it lets go itself, and no quiet minute or dropped socket ends it. */
    @Volatile var pinned = false
        private set

    /** The phone went from one holder to none, or back: the notification's waveform follows. Called without the lock. */
    @Volatile var onHolder: () -> Unit = {}

    /** Whether the call must be refused as `phone_in_use`. Otherwise it may take, keep or end the lease. */
    fun refuses(type: String, tool: String?, agent: String?, now: Long): Boolean {
        val before = holder
        return ask(type, tool, agent, now).also { if (before != holder) onHolder() }
    }

    @Synchronized
    private fun ask(type: String, tool: String?, agent: String?, now: Long): Boolean {
        val call = CallClass.of(type, tool)
        // The hub sends these too, for any agent or none, so they say nothing about who is driving.
        if (call == CallClass.PASS) return false
        val caller = agent.orEmpty()
        if (caller.isEmpty() && call == CallClass.OTHER) return false
        calledAt = if (call == CallClass.TASK_END) null else now
        if (holder != null && !pinned && now - lastAt >= IDLE_MS) holder = null
        // While the autopilot has the phone nobody who asks here is its holder, by whatever name.
        if (holder != null && (pinned || holder != caller)) return type != LIST_TABS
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
    fun held(now: Long): Boolean = holder != null && (pinned || now - lastAt < IDLE_MS)

    /** Whether a terminal's agent holds the phone at [now], for how many ms more at most. 0 when none does. */
    @Synchronized
    fun heldByTerminal(now: Long): Long = if (holder == null || pinned) 0 else maxOf(0, IDLE_MS - (now - lastAt))

    /** The phone's own autopilot takes the phone until [unpin]. False while a terminal's agent has it. */
    @Synchronized
    fun pin(agent: String, now: Long): Boolean {
        if (held(now)) return pinned && holder == agent
        holder = agent
        pinned = true
        return true
    }

    @Synchronized
    fun unpin() {
        if (pinned) holder = null
        pinned = false
    }

    /**
     * Whether an agent holds the phone or is reading it at [now]. A read takes no lease, and still an update, which
     * restarts FSB, would cut it off (quick task 261223-uld). It changes nothing.
     */
    @Synchronized
    fun inUse(now: Long): Boolean = held(now) || calledAt?.let { now - it < IDLE_MS } == true

    /** The socket dropped: no terminal's agent holds the phone. */
    fun clear() {
        val held = synchronized(this) {
            calledAt = null
            (holder != null && !pinned).also { if (it) holder = null }
        }
        if (held) onHolder()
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
