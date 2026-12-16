package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.safety.PauseLatch
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import javax.imageio.ImageIO

class PhoneDesignTest {
    @Test fun reviewCountdownUsesTheAbsoluteDeadline() {
        assertEquals(60L, secondsRemaining(60000, 1))
        assertEquals(1L, secondsRemaining(60000, 59999))
        assertEquals(0L, secondsRemaining(60000, 60000))
        assertEquals(0L, secondsRemaining(60000, 65000))
    }

    @Test fun pauseAndResumeNotifyTheVisibleState() {
        val changes = mutableListOf<Boolean>()
        val latch = PauseLatch { changes.add(it) }
        latch.trip()
        latch.clearFromResumeControl()
        assertEquals(listOf(true, false), changes)
        assertFalse(latch.paused)
    }

    @Test fun appearanceStartsWithTheSystemThemeAndThePillAtTheTop() {
        // A phone docks the pill at its top or its bottom, centred; the top is the default.
        assertEquals(PhoneAppearance("System", "top", true, true, true), PhoneAppearance())
        // Reconnect on, 30 days, 256 MB, Volume down x3 on, 20 s approvals, 720 px screenshots.
        assertEquals(PhoneSettings(true, 30, 256, true, 20, 720), PhoneSettings())
    }

    @Test fun playIconIsAnOpaqueSquareSrgbPng() {
        val file = File(System.getProperty("fsb.repo.root"), "design/fsb/google-play-icon.png")
        val image = ImageIO.read(file)
        assertEquals(512, image.width)
        assertEquals(512, image.height)
        assertTrue(image.colorModel.colorSpace.isCS_sRGB)
        assertTrue(image.colorModel.hasAlpha())
        assertTrue(file.length() <= 1024 * 1024)
        for (x in listOf(0, 511)) for (y in listOf(0, 511)) assertEquals(0xFF000000.toInt(), image.getRGB(x, y))
    }

    @Test fun theVersionIsCentredWithNoSpaceAfterTheGlyph() {
        // D-05: as FSB's options page writes it, the glyph then the version, centred, monospace, 0.4 em apart.
        // Quick task 261216-hhy moved it from the control panel to the Settings tab, as the tab's last line.
        val shell = File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/shell")
        val tab = File(shell, "SettingsTab.kt").readText()
        assertTrue(tab.contains("Text(\"\u25BD\" + remember {"))
        assertTrue(tab.contains("textAlign = TextAlign.Center"))
        assertTrue(tab.contains("letterSpacing = 0.4.em"))
        assertFalse(tab.contains("\"\u25BD "))
        // After the last of the five groups, and the tab's last statement: only closing braces follow it.
        val groups = listOf("APPEARANCE", "CONNECTION", "SESSIONS", "AGENT", "DATA").map { tab.indexOf("Group(SettingsCopy.$it)") }
        assertTrue(groups.toString(), groups.all { it >= 0 })
        assertTrue(tab.indexOf("Text(\"\u25BD\"") > groups.max())
        val after = tab.substringAfter("Text(\"\u25BD\"").substringAfter("color = colors.onSurfaceVariant)").substringBefore("\n}\n")
        assertTrue(after, after.all { it == '}' || it.isWhitespace() })
        assertFalse(File(shell, "ControlPanel.kt").readText().contains("Text(\"\u25BD\""))
    }
}
