package com.fullselfbrowsing.phone.shell

/**
 * What FSB's own screens allow a call that only leaves them (quick task 261221-5vr). Nothing of the agent's reads or
 * touches FSB's app, but it may leave the control panel once the owner has not touched it for [QUIET_MS].
 */
internal enum class OwnScreen {
    /** Something else of FSB's is up: an approval, an open Vault tab, pairing, a permission ask, a capability. */
    CLOSED,

    /** Only the control panel is up, and the owner touched it a moment ago. */
    IN_USE,

    /** Only the control panel is up, and nobody has touched it for a while. */
    LEAVABLE;

    companion object {
        const val QUIET_MS = 15_000L

        private val TOOLS = setOf("open_tab", "navigate", "switch_tab", "close_tab")
        private val HOME_KEYS = setOf("home", "keycode_home")

        /** [panel]: the control panel shows. [held]: something [CLOSED] names is up too. [quietMs]: since its last touch. */
        fun of(panel: Boolean, held: Boolean, quietMs: Long): OwnScreen = when {
            !panel || held -> CLOSED
            quietMs < QUIET_MS -> IN_USE
            else -> LEAVABLE
        }

        /**
         * Whether a call only leaves the app in front: list_tabs, the four tab tools, and the Home key. Back is not
         * one: over FSB's app it would work the app itself.
         */
        fun leaves(type: String, tool: String?, key: String?): Boolean =
            type == "mcp:get-tabs" || type == "mcp:execute-action" &&
                (tool in TOOLS || tool == "keyPress" && key?.lowercase() in HOME_KEYS)
    }
}
