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
}
