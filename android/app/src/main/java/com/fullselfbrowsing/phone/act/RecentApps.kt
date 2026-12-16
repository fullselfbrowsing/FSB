package com.fullselfbrowsing.phone.act

/**
 * Apps that came to the front while an agent was connected, newest first. Kept in memory only, and
 * cleared when the agent is stopped, so it never holds what the person did on their own.
 */
class RecentApps(private val limit: Int = LIMIT) {
    private val order = ArrayDeque<String>()

    @Synchronized
    fun note(packageName: String) {
        if (order.firstOrNull() == packageName) return
        order.remove(packageName)
        order.addFirst(packageName)
        while (order.size > limit) order.removeLast()
    }

    @Synchronized
    fun list(): List<String> = order.toList()

    @Synchronized
    fun clear() = order.clear()

    companion object {
        const val LIMIT = 10
    }
}
