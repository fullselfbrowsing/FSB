package com.fullselfbrowsing.phone.vault

import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.shell.TestWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/**
 * A Keystore key that a new fingerprint enrollment invalidated: before the first write the key is replaced and
 * saving works again; with a vault file or a wrapped key, only the owner starts a new vault, which deletes it.
 */
class VaultRecoveryTest {
    private class Invalidated : Exception("key permanently invalidated")

    @Test fun theStepFollowsWhatThePhoneStillHolds() {
        for (hasKey in listOf(true, false)) for (hasFile in listOf(true, false)) {
            assertEquals(VaultRecovery.Step.None, VaultRecovery.step(invalidated = false, hasKey = hasKey, hasFile = hasFile))
        }
        // Nothing left to lose: the key is replaced and the owner saves as usual.
        assertEquals(VaultRecovery.Step.ReplaceKey, VaultRecovery.step(invalidated = true, hasKey = false, hasFile = false))
        // A file or a wrapped key under the dead key: only the owner may delete it.
        assertEquals(VaultRecovery.Step.OfferNewVault, VaultRecovery.step(invalidated = true, hasKey = true, hasFile = true))
        assertEquals(VaultRecovery.Step.OfferNewVault, VaultRecovery.step(invalidated = true, hasKey = true, hasFile = false))
        assertEquals(VaultRecovery.Step.OfferNewVault, VaultRecovery.step(invalidated = true, hasKey = false, hasFile = true))
    }

    @Test fun aFirstWriteReplacesAnInvalidatedKeyOnceAndThenWraps() {
        var replaced = 0
        var makes = 0
        val cipher = VaultRecovery.firstWriteCipher(
            make = { makes++; if (replaced == 0) throw Invalidated() else "fresh cipher" },
            invalidated = { it is Invalidated },
            replaceKey = { replaced++ },
        )
        assertEquals("fresh cipher", cipher)
        assertEquals(1, replaced)
        assertEquals(2, makes)

        // A key that works is never replaced.
        replaced = 0
        assertEquals("cipher", VaultRecovery.firstWriteCipher({ "cipher" }, { it is Invalidated }) { replaced++ })
        assertEquals(0, replaced)

        // Any other failure reaches the caller with the key untouched.
        try {
            VaultRecovery.firstWriteCipher<String>({ throw IllegalStateException("no biometric") }, { it is Invalidated }) { replaced++ }
            fail("an unrelated failure replaced the key")
        } catch (expected: IllegalStateException) {
            assertEquals(0, replaced)
        }

        // A fresh key that still fails is not replaced again.
        try {
            VaultRecovery.firstWriteCipher<String>({ throw Invalidated() }, { it is Invalidated }) { replaced++ }
            fail("the second failure was swallowed")
        } catch (expected: Invalidated) {
            assertEquals(1, replaced)
        }
    }

    private class FakeReset(
        var invalidated: Boolean = true,
        var key: Boolean = true,
        var file: Boolean = true,
        val fileDeletes: Boolean = true,
        val pinDrops: Boolean = true,
    ) : VaultRecovery.ResetPorts {
        val calls = mutableListOf<String>()
        override fun keyInvalidated(): Boolean = invalidated
        override fun hasKey(): Boolean = key
        override fun hasFile(): Boolean = file

        override fun dropDevicePin(): Boolean {
            calls += "dropDevicePin"
            return pinDrops
        }

        override fun deleteFile(): Boolean {
            calls += "deleteFile"
            if (fileDeletes) file = false
            return fileDeletes
        }

        override fun clearState(): Boolean {
            calls += "clearState"
            key = false
            return true
        }

        override fun replaceKey() {
            calls += "replaceKey"
            invalidated = false
        }
    }

    @Test fun aNewVaultDropsThePinCopyThenDeletesTheFileThenTheStateThenReplacesTheKey() {
        val reset = FakeReset()
        assertTrue(VaultRecovery.startNew(reset))
        // Quick task 261216-tr0, review 2A CR-01: the Lock screen PIN's locked-usable copy goes before the file.
        assertEquals(listOf("dropDevicePin", "deleteFile", "clearState", "replaceKey"), reset.calls)
        assertEquals(VaultRecovery.Step.None, VaultRecovery.step(reset.invalidated, reset.key, reset.file))

        // A wrapped key whose file never got written is offered and reset the same way.
        val keyOnly = FakeReset(file = false)
        assertTrue(VaultRecovery.startNew(keyOnly))
        assertEquals(listOf("dropDevicePin", "deleteFile", "clearState", "replaceKey"), keyOnly.calls)

        // A copy that will not go stops it, with the file, the key and the state as they were.
        val stuck = FakeReset(pinDrops = false)
        assertFalse(VaultRecovery.startNew(stuck))
        assertEquals(listOf("dropDevicePin"), stuck.calls)
        assertTrue(stuck.key && stuck.file)
    }

    @Test fun aVaultTheKeyStillOpensIsNeverDeleted() {
        val working = FakeReset(invalidated = false)
        assertFalse(VaultRecovery.startNew(working))
        assertEquals(emptyList<String>(), working.calls)
        // With nothing to delete, the next save replaces the key; this is not the owner's reset.
        val empty = FakeReset(key = false, file = false)
        assertFalse(VaultRecovery.startNew(empty))
        assertEquals(emptyList<String>(), empty.calls)
    }

    @Test fun aFileThatWillNotGoStopsTheResetWithTheKeyAndStateKept() {
        val stuck = FakeReset(fileDeletes = false)
        assertFalse(VaultRecovery.startNew(stuck))
        assertEquals(listOf("dropDevicePin", "deleteFile"), stuck.calls)
        assertTrue(stuck.key)
        // The screen still offers it.
        assertEquals(VaultRecovery.Step.OfferNewVault, VaultRecovery.step(stuck.invalidated, stuck.key, stuck.file))
    }

    @Test fun theWordsPointToANewVaultAndNeverToExportingNow() {
        // The agent cannot export, so its words never mention one.
        val words = ResultWords.wordsFor("vault_key_invalidated")
        val text = words.why + " " + words.next
        // Review 2 WR-01: a version-1 key that went with the screen lock is answered with these words too.
        assertTrue(text, text.contains("A new fingerprint enrollment or a removed screen lock left the phone unable to unlock its vault"))
        assertTrue(text, text.contains("start a new vault in the FSB app on the phone"))
        assertFalse(text.contains("export"))
        assertFalse(text.contains(".kdbx"))
        assertFalse(text.contains("restore"))
        // The tab's new-vault panel may say to import an export saved earlier (binding answer 6), and nothing else
        // about exports: the locked file cannot be read, so exporting it now is impossible.
        val tab = source("shell/VaultTab.kt")
        val recovery = TestWords.english.text.filterKeys { it.startsWith("vault_recovery_") }.values.joinToString("\n") +
            tab.substringAfter("private fun RecoveryPanel(").substringBefore("\n}\n")
        val left = recovery.replace("then import a .kdbx file you exported earlier", "")
        for (word in listOf("export", "Export", ".kdbx", "restore")) assertFalse(word, left.contains(word))
        for (file in TestWords.english.every() + tab) assertFalse(Regex("(?i)export (it |your vault |the vault )?now").containsMatchIn(file))
        // A-05: an updated vault's key is lost another way than a new enrollment, such as a removed screen lock, so its
        // title names no fingerprint. It sits in Recovery, so the scan above reads it too. The enrollment words stay for
        // a vault not yet updated, and for the agent's vault_key_invalidated above.
        val lost = com.fullselfbrowsing.phone.shell.VaultCopy.Recovery.PANEL_TITLE_LOST
        assertFalse(lost, lost.contains("fingerprint", ignoreCase = true))
        assertTrue(recovery.contains(lost))
        assertTrue(com.fullselfbrowsing.phone.shell.VaultCopy.Recovery.PANEL_TITLE.contains("A new fingerprint enrollment"))
        val panelTitle = tab.substringAfter("private fun RecoveryPanel(").substringBefore("\n}\n")
        assertTrue(panelTitle.contains(
            "Text(if (status.wrapKind == WrapKind.Unlocked) VaultCopy.Recovery.PANEL_TITLE_LOST else VaultCopy.Recovery.PANEL_TITLE)"))
        // The tab offers the new vault only behind a confirm dialog that says the entries are deleted.
        val panel = tab.substringAfter("private fun RecoveryPanel(").substringBefore("\n}\n")
        val dialog = panel.substringAfter("AlertDialog(").substringBefore("dismissButton")
        assertTrue(dialog.contains("VaultCopy.Recovery.NEW_VAULT_BODY"))
        assertTrue(dialog.contains("VaultStore.startNewVault("))
        assertTrue(com.fullselfbrowsing.phone.shell.VaultCopy.Recovery.NEW_VAULT_BODY.contains("will be deleted"))
        val shell = File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/shell")
        val calls = shell.listFiles { file -> file.name.endsWith(".kt") }!!
            .sumOf { Regex("VaultStore\\.startNewVault\\(").findAll(it.readText()).count() }
        assertEquals(1, calls)
    }

    @Test fun importExportAndTheNudgeShowOnlyWhileTheKeyStillOpensTheVault() {
        // Binding answer 6: the new-vault panel points to an earlier export, never to exporting now.
        assertTrue(com.fullselfbrowsing.phone.shell.VaultCopy.Recovery.PANEL_BODY
            .contains("then import a .kdbx file you exported earlier"))
        val tab = source("shell/VaultTab.kt")
        val unlocked = tab.substringAfter("private fun UnlockedState(").substringBefore("\n}\n")
        assertTrue(unlocked.contains("val keyGone = status.recovery == VaultRecovery.Step.OfferNewVault"))
        assertTrue(unlocked.contains("val canTransfer = !keyGone &&"))
        // The import and export screens open only behind the guard, and nowhere else.
        val screens = unlocked.substringAfter("if (canTransfer && transfer != null) {").substringBefore("\n    }\n")
        assertTrue(screens.contains("Transfer.Import -> ImportPanel("))
        assertTrue(screens.contains("Transfer.Export -> ExportPanel("))
        assertEquals(1, Regex("ExportPanel\\(").findAll(tab).count())
        assertEquals(1, Regex("ImportPanel\\(").findAll(tab).count())
        // So are the two buttons and the nudge.
        val buttons = unlocked.substringAfter("if (canTransfer) {").substringBefore("\n    }\n")
        assertTrue(buttons.contains("Secondary(VaultCopy.IMPORT_KDBX"))
        assertTrue(buttons.contains("Secondary(VaultCopy.EXPORT_KDBX"))
        assertEquals(2, Regex("VaultCopy\\.(IMPORT|EXPORT)_KDBX").findAll(unlocked).count())
        assertTrue(unlocked.contains("val nudge = canTransfer &&"))
        assertTrue(unlocked.contains("BackupLine(status.backupAt, nudge)"))
        val line = tab.substringAfter("private fun BackupLine(").substringBefore("\n}\n")
        assertTrue(line.contains("if (nudge) {"))
        assertTrue(line.substringAfter("if (nudge) {").contains("VaultCopy.BACKUP_NUDGE_TITLE"))
        // The recovery panel itself never offers an export.
        val panel = tab.substringAfter("private fun RecoveryPanel(").substringBefore("\n}\n")
        assertFalse(panel.contains("EXPORT"))
        assertFalse(panel.contains("Transfer"))
    }

    @Test fun theStoreWiresTheRecoveryToTheKeystore() {
        val store = source("vault/VaultStore.kt")
        // A first write wraps under the unlocked-device key, and replaces that key only when it is unusable, through
        // replaceUnlockedKey: nothing is stored under it then, and no earlier entry is marked lost for it.
        val firstWrite = Regex(
            "VaultRecovery\\.firstWriteCipher\\(\\{ VaultKeyWrap\\.wrapOperation\\(context\\) \\}, " +
                "\\{ it is KeyPermanentlyInvalidatedException \\|\\| it is UnrecoverableKeyException \\}\\) \\{\\s+" +
                "replaceOrphanKey\\(context\\)\\s+\\}",
        )
        assertTrue(firstWrite.containsMatchIn(store))
        val replacing = store.substringAfter("it is UnrecoverableKeyException }) {").substringBefore("}")
        assertFalse(replacing.contains("markLegacyLost"))
        // Review IN-01: the replace runs on the vault thread, and only while no wrapped key is stored, read there.
        val orphan = store.substringAfter("private fun replaceOrphanKey(context: Context) = onVaultThread {").substringBefore("\n    }\n")
        assertTrue(orphan.trimStart().startsWith("if (!prefs(context).contains(VaultIndex.KEY)) VaultKeyWrap.replaceUnlockedKey(context)"))
        assertEquals(1, store.split("VaultKeyWrap.replaceUnlockedKey(").size - 1)
        val onThread = store.substringAfter("private fun <T> onVaultThread(work: () -> T): T {").substringBefore("\n    }\n")
        assertTrue(onThread.trimStart().startsWith("if (Thread.currentThread() === vaultThread) return work()"))
        assertTrue(onThread.contains("executor.submit(Callable { work() }).get()"))
        assertTrue(store.contains("Thread(null, task, \"fsb-vault\", VAULT_THREAD_STACK_BYTES).apply { isDaemon = true }.also { vaultThread = it }"))
        // So does marking the earlier entries lost, from the move as from a new vault.
        val mark = store.substringAfter("fun markLegacyLost(context: Context) {").substringBefore("\n    }\n")
        assertTrue(mark.contains("onVaultThread { markLegacyLostNow(app) }"))
        assertEquals(1, Regex("\\.edit\\(\\)\\.putBoolean\\(VaultIndex\\.LEGACY_LOST").findAll(store).count())
        assertTrue(store.substringAfter("private fun markLegacyLostNow(context: Context) {").substringBefore("\n    }\n")
            .contains("prefs(context).edit().putBoolean(VaultIndex.LEGACY_LOST, true).commit()"))
        // The reset runs on the vault thread.
        val reset = store.substringAfter("fun startNewVault(").substringBefore("\n    }\n")
        assertTrue(reset.contains("executor.execute"))
        assertTrue(reset.contains("VaultRecovery.startNew("))
        // Forgot PIN and Delete vault run on the vault thread too, through the reset that is always allowed, and
        // then delete the unlocked-device key and sweep the earlier one.
        val wipe = store.substringAfter("fun resetVault(").substringBefore("\n    }\n")
        assertTrue(wipe.contains("executor.execute"))
        val wiped = wipe.indexOf("VaultRecovery.reset(")
        assertTrue(wiped in 0 until wipe.indexOf("VaultKeyWrap.deleteUnlockedKey()"))
        assertTrue(wipe.indexOf("VaultKeyWrap.deleteUnlockedKey()") < wipe.indexOf("sweepNow(app)"))
        // Start a new vault retires the keys: the earlier entries are marked lost only when their key is
        // invalidated, then the unlocked-device key goes, then the earlier key is swept.
        val retire = store.substringAfter("private fun retireKeys(context: Context) {").substringBefore("\n    }\n")
        assertTrue(retire.indexOf("VaultKeyWrap.biometricInvalidated()") in 0 until retire.indexOf("markLegacyLostNow(context)"))
        assertTrue(retire.indexOf("markLegacyLostNow(context)") < retire.indexOf("VaultKeyWrap.deleteUnlockedKey()"))
        assertTrue(retire.indexOf("VaultKeyWrap.deleteUnlockedKey()") < retire.indexOf("sweepNow(context)"))
        assertTrue(store.contains("override fun replaceKey() = this@VaultStore.retireKeys(context)"))
        assertFalse(store.contains("private fun replaceKey("))
        // The recovery asks about the key the stored blob names.
        assertTrue(store.contains("override fun keyInvalidated(): Boolean = VaultKeyWrap.invalidated(prefs)"))
        assertTrue(store.substringAfter("fun recoveryStep(").substringBefore("\n    )\n").contains("VaultKeyWrap.invalidated(prefs(context))"))
        // A fresh unlocked-device key replaces the old one, which is deleted first. The earlier key is never made again.
        val wrap = source("vault/VaultKeyWrap.kt")
        val replace = wrap.substringAfter("fun replaceUnlockedKey(context: Context) {").substringBefore("\n    }\n")
        assertTrue(replace.indexOf("deleteEntry(UNLOCKED_ALIAS)") in 0 until replace.indexOf("unlockedKey(context, create = true)"))
        assertFalse(wrap.contains("KeyGenParameterSpec.Builder(BIOMETRIC_ALIAS"))
    }

    private fun source(name: String): String =
        File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/$name").readText()
}
