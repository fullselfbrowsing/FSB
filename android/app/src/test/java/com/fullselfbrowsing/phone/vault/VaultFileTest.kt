package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.cryptography.format.BaseCiphers
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.header.DatabaseHeader
import app.keemobile.kotpass.database.header.KdfParameters
import app.keemobile.kotpass.database.modifiers.binaries
import app.keemobile.kotpass.database.modifiers.modifyCredentials
import app.keemobile.kotpass.database.modifiers.modifyEntry
import app.keemobile.kotpass.database.modifiers.modifyGroup
import app.keemobile.kotpass.database.modifiers.modifyParentGroup
import app.keemobile.kotpass.models.CustomDataValue
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryValue
import app.keemobile.kotpass.models.FormatVersion
import app.keemobile.kotpass.models.Group
import okio.ByteString.Companion.toByteString
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.security.SecureRandom
import java.util.UUID

/** The vault file: FSB's own-file format, the key handling, the atomic save, and what a round trip keeps. */
class VaultFileTest {
    @get:Rule val temp = TemporaryFolder()

    private val random = SecureRandom()

    @Test fun theOwnFileIsKdbx40AesAesKdfAtOneRoundAndGzip() {
        val key = newKey()
        val bytes = VaultFile.encode(VaultFile.create(key, KeyCopies()))
        val info = (KdbxHeaderCheck.check(bytes, own = true) as KdbxHeaderCheck.Verdict.Ok).info
        assertEquals("4.0", info.version)
        assertEquals("aes", info.cipher)
        assertEquals(KdfInfo(name = "aes", rounds = 1), info.kdf)

        val opened = VaultFile.open(bytes, key, KeyCopies())
        val header = opened.header as DatabaseHeader.Ver4x
        assertEquals(FormatVersion(4, 0), header.version)
        assertEquals(BaseCiphers.Aes.uuid, header.cipherId)
        assertEquals(DatabaseHeader.Compression.GZip, header.compression)
        assertEquals(1UL, (header.kdfParameters as KdfParameters.Aes).rounds)
        assertEquals("FSB vault", opened.content.meta.name)
        assertEquals("FSB for Android", opened.content.meta.generator)
    }

    @Test fun itReopensWithItsKeyAndNotWithAnother() {
        val key = newKey()
        val bytes = VaultFile.encode(VaultFile.create(key, KeyCopies()))
        VaultFile.open(bytes, key, KeyCopies())
        assertUnreadable("bad_key") { VaultFile.open(bytes, newKey(), KeyCopies()) }
        assertUnreadable("bad_key") { VaultFile.open(bytes, ByteArray(16), KeyCopies()) }
        assertUnreadable("not_kdbx") { VaultFile.open(ByteArray(64), key, KeyCopies()) }
        // A byte inside the one data block; kotpass does not check the final, empty block.
        val at = bytes.size - 36 - 40
        val damaged = bytes.copyOf().also { it[at] = (it[at].toInt() xor 0x55).toByte() }
        assertUnreadable("corrupt") { VaultFile.open(damaged, key, KeyCopies()) }
    }

    @Test fun theCallersKeyIsUnchangedAndAnOpenedVaultStillSavesUnderIt() {
        val key = newKey()
        val original = key.copyOf()
        val dir = temp.newFolder()
        VaultFile.save(VaultFile.create(key, KeyCopies()), dir, key, KeyCopies())
        assertArrayEquals("create", original, key)

        val opened = VaultFile.open(File(dir, VaultFile.NAME).readBytes(), key, KeyCopies())
        assertArrayEquals("open", original, key)
        // kotpass keeps the array it is handed; a zeroed copy would save a file nothing opens.
        val added = VaultModel.createLogin(opened, LoginInput(username = "alice", password = "pw", app = "com.example.app"))
        VaultFile.save(added.db, dir, key, KeyCopies())
        val again = VaultFile.open(File(dir, VaultFile.NAME).readBytes(), key, KeyCopies())
        assertEquals(listOf(added.id), VaultFile.views(again).map { it.id })
        assertArrayEquals("second open", original, key)
    }

    @Test fun aSaveReplacesTheFileThroughItsTempFileAndReturnsTheDigestOfTheBytesOnDisk() {
        val key = newKey()
        val dir = temp.newFolder()
        val first = VaultFile.save(VaultFile.create(key, KeyCopies()), dir, key, KeyCopies())
        val file = File(dir, VaultFile.NAME)
        assertEquals(VaultFile.digest(file.readBytes()), first)
        assertFalse(File(dir, VaultFile.TEMP_NAME).exists())
        assertTrue(first.matches(Regex("[0-9a-f]{64}")))

        val db = VaultFile.open(file.readBytes(), key, KeyCopies())
        val second = VaultFile.save(VaultModel.createLogin(db, LoginInput(username = "bob", app = "com.example.app")).db, dir, key, KeyCopies())
        assertNotEquals(first, second)
        assertEquals(VaultFile.digest(file.readBytes()), second)
        assertFalse(File(dir, VaultFile.TEMP_NAME).exists())
        assertEquals(1, VaultFile.views(VaultFile.open(file.readBytes(), key, KeyCopies())).size)
        assertEquals(
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            VaultFile.digest(ByteArray(0)),
        )
    }

    @Test fun aFailedSaveLeavesNoTempFileAndTheOldFileAsItWas() {
        val missing = File(temp.root, "missing")
        try {
            val lost = newKey()
            VaultFile.save(VaultFile.create(lost, KeyCopies()), missing, lost, KeyCopies())
            fail("saved into a folder that does not exist")
        } catch (expected: java.io.IOException) {
            assertFalse(File(missing, VaultFile.TEMP_NAME).exists())
        }
        val dir = temp.newFolder()
        val key = newKey()
        VaultFile.save(VaultFile.create(key, KeyCopies()), dir, key, KeyCopies())
        val before = File(dir, VaultFile.NAME).readBytes()
        // A directory where the file goes makes the rename fail.
        val blocked = temp.newFolder()
        File(blocked, VaultFile.NAME).mkdirs()
        File(File(blocked, VaultFile.NAME), "keep").writeText("x")
        try {
            VaultFile.save(VaultFile.create(key, KeyCopies()), blocked, key, KeyCopies())
            fail("renamed over a directory")
        } catch (expected: java.io.IOException) {
            assertFalse(File(blocked, VaultFile.TEMP_NAME).exists())
        }
        assertArrayEquals(before, File(dir, VaultFile.NAME).readBytes())
    }

    /** A vault with a login and a card in FSB's save group, saved once; the save under test replaces it. */
    private class Saved(val dir: File, val key: ByteArray, val db: KeePassDatabase, val login: String, val card: String) {
        val file get() = File(dir, VaultFile.NAME)
        val temp get() = File(dir, VaultFile.TEMP_NAME)
    }

    private fun saved(): Saved {
        val key = newKey()
        val dir = temp.newFolder()
        val login = VaultModel.createLogin(VaultFile.create(key, KeyCopies()), LoginInput(username = "ada", password = "pw", app = "com.example.app"))
        val card = VaultModel.createCard(login.db, CardInput(cardNumber = "4242424242424242", expiryMonth = "4",
            expiryYear = "2031", app = "com.example.shop"))
        VaultFile.save(card.db, dir, key, KeyCopies())
        return Saved(dir, key, card.db, login.id, card.id)
    }

    /** Saves db with encoder and expects the save to be refused with the old file, and no temp file, left. */
    private fun assertRefusedSave(vault: Saved, db: KeePassDatabase, encoder: (KeePassDatabase, SecureRandom) -> ByteArray) {
        val before = vault.file.readBytes()
        try {
            VaultFile.save(db, vault.dir, vault.key, KeyCopies(), encoder = encoder)
            fail("a save that does not reopen as written replaced the file")
        } catch (expected: VaultUnreadable) {
            // FSB's commit fails the same way: vault_storage_error, reason verify.
        }
        assertArrayEquals(before, vault.file.readBytes())
        assertFalse(vault.temp.exists())
        assertEquals(setOf(vault.login, vault.card), VaultFile.views(VaultFile.open(vault.file.readBytes(), vault.key, KeyCopies())).map { it.id }.toSet())
    }

    @Test fun aSaveThatTheVaultKeyCannotOpenNeverReplacesTheFile() {
        val vault = saved()
        // A database whose credentials were swapped writes a file the vault key cannot open.
        val other = newKey()
        val swapped = VaultModel.createLogin(vault.db, LoginInput(username = "bob", app = "com.example.app")).db
            .modifyCredentials { Credentials.from(other.copyOf()) }
        assertRefusedSave(vault, swapped) { db, random -> VaultFile.encode(db, random) }
    }

    @Test fun aSaveThatReopensWithOtherEntriesKindsOrGroupsNeverReplacesTheFile() {
        val vault = saved()
        val changed = VaultModel.createLogin(vault.db, LoginInput(username = "bob", app = "com.example.app")).db
        // An entry lost on the way to the disk.
        assertRefusedSave(vault, changed) { _, random -> VaultFile.encode(vault.db, random) }
        // The card comes back as a login: same ids, another kind.
        val card = UUID.fromString(vault.card)
        assertRefusedSave(vault, changed) { db, random ->
            VaultFile.encode(db.modifyEntry(card) { copy(customData = emptyMap(), fields = fields - VaultModel.CardFields.NUMBER) }, random)
        }
        // A group lost on the way to the disk.
        val withGroup = changed.modifyParentGroup { copy(groups = groups + Group(uuid = UUID.randomUUID(), name = "Work")) }
        assertRefusedSave(vault, withGroup) { _, random -> VaultFile.encode(changed, random) }
        // The same database saves.
        VaultFile.save(withGroup, vault.dir, vault.key, KeyCopies())
        assertEquals(3, VaultFile.views(VaultFile.open(vault.file.readBytes(), vault.key, KeyCopies())).size)
    }

    @Test fun keyCopiesZeroedBeforeTheSaveAreCaughtByItsReopen() {
        val vault = saved()
        val copies = KeyCopies()
        val db = VaultFile.open(vault.file.readBytes(), vault.key, copies)
        val changed = VaultModel.createLogin(db, LoginInput(username = "bob", app = "com.example.app")).db
        // Too early: kotpass keeps the copy as the database's key file, which now encodes under another key.
        copies.close()
        assertArrayEquals(ByteArray(VaultFile.KEY_BYTES), copies.taken.single())
        assertRefusedSave(vault, changed) { d, random -> VaultFile.encode(d, random) }
    }

    @Test fun aSaveReturnsTheDigestOfTheBytesItReadBack() {
        val vault = saved()
        val digest = VaultFile.save(vault.db, vault.dir, vault.key, KeyCopies())
        assertEquals(VaultFile.digest(vault.file.readBytes()), digest)
    }

    /**
     * Quick task 261216-tr0, review 2A WR-01: the digest is taken before the rename, and nothing that can throw runs
     * after it, so a save that throws left the old file and one that returns placed the new one. The run's reconcile
     * of the Lock screen PIN's copy reads which database the file holds from that.
     */
    @Test fun nothingThatCanThrowRunsAfterTheRename() {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val source = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultFile.kt").readText()
        val save = source.substringAfter("    fun save(").substringBefore("\n    }\n")
        val body = save.substringAfter("verify(written, key, copies, db)").substringBefore("} finally {")
            .lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }
        assertEquals(
            listOf(
                "val sum = digest(written)",
                "if (!temp.renameTo(File(dir, NAME))) throw IOException(\"the vault file could not be renamed into place\")",
                "placed = true",
                "return sum",
            ),
            body,
        )
    }

    @Test fun aKeePassXcRoundTripKeepsWhatFsbReads() {
        val bytes = resource("/kdbx/keepassxc/keepassxc-password.kdbx")
        val original = VaultFile.decode(bytes, Credentials.from(EncryptedValue.fromString("fsb-fixture-password")), own = false)
        val example = UUID.fromString("3cb3e326-295c-5f89-b4f3-849fe668f3da")
        val edited = original.modifyEntry(example) { VaultModel.writeLogin(this, LoginInput(username = "alice-edited")) }
        val newKey = newKey()
        val saved = VaultFile.encode(edited.modifyCredentials { Credentials.from(newKey.copyOf()) })
        val reopened = VaultFile.decode(saved, Credentials.from(newKey.copyOf()), own = false)

        assertEquals(snapshot(edited), snapshot(reopened))
        val before = snapshot(original)
        val after = snapshot(reopened)
        assertEquals(before.keys, after.keys)
        for ((id, entry) in before) {
            if (id == example.toString()) {
                assertEquals(entry.copy(fields = entry.fields + ("UserName" to "alice-edited")), after.getValue(id))
            } else {
                assertEquals(id, entry, after.getValue(id))
            }
        }

        val exampleEntry = entries(reopened).single { it.uuid == example }
        assertTrue(exampleEntry.fields.getValue("otp").content.startsWith("otpauth://totp/Example"))
        assertTrue(exampleEntry.fields.getValue("Security question") is EntryValue.Encrypted)
        assertEquals("canary-security-answer", exampleEntry.fields.getValue("Security question").content)
        assertEquals("https://accounts.example.com", exampleEntry.fields.getValue("KP2A_URL").content)
        assertEquals(
            listOf("canary-password-example-old", "canary-password-example"),
            exampleEntry.history.map { it.fields.getValue("Password").content },
        )
        assertEquals(listOf("mail", "web"), exampleEntry.tags.sorted())
        assertEquals("#FF0000", exampleEntry.foregroundColor)
        assertEquals(
            "{\"Allow\":[\"https://example.com\"],\"Deny\":[],\"Realm\":\"\"}",
            exampleEntry.customData.getValue("KeePassXC-Browser Settings").value,
        )
        assertEquals(listOf("note.txt"), exampleEntry.binaries.map { it.name })
        val attachment = reopened.binaries.getValue(exampleEntry.binaries.single().hash)
        assertEquals("attachment for the fixture\n", attachment.getContent().toString(Charsets.UTF_8))
        val legacy = entries(reopened).single { it.fields.title?.content == "Legacy TOTP" }
        assertEquals("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", legacy.fields.getValue("TOTP Seed").content)
        assertEquals("30;8", legacy.fields.getValue("TOTP Settings").content)
        val wifi = entries(reopened).single { it.fields.title?.content == "Wi-Fi" }
        assertEquals("canary-notes-wifi\ttab line separator\u0085next line", wifi.fields.getValue("Notes").content)
        assertEquals(1, reopened.content.deletedObjects.size)
        assertTrue("KPXC_BROWSER_fixture-browser" in reopened.content.meta.customData)
        assertEquals(original.content.meta.recycleBinUuid, reopened.content.meta.recycleBinUuid)
    }

    /**
     * The D-13 check's input: a vault the phone's code wrote, re-keyed as FSB's password export (Argon2d, 64 MiB,
     * 2 iterations, 2 lanes, version 0x13), for FSB's own engine to open with read-export.cjs.
     */
    @Test fun writesAPasswordExportForFsbsEngine() {
        val key = newKey()
        var db = VaultFile.create(key, KeyCopies())
        db = VaultModel.createLogin(
            db,
            LoginInput(title = "Phone login", username = "phone-user@example.com", password = "phone-password",
                notes = "written by the phone", app = "com.example.app"),
        ).db
        db = VaultModel.createCard(
            db,
            CardInput(cardNumber = "4242 4242 4242 4242", cardholderName = "Ivy Phone", expiryMonth = "4",
                expiryYear = "2031", cvv = "987", billingName = "Ivy Phone", app = "com.example.shop"),
        ).db
        val work = Group(uuid = UUID.randomUUID(), name = "Work")
        db = db.modifyParentGroup { copy(groups = groups + work) }
        val hidden = VaultModel.createLogin(
            db,
            LoginInput(title = "Hidden login", username = "hidden-user", password = "hidden-password", app = "com.example.work"),
        )
        val save = checkNotNull(VaultModel.findSaveGroup(hidden.db))
        val marked = save.entries.single { it.uuid.toString() == hidden.id }
        db = hidden.db.modifyGroup(save.uuid) { copy(entries = entries - marked) }.modifyGroup(work.uuid) {
            copy(entries = entries + marked.copy(customData = marked.customData + (VaultModel.HIDE_ENTRY_KEY to CustomDataValue("true"))))
        }

        // As the phone keeps it: saved, then opened with its key.
        val dir = temp.newFolder()
        VaultFile.save(db, dir, key, KeyCopies())
        val own = VaultFile.open(File(dir, VaultFile.NAME).readBytes(), key, KeyCopies()) as KeePassDatabase.Ver4x
        val salt = ByteArray(32).also(random::nextBytes)
        val export = own.copy(
            credentials = Credentials.from(EncryptedValue.fromString(EXPORT_PASSWORD)),
            header = own.header.copy(
                kdfParameters = KdfParameters.Argon2(
                    variant = KdfParameters.Argon2.Variant.Argon2d,
                    salt = salt.toByteString(),
                    parallelism = 2U,
                    memory = 64UL * 1024UL * 1024UL,
                    iterations = 2UL,
                    version = 0x13U,
                    secretKey = null,
                    associatedData = null,
                ),
            ),
        )
        val bytes = VaultFile.encode(export)

        val info = (KdbxHeaderCheck.check(bytes, own = false) as KdbxHeaderCheck.Verdict.Ok).info
        assertEquals(KdfInfo("argon2d", memoryBytes = 64L * 1024 * 1024, iterations = 2, parallelism = 2, argon2Version = 0x13), info.kdf)
        val check = VaultFile.decode(bytes, Credentials.from(EncryptedValue.fromString(EXPORT_PASSWORD)), own = false)
        val views = VaultFile.views(check)
        assertEquals(listOf("Phone login", "Visa 4242", "Hidden login"), views.map { it.fields.getValue("Title") })
        // KeePassXC's hide flag goes with the file, and no longer keeps an entry from the phone's agent.
        assertEquals(listOf(false, false, true), views.map { VaultModel.isMarkedHidden(it.customData) })
        assertEquals(listOf(true, true, true), views.map(VaultModel::isAgentVisible))
        assertEquals("Work", views.last().group)

        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val out = File(root, "android/app/build/vault-check/phone-export.kdbx")
        out.parentFile.mkdirs()
        out.writeBytes(bytes)
    }

    // ---- Helpers ------------------------------------------------------------

    private data class Snapshot(
        val fields: Map<String, String>,
        val protectedFields: Set<String>,
        val customData: Map<String, String>,
        val tags: List<String>,
        val history: List<Map<String, String>>,
        val binaries: List<String>,
        val group: String,
        val expires: Boolean?,
    )

    private fun snapshot(db: KeePassDatabase): Map<String, Snapshot> {
        val views = VaultFile.views(db).associateBy { it.id }
        return entries(db).associate { entry ->
            entry.uuid.toString() to Snapshot(
                fields = VaultModel.textOf(entry.fields),
                protectedFields = entry.fields.filterValues { it is EntryValue.Encrypted }.keys,
                customData = entry.customData.mapValues { it.value.value },
                tags = entry.tags,
                history = entry.history.map { VaultModel.textOf(it.fields) },
                binaries = entry.binaries.map { it.name + ":" + db.binaries.getValue(it.hash).getContent().toByteString().hex() },
                group = views.getValue(entry.uuid.toString()).group,
                expires = entry.times?.expires,
            )
        }
    }

    private fun entries(db: KeePassDatabase): List<Entry> {
        val out = ArrayList<Entry>()
        val stack = ArrayDeque(listOf(db.content.group))
        while (stack.isNotEmpty()) {
            val group = stack.removeLast()
            out += group.entries
            stack.addAll(group.groups)
        }
        return out
    }

    private fun newKey(): ByteArray = ByteArray(VaultFile.KEY_BYTES).also(random::nextBytes)

    private fun resource(path: String): ByteArray = javaClass.getResourceAsStream(path)!!.use { it.readBytes() }

    private fun assertUnreadable(reason: String, block: () -> Unit) {
        try {
            block()
            fail("expected VaultUnreadable($reason)")
        } catch (refused: VaultUnreadable) {
            assertEquals(reason, refused.reason)
        }
    }

    private companion object {
        const val EXPORT_PASSWORD = "phone fixture passphrase"
    }
}
