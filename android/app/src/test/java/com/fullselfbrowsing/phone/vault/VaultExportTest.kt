package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.header.KdfParameters
import app.keemobile.kotpass.database.modifiers.modifyEntry
import app.keemobile.kotpass.models.CustomDataValue
import app.keemobile.kotpass.models.DeletedObject
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryValue
import app.keemobile.kotpass.models.Group
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.security.SecureRandom
import java.time.Instant
import java.time.LocalDate
import java.util.Locale
import java.util.UUID

/** The export (D-07): FSB's passphrase, file name, KDF calibration and file shape, and the backup nudge (amendment 14). */
class VaultExportTest {
    private val random = SecureRandom()

    @Test fun thePassphraseIsSixGroupsOfFourCrockfordSymbolsAndNeverRepeats() {
        val shape = Regex("^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$")
        val samples = List(1000) { generatePassphrase(random) }
        for (sample in samples) assertTrue(sample, shape.matches(sample))
        assertEquals(1000, samples.toSet().size)
        // 24 symbols of 5 bits: 120 bits, and at least FSB's 14 characters with the dashes.
        assertTrue(samples.all { it.length == 29 && it.length >= MIN_EXPORT_PASSWORD_LENGTH })
    }

    @Test fun eachSymbolIsItsBytesLowFiveBitsAndTheBytesAreZeroed() {
        var seen: ByteArray? = null
        // High bits set on every byte: only the low five may count.
        val fixed = object : SecureRandom() {
            override fun nextBytes(bytes: ByteArray) {
                for (i in bytes.indices) bytes[i] = (i or 0xE0).toByte()
                seen = bytes
            }
        }
        assertEquals("0123-4567-89AB-CDEF-GHJK-MNPQ", generatePassphrase(fixed))
        assertEquals(24, seen!!.size)
        assertTrue(seen!!.all { it == 0.toByte() })
        val last = object : SecureRandom() {
            override fun nextBytes(bytes: ByteArray) = bytes.fill(0xFF.toByte())
        }
        assertEquals("ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ", generatePassphrase(last))
    }

    @Test fun theFileIsNamedForTheDayAsFsbNamesIt() {
        assertEquals("FSB-vault-2026-12-16.kdbx", exportFileName(LocalDate.of(2026, 12, 16)))
        assertEquals("FSB-vault-2027-01-05.kdbx", exportFileName(LocalDate.of(2027, 1, 5)))
        // ASCII digits whatever the phone's language: Arabic and Persian would otherwise write their own digits.
        val before = Locale.getDefault()
        try {
            for (tag in listOf("ar-EG", "fa-IR", "hi-IN-u-nu-deva", "th-TH-u-nu-thai")) {
                Locale.setDefault(Locale.forLanguageTag(tag))
                assertEquals(tag, "FSB-vault-2026-12-16.kdbx", exportFileName(LocalDate.of(2026, 12, 16)))
            }
        } finally {
            Locale.setDefault(before)
        }
    }

    @Test fun calibrationAimsAtOneSecondBetweenTwoAndOneHundredIterations() {
        assertEquals(2, calibrateIterations(10_000))
        assertEquals(100, calibrateIterations(1))
        assertEquals(10, calibrateIterations(100))
        assertEquals(3, calibrateIterations(333))
        // round(1.499) is 1, which the floor lifts to 2.
        assertEquals(2, calibrateIterations(667))
        // A time below 1 ms counts as 1.
        assertEquals(100, calibrateIterations(0))
        assertEquals(100, calibrateIterations(-5))
    }

    @Test fun oneIterationIsTimedOnThisMachine() {
        // What is timed is the export's own KDF at one iteration: Argon2d, 64 MiB, 2 lanes, version 0x13.
        val sample = sampleKdf(random)
        assertEquals(KdfParameters.Argon2.Variant.Argon2d, sample.variant)
        assertEquals(64UL * 1024UL * 1024UL, sample.memory)
        assertEquals(2U, sample.parallelism)
        assertEquals(1UL, sample.iterations)
        assertEquals(0x13U, sample.version)
        assertEquals(ExportKdf.SALT_BYTES, sample.salt.size)
        // Timed twice, the faster run kept.
        assertEquals(2, ExportKdf.SAMPLE_RUNS)
        val runs = ArrayDeque(listOf(900L, 400L))
        var calls = 0
        assertEquals(400L, fastest(ExportKdf.SAMPLE_RUNS) { calls += 1; runs.removeFirst() })
        assertEquals(2, calls)
        val source = File(repoRoot(), "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultExport.kt").readText()
        val measure = source.substringAfter("internal fun measureOneIteration(").substringBefore("\n}\n")
        assertTrue(measure.contains("kdfParameters = sampleKdf(random)"))
        assertTrue(measure.contains("fastest(ExportKdf.SAMPLE_RUNS) {"))

        val ms = measureOneIteration(random)
        assertTrue("$ms", ms >= 1)
        val iterations = calibrateIterations(ms)
        assertTrue("$iterations", iterations in ExportKdf.MIN_ITERATIONS..ExportKdf.MAX_ITERATIONS)
        // For the SUMMARY: what the export would ask for on the build machine.
        val out = File(repoRoot(), "android/app/build/vault-check/export-calibration.txt")
        out.parentFile.mkdirs()
        out.writeText("one-iteration-ms=$ms iterations=$iterations\n")
    }

    @Test fun recordingAnExportSubtractsTheChangesItHolds() {
        // Three changes when the export was made, one more while the picker was open: one is left.
        assertEquals(1, changesLeft(now = 4, exported = 3))
        assertEquals(0, changesLeft(now = 3, exported = 3))
        // Never below 0, whatever was read.
        assertEquals(0, changesLeft(now = 2, exported = 5))
        assertEquals(2, changesLeft(now = 2, exported = -1))
    }

    @Test fun theBackupNudgeFollowsFsbsNeedsBackup() {
        val now = 1_800_000_000_000L
        val day = 24L * 60 * 60 * 1000
        // An empty vault never shows it, even when armed, after any time or number of changes.
        assertFalse(needsBackup(nudge = true, lastAt = 0L, changes = 0, items = 0, now = now))
        assertFalse(needsBackup(nudge = true, lastAt = now - 40 * day, changes = 20, items = 0, now = now))
        // Entries and no export yet: always.
        assertTrue(needsBackup(nudge = false, lastAt = 0L, changes = 0, items = 1, now = now))
        // An export and nothing changed since: never, even armed or long ago.
        assertFalse(needsBackup(nudge = true, lastAt = now - day, changes = 0, items = 3, now = now))
        assertFalse(needsBackup(nudge = false, lastAt = now - 400 * day, changes = 0, items = 3, now = now))
        // Ten changes.
        assertTrue(needsBackup(nudge = false, lastAt = now - day, changes = 10, items = 3, now = now))
        assertFalse(needsBackup(nudge = false, lastAt = now - day, changes = 9, items = 3, now = now))
        // One change after more than 30 days; exactly 30 is not more.
        assertTrue(needsBackup(nudge = false, lastAt = now - 31 * day, changes = 1, items = 3, now = now))
        assertFalse(needsBackup(nudge = false, lastAt = now - 30 * day, changes = 1, items = 3, now = now))
        // One change within 30 days: only when armed.
        assertFalse(needsBackup(nudge = false, lastAt = now - 2 * day, changes = 1, items = 3, now = now))
        assertTrue(needsBackup(nudge = true, lastAt = now - 2 * day, changes = 1, items = 3, now = now))
        assertEquals(10, BACKUP_AFTER_CHANGES)
        assertEquals(30 * day, BACKUP_AFTER_MS)
    }

    @Test fun theExportIsKdbx40Argon2dWithNoDeletionsNoFsbDataAndEveryPasswordProtected() {
        val key = newKey()
        val copies = KeyCopies()
        var db = VaultFile.create(key, copies)
        val login = VaultModel.createLogin(db, LoginInput(title = "Mail", username = "ada@example.com",
            password = "login-password", app = "com.example.mail"))
        db = VaultModel.createCard(login.db, CardInput(cardNumber = "4242 4242 4242 4242", cardholderName = "Ada",
            expiryMonth = "8", expiryYear = "2029", cvv = "123", app = "com.example.shop")).db
        // The current password and a history copy's, both plain in the vault.
        db = db.modifyEntry(UUID.fromString(login.id)) {
            val old = copy(fields = fields + (VaultModel.Fields.PASSWORD to EntryValue.Plain("old-password")), history = emptyList())
            copy(fields = fields + (VaultModel.Fields.PASSWORD to EntryValue.Plain("login-password")), history = listOf(old))
        }
        val own = (db as KeePassDatabase.Ver4x).let {
            it.copy(content = it.content.copy(
                deletedObjects = listOf(DeletedObject(UUID.randomUUID(), Instant.parse("2026-12-01T00:00:00Z"))),
                meta = it.content.meta.copy(customData = mapOf(
                    "FSB_Denied" to CustomDataValue("a"),
                    "FSB_Switches" to CustomDataValue("b"),
                    "KPXC_DECRYPTION_TIME_PREFERENCE" to CustomDataValue("1000"),
                )),
            ))
        }
        val now = Instant.parse("2026-12-16T10:00:00Z")

        val made = VaultOps.export(PASSWORD, 3)(own)
        assertNull("an export changes nothing in the vault", made.changed)
        val file = made.value
        assertEquals(2, file.entries)
        assertEquals("ExportFile(size=${file.bytes.size})", file.toString())

        val info = (KdbxHeaderCheck.check(file.bytes, own = false) as KdbxHeaderCheck.Verdict.Ok).info
        assertEquals("4.0", info.version)
        assertEquals("aes", info.cipher)
        assertEquals(KdfInfo("argon2d", memoryBytes = 64L * 1024 * 1024, iterations = 3, parallelism = 2, argon2Version = 0x13), info.kdf)

        val reopened = VaultFile.decode(file.bytes, Credentials.from(EncryptedValue.fromString(PASSWORD)), own = false)
        assertTrue(reopened.content.deletedObjects.isEmpty())
        assertEquals(setOf("KPXC_DECRYPTION_TIME_PREFERENCE"), reopened.content.meta.customData.keys)
        assertEquals(idsOf(own), idsOf(reopened))
        val entries = entriesOf(reopened.content.group)
        assertEquals(2, entries.size)
        for (entry in entries + entries.flatMap { it.history }) {
            val password = entry.fields[VaultModel.Fields.PASSWORD] ?: continue
            assertTrue("${entry.uuid}", password is EntryValue.Encrypted)
        }
        val mail = entries.single { it.uuid.toString() == login.id }
        assertEquals("login-password", mail.fields.getValue(VaultModel.Fields.PASSWORD).content)
        assertEquals("old-password", mail.history.single().fields.getValue(VaultModel.Fields.PASSWORD).content)
        assertEquals(listOf("com.example.mail", "com.example.shop").sorted(),
            VaultFile.views(reopened).flatMap { VaultModel.appsOf(it.fields) }.sorted())

        // The vault's own copy is as it was.
        assertEquals(1, own.content.deletedObjects.size)
        assertTrue("FSB_Denied" in own.content.meta.customData)
        val ownMail = entriesOf(own.content.group).single { it.uuid.toString() == login.id }
        assertTrue(ownMail.fields.getValue(VaultModel.Fields.PASSWORD) is EntryValue.Plain)

        // Its own password opens it, and nothing else does.
        try {
            VaultFile.decode(file.bytes, Credentials.from(EncryptedValue.fromString("not the export password")), own = false)
            fail("a wrong password opened the export")
        } catch (_: VaultUnreadable) {
        }
        copies.close()
        key.fill(0)
    }

    @Test fun refusesAShortPasswordAndIterationsOutsideFsbsRange() {
        val key = newKey()
        val db = VaultFile.create(key, KeyCopies())
        assertInvalid("password") { VaultExport.write(db, "a".repeat(MIN_EXPORT_PASSWORD_LENGTH - 1), 2, random) }
        // FSB's maximum: 1024 characters export, 1025 are refused as a short password is.
        assertEquals(1024, MAX_EXPORT_PASSWORD_LENGTH)
        assertInvalid("password") { VaultExport.write(db, "a".repeat(MAX_EXPORT_PASSWORD_LENGTH + 1), 2, random) }
        assertEquals(0, VaultExport.write(db, "a".repeat(MAX_EXPORT_PASSWORD_LENGTH), 2, random).entries)
        assertInvalid("iterations") { VaultExport.write(db, PASSWORD, 1, random) }
        assertInvalid("iterations") { VaultExport.write(db, PASSWORD, 101, random) }
        assertEquals(0, VaultExport.write(db, "a".repeat(MIN_EXPORT_PASSWORD_LENGTH), 2, random).entries)
        key.fill(0)
    }

    /**
     * The export's own check opens the file it just wrote with the export's Argon2 memory as the allowance, not the
     * heap's share, so a phone whose heap is under 128 MiB does not refuse its own export as kdf_limits.
     */
    @Test fun theExportsOwnCheckAllowsTheMemoryItsEncodeJustUsed() {
        val source = File(repoRoot(), "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultExport.kt").readText()
        val verify = source.substringAfter("private fun verify(").substringBefore("\n    }\n")
        assertTrue(verify.contains("KdbxHeaderCheck.check(bytes, own = false, ExportKdf.MEMORY_BYTES)"))
        assertTrue(verify.contains("own = false, ExportKdf.MEMORY_BYTES)"))
        assertEquals(2, Regex("ExportKdf\\.MEMORY_BYTES").findAll(verify).count())
        // The export's file is refused under a smaller allowance, and opens at its own.
        val key = newKey()
        val file = VaultExport.write(VaultFile.create(key, KeyCopies()), PASSWORD, 2, random)
        val small = KdbxHeaderCheck.check(file.bytes, own = false, maxArgon2Bytes = ExportKdf.MEMORY_BYTES - 1)
        assertEquals("kdf_limits", (small as KdbxHeaderCheck.Verdict.Refused).reason)
        VaultFile.decode(file.bytes, Credentials.from(EncryptedValue.fromString(PASSWORD)), own = false, ExportKdf.MEMORY_BYTES)
        file.wipe()
        key.fill(0)
    }

    /**
     * The engine check's input (step 7): a vault the phone's export wrote, one login with an app and one card, for
     * FSB's own engine to open with read-export.cjs.
     */
    @Test fun writesAPhoneExportForFsbsEngine() {
        val key = newKey()
        var db = VaultFile.create(key, KeyCopies())
        db = VaultModel.createLogin(db, LoginInput(title = "Phone export login", username = "export-user@example.com",
            password = "export-login-password", notes = "exported by the phone", app = "com.example.app")).db
        db = VaultModel.createCard(db, CardInput(cardNumber = "4242 4242 4242 4242", cardholderName = "Ivy Export",
            expiryMonth = "4", expiryYear = "2031", cvv = "987", billingName = "Ivy Export", app = "com.example.shop")).db
        val file = VaultExport.write(db, ENGINE_PASSWORD, 2, random)
        assertEquals(2, file.entries)
        val out = File(repoRoot(), "android/app/build/vault-check/phone-export-cvu.kdbx")
        out.parentFile.mkdirs()
        out.writeBytes(file.bytes)
        file.wipe()
        assertTrue(file.bytes.all { it == 0.toByte() })
        key.fill(0)
    }

    // ---- Helpers ------------------------------------------------------------

    private fun newKey(): ByteArray = ByteArray(VaultFile.KEY_BYTES).also(random::nextBytes)

    private fun repoRoot(): String = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")

    private fun entriesOf(root: Group): List<Entry> = root.entries + root.groups.flatMap(::entriesOf)

    private fun idsOf(db: KeePassDatabase): Pair<Set<UUID>, Set<UUID>> {
        val groups = HashSet<UUID>()
        val entries = HashSet<UUID>()
        fun walk(group: Group) {
            groups += group.uuid
            entries += group.entries.map { it.uuid }
            group.groups.forEach(::walk)
        }
        walk(db.content.group)
        return entries to groups
    }

    private fun assertInvalid(field: String, block: () -> Unit) {
        try {
            block()
            fail("expected VaultInvalid($field)")
        } catch (error: VaultInvalid) {
            assertEquals(field, error.field)
        }
    }

    private companion object {
        const val PASSWORD = "export test passphrase"
        const val ENGINE_PASSWORD = "phone export cvu passphrase"
    }
}
