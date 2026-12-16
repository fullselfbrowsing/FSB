package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.cryptography.format.BaseCiphers
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.header.KdfParameters
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryValue
import app.keemobile.kotpass.models.FormatVersion
import app.keemobile.kotpass.models.Group
import okio.ByteString.Companion.toByteString
import java.security.SecureRandom
import java.time.Instant
import java.time.LocalDate
import java.util.IdentityHashMap
import java.util.Locale

// ---- The export password ------------------------------------------------------------

/** FSB's MIN_EXPORT_PASSWORD_LENGTH (`extension/vault/kdbx-engine.js:132` at 83b9b3ba). */
internal const val MIN_EXPORT_PASSWORD_LENGTH = 14

/**
 * FSB's MAX_EXPORT_PASSWORD_LENGTH: a longer export password is refused as a short one is, with the same message and
 * field, so a pasted megabyte is never hashed or held.
 */
internal const val MAX_EXPORT_PASSWORD_LENGTH = 1024

// Crockford base32: no I, L, O or U. 256 is a multiple of 32, so every symbol is equally likely.
private const val PASSPHRASE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
private const val PASSPHRASE_GROUPS = 6
private const val PASSPHRASE_GROUP_LENGTH = 4

/**
 * A new export password, FSB's generatePassphrase (`extension/vault/vault-io-page.js:347` at 83b9b3ba): 24 random
 * bytes, each taken `and 31` into the Crockford alphabet, as 6 groups of 4 joined by "-", 120 bits in all. The
 * random bytes are zeroed before it returns. The String it gives cannot be zeroed; the export screen holds it in
 * plain state until the flow closes.
 */
internal fun generatePassphrase(random: SecureRandom = SecureRandom()): String {
    val bytes = ByteArray(PASSPHRASE_GROUPS * PASSPHRASE_GROUP_LENGTH).also(random::nextBytes)
    try {
        val out = StringBuilder(PASSPHRASE_GROUPS * (PASSPHRASE_GROUP_LENGTH + 1))
        for (group in 0 until PASSPHRASE_GROUPS) {
            if (group > 0) out.append('-')
            for (i in 0 until PASSPHRASE_GROUP_LENGTH) {
                out.append(PASSPHRASE_ALPHABET[bytes[group * PASSPHRASE_GROUP_LENGTH + i].toInt() and 31])
            }
        }
        return out.toString()
    } finally {
        bytes.fill(0)
    }
}

/**
 * FSB's exportFileName (`vault-io-page.js:368`): FSB-vault-YYYY-MM-DD.kdbx for date, in the phone's own time zone,
 * with ASCII digits whatever the phone's language (Locale.ROOT), as FSB writes it.
 */
internal fun exportFileName(date: LocalDate): String =
    String.format(Locale.ROOT, "FSB-vault-%04d-%02d-%02d.kdbx", date.year, date.monthValue, date.dayOfMonth)

// ---- The export KDF -----------------------------------------------------------------

/** FSB's EXPORT_KDF (`kdbx-engine.js:124`): Argon2d, 64 MiB, 2 lanes, about 1000 ms, 2 to 100 iterations. */
internal object ExportKdf {
    const val MEMORY_BYTES = 64L * 1024 * 1024
    const val PARALLELISM = 2
    const val TARGET_MS = 1000L
    const val MIN_ITERATIONS = 2
    const val MAX_ITERATIONS = 100
    const val VERSION = 0x13
    const val SALT_BYTES = 32

    /** Timed runs of one iteration; the faster counts, as the import's KDF sample keeps its faster run. */
    const val SAMPLE_RUNS = 2
}

/**
 * FSB's calibrateExportIterations (`kdbx-engine.js:760`): round(TARGET_MS / ms), clamped to 2..100, with a time
 * below 1 ms counted as 1 (binding answer 3).
 */
internal fun calibrateIterations(oneIterationMs: Long): Int {
    val ms = oneIterationMs.coerceAtLeast(1L)
    val iterations = Math.round(ExportKdf.TARGET_MS.toDouble() / ms)
    return iterations.coerceIn(ExportKdf.MIN_ITERATIONS.toLong(), ExportKdf.MAX_ITERATIONS.toLong()).toInt()
}

/**
 * One Argon2d iteration at 64 MiB and 2 lanes on this phone (sampleKdf), in whole milliseconds and at least 1: the
 * faster of ExportKdf.SAMPLE_RUNS timed runs, so a first run slowed by a cold cache or a busy core does not lower
 * the export's iterations. kotpass's Argon2 is internal, so each run times one encode of an empty database whose
 * header asks for exactly that: an encode runs the KDF once, and an empty database costs nothing else worth
 * timing. Random keys only; every array is zeroed.
 */
internal fun measureOneIteration(random: SecureRandom = SecureRandom()): Long {
    val key = ByteArray(VaultFile.KEY_BYTES).also(random::nextBytes)
    val copies = KeyCopies()
    try {
        val empty = VaultFile.create(key, copies, random) as KeePassDatabase.Ver4x
        val timed = empty.copy(header = empty.header.copy(kdfParameters = sampleKdf(random)))
        val nanos = fastest(ExportKdf.SAMPLE_RUNS) {
            val start = System.nanoTime()
            VaultFile.encode(timed, random).fill(0)
            System.nanoTime() - start
        }
        return (nanos / 1_000_000L).coerceAtLeast(1L)
    } finally {
        copies.close()
        key.fill(0)
    }
}

/** The smallest of runs calls to timeOnce, each run in turn. */
internal fun fastest(runs: Int, timeOnce: () -> Long): Long {
    var best = Long.MAX_VALUE
    repeat(runs.coerceAtLeast(1)) { best = minOf(best, timeOnce()) }
    return best
}

/** What measureOneIteration times: the export's KDF at one iteration, with a fresh salt. */
internal fun sampleKdf(random: SecureRandom = SecureRandom()): KdfParameters.Argon2 = exportKdf(1, random)

/** The export's KDF header at iterations, with a fresh random salt. */
private fun exportKdf(iterations: Int, random: SecureRandom): KdfParameters.Argon2 {
    val salt = ByteArray(ExportKdf.SALT_BYTES).also(random::nextBytes)
    try {
        return KdfParameters.Argon2(
            variant = KdfParameters.Argon2.Variant.Argon2d,
            // toByteString copies the array, so the salt can be zeroed here.
            salt = salt.toByteString(),
            parallelism = ExportKdf.PARALLELISM.toUInt(),
            memory = ExportKdf.MEMORY_BYTES.toULong(),
            iterations = iterations.toULong(),
            version = ExportKdf.VERSION.toUInt(),
            secretKey = null,
            associatedData = null,
        )
    } finally {
        salt.fill(0)
    }
}

// ---- The export -----------------------------------------------------------------------

/**
 * An export's bytes and how many entries it holds, until the file is written. wipe zeroes the bytes; the screen calls
 * it after the write, on a cancel, and when the tab locked first. toString holds the size only.
 */
internal class ExportFile(val bytes: ByteArray, val entries: Int) {
    fun wipe() = bytes.fill(0)

    override fun toString(): String = "ExportFile(size=${bytes.size})"
}

/**
 * FSB's writeExport (`kdbx-engine.js:847` at 83b9b3ba) over kotpass: a copy of the vault keyed with the owner's
 * password, KDBX 4.0, AES-256, Argon2d at 64 MiB and 2 lanes with the given iterations, no deletion records, no
 * FSB_* database custom data, and every Password protected, history copies included. The file is opened again with
 * the same password before it is returned, and must hold the same entries and groups, no deletion records, version
 * 4.0 and Argon2d. The vault file itself is not changed.
 */
internal object VaultExport {
    private const val FSB_PREFIX = "FSB_"

    fun write(
        own: KeePassDatabase,
        password: String,
        iterations: Int,
        random: SecureRandom = SecureRandom(),
        now: Instant = Instant.now(),
    ): ExportFile {
        if (password.length < MIN_EXPORT_PASSWORD_LENGTH || password.length > MAX_EXPORT_PASSWORD_LENGTH) {
            throw VaultInvalid("password")
        }
        if (iterations !in ExportKdf.MIN_ITERATIONS..ExportKdf.MAX_ITERATIONS) throw VaultInvalid("iterations")
        // The vault's own file is always KDBX 4.0 (KdbxHeaderCheck's own-file rules).
        val db = own as? KeePassDatabase.Ver4x ?: throw VaultUnreadable("version")
        val expected = idsOf(db)
        val content = db.content
        val export = db.copy(
            credentials = Credentials.from(EncryptedValue.fromString(password)),
            header = db.header.copy(
                version = FormatVersion(4, 0),
                cipherId = BaseCiphers.Aes.uuid,
                kdfParameters = exportKdf(iterations, random),
            ),
            content = content.copy(
                deletedObjects = emptyList(),
                meta = content.meta.copy(
                    customData = content.meta.customData.filterKeys { !it.startsWith(FSB_PREFIX) },
                    masterKeyChanged = now,
                ),
                group = protectPasswords(content.group),
            ),
        )
        val bytes = VaultFile.encode(export, random)
        try {
            verify(bytes, password, expected)
        } catch (error: Throwable) {
            bytes.fill(0)
            throw error
        }
        return ExportFile(bytes, expected.first.size)
    }

    /**
     * FSB's check after the save: the export opens with its password and holds what the vault holds. The Argon2
     * memory allowed is the export's own, since the encode just ran it, so a phone with a small heap does not refuse
     * its own file as kdf_limits.
     */
    private fun verify(bytes: ByteArray, password: String, expected: Pair<List<String>, List<String>>) {
        val info = when (val verdict = KdbxHeaderCheck.check(bytes, own = false, ExportKdf.MEMORY_BYTES)) {
            is KdbxHeaderCheck.Verdict.Ok -> verdict.info
            is KdbxHeaderCheck.Verdict.Refused -> throw VaultUnreadable("verify")
        }
        val reopened = try {
            VaultFile.decode(bytes, Credentials.from(EncryptedValue.fromString(password)), own = false, ExportKdf.MEMORY_BYTES)
        } catch (_: VaultUnreadable) {
            throw VaultUnreadable("verify")
        }
        if (idsOf(reopened) != expected || reopened.content.deletedObjects.isNotEmpty() || info.version != "4.0" ||
            info.kdf.name != "argon2d"
        ) throw VaultUnreadable("verify")
    }

    /** Every entry id and every group id, the Recycle Bin and the root included, each sorted, as FSB compares them. */
    private fun idsOf(db: KeePassDatabase): Pair<List<String>, List<String>> {
        val entries = ArrayList<String>()
        val groups = ArrayList<String>()
        val stack = ArrayDeque(listOf(db.content.group))
        while (stack.isNotEmpty()) {
            val group = stack.removeLast()
            groups += group.uuid.toString()
            for (entry in group.entries) entries += entry.uuid.toString()
            stack.addAll(group.groups)
        }
        return entries.sorted() to groups.sorted()
    }

    /**
     * FSB's protectPasswords: every entry's Password, and every history copy's, as a protected value, which KeePassXC
     * keeps protected whatever the file says. Children are rebuilt before their parents, without recursion, so a
     * deeply nested vault cannot exhaust the stack.
     */
    private fun protectPasswords(root: Group): Group {
        val order = ArrayList<Group>()
        val stack = ArrayDeque(listOf(root))
        while (stack.isNotEmpty()) {
            val group = stack.removeLast()
            order += group
            stack.addAll(group.groups)
        }
        // By identity: a group's own hashCode walks its whole subtree.
        val built = IdentityHashMap<Group, Group>()
        for (group in order.asReversed()) {
            built[group] = group.copy(
                groups = group.groups.map { built.getValue(it) },
                entries = group.entries.map { entry -> protect(entry).copy(history = entry.history.map(::protect)) },
            )
        }
        return built.getValue(root)
    }

    private fun protect(entry: Entry): Entry {
        val value = entry.fields[VaultModel.Fields.PASSWORD]
        if (value !is EntryValue.Plain) return entry
        return entry.copy(fields = entry.fields.mapValues { (key, old) ->
            if (key == VaultModel.Fields.PASSWORD) EntryValue.Encrypted(EncryptedValue.fromString(old.content)) else old
        })
    }
}

// ---- The backup nudge -----------------------------------------------------------------

/** FSB's BACKUP_AFTER_CHANGES and BACKUP_AFTER_MS (`extension/ui/vault-page.js:257` to 258 at 83b9b3ba). */
internal const val BACKUP_AFTER_CHANGES = 10
internal const val BACKUP_AFTER_MS = 30L * 24 * 60 * 60 * 1000

/**
 * FSB's in-page backupNudge: set after Set Up Vault and after an import, cleared after an export. Process-wide and
 * never stored, as FSB keeps it in the page.
 */
internal object BackupNudge {
    @Volatile var armed = false
}

/**
 * The changes since the last export left once an export is saved (FSB's recordExport subtracts the count pending at
 * export): now, the count when the export is recorded, less exported, the count read when the export was made. A
 * change made while the save picker was open is not in the file, so it still counts. Never below 0.
 */
internal fun changesLeft(now: Int, exported: Int): Int = (now - exported.coerceAtLeast(0)).coerceAtLeast(0)

/**
 * Whether "Save a backup now" shows (amendment 14, FSB's needsBackup at `vault-page.js:496`): only with entries in
 * the vault, then always before the first export, and after one only once something changed since, armed by
 * nudge, or 10 changes, or more than 30 days. An empty vault never shows it, even when armed.
 */
internal fun needsBackup(nudge: Boolean, lastAt: Long, changes: Int, items: Int, now: Long): Boolean =
    items > 0 && (lastAt == 0L || (changes > 0 && (nudge || changes >= BACKUP_AFTER_CHANGES || now - lastAt > BACKUP_AFTER_MS)))
