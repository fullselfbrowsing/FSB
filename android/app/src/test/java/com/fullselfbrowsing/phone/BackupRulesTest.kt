package com.fullselfbrowsing.phone

import com.fullselfbrowsing.phone.bridge.PendingPair
import com.fullselfbrowsing.phone.indicator.KillSwitch
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.safety.AuditLog
import com.fullselfbrowsing.phone.vault.PhoneVault
import com.fullselfbrowsing.phone.vault.VaultFile
import com.fullselfbrowsing.phone.vault.VaultLock
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * What stays on this phone when it is backed up or moved to a new one. Built from the names the code uses,
 * so renaming one of these files fails here instead of quietly letting it move again.
 */
class BackupRulesTest {
    private val excludes = listOf(
        "file" to RecordingStore.DIRECTORY,
        "file" to KillSwitch.SESSION_FILE,
        "file" to PendingPair.FILE,
        "sharedpref" to PhoneVault.PREFS + ".xml",
        "sharedpref" to VaultLock.PREFS + ".xml",
        "file" to VaultFile.NAME,
        "file" to VaultFile.TEMP_NAME,
        "file" to AuditLog.FILE,
        "file" to AuditLog.TEMP,
        "file" to com.fullselfbrowsing.phone.record.DebugLog.DIRECTORY,
        "sharedpref" to com.fullselfbrowsing.phone.shell.PhoneSettings.PREFS + ".xml",
        "sharedpref" to com.fullselfbrowsing.phone.session.ProtectedSessionStore.PREFS + ".xml",
        "sharedpref" to com.fullselfbrowsing.phone.telemetry.TelemetryStore.PREFS + ".xml",
        "sharedpref" to com.fullselfbrowsing.phone.update.UpdateStore.PREFS + ".xml",
        "sharedpref" to com.fullselfbrowsing.phone.autopilot.OpenRouterAccount.PREFS + ".xml",
        "sharedpref" to com.fullselfbrowsing.phone.voice.VoiceLockStore.PREFS + ".xml",
    ).map { (domain, name) -> "<exclude domain=\"$domain\" path=\"$name\" />" }

    @Test fun theManifestDisablesBackupAndNamesBothRuleFiles() {
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        assertTrue(manifest.contains("android:allowBackup=\"false\""))
        assertTrue(manifest.contains("android:dataExtractionRules=\"@xml/data_extraction_rules\""))
        assertTrue(manifest.contains("android:fullBackupContent=\"@xml/backup_rules\""))
    }

    @Test fun recordingsThePairingAndTheVaultStayOffCloudBackupAndPhoneToPhoneTransfer() {
        val rules = repoFile("android/app/src/main/res/xml/data_extraction_rules.xml").readText()
        for (section in listOf("cloud-backup", "device-transfer")) {
            val body = rules.substringAfter("<$section>").substringBefore("</$section>")
            for (exclude in excludes) assertTrue("$section: $exclude", body.contains(exclude))
        }
    }

    @Test fun androidElevenReadsTheSameList() {
        val rules = repoFile("android/app/src/main/res/xml/backup_rules.xml").readText()
        for (exclude in excludes) assertTrue(exclude, rules.contains(exclude))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
