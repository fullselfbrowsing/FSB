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
     * Writes db to dir/TEMP_NAME, syncs it to the disk, then renames it over dir/NAME, so a crash leaves either
     * the old file or the new one. On failure the temp file goes and the error is thrown. Returns the SHA-256 of
     * the bytes written.
     */
    fun save(db: KeePassDatabase, dir: File, random: SecureRandom = SecureRandom()): String {
        val bytes = encode(db, random)
        val temp = File(dir, TEMP_NAME)
        try {
            FileOutputStream(temp).use { out ->
                out.write(bytes)
                out.flush()
                out.fd.sync()
            }
            if (!temp.renameTo(File(dir, NAME))) throw IOException("the vault file could not be renamed into place")
        } catch (error: Exception) {
            temp.delete()
            throw error
        }
        return digest(bytes)
    }

    /** Lowercase SHA-256 hex. */
    fun digest(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 0xFF) }

    /** Every entry as the model reads it, Recycle Bin included. */
    fun views(db: KeePassDatabase): List<EntryView> = VaultModel.viewsOf(db)
}
