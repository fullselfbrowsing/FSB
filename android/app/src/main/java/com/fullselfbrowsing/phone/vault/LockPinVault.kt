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
 * agent session can enter the PIN on the system bouncer when it wakes a securely-locked phone. Opt-in and off by
 * default, in every build (the owner's choice, 2026-12-21). The source of truth is the marked entry in the vault file ([DevicePinEntry]); the vault file
 * opens only while the phone is unlocked, and this copy is what the wake path reads while it is locked.
 *
 * Every rule fails closed: when unsure, the copy is removed, which the owner recovers by saving again; a PIN that may
 * be wrong is never kept or written (review 2, fix pass 1).
 * - Only an explicit owner action on this phone sets or changes it ([arm], D1): the Vault tab's save of the entry, or
 *   turning on Let the agent unlock this phone. Every automatic reconcile ([keepOrClear], [before]) keeps a
 *   copy that already equals the file's one valid entry, or removes it; it never writes one.
 * - It exists only while that switch is on, on a phone with a secure screen lock (D2, D5). The
 *   caller says so in allowed; anything else removes it.
 * - Before a write that may change the entry, the copy is kept only when it already holds the new PIN ([before],
 *   CR-01), so a process death between the file write and the owner's [arm] leaves no copy, never the old PIN.
 * - Its JSON names [VERSION] and its ciphertext is bound to that version, so a copy an older build wrote (plan 1's
 *   Settings field) never decrypts here, reads as no PIN, and is removed at the first reconcile (D6).
 * Every write of the copy runs on the fsb-vault thread, except the removals the switch turned off and a lost key make.
 *
 * The ciphertext lives in the vault's own prefs ([PhoneVault.PREFS]) under the reserved key [LOCKPIN], a dotted,
 * no-dash key that [VaultMigration.legacyKeys] never counts, so [PhoneVault.entries], fillCheck and list_credentials
 * never read it, and the prefs file is already out of backup and transfer.
 *
 * Its Keystore key is a DEDICATED alias, [KEY_ALIAS], not the vault's key: AES-256/GCM with
 * `setUserAuthenticationRequired(false)` and NO unlocked-device-required opt-in, so the wake path decrypts it with
 * no one present, including while the phone is locked. The owner accepted the trade (anything driving the FSB process
 * could unlock unattended); it is a conscious deviation from the CLAUDE.md "Keystore plus biometric"
 * wording, recorded in the summary, and it is scoped to this copy alone. The agent still never sees the PIN.
 *
 * A cross-wake circuit breaker ([TRIPPED]) disables auto-unlock after a submitted PIN failed to unlock, bounding
 * wrong attempts across wakes. A trip keeps the copy, so the PIN that failed is the one a later save is compared with,
 * and no new hash is stored (D3). Only the Vault tab resets it: a save of a different PIN, or Use it anyway. This object
 * writes nothing to a log, the bridge, the audit log, the recording or the usage meter.
 */
internal object LockPinVault {
    private const val KEY_ALIAS = "fsb.phone.lockpin.aes"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val TAG_BITS = 128

    /** The reserved prefs key the PIN ciphertext lives under. Dotted and dash-free, so it is never a legacy entry. */
    const val LOCKPIN = "vault.lockpin"

    /** The reserved prefs key the cross-wake circuit breaker lives under. */
    const val TRIPPED = "vault.lockpin.tripped"

    /** The version this build's writer marks the copy with, in its JSON as "v" and in its AAD (D6). */
    const val VERSION = 2

    /**
     * Distinct from [VaultKeyWrap.WRAP_AAD] and from any entry AAD (which begins with a UUID): nothing cross-reads. It
     * names [VERSION], so a copy written under plan 1's "v1" AAD never decrypts here.
     */
    private const val PIN_AAD = "fsb.phone.lockpin\nv2"

    /**
     * Android device PINs are [MIN_PIN]..[MAX_PIN] digits, the entry's own rule ([DevicePinEntry.valid]). A PIN shorter
     * than the minimum is never valid, and one longer than the real one (or >16) can never match and would burn an
     * irreplaceable attempt, so no copy is written of a value outside it (IN-03).
     */
    const val MIN_PIN = DevicePinEntry.MIN_DIGITS
    const val MAX_PIN = DevicePinEntry.MAX_DIGITS

    /** Guards the get-or-create of [KEY_ALIAS] so two concurrent writers cannot both generate and orphan a ciphertext (IN-02). */
    private val keyLock = Any()

    /**
     * The process's generations of the copy and the breaker (review 2A WR-06, IN-06), held in memory and moved only under
     * their own lock, together with the prefs commits they describe. [owner] moves each time an owner's action writes the
     * copy, so a removal queued before it never wipes it; [trips] moves at every trip, so an owner's save resets only
     * the trip it read before its write. A new process starts both again, and nothing queued in the old one outlives it.
     */
    class Generation {
        var owner = 0L
            internal set
        var trips = 0L
            internal set
    }

    private val generation = Generation()

    /** The owner generation now, read before a removal is queued off the vault thread ([clearUnlessOwnerWroteSince]). */
    fun ownerGeneration(): Long = synchronized(generation) { generation.owner }

    /**
     * Keeps the copy only when it already holds the PIN of the file's one valid marked entry, else removes it; never
     * writes one (D1). [allowed] is the switch on and a secure screen lock (D2, D5); without it the
     * copy goes. [pin] is read only when there is a copy to compare, so a phone with none decrypts
     * nothing; its array is zeroed here. Called by every run that opened the file, at its end. False when a removal
     * did not commit. Never throws.
     */
    fun keepOrClear(context: Context, allowed: Boolean, pin: () -> CharArray?): Boolean =
        guarded(context) { keepOrClear(it, { key(create = false) }, allowed, pin, generation) }

    /**
     * Before a write that may change the file's Lock screen PIN entry (review 2A CR-01): as [keepOrClear], against the
     * database about to be written, in its own commit. Answers what the copy held for the owner's save after it (D3),
     * or null when a copy that had to go could not be removed, and then the file must not be written. Never throws.
     */
    fun before(context: Context, allowed: Boolean, pin: () -> CharArray?): PinBefore? =
        runCatching { before(prefs(context), { key(create = false) }, allowed, pin, generation) }.getOrNull()

    /**
     * The owner's own action ([action]) on the Lock screen PIN, once its run holds the file it read or wrote: the only
     * write of the copy (D1). [before] is what the copy held before the save's write. Never throws; a failure leaves
     * no copy and answers [PinArm.NotArmed].
     */
    fun arm(context: Context, allowed: Boolean, action: DevicePinAction, before: PinBefore?, pin: () -> CharArray?): PinArm =
        runCatching { arm(prefs(context), { key(create = true) }, allowed, action, before, pin, generation) }
            .getOrElse { runCatching { clear(prefs(context), generation) }; PinArm.NotArmed }

    /**
     * Removes the copy at the accessibility service's start, with no vault open (D2, D5, D6), when [allowed] is false or
     * the copy is not this version's. Never throws.
     */
    fun tidy(context: Context, allowed: Boolean): Boolean = guarded(context) { tidy(it, allowed, generation) }

    /** True when a copy of this version is stored AND decrypts under the no-auth key; anything else reads as not set (IN-01, D6). */
    fun has(context: Context): Boolean = runCatching { has(prefs(context), key(create = false)) }.getOrDefault(false)

    /** Removes the stored PIN. The breaker is left as it is; only the Vault tab resets it. */
    fun clear(context: Context): Boolean = runCatching { clear(prefs(context), generation) }.getOrDefault(false)

    /**
     * Removes the stored PIN unless an owner's action wrote it after [owner] was read ([ownerGeneration]), for a removal
     * decided off the vault thread and queued to it (review 2A WR-06). Never throws.
     */
    fun clearUnlessOwnerWroteSince(context: Context, owner: Long): Boolean =
        runCatching { clearUnlessOwnerWroteSince(prefs(context), owner, generation) }.getOrDefault(false)

    /**
     * Decrypts the PIN on-device and hands the plaintext digits to [block], then zeroes them. False, with nothing
     * decrypted, when there is no PIN of this version or the key/ciphertext cannot be read: never throws out to the
     * caller.
     */
    fun use(context: Context, block: (CharArray) -> Boolean): Boolean =
        runCatching { use(prefs(context), key(create = false), block) }.getOrDefault(false)

    /** Disables auto-unlock until the owner saves a different Lock screen PIN, or chooses Use it anyway (TR0-CIRCUIT-BREAKER, D3). */
    fun tripBreaker(context: Context) {
        runCatching { tripBreaker(prefs(context), generation) }
    }

    /** True while auto-unlock is latched off by a submitted PIN that failed to unlock. */
    fun breakerTripped(context: Context): Boolean = runCatching { breakerTripped(prefs(context)) }.getOrDefault(false)

    /** [work] on the vault prefs, and on any throw the copy removed and false. */
    private fun guarded(context: Context, work: (SharedPreferences) -> Boolean): Boolean = try {
        work(prefs(context))
    } catch (_: Exception) {
        runCatching { clear(prefs(context), generation) }
        false
    }

    // The prefs-level operations, so the copy, the breaker and the round-trip are unit-testable with MemoryPrefs, a
    // plain JCE AES key (AndroidKeyStore is not available in a unit test) and a Generation of the test's own.

    /** [keepOrClear]'s work. */
    internal fun keepOrClear(
        prefs: SharedPreferences,
        key: () -> SecretKey,
        allowed: Boolean,
        pin: () -> CharArray?,
        gen: Generation,
    ): Boolean {
        synchronized(gen) {
            if (!has(prefs)) return true
            if (allowed && compare(prefs, key, pin) == true) return true
            return remove(prefs)
        }
    }

    /**
     * [before]'s work: no copy, nothing to do; a copy of this version that decrypts and equals [pin], kept (same); any
     * other copy removed in its own commit, before the caller writes the file. known says a copy was there to compare
     * with. Null when that removal did not commit.
     */
    internal fun before(
        prefs: SharedPreferences,
        key: () -> SecretKey,
        allowed: Boolean,
        pin: () -> CharArray?,
        gen: Generation,
    ): PinBefore? {
        synchronized(gen) {
            val trips = gen.trips
            if (!has(prefs)) return PinBefore(known = false, same = false, trips = trips)
            val compared = if (allowed) compare(prefs, key, pin) else null
            if (compared == true) return PinBefore(known = true, same = true, trips = trips)
            if (!remove(prefs)) return null
            return PinBefore(known = compared != null, same = false, trips = trips)
        }
    }

    /**
     * [arm]'s work, under [gen]'s lock so a trip cannot land between its read of the breaker and its commit (IN-06).
     * Without [allowed] or a valid [pin] the copy is removed: NotArmed. Otherwise:
     * - Save, the Vault tab's written save: the copy takes the PIN (one editor, written only when it differs or is
     *   absent). A tripped breaker is reset in the same commit only when the copy before the write was one of this
     *   version that read back as a DIFFERENT PIN, and no trip landed since ([PinBefore.trips]); a save of the PIN that
     *   failed is FailedBefore, and one FSB cannot compare is Tripped, both with the breaker kept (D3).
     * - Arm, the switch turned on: the copy takes the PIN; the breaker is never reset. While it is on, a copy that
     *   already held the PIN is the one that failed, FailedBefore, and any other is Tripped.
     * - Confirm, Use it anyway: the breaker is reset only for a copy that already holds the PIN; it never writes one.
     * A key or encode that throws, or a commit that answers false (Android keeps the change in memory when its disk
     * write fails), removes the copy in its own commit and puts a breaker it took off back: NotArmed. The digits and
     * their byte copy are zeroed whatever happens.
     */
    internal fun arm(
        prefs: SharedPreferences,
        key: () -> SecretKey,
        allowed: Boolean,
        action: DevicePinAction,
        before: PinBefore?,
        pin: () -> CharArray?,
        gen: Generation,
    ): PinArm {
        synchronized(gen) {
            val digits = if (allowed && action != DevicePinAction.None) pin() else null
            try {
                if (digits == null || !DevicePinEntry.valid(digits)) {
                    remove(prefs)
                    return PinArm.NotArmed
                }
                return armHeld(prefs, key, action, before, digits, gen)
            } finally {
                digits?.fill('\u0000')
            }
        }
    }

    /** [arm] for a valid PIN, under [gen]'s lock. */
    private fun armHeld(
        prefs: SharedPreferences,
        key: () -> SecretKey,
        action: DevicePinAction,
        before: PinBefore?,
        digits: CharArray,
        gen: Generation,
    ): PinArm {
        val plain = ByteArray(digits.size) { digits[it].code.toByte() }
        // True once the stored copy is known to hold plain; otherwise the finally removes it.
        var held = false
        try {
            val secret = key()
            val same = holds(prefs, secret, plain)
            val tripped = prefs.contains(TRIPPED)
            if (action == DevicePinAction.Confirm) {
                // Use it anyway resets the breaker for the copy as it is; it never writes one.
                if (!same) return PinArm.NotArmed
                held = true
                if (!tripped) return PinArm.Armed
                if (prefs.edit().remove(TRIPPED).commit()) return PinArm.Armed
                runCatching { prefs.edit().putBoolean(TRIPPED, true).commit() }
                return PinArm.Tripped
            }
            val reset = action == DevicePinAction.Save && tripped && before != null && before.known &&
                !before.same && gen.trips == before.trips
            val edit = prefs.edit()
            if (!same) edit.putString(LOCKPIN, encode(secret, plain))
            if (reset) edit.remove(TRIPPED)
            if (!same || reset) {
                if (!edit.commit()) {
                    if (reset) runCatching { prefs.edit().putBoolean(TRIPPED, true).commit() }
                    return PinArm.NotArmed
                }
                if (!same) gen.owner += 1
            }
            held = true
            return when {
                !tripped || reset -> PinArm.Armed
                (if (action == DevicePinAction.Save) before?.same == true else same) -> PinArm.FailedBefore
                else -> PinArm.Tripped
            }
        } catch (_: Exception) {
            return PinArm.NotArmed
        } finally {
            plain.fill(0)
            if (!held) remove(prefs)
        }
    }

    /** [tidy]'s work: a copy removed when not [allowed], or when it is not this version's. */
    internal fun tidy(prefs: SharedPreferences, allowed: Boolean, gen: Generation): Boolean {
        synchronized(gen) {
            val text = runCatching { prefs.getString(LOCKPIN, null) }.getOrNull() ?: return true
            if (allowed && versionOf(text) == VERSION) return true
            return remove(prefs)
        }
    }

    /**
     * Whether the stored copy is this version's and decrypts to [pin]'s digits: null when it cannot be read (no key, a
     * corrupt or older copy) or [pin] is null, so nothing is known; the arrays are zeroed after.
     */
    private fun compare(prefs: SharedPreferences, key: () -> SecretKey, pin: () -> CharArray?): Boolean? {
        val text = runCatching { prefs.getString(LOCKPIN, null) }.getOrNull() ?: return null
        val secret = runCatching { key() }.getOrNull() ?: return null
        val current = runCatching { decode(secret, text) }.getOrNull() ?: return null
        var digits: CharArray? = null
        try {
            digits = runCatching { pin() }.getOrNull() ?: return false
            if (!DevicePinEntry.valid(digits)) return false
            val plain = ByteArray(digits.size) { digits[it].code.toByte() }
            return try {
                MessageDigest.isEqual(current, plain)
            } finally {
                plain.fill(0)
            }
        } finally {
            current.fill(0)
            digits?.fill('\u0000')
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

    /** The copy removed in its own commit; false when that commit did not answer true. */
    private fun remove(prefs: SharedPreferences): Boolean = runCatching { prefs.edit().remove(LOCKPIN).commit() }.getOrDefault(false)

    /** The "v" a stored copy names, 0 for none or one that is not JSON (plan 1 wrote none). */
    private fun versionOf(text: String): Int = runCatching { JSONObject(text).optInt("v", 0) }.getOrDefault(0)

    /** Presence only: a value is stored under the reserved key. See the key-taking overload for present-AND-valid (IN-01). */
    internal fun has(prefs: SharedPreferences): Boolean =
        runCatching { prefs.getString(LOCKPIN, null) }.getOrNull() != null

    /**
     * IN-01: present AND decryptable. A corrupt ciphertext, an older build's copy, or a key that was replaced (e.g. a
     * Keystore reset), reads as not set, so Settings never shows "Saved" for a dead PIN and auto-unlock is never
     * enabled on one. The no-auth key means this probe prompts no one.
     */
    internal fun has(prefs: SharedPreferences, key: SecretKey): Boolean {
        val text = runCatching { prefs.getString(LOCKPIN, null) }.getOrNull() ?: return false
        val plain = runCatching { decode(key, text) }.getOrNull() ?: return false
        plain.fill(0)
        return true
    }

    internal fun clear(prefs: SharedPreferences, gen: Generation): Boolean = synchronized(gen) { remove(prefs) }

    internal fun clearUnlessOwnerWroteSince(prefs: SharedPreferences, owner: Long, gen: Generation): Boolean =
        synchronized(gen) { if (gen.owner != owner) true else remove(prefs) }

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

    /** One more trip, and the breaker on, in one step under [gen]'s lock. The copy is kept (D3). */
    internal fun tripBreaker(prefs: SharedPreferences, gen: Generation): Boolean {
        synchronized(gen) {
            gen.trips += 1
            return prefs.edit().putBoolean(TRIPPED, true).commit()
        }
    }

    internal fun breakerTripped(prefs: SharedPreferences): Boolean =
        runCatching { prefs.getBoolean(TRIPPED, false) }.getOrDefault(false)

    /**
     * The ciphertext of [plain] as `{v, iv, data}` base64 JSON, v being [VERSION], bound to [PIN_AAD]. The GCM IV is
     * the key's own.
     */
    internal fun encode(key: SecretKey, plain: ByteArray): String {
        val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key) }
        cipher.updateAAD(PIN_AAD.encodeToByteArray())
        val data = cipher.doFinal(plain)
        val encoder = Base64.getEncoder()
        return JSONObject()
            .put("v", VERSION)
            .put("iv", encoder.encodeToString(cipher.iv))
            .put("data", encoder.encodeToString(data))
            .toString()
    }

    /**
     * The plaintext of [text]. Throws for a copy that does not name [VERSION] (D6), and on a tampered byte or a wrong
     * AAD (AEADBadTagException); the caller zeroes it.
     */
    internal fun decode(key: SecretKey, text: String): ByteArray {
        val json = JSONObject(text)
        check(json.optInt("v", 0) == VERSION) { "a copy of another version" }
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
     * The no-auth Keystore key, made on the first owner's action that writes a copy. AES-256/GCM,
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
