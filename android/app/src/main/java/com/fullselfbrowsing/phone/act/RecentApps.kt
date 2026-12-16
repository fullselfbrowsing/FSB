package com.fullselfbrowsing.phone.act

/**
 * Apps the agent brought to the front, newest first, so a later `open_tab` can go back to them. Only an
 * action of the agent's notes one: an app the person opened on their own is never kept. Held in memory
 * only, and cleared when the agent is stopped, when the phone pairs again, and when a dropped connection
 * does not come back.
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

        /**
         * Whether the app in front after an agent's action goes on the list: the action ran, the app is not
         * this one, it is one a person can open from the launcher, and it is not an app the agent may never
         * drive.
         */
        fun worthNoting(
            actionSucceeded: Boolean,
            packageName: String,
            ownPackage: String,
            launchable: Collection<String>,
            refused: (String) -> Boolean,
        ): Boolean = actionSucceeded && packageName.isNotBlank() && packageName != ownPackage &&
            packageName in launchable && !refused(packageName)
    }
}
