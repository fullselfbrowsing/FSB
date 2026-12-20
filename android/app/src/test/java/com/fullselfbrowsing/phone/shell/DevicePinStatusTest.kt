package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.DevicePinBlock
import com.fullselfbrowsing.phone.vault.DevicePinHeld
import com.fullselfbrowsing.phone.vault.DevicePinStatus
import com.fullselfbrowsing.phone.vault.DevicePinUse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Quick task 261216-tr0, review 2B WR-05 and 2A IN-05: the Vault tab's Lock screen PIN section and Settings' status
 * row word one answer (DevicePinStatus), so the tab never says Saved for a PIN FSB would not type, and Settings never
 * sends the owner to add a PIN the tab already shows.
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

    @Test fun theVaultTabAndSettingsAgreeInEveryState() {
        // Settings' line beside the tab's, for the same reason; the tab answers NoPin with its Add button.
        val pairs = mapOf(
            DevicePinBlock.Tripped to (SettingsCopy.LOCK_PIN_DISABLED to VaultCopy.DEVICE_PIN_TRIPPED),
            DevicePinBlock.SwitchOff to (SettingsCopy.LOCK_PIN_OFF to VaultCopy.DEVICE_PIN_SWITCH_OFF),
            DevicePinBlock.Many to (SettingsCopy.LOCK_PIN_MANY to VaultCopy.DEVICE_PIN_MANY),
            DevicePinBlock.Unusable to (SettingsCopy.LOCK_PIN_UNUSABLE to VaultCopy.DEVICE_PIN_UNUSABLE),
            DevicePinBlock.NoPin to (SettingsCopy.LOCK_PIN_ADD to null),
            DevicePinBlock.NotInUse to (SettingsCopy.LOCK_PIN_NOT_IN_USE to VaultCopy.DEVICE_PIN_NOT_IN_USE),
        )
        assertEquals(DevicePinBlock.entries.toSet(), pairs.keys)
        for (held in DevicePinHeld.entries) for (copy in booleans) for (tripped in booleans) for (on in booleans) {
            val use = DevicePinUse(copy, tripped, on)
            val state = "$held copy=$copy tripped=$tripped on=$on"
            val blocks = DevicePinStatus.blocks(held, use)
            val tabLines = blocks.mapNotNull { VaultCopy.devicePinLine(it)?.first }
            val settingsLine = SettingsCopy.lockPinLine(held, use, on)?.first
            // Settings says the first reason, and the tab shows the same reason in its own words.
            val first = blocks.firstOrNull()
            if (first == null) {
                assertEquals(state, null, settingsLine)
                assertTrue(state, tabLines.isEmpty())
            } else {
                val (settings, tab) = pairs.getValue(first)
                assertEquals(state, settings, settingsLine)
                if (tab != null) assertTrue(state, tab in tabLines)
                // NoPin is first only while the tab draws its Add button: there is no entry.
                if (tab == null) assertEquals(state, DevicePinHeld.None, held)
            }
            // Settings never asks for a PIN the tab already lists, and the tab never says Saved for one FSB would not
            // type, while Settings says Saved exactly when the tab's entry does.
            if (held != DevicePinHeld.None) {
                assertFalse(state, settingsLine == SettingsCopy.LOCK_PIN_ADD)
                assertEquals(state, held == DevicePinHeld.Usable, SettingsCopy.lockPinSaved(held, use))
                assertEquals(state, held == DevicePinHeld.Usable, DevicePinStatus.saved(held, use.copy))
            }
            // Every reason the tab shows is one Settings could show.
            for (block in blocks) assertNotNull(state, pairs[block])
        }
    }

    @Test fun theWordsAreSentenceCaseNameNoPinAndPointToTheRightPlace() {
        val settings = listOf(SettingsCopy.LOCK_PIN_DISABLED, SettingsCopy.LOCK_PIN_OFF, SettingsCopy.LOCK_PIN_MANY,
            SettingsCopy.LOCK_PIN_UNUSABLE, SettingsCopy.LOCK_PIN_ADD, SettingsCopy.LOCK_PIN_NOT_IN_USE)
        val tab = listOf(VaultCopy.DEVICE_PIN_TRIPPED, VaultCopy.DEVICE_PIN_SWITCH_OFF, VaultCopy.DEVICE_PIN_MANY,
            VaultCopy.DEVICE_PIN_UNUSABLE, VaultCopy.DEVICE_PIN_NOT_IN_USE, VaultCopy.DEVICE_PIN_ONE,
            VaultCopy.DEVICE_PIN_EXISTS, VaultCopy.DEVICE_PIN_NOT_USED)
        for (text in settings + tab) {
            assertTrue(text, text.first().isUpperCase())
            // Only the rule's lengths are digits; no PIN, no emoji.
            assertFalse(text, text.replace("4 to 16", "").any { it.isDigit() })
            assertTrue(text, text.all { it.code < 128 || it == '’' })
        }
        // Settings sends the owner to the Vault tab; the tab never sends the owner back to itself.
        for (text in listOf(SettingsCopy.LOCK_PIN_MANY, SettingsCopy.LOCK_PIN_UNUSABLE, SettingsCopy.LOCK_PIN_NOT_IN_USE)) {
            assertTrue(text, text.contains("Vault tab"))
        }
        for (text in tab) assertFalse(text, text.contains("Vault tab"))
        assertTrue(VaultCopy.DEVICE_PIN_SWITCH_OFF.contains("in Settings"))
        // Review 2B IN-04: the Add that finds a PIN already saved, and why Add is hidden.
        assertTrue(VaultCopy.DEVICE_PIN_EXISTS.startsWith("A lock screen PIN is already saved"))
        assertTrue(VaultCopy.DEVICE_PIN_ONE.contains("Add is hidden while one is saved"))
        assertFalse(VaultCopy.DEVICE_PIN_EXISTS == VaultCopy.CONFLICT)
        assertEquals("Saved", VaultCopy.DEVICE_PIN_SAVED_LINE)
        assertEquals(SettingsCopy.LOCK_PIN_SAVED, VaultCopy.DEVICE_PIN_SAVED_LINE)
    }
}
