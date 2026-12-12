package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PairCopyTest {
    @Test
    fun pairingPanelNamesTheCommandThatPairsAndAskingTheAgent() {
        val screen = screen()
        assertTrue(screen.contains("fsb-mcp-server pair --phone"))
        assertTrue(screen.contains("Or ask your agent to pair a phone."))
        assertTrue(screen.contains("The code expires in about 60 seconds."))
    }

    @Test
    fun pairingPanelNoLongerNamesTheServerFlag() {
        // The running server takes no phone flag. That command no longer pairs anything.
        assertFalse(screen().contains("fsb-mcp-server --phone"))
    }

    @Test
    fun theThreeLinesSitInOnePanelUnderTheTerminalHeading() {
        val screen = screen()
        val heading = screen.indexOf("\"IN YOUR TERMINAL\"")
        val command = screen.indexOf("\"fsb-mcp-server pair --phone\"")
        val agent = screen.indexOf("\"Or ask your agent to pair a phone.\"")
        val expiry = screen.indexOf("\"The code expires in about 60 seconds.\"")
        assertTrue(heading >= 0)
        assertTrue(command > heading)
        assertTrue(agent > command)
        assertTrue(expiry > agent)
        val panel = screen.lastIndexOf("Panel {", heading)
        assertTrue(panel >= 0)
        // One panel opens before the heading and none opens or closes before the last line.
        val inside = screen.substring(panel + "Panel {".length, expiry)
        assertEquals(-1, inside.indexOf("Panel {"))
        assertEquals(-1, inside.indexOf('}'))
    }

    private fun screen(): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt").readText()
    }
}
