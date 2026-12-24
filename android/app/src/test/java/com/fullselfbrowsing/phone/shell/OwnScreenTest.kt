package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quick task 261221-5vr: the agent may leave FSB's control panel, and nothing else of FSB's. */
class OwnScreenTest {
    @Test
    fun onlyAQuietControlPanelIsLeavable() {
        val quiet = OwnScreen.QUIET_MS
        assertEquals(15_000L, quiet)
        assertEquals(OwnScreen.LEAVABLE, OwnScreen.of(panel = true, held = false, quietMs = quiet))
        assertEquals(OwnScreen.IN_USE, OwnScreen.of(panel = true, held = false, quietMs = quiet - 1))
        assertEquals(OwnScreen.IN_USE, OwnScreen.of(panel = true, held = false, quietMs = 0))
        for (at in listOf(0L, quiet, Long.MAX_VALUE)) {
            assertEquals(OwnScreen.CLOSED, OwnScreen.of(panel = true, held = true, quietMs = at))
            assertEquals(OwnScreen.CLOSED, OwnScreen.of(panel = false, held = false, quietMs = at))
        }
    }

    @Test
    fun theLeaveCallsAreHomeTheFourTabToolsAndListTabs() {
        fun leaves(tool: String?, key: String? = null) = OwnScreen.leaves("mcp:execute-action", tool, key)
        assertTrue(OwnScreen.leaves("mcp:get-tabs", null, null))
        for (tool in listOf("open_tab", "navigate", "switch_tab", "close_tab")) assertTrue(tool, leaves(tool))
        for (key in listOf("home", "Home", "KEYCODE_HOME")) assertTrue(key, leaves("keyPress", key))
        for (key in listOf("back", "recents", "enter", "", null)) assertFalse("$key", leaves("keyPress", key))
        for (tool in listOf("click", "cdpClickAt", "type", "scroll", "back", "getText", "capture_screenshot", null)) assertFalse("$tool", leaves(tool))
        assertFalse("a tab tool's name on another frame", OwnScreen.leaves("mcp:task-status", "navigate", null))
        for (type in listOf("mcp:get-page-snapshot", "mcp:read-page", "mcp:get-dom", "mcp:capture-screenshot", "mcp:go-back",
            "mcp:get-settings", "mcp:set-setting", "mcp:fill-credential", "mcp:capabilities-invoke")) {
            assertFalse(type, OwnScreen.leaves(type, null, null))
        }
    }
}
