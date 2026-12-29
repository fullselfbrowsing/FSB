package com.fullselfbrowsing.phone.record

/**
 * The server's recording run for each agent. The server starts a new run for an agent after a minute idle
 * or a task result, as the extension's sessions do, and each agent (each MCP process) has its own. A new run
 * from the same agent ends the open session; another agent acting in between does not, so agents that take
 * turns do not write a session row, a memory entry and a recording at every turn.
 */
class RunFollower(private val maxAgents: Int = MAX_AGENTS) {
    private val runs = LinkedHashMap<String, String>()

    /** Notes [runId] for [agentId]. True when it replaces an earlier run of that agent. */
    @Synchronized
    fun follow(agentId: String?, runId: String?): Boolean {
        if (runId.isNullOrBlank() || runId.length > MAX_ID) return false
        val agent = agentId.orEmpty().take(MAX_ID)
        val previous = runs.remove(agent)
        runs[agent] = runId
        while (runs.size > maxAgents) runs.remove(runs.keys.first())
        return previous != null && previous != runId
    }

    @Synchronized
    fun clear() = runs.clear()

    private companion object {
        // Twice the phone's default agent cap, so an agent that is still working is not forgotten.
        const val MAX_AGENTS = 16
        const val MAX_ID = 128
    }
}
