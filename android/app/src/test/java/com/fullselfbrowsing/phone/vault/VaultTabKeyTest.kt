package com.fullselfbrowsing.phone.vault

import com.fullselfbrowsing.phone.shell.SettingsCopy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Vault tab's fingerprint unlock key (amendment 18), read from its source, since a JVM has no Android Keystore:
 * a strong-biometric key for every use that a new enrollment invalidates, encrypt only, which stores nothing and
 * touches neither the PIN nor the vault file's key.
 */
class VaultTabKeyTest {
    private val root = "android/app/src/main/java/com/fullselfbrowsing/phone"

    @Test fun theKeyNeedsAStrongBiometricEveryTimeAndANewEnrollmentInvalidatesIt() {
        assertEquals("fsb.phone.vault.tab", VaultTabKey.ALIAS)
        val key = source("vault/VaultTabKey.kt")
        for (expression in listOf(
            "const val ALIAS = \"fsb.phone.vault.tab\"",
            "KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT)",
            ".setBlockModes(KeyProperties.BLOCK_MODE_GCM)",
            ".setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)",
            ".setKeySize(256)",
            ".setUserAuthenticationRequired(true)",
            ".setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)",
            ".setInvalidatedByBiometricEnrollment(true)",
            "\"AndroidKeyStore\"",
            "\"AES/GCM/NoPadding\"",
        )) assertTrue(expression, key.contains(expression))
        // Encrypt only: it never decrypts anything.
        for (name in listOf("PURPOSE_DECRYPT", "DECRYPT_MODE", "AUTH_DEVICE_CREDENTIAL", "BIOMETRIC_WEAK")) {
            assertFalse("VaultTabKey.kt names $name", key.contains(name))
        }
        // Only Class 3 counts as available.
        assertTrue(key.contains("canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS"))
    }

    @Test fun anInvalidatedOrMissingKeyGivesNoCipher() {
        val key = source("vault/VaultTabKey.kt")
        val cipher = key.substringAfter("fun cipher(): Cipher? {").substringBefore("\n    }\n")
        assertTrue(cipher.contains("init(Cipher.ENCRYPT_MODE, key)"))
        assertTrue(cipher.contains("catch (_: KeyPermanentlyInvalidatedException)"))
        assertTrue(cipher.contains("?: return null"))
        assertTrue(cipher.contains("catch (_: UnrecoverableKeyException)"))
        // No separate probe: it began a Keystore operation only to drop it, and cipher() already answers the same.
        assertFalse(key.contains("fun invalidated()"))
        // A new key replaces any old one.
        val create = key.substringAfter("fun create() {").substringBefore("\n    }\n")
        assertTrue(create.indexOf("delete()") in 0 until create.indexOf("generateKey()"))
    }

    @Test fun theProofEncryptsAFixedTokenAndKeepsNothing() {
        val key = source("vault/VaultTabKey.kt")
        assertTrue(key.contains("\"fsb.vault.tab.v1\".encodeToByteArray()"))
        assertEquals(16, "fsb.vault.tab.v1".encodeToByteArray().size)
        val proved = key.substringAfter("fun proved(cipher: Cipher): Boolean").substringBefore("\n\n")
        assertTrue(proved.contains("cipher.doFinal(TOKEN).fill(0)"))
        // It stores nothing: no prefs, no file, no encoding of an output to keep.
        for (name in listOf("SharedPreferences", "putString", "Base64", "getSharedPreferences", "File(", "openFileOutput")) {
            assertFalse("VaultTabKey.kt names $name", key.contains(name))
        }
        for (name in listOf("Log.", "println", "printStackTrace", "AuditLog")) {
            assertFalse("VaultTabKey.kt names $name", key.contains(name))
        }
        // Every Keystore call runs on the key's own thread.
        assertTrue(key.contains("\"fsb-vault-tab-key\""))
        assertTrue(key.contains("val thread: CoroutineDispatcher = worker.asCoroutineDispatcher()"))
        assertTrue(key.contains("worker.execute { delete() }"))
    }

    @Test fun theTabKeyNeverMeetsThePinOrTheVaultFilesKey() {
        val key = source("vault/VaultTabKey.kt")
        for (name in listOf("VaultLock", "pbkdf2", "VaultKeyWrap", "VaultStore", "VaultFile", "VaultIndex", "fsb.phone.vault.aes",
            "fsb.phone.vault.key")) {
            assertFalse("VaultTabKey.kt names $name", key.contains(name))
        }
        for (name in listOf("VaultLock.kt", "VaultKeyWrap.kt", "VaultStore.kt", "VaultSequence.kt", "VaultFile.kt", "VaultController.kt",
            "VaultRewrap.kt")) {
            assertFalse("$name names VaultTabKey", source("vault/$name").contains("VaultTabKey"))
        }
    }

    @Test fun everyOtherPromptKeepsItsCancelButton() {
        val biometric = source("vault/VaultBiometric.kt")
        assertTrue(biometric.contains("negative: String = SettingsCopy.CANCEL,"))
        assertEquals("Cancel", SettingsCopy.CANCEL)
        assertTrue(biometric.contains(".setNegativeButton(negative, activity.mainExecutor)"))
        assertTrue(biometric.contains(".setAllowedAuthenticators(BIOMETRIC_STRONG)"))
        // The fill and the tab's operations pass no negative text, so theirs still reads Cancel.
        for (name in listOf("vault/VaultController.kt", "shell/VaultScreenOps.kt")) {
            val text = source(name)
            assertFalse(name, text.contains("USE_PIN"))
            assertFalse(name, text.contains("negative"))
        }
    }

    private fun source(name: String): String = File(repo(), "$root/$name").readText()

    private fun repo(): String = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
}
