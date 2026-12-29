package com.fullselfbrowsing.phone.vault

import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.asCoroutineDispatcher
import java.security.KeyStore
import java.security.UnrecoverableKeyException
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * The proof behind the Vault tab's optional fingerprint unlock (amendment 18). A Keystore key, alias
 * fsb.phone.vault.tab, that a strong (Class 3) biometric must authorize for every use: AES-GCM-256, encrypt only,
 * invalidated by a new enrollment. A prompt over cipher() that succeeds and then encrypts a fixed token is the proof
 * that the owner's fingerprint was read.
 *
 * The key encrypts no data: the token and its output are thrown away and nothing is kept. Every value in the vault
 * is read through the vault file's key. Once the vault is updated (2026-12-16, quick task 261216-pn6) that needs no
 * fingerprint while the phone is unlocked, so this unlock, or the PIN, is the gate in front of Show and Export; on a
 * vault not yet updated each operation still asks for one biometric as well. Root on an unlocked phone can use the
 * vault file's key without passing this gate, as it can crack the PIN's hash (review IN-05). The setting that says
 * the unlock is on lives with the PIN lock, not here.
 *
 * Every call that reaches the Keystore runs on this object's one thread (thread, deleteLater), never on main, and
 * in the order it was asked for.
 */
internal object VaultTabKey {
    const val ALIAS = "fsb.phone.vault.tab"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"

    /** The fixed 16 bytes the authorized cipher encrypts. Not a secret. */
    private val TOKEN = "fsb.vault.tab.v1".encodeToByteArray()

    private val worker = Executors.newSingleThreadExecutor { task -> Thread(task, "fsb-vault-tab-key").apply { isDaemon = true } }

    /** The one thread for create, delete, cipher and the proof. */
    val thread: CoroutineDispatcher = worker.asCoroutineDispatcher()

    /**
     * Whether the phone can prompt for a strong biometric now: one is enrolled and the sensor works. Samsung's face
     * unlock is Class 2, so on a Galaxy this means a fingerprint.
     */
    fun available(context: Context): Boolean = runCatching {
        context.getSystemService(BiometricManager::class.java)?.canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS
    }.getOrDefault(false)

    /** Makes a new key under ALIAS, replacing any old one. Throws when no strong biometric is enrolled. */
    fun create() {
        delete()
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .setUserAuthenticationRequired(true)
                    .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
                    .setInvalidatedByBiometricEnrollment(true)
                    .build(),
            )
            generateKey()
        }
    }

    /** Deletes the key. Nothing happens when there is none, or when the Keystore refuses. */
    fun delete() {
        runCatching {
            val store = keystore()
            if (store.containsAlias(ALIAS)) store.deleteEntry(ALIAS)
        }
    }

    /** Deletes the key on its thread, after every call already asked for. */
    fun deleteLater() {
        worker.execute { delete() }
    }

    /**
     * The ENCRYPT cipher for one prompt. Null when there is no key, or when a new enrollment, or the removal of every
     * fingerprint, invalidated it. Any other failure reaches the caller.
     */
    fun cipher(): Cipher? {
        val key = try {
            keystore().getKey(ALIAS, null) as? SecretKey
        } catch (_: UnrecoverableKeyException) {
            null
        } ?: return null
        return try {
            Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key) }
        } catch (_: KeyPermanentlyInvalidatedException) {
            null
        }
    }

    /** The proof: the cipher a prompt authorized encrypts the token. The output is zeroed and dropped. */
    fun proved(cipher: Cipher): Boolean = try {
        cipher.doFinal(TOKEN).fill(0)
        true
    } catch (_: Exception) {
        false
    }

    private fun keystore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
}
