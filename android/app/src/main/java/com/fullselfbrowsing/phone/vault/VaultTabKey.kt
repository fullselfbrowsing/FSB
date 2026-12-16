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
 * The key protects nothing: the token and its output are thrown away and nothing is kept, so neither the key nor the
 * PIN ever stands between anyone and a secret. Every value in the vault still needs its own biometric through the
 * vault file's key. The setting that says the unlock is on lives with the PIN lock, not here.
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

    /** The one thread for create, delete, cipher and invalidated. */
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

    /** Whether the key exists and a new enrollment invalidated it. Asks for no fingerprint. */
    fun invalidated(): Boolean {
        val key = try {
            keystore().getKey(ALIAS, null) as? SecretKey
        } catch (_: UnrecoverableKeyException) {
            return true
        } catch (_: Exception) {
            return false
        } ?: return false
        return try {
            Cipher.getInstance(TRANSFORMATION).init(Cipher.ENCRYPT_MODE, key)
            false
        } catch (_: KeyPermanentlyInvalidatedException) {
            true
        } catch (_: Exception) {
            false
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
