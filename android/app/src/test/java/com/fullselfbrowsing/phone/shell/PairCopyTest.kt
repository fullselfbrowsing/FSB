package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PairCopyTest {
    @Test
    fun pairingPanelLeadsWithAskingTheAgentAndNamesTheCommandAsTheDocsWriteIt() {
        val screen = screen()
        assertTrue(screen.contains("Ask your agent to pair a phone."))
        assertTrue(screen.contains("node vendor/fsb/mcp/build/index.js pair --phone"))
        assertTrue(screen.contains("The code expires in about 60 seconds."))
        // The package is private: a stock fsb-mcp-server on the path ignores --phone.
        assertFalse(screen.contains("fsb-mcp-server pair --phone"))
        val docs = File(root(), "docs/android-distribution.md").readText()
        assertTrue(docs.contains("node vendor/fsb/mcp/build/index.js pair --phone"))
    }

    @Test
    fun pairingPanelNoLongerNamesTheServerFlag() {
        // The running server takes no phone flag. That command no longer pairs anything.
        assertFalse(screen().contains("fsb-mcp-server --phone"))
    }

    @Test
    fun theAgentLeadsAndTheCommandFollowsInOnePanel() {
        val screen = screen()
        val agent = screen.indexOf("\"Ask your agent to pair a phone.\"")
        val heading = screen.indexOf("\"OR IN YOUR TERMINAL\"")
        val command = screen.indexOf("\"node vendor/fsb/mcp/build/index.js pair --phone\"")
        val expiry = screen.indexOf("\"The code expires in about 60 seconds.\"")
        assertTrue(agent >= 0)
        assertTrue(heading > agent)
        assertTrue(command > heading)
        assertTrue(expiry > command)
        val panel = screen.lastIndexOf("Panel {", agent)
        assertTrue(panel >= 0)
        // One panel opens before the first line and none opens or closes before the last line.
        val inside = screen.substring(panel + "Panel {".length, expiry)
        assertEquals(-1, inside.indexOf("Panel {"))
        assertEquals(-1, inside.indexOf('}'))
    }

    private fun screen(): String {
        return File(root(), "android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt").readText()
    }

    private fun root(): String = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
}
