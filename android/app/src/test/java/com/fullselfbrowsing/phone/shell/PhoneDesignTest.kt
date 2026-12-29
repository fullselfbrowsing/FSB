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
        val file = File(System.getProperty("fsb.repo.root"), "android/design/google-play-icon.png")
        val image = ImageIO.read(file)
        assertEquals(512, image.width)
        assertEquals(512, image.height)
        assertTrue(image.colorModel.colorSpace.isCS_sRGB)
        assertTrue(image.colorModel.hasAlpha())
        assertTrue(file.length() <= 1024 * 1024)
        for (x in listOf(0, 511)) for (y in listOf(0, 511)) assertEquals(0xFF000000.toInt(), image.getRGB(x, y))
    }

    @Test fun theVersionIsTheSettingsTabsLastLineAndIsDrawnOneWay() {
        // The design's line: the outlined triangle, then the version, centred, monospace and spaced out.
        val shell = File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/shell")
        val tab = File(shell, "SettingsTab.kt").readText()
        assertTrue(tab.contains("VersionLine(Modifier.align(Alignment.CenterHorizontally)"))
        val after = tab.substringAfter("internal fun SettingsTab(").substringBefore("\n}\n").substringAfter("VersionLine(").substringAfter("\n")
        assertTrue(after, after.all { it == '}' || it.isWhitespace() })
        val line = File(shell, "ProductUi.kt").readText().substringAfter("internal fun VersionLine(").substringBefore("\n}\n")
        assertTrue(line.contains("R.drawable.ic_version"))
        assertTrue(line.contains("fontFamily = mono, letterSpacing = 4.7.sp"))
        for (file in shell.listFiles().orEmpty()) assertFalse(file.name, file.readText().contains("\"\u25BD"))
    }
}
