package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.database.KeePassDatabase
import java.security.MessageDigest

/**
 * What one vault operation touches, so the order below runs on fakes in a JVM test. unwrap and wrap are the two
 * uses of the one cipher the run was given, released by a prompt on a version-1 vault or ready with no prompt on
 * version 2; a run calls exactly one of them, once.
 */
internal interface VaultPorts {
    fun hasKey(): Boolean
    fun hasFile(): Boolean
    /** 32 random bytes. */
    fun newKey(): ByteArray
    fun unwrap(): ByteArray
    fun wrap(key: ByteArray): String
    /**
     * The key back out of blob, a first write's wrap that is not stored yet, with the unlocked-device key itself, not
     * the run's cipher. The caller zeroes it.
     */
    fun unwrapNew(blob: String): ByteArray
    /**
     * Deletes the unlocked-device key after a first write's wrap threw or did not open under it, so the next first
     * write makes and proves a fresh one (review IN-03, review 2 IN-01). Called only before that write's commit, so no wrapped key is stored under it and
     * nothing is lost. Never throws.
     */
    fun dropNewKey()
    /** Stores the wrapped key only while none is stored; false when one already is. */
    fun commitKeyIfAbsent(blob: String): Boolean
    /** The vault file's bytes, or null when there is no file. */
    fun readFile(): ByteArray?
    /**
     * Writes db as the vault file and returns the SHA-256 of the bytes written. The new bytes replace the file
     * only after they open under key and hold what db holds (VaultFile.save); otherwise it throws and the old
     * file stays. That reopen takes its key copy from copies.
     */
    fun writeFile(db: KeePassDatabase, key: ByteArray, copies: KeyCopies): String
    fun readIndex(): VaultIndex
    fun commitIndex(index: VaultIndex): Boolean
    fun removeLegacy(ids: List<String>): Boolean
    /** The groups agents may not use, as stored now. */
    fun readDenied(): Set<String>
    /**
     * Stores denied as the groups agents may not use, and turnOn's switches and marks (TurnOnOnce.writes) unless it
     * is null, in one commit. False when nothing was stored, more than VaultStore.MAX_DENIED groups included.
     */
    fun commitChoices(denied: Set<String>, turnOn: TurnOnOnce?): Boolean
    /**
     * Reconciles the locked-usable copy of the Lock screen PIN with db, the database the file holds when the run ends
     * (quick task 261216-tr0, R2): the copy is kept only when it already holds the PIN of db's one valid marked entry,
     * else cleared. It never sets or changes the copy (D1). Never throws. Called once for every run that opened the
     * file, in its finally, and never by a run that did not.
     */
    fun syncDevicePin(db: KeePassDatabase)

    /**
     * Before writeFile writes changed (review 2A CR-01): the copy is kept only when it already holds changed's PIN,
     * else cleared in its own commit, so the file can never come to hold a PIN the copy disagrees with. What the copy
     * held, for an owner's save after the write (D3); null when a copy that had to go could not be cleared, and then the
     * file is not written. Never throws.
     */
    fun dropDevicePinBefore(changed: KeePassDatabase): PinBefore?

    /**
     * The owner's own action on the Lock screen PIN (D1, D3), once db is what the file holds: right after writeFile
     * returned for a save, or after the operation for a read-only action. The only port that writes the copy. Never
     * throws.
     */
    fun armDevicePin(db: KeePassDatabase, action: DevicePinAction, before: PinBefore?): PinArm
}

/**
 * The owner's own action on the Lock screen PIN that a run carries out (quick task 261216-tr0, review 2 fix pass 1, D1).
 * Only these set or change the locked-usable copy; every other run only keeps or clears it.
 */
internal enum class DevicePinAction {
    /** Every other run: the copy is kept only when it holds the file's PIN, else cleared. */
    None,

    /** The Vault tab's save of the entry, honoured only once written: the copy takes it, and the breaker may reset (D3). */
    Save,

    /** Let the agent unlock with the saved PIN turned on: the copy takes the one valid entry's PIN; the breaker stays (D3). */
    Arm,

    /** Use it anyway, after a save the breaker kept: the breaker resets for the copy as it is; no copy is written (D3). */
    Confirm,
}

/** What an owner's action on the Lock screen PIN came to (D1, D3). */
internal enum class PinArm {
    /** The copy holds the entry's PIN and the breaker is off. */
    Armed,

    /** The copy holds the entry's PIN, which is the one that failed last time, so the breaker stays on (D3). */
    FailedBefore,

    /** The copy holds the entry's PIN, and the breaker stays on: FSB cannot tell it from the one that failed (D3). */
    Tripped,

    /** No copy: the switch is off, a release build, no secure screen lock, no single valid entry, or a failed write. */
    NotArmed,
}

/**
 * What the locked-usable copy held just before a write (dropDevicePinBefore), for an owner's save after it: known, a
 * copy this build wrote was there and read back; same, it held the PIN being written, so it was kept; trips, the
 * breaker's generation then, so a trip that lands during the save is never reset by it (D3, review 2A IN-06).
 */
internal data class PinBefore(val known: Boolean, val same: Boolean, val trips: Long)

/**
 * An operation's answer: value, the database to save when it changed, legacy entries now safe to delete, and an
 * import's group choices and switches, stored by the same run (see VaultSequence.run).
 */
internal data class OpResult<T>(
    val value: T,
    val changed: KeePassDatabase? = null,
    val legacyIds: List<String> = emptyList(),
    val choices: ImportChoices? = null,
    /**
     * The owner's own action on the Lock screen PIN this run carries out: Save only for the Vault tab's save of that
     * entry (VaultOps.saveDevicePin), honoured only once written; Arm and Confirm only for the read-only runs that turn
     * the switch on and Use it anyway. None for every other run, which never sets or changes the copy (D1).
     */
    val devicePin: DevicePinAction = DevicePinAction.None,
    /** For an owner's action: the answer, given what it came to. Used in place of value only when devicePin is not None. */
    val withArm: ((PinArm) -> T)? = null,
)

/**
 * Why a run stopped. None of these is a bridge code. The first three come from VaultSequence.run; the rest from
 * the key step before it (VaultStore.operationCipher): NoKey, nothing is stored to open; UpdatePending, a version-1
 * vault asked with no prompt allowed; NoScreenLock, the phone has no secure screen lock; DeviceLocked, the Keystore
 * refused because the phone is locked; KeyLost, the key a version-2 vault needs is gone; KeyRefused, the phone would
 * not make or use the unlocked-device key, which VaultSequence.run also answers for a first write whose wrap did not
 * open under it; UnknownVersion, the stored key is in a form this version cannot read, another version's or a
 * damaged one, so nothing opens it here.
 */
internal enum class VaultFailure {
    Unreadable, KeyRace, OpError, NoKey, UpdatePending, NoScreenLock, DeviceLocked, KeyLost, KeyRefused, UnknownVersion,
}

internal sealed interface Outcome<out T> {
    data class Done<T>(val value: T) : Outcome<T>
    data class Failed(val failure: VaultFailure) : Outcome<Nothing>
}

/**
 * The order of one vault operation, once its cipher is ready (after its one prompt on a version-1 vault, with none
 * on version 2): the key, the file, the operation, the file again, the index, and the legacy entries last. Pure: no
 * Android type, so every ordering and orphan rule is tested on fakes.
 */
internal object VaultSequence {
    enum class KeyChoice { Unwrap, Wrap, Refused }

    /**
     * A wrapped key opens the file. A file with no key cannot be opened and is never written over. With neither, a
     * write makes the key; a fill, or any other read, has nothing to open.
     */
    fun keyChoice(hasKey: Boolean, hasFile: Boolean, write: Boolean): KeyChoice = when {
        hasKey -> KeyChoice.Unwrap
        hasFile -> KeyChoice.Refused
        write -> KeyChoice.Wrap
        else -> KeyChoice.Refused
    }

    /**
     * Runs op on the vault file under the key the ready cipher opens, released by a prompt on a version-1 vault or
     * with no prompt on version 2. wrapping is a first write: it makes a key, wraps it, proves the wrap opens to that
     * key, as the one-time update does, and commits it only while no key is stored. A wrap that does not open is
     * KeyRefused, with nothing committed and the unlocked-device key dropped, since an earlier try may have left one
     * that nothing tested (review IN-03); a wrap that throws drops it too (review 2 IN-01). When the run ends, however it ends, the database is dropped, and the key
     * array and every copy of it handed to kotpass (copies: the open's, and the save's reopen) are zeroed.
     *
     * The locked-usable copy of the Lock screen PIN follows the file (quick task 261216-tr0, P-04, review 2 fix pass 1):
     * - before writeFile, the copy is kept only when it already holds the PIN being written, else cleared in its own
     *   commit (CR-01); a copy that could not be cleared stops the write, so no process death can leave the file and
     *   the copy disagreeing;
     * - right after writeFile returns, an owner's save sets the copy (armDevicePin), before the choices, the index and
     *   the legacy entries; a read-only owner's action does so after its operation;
     * - in the finally, every run that opened the file keeps or clears the copy once, from the database the file then
     *   holds: the changed one once writeFile returned, else the opened one. A run that never opened the file has
     *   nothing true to reconcile from and leaves the copy alone. That reconcile never changes how the run ends.
     */
    fun <T> run(
        ports: VaultPorts,
        wrapping: Boolean,
        op: (KeePassDatabase) -> OpResult<T>,
        copies: KeyCopies = KeyCopies(),
    ): Outcome<T> {
        // The database, the answer and the key are this call's locals: nothing of them outlives the run.
        var key: ByteArray? = null
        // The database the file holds, once it opened.
        var held: KeePassDatabase? = null
        try {
            if (wrapping) {
                if (ports.hasKey()) return Outcome.Failed(VaultFailure.KeyRace)
                if (ports.hasFile()) return Outcome.Failed(VaultFailure.Unreadable)
                val made = ports.newKey()
                key = made
                val blob = try {
                    ports.wrap(made)
                } catch (_: Exception) {
                    // The key may be an orphan an earlier try left untested, whose use fails past its init: drop it,
                    // so the next first write proves a fresh one instead of failing on it again (review 2 IN-01).
                    ports.dropNewKey()
                    return Outcome.Failed(VaultFailure.OpError)
                }
                if (!opensTo(ports, blob, made)) {
                    ports.dropNewKey()
                    return Outcome.Failed(VaultFailure.KeyRefused)
                }
                if (!ports.commitKeyIfAbsent(blob)) return Outcome.Failed(VaultFailure.KeyRace)
            } else {
                if (!ports.hasKey()) return Outcome.Failed(VaultFailure.Unreadable)
                key = try {
                    ports.unwrap()
                } catch (_: Exception) {
                    return Outcome.Failed(VaultFailure.Unreadable)
                }
            }
            val unlocked = key

            val bytes: ByteArray?
            val opened: KeePassDatabase
            try {
                bytes = ports.readFile()
                // A key with no file is an empty vault; the file is made on its first change.
                opened = if (bytes == null) VaultFile.create(unlocked, copies) else VaultFile.open(bytes, unlocked, copies)
            } catch (_: Exception) {
                return Outcome.Failed(VaultFailure.Unreadable)
            } catch (_: OutOfMemoryError) {
                // A file, or a KDF, too large for this heap: the vault cannot be opened here, and the process lives.
                return Outcome.Failed(VaultFailure.Unreadable)
            } catch (_: StackOverflowError) {
                // A file nested deeper than the reader's stack holds: unreadable here, and the process lives.
                return Outcome.Failed(VaultFailure.Unreadable)
            }
            held = opened
            val digest = bytes?.let(VaultFile::digest).orEmpty()
            val stored = ports.readIndex()
            // An index from another file, one written before it kept the group tree (every index built from a file
            // holds at least the root), or one left listing entries after the file went, is rebuilt. So is one that
            // lists an entry the file marks as the Lock screen PIN, as an older build wrote it; that check reads only
            // the entries' ids and markers, never a value (review 2A WR-07), and can never fail the run. So is one that
            // lists a Lock screen PIN without saying whether FSB can use it (review 2B WR-05).
            val stale = (if (bytes != null) stored.digest != digest || stored.groups.isEmpty() else stored != VaultIndex.EMPTY) ||
                runCatching { DevicePinEntry.indexListsMarked(stored, opened) }.getOrDefault(false) ||
                stored.devicePinUnknown()

            val answer = try {
                op(opened)
            } catch (_: Exception) {
                return Outcome.Failed(VaultFailure.OpError)
            } catch (_: StackOverflowError) {
                // An export's encode or an import's merge of a structure too deep for this stack.
                return Outcome.Failed(VaultFailure.OpError)
            }

            // An import's group choices, as FSB's importVault keeps them: the groups it turns off are off before the
            // file changes, so no failure or process death past here leaves one open to agents. The exact choice
            // follows the file, before the index lists what it brought. A file that is not written puts the earlier
            // set back, so the choices are not kept; a set that cannot be put back stays the stricter one.
            val choices = answer.choices
            val before = if (choices == null) null else try {
                ports.readDenied()
            } catch (_: Exception) {
                return Outcome.Failed(VaultFailure.OpError)
            }
            if (choices != null && !keep(ports, checkNotNull(before) + choices.denied, null)) {
                return Outcome.Failed(VaultFailure.OpError)
            }

            var indexed = true
            val changed = answer.changed
            val action = answer.devicePin
            // What an owner's action on the Lock screen PIN came to; NotArmed for every other run.
            var armed = PinArm.NotArmed
            if (changed == null && choices != null) keep(ports, choices.denied, choices.turnOn)
            if (changed != null) {
                // CR-01: before the file can change, the copy is kept only when it already holds the PIN being written.
                val pinBefore = dropBefore(ports, changed)
                if (pinBefore == null) {
                    before?.let { keep(ports, it, null) }
                    return Outcome.Failed(VaultFailure.OpError)
                }
                val written = try {
                    ports.writeFile(changed, unlocked, copies)
                } catch (_: Exception) {
                    before?.let { keep(ports, it, null) }
                    return Outcome.Failed(VaultFailure.OpError)
                } catch (_: OutOfMemoryError) {
                    // The save, or its reopen, ran out of heap; the old file stays.
                    before?.let { keep(ports, it, null) }
                    return Outcome.Failed(VaultFailure.OpError)
                } catch (_: StackOverflowError) {
                    // The save, or its reopen, nested deeper than the stack holds; the old file stays.
                    before?.let { keep(ports, it, null) }
                    return Outcome.Failed(VaultFailure.OpError)
                }
                // The file now holds the change, so the reconcile reads it, and the owner's save counts only from here:
                // its copy is written at once, before anything else this run commits (CR-01).
                held = changed
                if (action == DevicePinAction.Save) armed = arm(ports, changed, action, pinBefore)
                if (choices != null) keep(ports, choices.denied, choices.turnOn)
                // The file is the truth, and it now holds the change: the operation happened. An index that did
                // not commit is stale, and the next run rebuilds it from the file's digest. Saying nothing was
                // saved would only invite the owner to add the same entry twice.
                indexed = try {
                    ports.commitIndex(VaultIndex.build(VaultFile.views(changed), written, VaultIndex.groupsOf(changed)))
                } catch (_: Exception) {
                    false
                }
            } else {
                // A read-only owner's action: turning the switch on, or Use it anyway. A save that wrote nothing is not one.
                if (action == DevicePinAction.Arm || action == DevicePinAction.Confirm) armed = arm(ports, opened, action, null)
                if (stale) {
                    indexed = try {
                        // With no file there is nothing to list, so the index is EMPTY again, groups included.
                        val groups = if (bytes != null) VaultIndex.groupsOf(opened) else emptyList()
                        ports.commitIndex(VaultIndex.build(VaultFile.views(opened), digest, groups))
                    } catch (_: Exception) {
                        false
                    }
                }
            }

            // Last, and only when every step before it held: the entries are in the file and in the index. A stale
            // index keeps the legacy keys, as a failed rebuild does; a later move finds the entries in the file.
            if (answer.legacyIds.isNotEmpty() && indexed) {
                try {
                    ports.removeLegacy(answer.legacyIds)
                } catch (_: Exception) {
                    // The keys stay; a later move finds the entries in the file and deletes them then.
                }
            }
            val withArm = answer.withArm
            return Outcome.Done(if (withArm != null && action != DevicePinAction.None) withArm(armed) else answer.value)
        } finally {
            // First, while the database is still whole: the one reconcile of the run, from the file as it now is. It
            // only keeps or clears the copy (D1).
            held?.let { sync(ports, it) }
            // After the save and its reopen: the databases are this call's locals and are dropped here.
            key?.fill(0)
            copies.close()
        }
    }

    /**
     * ports.syncDevicePin, with every throw swallowed, OutOfMemoryError and StackOverflowError included: the
     * locked-usable copy never changes how a run ends.
     */
    private fun sync(ports: VaultPorts, db: KeePassDatabase) {
        try {
            ports.syncDevicePin(db)
        } catch (_: Exception) {
            // The run's outcome stands; the next run that opens the file reconciles again.
        } catch (_: OutOfMemoryError) {
            // As above.
        } catch (_: StackOverflowError) {
            // As above.
        }
    }

    /**
     * ports.dropDevicePinBefore, with every throw read as a copy that could not be cleared: null, so the write does not
     * happen. Failing closed costs a save, never a PIN the copy and the file disagree on (CR-01).
     */
    private fun dropBefore(ports: VaultPorts, changed: KeePassDatabase): PinBefore? = try {
        ports.dropDevicePinBefore(changed)
    } catch (_: Exception) {
        null
    } catch (_: OutOfMemoryError) {
        null
    } catch (_: StackOverflowError) {
        null
    }

    /** ports.armDevicePin, with every throw read as no copy written: NotArmed. */
    private fun arm(ports: VaultPorts, db: KeePassDatabase, action: DevicePinAction, before: PinBefore?): PinArm = try {
        ports.armDevicePin(db, action, before)
    } catch (_: Exception) {
        PinArm.NotArmed
    } catch (_: OutOfMemoryError) {
        PinArm.NotArmed
    } catch (_: StackOverflowError) {
        PinArm.NotArmed
    }

    /** Whether a first write's blob unwraps to key. The copy unwrapNew returned is zeroed before this answers. */
    private fun opensTo(ports: VaultPorts, blob: String, key: ByteArray): Boolean {
        val check = try {
            ports.unwrapNew(blob)
        } catch (_: Exception) {
            return false
        }
        return try {
            MessageDigest.isEqual(check, key)
        } finally {
            check.fill(0)
        }
    }

    /** ports.commitChoices, false for a throw as for a refusal. */
    private fun keep(ports: VaultPorts, denied: Set<String>, turnOn: TurnOnOnce?): Boolean = try {
        ports.commitChoices(denied, turnOn)
    } catch (_: Exception) {
        false
    }
}
