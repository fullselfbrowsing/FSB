package com.fullselfbrowsing.phone.vault

import android.app.KeyguardManager
import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import org.json.JSONObject
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.UnrecoverableKeyException
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The Keystore wrap of the vault file's 32-byte key. Two Keystore keys, and the stored JSON's "v" says which one
 * wraps it (VaultRewrap.kindOf), never which alias exists:
 * - fsb.phone.vault.aes, the earlier vault's key: AES-GCM-256, a strong biometric for every use. It is never made
 *   again. It reads a version-1 blob, {iv, data} with no "v", behind a prompt in the Vault tab, and the earlier
 *   per-entry vault's entries (PhoneVault.decryptOperation), so it stays while a readable one is left.
 * - fsb.phone.vault.key: AES-GCM-256, usable only while the phone is unlocked, with no prompt. Every wrap from now
 *   on is made with it, as {"v":2, iv, data}: a brand-new vault's first write, and the one-time update.
 *
 * The unlocked-device key is made and used only while the phone has a secure screen lock (secure): on Android 15
 * and later a phone with none is never locked, so the key would be usable at any time. The stored key sits in
 * prefs fsb-phone-vault under VaultIndex.KEY, bound to WRAP_AAD whichever key wraps it.
 */
internal object VaultKeyWrap {
    private const val BIOMETRIC_ALIAS = "fsb.phone.vault.aes"
    private const val UNLOCKED_ALIAS = "fsb.phone.vault.key"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val TAG_BITS = 128
    private const val PROBE_BYTES = 32

    /** A legacy entry's AAD always begins with its UUID, so a wrapped key can never pass for an entry. */
    const val WRAP_AAD = "fsb.phone.vault.key\nv1"

    /** Whether the phone has a secure screen lock: a PIN, pattern or password. */
    fun secure(context: Context): Boolean =
        context.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true

    /** Which key wraps the stored vault key. Unknown when the prefs cannot be read. */
    fun kind(prefs: SharedPreferences): WrapKind =
        runCatching { VaultRewrap.kindOf(prefs.getString(VaultIndex.KEY, null)) }.getOrDefault(WrapKind.Unknown)

    /**
     * The earlier vault's key. Never made here: VaultKeyLostException when it is missing, so a vault not yet updated
     * whose key went with the screen lock says it is lost, not that biometrics are unavailable (review 2 WR-01).
     */
    fun biometricKey(): SecretKey =
        keystore().getKey(BIOMETRIC_ALIAS, null) as? SecretKey ?: throw VaultKeyLostException()

    /**
     * The unlocked-device key, only while the phone has a secure screen lock. With create, a missing key is made,
     * then proved with one wrap and one unwrap of a throwaway array; a key the phone will not make or use is
     * deleted, and VaultKeyRefusedException says so. Nothing ever falls back to a key usable while locked.
     */
    fun unlockedKey(context: Context, create: Boolean): SecretKey? {
        if (!secure(context)) throw NoScreenLockException()
        (keystore().getKey(UNLOCKED_ALIAS, null) as? SecretKey)?.let { return it }
        if (!create) return null
        return try {
            val made = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(
                    KeyGenParameterSpec.Builder(UNLOCKED_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .setUnlockedDeviceRequired(true)
                        .build(),
                )
                generateKey()
            }
            check(roundTrips(made)) { "the new vault key did not round trip" }
            made
        } catch (error: Exception) {
            deleteUnlockedKey()
            throw VaultKeyRefusedException(error)
        }
    }

    /** One wrap and one unwrap of a throwaway array under key, bound to WRAP_AAD as a real wrap is. */
    private fun roundTrips(key: SecretKey): Boolean {
        val probe = ByteArray(PROBE_BYTES).also(SecureRandom()::nextBytes)
        var back: ByteArray? = null
        try {
            val seal = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key) }
            seal.updateAAD(WRAP_AAD.encodeToByteArray())
            val sealed = seal.doFinal(probe)
            val open = Cipher.getInstance(TRANSFORMATION).apply {
                init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, seal.iv))
            }
            open.updateAAD(WRAP_AAD.encodeToByteArray())
            back = open.doFinal(sealed)
            return MessageDigest.isEqual(back, probe)
        } finally {
            probe.fill(0)
            back?.fill(0)
        }
    }

    /** The ENCRYPT cipher that wraps a vault key: always the unlocked-device key, made when missing. */
    fun wrapOperation(context: Context): Cipher {
        val key = unlockedKey(context, create = true) ?: throw VaultKeyRefusedException()
        return Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key) }
    }

    /**
     * The DECRYPT cipher for the stored wrapped key, with its IV, under the key its "v" names. A version-1 blob gets
     * the biometric key's cipher, which a prompt must release, and a KeyPermanentlyInvalidatedException from its
     * init reaches the caller. A version-2 blob gets the unlocked-device key's, with no prompt; a missing key is
     * VaultKeyLostException, and a getKey that throws reaches the caller as it is. Anything else is unreadable.
     */
    fun unwrapOperation(context: Context, prefs: SharedPreferences): Cipher {
        val text = prefs.getString(VaultIndex.KEY, null) ?: error("no wrapped vault key")
        val key = when (VaultRewrap.kindOf(text)) {
            WrapKind.Biometric -> biometricKey()
            WrapKind.Unlocked -> unlockedKey(context, create = false) ?: throw VaultKeyLostException()
            else -> error("unreadable wrapped vault key")
        }
        val wrapped = parsed(text)
        return Cipher.getInstance(TRANSFORMATION).apply {
            init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, wrapped.iv))
        }
    }

    /** The vault key from a version-2 blob that is not stored yet, with the unlocked-device key. The caller zeroes it. */
    fun unwrapBlob(context: Context, blob: String): ByteArray {
        val wrapped = parsed(blob)
        val key = unlockedKey(context, create = false) ?: throw VaultKeyLostException()
        val cipher = Cipher.getInstance(TRANSFORMATION).apply {
            init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, wrapped.iv))
        }
        cipher.updateAAD(WRAP_AAD.encodeToByteArray())
        return cipher.doFinal(wrapped.data)
    }

    /** The wrapped form of vaultKey, as stored: {"v":2, iv, data}, since only the unlocked-device key wraps. Not committed here. */
    fun wrap(cipher: Cipher, vaultKey: ByteArray): String {
        cipher.updateAAD(WRAP_AAD.encodeToByteArray())
        val data = cipher.doFinal(vaultKey)
        val encoder = Base64.getEncoder()
        return JSONObject()
            .put("v", 2)
            .put("iv", encoder.encodeToString(cipher.iv))
            .put("data", encoder.encodeToString(data))
            .toString()
    }

    /** The vault key. The caller zeroes the array when its operation ends. */
    fun unwrap(cipher: Cipher, prefs: SharedPreferences): ByteArray {
        val wrapped = stored(prefs) ?: error("no wrapped vault key")
        cipher.updateAAD(WRAP_AAD.encodeToByteArray())
        return cipher.doFinal(wrapped.data)
    }

    /**
     * Whether a new enrollment invalidated the earlier vault's key: a cipher no longer initializes with it, or the
     * Keystore refuses to hand the key out at all (UnrecoverableKeyException, which some keystores throw for an
     * invalidated key, as the tab's own fingerprint key reads it). Asks for no fingerprint. False when there is no
     * key, and when the Keystore fails in any other way, so nothing here ever throws.
     */
    fun biometricInvalidated(): Boolean {
        val key = try {
            keystore().getKey(BIOMETRIC_ALIAS, null) as? SecretKey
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
     * Whether the unlocked-device key is gone: getKey finds no key under its alias, which is how AOSP answers a
     * missing key, as when Android 12 to 14 delete it with the screen lock. Any exception, UnrecoverableKeyException
     * among them, is the Keystore failing to answer, not a loss, so it is false: a vault is never offered for deletion
     * because the Keystore was busy or restarting (review WR-01). getKey only, so it works on a locked phone and with
     * no screen lock. Never throws.
     */
    fun unlockedKeyGone(): Boolean = try {
        keystore().getKey(UNLOCKED_ALIAS, null) !is SecretKey
    } catch (_: Exception) {
        false
    }

    /**
     * Whether the earlier vault's key is gone: getKey finds no key under fsb.phone.vault.aes, which is how AOSP answers
     * a missing key, as after the screen lock was removed. Any exception is the Keystore failing to answer, not a loss,
     * so it is false. getKey only. Never throws.
     */
    fun biometricKeyGone(): Boolean = try {
        keystore().getKey(BIOMETRIC_ALIAS, null) !is SecretKey
    } catch (_: Exception) {
        false
    }

    /**
     * Whether a version-1 vault's key is lost for good: gone, or invalidated by a new enrollment. Nothing else can
     * open a version-1 blob, so the update can never run over it either (review 2 WR-01). Never throws.
     */
    fun biometricLost(): Boolean = biometricKeyGone() || biometricInvalidated()

    /**
     * Whether the key the stored blob names is gone for good. Version 2: unlockedKeyGone. No enrollment invalidates a
     * key that asks for no authentication, and a Keystore failure of any other kind, a locked phone among them, is
     * never a lost key. Version 1: biometricLost, since a blob whose key is gone opens nowhere (review 2 WR-01), and
     * biometricInvalidated, where some keystores report an enrollment's invalidation as UnrecoverableKeyException.
     * Nothing stored: biometricInvalidated only, since a missing old key then means no earlier entries needed it.
     * Unknown: false. Never throws.
     */
    fun invalidated(prefs: SharedPreferences): Boolean = when (kind(prefs)) {
        WrapKind.Unlocked -> unlockedKeyGone()
        WrapKind.Biometric -> biometricLost()
        WrapKind.None -> biometricInvalidated()
        WrapKind.Unknown -> false
    }

    /**
     * Deletes the unlocked-device key and makes a fresh one. Only for a first write whose key is unusable: nothing is
     * stored under it then, so nothing is lost.
     */
    fun replaceUnlockedKey(context: Context) {
        keystore().deleteEntry(UNLOCKED_ALIAS)
        unlockedKey(context, create = true)
    }

    /** Deletes the unlocked-device key, if there is one. Never throws. */
    fun deleteUnlockedKey() {
        runCatching { keystore().deleteEntry(UNLOCKED_ALIAS) }
    }

    /** Deletes the earlier vault's key, if there is one. Never throws. */
    fun deleteBiometricKey() {
        runCatching { keystore().deleteEntry(BIOMETRIC_ALIAS) }
    }

    private fun keystore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private class Wrapped(val iv: ByteArray, val data: ByteArray)

    private fun parsed(text: String): Wrapped {
        val json = JSONObject(text)
        val decoder = Base64.getDecoder()
        return Wrapped(decoder.decode(json.getString("iv")), decoder.decode(json.getString("data")))
    }

    private fun stored(prefs: SharedPreferences): Wrapped? {
        val text = prefs.getString(VaultIndex.KEY, null) ?: return null
        return parsed(text)
    }
}
