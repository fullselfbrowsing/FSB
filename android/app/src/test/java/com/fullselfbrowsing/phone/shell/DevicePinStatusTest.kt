package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.DevicePinBlock
import com.fullselfbrowsing.phone.vault.DevicePinHeld
import com.fullselfbrowsing.phone.vault.DevicePinStatus
import com.fullselfbrowsing.phone.vault.DevicePinUse
import com.fullselfbrowsing.phone.vault.UnlockLine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Quick task 261216-tr0 (review 2B WR-05, 2A IN-05) and phase 11, step 8: the Vault tab's Let the agent unlock this phone
 * and its line come from one answer (DevicePinStatus), so the switch is never drawn on for a PIN FSB would not type.
 */
class DevicePinStatusTest {
    private val booleans = listOf(false, true)

    @Test fun whatTheIndexSaysIsHeld() {
        assertEquals(DevicePinHeld.None, DevicePinStatus.held(emptyList(), null))
        assertEquals(DevicePinHeld.None, DevicePinStatus.held(emptyList(), true))
        assertEquals(DevicePinHeld.Usable, DevicePinStatus.held(listOf("a"), true))
        assertEquals(DevicePinHeld.Unusable, DevicePinStatus.held(listOf("a"), false))
        // An index written before the Boolean was kept reads as before, until the next open rebuilds it.
        assertEquals(DevicePinHeld.Usable, DevicePinStatus.held(listOf("a"), null))
        for (usable in listOf(true, false, null)) assertEquals(DevicePinHeld.Many, DevicePinStatus.held(listOf("a", "b"), usable))
    }

    @Test fun theReasonsComeInTheOrderTheOwnerShouldActOn() {
        fun blocks(held: DevicePinHeld, copy: Boolean = false, tripped: Boolean = false, on: Boolean = true) =
            DevicePinStatus.blocks(held, DevicePinUse(copy, tripped, on))
        assertEquals(emptyList<DevicePinBlock>(), blocks(DevicePinHeld.Usable, copy = true))
        assertEquals(listOf(DevicePinBlock.NotInUse), blocks(DevicePinHeld.Usable))
        assertEquals(listOf(DevicePinBlock.NoPin), blocks(DevicePinHeld.None))
        assertEquals(listOf(DevicePinBlock.Many), blocks(DevicePinHeld.Many))
        assertEquals(listOf(DevicePinBlock.Unusable), blocks(DevicePinHeld.Unusable))
        assertEquals(listOf(DevicePinBlock.Tripped, DevicePinBlock.SwitchOff, DevicePinBlock.Many),
            blocks(DevicePinHeld.Many, tripped = true, on = false))
        assertEquals(listOf(DevicePinBlock.Tripped), blocks(DevicePinHeld.Usable, copy = true, tripped = true))
        assertEquals(listOf(DevicePinBlock.SwitchOff), blocks(DevicePinHeld.Usable, on = false))
        // A copy beside an index that lists no entry yet counts as held; the next open rebuilds that index.
        assertEquals(emptyList<DevicePinBlock>(), blocks(DevicePinHeld.None, copy = true))
        // A copy never hides what is wrong with the entries.
        assertEquals(listOf(DevicePinBlock.Many), blocks(DevicePinHeld.Many, copy = true))
        assertEquals(listOf(DevicePinBlock.Unusable), blocks(DevicePinHeld.Unusable, copy = true))
    }

    @Test fun theSwitchIsDrawnOnOnlyWhileFsbWouldTypeThePin() {
        for (held in DevicePinHeld.entries) for (copy in booleans) for (tripped in booleans) for (on in booleans) {
            val use = DevicePinUse(copy, tripped, on)
            val usable = held == DevicePinHeld.Usable || held == DevicePinHeld.None
            assertEquals("$held $use", on && copy && !tripped && usable, DevicePinStatus.on(held, use))
        }
        // A fresh install: no PIN, no copy, the switch never touched.
        assertFalse(DevicePinStatus.on(DevicePinHeld.None, DevicePinUse()))
    }

    @Test fun theLineSaysTheOneThingTheOwnerMustDoNext() {
        for (held in DevicePinHeld.entries) for (copy in booleans) for (tripped in booleans) for (on in booleans) for (wakes in booleans) {
            val use = DevicePinUse(copy, tripped, on)
            val state = "$held $use wakes=$wakes"
            val line = DevicePinStatus.line(held, use, wakes)
            // What is wrong with the saved PINs comes before the failed unlock it caused.
            when (held) {
                DevicePinHeld.Many -> assertEquals(state, UnlockLine.Many, line)
                DevicePinHeld.Unusable -> assertEquals(state, UnlockLine.Unusable, line)
                else -> if (tripped && (copy || held == DevicePinHeld.Usable)) assertEquals(state, UnlockLine.Failed, line)
            }
            // "Also turn on" is said only beside a switch that is on, and always there when FSB may not wake the phone.
            assertEquals(state, DevicePinStatus.on(held, use) && !wakes, line == UnlockLine.NotWaking)
            // On with everything in place says only what it does.
            if (DevicePinStatus.on(held, use) && wakes) assertEquals(state, UnlockLine.Plain, line)
        }
        // Nothing saved and nothing asked for: the plain line, whatever an old failure left behind.
        assertEquals(UnlockLine.Plain, DevicePinStatus.line(DevicePinHeld.None, DevicePinUse(tripped = true), wakes = false))
        assertEquals(UnlockLine.Plain, DevicePinStatus.line(DevicePinHeld.Usable, DevicePinUse(), wakes = false))
    }

    @Test fun theWordsAreTheDesignsAndNameNoPin() {
        assertEquals("FSB types your lock screen PIN for it.", VaultCopy.unlockLine(UnlockLine.Plain))
        assertEquals("More than one lock screen PIN is saved. Delete the extra ones, then turn this on.", VaultCopy.unlockLine(UnlockLine.Many))
        assertEquals("The saved PIN isn’t 4 to 16 digits. Edit it, then turn this on.", VaultCopy.unlockLine(UnlockLine.Unusable))
        assertEquals("Turned off after a failed unlock. Check the saved PIN, then turn this on again.", VaultCopy.unlockLine(UnlockLine.Failed))
        assertEquals("Also turn on ${SettingsCopy.WAKE} in Settings.", VaultCopy.unlockLine(UnlockLine.NotWaking))
        val dialogs = listOf(VaultCopy.ENTER_DEVICE_PIN, VaultCopy.ENTER_DEVICE_PIN_BODY, VaultCopy.CHANGE_DEVICE_PIN,
            VaultCopy.DEVICE_PIN_RULE, VaultCopy.DEVICE_PIN_EXISTS, VaultCopy.DEVICE_PIN_STILL_OFF, VaultCopy.DEVICE_PIN_IN_USE,
            VaultCopy.DEVICE_PIN_FAILED_BEFORE, VaultCopy.DEVICE_PIN_CANNOT_TELL, VaultCopy.DEVICE_PIN_DELETE_BODY)
        for (text in dialogs + UnlockLine.entries.map(VaultCopy::unlockLine)) {
            assertTrue(text, text.first().isUpperCase())
            // Only the rule's lengths are digits; no PIN, no emoji.
            assertFalse(text, text.replace("4 to 16", "").any { it.isDigit() })
            assertTrue(text, text.all { it.code < 128 || it == '’' })
            // The tab never sends the owner back to itself.
            assertFalse(text, text.contains("Vault tab"))
        }
        // Where the copy lives and what it does is said before the first PIN is saved.
        assertTrue(VaultCopy.ENTER_DEVICE_PIN_BODY.contains("an encrypted copy that works while the phone is locked"))
        assertFalse(VaultCopy.DEVICE_PIN_EXISTS == VaultCopy.CONFLICT)
    }
}
