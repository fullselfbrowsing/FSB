package com.fullselfbrowsing.phone.vault

import okio.ByteString
import okio.ByteString.Companion.toByteString
import java.util.Base64

/** What the KDF header says, FSB's kdfInfo. Numbers too large to read are Long.MAX_VALUE; missing ones are null. */
internal data class KdfInfo(
    val name: String,
    val rounds: Long? = null,
    val memoryBytes: Long? = null,
    val iterations: Long? = null,
    val parallelism: Long? = null,
    val argon2Version: Long? = null,
    val hasSecretKey: Boolean = false,
)

/**
 * FSB's inspectHeader answer: the version, the cipher ("aes", "chacha20", "twofish" or "unknown") and the KDF.
 * compressed is the header's GZip flag, which the import's stream guard reads to bound a KDBX 4 payload's inflated
 * size before kotpass reads its inner header. streamStartBytes is a KDBX 3 header's StreamStartBytes, which the
 * decrypted payload must start with (null for KDBX 4): the guard compares them, since kotpass 0.13.0 builds that
 * error and never throws it.
 */
internal data class HeaderInfo(
    val versionMajor: Int,
    val versionMinor: Int,
    val cipher: String,
    val kdf: KdfInfo,
    val compressed: Boolean = false,
    val streamStartBytes: ByteString? = null,
) {
    val version: String get() = "$versionMajor.$versionMinor"
}

/**
 * Reads a KDBX file's outer header, and nothing past it, and refuses what FSB refuses before any key derivation
 * runs: kotpass runs the KDF before it looks at the cipher, so a Twofish file or a hostile cost would otherwise be
 * paid for in full. A port of FSB's kdbx-engine.js at upstream 83b9b3ba: IMPORT_LIMITS, inspectHeader (with the
 * errors kdbxweb's header reader raises, mapped as FSB's toVaultError maps them), checkHeader, kdfInfo,
 * checkInternalHeader for the vault's own file, and openFile's size check. The reasons stay on the phone; they are
 * not bridge codes.
 */
internal object KdbxHeaderCheck {
    sealed interface Verdict {
        data class Ok(val info: HeaderInfo) : Verdict
        data class Refused(val reason: String) : Verdict
    }

    /** FSB's IMPORT_LIMITS. */
    object Limits {
        const val MAX_FILE_BYTES = 25L * 1024 * 1024
        const val MAX_KEY_FILE_BYTES = 25L * 1024 * 1024
        const val MAX_ARGON2_MEMORY_BYTES = 1024L * 1024 * 1024
        const val MAX_ARGON2_ITERATIONS = 100L
        const val MAX_ARGON2_PARALLELISM = 16L
        const val MAX_AES_ROUNDS = 1_000_000_000L
    }

    /** The vault's own file uses one round; anything more means the bytes were not written by FSB. */
    const val INTERNAL_MAX_AES_ROUNDS = 1000L
    const val ARGON2_VERSION = 0x13L

    private const val SIGNATURE_1 = 0x9AA2D903L
    private const val SIGNATURE_2 = 0xB54BFB67L
    private val LAST_MINOR_VERSIONS = mapOf(3 to 1, 4 to 1)

    // kdbxweb's outer header fields, by id. An id past the end is damage.
    private const val END_OF_HEADER = 0
    private const val CIPHER_ID = 2
    private const val COMPRESSION_FLAGS = 3
    private const val MASTER_SEED = 4
    private const val TRANSFORM_SEED = 5
    private const val TRANSFORM_ROUNDS = 6
    private const val ENCRYPTION_IV = 7
    private const val PROTECTED_STREAM_KEY = 8
    private const val STREAM_START_BYTES = 9
    private const val INNER_RANDOM_STREAM_ID = 10
    private const val KDF_PARAMETERS = 11
    private const val PUBLIC_CUSTOM_DATA = 12
    private const val COMPRESSION_ALGORITHMS = 2
    private const val GZIP = 1L

    // FSB's CIPHERS and KDFS tables, keyed by the Base64 of the id's bytes as FSB keys them.
    private val CIPHERS = mapOf(
        "McHy5r9xQ1C+WAUhavxa/w==" to "aes",
        "1gOKK4tvTLWlJDOaMdu1mg==" to "chacha20",
        "rWjyn1dvS7mjatR6+WU0bA==" to "twofish",
    )
    private val KDFS = mapOf(
        "72Nt34wpREuR96mkA+MKDA==" to "argon2d",
        "nimLGVbbR3OyPfw+xvCh5g==" to "argon2id",
        "ydnzmmKKRGC/dA0IwYpP6g==" to "aes",
    )

    // VariantDictionary value types.
    private const val TYPE_UINT32 = 0x04
    private const val TYPE_UINT64 = 0x05
    private const val TYPE_BOOL = 0x08
    private const val TYPE_INT32 = 0x0C
    private const val TYPE_INT64 = 0x0D
    private const val TYPE_STRING = 0x18
    private const val TYPE_BYTES = 0x42

    /**
     * Ok with what the header says, or Refused with FSB's reason: too_large, not_kdbx, version, corrupt, cipher,
     * kdf, kdf_limits, kdf_lanes or argon2_version. own adds FSB's checkInternalHeader (KDBX 4, AES-KDF at 1 to
     * 1000 rounds, AES or ChaCha20), refused as unexpected_header. A file whose Argon2 memory is over
     * maxArgon2Bytes, this device's share of the heap (argon2Allowance: what is left of half of it once the file and
     * kotpass's copies of it are held), is refused as kdf_limits after FSB's own limits pass.
     */
    fun check(bytes: ByteArray, own: Boolean, maxArgon2Bytes: Long = argon2Allowance(bytes.size)): Verdict =
        try {
            if (bytes.size > Limits.MAX_FILE_BYTES) reject("too_large")
            val info = inspect(bytes)
            checkHeader(info)
            val kdf = info.kdf
            if ((kdf.name == "argon2d" || kdf.name == "argon2id") && (kdf.memoryBytes ?: 0L) > maxArgon2Bytes) {
                reject("kdf_limits")
            }
            if (own) checkInternalHeader(info)
            Verdict.Ok(info)
        } catch (refusal: HeaderRefusal) {
            Verdict.Refused(refusal.reason)
        }

    /**
     * The Argon2 memory a file of fileBytes may ask for on a heap of maxMemory bytes: half of the heap, less three
     * times the file, which is held while the key derivation runs (the file itself, kotpass's copy of it, and the
     * payload it reads from that copy). Never below 0.
     */
    fun argon2Allowance(fileBytes: Int, maxMemory: Long = Runtime.getRuntime().maxMemory()): Long =
        (maxMemory / 2 - 3L * fileBytes).coerceAtLeast(0L)

    private class HeaderRefusal(val reason: String) : Exception(reason, null, false, false)

    private fun reject(reason: String): Nothing = throw HeaderRefusal(reason)

    /** A header kdbxweb could not read: what FSB's toVaultError calls it. */
    private fun damaged(): Nothing = reject("corrupt")

    // ---- inspectHeader --------------------------------------------------------

    private class Reader(private val bytes: ByteArray) {
        var pos = 0
            private set

        val remaining: Int get() = bytes.size - pos

        fun u8(): Int {
            if (remaining < 1) damaged()
            return bytes[pos++].toInt() and 0xFF
        }

        fun u16(): Int = u8() or (u8() shl 8)

        fun u32(): Long = u16().toLong() or (u16().toLong() shl 16)

        fun i32(): Int = u32().toInt()

        /** An unsigned 64-bit value; one past Long.MAX_VALUE reads as Long.MAX_VALUE, over every cap. */
        fun u64(): Long {
            val low = u32()
            val high = u32()
            if (high and 0x80000000L != 0L) return Long.MAX_VALUE
            return (high shl 32) or low
        }

        fun take(length: Int): ByteArray {
            if (length < 0 || length > remaining) damaged()
            val out = bytes.copyOfRange(pos, pos + length)
            pos += length
            return out
        }
    }

    private sealed interface Variant {
        data class Number(val value: Long) : Variant
        data class Flag(val value: Boolean) : Variant
        data class Text(val value: String) : Variant
        data class Bytes(val value: ByteArray) : Variant
    }

    /** kdbxweb's VarDictionary.read, with its errors. */
    private fun readVariants(bytes: ByteArray): Map<String, Variant> {
        val stream = Reader(bytes)
        // A minor byte, which both readers ignore, then a major byte. kdbxweb's VarDictionary.readVersion, which
        // FSB's engine runs, refuses a major of 0 or over 1. kotpass refuses (version and 0xFF00) > 0x0100 compared
        // as signed shorts, so it takes 0, 1 and 0x80 to 0xFF. Only 1 opens in both, so only 1 is taken.
        stream.u8()
        val major = stream.u8()
        if (major != 1) reject("version")
        val items = LinkedHashMap<String, Variant>()
        while (true) {
            val type = stream.u8()
            if (type == 0) return items
            val keyLength = stream.i32()
            if (keyLength <= 0) damaged()
            val key = stream.take(keyLength).toString(Charsets.UTF_8)
            val valueLength = stream.i32()
            if (valueLength < 0) damaged()
            items[key] = when (type) {
                TYPE_UINT32 -> if (valueLength != 4) damaged() else Variant.Number(stream.u32())
                TYPE_UINT64 -> if (valueLength != 8) damaged() else Variant.Number(stream.u64())
                TYPE_BOOL -> if (valueLength != 1) damaged() else Variant.Flag(stream.u8() != 0)
                TYPE_INT32 -> if (valueLength != 4) damaged() else Variant.Number(stream.i32().toLong())
                TYPE_INT64 -> if (valueLength != 8) damaged() else Variant.Number(stream.u64())
                TYPE_STRING -> Variant.Text(stream.take(valueLength).toString(Charsets.UTF_8))
                TYPE_BYTES -> Variant.Bytes(stream.take(valueLength))
                else -> damaged()
            }
        }
    }

    private fun numberOf(value: Variant?): Long? = (value as? Variant.Number)?.value

    // JavaScript truthiness of a VarDictionary value, for K and A.
    private fun present(value: Variant?): Boolean = when (value) {
        null -> false
        is Variant.Number -> value.value != 0L
        is Variant.Flag -> value.value
        is Variant.Text -> value.value.isNotEmpty()
        is Variant.Bytes -> true
    }

    private fun base64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)

    private fun kdfInfo(params: Map<String, Variant>?, transformRounds: Long?): KdfInfo {
        if (params == null) return KdfInfo(name = "aes", rounds = transformRounds)
        val uuid = params["\$UUID"] as? Variant.Bytes
        val name = uuid?.let { KDFS[base64(it.value)] } ?: "unknown"
        if (name == "aes") return KdfInfo(name, rounds = numberOf(params["R"]))
        if (name == "argon2d" || name == "argon2id") {
            return KdfInfo(
                name = name,
                memoryBytes = numberOf(params["M"]),
                iterations = numberOf(params["I"]),
                parallelism = numberOf(params["P"]),
                argon2Version = numberOf(params["V"]),
                hasSecretKey = present(params["K"]) || present(params["A"]),
            )
        }
        return KdfInfo(name)
    }

    /** FSB's inspectHeader over kdbxweb's KdbxHeader.read. Reads the header only, every length capped. */
    fun inspect(bytes: ByteArray): HeaderInfo {
        if (bytes.size < 8) damaged()
        val stream = Reader(bytes)
        if (stream.u32() != SIGNATURE_1 || stream.u32() != SIGNATURE_2) reject("not_kdbx")
        val minor = stream.u16()
        val major = stream.u16()
        val lastMinor = LAST_MINOR_VERSIONS[major] ?: reject("version")
        if (minor > lastMinor) reject("version")

        var cipherId: ByteArray? = null
        var compression: Long? = null
        var masterSeed = false
        var transformSeed = false
        var transformRounds: Long? = null
        var encryptionIv = false
        var protectedStreamKey = false
        var streamStartBytes: ByteString? = null
        var innerRandomStreamId: Long? = null
        var kdfParameters: Map<String, Variant>? = null
        while (true) {
            val id = stream.u8()
            val size = if (major >= 4) stream.u32() else stream.u16().toLong()
            if (size > stream.remaining) damaged()
            val field = stream.take(size.toInt())
            when (id) {
                END_OF_HEADER -> break
                1 -> Unit // Comment
                CIPHER_ID -> {
                    // kdbxweb: Unsupported "cipher".
                    if (field.size != 16) reject("cipher")
                    cipherId = field
                }
                COMPRESSION_FLAGS -> {
                    val flag = Reader(field).u32()
                    // kdbxweb: Unsupported "compression", which FSB's toVaultError reports as kdf.
                    if (flag >= COMPRESSION_ALGORITHMS) reject("kdf")
                    compression = flag
                }
                MASTER_SEED -> masterSeed = true
                TRANSFORM_SEED -> transformSeed = true
                TRANSFORM_ROUNDS -> transformRounds = Reader(field).u64()
                ENCRYPTION_IV -> encryptionIv = true
                PROTECTED_STREAM_KEY -> protectedStreamKey = true
                STREAM_START_BYTES -> streamStartBytes = field.toByteString()
                INNER_RANDOM_STREAM_ID -> innerRandomStreamId = Reader(field).u32()
                KDF_PARAMETERS -> kdfParameters = readVariants(field)
                PUBLIC_CUSTOM_DATA -> readVariants(field)
                else -> damaged()
            }
        }
        // kdbxweb's validate().
        if (cipherId == null || compression == null || !masterSeed || !encryptionIv) damaged()
        if (major < 4) {
            if (!transformSeed || transformRounds == null || transformRounds == 0L || !protectedStreamKey ||
                streamStartBytes == null || innerRandomStreamId == null || innerRandomStreamId == 0L
            ) damaged()
        } else if (kdfParameters == null) {
            damaged()
        }
        return HeaderInfo(
            versionMajor = major,
            versionMinor = minor,
            cipher = CIPHERS[base64(cipherId)] ?: "unknown",
            kdf = kdfInfo(kdfParameters, transformRounds),
            compressed = compression == GZIP,
            streamStartBytes = if (major < 4) streamStartBytes else null,
        )
    }

    // ---- checkHeader ----------------------------------------------------------

    private fun positiveInteger(value: Long?): Boolean = value != null && value >= 1

    /**
     * FSB's checkHeader with IMPORT_LIMITS. Costs are compared with the caps before they are checked for sense, so
     * a value too large to read is a refusal over the limits, not damage.
     */
    private fun checkHeader(info: HeaderInfo) {
        if (info.cipher == "twofish") reject("cipher")
        if (info.cipher != "aes" && info.cipher != "chacha20") reject("cipher")
        val kdf = info.kdf
        if (kdf.name == "aes") {
            if (kdf.rounds != null && kdf.rounds > Limits.MAX_AES_ROUNDS) reject("kdf_limits")
            if (!positiveInteger(kdf.rounds)) damaged()
            return
        }
        if (kdf.name != "argon2d" && kdf.name != "argon2id") reject("kdf")
        if (kdf.argon2Version == null) damaged()
        if (kdf.argon2Version == 0x10L) reject("argon2_version")
        if (kdf.argon2Version != ARGON2_VERSION) reject("argon2_version")
        if (kdf.hasSecretKey) reject("kdf")
        if ((kdf.memoryBytes != null && kdf.memoryBytes > Limits.MAX_ARGON2_MEMORY_BYTES) ||
            (kdf.iterations != null && kdf.iterations > Limits.MAX_ARGON2_ITERATIONS)
        ) reject("kdf_limits")
        // Its own reason: lowering memory or time does not help here.
        if (kdf.parallelism != null && kdf.parallelism > Limits.MAX_ARGON2_PARALLELISM) reject("kdf_lanes")
        if (!positiveInteger(kdf.memoryBytes) || !positiveInteger(kdf.iterations) || !positiveInteger(kdf.parallelism)) {
            damaged()
        }
    }

    /** FSB's checkInternalHeader: the vault's own file is KDBX 4, AES-KDF at 1 to 1000 rounds, AES or ChaCha20. */
    private fun checkInternalHeader(info: HeaderInfo) {
        val kdf = info.kdf
        if (info.versionMajor != 4 || kdf.name != "aes" || !positiveInteger(kdf.rounds) ||
            (kdf.rounds ?: 0L) > INTERNAL_MAX_AES_ROUNDS || (info.cipher != "aes" && info.cipher != "chacha20")
        ) reject("unexpected_header")
    }
}
