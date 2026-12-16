package com.fullselfbrowsing.phone.vault

import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import org.json.JSONObject
import java.security.KeyStore
import java.security.UnrecoverableKeyException
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The Keystore wrap of the vault file's 32-byte key. The Keystore key is the one the phone's earlier vault used,
 * alias fsb.phone.vault.aes, unchanged: AES-GCM-256, a strong biometric for every use. The wrapped key is stored
 * in prefs fsb-phone-vault under VaultIndex.KEY as {iv, data}, bound to WRAP_AAD.
 *
 * The cipher a prompt authenticates comes from wrapOperation or unwrapOperation; wrap and unwrap use it once,
 * after the prompt. A KeyPermanentlyInvalidatedException from cipher.init reaches the caller.
 */
internal object VaultKeyWrap {
    private const val KEY_ALIAS = "fsb.phone.vault.aes"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val TAG_BITS = 128

    /** A legacy entry's AAD always begins with its UUID, so a wrapped key can never pass for an entry. */
    const val WRAP_AAD = "fsb.phone.vault.key\nv1"

    internal fun key(create: Boolean): SecretKey {
        (keystore().getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        check(create)
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .setUserAuthenticationRequired(true)
                    .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
                    .build(),
            )
            generateKey()
        }
    }

    /** The ENCRYPT cipher for a first write, which wraps a new vault key. */
    fun wrapOperation(): Cipher =
        Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key(create = true)) }

    /**
     * Whether a new enrollment invalidated the Keystore key: a cipher no longer initializes with it, or the Keystore
     * refuses to hand the key out at all (UnrecoverableKeyException, which some keystores throw for an invalidated
     * key, as the tab's own fingerprint key reads it). Asks for no fingerprint. False when there is no key, and when
     * the Keystore fails in any other way, so nothing here ever throws.
     */
    fun invalidated(): Boolean {
        val key = try {
            keystore().getKey(KEY_ALIAS, null) as? SecretKey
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

    /**
     * Deletes the Keystore key and makes a new one with the same spec. Only for a key a new enrollment invalidated:
     * nothing the old key protected can be read again, with it or without it.
     */
    fun replaceKey() {
        keystore().deleteEntry(KEY_ALIAS)
        key(create = true)
    }

    private fun keystore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    /** The DECRYPT cipher for the stored wrapped key, with its IV. */
    fun unwrapOperation(prefs: SharedPreferences): Cipher {
        val wrapped = stored(prefs) ?: error("no wrapped vault key")
        return Cipher.getInstance(TRANSFORMATION).apply {
            init(Cipher.DECRYPT_MODE, key(create = false), GCMParameterSpec(TAG_BITS, wrapped.iv))
        }
    }

    /** The wrapped form of vaultKey, as stored. It is not committed here. */
    fun wrap(cipher: Cipher, vaultKey: ByteArray): String {
        cipher.updateAAD(WRAP_AAD.encodeToByteArray())
        val data = cipher.doFinal(vaultKey)
        val encoder = Base64.getEncoder()
        return JSONObject().put("iv", encoder.encodeToString(cipher.iv)).put("data", encoder.encodeToString(data)).toString()
    }

    /** The vault key. The caller zeroes the array when its operation ends. */
    fun unwrap(cipher: Cipher, prefs: SharedPreferences): ByteArray {
        val wrapped = stored(prefs) ?: error("no wrapped vault key")
        cipher.updateAAD(WRAP_AAD.encodeToByteArray())
        return cipher.doFinal(wrapped.data)
    }

    private class Wrapped(val iv: ByteArray, val data: ByteArray)

    private fun stored(prefs: SharedPreferences): Wrapped? {
        val text = prefs.getString(VaultIndex.KEY, null) ?: return null
        val json = JSONObject(text)
        val decoder = Base64.getDecoder()
        return Wrapped(decoder.decode(json.getString("iv")), decoder.decode(json.getString("data")))
    }
}
