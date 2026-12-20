package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.modifiers.modifyCredentials
import app.keemobile.kotpass.models.CustomDataValue
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryValue
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException
import java.security.SecureRandom
import java.util.UUID
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * The order of one vault operation, on fakes for the Keystore and the prefs and the real vault file in a temporary
 * folder: one cipher use per operation, key then file then index then legacy removal, and the orphan rules.
 */
class VaultSequenceTest {
    @get:Rule val temp = TemporaryFolder()

    /** The ports, with every call logged. The "wrapped" key is kept as a plain copy; the Keystore is not here. */
    private class FakePorts(val dir: File) : VaultPorts {
        val calls = mutableListOf<String>()
        val handed = mutableListOf<ByteArray>()
        val removed = mutableListOf<List<String>>()
        var storedKey: ByteArray? = null
        var index: VaultIndex = VaultIndex.EMPTY
        var raceOnCommit = false
        var unwrapFails = false
        var writeFails = false
        var indexCommits = true
        var indexThrows = false
        var readRunsOut = false
        var writeRunsOut = false
        /**
         * The unlocked-device key a first write finds. false opens its wrap to another key, unwrapNewThrows does not
         * open it, and wrapThrows fails its use past the cipher's init, as an untested orphan key might. Dropping the
         * key, and only that, gives the next first write a fresh key that works (review 2, test overstatement).
         */
        var wrapOpens = true
        var unwrapNewThrows = false
        var wrapThrows = false
        var dropped = 0
        private var wrapped: ByteArray? = null
        private val random = SecureRandom()

        val file get() = File(dir, VaultFile.NAME)
        val cipherUses get() = calls.count { it == "wrap" || it == "unwrap" }

        override fun hasKey(): Boolean {
            calls += "hasKey"
            return storedKey != null
        }

        override fun hasFile(): Boolean {
            calls += "hasFile"
            return file.exists()
        }

        override fun newKey(): ByteArray {
            calls += "newKey"
            return ByteArray(VaultFile.KEY_BYTES).also(random::nextBytes).also { handed += it }
        }

        override fun unwrap(): ByteArray {
            calls += "unwrap"
            if (unwrapFails) throw IllegalStateException("tag mismatch")
            return checkNotNull(storedKey).copyOf().also { handed += it }
        }

        override fun wrap(key: ByteArray): String {
            calls += "wrap"
            if (wrapThrows) throw IllegalStateException("keystore operation failed")
            wrapped = key.copyOf()
            return "wrapped"
        }

        override fun unwrapNew(blob: String): ByteArray {
            calls += "unwrapNew"
            if (unwrapNewThrows) throw IllegalStateException("device locked")
            val back = checkNotNull(wrapped).copyOf()
            if (!wrapOpens) back[0] = (back[0] + 1).toByte()
            return back.also { handed += it }
        }

        override fun dropNewKey() {
            calls += "dropNewKey"
            dropped++
            // The bad key is deleted: the next first write makes a fresh one, which works.
            wrapOpens = true
            unwrapNewThrows = false
            wrapThrows = false
        }

        override fun commitKeyIfAbsent(blob: String): Boolean {
            calls += "commitKey"
            if (raceOnCommit || storedKey != null) return false
            storedKey = wrapped
            return true
        }

        override fun readFile(): ByteArray? {
            calls += "readFile"
            if (readRunsOut) throw OutOfMemoryError("Java heap space")
            return if (file.exists()) file.readBytes() else null
        }

        override fun writeFile(db: KeePassDatabase, key: ByteArray, copies: KeyCopies): String {
            calls += "writeFile"
            if (dead) throw ProcessDeath()
            if (writeFails) throw IOException("disk full")
            if (writeRunsOut) throw OutOfMemoryError("Java heap space")
            trace += "writeFile"
            val sum = VaultFile.save(db, dir, key, copies)
            // The file is replaced, and the process dies before anything after it runs (review 2A CR-01).
            if (deathAt == "afterWrite") {
                dead = true
                throw ProcessDeath()
            }
            return sum
        }

        override fun readIndex(): VaultIndex {
            calls += "readIndex"
            return index
        }

        override fun commitIndex(index: VaultIndex): Boolean {
            calls += "commitIndex"
            alive("commitIndex")
            trace += "commitIndex"
            if (indexThrows) throw IllegalStateException("prefs")
            if (!indexCommits) return false
            this.index = index
            return true
        }

        override fun removeLegacy(ids: List<String>): Boolean {
            calls += "removeLegacy"
            removed += ids
            return true
        }

        override fun readDenied(): Set<String> {
            calls += "readDenied"
            return emptySet()
        }

        override fun commitChoices(denied: Set<String>, turnOn: TurnOnOnce?): Boolean {
            calls += "commitChoices"
            alive("commitChoices")
            trace += "commitChoices"
            return true
        }

        // ---- The Lock screen PIN's locked-usable copy, kept out of calls so every ordering assertion above reads as
        // it did before plan 2. It runs LockPinVault's own rules over MemoryPrefs and a plain JCE key, as VaultStore's
        // ports run them over the vault's prefs and the no-auth Keystore key.

        val pinPrefs = MemoryPrefs()
        val pinKey: SecretKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
        val pinGen = LockPinVault.Generation()
        /** A debug build, the switch on and a secure screen lock (D2, D5). */
        var pinAllowed = true
        /** The PIN each finally's reconcile read in the database it was given, null for none. */
        val syncs = mutableListOf<String?>()
        /** The copy's own steps, and the writes and commits around them, in order. */
        val trace = mutableListOf<String>()
        var syncThrows = false
        var dropThrows = false
        /** The step at which the process dies: "afterWrite" (the file replaced), or a port's name. Nothing runs after. */
        var deathAt: String? = null
        var dead = false

        /** The copy's digits, or null. */
        fun copy(): String? {
            var seen: String? = null
            LockPinVault.use(pinPrefs, pinKey) { digits -> seen = String(digits); true }
            return seen
        }

        fun tripped(): Boolean = LockPinVault.breakerTripped(pinPrefs)

        /** The PIN the vault file now holds, read back with the stored key. */
        fun filePin(): String? {
            if (!file.exists()) return null
            val db = VaultFile.open(file.readBytes(), checkNotNull(storedKey), KeyCopies())
            return DevicePinEntry.pinOf(db)?.let { String(it) }
        }

        private fun alive(step: String) {
            if (dead) throw ProcessDeath()
            if (deathAt == step) {
                dead = true
                throw ProcessDeath()
            }
        }

        override fun syncDevicePin(db: KeePassDatabase) {
            alive("syncDevicePin")
            val pin = DevicePinEntry.pinOf(db)
            syncs += pin?.let { String(it) }
            pin?.fill('\u0000')
            trace += "sync"
            if (syncThrows) throw IllegalStateException("keystore")
            LockPinVault.keepOrClear(pinPrefs, { pinKey }, pinAllowed, { DevicePinEntry.pinOf(db) }, pinGen)
        }

        override fun dropDevicePinBefore(changed: KeePassDatabase): PinBefore? {
            alive("dropDevicePinBefore")
            trace += "drop"
            if (dropThrows) throw IllegalStateException("prefs")
            return LockPinVault.before(pinPrefs, { pinKey }, pinAllowed, { DevicePinEntry.pinOf(changed) }, pinGen)
        }

        override fun armDevicePin(db: KeePassDatabase, action: DevicePinAction, before: PinBefore?): PinArm {
            alive("armDevicePin")
            trace += "arm:$action"
            return LockPinVault.arm(pinPrefs, { pinKey }, pinAllowed, action, before, { DevicePinEntry.pinOf(db) }, pinGen)
        }
    }

    /** The process dying: an Error no step catches, so nothing after it runs, the run's finally included. */
    private class ProcessDeath : Error("process death")

    private fun ports() = FakePorts(temp.newFolder())

    private fun login(app: String = APP, username: String = "ada", legacyKey: String? = null) =
        VaultOps.addLogin(LoginInput(title = "Mail", username = username, password = "pw-$username", app = app, legacyKey = legacyKey))

    /** A first write that leaves a key, a file with one login and its index. Returns the login's id. */
    private fun seeded(ports: FakePorts): String {
        val id = (VaultSequence.run(ports, wrapping = true, login()) as Outcome.Done).value
        ports.calls.clear()
        ports.handed.clear()
        ports.syncs.clear()
        ports.trace.clear()
        return id
    }

    /** seeded, then the Vault tab's add of the Lock screen PIN "428913", which sets the copy. Returns the PIN entry's id. */
    private fun withPin(ports: FakePorts): String {
        seeded(ports)
        assertEquals(DevicePinSaved(EditResult.Updated, PinArm.Armed),
            (VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(null, "428913")) as Outcome.Done).value)
        assertEquals("428913", ports.copy())
        ports.calls.clear()
        ports.handed.clear()
        ports.syncs.clear()
        ports.trace.clear()
        return ports.index.devicePins.single()
    }

    private fun fill(id: String, username: Boolean = false): (KeePassDatabase) -> OpResult<FillCheck> = { db ->
        OpResult(fillCheck(VaultFile.views(db), id, VaultKind.Login, APP, emptySet(), VaultSwitches(), username))
    }

    private fun assertZeroed(ports: FakePorts) {
        assertTrue("no key was handed out", ports.handed.isNotEmpty())
        ports.handed.forEach { key -> assertTrue("a key array was left set", key.all { it == 0.toByte() }) }
    }

    @Test fun theKeyChoiceFollowsTheOrphanRules() {
        assertEquals(VaultSequence.KeyChoice.Unwrap, VaultSequence.keyChoice(hasKey = true, hasFile = true, write = false))
        assertEquals(VaultSequence.KeyChoice.Unwrap, VaultSequence.keyChoice(hasKey = true, hasFile = false, write = true))
        // A file with no key cannot be opened, and a write never covers it.
        assertEquals(VaultSequence.KeyChoice.Refused, VaultSequence.keyChoice(hasKey = false, hasFile = true, write = true))
        assertEquals(VaultSequence.KeyChoice.Refused, VaultSequence.keyChoice(hasKey = false, hasFile = true, write = false))
        assertEquals(VaultSequence.KeyChoice.Wrap, VaultSequence.keyChoice(hasKey = false, hasFile = false, write = true))
        // A fill never makes a key.
        assertEquals(VaultSequence.KeyChoice.Refused, VaultSequence.keyChoice(hasKey = false, hasFile = false, write = false))
    }

    @Test fun eachOperationUsesTheCipherOnce() {
        val ports = ports()
        VaultSequence.run(ports, wrapping = true, login())
        assertEquals(1, ports.cipherUses)
        assertEquals(listOf("wrap"), ports.calls.filter { it == "wrap" || it == "unwrap" })

        ports.calls.clear()
        val added = (VaultSequence.run(ports, wrapping = false, login(username = "bob")) as Outcome.Done).value
        assertEquals(listOf("unwrap"), ports.calls.filter { it == "wrap" || it == "unwrap" })

        ports.calls.clear()
        val check = (VaultSequence.run(ports, wrapping = false, fill(added)) as Outcome.Done).value
        assertTrue(check is FillCheck.Ready)
        assertEquals(1, ports.cipherUses)

        ports.calls.clear()
        assertEquals(true, (VaultSequence.run(ports, wrapping = false, VaultOps.delete(added)) as Outcome.Done).value)
        assertEquals(1, ports.cipherUses)
    }

    @Test fun aFirstWriteCommitsTheKeyThenTheFileThenTheIndex() {
        val ports = ports()
        val id = (VaultSequence.run(ports, wrapping = true, login()) as Outcome.Done).value
        val steps = ports.calls.filter { it in setOf("newKey", "wrap", "commitKey", "writeFile", "commitIndex") }
        assertEquals(listOf("newKey", "wrap", "commitKey", "writeFile", "commitIndex"), steps)
        assertTrue(ports.file.exists())
        assertEquals(VaultFile.digest(ports.file.readBytes()), ports.index.digest)
        assertEquals(listOf(id), ports.index.entries.map { it.id })
        assertEquals(listOf(APP), ports.index.entries.single().apps)
        // The key it committed opens the file it wrote.
        val opened = VaultFile.open(ports.file.readBytes(), checkNotNull(ports.storedKey), KeyCopies())
        assertEquals(listOf(id), VaultFile.views(opened).map { it.id })
    }

    /** Review IN-03: a first write proves its wrap opens to the key before it commits, as the update does. */
    @Test fun aFirstWriteProvesItsWrapBeforeItCommits() {
        val ports = ports()
        VaultSequence.run(ports, wrapping = true, login())
        val steps = ports.calls.filter { it in setOf("newKey", "wrap", "unwrapNew", "commitKey", "writeFile") }
        assertEquals(listOf("newKey", "wrap", "unwrapNew", "commitKey", "writeFile"), steps)
        assertEquals(0, ports.dropped)
        // The check's copy is zeroed with the key, and the check is not a second use of the run's cipher.
        assertZeroed(ports)
        assertEquals(1, ports.cipherUses)
        // A later write unwraps the stored key and never checks a wrap.
        ports.calls.clear()
        VaultSequence.run(ports, wrapping = false, login(username = "bob"))
        assertFalse("unwrapNew" in ports.calls)
    }

    /**
     * A key an earlier try left behind, which nothing tested (a process killed between making it and its round trip,
     * or a wipe that failed), is reused by the next first write. Its wrap is checked like any other: one that opens
     * to another key, or does not open, commits nothing, writes nothing, and drops the key so the next first write
     * makes and proves a fresh one.
     */
    @Test fun aReusedKeyWhoseWrapDoesNotOpenCommitsNothingAndIsDropped() {
        for (throws in listOf(false, true)) {
            val ports = ports()
            ports.wrapOpens = throws
            ports.unwrapNewThrows = throws
            assertEquals(Outcome.Failed(VaultFailure.KeyRefused), VaultSequence.run(ports, wrapping = true, login()))
            assertEquals(listOf("hasKey", "hasFile", "newKey", "wrap", "unwrapNew", "dropNewKey"), ports.calls)
            assertEquals(1, ports.dropped)
            assertNull(ports.storedKey)
            assertFalse(ports.file.exists())
            assertZeroed(ports)
            // The next first write, on the fresh key only the drop gives it, saves: nothing here resets the fake.
            ports.calls.clear()
            assertTrue(VaultSequence.run(ports, wrapping = true, login()) is Outcome.Done)
            assertTrue(ports.file.exists())
            assertEquals(1, ports.dropped)
        }
        assertEquals("vault_unreadable", fillCode(VaultFailure.KeyRefused))
    }

    /**
     * Review 2 IN-01: an orphan key whose use fails past its cipher's init makes the wrap itself throw. That drops the
     * key too, so the next first write makes a fresh one rather than failing on it for ever.
     */
    @Test fun aWrapThatThrowsCommitsNothingAndDropsTheKey() {
        val ports = ports()
        ports.wrapThrows = true
        assertEquals(Outcome.Failed(VaultFailure.OpError), VaultSequence.run(ports, wrapping = true, login()))
        assertEquals(listOf("hasKey", "hasFile", "newKey", "wrap", "dropNewKey"), ports.calls)
        assertEquals(1, ports.dropped)
        assertNull(ports.storedKey)
        assertFalse(ports.file.exists())
        assertZeroed(ports)
        ports.calls.clear()
        assertTrue(VaultSequence.run(ports, wrapping = true, login()) is Outcome.Done)
        assertTrue(ports.file.exists())
        assertEquals(1, ports.dropped)
    }

    @Test fun aFirstWriteThatFindsAKeyStopsBeforeTheCipherWithNothingWritten() {
        val ports = ports()
        ports.storedKey = ByteArray(VaultFile.KEY_BYTES) { 7 }
        assertEquals(Outcome.Failed(VaultFailure.KeyRace), VaultSequence.run(ports, wrapping = true, login()))
        assertEquals(0, ports.cipherUses)
        assertFalse("newKey" in ports.calls)
        assertFalse("writeFile" in ports.calls)
        assertFalse("commitIndex" in ports.calls)
        assertFalse(ports.file.exists())
    }

    @Test fun aFirstWriteThatLosesTheKeyRaceWritesNothing() {
        val ports = ports()
        ports.raceOnCommit = true
        assertEquals(Outcome.Failed(VaultFailure.KeyRace), VaultSequence.run(ports, wrapping = true, login()))
        assertEquals(1, ports.cipherUses)
        assertFalse("readFile" in ports.calls)
        assertFalse("writeFile" in ports.calls)
        assertFalse("commitIndex" in ports.calls)
        assertFalse(ports.file.exists())
        assertNull(ports.storedKey)
        assertZeroed(ports)
    }

    @Test fun aFirstWriteNeverCoversAFileThatHasNoKey() {
        val ports = ports()
        val other = ports()
        VaultSequence.run(other, wrapping = true, login())
        other.file.copyTo(ports.file)
        val before = ports.file.readBytes()
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), VaultSequence.run(ports, wrapping = true, login()))
        assertEquals(0, ports.cipherUses)
        assertFalse("writeFile" in ports.calls)
        assertArrayEquals(before, ports.file.readBytes())
    }

    @Test fun aReadWithNoKeyIsUnreadable() {
        val ports = ports()
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), VaultSequence.run(ports, wrapping = false, fill(UUID.randomUUID().toString())))
        assertEquals(0, ports.cipherUses)
    }

    @Test fun aFailedUnwrapIsUnreadable() {
        val ports = ports()
        val id = seeded(ports)
        ports.unwrapFails = true
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), VaultSequence.run(ports, wrapping = false, fill(id)))
        assertFalse("readFile" in ports.calls)
    }

    @Test fun aKeyWithNoFileOpensAsAnEmptyVault() {
        val ports = ports()
        ports.storedKey = ByteArray(VaultFile.KEY_BYTES) { 3 }
        val outcome = VaultSequence.run(ports, wrapping = false, op = { db -> OpResult(VaultFile.views(db).size) })
        assertEquals(Outcome.Done(0), outcome)
        assertFalse("writeFile" in ports.calls)
        assertFalse(ports.file.exists())
        // Its first change makes the file under the same key.
        val id = (VaultSequence.run(ports, wrapping = false, login()) as Outcome.Done).value
        val opened = VaultFile.open(ports.file.readBytes(), checkNotNull(ports.storedKey), KeyCopies())
        assertEquals(listOf(id), VaultFile.views(opened).map { it.id })
    }

    private fun records(vararg ids: String) = ids.map { LegacyRecord(it, APP, VaultKind.Login, "user-$it", "secret-$it") }

    private fun migration(records: List<LegacyRecord>): (KeePassDatabase) -> OpResult<Int> =
        { db -> VaultMigration.migrate(db, records) { "Mail" } }

    @Test fun aMoveRemovesItsLegacyEntriesOnlyAfterTheFileAndTheIndex() {
        val ports = ports()
        val ids = listOf(UUID.randomUUID().toString(), UUID.randomUUID().toString())
        val outcome = VaultSequence.run(ports, wrapping = true, migration(records(*ids.toTypedArray())))
        assertEquals(Outcome.Done(2), outcome)
        val writeAt = ports.calls.indexOf("writeFile")
        val indexAt = ports.calls.indexOf("commitIndex")
        val removeAt = ports.calls.indexOf("removeLegacy")
        assertTrue(writeAt in 0 until indexAt)
        assertTrue(indexAt < removeAt)
        assertEquals(removeAt, ports.calls.lastIndex)
        assertEquals(listOf(ids), ports.removed)
        assertEquals(2, ports.index.entries.size)
    }

    @Test fun nothingIsRemovedWhenTheOperationThrows() {
        val ports = ports()
        seeded(ports)
        val outcome = VaultSequence.run<Int>(ports, wrapping = false, op = { throw IllegalStateException("op") })
        assertEquals(Outcome.Failed(VaultFailure.OpError), outcome)
        assertTrue(ports.removed.isEmpty())
        assertFalse("writeFile" in ports.calls)
        assertZeroed(ports)
    }

    @Test fun aRefusedWriterIsAnOperationErrorWithNothingWritten() {
        val ports = ports()
        seeded(ports)
        val before = ports.file.readBytes()
        val outcome = VaultSequence.run(ports, wrapping = false, VaultOps.addLogin(LoginInput(username = "x", app = "not a package")))
        assertEquals(Outcome.Failed(VaultFailure.OpError), outcome)
        assertArrayEquals(before, ports.file.readBytes())
    }

    @Test fun nothingIsRemovedWhenTheFileDoesNotOpen() {
        val ports = ports()
        seeded(ports)
        ports.file.writeBytes(ByteArray(64) { 1 })
        val outcome = VaultSequence.run(ports, wrapping = false, migration(records(UUID.randomUUID().toString())))
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), outcome)
        assertTrue(ports.removed.isEmpty())
        assertFalse("writeFile" in ports.calls)
        assertZeroed(ports)
    }

    @Test fun nothingIsRemovedWhenTheFileUnderAnotherKeyDoesNotOpen() {
        val ports = ports()
        seeded(ports)
        ports.storedKey = ByteArray(VaultFile.KEY_BYTES) { 9 }
        val outcome = VaultSequence.run(ports, wrapping = false, migration(records(UUID.randomUUID().toString())))
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), outcome)
        assertTrue(ports.removed.isEmpty())
    }

    @Test fun nothingIsRemovedWhenTheFileWriteFails() {
        val ports = ports()
        seeded(ports)
        val before = ports.file.readBytes()
        val indexBefore = ports.index
        ports.writeFails = true
        val outcome = VaultSequence.run(ports, wrapping = false, migration(records(UUID.randomUUID().toString())))
        assertEquals(Outcome.Failed(VaultFailure.OpError), outcome)
        assertTrue(ports.removed.isEmpty())
        assertFalse("commitIndex" in ports.calls)
        assertEquals(indexBefore, ports.index)
        assertArrayEquals(before, ports.file.readBytes())
    }

    @Test fun aSaveTheVaultKeyCannotOpenFailsWithTheOldFileKeptAndNothingRemoved() {
        val ports = ports()
        seeded(ports)
        val before = ports.file.readBytes()
        val indexBefore = ports.index
        val other = ByteArray(VaultFile.KEY_BYTES) { 5 }
        val ids = listOf(UUID.randomUUID().toString())
        // The move's database comes back with its credentials swapped, so it would save a file nothing opens.
        val swapped: (KeePassDatabase) -> OpResult<Int> = { db ->
            val moved = VaultMigration.migrate(db, records(*ids.toTypedArray())) { "Mail" }
            moved.copy(changed = checkNotNull(moved.changed).modifyCredentials { Credentials.from(other.copyOf()) })
        }
        assertEquals(Outcome.Failed(VaultFailure.OpError), VaultSequence.run(ports, wrapping = false, swapped))
        assertArrayEquals(before, ports.file.readBytes())
        assertFalse(File(ports.dir, VaultFile.TEMP_NAME).exists())
        assertFalse("commitIndex" in ports.calls)
        assertEquals(indexBefore, ports.index)
        assertTrue(ports.removed.isEmpty())
        assertFalse("removeLegacy" in ports.calls)
        // The vault key still opens the file it had.
        VaultFile.open(ports.file.readBytes(), checkNotNull(ports.storedKey), KeyCopies())
    }

    @Test fun aMoveWhoseIndexDoesNotCommitIsDoneButKeepsItsLegacyEntries() {
        val ports = ports()
        seeded(ports)
        val indexBefore = ports.index
        ports.indexCommits = false
        val ids = listOf(UUID.randomUUID().toString())
        val outcome = VaultSequence.run(ports, wrapping = false, migration(records(*ids.toTypedArray())))
        // The file holds the moved entry, so the move happened; the stale index only keeps the legacy keys.
        assertEquals(Outcome.Done(1), outcome)
        assertTrue(ports.removed.isEmpty())
        assertFalse("removeLegacy" in ports.calls)
        assertEquals(indexBefore, ports.index)
        val opened = VaultFile.open(ports.file.readBytes(), checkNotNull(ports.storedKey), KeyCopies())
        assertEquals(2, VaultFile.views(opened).size)
        // The next run sees the index is from another file and rebuilds it.
        ports.indexCommits = true
        ports.calls.clear()
        VaultSequence.run(ports, wrapping = false, op = { db -> OpResult(VaultFile.views(db).size) })
        assertEquals(1, ports.calls.count { it == "commitIndex" })
        assertEquals(VaultFile.digest(ports.file.readBytes()), ports.index.digest)
        assertEquals(2, ports.index.entries.size)
    }

    @Test fun anAddWhoseIndexDoesNotCommitIsStillSavedOnce() {
        val ports = ports()
        seeded(ports)
        ports.indexCommits = false
        // An owner told "nothing was saved" would add it again; the file already holds it.
        val id = (VaultSequence.run(ports, wrapping = false, login(username = "bob")) as Outcome.Done).value
        val opened = VaultFile.open(ports.file.readBytes(), checkNotNull(ports.storedKey), KeyCopies())
        assertEquals(1, VaultFile.views(opened).count { it.id == id })
        assertFalse(ports.index.entries.any { it.id == id })
        // An index commit that throws is the same.
        ports.indexThrows = true
        val again = VaultSequence.run(ports, wrapping = false, login(username = "cy"))
        assertTrue(again is Outcome.Done)
        assertEquals(3, VaultFile.views(VaultFile.open(ports.file.readBytes(), checkNotNull(ports.storedKey), KeyCopies())).size)
    }

    @Test fun nothingIsRemovedOnAKeyRace() {
        val ports = ports()
        seeded(ports)
        val outcome = VaultSequence.run(ports, wrapping = true, migration(records(UUID.randomUUID().toString())))
        assertEquals(Outcome.Failed(VaultFailure.KeyRace), outcome)
        assertTrue(ports.removed.isEmpty())
        assertEquals(0, ports.cipherUses)
    }

    @Test fun aRerunOfAMoveWritesNothingAndStillRemovesWhatTheFileHolds() {
        val ports = ports()
        val ids = listOf(UUID.randomUUID().toString(), UUID.randomUUID().toString())
        VaultSequence.run(ports, wrapping = true, migration(records(*ids.toTypedArray())))
        val bytes = ports.file.readBytes()
        ports.calls.clear()
        ports.removed.clear()
        val outcome = VaultSequence.run(ports, wrapping = false, migration(records(*ids.toTypedArray())))
        assertEquals(Outcome.Done(0), outcome)
        assertFalse("writeFile" in ports.calls)
        assertFalse("commitIndex" in ports.calls)
        assertEquals(listOf(ids), ports.removed)
        assertArrayEquals(bytes, ports.file.readBytes())
    }

    @Test fun runningOutOfHeapIsAnOutcomeAndNeverEscapesTheRun() {
        val ports = ports()
        val id = seeded(ports)
        val before = ports.file.readBytes()
        // Opening the file, the KDF included, runs out: the vault is unreadable on this heap.
        ports.readRunsOut = true
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), VaultSequence.run(ports, wrapping = false, fill(id)))
        assertZeroed(ports)
        // The save runs out: the old file stays, with no temp file.
        ports.readRunsOut = false
        ports.writeRunsOut = true
        assertEquals(Outcome.Failed(VaultFailure.OpError), VaultSequence.run(ports, wrapping = false, login(username = "bob")))
        assertArrayEquals(before, ports.file.readBytes())
        assertFalse(File(ports.dir, VaultFile.TEMP_NAME).exists())
        // The store turns one that escapes anyway into the unreadable outcome, and always answers.
        val store = File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt")
            .readText().substringAfter("    fun <T> run(").substringBefore("\n    }\n")
        assertTrue(Regex("catch \\(_: OutOfMemoryError\\) \\{\\s*Outcome\\.Failed\\(VaultFailure\\.Unreadable\\)").containsMatchIn(store))
        assertTrue(store.indexOf("main.post { done(outcome) }") > store.indexOf("OutOfMemoryError"))
    }

    @Test fun aStaleIndexIsRebuiltOnARead() {
        val ports = ports()
        val id = seeded(ports)
        val good = ports.index
        ports.index = VaultIndex("0".repeat(64), emptyList())
        val outcome = VaultSequence.run(ports, wrapping = false, fill(id))
        assertTrue((outcome as Outcome.Done).value is FillCheck.Ready)
        assertEquals(1, ports.calls.count { it == "commitIndex" })
        assertEquals(good, ports.index)
        assertFalse("writeFile" in ports.calls)
    }

    @Test fun aMatchingIndexIsNotCommittedAgain() {
        val ports = ports()
        val id = seeded(ports)
        // The index a write commits holds the file's group tree, built by groupsOf from the same database.
        val opened = VaultFile.open(ports.file.readBytes(), checkNotNull(ports.storedKey), KeyCopies())
        assertEquals(VaultIndex.groupsOf(opened), ports.index.groups)
        assertTrue(ports.index.groups.isNotEmpty())
        VaultSequence.run(ports, wrapping = false, fill(id))
        assertFalse("commitIndex" in ports.calls)
    }

    @Test fun anIndexWithTheFilesDigestButNoGroupsIsRebuiltOnce() {
        val ports = ports()
        val id = seeded(ports)
        val good = ports.index
        // An index written before the group tree was kept: same file, same entries, no groups.
        ports.index = good.copy(groups = emptyList())
        val outcome = VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit) })
        assertEquals(Outcome.Done(Unit), outcome)
        assertEquals(1, ports.calls.count { it == "commitIndex" })
        assertFalse("writeFile" in ports.calls)
        assertEquals(good, ports.index)
        assertEquals(listOf(id), ports.index.entries.map { it.id })
        // Then it matches, and is left alone.
        ports.calls.clear()
        VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit) })
        assertFalse("commitIndex" in ports.calls)
    }

    /**
     * Quick task 261216-tr0, plan 2: an index an older build wrote, with the file's digest and groups but listing the
     * Lock screen PIN entry, is stale, so the next run rebuilds it without that entry; a matching one is left alone.
     */
    @Test fun anIndexListingTheLockScreenPinEntryIsRebuiltWithoutIt() {
        val ports = ports()
        val login = seeded(ports)
        assertEquals(EditResult.Updated,
            (VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(null, "428913")) as Outcome.Done).value.result)
        val pin = ports.index.devicePins.single()
        assertFalse(ports.index.entries.any { it.id == pin })
        val save = ports.index.groups.single { it.save }
        val listed = IndexEntry(id = pin, apps = listOf(APP), kind = VaultKind.Login, title = "Lock screen PIN",
            username = "", group = save.name, groupId = save.id, groupIds = listOf(ports.index.groups.first().id, save.id),
            hidden = false)
        val older = ports.index.copy(entries = ports.index.entries + listed)
        assertEquals(ports.index.digest, older.digest)
        assertEquals(ports.index.groups, older.groups)
        ports.index = older
        ports.calls.clear()

        assertEquals(Unit, (VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit) }) as Outcome.Done).value)
        assertTrue("commitIndex" in ports.calls)
        assertFalse("writeFile" in ports.calls)
        assertFalse(ports.index.entries.any { it.id == pin })
        assertEquals(listOf(login), ports.index.entries.map { it.id })
        assertEquals(listOf(pin), ports.index.devicePins)

        // Once rebuilt it matches, and is not committed again.
        ports.calls.clear()
        VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit) })
        assertFalse("commitIndex" in ports.calls)
    }

    /**
     * Review 2B WR-05: the index says whether FSB can use the one Lock screen PIN, as one Boolean written with every
     * index. One written before it was kept (it lists the PIN and says nothing) is stale, so the next run, such as the
     * tab's unlock-time open, rebuilds it with the Boolean; then it is left alone.
     */
    @Test fun theIndexSaysWhetherTheLockScreenPinIsUsableAndAnOlderIndexIsRebuiltToSaySo() {
        val ports = ports()
        seeded(ports)
        VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(null, "428913"))
        assertEquals(true, ports.index.devicePinUsable)
        assertEquals(DevicePinHeld.Usable, ports.index.devicePinHeld())
        val older = ports.index.copy(devicePinUsable = null)
        assertTrue(older.devicePinUnknown())
        ports.index = older
        ports.calls.clear()

        VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit) })
        assertTrue("commitIndex" in ports.calls)
        assertFalse("writeFile" in ports.calls)
        assertEquals(true, ports.index.devicePinUsable)
        assertFalse(ports.index.devicePinUnknown())
        ports.calls.clear()
        VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit) })
        assertFalse("commitIndex" in ports.calls)

        // A second entry makes the vault hold Many, and the Boolean false: FSB types neither.
        VaultSequence.run(ports, wrapping = false, op = { db ->
            val created = VaultModel.createLogin(db, LoginInput(title = "Lock screen PIN", password = "5678", app = APP))
            val id = UUID.fromString(created.id)
            val parent = checkNotNull(VaultModel.findSaveGroup(created.db)).uuid
            OpResult(Unit, GroupTree.rewrite(created.db, parent) { group ->
                group.copy(entries = group.entries.map {
                    if (it.uuid == id) it.copy(customData = it.customData + (VaultModel.CustomData.DEVICE_PIN to CustomDataValue("1"))) else it
                })
            })
        })
        assertEquals(2, ports.index.devicePins.size)
        assertEquals(false, ports.index.devicePinUsable)
        assertEquals(DevicePinHeld.Many, ports.index.devicePinHeld())
    }

    /**
     * Quick task 261216-tr0, plan 2 (P-04) and review 2 fix pass 1: every run that opened the file keeps or clears the
     * copy once, in its finally, from the database the file then holds, and a write first drops a copy that does not
     * hold the PIN being written. Neither ever sets the copy (D1).
     */
    @Test fun aWriteAndAReadEachReconcileTheCopyOnceAndNeverSetIt() {
        val ports = ports()
        // (1) A first write, then a later add.
        VaultSequence.run(ports, wrapping = true, login())
        assertEquals(listOf<String?>(null), ports.syncs)
        assertEquals(listOf("drop", "writeFile", "commitIndex", "sync"), ports.trace)
        ports.syncs.clear()
        ports.trace.clear()
        VaultSequence.run(ports, wrapping = false, login(username = "bob"))
        assertEquals(listOf<String?>(null), ports.syncs)
        // (2) A read.
        ports.syncs.clear()
        ports.trace.clear()
        assertEquals(Outcome.Done(2), VaultSequence.run(ports, wrapping = false, op = { db -> OpResult(VaultFile.views(db).size) }))
        assertEquals(listOf<String?>(null), ports.syncs)
        assertEquals(listOf("sync"), ports.trace)
        // The copy's steps are not port calls the ordering tests count.
        assertFalse(ports.calls.any { it.contains("sync", ignoreCase = true) || it.contains("drop") || it.contains("arm") })
        // The key and every copy are still zeroed after them, and no copy was ever written.
        assertZeroed(ports)
        assertNull(ports.copy())
    }

    @Test fun theOwnersSaveSetsTheCopyRightAfterTheWriteAndEveryOtherRunOnlyKeepsOrClearsIt() {
        val ports = ports()
        seeded(ports)
        // (6) The tab's add: the copy is dropped (there is none yet), the file written, and the copy set at once, before
        // the index; the finally then only keeps it.
        assertEquals(Outcome.Done(DevicePinSaved(EditResult.Updated, PinArm.Armed)),
            VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(null, "428913")))
        assertEquals(listOf("drop", "writeFile", "arm:Save", "commitIndex", "sync"), ports.trace)
        assertEquals(listOf<String?>("428913"), ports.syncs)
        assertEquals("428913", ports.copy())
        val id = ports.index.devicePins.single()
        // Its change by id: the old copy is dropped before the write, and the new one written right after it.
        ports.syncs.clear()
        ports.trace.clear()
        assertEquals(Outcome.Done(DevicePinSaved(EditResult.Updated, PinArm.Armed)),
            VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(id, "55667788")))
        assertEquals(listOf("drop", "writeFile", "arm:Save", "commitIndex", "sync"), ports.trace)
        assertEquals("55667788", ports.copy())
        // A second add is a Conflict that writes nothing and is no owner's save.
        ports.syncs.clear()
        ports.trace.clear()
        assertEquals(Outcome.Done(DevicePinSaved(EditResult.Conflict, PinArm.NotArmed)),
            VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(null, "111222")))
        assertEquals(listOf("sync"), ports.trace)
        assertEquals("55667788", ports.copy())
        // Any other write, and a read, keep the copy, which holds the file's PIN.
        ports.syncs.clear()
        ports.trace.clear()
        VaultSequence.run(ports, wrapping = false, login(username = "cy"))
        VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit) })
        assertEquals(listOf<String?>("55667788", "55667788"), ports.syncs)
        assertEquals(listOf("drop", "writeFile", "commitIndex", "sync", "sync"), ports.trace)
        assertEquals("55667788", ports.copy())
        // (7) Deleting the entry drops the copy before the file is written.
        ports.syncs.clear()
        assertEquals(Outcome.Done(true), VaultSequence.run(ports, wrapping = false, VaultOps.delete(id)))
        assertEquals(listOf<String?>(null), ports.syncs)
        assertNull(ports.copy())
        // Adding it again with the switch off writes the entry and no copy (D2).
        ports.pinAllowed = false
        assertEquals(Outcome.Done(DevicePinSaved(EditResult.Updated, PinArm.NotArmed)),
            VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(null, "428913")))
        assertNull(ports.copy())
        assertEquals("428913", ports.filePin())
        // And a run with the switch off drops a copy that is there.
        ports.pinAllowed = true
        VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit, devicePin = DevicePinAction.Arm) })
        assertEquals("428913", ports.copy())
        ports.pinAllowed = false
        VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit) })
        assertNull(ports.copy())
    }

    /**
     * Review 2A CR-01: a process death at any step of the owner's change of the PIN, or of its delete, leaves the copy
     * holding the PIN the file holds, or nothing; never the PIN the owner replaced or deleted.
     */
    @Test fun aProcessDeathAnywhereInAChangeOrADeleteNeverLeavesTheOldPin() {
        val steps = listOf("dropDevicePinBefore", "afterWrite", "armDevicePin", "commitIndex", "syncDevicePin")
        for (step in steps) for (deleting in listOf(false, true)) {
            val ports = ports()
            val id = withPin(ports)
            ports.deathAt = step
            val thrown = if (deleting) {
                runCatching { VaultSequence.run(ports, wrapping = false, VaultOps.delete(id)) }.exceptionOrNull()
            } else {
                runCatching { VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(id, "55667788")) }.exceptionOrNull()
            }
            val what = "${if (deleting) "delete" else "change"} dying at $step"
            assertTrue("$what threw $thrown", thrown == null || thrown is ProcessDeath)
            val file = ports.filePin()
            val copy = ports.copy()
            assertTrue("$what: the copy holds $copy, the file $file", copy == null || copy == file)
            if (step == "afterWrite") {
                assertEquals(what, if (deleting) null else "55667788", file)
                assertNull(what, copy)
            }
        }
    }

    /** Review 2A CR-01, WR-08: an owner's save whose write fails leaves no copy of the PIN it replaced, and no new one. */
    @Test fun anOwnersSaveWhoseWriteFailsLeavesNoCopy() {
        for (runsOut in listOf(false, true)) {
            val ports = ports()
            val id = withPin(ports)
            if (runsOut) ports.writeRunsOut = true else ports.writeFails = true
            assertEquals(Outcome.Failed(VaultFailure.OpError),
                VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(id, "999000")))
            assertEquals("428913", ports.filePin())
            assertNull("runsOut=$runsOut", ports.copy())
            assertFalse(ports.trace.any { it.startsWith("arm:") })
            // The finally reads the old file, and only keeps or clears: it never puts the old PIN back.
            assertEquals(listOf<String?>("428913"), ports.syncs)
        }
        // A save of the very PIN the copy holds, whose write fails, keeps it: the file and the copy still agree.
        val same = ports()
        val id = withPin(same)
        same.writeFails = true
        assertEquals(Outcome.Failed(VaultFailure.OpError),
            VaultSequence.run(same, wrapping = false, VaultOps.saveDevicePin(id, "428913")))
        assertEquals("428913", same.copy())
    }

    /** CR-01: a copy that cannot be dropped stops the write, so the file never holds a PIN the copy disagrees with. */
    @Test fun aCopyThatCannotBeDroppedStopsTheWrite() {
        val ports = ports()
        val id = withPin(ports)
        ports.dropThrows = true
        assertEquals(Outcome.Failed(VaultFailure.OpError),
            VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(id, "55667788")))
        assertFalse("writeFile" in ports.calls)
        assertEquals("428913", ports.filePin())
        assertEquals("428913", ports.copy())
    }

    /**
     * D3: only the Vault tab resets the breaker. A save of the PIN that failed keeps it (FailedBefore), a different one
     * resets it, Use it anyway resets it for the copy as it is, and turning the switch on never does. A save with no
     * copy to compare with keeps it too (Tripped).
     */
    @Test fun theBreakerResetsOnlyForADifferentPinOrUseItAnyway() {
        val ports = ports()
        val id = withPin(ports)
        LockPinVault.tripBreaker(ports.pinPrefs, ports.pinGen)
        // The same PIN again: kept, and the tab is told it is the one that failed.
        assertEquals(Outcome.Done(DevicePinSaved(EditResult.Updated, PinArm.FailedBefore)),
            VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(id, "428913")))
        assertTrue(ports.tripped())
        assertEquals("428913", ports.copy())
        // Use it anyway: the breaker goes, the copy stays, and nothing is written.
        ports.calls.clear()
        assertEquals(Outcome.Done(PinArm.Armed), VaultSequence.run(ports, wrapping = false, VaultOps.useDevicePinAnyway()))
        assertFalse(ports.tripped())
        assertFalse("writeFile" in ports.calls)
        assertEquals("428913", ports.copy())
        // A different PIN after a trip resets it in the same commit as the copy.
        LockPinVault.tripBreaker(ports.pinPrefs, ports.pinGen)
        assertEquals(Outcome.Done(DevicePinSaved(EditResult.Updated, PinArm.Armed)),
            VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(id, "55667788")))
        assertFalse(ports.tripped())
        assertEquals("55667788", ports.copy())
        // Turning the switch off and on: the copy goes, then comes back from the one valid entry, and the breaker stays.
        LockPinVault.tripBreaker(ports.pinPrefs, ports.pinGen)
        LockPinVault.clear(ports.pinPrefs, ports.pinGen)
        ports.calls.clear()
        assertEquals(Outcome.Done(Unit), VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit, devicePin = DevicePinAction.Arm) }))
        assertFalse("writeFile" in ports.calls)
        assertEquals("55667788", ports.copy())
        assertTrue(ports.tripped())
        // A save with no copy to compare with keeps the breaker: Tripped.
        LockPinVault.clear(ports.pinPrefs, ports.pinGen)
        assertEquals(Outcome.Done(DevicePinSaved(EditResult.Updated, PinArm.Tripped)),
            VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(id, "13572468")))
        assertTrue(ports.tripped())
        assertEquals("13572468", ports.copy())
        // Use it anyway with no copy writes none and resets nothing.
        LockPinVault.clear(ports.pinPrefs, ports.pinGen)
        assertEquals(Outcome.Done(PinArm.NotArmed), VaultSequence.run(ports, wrapping = false, VaultOps.useDevicePinAnyway()))
        assertTrue(ports.tripped())
        assertNull(ports.copy())
    }

    /** D1: turning the switch on writes the copy only from exactly one valid entry, and nothing else does. */
    @Test fun turningTheSwitchOnWritesTheCopyOnlyFromOneValidEntry() {
        val arm: (KeePassDatabase) -> OpResult<Unit> = { OpResult(Unit, devicePin = DevicePinAction.Arm) }
        val ports = ports()
        seeded(ports)
        // No entry: none.
        VaultSequence.run(ports, wrapping = false, arm)
        assertNull(ports.copy())
        // One valid entry, with the switch off by the time the run writes: none.
        ports.pinAllowed = false
        VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(null, "428913"))
        VaultSequence.run(ports, wrapping = false, arm)
        assertNull(ports.copy())
        // With it on: the copy.
        ports.pinAllowed = true
        VaultSequence.run(ports, wrapping = false, arm)
        assertEquals("428913", ports.copy())
        // A second marked entry, as an import or a desktop edit may bring: the write drops the copy, and turning the
        // switch on again writes none, since FSB never guesses which to type.
        VaultSequence.run(ports, wrapping = false, secondPin("1357"))
        assertNull(ports.copy())
        VaultSequence.run(ports, wrapping = false, arm)
        assertNull(ports.copy())
    }

    /**
     * D1, WR-08: an import never sets or changes the copy. A Merge that brings a PIN entry writes no copy; a Replace
     * whose PIN differs drops the copy; merging the phone's own export back keeps it.
     */
    @Test fun anImportNeverSetsTheCopy() {
        val exporter = ports()
        withPin(exporter)
        val source = VaultFile.open(exporter.file.readBytes(), checkNotNull(exporter.storedKey), KeyCopies())
        // (a) No copy: a Merge brings the entry in and writes no copy.
        val fresh = ports()
        seeded(fresh)
        assertTrue(VaultSequence.run(fresh, wrapping = false, VaultOps.merge(source, emptyMap(), ImportChoices(emptySet()))) is Outcome.Done)
        assertEquals("428913", fresh.filePin())
        assertNull(fresh.copy())
        assertFalse(fresh.trace.any { it.startsWith("arm:") })
        // (b) A copy of another PIN: a Replace with the file drops it, and writes none.
        val other = ports()
        val id = withPin(other)
        VaultSequence.run(other, wrapping = false, VaultOps.saveDevicePin(id, "55667788"))
        assertEquals("55667788", other.copy())
        assertTrue(VaultSequence.run(other, wrapping = false, VaultOps.replace(source, emptyMap(), ImportChoices(emptySet()))) is Outcome.Done)
        assertEquals("428913", other.filePin())
        assertNull(other.copy())
        // (c) The phone's own export merged back: the same entry and PIN, so the copy stays.
        val own = ports()
        withPin(own)
        val export = VaultFile.open(own.file.readBytes(), checkNotNull(own.storedKey), KeyCopies())
        assertTrue(VaultSequence.run(own, wrapping = false, VaultOps.merge(export, emptyMap(), ImportChoices(emptySet()))) is Outcome.Done)
        assertEquals("428913", own.copy())
    }

    /** A write that adds one more marked entry with pin, as an import or a desktop edit may: not the owner's action. */
    private fun secondPin(pin: String): (KeePassDatabase) -> OpResult<Unit> = { db ->
        val blank = Entry(uuid = UUID.randomUUID())
        val entry = blank.copy(
            fields = blank.fields + (VaultModel.Fields.TITLE to EntryValue.Plain(DevicePinEntry.TITLE)) +
                (VaultModel.Fields.PASSWORD to EntryValue.Encrypted(EncryptedValue.fromString(pin))),
            customData = mapOf(
                VaultModel.CustomData.DEVICE_PIN to CustomDataValue("1"),
                VaultModel.HIDE_ENTRY_KEY to CustomDataValue("true"),
            ),
        )
        val (withGroup, parent) = VaultModel.saveGroup(db)
        OpResult(Unit, GroupTree.rewrite(withGroup, parent) { it.copy(entries = it.entries + entry) })
    }

    @Test fun aFailedOperationOrWriteReconcilesFromTheFileAsItIs() {
        // (3) An operation that throws after the open: the opened database, whose PIN the copy keeps.
        val throwing = ports()
        withPin(throwing)
        assertEquals(Outcome.Failed(VaultFailure.OpError),
            VaultSequence.run<Int>(throwing, wrapping = false, op = { throw IllegalStateException("op") }))
        assertEquals(listOf<String?>("428913"), throwing.syncs)
        assertEquals("428913", throwing.copy())
        // A refused writer is the same.
        throwing.syncs.clear()
        assertEquals(Outcome.Failed(VaultFailure.OpError),
            VaultSequence.run(throwing, wrapping = false, VaultOps.saveDevicePin(null, "12a4")))
        assertEquals(listOf<String?>("428913"), throwing.syncs)
        assertEquals("428913", throwing.copy())

        // (4) A write that fails: the finally reads the OLD database. The delete dropped the copy before its write,
        // and nothing sets it back (fail closed; the owner's save brings it back).
        val failing = ports()
        val id = withPin(failing)
        failing.writeFails = true
        assertEquals(Outcome.Failed(VaultFailure.OpError), VaultSequence.run(failing, wrapping = false, VaultOps.delete(id)))
        assertEquals(listOf<String?>("428913"), failing.syncs)
        assertNull(failing.copy())
    }

    @Test fun aRunThatNeverOpenedTheFileLeavesTheCopyAlone() {
        // (5) An unreadable file.
        val unreadable = ports()
        withPin(unreadable)
        unreadable.file.writeBytes(ByteArray(64) { 1 })
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), VaultSequence.run(unreadable, wrapping = false, op = { OpResult(Unit) }))
        // One that runs out of heap as it opens.
        val heavy = ports()
        withPin(heavy)
        heavy.readRunsOut = true
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), VaultSequence.run(heavy, wrapping = false, op = { OpResult(Unit) }))
        // An unwrap that fails.
        val unwrap = ports()
        withPin(unwrap)
        unwrap.unwrapFails = true
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), VaultSequence.run(unwrap, wrapping = false, op = { OpResult(Unit) }))
        // No key at all.
        val none = ports()
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), VaultSequence.run(none, wrapping = false, op = { OpResult(Unit) }))
        // A first write that finds a key, and one that loses the race to commit its own.
        val race = ports()
        withPin(race)
        assertEquals(Outcome.Failed(VaultFailure.KeyRace), VaultSequence.run(race, wrapping = true, login()))
        val lost = ports()
        lost.raceOnCommit = true
        assertEquals(Outcome.Failed(VaultFailure.KeyRace), VaultSequence.run(lost, wrapping = true, login()))
        // A first write whose wrap does not open, and one whose wrap throws.
        val refused = ports()
        refused.wrapOpens = false
        assertEquals(Outcome.Failed(VaultFailure.KeyRefused), VaultSequence.run(refused, wrapping = true, login()))
        val thrown = ports()
        thrown.wrapThrows = true
        assertEquals(Outcome.Failed(VaultFailure.OpError), VaultSequence.run(thrown, wrapping = true, login()))
        for (ports in listOf(unreadable, heavy, unwrap, none, race, lost, refused, thrown)) {
            assertTrue("a run that never opened the file reconciled", ports.syncs.isEmpty() && ports.trace.isEmpty())
        }
        for (ports in listOf(unreadable, heavy, unwrap, race)) assertEquals("428913", ports.copy())
    }

    @Test fun aReconcileThatThrowsNeverChangesHowTheRunEnds() {
        // (8) Done stays Done, with the file written and the index committed.
        val ports = ports()
        seeded(ports)
        ports.syncThrows = true
        val outcome = VaultSequence.run(ports, wrapping = false, VaultOps.saveDevicePin(null, "428913"))
        assertEquals(Outcome.Done(DevicePinSaved(EditResult.Updated, PinArm.Armed)), outcome)
        assertEquals(listOf<String?>("428913"), ports.syncs)
        assertEquals(1, ports.index.devicePins.size)
        assertEquals(Outcome.Done(Unit), VaultSequence.run(ports, wrapping = false, op = { OpResult(Unit) }))
        // A failure stays the same failure, and the key is still zeroed.
        assertEquals(Outcome.Failed(VaultFailure.OpError),
            VaultSequence.run<Int>(ports, wrapping = false, op = { throw IllegalStateException("op") }))
        assertZeroed(ports)
    }

    @Test fun aKeyWithNoFileReconcilesAnEmptyVault() {
        // (9) The empty vault a key with no file opens holds no PIN, so a copy there is cleared.
        val ports = ports()
        ports.storedKey = ByteArray(VaultFile.KEY_BYTES) { 3 }
        val key = ports.pinKey
        ports.pinPrefs.edit().putString(LockPinVault.LOCKPIN, LockPinVault.encode(key, "428913".toByteArray(Charsets.US_ASCII))).commit()
        assertEquals("428913", ports.copy())
        assertEquals(Outcome.Done(0), VaultSequence.run(ports, wrapping = false, op = { db -> OpResult(VaultFile.views(db).size) }))
        assertEquals(listOf<String?>(null), ports.syncs)
        assertNull(ports.copy())
        assertFalse(ports.file.exists())
    }

    @Test fun anIndexLeftWithoutItsFileIsEmptied() {
        val ports = ports()
        seeded(ports)
        ports.file.delete()
        VaultSequence.run(ports, wrapping = false, op = { db -> OpResult(VaultFile.views(db).size) })
        assertEquals(VaultIndex.EMPTY, ports.index)
        // With no file, EMPTY is not stale, so it is not committed again.
        ports.calls.clear()
        VaultSequence.run(ports, wrapping = false, op = { db -> OpResult(VaultFile.views(db).size) })
        assertFalse("commitIndex" in ports.calls)
    }

    @Test fun theKeyArrayIsZeroedOnSuccessAndOnFailure() {
        val first = ports()
        VaultSequence.run(first, wrapping = true, login())
        assertZeroed(first)
        first.handed.clear()
        VaultSequence.run(first, wrapping = false, login(username = "bob"))
        assertZeroed(first)

        val failing = ports()
        seeded(failing)
        VaultSequence.run<Int>(failing, wrapping = false, op = { throw IllegalStateException("op") })
        assertZeroed(failing)
    }

    /** The array kotpass keeps as db's key file: its masked storage, which a zeroed copy leaves all zero. */
    private fun keptKey(db: KeePassDatabase): ByteArray {
        val value = EncryptedValue::class.java.getDeclaredField("value").apply { isAccessible = true }
        return value.get(checkNotNull(db.credentials.key)) as ByteArray
    }

    private fun assertAllZero(copies: KeyCopies, count: Int) {
        assertEquals(count, copies.taken.size)
        copies.taken.forEach { copy -> assertTrue("a key copy kotpass held was left set", copy.all { it == 0.toByte() }) }
    }

    @Test fun everyKeyCopyKotpassKeepsIsZeroedWhenTheRunEnds() {
        // A first write: the copy the new database keeps, then the copy the save's reopen keeps.
        val ports = ports()
        var seen: KeePassDatabase? = null
        val first = KeyCopies()
        VaultSequence.run(ports, wrapping = true, { db -> seen = db; login()(db) }, first)
        assertAllZero(first, 2)
        assertTrue(first.taken[0] === keptKey(checkNotNull(seen)))
        val key = checkNotNull(ports.storedKey).copyOf()
        // The credentials the database held no longer give the key, and the file still opens under it.
        assertFalse(checkNotNull(seen).credentials.key!!.getBinary().contentEquals(key))
        VaultFile.open(ports.file.readBytes(), key, KeyCopies())

        // A later write opens the file instead.
        val write = KeyCopies()
        VaultSequence.run(ports, wrapping = false, { db -> seen = db; login(username = "bob")(db) }, write)
        assertAllZero(write, 2)
        assertTrue(write.taken[0] === keptKey(checkNotNull(seen)))

        // A read, and an operation that throws, each hand kotpass one copy.
        val read = KeyCopies()
        VaultSequence.run(ports, wrapping = false, { db -> seen = db; OpResult(VaultFile.views(db).size) }, read)
        assertAllZero(read, 1)
        assertTrue(read.taken.single() === keptKey(checkNotNull(seen)))
        val failed = KeyCopies()
        VaultSequence.run<Int>(ports, wrapping = false, { db -> seen = db; throw IllegalStateException("op") }, failed)
        assertAllZero(failed, 1)
        assertTrue(failed.taken.single() === keptKey(checkNotNull(seen)))
        VaultFile.open(ports.file.readBytes(), key, KeyCopies())
    }

    @Test fun aDeleteOfAnIdTheFileDoesNotHoldChangesNothing() {
        val ports = ports()
        val id = seeded(ports)
        val bytes = ports.file.readBytes()
        assertEquals(Outcome.Done(false), VaultSequence.run(ports, wrapping = false, VaultOps.delete(UUID.randomUUID().toString())))
        assertEquals(Outcome.Done(false), VaultSequence.run(ports, wrapping = false, VaultOps.delete("not-a-uuid")))
        assertArrayEquals(bytes, ports.file.readBytes())
        assertEquals(Outcome.Done(true), VaultSequence.run(ports, wrapping = false, VaultOps.delete(id)))
        assertTrue(ports.index.entries.isEmpty())
        val opened = VaultFile.open(ports.file.readBytes(), checkNotNull(ports.storedKey), KeyCopies())
        assertTrue(VaultFile.views(opened).isEmpty())
        // Removed for good, as FSB's delete: kotpass records it as a deleted object.
        assertTrue(opened.content.deletedObjects.any { it.id.toString() == id })
    }

    @Test fun theStoreRunsEveryOperationOnOneThreadThroughTheSequence() {
        val store = source("vault/VaultStore.kt")
        assertTrue(store.contains("newSingleThreadExecutor"))
        assertTrue(store.contains("\"fsb-vault\""))
        assertTrue(store.contains("VaultSequence.run("))
        assertTrue(store.contains("VaultFile.save("))
        // The port's commit is commitFirstWrappedKey, which checks first and takes a failed commit back out of memory.
        assertTrue(store.contains("override fun commitKeyIfAbsent(blob: String): Boolean = commitFirstWrappedKey(prefs, blob)"))
        val commit = store.substringAfter("internal fun commitFirstWrappedKey(").substringBefore("\n}\n")
        val contains = commit.indexOf("contains(VaultIndex.KEY)")
        assertTrue(contains >= 0)
        assertTrue(contains < commit.indexOf("putString(VaultIndex.KEY"))
        for (name in listOf("vault/VaultController.kt", "shell/VaultTab.kt", "shell/VaultScreenOps.kt",
            "shell/PinBoxes.kt", "shell/VaultCopy.kt", "shell/VaultForms.kt", "shell/VaultCards.kt", "shell/AppIcons.kt",
            "shell/VaultTransfer.kt", "vault/VaultExport.kt")) {
            val text = source(name)
            for (call in listOf("VaultFile.save(", "commitKeyIfAbsent(", "removeLegacy(", ".remove(")) {
                assertFalse("$name calls $call", text.contains(call))
            }
        }
        assertFalse(source("vault/VaultSequence.kt").contains("import android."))
        assertFalse(source("vault/VaultFillCheck.kt").contains("import android."))
        assertFalse(source("vault/VaultMigration.kt").contains("import android."))
    }

    /**
     * Amendment 14: a run that changed the file, and only one that ended Done, counts one change since the last
     * export, on the vault thread; recording an export sets the date and zeroes the count in one commit.
     */
    @Test fun aRunThatChangedTheFileCountsOneChangeSinceTheLastExport() {
        val store = source("vault/VaultStore.kt")
        val run = store.substringAfter("    fun <T> run(").substringBefore("\n    }\n")
        assertTrue(run.contains("op(db).also { changed = it.changed != null }"))
        assertTrue(run.contains("VaultSequence.run(ports(app, authenticated), ready.wrapping, counted)"))
        assertTrue(run.contains("if (outcome is Outcome.Done && changed) countChange(prefs(app))"))
        // Counted before done runs, inside the executor.
        assertTrue(run.indexOf("countChange(") in run.indexOf("executor.execute {") until run.indexOf("main.post { done(outcome) }"))
        val count = store.substringAfter("private fun countChange(").substringBefore("\n    }\n")
        assertTrue(count.contains("putInt(VaultIndex.BACKUP_CHANGES, changes + 1).commit()"))
        val record = store.substringAfter("fun recordBackup(").substringBefore("\n    }\n")
        assertTrue(record.contains("executor.execute {"))
        assertTrue(record.contains("val left = changesLeft(prefs.getInt(VaultIndex.BACKUP_CHANGES, 0), exported)"))
        assertTrue(record.contains("putLong(VaultIndex.BACKUP_AT, at).putInt(VaultIndex.BACKUP_CHANGES, left).commit()"))
        // The export changes nothing, so it is never counted.
        val export = store.substringAfter("fun export(").substringBefore("\n    }\n")
        assertTrue(export, export.contains("OpResult(VaultExport.write(db, password, iterations))"))
        assertFalse(export.contains("changed"))
    }

    private fun source(name: String): String =
        File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/$name").readText()

    private companion object {
        const val APP = "com.example.mail"
    }
}
