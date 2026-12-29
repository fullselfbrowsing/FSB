package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.format.BaseCiphers
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.decode
import app.keemobile.kotpass.database.encode
import app.keemobile.kotpass.database.header.DatabaseHeader
import app.keemobile.kotpass.database.header.KdfParameters
import app.keemobile.kotpass.errors.CryptoError
import app.keemobile.kotpass.models.FormatVersion
import app.keemobile.kotpass.models.Meta
import okio.ByteString.Companion.toByteString
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.security.SecureRandom

/** The vault file could not be opened. reason is a header refusal (KdbxHeaderCheck), bad_key or corrupt. */
internal class VaultUnreadable(val reason: String) : Exception(reason)

/**
 * The copies of the vault key that one operation hands kotpass. For a 32-byte key file kotpass keeps the very
 * array it is given, masked in place, as the database's credentials, and an encode still reads it. So a copy
 * cannot be zeroed when the open returns, only when the operation is over and its databases are dropped: close
 * zeroes every copy taken, the save's verify copy included.
 */
internal class KeyCopies : AutoCloseable {
    private val copies = ArrayList<ByteArray>()

    /** Every copy taken, for a test to check after close. */
    internal val taken: List<ByteArray> get() = copies.toList()

    /** A new copy of key, zeroed at close. */
    fun of(key: ByteArray): ByteArray = key.copyOf().also { copies += it }

    override fun close() {
        for (copy in copies) copy.fill(0)
    }
}

/**
 * The phone vault's file, `filesDir/fsb-phone-vault.kdbx`, in FSB's own-file format: KDBX 4.0, AES-256, GZip and
 * AES-KDF at one round, keyed by a random 32-byte vault key used as a raw key file (FSB's createInternal). Pure
 * JVM calls on raw key bytes; the Keystore wrap of that key lives elsewhere.
 *
 * kotpass keeps the array it is given for a 32-byte key and masks it in place, so every call hands it a copy
 * taken from the caller's KeyCopies. The copy then belongs to the database's credentials until the database is
 * dropped, and the caller closes its KeyCopies after that. A copy is zeroed here at once when no database comes
 * back.
 */
internal object VaultFile {
    const val NAME = "fsb-phone-vault.kdbx"
    const val TEMP_NAME = "fsb-phone-vault.kdbx.tmp"
    const val KEY_BYTES = 32
    private const val DATABASE_NAME = "FSB vault"
    private const val GENERATOR = "FSB for Android"
    private const val SEED_BYTES = 32
    private const val MAX_CAUSES = 16

    /** An empty vault keyed by key, with FSB's own-file header in place of kotpass's defaults (4.1, Argon2). */
    fun create(key: ByteArray, copies: KeyCopies, random: SecureRandom = SecureRandom()): KeePassDatabase {
        require(key.size == KEY_BYTES) { "the vault key is $KEY_BYTES bytes" }
        val copy = copies.of(key)
        try {
            val created = KeePassDatabase.Ver4x.create(
                DATABASE_NAME,
                Meta(generator = GENERATOR, name = DATABASE_NAME),
                Credentials.from(copy),
                random,
            )
            val seed = ByteArray(SEED_BYTES).also(random::nextBytes)
            return created.copy(
                header = created.header.copy(
                    version = FormatVersion(4, 0),
                    cipherId = BaseCiphers.Aes.uuid,
                    compression = DatabaseHeader.Compression.GZip,
                    kdfParameters = KdfParameters.Aes(rounds = 1UL, seed = seed.toByteString()),
                ),
            )
        } catch (error: Throwable) {
            copy.fill(0)
            throw error
        }
    }

    /** Opens the vault's own file. The header is checked in own-file mode before any key derivation. */
    fun open(bytes: ByteArray, key: ByteArray, copies: KeyCopies): KeePassDatabase {
        if (key.size != KEY_BYTES) throw VaultUnreadable("bad_key")
        val copy = copies.of(key)
        try {
            return decode(bytes, Credentials.from(copy), own = true)
        } catch (error: Throwable) {
            copy.fill(0)
            throw error
        }
    }

    /**
     * Opens a KDBX file with credentials. The header is checked first (own: the vault's own-file rules too; an
     * Argon2 memory over maxArgon2Bytes is kdf_limits), and a refused header never reaches decoder, so no key
     * derivation runs for it. The default decoder reads through StreamGuard.standard(), so the vault's own file is
     * held to XML and inflate limits too.
     */
    fun decode(
        bytes: ByteArray,
        credentials: Credentials,
        own: Boolean,
        maxArgon2Bytes: Long = KdbxHeaderCheck.argon2Allowance(bytes.size),
        decoder: (ByteArray, Credentials) -> KeePassDatabase = { b, c -> kotpassDecode(b, c, StreamGuard.standard()) },
    ): KeePassDatabase {
        when (val verdict = KdbxHeaderCheck.check(bytes, own, maxArgon2Bytes)) {
            is KdbxHeaderCheck.Verdict.Refused -> throw VaultUnreadable(verdict.reason)
            is KdbxHeaderCheck.Verdict.Ok -> Unit
        }
        return try {
            decoder(bytes, credentials)
        } catch (error: VaultUnreadable) {
            throw error
        } catch (error: CryptoError.InvalidKey) {
            throw VaultUnreadable("bad_key")
        } catch (error: Exception) {
            // A guard's refusal that kotpass wrapped on its way out keeps its own reason.
            throw unreadableIn(error) ?: VaultUnreadable("corrupt")
        } catch (_: StackOverflowError) {
            // A structure nested deeper than the reader's stack: corrupt, as FSB calls a file it cannot parse.
            throw VaultUnreadable("corrupt")
        }
    }

    /** A file from outside the phone, opened through guard: the import's limits and hooks, after the header check. */
    fun decodeGuarded(bytes: ByteArray, credentials: Credentials, guard: StreamGuard): KeePassDatabase =
        decode(bytes, credentials, own = false) { b, c -> kotpassDecode(b, c, guard) }

    /** The first VaultUnreadable in error's cause chain, or null. The walk is bounded, so a cycle cannot loop. */
    private fun unreadableIn(error: Throwable): VaultUnreadable? {
        var cause: Throwable? = error.cause
        var steps = 0
        while (cause != null && steps < MAX_CAUSES) {
            if (cause is VaultUnreadable) return cause
            cause = cause.cause
            steps += 1
        }
        return null
    }

    /**
     * kotpass's decode, which runs the KDF, with guard's XML parser and ciphers in place of kotpass's own. Private:
     * every caller goes through decode, after the header check.
     */
    private fun kotpassDecode(bytes: ByteArray, credentials: Credentials, guard: StreamGuard): KeePassDatabase {
        val info = KdbxHeaderCheck.inspect(bytes)
        return ByteArrayInputStream(bytes).use {
            KeePassDatabase.decode(it, credentials, contentParser = guard.parser(), cipherProviders = guard.ciphers(info))
        }
    }

    /** The bytes of db as a file. kotpass makes a new master seed, IV, KDF seed and inner stream key each time. */
    fun encode(db: KeePassDatabase, random: SecureRandom = SecureRandom()): ByteArray =
        ByteArrayOutputStream().use { out ->
            db.encode(out, random = random)
            out.toByteArray()
        }

    /**
     * Writes db to dir/TEMP_NAME and syncs it to the disk. Then, as FSB's commit runs verifyInternal before a
     * revision counts, the temp file is read back and opened under key, after the header check, and must hold the
     * same entries, by id and kind, and the same groups as db. Only then is it renamed over dir/NAME. A crash, or a
     * save that does not reopen as written, leaves the old file as it was: on any failure the temp file goes and
     * the error is thrown. Returns the SHA-256 of the bytes on disk. The reopen takes its own key copy from copies.
     *
     * The rename is the last step that can fail: the digest is taken before it, so a save that throws always left the
     * old file, and one that returns always placed db (quick task 261216-tr0, review 2A WR-01). The run's reconcile
     * of the Lock screen PIN's copy relies on that.
     */
    fun save(
        db: KeePassDatabase,
        dir: File,
        key: ByteArray,
        copies: KeyCopies,
        random: SecureRandom = SecureRandom(),
        encoder: (KeePassDatabase, SecureRandom) -> ByteArray = ::encode,
    ): String {
        val temp = File(dir, TEMP_NAME)
        var placed = false
        try {
            val bytes = encoder(db, random)
            FileOutputStream(temp).use { out ->
                out.write(bytes)
                out.flush()
                out.fd.sync()
            }
            val written = temp.readBytes()
            verify(written, key, copies, db)
            val sum = digest(written)
            if (!temp.renameTo(File(dir, NAME))) throw IOException("the vault file could not be renamed into place")
            placed = true
            return sum
        } finally {
            if (!placed) temp.delete()
        }
    }

    /**
     * FSB's verifyInternal: bytes open under key as the vault's own file, and hold what db holds. Throws
     * VaultUnreadable when they do not open, and VaultUnreadable("verify") when they open to something else.
     */
    private fun verify(bytes: ByteArray, key: ByteArray, copies: KeyCopies, db: KeePassDatabase) {
        val reopened = open(bytes, key, copies)
        if (contents(reopened) != contents(db)) throw VaultUnreadable("verify")
    }

    /**
     * What a save must keep: FSB compares every entry id, Recycle Bin included, and every group id, root
     * included. The phone compares each entry's kind as well, so a card never comes back as a login.
     */
    private fun contents(db: KeePassDatabase): Pair<List<String>, List<String>> {
        val entries = views(db).map { view ->
            view.id + " " + (VaultModel.classify(view.fields, view.customData)?.name ?: "other")
        }.sorted()
        val groups = ArrayList<String>()
        val stack = ArrayDeque(listOf(db.content.group))
        while (stack.isNotEmpty()) {
            val group = stack.removeLast()
            groups += group.uuid.toString()
            stack.addAll(group.groups)
        }
        return entries to groups.sorted()
    }

    /** Lowercase SHA-256 hex. */
    fun digest(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 0xFF) }

    /** Every entry as the model reads it, Recycle Bin included. */
    fun views(db: KeePassDatabase): List<EntryView> = VaultModel.viewsOf(db)
}
