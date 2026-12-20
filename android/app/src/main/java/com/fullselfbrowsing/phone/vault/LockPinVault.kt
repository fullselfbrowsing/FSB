package com.fullselfbrowsing.phone.vault

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import org.json.JSONObject
import java.security.KeyStore
import java.security.MessageDigest
import java.security.UnrecoverableKeyException
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The one locked-usable copy of the vault's Lock screen PIN entry (quick task 261216-tr0, revision R2), so a protected
 * agent session can enter the PIN on the system bouncer when it wakes a securely-locked phone. Debug-only, opt-in, off
 * by default. The source of truth is the hidden, marked entry in the vault file ([DevicePinEntry]); the vault file
 * opens only while the phone is unlocked, and this copy is what the wake path reads while it is locked.
 *
 * Only the vault store's reconcile writes it ([sync], through VaultPorts.syncDevicePin at the end of every
 * VaultSequence.run that opened the file), on the fsb-vault thread. It holds the digits of exactly one live marked
 * entry, or nothing: a new vault, Forgot PIN and Delete vault remove it in the vault reset's own commit, a lost vault
 * key clears it ([clear]), and a write that fails removes it, so it never keeps an older PIN than the entry.
 *
 * The ciphertext lives in the vault's own prefs ([PhoneVault.PREFS]) under the reserved key [LOCKPIN], a dotted,
 * no-dash key that [VaultMigration.legacyKeys] never counts, so [PhoneVault.entries], fillCheck and list_credentials
 * never read it, and the prefs file is already out of backup and transfer.
 *
 * Its Keystore key is a DEDICATED alias, [KEY_ALIAS], not the vault's key: AES-256/GCM with
 * `setUserAuthenticationRequired(false)` and NO unlocked-device-required opt-in, so the wake path decrypts it with
 * no one present, including while the phone is locked. The owner accepted the trade (anything driving the FSB process
 * could unlock unattended); it is a conscious, debug-only deviation from the CLAUDE.md "Keystore plus biometric"
 * wording, recorded in the summary, and it is scoped to this copy alone. The agent still never sees the PIN.
 *
 * A cross-wake circuit breaker ([TRIPPED]) disables auto-unlock after a submitted PIN failed to unlock, bounding
 * wrong attempts across wakes; only the owner's own Vault-tab save of the entry resets it, in the same commit as the
 * copy. This object writes nothing to a log, the bridge, the audit log, the recording or the usage meter.
 */
internal object LockPinVault {
    private const val KEY_ALIAS = "fsb.phone.lockpin.aes"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val TAG_BITS = 128

    /** The reserved prefs key the PIN ciphertext lives under. Dotted and dash-free, so it is never a legacy entry. */
    const val LOCKPIN = "vault.lockpin"

    /** The reserved prefs key the cross-wake circuit breaker lives under. */
    const val TRIPPED = "vault.lockpin.tripped"

    /** Distinct from [VaultKeyWrap.WRAP_AAD] and from any entry AAD (which begins with a UUID): nothing cross-reads. */
    private const val PIN_AAD = "fsb.phone.lockpin\nv1"

    /**
     * Android device PINs are [MIN_PIN]..[MAX_PIN] digits, the entry's own rule ([DevicePinEntry.valid]). A PIN shorter
     * than the minimum is never valid, and one longer than the real one (or >16) can never match and would burn an
     * irreplaceable attempt, so [sync] writes no copy of a value outside it (IN-03).
     */
    const val MIN_PIN = DevicePinEntry.MIN_DIGITS
    const val MAX_PIN = DevicePinEntry.MAX_DIGITS

    /** Guards the get-or-create of [KEY_ALIAS] so two concurrent writers cannot both generate and orphan a ciphertext (IN-02). */
    private val keyLock = Any()

    /**
     * Brings the copy in line with the vault file's Lock screen PIN entry: [pin] is its digits (null when the file holds
     * no single valid entry, and always null in a release build), and [ownerSaved] says the run wrote the owner's own
     * Vault-tab save of that entry. Called only by the vault store's reconcile, on the fsb-vault thread; the caller owns
     * zeroing [pin]. False when the copy could not be brought in line, which then leaves no copy rather than an old one.
     * Never throws.
     */
    fun sync(context: Context, pin: CharArray?, ownerSaved: Boolean): Boolean =
        runCatching { sync(prefs(context), { key(create = true) }, pin, ownerSaved) }.getOrDefault(false)

    /** True when a PIN is stored AND decrypts under the no-auth key; a corrupt or key-mismatched value reads as not set (IN-01). */
    fun has(context: Context): Boolean = runCatching { has(prefs(context), key(create = false)) }.getOrDefault(false)

    /** Removes the stored PIN. The breaker is left as it is; only the owner's Vault-tab save resets it. */
    fun clear(context: Context): Boolean = runCatching { clear(prefs(context)) }.getOrDefault(false)

    /**
     * Decrypts the PIN on-device and hands the plaintext digits to [block], then zeroes them. False, with nothing
     * decrypted, when there is no PIN or the key/ciphertext cannot be read: never throws out to the caller.
     */
    fun use(context: Context, block: (CharArray) -> Boolean): Boolean =
        runCatching { use(prefs(context), key(create = false), block) }.getOrDefault(false)

    /** Disables auto-unlock until the owner saves the Lock screen PIN entry again (TR0-CIRCUIT-BREAKER). */
    fun tripBreaker(context: Context) {
        runCatching { tripBreaker(prefs(context)) }
    }

    /** True while auto-unlock is latched off by a submitted PIN that failed to unlock. */
    fun breakerTripped(context: Context): Boolean = runCatching { breakerTripped(prefs(context)) }.getOrDefault(false)

    // The prefs-level operations, so the copy, the breaker and the round-trip are unit-testable with MemoryPrefs and a
    // plain JCE AES key (AndroidKeyStore is not available in a unit test).

    /**
     * [sync]'s work. An absent or invalid [pin] removes the copy in one commit when there is one, leaves [TRIPPED] alone,
     * and asks [key] nothing. A valid one is compared with the copy, which counts as different when it will not
     * decrypt; one editor then writes the new ciphertext only when it differs or is absent, and removes [TRIPPED] when
     * [ownerSaved], and commits only when it changes something.
     *
     * Fail closed (W1, I-d): when [key] or [encode] throws, or the commit answers false (Android's commit keeps the
     * change in memory when its disk write fails), the copy is removed in its own commit and the answer is false, so the
     * copy either holds this PIN or is absent, never an older one. [TRIPPED] is left as it is then. The digits' byte
     * copy is zeroed whatever happens.
     */
    internal fun sync(prefs: SharedPreferences, key: () -> SecretKey, pin: CharArray?, ownerSaved: Boolean): Boolean {
        if (pin == null || !DevicePinEntry.valid(pin)) {
            return if (has(prefs)) prefs.edit().remove(LOCKPIN).commit() else true
        }
        val plain = ByteArray(pin.size) { pin[it].code.toByte() }
        // True once the stored copy is known to hold plain; otherwise the finally removes it.
        var held = false
        try {
            val secret = key()
            val same = holds(prefs, secret, plain)
            held = same
            val reset = ownerSaved && runCatching { prefs.contains(TRIPPED) }.getOrDefault(true)
            if (same && !reset) return true
            val edit = prefs.edit()
            if (!same) edit.putString(LOCKPIN, encode(secret, plain))
            if (reset) edit.remove(TRIPPED)
            val committed = edit.commit()
            if (committed) held = true
            return committed
        } catch (_: Exception) {
            return false
        } finally {
            plain.fill(0)
            if (!held) runCatching { prefs.edit().remove(LOCKPIN).commit() }
        }
    }

    /** Whether the stored copy decrypts under key to plain. A copy that will not decrypt holds nothing; zeroed after. */
    private fun holds(prefs: SharedPreferences, key: SecretKey, plain: ByteArray): Boolean {
        val text = runCatching { prefs.getString(LOCKPIN, null) }.getOrNull() ?: return false
        val current = runCatching { decode(key, text) }.getOrNull() ?: return false
        return try {
            MessageDigest.isEqual(current, plain)
        } finally {
            current.fill(0)
        }
    }

    /** Presence only: a value is stored under the reserved key. See the key-taking overload for present-AND-valid (IN-01). */
    internal fun has(prefs: SharedPreferences): Boolean =
        runCatching { prefs.getString(LOCKPIN, null) }.getOrNull() != null

    /**
     * IN-01: present AND decryptable. A corrupt ciphertext, or a key that was replaced (e.g. a Keystore reset), reads as
     * not set, so Settings never shows "Saved" for a dead PIN and auto-unlock is never enabled on one. The no-auth key
     * means this probe prompts no one.
     */
    internal fun has(prefs: SharedPreferences, key: SecretKey): Boolean {
        val text = runCatching { prefs.getString(LOCKPIN, null) }.getOrNull() ?: return false
        val plain = runCatching { decode(key, text) }.getOrNull() ?: return false
        plain.fill(0)
        return true
    }

    internal fun clear(prefs: SharedPreferences): Boolean = prefs.edit().remove(LOCKPIN).commit()

    internal fun use(prefs: SharedPreferences, key: SecretKey, block: (CharArray) -> Boolean): Boolean {
        val text = runCatching { prefs.getString(LOCKPIN, null) }.getOrNull() ?: return false
        val plain = runCatching { decode(key, text) }.getOrNull() ?: return false
        val digits = CharArray(plain.size) { plain[it].toInt().toChar() }
        return try {
            block(digits)
        } finally {
            plain.fill(0)
            digits.fill('\u0000')
        }
    }

    internal fun tripBreaker(prefs: SharedPreferences): Boolean = prefs.edit().putBoolean(TRIPPED, true).commit()

    internal fun breakerTripped(prefs: SharedPreferences): Boolean =
        runCatching { prefs.getBoolean(TRIPPED, false) }.getOrDefault(false)

    internal fun resetBreaker(prefs: SharedPreferences): Boolean = prefs.edit().remove(TRIPPED).commit()

    /** The ciphertext of [plain] as `{iv, data}` base64 JSON, bound to [PIN_AAD]. The GCM IV is the key's own. */
    internal fun encode(key: SecretKey, plain: ByteArray): String {
        val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key) }
        cipher.updateAAD(PIN_AAD.encodeToByteArray())
        val data = cipher.doFinal(plain)
        val encoder = Base64.getEncoder()
        return JSONObject()
            .put("iv", encoder.encodeToString(cipher.iv))
            .put("data", encoder.encodeToString(data))
            .toString()
    }

    /** The plaintext of [text]. Throws on a tampered byte or a wrong AAD (AEADBadTagException); the caller zeroes it. */
    internal fun decode(key: SecretKey, text: String): ByteArray {
        val json = JSONObject(text)
        val decoder = Base64.getDecoder()
        val iv = decoder.decode(json.getString("iv"))
        val data = decoder.decode(json.getString("data"))
        val cipher = Cipher.getInstance(TRANSFORMATION).apply {
            init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, iv))
        }
        cipher.updateAAD(PIN_AAD.encodeToByteArray())
        return cipher.doFinal(data)
    }

    /**
     * The no-auth Keystore key, made on the first sync that writes a copy. AES-256/GCM,
     * `setUserAuthenticationRequired(false)`, and it deliberately omits the unlocked-device-required opt-in, which would
     * re-lock the key while the phone is locked and defeat the wake-while-locked decrypt. TEE-backed; no StrongBox. A
     * new biometric enrolment does not invalidate a no-auth key, but [UnrecoverableKeyException] /
     * [KeyPermanentlyInvalidatedException] are caught defensively so a read of a broken key reads as "no PIN" rather
     * than a crash.
     */
    internal fun key(create: Boolean): SecretKey {
        loadKey()?.let { return it }
        check(create)
        // IN-02: synchronize the get-or-create so two concurrent writers cannot both generateKey() and orphan the first
        // ciphertext (which would then read back as "no PIN"). Re-check inside the lock in case a peer just created it.
        synchronized(keyLock) {
            loadKey()?.let { return it }
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(
                    KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .setUserAuthenticationRequired(false)
                        .build(),
                )
                generateKey()
            }
        }
    }

    /** The existing no-auth key, or null when the alias is absent or broken (invalidated / unrecoverable). */
    private fun loadKey(): SecretKey? = try {
        keystore().getKey(KEY_ALIAS, null) as? SecretKey
    } catch (_: UnrecoverableKeyException) {
        null
    } catch (_: KeyPermanentlyInvalidatedException) {
        null
    }

    private fun keystore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun prefs(context: Context): SharedPreferences =
        context.getSharedPreferences(PhoneVault.PREFS, Context.MODE_PRIVATE)
}
