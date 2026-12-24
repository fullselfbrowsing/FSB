package com.fullselfbrowsing.phone.act

import java.util.UUID

/**
 * Quick task 261221-6gm: which browser tab a web address opens in. A browser that reads Browser.EXTRA_APPLICATION_ID
 * (Chrome, Samsung Internet) reuses the tab it opened for the same id, and opens a new one for an id it has not seen.
 * So `navigate` keeps the agent's current id and `open_tab` takes a new one. Ids are never used again, or an
 * `open_tab` after a restart would replace a page from before it. A browser that ignores the id opens a tab each time.
 */
class WebTabs(private val newId: () -> String = { "com.fullselfbrowsing.phone.tab." + UUID.randomUUID() }) {
    private val current = LinkedHashMap<String, String>()

    /** The id for [agent]'s next web address. One agent never navigates another one's tab. */
    @Synchronized
    fun idFor(agent: String?, fresh: Boolean): String {
        val key = agent.orEmpty()
        val id = current.remove(key)?.takeUnless { fresh } ?: newId()
        current[key] = id
        if (current.size > MAX_AGENTS) current.remove(current.keys.first())
        return id
    }

    private companion object {
        const val MAX_AGENTS = 16
    }
}
