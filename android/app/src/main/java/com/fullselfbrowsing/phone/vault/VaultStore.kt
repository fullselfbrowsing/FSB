package com.fullselfbrowsing.phone.vault

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.UserNotAuthenticatedException
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.modifiers.removeEntry
import app.keemobile.kotpass.models.Entry
import com.fullselfbrowsing.phone.BuildConfig
import com.fullselfbrowsing.phone.project.WindowFilter
import com.fullselfbrowsing.phone.shell.PhoneSettings
import com.fullselfbrowsing.phone.shell.VaultCopy
import org.json.JSONArray
import java.io.File
import java.security.InvalidKeyException
import java.security.SecureRandom
import java.security.UnrecoverableKeyException
import java.time.YearMonth
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import javax.crypto.Cipher
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * The cipher for one operation, or why there is none. Ready's prompt says whether a fingerprint must release the
 * cipher first: true only over a version-1 vault, whose key fsb.phone.vault.aes asks for one at every use. Refused:
 * there is nothing it could open. Blocked: the key step stopped, and why.
 */
internal sealed interface KeyStep {
    data class Ready(val cipher: Cipher, val wrapping: Boolean, val prompt: Boolean) : KeyStep
    data object Refused : KeyStep
    data class Blocked(val failure: VaultFailure) : KeyStep
}

/**
 * Stores blob as the wrapped vault key only while old is still stored, in one commit. Atomic: only the vault thread
 * writes the vault's prefs. Android's commit() changes the prefs in memory before it writes the disk, and keeps the
 * change in memory when that write fails; so when it answers false, or throws after memory changed, old is put back
 * (review IN-04). Without that, memory would read version 2 over a version-1 file, and a sweep in the same process
 * would delete fsb.phone.vault.aes, the key the file on disk still needs.
 */
internal fun commitWrappedKeyIfStill(prefs: SharedPreferences, old: String, blob: String): Boolean {
    if (prefs.getString(VaultIndex.KEY, null) != old) return false
    val committed = try {
        prefs.edit().putString(VaultIndex.KEY, blob).commit()
    } catch (_: Exception) {
        false
    }
    if (committed) return true
    runCatching { prefs.edit().putString(VaultIndex.KEY, old).commit() }
    return false
}

/**
 * Stores blob as a first write's wrapped key only while no key is stored, in one commit. Atomic: only the vault
 * thread writes the vault's prefs. As in commitWrappedKeyIfStill, a commit that answers false, or throws after memory
 * changed, takes blob back out of memory while memory still holds it, so no key stays in memory that never reached
 * the disk (review 2 IN-02). Otherwise the next write in this process would save the file under that key, and a
 * process death would leave a file on disk with no key for it.
 */
internal fun commitFirstWrappedKey(prefs: SharedPreferences, blob: String): Boolean {
    if (prefs.contains(VaultIndex.KEY)) return false
    val committed = try {
        prefs.edit().putString(VaultIndex.KEY, blob).commit()
    } catch (_: Exception) {
        false
    }
    if (committed) return true
    runCatching { if (prefs.getString(VaultIndex.KEY, null) == blob) prefs.edit().remove(VaultIndex.KEY).commit() }
    return false
}

/**
 * Why a step over the unlocked-device key stopped, from what it threw (VaultStore.classified). Only a key that is
 * gone is KeyLost: VaultKeyLostException, which getKey finding no key under the alias gives, and
 * KeyPermanentlyInvalidatedException. A UserNotAuthenticatedException, or an InvalidKeyException that locked says
 * is the Keystore refusing a locked phone, is DeviceLocked. Every other failure, UnrecoverableKeyException included,
 * is Unreadable: the Keystore did not answer, and the key may be there a moment later, so it never leads to the
 * new-vault offer (review WR-01). Pure, so every arm runs under JUnit.
 */
internal fun keyFailure(error: Exception, locked: (InvalidKeyException) -> Boolean): VaultFailure = when (error) {
    is NoScreenLockException -> VaultFailure.NoScreenLock
    is VaultKeyRefusedException -> VaultFailure.KeyRefused
    is VaultKeyLostException, is KeyPermanentlyInvalidatedException -> VaultFailure.KeyLost
    is UserNotAuthenticatedException -> VaultFailure.DeviceLocked
    is InvalidKeyException -> if (locked(error)) VaultFailure.DeviceLocked else VaultFailure.Unreadable
    else -> VaultFailure.Unreadable
}

/**
 * Whether a key step says the version-2 vault key is gone, or the phone has no secure screen lock, so the locked-usable
 * copy of the Lock screen PIN is cleared (quick task 261216-tr0, P-05, review 2 fix pass 1 D5): Blocked(KeyLost) or
 * Blocked(NoScreenLock). A phone with no secure lock has no lock screen PIN, and it is never a locked phone. A locked
 * phone is DeviceLocked, and a Keystore that did not answer is Unreadable, so neither ever clears it.
 */
internal fun lostKeyForgetsCopy(step: KeyStep): Boolean = step is KeyStep.Blocked &&
    (step.failure == VaultFailure.KeyLost || step.failure == VaultFailure.NoScreenLock)

/** Whether the tab's recovery read says the vault key is lost, version 1 or 2: any step but None clears the copy. */
internal fun lostRecoveryForgetsCopy(step: VaultRecovery.Step): Boolean = step != VaultRecovery.Step.None

/**
 * Whether a fill's probe says the version-1 vault key is gone or invalidated, or the phone has no secure screen lock
 * (D5): vault_key_invalidated and vault_needs_screen_lock clear the copy.
 */
internal fun lostFillForgetsCopy(code: String?): Boolean = code == "vault_key_invalidated" || code == "vault_needs_screen_lock"

/**
 * Whether the Vault tab's unlock-time open found no vault key at all (NoKey, the key step's Refused): with nothing
 * stored that could ever open a file, no entry can back the copy, so it is cleared. No Keystore call decides this, so a
 * locked phone never does.
 */
internal fun noVaultForgetsCopy(outcome: Outcome<*>): Boolean = outcome == Outcome.Failed(VaultFailure.NoKey)

/**
 * The one owner of the vault file, its wrapped key and its index, for the whole process. Every operation, from
 * the service's fills and from the settings screen, runs VaultSequence on the one fsb-vault thread, so no two
 * read-modify-writes overlap and a first write's key is committed only while none is stored.
 */
internal object VaultStore {
    /** The fsb-vault thread now, so onVaultThread can tell when it already runs there. */
    @Volatile private var vaultThread: Thread? = null
    private val executor = Executors.newSingleThreadExecutor { task ->
        Thread(null, task, "fsb-vault", VAULT_THREAD_STACK_BYTES).apply { isDaemon = true }.also { vaultThread = it }
    }
    private val main by lazy { Handler(Looper.getMainLooper()) }
    private val random = SecureRandom()
    private val GROUP_ID = Regex("[0-9a-f]{32}")
    const val MAX_DENIED = 10_000

    fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PhoneVault.PREFS, Context.MODE_PRIVATE)

    fun index(context: Context): VaultIndex = VaultIndex.fromJson(prefs(context).getString(VaultIndex.INDEX, null))

    /** The groups agents may not use, as 32-hex group ids (FSB's key), at most MAX_DENIED. */
    fun denied(context: Context): Set<String> = deniedOf(runCatching { prefs(context).getString(VaultIndex.DENIED, null) }.getOrNull())

    fun switches(context: Context): VaultSwitches {
        val prefs = prefs(context)
        return VaultSwitches(
            agentLogins = runCatching { prefs.getBoolean(VaultIndex.AGENT_LOGINS, true) }.getOrDefault(true),
            agentCards = runCatching { prefs.getBoolean(VaultIndex.AGENT_CARDS, true) }.getOrDefault(true),
        )
    }

    internal fun deniedOf(text: String?): Set<String> {
        if (text == null) return emptySet()
        return try {
            val list = JSONArray(text)
            (0 until list.length()).asSequence()
                .mapNotNull { list.opt(it) as? String }
                .filter(GROUP_ID::matches)
                .take(MAX_DENIED)
                .toSet()
        } catch (_: Exception) {
            emptySet()
        }
    }

    /** Which key wraps the stored vault key (VaultRewrap.kindOf). Reads the prefs only. */
    fun wrapKind(context: Context): WrapKind = VaultKeyWrap.kind(prefs(context))

    /**
     * Whether the phone has a secure screen lock, which the unlocked-device key needs. Every answer of false clears the
     * locked-usable copy of the Lock screen PIN (quick task 261216-tr0, D5): with no secure lock there is no lock screen
     * PIN, so the copy cannot be right when a lock is set again. A throw is not an answer and clears nothing.
     */
    fun screenLock(context: Context): Boolean = VaultKeyWrap.secure(context).also { if (!it) forgetDevicePin(context) }

    /**
     * The cipher for one operation. allowPrompt has no default, so every caller says whether a prompt may follow.
     * - A version-1 wrapped key gives the biometric key's DECRYPT cipher, which a prompt must release (prompt). With
     *   no prompt allowed it is Blocked(UpdatePending), and the Keystore is not asked. A key a new enrollment
     *   invalidated reaches the caller as KeyPermanentlyInvalidatedException or UnrecoverableKeyException, and a key
     *   that is gone as VaultKeyLostException: only the owner may start a new vault over it.
     * - A version-2 wrapped key gives the unlocked-device key's DECRYPT cipher, with no prompt.
     * - A write with no key and no file gives the ENCRYPT cipher that wraps a new key under the unlocked-device key,
     *   so a brand-new vault starts on version 2. An unusable unlocked-device key is replaced first, on the vault
     *   thread and only while nothing is stored under it (replaceOrphanKey).
     * - A fill with no key, or a file with no key, is refused. A blob of an unknown version is Blocked(UnknownVersion):
     *   nothing opens it here.
     * The unlocked-device key's steps go through classified: no screen lock, a lost key, a refused key and a locked
     * phone each come back as Blocked, never as an exception. A Blocked(KeyLost) or Blocked(NoScreenLock) also clears
     * the locked-usable copy of the Lock screen PIN (forgetDevicePin); a locked phone never does.
     */
    fun operationCipher(context: Context, write: Boolean, allowPrompt: Boolean): KeyStep {
        val prefs = prefs(context)
        val choice = VaultSequence.keyChoice(
            prefs.contains(VaultIndex.KEY),
            File(context.filesDir, VaultFile.NAME).exists(),
            write,
        )
        val step = when (choice) {
            VaultSequence.KeyChoice.Unwrap -> when (VaultKeyWrap.kind(prefs)) {
                WrapKind.Biometric ->
                    if (!allowPrompt) {
                        KeyStep.Blocked(VaultFailure.UpdatePending)
                    } else {
                        KeyStep.Ready(VaultKeyWrap.unwrapOperation(context, prefs), wrapping = false, prompt = true)
                    }
                WrapKind.Unlocked -> classified(context, stored = true) {
                    KeyStep.Ready(VaultKeyWrap.unwrapOperation(context, prefs), wrapping = false, prompt = false)
                }
                // A form this version cannot read says so, rather than that the vault has no key (review IN-02).
                WrapKind.Unknown -> KeyStep.Blocked(VaultFailure.UnknownVersion)
                WrapKind.None -> KeyStep.Refused
            }
            VaultSequence.KeyChoice.Wrap -> classified(context, stored = false) {
                KeyStep.Ready(
                    VaultRecovery.firstWriteCipher({ VaultKeyWrap.wrapOperation(context) }, { it is KeyPermanentlyInvalidatedException || it is UnrecoverableKeyException }) {
                        replaceOrphanKey(context)
                    },
                    wrapping = true,
                    prompt = false,
                )
            }
            VaultSequence.KeyChoice.Refused -> KeyStep.Refused
        }
        // Quick task 261216-tr0, P-05 and D5: a version-2 key that is gone, or no secure screen lock, takes the
        // locked-usable copy of the PIN with it.
        if (lostKeyForgetsCopy(step)) forgetDevicePin(context)
        return step
    }

    /**
     * Runs one step over the unlocked-device key and says why it stopped. The screen lock is checked first. With none,
     * a stored vault whose key is already gone is KeyLost, not NoScreenLock: Android 12 to 14 delete the key with the
     * screen lock, and setting a lock again does not bring it back, so the owner is sent to the recovery panel's
     * neutral words, never told to set a lock and retry (review IN-06). getKey alone answers that, which needs no lock.
     * Then keyFailure reads what the step threw. Only a missing or permanently invalidated key is KeyLost; a Keystore
     * lock error is DeviceLocked (deviceLocked reads the code); any other Keystore error, UnrecoverableKeyException
     * included, is Unreadable, never a lost key, so neither a locked phone nor a Keystore that failed to answer leads
     * to the new-vault offer. stored is false for a first write, which has no vault to lose.
     */
    private fun classified(context: Context, stored: Boolean, make: () -> KeyStep.Ready): KeyStep {
        if (!screenLock(context)) {
            return KeyStep.Blocked(if (stored && VaultKeyWrap.unlockedKeyGone()) VaultFailure.KeyLost else VaultFailure.NoScreenLock)
        }
        return try {
            make()
        } catch (error: Exception) {
            KeyStep.Blocked(keyFailure(error, ::deviceLocked))
        }
    }

    /**
     * Whether a generic InvalidKeyException from Cipher.init is the Keystore refusing a locked phone: its cause is
     * an android.security.KeyStoreException whose public code is ERROR_USER_AUTHENTICATION_REQUIRED, the code AOSP
     * reports for a Keystore LOCKED and for a KeyMint DEVICE_LOCKED. That code is public from API 33; below it,
     * such an error cannot be told apart and reads as unreadable.
     */
    private fun deviceLocked(error: InvalidKeyException): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val cause = error.cause as? android.security.KeyStoreException ?: return false
            return cause.numericErrorCode == android.security.KeyStoreException.ERROR_USER_AUTHENTICATION_REQUIRED
        }
        return false
    }

    /**
     * What a lost key leaves the settings screen to do (VaultRecovery.step), for the key the stored blob names.
     * Asks for no fingerprint. Any step but None is a lost key, version 1 included, and clears the locked-usable copy
     * of the Lock screen PIN on the vault thread (quick task 261216-tr0, P-05).
     */
    fun recoveryStep(context: Context): VaultRecovery.Step = VaultRecovery.step(
        VaultKeyWrap.invalidated(prefs(context)),
        prefs(context).contains(VaultIndex.KEY),
        File(context.filesDir, VaultFile.NAME).exists(),
    ).also { if (lostRecoveryForgetsCopy(it)) forgetDevicePin(context) }

    /**
     * Clears the locked-usable copy of the Lock screen PIN once the vault key is lost or the phone has no secure screen
     * lock (quick task 261216-tr0, P-05, D5). On the vault thread it clears at once, before anything queued behind it
     * (review 2A WR-06). Elsewhere it is queued there with the owner generation it read, and clears only when no
     * owner's action wrote the copy since, so a stale removal never wipes a copy the owner saved after it was decided
     * (an owner's write checks the screen lock itself). The breaker is left as it is. Never throws.
     */
    private fun forgetDevicePin(context: Context) {
        val app = context.applicationContext
        if (Thread.currentThread() === vaultThread) {
            dropCopy(app)
            return
        }
        val seen = LockPinVault.ownerGeneration()
        runCatching { executor.execute { LockPinVault.clearUnlessOwnerWroteSince(app, seen) } }
    }

    /** The copy removed now, on the calling thread; true when it is gone. The breaker is left as it is. Never throws. */
    private fun dropCopy(context: Context): Boolean = LockPinVault.clear(context)

    /**
     * Whether the locked-usable copy may exist at all (D2, D5): a debug build, Let the agent unlock with the saved PIN
     * on, and a secure screen lock. Anything it cannot read counts as no. Asks the Keystore nothing.
     */
    private fun copyAllowed(context: Context): Boolean = BuildConfig.DEBUG &&
        runCatching { PhoneSettings.read(context).autoUnlock }.getOrDefault(false) &&
        runCatching { VaultKeyWrap.secure(context) }.getOrDefault(false)

    /**
     * Moves each time Settings' switch has changed the copy (autoUnlockSwitched), so its status line reads it again.
     * Main thread only.
     */
    private val devicePinMoves = MutableStateFlow(0)
    val devicePinChanged: StateFlow<Int> = devicePinMoves

    /**
     * Turning Let the agent unlock with the saved PIN off or on, from Settings' save (quick task 261216-tr0, D1, D2).
     * Off clears the copy at once on the calling thread, and again on the vault thread behind any run in flight, so no
     * reconcile that read the switch before it changed can leave one; no vault is opened. On opens the vault file once
     * with no prompt, which the phone allows only while it is unlocked, and writes the copy from its one valid entry,
     * or none; the breaker stays as it is (D3). Either way devicePinChanged then moves, on main.
     */
    fun autoUnlockSwitched(context: Context, on: Boolean) {
        val app = context.applicationContext
        val moved = { devicePinMoves.value += 1 }
        if (!on) {
            dropCopy(app)
            runCatching { executor.execute { dropCopy(app); main.post { moved() } } }
            return
        }
        runUnprompted(app, write = false, op = { OpResult(Unit, devicePin = DevicePinAction.Arm) }) { moved() }
    }

    /**
     * The locked-usable copy's housekeeping at the accessibility service's start (D2, D5, D6), on the vault thread
     * with no vault opened: a copy is removed unless the switch is on in a debug build with a secure screen lock, and a
     * copy an older build wrote, which names no version, is removed whatever they say.
     */
    fun tidyDevicePin(context: Context) {
        val app = context.applicationContext
        runCatching { executor.execute { LockPinVault.tidy(app, copyAllowed(app)) } }
    }

    /**
     * The Lock screen PIN as Settings' status row reads it (review 2B WR-05): what the vault holds, from the plaintext
     * index (none while the vault's key is lost, since that vault can no longer be opened), and the copy's side
     * (devicePinUse). Read on the vault thread behind any run or removal queued before it; done runs on main. Opens no
     * vault and writes nothing.
     */
    fun devicePinStatus(context: Context, done: (held: DevicePinHeld, use: DevicePinUse) -> Unit) {
        val app = context.applicationContext
        runCatching {
            executor.execute {
                val held = runCatching {
                    if (recoveryStep(app) == VaultRecovery.Step.OfferNewVault) DevicePinHeld.None else index(app).devicePinHeld()
                }.getOrDefault(DevicePinHeld.None)
                val use = devicePinUse(app)
                main.post { done(held, use) }
            }
        }
    }

    /**
     * The copy's side of the Lock screen PIN, for the Vault tab's section and Settings' row alike (review 2B WR-05):
     * whether a copy of this version is there, whether the breaker is on, and whether Let the agent unlock with the
     * saved PIN is on as saved. Reads only, on the calling thread: no vault is opened and nothing is written. Anything
     * it cannot read counts as no. Never throws.
     */
    fun devicePinUse(context: Context): DevicePinUse {
        val app = context.applicationContext
        return DevicePinUse(
            copy = LockPinVault.has(app),
            tripped = LockPinVault.breakerTripped(app),
            on = runCatching { PhoneSettings.read(app).autoUnlock }.getOrDefault(false),
        )
    }

    /** Whether the earlier vault's entries are unreadable for good: the Keystore key they were under is gone. */
    fun legacyLost(context: Context): Boolean =
        runCatching { prefs(context).getBoolean(VaultIndex.LEGACY_LOST, false) }.getOrDefault(false)

    /**
     * Records that the earlier vault's entries can never be decrypted, when there are any: a new enrollment
     * invalidated the Keystore key that encrypted them. They stay where they are, and the move no longer asks for
     * them. Written on the vault thread, as every write to the vault's prefs is (review IN-01), and waited for, so the
     * tab's next status read and the sweep after the move both see it. Never on main.
     */
    fun markLegacyLost(context: Context) {
        val app = context.applicationContext
        onVaultThread { markLegacyLostNow(app) }
    }

    /** markLegacyLost's work, on the vault thread. */
    private fun markLegacyLostNow(context: Context) {
        if (PhoneVault(context).entries().isEmpty()) return
        prefs(context).edit().putBoolean(VaultIndex.LEGACY_LOST, true).commit()
    }

    /**
     * Replaces an unusable unlocked-device key for a first write (VaultKeyWrap.replaceUnlockedKey). The first write's
     * key step runs on the screen's own thread, so the replace is handed to the vault thread and done there only while
     * no wrapped key is stored, read again there (review IN-01): a first write queued earlier may have committed a key
     * under it since this one chose to wrap, and that key then stays. Throws what the replace throws.
     */
    private fun replaceOrphanKey(context: Context) = onVaultThread {
        if (!prefs(context).contains(VaultIndex.KEY)) VaultKeyWrap.replaceUnlockedKey(context)
    }

    /** Runs work on the vault thread and waits for it, or runs it here when this is that thread. A throw reaches the caller. */
    private fun <T> onVaultThread(work: () -> T): T {
        if (Thread.currentThread() === vaultThread) return work()
        return try {
            executor.submit(Callable { work() }).get()
        } catch (error: ExecutionException) {
            throw (error.cause as? Exception) ?: error
        }
    }

    /** Whether a readable entry of the earlier per-entry vault is left: any entry, unless they were marked lost. */
    private fun legacyLeft(context: Context): Boolean =
        PhoneVault(context).entries().isNotEmpty() && !legacyLost(context)

    /**
     * Retires the keys for a new vault: marks the earlier vault's entries lost when their key is invalidated, deletes
     * the unlocked-device key, so the next first write makes and tests a fresh one, and sweeps the earlier key.
     */
    private fun retireKeys(context: Context) {
        if (VaultKeyWrap.biometricInvalidated()) markLegacyLostNow(context)
        VaultKeyWrap.deleteUnlockedKey()
        sweepNow(context)
    }

    /**
     * Deletes fsb.phone.vault.aes once nothing needs it (VaultRewrap.sweepDue): no version-1 blob is stored and no
     * readable legacy entry is left. Idempotent, and it never throws. On the vault thread.
     */
    private fun sweepNow(context: Context) {
        runCatching {
            if (VaultRewrap.sweepDue(wrapKind(context), legacyLeft(context))) VaultKeyWrap.deleteBiometricKey()
        }
    }

    /** sweepNow on the vault thread: at tab load, and after a legacy move. */
    fun sweepOldKey(context: Context) {
        val app = context.applicationContext
        executor.execute { sweepNow(app) }
    }

    /**
     * The DECRYPT cipher of the version-1 blob that the update's one prompt releases, made off the main thread. No
     * screen lock throws NoScreenLockException; a vault that is not version 1 gives null. An invalidated key reaches
     * the caller as KeyPermanentlyInvalidatedException or UnrecoverableKeyException, a missing one as
     * VaultKeyLostException.
     */
    fun updateCipher(context: Context): Cipher? {
        if (!screenLock(context)) throw NoScreenLockException()
        val prefs = prefs(context)
        if (VaultKeyWrap.kind(prefs) != WrapKind.Biometric) return null
        return VaultKeyWrap.unwrapOperation(context, prefs)
    }

    /**
     * The one-time update (VaultRewrap.run) with the cipher the prompt authenticated, on the vault thread, so it
     * never overlaps a fill or a tab operation, and the vault key never leaves that thread. done runs on main.
     */
    fun updateKey(context: Context, authenticated: Cipher, done: (VaultRewrap.Result) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val result = try {
                VaultRewrap.run(rewrapPorts(app, authenticated))
            } catch (_: Exception) {
                VaultRewrap.Result.Failed
            }
            main.post { done(result) }
        }
    }

    private fun rewrapPorts(context: Context, authenticated: Cipher): VaultRewrap.Ports {
        val prefs = prefs(context)
        return object : VaultRewrap.Ports {
            override fun storedText(): String? = prefs.getString(VaultIndex.KEY, null)
            override fun unwrapOld(): ByteArray = VaultKeyWrap.unwrap(authenticated, prefs)

            override fun createNew() {
                VaultKeyWrap.unlockedKey(context, create = true)
            }

            override fun wrapNew(key: ByteArray): String = VaultKeyWrap.wrap(VaultKeyWrap.wrapOperation(context), key)
            override fun unwrapNew(blob: String): ByteArray = VaultKeyWrap.unwrapBlob(context, blob)

            // Only while the stored blob is still version 1: nothing stored is under the new key then.
            override fun dropNew() {
                if (VaultKeyWrap.kind(prefs) == WrapKind.Biometric) VaultKeyWrap.deleteUnlockedKey()
            }

            override fun commitIfStill(old: String, blob: String): Boolean = commitWrappedKeyIfStill(prefs, old, blob)
            override fun legacyLeft(): Boolean = this@VaultStore.legacyLeft(context)
            override fun deleteOld() = VaultKeyWrap.deleteBiometricKey()
        }
    }

    /**
     * Starts a new, empty vault over one whose key is gone, after the owner confirmed that its entries are deleted
     * (VaultRecovery.startNew). On the vault thread, so no operation overlaps it; done runs on main.
     */
    fun startNewVault(context: Context, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val started = try {
                VaultRecovery.startNew(resetPorts(app))
            } catch (_: Exception) {
                false
            }
            main.post { done(started) }
        }
    }

    private fun resetPorts(context: Context): VaultRecovery.ResetPorts {
        val prefs = prefs(context)
        val dir = context.filesDir
        return object : VaultRecovery.ResetPorts {
            override fun keyInvalidated(): Boolean = VaultKeyWrap.invalidated(prefs)
            override fun hasKey(): Boolean = prefs.contains(VaultIndex.KEY)
            override fun hasFile(): Boolean = File(dir, VaultFile.NAME).exists()

            // CR-01: the copy goes before the file or the key does, in its own commit.
            override fun dropDevicePin(): Boolean = dropCopy(context)

            override fun deleteFile(): Boolean =
                listOf(VaultFile.NAME, VaultFile.TEMP_NAME).map { File(dir, it) }.all { !it.exists() || it.delete() }

            override fun clearState(): Boolean = prefs.edit()
                .remove(VaultIndex.KEY)
                .remove(VaultIndex.INDEX)
                .remove(VaultIndex.DENIED)
                .remove(VaultIndex.AGENT_LOGINS)
                .remove(VaultIndex.AGENT_CARDS)
                .remove(VaultIndex.BACKUP_AT)
                .remove(VaultIndex.BACKUP_CHANGES)
                // Quick task 261216-tr0, P-05: the vault's Lock screen PIN goes with it; the breaker stays.
                .remove(LockPinVault.LOCKPIN)
                .commit()

            override fun replaceKey() = this@VaultStore.retireKeys(context)
        }
    }

    /**
     * Forgot PIN and Delete vault: deletes the vault file, its wrapped key, index, denied groups, switches, backup
     * record and the locked-usable copy of the Lock screen PIN, and every entry of the earlier vault
     * (VaultRecovery.reset). It asks for no fingerprint. Once the wipe succeeded, the unlocked-device key is deleted,
     * so a new vault's first write makes and tests a fresh one and never reuses a key nothing tested, and the earlier
     * vault's key is swept. On the vault thread, so no operation overlaps it; done runs on main.
     */
    fun resetVault(context: Context, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val wiped = try {
                VaultRecovery.reset(wipePorts(app))
            } catch (_: Exception) {
                false
            }
            if (wiped) {
                runCatching { VaultKeyWrap.deleteUnlockedKey() }
                runCatching { sweepNow(app) }
            }
            main.post { done(wiped) }
        }
    }

    private fun wipePorts(context: Context): VaultRecovery.WipePorts {
        val reset = resetPorts(context)
        val prefs = prefs(context)
        return object : VaultRecovery.WipePorts {
            override fun dropDevicePin(): Boolean = reset.dropDevicePin()
            override fun deleteFile(): Boolean = reset.deleteFile()
            override fun clearState(): Boolean = reset.clearState()

            override fun removeLegacy(): Boolean {
                val legacy = PhoneVault(context)
                val removed = legacy.entries().map { legacy.remove(it.id) }.all { it }
                return removed && prefs.edit().remove(VaultIndex.LEGACY_LOST).commit()
            }
        }
    }

    /** What a save of "Groups agents can use" came to. */
    enum class DeniedSave { Saved, TooMany, Failed }

    /**
     * Applies the owner's changed ticks to the stored groups agents may not use ("Groups agents can use"), on the
     * vault thread, as FSB's setAgentGroups does; done runs on main. Groups not named keep their stored setting, so
     * a denied group the screen's index did not show stays denied. Only 32-hex group ids count. More than MAX_DENIED
     * is refused with nothing written (TooMany, FSB's tooManyGroupsOff).
     */
    fun setDenied(context: Context, choices: List<GroupChoice>, done: (DeniedSave) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val saved = applyDenied(prefs(app), choices)
            main.post { done(saved) }
        }
    }

    /** setDenied's work against the stored set, read and written here on the vault thread. */
    internal fun applyDenied(prefs: SharedPreferences, choices: List<GroupChoice>): DeniedSave = try {
        val stored = deniedOf(prefs.getString(VaultIndex.DENIED, null))
        val next = GroupTicks.withChoices(stored, choices.filter { GROUP_ID.matches(it.id) }, MAX_DENIED)
        when {
            next == null -> DeniedSave.TooMany
            prefs.edit().putString(VaultIndex.DENIED, JSONArray(next.sorted()).toString()).commit() -> DeniedSave.Saved
            else -> DeniedSave.Failed
        }
    } catch (_: Exception) {
        DeniedSave.Failed
    }

    /** Stores the owner's two agent switches, on the vault thread; done runs on main. */
    fun setSwitches(context: Context, switches: VaultSwitches, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val saved = try {
                prefs(app).edit()
                    .putBoolean(VaultIndex.AGENT_LOGINS, switches.agentLogins)
                    .putBoolean(VaultIndex.AGENT_CARDS, switches.agentCards)
                    .commit()
            } catch (_: Exception) {
                false
            }
            main.post { done(saved) }
        }
    }

    /**
     * Runs op on the vault thread with the cipher the prompt released on a version-1 vault, or the ready one on
     * version 2, then gives the outcome on the main thread. done always runs: an OutOfMemoryError from opening the
     * file or its KDF, or a StackOverflowError from a structure nested too deep, is the unreadable outcome, not a
     * crash of the process and the accessibility service with it. A run that changed the file counts one change
     * since the last export, for the backup nudge (FSB's changesSinceExport): VaultSequence answers Done for a
     * changed database only once the file was written.
     */
    fun <T> run(
        context: Context,
        ready: KeyStep.Ready,
        authenticated: Cipher,
        op: (KeePassDatabase) -> OpResult<T>,
        done: (Outcome<T>) -> Unit,
    ) {
        val app = context.applicationContext
        executor.execute {
            var changed = false
            val counted: (KeePassDatabase) -> OpResult<T> = { db -> op(db).also { changed = it.changed != null } }
            val outcome: Outcome<T> = try {
                VaultSequence.run(ports(app, authenticated), ready.wrapping, counted)
            } catch (_: Exception) {
                Outcome.Failed(VaultFailure.OpError)
            } catch (_: OutOfMemoryError) {
                Outcome.Failed(VaultFailure.Unreadable)
            } catch (_: StackOverflowError) {
                Outcome.Failed(VaultFailure.Unreadable)
            }
            if (outcome is Outcome.Done && changed) countChange(prefs(app))
            main.post { done(outcome) }
        }
    }

    /**
     * Runs op with no prompt: the key step is computed here, on the vault thread, with no prompt allowed, so the
     * Keystore work stays off main and the vault key lives only inside VaultSequence.run, which zeroes it. A
     * version-1 vault fails with UpdatePending, nothing stored with NoKey, and a blocked key step with its own
     * failure. Otherwise as run: done always runs on main, and a changed file counts one change.
     */
    fun <T> runUnprompted(
        context: Context,
        write: Boolean,
        op: (KeePassDatabase) -> OpResult<T>,
        settle: (Outcome<T>) -> Unit = {},
        done: (Outcome<T>) -> Unit,
    ) {
        val app = context.applicationContext
        executor.execute {
            var changed = false
            val counted: (KeePassDatabase) -> OpResult<T> = { db -> op(db).also { changed = it.changed != null } }
            val outcome: Outcome<T> = try {
                when (val step = operationCipher(app, write, allowPrompt = false)) {
                    is KeyStep.Ready ->
                        if (step.prompt) {
                            Outcome.Failed(VaultFailure.UpdatePending)
                        } else {
                            VaultSequence.run(ports(app, step.cipher), step.wrapping, counted)
                        }
                    KeyStep.Refused -> Outcome.Failed(VaultFailure.NoKey)
                    is KeyStep.Blocked -> Outcome.Failed(step.failure)
                }
            } catch (_: Exception) {
                Outcome.Failed(VaultFailure.OpError)
            } catch (_: OutOfMemoryError) {
                Outcome.Failed(VaultFailure.Unreadable)
            } catch (_: StackOverflowError) {
                Outcome.Failed(VaultFailure.Unreadable)
            }
            if (outcome is Outcome.Done && changed) countChange(prefs(app))
            // On the vault thread still, before anything queued behind this run (review 2A WR-06).
            runCatching { settle(outcome) }
            main.post { done(outcome) }
        }
    }

    /**
     * Opens the vault file once, with no prompt and no change, so the reconcile at the end of VaultSequence.run keeps or
     * clears the locked-usable copy of the Lock screen PIN (it never sets one, D1), and a stale index is rebuilt on the
     * way (quick task 261216-tr0, P-09). The Vault tab runs it on each unlock of a debug build. It bypasses the tab's
     * busy flag and never prompts: a version-1 vault answers UpdatePending and is left alone. No vault key at all
     * (NoKey) means no entry can back a copy, so the copy is cleared (noVaultForgetsCopy), decided and done on the vault
     * thread, so an owner's save queued behind it is never wiped by it (review 2A WR-06). done runs on main whatever the
     * outcome.
     */
    fun reconcileDevicePin(context: Context, done: () -> Unit) {
        val app = context.applicationContext
        runUnprompted(app, write = false, op = { OpResult(Unit) }, settle = { outcome ->
            if (noVaultForgetsCopy(outcome)) forgetDevicePin(app)
        }) { done() }
    }

    /**
     * The fill's pre-sheet probe (probeCode, review WR-02), on the vault thread, so it waits behind any operation in
     * flight and never asks the Keystore on main. An updated vault takes a fill's own key step with no prompt,
     * operationCipher, which checks the screen lock, finds the key and initializes its DECRYPT cipher. There is no
     * doFinal, so no vault key is unwrapped and no secret is read; the cipher is dropped unused. A vault not yet updated
     * asks only whether its key is gone or a new enrollment invalidated it (VaultKeyWrap.biometricLost, as the tab's
     * recovery step reads it), which opens no prompt. An updated vault whose key is ready also needs its file there
     * and within the size limit (fileCanFill, review 2 IN-03); damaged content shows only when the fill opens it.
     * done gets the code, or null when the fill may go on, on the main thread.
     */
    fun probeFill(context: Context, done: (String?) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val code = try {
                probeCode(wrapKind(app), screenLock(app), VaultKeyWrap::biometricLost) {
                    when (val step = operationCipher(app, write = false, allowPrompt = false)) {
                        is KeyStep.Ready -> File(app.filesDir, VaultFile.NAME).let { file ->
                            if (fileCanFill(file.isFile, file.length())) null else VaultFailure.Unreadable
                        }
                        KeyStep.Refused -> VaultFailure.NoKey
                        is KeyStep.Blocked -> step.failure
                    }
                }
            } catch (_: Exception) {
                fillCode(VaultFailure.Unreadable)
            }
            // W3: a version-1 key that is gone or invalidated takes the locked-usable copy of the PIN with it.
            if (lostFillForgetsCopy(code)) forgetDevicePin(app)
            main.post { done(code) }
        }
    }

    /** One more change since the last export, BACKUP_CHANGES, on the vault thread. A failed count is only a nudge less. */
    private fun countChange(prefs: SharedPreferences) {
        try {
            val changes = prefs.getInt(VaultIndex.BACKUP_CHANGES, 0)
            if (changes < Int.MAX_VALUE) prefs.edit().putInt(VaultIndex.BACKUP_CHANGES, changes + 1).commit()
        } catch (_: Exception) {
            // The vault's change stands; the nudge may come one change later.
        }
    }

    /** BACKUP_CHANGES now, read when an export is made so that recording it subtracts what the file holds. */
    fun backupChanges(context: Context): Int =
        runCatching { prefs(context).getInt(VaultIndex.BACKUP_CHANGES, 0) }.getOrDefault(0).coerceAtLeast(0)

    /**
     * Records an export the owner saved as the last backup: BACKUP_AT is at (epoch ms) and BACKUP_CHANGES loses the
     * exported changes counted when the export was made (changesLeft), in one commit on the vault thread, so a
     * change counted by a run cannot fall between the two, and one made while the picker was open still counts.
     * done runs on main.
     */
    fun recordBackup(context: Context, at: Long, exported: Int, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val saved = try {
                val prefs = prefs(app)
                val left = changesLeft(prefs.getInt(VaultIndex.BACKUP_CHANGES, 0), exported)
                prefs.edit().putLong(VaultIndex.BACKUP_AT, at).putInt(VaultIndex.BACKUP_CHANGES, left).commit()
            } catch (_: Exception) {
                false
            }
            main.post { done(saved) }
        }
    }

    private fun ports(context: Context, cipher: Cipher): VaultPorts {
        val prefs = prefs(context)
        val dir = context.filesDir
        val file = File(dir, VaultFile.NAME)
        return object : VaultPorts {
            override fun hasKey(): Boolean = prefs.contains(VaultIndex.KEY)
            override fun hasFile(): Boolean = file.exists()
            override fun newKey(): ByteArray = ByteArray(VaultFile.KEY_BYTES).also(random::nextBytes)
            override fun unwrap(): ByteArray = VaultKeyWrap.unwrap(cipher, prefs)
            override fun wrap(key: ByteArray): String = VaultKeyWrap.wrap(cipher, key)
            override fun unwrapNew(blob: String): ByteArray = VaultKeyWrap.unwrapBlob(context, blob)

            // Only while no key is stored, so nothing stored is under it. On this thread, as every write is.
            override fun dropNewKey() {
                if (!prefs.contains(VaultIndex.KEY)) VaultKeyWrap.deleteUnlockedKey()
            }

            // Atomic: only this thread writes the vault's prefs. A failed commit leaves no key in memory.
            override fun commitKeyIfAbsent(blob: String): Boolean = commitFirstWrappedKey(prefs, blob)

            override fun readFile(): ByteArray? {
                if (!file.exists()) return null
                if (file.length() > KdbxHeaderCheck.Limits.MAX_FILE_BYTES) throw VaultUnreadable("too_large")
                return file.readBytes()
            }

            override fun writeFile(db: KeePassDatabase, key: ByteArray, copies: KeyCopies): String =
                VaultFile.save(db, dir, key, copies)
            override fun readIndex(): VaultIndex = index(context)
            override fun commitIndex(index: VaultIndex): Boolean =
                prefs.edit().putString(VaultIndex.INDEX, index.toJson()).commit()

            override fun removeLegacy(ids: List<String>): Boolean {
                val legacy = PhoneVault(context)
                return ids.map { legacy.remove(it) }.all { it }
            }

            override fun readDenied(): Set<String> = denied(context)

            // One commit for all, so the groups, the switches and their marks an import chose land together or not
            // at all. The marks are read here, on the vault thread, not from the preview.
            override fun commitChoices(denied: Set<String>, turnOn: TurnOnOnce?): Boolean {
                val kept = denied.filter(GROUP_ID::matches).sorted()
                if (kept.size > MAX_DENIED) return false
                val edit = prefs.edit().putString(VaultIndex.DENIED, JSONArray(kept).toString())
                val writes = turnOn?.writes { key -> runCatching { prefs.getString(key, null) }.getOrNull() }.orEmpty()
                for ((key, value) in writes) {
                    when (value) {
                        is String -> edit.putString(key, value)
                        is Boolean -> edit.putBoolean(key, value)
                    }
                }
                return edit.commit()
            }

            // The locked-usable copy (quick task 261216-tr0, P-04, review 2 fix pass 1), on this thread. Only a debug
            // build reads a PIN out of db, decrypting that one entry's Password and nothing else, and only when there is
            // a copy to compare or the owner's action writes one (review 2A WR-07); a release build decrypts nothing and
            // only ever clears. LockPinVault zeroes the digits and never throws.
            override fun syncDevicePin(db: KeePassDatabase) {
                LockPinVault.keepOrClear(context, copyAllowed(context)) { DevicePinEntry.pinFor(BuildConfig.DEBUG, db) }
            }

            override fun dropDevicePinBefore(changed: KeePassDatabase): PinBefore? =
                LockPinVault.before(context, copyAllowed(context)) { DevicePinEntry.pinFor(BuildConfig.DEBUG, changed) }

            override fun armDevicePin(db: KeePassDatabase, action: DevicePinAction, before: PinBefore?): PinArm =
                LockPinVault.arm(context, copyAllowed(context), action, before) { DevicePinEntry.pinFor(BuildConfig.DEBUG, db) }
        }
    }
}

/**
 * The Vault tab's operations, as pure functions over the database. New entries go into groupId, or FSB's save group
 * when it is null; a delete removes the entry for good, as FSB's does (kotpass records it as a deleted object).
 * draft and reveal only read: they never change the file.
 */
internal object VaultOps {
    /** The group to add to: null for FSB's save group; a group that is gone or in the Recycle Bin is refused. */
    private fun groupFor(db: KeePassDatabase, groupId: String?): UUID? =
        groupId?.let { VaultEdits.usableGroup(db, it) ?: throw VaultInvalid("group") }

    fun addLogin(input: LoginInput, groupId: String? = null): (KeePassDatabase) -> OpResult<String> = { db ->
        val created = VaultModel.createLogin(db, input, groupFor(db, groupId))
        OpResult(created.id, created.db)
    }

    fun addCard(input: CardInput, groupId: String? = null): (KeePassDatabase) -> OpResult<String> = { db ->
        val created = VaultModel.createCard(db, input, group = groupFor(db, groupId))
        OpResult(created.id, created.db)
    }

    /** The edit form's starting values, read only. */
    fun draft(id: String): (KeePassDatabase) -> OpResult<Found<EntryDraft>> = { db ->
        OpResult(Found(VaultEdits.draftOf(db, id)))
    }

    /** VaultEdits.edit: the database to save only when the answer is Updated. */
    fun edit(id: String, login: LoginInput?, card: CardInput?, groupId: String?, expectedModified: Long?):
        (KeePassDatabase) -> OpResult<EditResult> = { db ->
        val (result, changed) = VaultEdits.edit(db, id, login, card, groupId, expectedModified)
        OpResult(result, changed)
    }

    /** Show's value, read only: a login's password or a card's number. Never the Lock screen PIN entry's. */
    fun reveal(id: String): (KeePassDatabase) -> OpResult<Found<String>> = { db ->
        OpResult(Found(VaultEdits.secretOf(db, id)))
    }

    /**
     * Show PIN's value, read only: the Lock screen PIN entry's, and only for an id that names one (DevicePinEntry.shown,
     * review 2B IN-07). The Lock screen PIN section's one read.
     */
    fun revealDevicePin(id: String): (KeePassDatabase) -> OpResult<Found<String>> = { db ->
        OpResult(Found(DevicePinEntry.shown(db, id)))
    }

    /**
     * The Vault tab's add (id null) or change of the Lock screen PIN entry (DevicePinEntry.save). It is the owner's own
     * Save only when the database changed, so only a save the run then writes sets the locked-usable copy, and the
     * answer then says what that came to (D1, D3).
     */
    fun saveDevicePin(id: String?, pin: String): (KeePassDatabase) -> OpResult<DevicePinSaved> = { db ->
        val (result, next) = DevicePinEntry.save(db, id, pin)
        OpResult(
            DevicePinSaved(result, PinArm.NotArmed),
            next,
            devicePin = if (next != null) DevicePinAction.Save else DevicePinAction.None,
            withArm = { arm -> DevicePinSaved(result, arm) },
        )
    }

    /**
     * Use it anyway (D3): after a save the breaker kept, the owner's explicit choice to let FSB use the saved PIN. Read
     * only; it resets the breaker only while the copy already holds the file's one valid entry, and writes no copy.
     */
    fun useDevicePinAnyway(): (KeePassDatabase) -> OpResult<PinArm> = {
        OpResult(PinArm.NotArmed, devicePin = DevicePinAction.Confirm, withArm = { arm -> arm })
    }

    /**
     * Export (D-07), read only: the vault as a KeePass file under password at iterations (VaultExport.write). The
     * vault file is not changed.
     */
    fun export(password: String, iterations: Int): (KeePassDatabase) -> OpResult<ExportFile> = { db ->
        OpResult(VaultExport.write(db, password, iterations))
    }

    /** True when the entry was there and is gone; nothing changes for an id the file does not hold. */
    fun delete(id: String): (KeePassDatabase) -> OpResult<Boolean> = { db ->
        val uuid = runCatching { UUID.fromString(id) }.getOrNull()
        if (uuid == null || VaultFile.views(db).none { it.id == id }) {
            OpResult(false)
        } else {
            OpResult(true, db.removeEntry(uuid))
        }
    }

    /**
     * Import's Merge (FSB's importVault, mode merge): source merged into the vault, appMap's ticked apps applied,
     * and choices stored by the same run, the file's root id read as the vault's. Choices over MAX_DENIED groups
     * refuse the import before anything is merged or written.
     */
    fun merge(source: KeePassDatabase, appMap: Map<String, String>, choices: ImportChoices):
        (KeePassDatabase) -> OpResult<ImportStats> = { db -> imported(db, db, source, appMap, choices) }

    /**
     * Import's Replace (binding answer 1): a fresh vault with the same key, header and root, source merged into it
     * with its Recycle Bin skipped, the vault's previous entries, groups and attachments gone. Entries still in the
     * old per-entry store are not touched; the move picks them up as before.
     */
    fun replace(source: KeePassDatabase, appMap: Map<String, String>, choices: ImportChoices):
        (KeePassDatabase) -> OpResult<ImportStats> = { db -> imported(db, ImportMerge.emptied(db), source, appMap, choices) }

    /**
     * own is the vault as it was, target what the import merges into (own, or Replace's emptied copy). The agent
     * switches to turn on come from the file written, never from the preview (TurnOnOnce.of). An import that leaves
     * the vault exactly as it was changes nothing: the file is not written and no change is counted, while the
     * choices are still stored by the run.
     */
    private fun imported(
        own: KeePassDatabase,
        target: KeePassDatabase,
        source: KeePassDatabase,
        appMap: Map<String, String>,
        choices: ImportChoices,
    ): OpResult<ImportStats> {
        if (choices.refusal() != null) throw VaultInvalid("groups")
        val (merged, stats) = ImportMerge.merge(target, source, appMap)
        val denied = ImportMerge.rootRenamed(choices.denied, source, merged)
        val turnOn = TurnOnOnce.of(own, merged, denied)
        val same = ImportMerge.unchanged(own, merged)
        return OpResult(
            stats.copy(changedVault = !same),
            if (same) null else merged,
            choices = choices.copy(denied = denied, turnOn = turnOn),
        )
    }
}

/** The Vault tab's save of the Lock screen PIN: the edit's result, and what it came to for the locked-usable copy. */
internal data class DevicePinSaved(val result: EditResult, val arm: PinArm)

/** A form's answer: the input to save, or FSB's sentence for what to fix. Nothing is asked for before Ok. */
internal sealed interface FormCheck<out T> {
    /**
     * value can be a secret: the Lock screen PIN form's is the phone's real PIN as a plain String. So toString names
     * no value, as every other type that carries a vault secret does (review 2B WR-02): a log line, a crash report or
     * a test's failure message that prints an Ok prints only "Ok".
     */
    data class Ok<T>(val value: T) : FormCheck<T> {
        override fun toString(): String = "Ok"
    }

    data class Refused(val message: String) : FormCheck<Nothing>
}

/**
 * What the Vault tab's forms accept before they save, with no fingerprint once the vault is updated and one biometric
 * before that: FSB's saveLoginModal and saveCardModal
 * (`extension/ui/vault-page.js` at 83b9b3ba, 1837 and 2033), check for check and in FSB's order, with the phone's
 * app rule where FSB asks for a website. A new login or card needs an app, since an entry with no app is never
 * offered to an agent; an edit keeps the apps it has, so an imported entry that never had one can still be edited
 * without one, and an app picked on edit is added to them. The writers' own limits give FSB's notSaved.
 */
internal object VaultEntryRules {
    const val MAX_PASSWORD_LENGTH = 512

    private val CVV = Regex("\\d{3,4}")
    private val YEAR = Regex("\\d{2}(\\d{2})?")

    fun appAllowed(app: String): Boolean =
        VaultModel.PACKAGE.matches(app) && app != WindowFilter.OWN_PACKAGE

    /** A new entry needs an allowed app; on edit, a picked app must be allowed and none keeps the entry's own. */
    private fun appOk(app: String, edit: Boolean): Boolean =
        if (app.isBlank()) edit else appAllowed(app)

    private fun clean(text: String, max: Int): Boolean = text.length <= max && text.none(Char::isISOControl)

    /**
     * saveLoginModal. A new login needs an app, then a password or a username (FSB's enterSomething). The
     * username is trimmed and the password is not. A new login sends its password, title and notes only when
     * given, its title falling back to label (the app's name); an edit sends the title, username and notes only
     * when they changed, so "" clears one, a cleared title taking label as a new login's does, and a blank
     * password keeps the saved one. On an edit, label is the picked app's name, or the first kept app's.
     */
    fun loginForm(
        app: String,
        title: String,
        username: String,
        password: String,
        notes: String,
        label: String?,
        draft: EntryDraft?,
    ): FormCheck<LoginInput> {
        val user = VaultModel.jsTrim(username)
        if (!appOk(app, draft != null)) return FormCheck.Refused(VaultCopy.CHOOSE_APP)
        if (draft == null && password.isEmpty() && user.isEmpty()) return FormCheck.Refused(VaultCopy.ENTER_SOMETHING)
        val input = if (draft == null) {
            val named = if (title.isNotBlank()) title else label?.trim()?.take(VaultModel.MAX_TITLE_LENGTH).orEmpty()
            LoginInput(
                title = named.ifBlank { null },
                username = user,
                password = password.ifEmpty { null },
                notes = notes.ifEmpty { null },
                app = app,
            )
        } else {
            LoginInput(
                // A cleared title falls back to the app's name, as a new login's does, not to the package name the
                // writer would store. With no name to hand, "" leaves that to the writer.
                title = title.takeIf { it != draft.title }?.let { changed ->
                    changed.ifBlank {
                        label?.filterNot(Char::isISOControl)?.trim()?.take(VaultModel.MAX_TITLE_LENGTH)?.ifBlank { null } ?: changed
                    }
                },
                username = user.takeIf { it != draft.username },
                password = password.ifEmpty { null },
                notes = notes.takeIf { it != draft.notes },
                app = app.ifBlank { null },
            )
        }
        // The phone-only caps (no control characters, and the lengths) hold for what the owner typed: everything on a
        // new login, and on an edit only the fields it changed, so an imported value left as it was never blocks it.
        val capped = if (draft == null) {
            listOf(user to VaultModel.MAX_USERNAME_LENGTH, password to MAX_PASSWORD_LENGTH, title to VaultModel.MAX_TITLE_LENGTH)
        } else {
            listOfNotNull(input.username?.let { it to VaultModel.MAX_USERNAME_LENGTH },
                input.password?.let { it to MAX_PASSWORD_LENGTH }, input.title?.let { it to VaultModel.MAX_TITLE_LENGTH })
        }
        if (capped.any { (value, max) -> !clean(value, max) }) return FormCheck.Refused(VaultCopy.NOT_SAVED)
        return if (writes { VaultModel.writeLogin(it, input) }) FormCheck.Ok(input) else FormCheck.Refused(VaultCopy.NOT_SAVED)
    }

    /**
     * FSB's isFutureExpiry: a month 1 to 12 and a year of 2 or 4 digits that have not passed in today's month.
     */
    fun isFutureExpiry(month: String, year: String, today: YearMonth): Boolean {
        val m = VaultModel.jsTrim(month).toIntOrNull()
        val text = VaultModel.jsTrim(year)
        if (!YEAR.matches(text) || m == null || m !in 1..12) return false
        val y = if (text.length == 2) 2000 + text.toInt() else text.toInt()
        if (y < today.year) return false
        return !(y == today.year && m < today.monthValue)
    }

    /**
     * saveCardModal. A new card needs an app, its number, expiry and holder (cardRequired); an edit cannot clear
     * the holder or expiry a card has, while an imported card that never had them can be edited without them. Then
     * the Luhn check (badCardNumber), the expiry only when it changed (badExpiry, so an expired card's billing can
     * still be edited), and a security code of 3 or 4 digits (badCvv). A new card sends each text field only when
     * given; an edit sends each one that changed, so a blanked billing field is cleared, sends the expiry only when
     * it changed, and keeps the saved number and code when they are left blank.
     */
    fun cardForm(
        app: String,
        nickname: String,
        holder: String,
        number: String,
        month: String,
        year: String,
        cvv: String,
        billingName: String,
        addressLine1: String,
        addressLine2: String,
        city: String,
        stateRegion: String,
        postalCode: String,
        country: String,
        draft: EntryDraft?,
        today: YearMonth,
    ): FormCheck<CardInput> {
        val text = listOf(nickname, holder, billingName, addressLine1, addressLine2, city, stateRegion, postalCode, country)
            .map(VaultModel::jsTrim)
        val nick = text[0]
        val name = text[1]
        val billing = text[2]
        val line1 = text[3]
        val line2 = text[4]
        val town = text[5]
        val state = text[6]
        val postal = text[7]
        val land = text[8]
        val typed = VaultModel.jsTrim(number)
        val code = VaultModel.jsTrim(cvv)
        val yearText = VaultModel.jsTrim(year)
        if (!appOk(app, draft != null)) return FormCheck.Refused(VaultCopy.CHOOSE_APP)
        val expiryChanged = draft == null || month != draft.expiryMonth || yearText != draft.expiryYear
        val needsHolder = draft == null || draft.holder.isNotEmpty()
        val needsExpiry = draft == null || draft.expiryMonth.isNotEmpty() || draft.expiryYear.isNotEmpty() ||
            month.isNotEmpty() || yearText.isNotEmpty()
        if ((draft == null && typed.isEmpty()) || (needsHolder && name.isEmpty()) ||
            (needsExpiry && (month.isEmpty() || yearText.isEmpty()))
        ) return FormCheck.Refused(VaultCopy.CARD_REQUIRED)
        if (typed.isNotEmpty() && !VaultModel.isCardNumber(typed)) return FormCheck.Refused(VaultCopy.BAD_CARD_NUMBER)
        if (expiryChanged && needsExpiry && !isFutureExpiry(month, yearText, today)) return FormCheck.Refused(VaultCopy.BAD_EXPIRY)
        if (code.isNotEmpty() && !CVV.matches(code)) return FormCheck.Refused(VaultCopy.BAD_CVV)
        val input = if (draft == null) {
            CardInput(
                nickname = nick.ifEmpty { null },
                cardholderName = name.ifEmpty { null },
                cardNumber = typed,
                expiryMonth = month,
                expiryYear = yearText,
                cvv = code.ifEmpty { null },
                billingName = billing.ifEmpty { null },
                addressLine1 = line1.ifEmpty { null },
                addressLine2 = line2.ifEmpty { null },
                city = town.ifEmpty { null },
                stateRegion = state.ifEmpty { null },
                postalCode = postal.ifEmpty { null },
                country = land.ifEmpty { null },
                app = app,
            )
        } else {
            val sendExpiry = expiryChanged && needsExpiry
            CardInput(
                nickname = nick.takeIf { it != draft.nickname },
                cardholderName = name.takeIf { it != draft.holder },
                cardNumber = typed.ifEmpty { null },
                expiryMonth = month.takeIf { sendExpiry },
                expiryYear = yearText.takeIf { sendExpiry },
                cvv = code.ifEmpty { null },
                billingName = billing.takeIf { it != draft.billingName },
                addressLine1 = line1.takeIf { it != draft.addressLine1 },
                addressLine2 = line2.takeIf { it != draft.addressLine2 },
                city = town.takeIf { it != draft.city },
                stateRegion = state.takeIf { it != draft.stateRegion },
                postalCode = postal.takeIf { it != draft.postalCode },
                country = land.takeIf { it != draft.country },
                app = app.ifBlank { null },
            )
        }
        // As for a login: every field of a new card, and on an edit only the ones it sends.
        val names = if (draft == null) {
            text.drop(1)
        } else {
            listOfNotNull(input.cardholderName, input.billingName, input.addressLine1, input.addressLine2, input.city,
                input.stateRegion, input.postalCode, input.country)
        }
        val title = if (draft == null) nick else input.nickname
        if ((title != null && !clean(title, VaultModel.MAX_TITLE_LENGTH)) || names.any { !clean(it, VaultModel.MAX_NAME_LENGTH) }) {
            return FormCheck.Refused(VaultCopy.NOT_SAVED)
        }
        return if (writes { VaultModel.writeCard(it, input) }) FormCheck.Ok(input) else FormCheck.Refused(VaultCopy.NOT_SAVED)
    }

    /**
     * The Lock screen PIN form, which takes the PIN twice (review 2A WR-03, 2B IN-05): pin must be 4 to 16 ASCII
     * digits, nothing trimmed (DevicePinEntry.valid), and again must be the same. A mismatch is refused, so nothing is
     * saved and no attempt on the real lock screen is spent on a typo.
     */
    fun devicePinForm(pin: String, again: String): FormCheck<String> = when {
        !DevicePinEntry.valid(pin) -> FormCheck.Refused(VaultCopy.DEVICE_PIN_RULE)
        again != pin -> FormCheck.Refused(VaultCopy.PINS_DIFFER)
        else -> FormCheck.Ok(pin)
    }

    /**
     * What the Lock screen PIN form says while the owner types, before any save (review 2A IN-07). The fields keep
     * exactly what was typed or pasted, so this is where a wrong entry is caught: the rule as soon as either field
     * holds anything but ASCII digits or more than DevicePinEntry.MAX_DIGITS of them; that the two differ once the
     * second can no longer become the first; and the rule again for two equal entries too short to be a PIN. null
     * while nothing is wrong yet. Names no digit.
     */
    fun devicePinTyping(pin: String, again: String): String? {
        fun broken(text: String) = text.length > DevicePinEntry.MAX_DIGITS || text.any { it !in '0'..'9' }
        return when {
            broken(pin) || broken(again) -> VaultCopy.DEVICE_PIN_RULE
            again.isEmpty() -> null
            again != pin && (again.length >= pin.length || !pin.startsWith(again)) -> VaultCopy.PINS_DIFFER
            again == pin && !DevicePinEntry.valid(pin) -> VaultCopy.DEVICE_PIN_RULE
            else -> null
        }
    }

    /** Whether the writer takes the input, tried on a blank entry so nothing is touched. */
    private fun writes(write: (Entry) -> Entry): Boolean = try {
        write(Entry(uuid = UUID.randomUUID()))
        true
    } catch (_: VaultInvalid) {
        false
    }
}
