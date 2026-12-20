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
     * Reconciles the locked-usable copy of the Lock screen PIN with db, the database the file holds when the run ends:
     * the copy holds the PIN of its one valid marked entry, or nothing (quick task 261216-tr0, R2). ownerSaved is true
     * only when the run wrote the owner's own Vault-tab save of that entry. Never throws. Called once for every run that
     * opened the file, and never by a run that did not.
     */
    fun syncDevicePin(db: KeePassDatabase, ownerSaved: Boolean)
}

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
     * True only for the Vault tab's save of the Lock screen PIN entry (VaultOps.saveDevicePin), and honoured only once
     * that save is written.
     */
    val devicePinSaved: Boolean = false,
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
     * Before that, a run that opened the file reconciles the locked-usable copy of the Lock screen PIN, once, with the
     * database the file then holds (quick task 261216-tr0, P-04): the changed one once writeFile returned, else the
     * opened one, so a failed write, a throwing operation and a read all reconcile from the file as it is. Only a
     * written save of that entry by the owner passes ownerSaved. A run that never opened the file has nothing true to
     * reconcile from and leaves the copy alone. The reconcile never changes how the run ends.
     */
    fun <T> run(
        ports: VaultPorts,
        wrapping: Boolean,
        op: (KeePassDatabase) -> OpResult<T>,
        copies: KeyCopies = KeyCopies(),
    ): Outcome<T> {
        // The database, the answer and the key are this call's locals: nothing of them outlives the run.
        var key: ByteArray? = null
        // The database the file holds, once it opened, and whether the owner's save of the Lock screen PIN is in it.
        var held: KeePassDatabase? = null
        var ownerSaved = false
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
            // the entries' ids and markers, never a value (review 2A WR-07), and can never fail the run.
            val stale = (if (bytes != null) stored.digest != digest || stored.groups.isEmpty() else stored != VaultIndex.EMPTY) ||
                runCatching { DevicePinEntry.indexListsMarked(stored, opened) }.getOrDefault(false)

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
            if (changed == null && choices != null) keep(ports, choices.denied, choices.turnOn)
            if (changed != null) {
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
                // The file now holds the change, so the reconcile reads it, and the owner's save counts only from here.
                held = changed
                ownerSaved = answer.devicePinSaved
                if (choices != null) keep(ports, choices.denied, choices.turnOn)
                // The file is the truth, and it now holds the change: the operation happened. An index that did
                // not commit is stale, and the next run rebuilds it from the file's digest. Saying nothing was
                // saved would only invite the owner to add the same entry twice.
                indexed = try {
                    ports.commitIndex(VaultIndex.build(VaultFile.views(changed), written, VaultIndex.groupsOf(changed)))
                } catch (_: Exception) {
                    false
                }
            } else if (stale) {
                indexed = try {
                    // With no file there is nothing to list, so the index is EMPTY again, groups included.
                    val groups = if (bytes != null) VaultIndex.groupsOf(opened) else emptyList()
                    ports.commitIndex(VaultIndex.build(VaultFile.views(opened), digest, groups))
                } catch (_: Exception) {
                    false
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
            return Outcome.Done(answer.value)
        } finally {
            // First, while the database is still whole: the one reconcile of the run, from the file as it now is.
            held?.let { sync(ports, it, ownerSaved) }
            // After the save and its reopen: the databases are this call's locals and are dropped here.
            key?.fill(0)
            copies.close()
        }
    }

    /**
     * ports.syncDevicePin, with every throw swallowed, OutOfMemoryError and StackOverflowError included: the
     * locked-usable copy never changes how a run ends.
     */
    private fun sync(ports: VaultPorts, db: KeePassDatabase, ownerSaved: Boolean) {
        try {
            ports.syncDevicePin(db, ownerSaved)
        } catch (_: Exception) {
            // The run's outcome stands; the next run that opens the file reconciles again.
        } catch (_: OutOfMemoryError) {
            // As above.
        } catch (_: StackOverflowError) {
            // As above.
        }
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
