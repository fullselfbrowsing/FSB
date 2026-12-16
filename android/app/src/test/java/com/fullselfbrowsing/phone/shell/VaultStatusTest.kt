package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.IndexEntry
import com.fullselfbrowsing.phone.vault.IndexGroup
import com.fullselfbrowsing.phone.vault.VaultIndex
import com.fullselfbrowsing.phone.vault.VaultKind
import com.fullselfbrowsing.phone.vault.VaultRecovery
import com.fullselfbrowsing.phone.vault.VaultSwitches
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
        username = "ada", group = "", groupId = "r", groupIds = listOf("r"), hidden = false)
    private val group = IndexGroup("r".repeat(32), "Root", null, 0, binned = false, save = false, entries = 1)

    /** Readers that answer, except the ones named in failing, which throw. */
    private class Readers(private val failing: Set<String> = emptySet(), private val index: VaultIndex) : StatusReaders {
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
        override fun denied() = answer("denied", setOf("d".repeat(32)))
        override fun backupAt() = answer("backupAt", 1_700_000_000_000L)
        override fun backupChanges() = answer("backupChanges", 3)
        override fun pinLength() = answer("pinLength", 6)
        override fun biometric() = answer("biometric", true)
        override fun biometricAvailable() = answer("biometricAvailable", true)
    }

    private val everything = setOf("index", "legacy", "recovery", "legacyLost", "switches", "denied", "backupAt",
        "backupChanges", "pinLength", "biometric", "biometricAvailable")

    private fun fullIndex() = VaultIndex("digest", listOf(entry), total = 3, groups = listOf(group))

    @Test fun everyReaderAnsweringGivesTheWholeStatusFromOneIndexRead() {
        var reads = 0
        val readers = object : StatusReaders by Readers(index = fullIndex()) {
            override fun index(): VaultIndex = fullIndex().also { reads++ }
        }
        val status = loadVaultStatus(readers, last = null)
        assertEquals(1, reads)
        assertEquals(listOf(entry), status.entries)
        assertEquals(3, status.total)
        assertEquals(listOf(group), status.groups)
        assertEquals(VaultRecovery.Step.OfferNewVault, status.recovery)
        assertEquals(2, status.legacy)
        assertEquals(6, status.pinLength)
        assertTrue(status.biometric)
        assertFalse(status.unreadable)
    }

    @Test fun aThrowingReaderNeverEscapesAndWithNoLastStatusTheWayOutStaysInReach() {
        for (name in everything) {
            val status = loadVaultStatus(Readers(setOf(name), fullIndex()), last = null)
            assertTrue(name, status.unreadable)
        }
        // Everything failing at once, the Keystore included: a status still comes back, whose defaults keep Forgot
        // PIN (Locked) and Delete vault (Unlocked, which needs a recovery other than OfferNewVault) on screen.
        val status = loadVaultStatus(Readers(everything, fullIndex()), last = null)
        assertTrue(status.unreadable)
        assertEquals(VaultRecovery.Step.None, status.recovery)
        assertEquals(emptyList<IndexEntry>(), status.entries)
        assertEquals(0, status.total)
        assertEquals(VaultSwitches(agentLogins = true, agentCards = true), status.switches)
        assertFalse(status.biometric)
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

    @Test fun theTabLoadsThroughTheTotalLoaderAndTheVaultKeyProbeNeverThrows() {
        val tab = source("shell/VaultTab.kt")
        val produce = tab.substringAfter("val status by produceState<VaultStatus?>(null, version, lock) {").substringBefore("\n    }\n")
        assertTrue(produce.contains("loadVaultStatus(statusReaders(context), last)"))
        assertTrue(produce.contains("catch (stop: CancellationException)"))
        assertTrue(produce.contains("} catch (_: Exception) {\n            last\n"))
        // The Keystore's getKey sits inside the try, and a key it will not hand out reads as invalidated.
        val wrap = source("vault/VaultKeyWrap.kt")
        val probe = wrap.substringAfter("fun invalidated(): Boolean {").substringBefore("\n    }\n")
        assertTrue(probe.indexOf("val key = try {") in 0 until probe.indexOf("keystore().getKey(KEY_ALIAS, null)"))
        assertTrue(probe.substringAfter("catch (_: UnrecoverableKeyException) {").trimStart().startsWith("return true"))
        assertTrue(probe.substringAfter("} catch (_: Exception) {").trimStart().startsWith("return false"))
    }

    private fun source(name: String): String =
        File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/$name").readText()
}
