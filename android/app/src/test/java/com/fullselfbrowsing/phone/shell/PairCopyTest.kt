package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PairCopyTest {
    @Test
    fun pairingPanelNamesTheCommandThatPairsAndAskingTheAgent() {
        assertEquals("fsb-mcp-server pair --phone", ConsentCopy.PAIR_COMMAND)
        assertEquals("Or ask your agent to pair a phone.", ConsentCopy.OR_ASK)
        assertEquals("The code expires in about 60 seconds.", ConsentCopy.CODE_LASTS)
    }

    @Test
    fun pairingPanelNoLongerNamesTheServerFlag() {
        // The running server takes no phone flag. That command no longer pairs anything.
        assertFalse(ConsentCopy.PAIR_COMMAND.contains("fsb-mcp-server --phone"))
        assertFalse(screen().contains("fsb-mcp-server"))
    }

    @Test
    fun theThreeLinesSitInOnePanelUnderTheTerminalHeading() {
        val screen = screen()
        val heading = screen.indexOf("ConsentCopy.IN_TERMINAL")
        val command = screen.indexOf("ConsentCopy.PAIR_COMMAND")
        val agent = screen.indexOf("ConsentCopy.OR_ASK")
        val expiry = screen.indexOf("ConsentCopy.CODE_LASTS")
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

    @Test
    fun aHeroMarksItsAccentWordsAndTakesTheAgentsName() {
        assertEquals(2, ConsentCopy.HERO_PAIR.count { it == '*' })
        assertEquals("Pair with *Nearby terminal*", ConsentCopy.reviewHero("Nearby terminal"))
        assertEquals("Code expires in 0:07", ConsentCopy.expiresIn(7))
        assertEquals("Code expires in 1:05", ConsentCopy.expiresIn(65))
    }

    private fun screen(): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt").readText()
    }
}
