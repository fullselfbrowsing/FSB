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
 * The phone vault's file, `filesDir/fsb-phone-vault.kdbx`, in FSB's own-file format: KDBX 4.0, AES-256, GZip and
 * AES-KDF at one round, keyed by a random 32-byte vault key used as a raw key file (FSB's createInternal). Pure
 * JVM calls on raw key bytes; the Keystore wrap of that key lives elsewhere.
 *
 * kotpass keeps the array it is given for a 32-byte key and masks it in place, so every call hands it a copy.
 * The copy then belongs to the database's credentials until the database is dropped; it is zeroed here only when
 * no database comes back.
 */
internal object VaultFile {
    const val NAME = "fsb-phone-vault.kdbx"
    const val TEMP_NAME = "fsb-phone-vault.kdbx.tmp"
    const val KEY_BYTES = 32
    private const val DATABASE_NAME = "FSB vault"
    private const val GENERATOR = "FSB for Android"
    private const val SEED_BYTES = 32

    /** An empty vault keyed by key, with FSB's own-file header in place of kotpass's defaults (4.1, Argon2). */
    fun create(key: ByteArray, random: SecureRandom = SecureRandom()): KeePassDatabase {
        require(key.size == KEY_BYTES) { "the vault key is $KEY_BYTES bytes" }
        val copy = key.copyOf()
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
        } catch (error: Exception) {
            copy.fill(0)
            throw error
        }
    }

    /** Opens the vault's own file. The header is checked in own-file mode before any key derivation. */
    fun open(bytes: ByteArray, key: ByteArray): KeePassDatabase {
        if (key.size != KEY_BYTES) throw VaultUnreadable("bad_key")
        val copy = key.copyOf()
        try {
            return decode(bytes, Credentials.from(copy), own = true)
        } catch (error: Exception) {
            copy.fill(0)
            throw error
        }
    }

    /**
     * Opens a KDBX file with credentials. The header is checked first (own: the vault's own-file rules too), and a
     * refused header never reaches decoder, so no key derivation runs for it.
     */
    fun decode(
        bytes: ByteArray,
        credentials: Credentials,
        own: Boolean,
        decoder: (ByteArray, Credentials) -> KeePassDatabase = ::kotpassDecode,
    ): KeePassDatabase {
        when (val verdict = KdbxHeaderCheck.check(bytes, own)) {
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
            throw VaultUnreadable("corrupt")
        }
    }

    fun kotpassDecode(bytes: ByteArray, credentials: Credentials): KeePassDatabase =
        ByteArrayInputStream(bytes).use { KeePassDatabase.decode(it, credentials) }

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
     * the error is thrown. Returns the SHA-256 of the bytes on disk.
     */
    fun save(
        db: KeePassDatabase,
        dir: File,
        key: ByteArray,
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
            verify(written, key, db)
            if (!temp.renameTo(File(dir, NAME))) throw IOException("the vault file could not be renamed into place")
            placed = true
            return digest(written)
        } finally {
            if (!placed) temp.delete()
        }
    }

    /**
     * FSB's verifyInternal: bytes open under key as the vault's own file, and hold what db holds. Throws
     * VaultUnreadable when they do not open, and VaultUnreadable("verify") when they open to something else.
     */
    private fun verify(bytes: ByteArray, key: ByteArray, db: KeePassDatabase) {
        val reopened = open(bytes, key)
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
