package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.DevicePinUse
import com.fullselfbrowsing.phone.vault.IndexEntry
import com.fullselfbrowsing.phone.vault.VaultIndex
import com.fullselfbrowsing.phone.vault.VaultKind
import com.fullselfbrowsing.phone.vault.VaultRecovery
import com.fullselfbrowsing.phone.vault.VaultSwitches
import com.fullselfbrowsing.phone.vault.WrapKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.UnrecoverableKeyException

/**
 * The Vault tab's status loader runs inside a produceState, where an exception would take the app down on every visit
 * (A-CR-01). It reads through StatusReaders, so here any of them can throw, and the loader must never pass it on.
 */
class VaultStatusTest {
    private val entry = IndexEntry(id = "1", apps = listOf("com.example.mail"), kind = VaultKind.Login, title = "Mail",
        username = "ada", group = "")

    /** Readers that answer, except the ones named in failing, which throw. */
    private class Readers(
        private val failing: Set<String> = emptySet(),
        private val index: VaultIndex,
        private val file: Boolean = true,
    ) : StatusReaders {
        private fun <T> answer(name: String, value: T): T {
            if (name in failing) {
                // The keystore's answer for a key it will not hand out, as A-CR-01 found it.
                if (name == "recovery") throw UnrecoverableKeyException("Failed to obtain information about key")
                throw IllegalStateException(name)
            }
            return value
        }

        override fun index() = answer("index", index)
        override fun legacy() = answer("legacy", 2)
        override fun recovery() = answer("recovery", VaultRecovery.Step.OfferNewVault)
        override fun legacyLost() = answer("legacyLost", true)
        override fun switches() = answer("switches", VaultSwitches(agentLogins = false, agentCards = true))
        override fun backupAt() = answer("backupAt", 1_700_000_000_000L)
        override fun backupChanges() = answer("backupChanges", 3)
        override fun pinLength() = answer("pinLength", 6)
        override fun biometric() = answer("biometric", true)
        override fun biometricAvailable() = answer("biometricAvailable", true)
        override fun hasFile() = answer("hasFile", file)
        override fun wrapKind() = answer("wrapKind", WrapKind.Biometric)
        override fun screenLock() = answer("screenLock", false)
        override fun wakes() = answer("wakes", true)
    }

    private val everything = setOf("index", "legacy", "recovery", "legacyLost", "switches", "backupAt",
        "backupChanges", "pinLength", "biometric", "biometricAvailable", "hasFile", "wrapKind", "screenLock", "wakes")

    private fun fullIndex() = VaultIndex("digest", listOf(entry), total = 3)

    /**
     * Quick task 261216-tr0, review 2B WR-05: the Lock screen PIN's status comes from the same index read (its ids and
     * one Boolean) and the copy's own reader, and a reader that fails keeps the last answer, as every part does.
     */
    @Test fun theLockScreenPinStatusComesFromTheIndexAndTheCopysReaderAndKeepsTheLastWhenOneFails() {
        val index = fullIndex().copy(devicePins = listOf("p"), devicePinUsable = false)
        val use = DevicePinUse(copy = true, tripped = true, on = true)
        val status = loadVaultStatus(object : StatusReaders by Readers(index = index) {
            override fun devicePinUse(): DevicePinUse = use
        }, last = null)
        assertEquals(listOf("p"), status.devicePins)
        assertEquals(false, status.devicePinUsable)
        assertEquals(use, status.devicePinUse)
        assertFalse(status.unreadable)
        val kept = loadVaultStatus(object : StatusReaders by Readers(failing = setOf("index"), index = index) {
            override fun devicePinUse(): DevicePinUse = throw IllegalStateException("use")
        }, last = status)
        assertEquals(listOf("p"), kept.devicePins)
        assertEquals(false, kept.devicePinUsable)
        assertEquals(use, kept.devicePinUse)
        assertTrue(kept.unreadable)
        // With no reader for the copy, none is there.
        assertEquals(DevicePinUse(), loadVaultStatus(Readers(index = index), last = null).devicePinUse)
    }

    @Test fun everyReaderAnsweringGivesTheWholeStatusFromOneIndexRead() {
        var reads = 0
        val readers = object : StatusReaders by Readers(index = fullIndex()) {
            override fun index(): VaultIndex = fullIndex().also { reads++ }
        }
        val status = loadVaultStatus(readers, last = null)
        assertEquals(1, reads)
        assertEquals(listOf(entry), status.entries)
        assertEquals(3, status.total)
        assertEquals(VaultRecovery.Step.OfferNewVault, status.recovery)
        assertEquals(2, status.legacy)
        assertEquals(6, status.pinLength)
        assertTrue(status.biometric)
        // The update card reads which key wraps the vault key, and whether the phone has a screen lock.
        assertEquals(WrapKind.Biometric, status.wrapKind)
        assertFalse(status.screenLock)
        // The unlock switch's line reads whether FSB may wake the phone.
        assertTrue(status.wakes)
        assertFalse(status.unreadable)
    }

    @Test fun aThrowingReaderNeverEscapesAndWithNoLastStatusTheWayOutStaysInReach() {
        for (name in everything) {
            // The file is asked about only when the index has never been written.
            val status = loadVaultStatus(Readers(setOf(name), if (name == "hasFile") VaultIndex.EMPTY else fullIndex()), last = null)
            assertTrue(name, status.unreadable)
        }
        // Everything failing at once, the Keystore included: a status still comes back, whose defaults keep Forgot
        // PIN (Locked) and Delete vault (Unlocked, which needs a recovery other than OfferNewVault) on screen.
        val status = loadVaultStatus(Readers(everything, fullIndex()), last = null)
        assertTrue(status.unreadable)
        assertEquals(VaultRecovery.Step.None, status.recovery)
        assertEquals(emptyList<IndexEntry>(), status.entries)
        assertEquals(0, status.total)
        // With nothing to count from, the delete confirms say every saved entry, not 0.
        assertTrue(status.countUnknown)
        assertEquals(VaultSwitches(agentLogins = true, agentCards = true), status.switches)
        assertFalse(status.biometric)
        // No update card opens a prompt on a guess, and no screen-lock line shows on one.
        assertEquals(WrapKind.None, status.wrapKind)
        assertTrue(status.screenLock)
    }

    @Test fun aThrowingReaderKeepsWhatTheLastStatusSaid() {
        val last = loadVaultStatus(Readers(index = fullIndex()), last = null)
        val status = loadVaultStatus(Readers(everything, VaultIndex.EMPTY), last)
        assertTrue(status.unreadable)
        assertEquals(last.copy(unreadable = true), status)
        // One reader failing keeps only its own part.
        val emptied = loadVaultStatus(Readers(setOf("recovery"), VaultIndex.EMPTY), last)
        assertEquals(VaultRecovery.Step.OfferNewVault, emptied.recovery)
        assertEquals(emptyList<IndexEntry>(), emptied.entries)
        assertEquals(0, emptied.total)
    }

    /**
     * Quick task 261216-tr0, plan 2: the Lock screen PIN section reads its entries' ids from the same index read as the
     * list, ids only, and keeps the last ones when that read fails.
     */
    @Test fun theLockScreenPinIdsComeFromTheIndexAndFallBackToTheLastStatus() {
        val pin = "0b6f3c2e-5d7a-4e11-9a0c-3f2b1d4e5a6b"
        val withPin = VaultIndex("digest", listOf(entry), total = 4, devicePins = listOf(pin))
        val status = loadVaultStatus(Readers(index = withPin), last = null)
        assertEquals(listOf(pin), status.devicePins)
        // The marked entry is not in the list, and still counts in total.
        assertEquals(listOf(entry), status.entries)
        assertEquals(4, status.total)
        assertFalse(status.unreadable)
        // An index read that fails keeps the last status's ids.
        val failed = loadVaultStatus(Readers(setOf("index"), withPin), last = status)
        assertTrue(failed.unreadable)
        assertEquals(listOf(pin), failed.devicePins)
        // With no last status, none.
        assertEquals(emptyList<String>(), loadVaultStatus(Readers(setOf("index"), withPin), last = null).devicePins)
        // An index that answers with none, as after the entry was deleted, replaces the last ids.
        val deleted = loadVaultStatus(Readers(index = fullIndex()), last = status)
        assertEquals(emptyList<String>(), deleted.devicePins)
        // An index from before the ids were kept has none.
        assertEquals(emptyList<String>(), VaultIndex("digest", listOf(entry)).devicePins)
    }

    @Test fun aMissingIndexBesideTheFileCountsNothingSoTheConfirmsSayEverySavedEntry() {
        // The index from the file: its count stands, and the file is not even asked about.
        val counted = loadVaultStatus(Readers(setOf("hasFile"), fullIndex()), last = null)
        assertFalse(counted.countUnknown)
        assertEquals(3, counted.total)
        // No index while the file is there: an index commit failed after a write.
        val missing = loadVaultStatus(Readers(index = VaultIndex.EMPTY, file = true), last = null)
        assertTrue(missing.countUnknown)
        assertFalse(missing.unreadable)
        // No index and no file: there is nothing to delete, and 0 is right.
        val none = loadVaultStatus(Readers(index = VaultIndex.EMPTY, file = false), last = null)
        assertFalse(none.countUnknown)
        assertEquals(0, none.total)
        // The confirms' copy.
        assertTrue(VaultCopy.resetBody(null).contains("Entries that will be deleted from this phone: all saved entries."))
        assertTrue(VaultCopy.deleteVaultBody(null).contains("Entries that will be deleted from this phone: all saved entries."))
        assertTrue(VaultCopy.deleteVaultBody(4).contains("Entries that will be deleted from this phone: 4."))
        val tab = source("shell/VaultTab.kt")
        assertTrue(tab.contains("VaultCopy.resetBody((status.total + status.legacy).takeUnless { status.countUnknown })"))
        assertTrue(tab.contains("VaultCopy.deleteVaultBody((status.total + status.legacy).takeUnless { status.countUnknown })"))
    }

    @Test fun theTabLoadsThroughTheTotalLoaderAndTheVaultKeyProbeNeverThrows() {
        val tab = source("shell/VaultTab.kt")
        val readers = tab.substringAfter("internal fun statusReaders(").substringBefore("\n}\n")
        assertTrue(readers.contains("override fun wrapKind(): WrapKind = VaultStore.wrapKind(context)"))
        assertTrue(readers.contains("override fun screenLock(): Boolean = VaultStore.screenLock(context)"))
        // The lock screen PIN's status is read in every build (phase 11, step 8).
        assertTrue(readers.contains("override fun devicePinUse(): DevicePinUse = VaultStore.devicePinUse(context)"))
        assertTrue(readers.contains("override fun wakes(): Boolean = PhoneSettings.read(context).wakeForAgent"))
        assertFalse(tab.contains("BuildConfig"))
        val load = tab.substringAfter("internal fun loadVaultStatus(").substringBefore("\n}\n")
        assertTrue(load.contains("wrapKind = read(last?.wrapKind ?: WrapKind.None) { readers.wrapKind() }"))
        assertTrue(load.contains("screenLock = read(last?.screenLock ?: true) { readers.screenLock() }"))
        val produce = tab.substringAfter("val status by produceState<VaultStatus?>(null, version, lock) {").substringBefore("\n    }\n")
        assertTrue(produce.contains("loadVaultStatus(statusReaders(context), last)"))
        assertTrue(produce.contains("catch (stop: CancellationException)"))
        assertTrue(produce.contains("} catch (_: Exception) {\n            last\n"))
        // The Keystore's getKey sits inside the try, and a key it will not hand out reads as invalidated. The
        // version-2 probe, which never makes a Cipher, is VaultRewrapTest's.
        val wrap = source("vault/VaultKeyWrap.kt")
        val probe = wrap.substringAfter("fun biometricInvalidated(): Boolean {").substringBefore("\n    }\n")
        assertTrue(probe.indexOf("val key = try {") in 0 until probe.indexOf("keystore().getKey(BIOMETRIC_ALIAS, null)"))
        assertTrue(probe.substringAfter("catch (_: UnrecoverableKeyException) {").trimStart().startsWith("return true"))
        assertTrue(probe.substringAfter("} catch (_: Exception) {").trimStart().startsWith("return false"))
    }

    private fun source(name: String): String =
        File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/$name").readText()
}
