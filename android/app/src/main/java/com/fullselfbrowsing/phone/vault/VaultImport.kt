package com.fullselfbrowsing.phone.vault

import android.content.Context
import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.cryptography.format.BaseCiphers
import app.keemobile.kotpass.cryptography.format.CipherProvider
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.header.KdfParameters
import app.keemobile.kotpass.database.modifiers.binaries
import app.keemobile.kotpass.database.modifiers.modifyBinaries
import app.keemobile.kotpass.database.modifiers.modifyContent
import app.keemobile.kotpass.models.BinaryData
import app.keemobile.kotpass.models.DatabaseContent
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.Group
import app.keemobile.kotpass.models.Meta
import app.keemobile.kotpass.models.TimeData
import app.keemobile.kotpass.models.XmlContext
import app.keemobile.kotpass.xml.DefaultXmlContentParser
import app.keemobile.kotpass.xml.XmlContentParser
import com.fullselfbrowsing.phone.act.AppCatalog
import com.fullselfbrowsing.phone.act.Launchable
import com.fullselfbrowsing.phone.shell.VaultCopy
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import okio.ByteString
import okio.ByteString.Companion.toByteString
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.net.URI
import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.GZIPInputStream
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec
import kotlin.math.ceil
import kotlin.math.min

// ---- Reading ------------------------------------------------------------------

private const val MIB = 1024L * 1024
private const val FIRST_READ = 64 * 1024

/**
 * The stack of the two threads that parse and write KeePass files, fsb-vault and fsb-vault-import. kotpass's XML
 * reader and writer, and the DOM builder and copy under them, recurse once per element; the stream guard caps the
 * nesting (StreamGuard.MAX_DEPTH), and this stack holds a file nested up to that cap with room to spare, where
 * Android's default of about 1 MiB might not.
 */
internal const val VAULT_THREAD_STACK_BYTES = 16L * MIB

/**
 * At most max bytes of stream, read in full; one byte more is VaultUnreadable(reason), "too_large" unless the caller
 * names another, with nothing returned.
 * Every buffer it grew through is zeroed, so a key file's bytes are left only in the array it returns, which the
 * caller zeroes. The UI reads a database with KdbxHeaderCheck.Limits.MAX_FILE_BYTES and a key file with
 * MAX_KEY_FILE_BYTES. The stream is not closed.
 */
internal fun readCapped(stream: InputStream, max: Long, reason: String = "too_large"): ByteArray {
    require(max >= 0 && max < Int.MAX_VALUE - 16) { "cap" }
    var buffer = ByteArray(min(max + 1, FIRST_READ.toLong()).toInt().coerceAtLeast(1))
    var size = 0
    try {
        while (true) {
            if (size == buffer.size) {
                if (size > max) break
                val grown = buffer.copyOf(min(max + 1, size.toLong() * 2).toInt())
                buffer.fill(0)
                buffer = grown
            }
            val read = stream.read(buffer, size, buffer.size - size)
            if (read < 0) break
            size += read
        }
        if (size > max) throw VaultUnreadable(reason)
        return buffer.copyOf(size)
    } finally {
        buffer.fill(0)
    }
}

// ---- The stream guard (4ct's IN-04) -------------------------------------------------

/**
 * What kotpass reads after the key derivation, held to limits: the inflated KDBX 4 payload to maxInflated bytes, and
 * the XML to maxXml bytes, with no DOCTYPE or ENTITY anywhere and no encoding but UTF-8. kotpass's XML reader is
 * not hardened (it resolves a DTD), and a KDBX 4 inner header names its attachments' lengths, so both are checked
 * before kotpass sees the bytes. onDecrypted runs once the cipher has decrypted the payload, which means the key
 * derivation is over: the import's stage moves from opening to reading there.
 */
internal class StreamGuard(
    val maxInflated: Long,
    val maxXml: Long,
    val onDecrypted: () -> Unit = {},
    /** The most groups, and the most entries outside a history, the XML may hold; more is TOO_MANY_ITEMS. */
    val maxItems: Int = Int.MAX_VALUE,
    /** The ciphers the guard wraps: kotpass's own, or a stand-in in tests. */
    private val base: List<CipherProvider> = BaseCiphers.entries,
) {
    /** kotpass's own parser, behind the checks. */
    fun parser(): XmlContentParser = Parser()

    /**
     * kotpass's ciphers, each counting what its payload inflates to when the header says KDBX 4 with GZip. The
     * header decides, not the gzip magic: a KDBX 3 payload starts with 32 random bytes that could match it. For
     * KDBX 3, each also checks that the payload starts with the header's StreamStartBytes, so a wrong key whose
     * padding happens to check out (about 1 in 256 under AES-CBC, every time under ChaCha20) is bad_key, not
     * corrupt, and the empty-password retry still runs.
     */
    fun ciphers(info: HeaderInfo): List<CipherProvider> {
        val inflate = info.versionMajor >= 4 && info.compressed
        val start = if (info.versionMajor < 4) info.streamStartBytes else null
        return base.map { Guarded(it, inflate, start) }
    }

    private inner class Parser : XmlContentParser {
        override fun unmarshalContent(xmlData: ByteArray, contextBlock: (Meta) -> XmlContext.Decode): DatabaseContent {
            if (xmlData.size > maxXml) throw VaultUnreadable(ImportRunner.CONTENT_TOO_LARGE)
            checkXml(xmlData, "corrupt", maxItems)
            return DefaultXmlContentParser.unmarshalContent(xmlData, contextBlock)
        }

        override fun unmarshalContent(source: InputStream, contextBlock: (Meta) -> XmlContext.Decode): DatabaseContent {
            val xml = readCapped(source, maxXml, ImportRunner.CONTENT_TOO_LARGE)
            try {
                return unmarshalContent(xml, contextBlock)
            } finally {
                // The XML holds every unprotected value of the file.
                xml.fill(0)
            }
        }

        override fun marshalContent(context: XmlContext.Encode, content: DatabaseContent, pretty: Boolean): String =
            DefaultXmlContentParser.marshalContent(context, content, pretty)
    }

    private inner class Guarded(
        private val delegate: CipherProvider,
        private val inflate: Boolean,
        private val start: ByteString?,
    ) : CipherProvider by delegate {
        override fun decrypt(key: ByteArray, iv: ByteArray, data: ByteArray): ByteArray {
            val plain = delegate.decrypt(key, iv, data)
            if (start != null && !startsWithBytes(plain, start)) {
                // Not this file's key: nothing was decrypted, and what came out is dropped.
                plain.fill(0)
                throw VaultUnreadable("bad_key")
            }
            onDecrypted()
            if (inflate) requireInflatedAtMost(plain, maxInflated)
            return plain
        }

        override fun toString(): String = "Guarded(${delegate.uuid})"
    }

    override fun toString(): String = "StreamGuard(maxInflated=$maxInflated, maxXml=$maxXml, maxItems=$maxItems)"

    companion object {
        private const val MAX_INFLATED = 128 * MIB
        private const val MAX_XML = 64 * MIB
        private const val MAX_DECLARATION = 1024
        private const val INFLATE_CHUNK = 64 * 1024
        private const val LT = '<'.code.toByte()
        private const val GT = '>'.code.toByte()
        private const val SLASH = '/'.code.toByte()
        private const val QUOTE = '"'.code.toByte()
        private const val APOSTROPHE = '\''.code.toByte()
        private val XML_SPACE = byteArrayOf(0x20, 0x09, 0x0D, 0x0A)

        /**
         * The deepest element nesting a file may have. A KeePass file nests about 9 elements below its deepest
         * group (KeePassFile, Root, the groups, Entry, History, Entry, AutoType, Association, Window), so this
         * leaves room for over 240 levels of groups.
         */
        const val MAX_DEPTH = 256
        private val ENCODING = Regex("encoding\\s*=\\s*[\"']([^\"']+)[\"']", RegexOption.IGNORE_CASE)

        /**
         * The first four bytes of an XML document in UTF-16, UTF-32 (UCS-4) or EBCDIC, with or without a byte-order
         * mark (the XML specification's Appendix F). A parser reads such a document in that encoding, where an
         * ASCII scan for DOCTYPE would see nothing, so each is refused.
         */
        private val WIDE_STARTS = listOf(
            byteArrayOf(0x00, 0x00, 0xFE.toByte(), 0xFF.toByte()),
            byteArrayOf(0x00, 0x00, 0xFF.toByte(), 0xFE.toByte()),
            byteArrayOf(0x00, 0x00, 0x00, 0x3C),
            byteArrayOf(0x3C, 0x00, 0x00, 0x00),
            byteArrayOf(0x00, 0x00, 0x3C, 0x00),
            byteArrayOf(0x00, 0x3C, 0x00, 0x00),
            byteArrayOf(0x00, 0x3C, 0x00, 0x3F),
            byteArrayOf(0x3C, 0x00, 0x3F, 0x00),
            byteArrayOf(0x4C, 0x6F, 0xA7.toByte(), 0x94.toByte()),
            // UTF-16's own marks, which also open UTF-32 LE (FF FE 00 00) and the unusual FE FF 00 00.
            byteArrayOf(0xFE.toByte(), 0xFF.toByte()),
            byteArrayOf(0xFF.toByte(), 0xFE.toByte()),
        )
        private val UTF8_BOM = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte())
        private val UTF16_BE = byteArrayOf(0xFE.toByte(), 0xFF.toByte())
        private val UTF16_LE = byteArrayOf(0xFF.toByte(), 0xFE.toByte())
        private val UTF32_MARKS = listOf(
            byteArrayOf(0x00, 0x00, 0xFE.toByte(), 0xFF.toByte()),
            byteArrayOf(0xFF.toByte(), 0xFE.toByte(), 0x00, 0x00),
        )
        private const val HEX = "0123456789abcdefABCDEF"

        /**
         * The caps the vault's own file is opened with: min(128 MiB, maxMemory / 4) inflated, min(64 MiB,
         * maxMemory / 8) XML, and no item cap, so a vault that opened before still opens.
         */
        fun standard(onDecrypted: () -> Unit = {}): StreamGuard = standard(Runtime.getRuntime().maxMemory(), onDecrypted)

        /** standard() for a heap of heap bytes. */
        fun standard(heap: Long, onDecrypted: () -> Unit = {}): StreamGuard =
            StreamGuard(min(MAX_INFLATED, heap / 4), min(MAX_XML, heap / 8), onDecrypted)

        /**
         * The caps a file from outside the phone is opened with, before any parser builds a tree from its XML:
         * min(128 MiB, maxMemory / 4) inflated; min(64 MiB, maxMemory / 32) XML, since the DOM, its copy and
         * kotpass's model together take many times the text; and at most Preview.MAX_PREVIEW_IDS groups or
         * entries, FSB's limit, counted in the XML instead of after the parse. Running out of heap anyway is still
         * caught, as a last resort.
         */
        fun forImport(onDecrypted: () -> Unit = {}): StreamGuard = forImport(Runtime.getRuntime().maxMemory(), onDecrypted)

        /** forImport() for a heap of heap bytes. */
        fun forImport(heap: Long, onDecrypted: () -> Unit = {}): StreamGuard =
            StreamGuard(min(MAX_INFLATED, heap / 4), min(MAX_XML, heap / 32), onDecrypted, Preview.MAX_PREVIEW_IDS)

        /**
         * Refuses, as VaultUnreadable("key_file"), a key file the phone will not read: one a parser would read as
         * XML in a text the scan cannot follow (UTF-32, UTF-16 starting with `<`, a wide start with no mark, or
         * EBCDIC), and an XML key file that names another encoding or nests too deep. Any other file is a key file,
         * as KeePass and FSB take any file: see keyFileMaterial.
         */
        fun scanKeyFile(bytes: ByteArray) {
            if (bytes.size == 32 || bytes.size == 64) return
            xmlKeyFile(bytes)
        }

        /**
         * What kotpass is handed for a key file, read as KeePass and FSB's kdbxweb read one: 32 bytes as they are; 64
         * bytes as they are when they are hex (kotpass decodes them), else their SHA-256, where kotpass would fail;
         * an XML key file that passed the scan as it is, for kotpass's reader; and anything else as its SHA-256,
         * which is what kotpass would make of it after its XML reader failed, but without handing it to that
         * reader. A file that looks like XML and carries a DTD is hashed too, never parsed, as KeePass hashes it
         * after refusing the DTD. A new array the caller zeroes; a refusal is scanKeyFile's.
         */
        fun keyFileMaterial(bytes: ByteArray): ByteArray = when {
            bytes.size == 32 -> bytes.copyOf()
            bytes.size == 64 -> if (bytes.all { it.toInt().toChar() in HEX }) bytes.copyOf() else sha256(bytes)
            xmlKeyFile(bytes) -> bytes.copyOf()
            else -> sha256(bytes)
        }

        /** True for a key file kotpass should parse as XML, false for one it should hash; refusals as scanKeyFile. */
        private fun xmlKeyFile(bytes: ByteArray): Boolean {
            if (UTF32_MARKS.any { startsWith(bytes, 0, it) }) throw VaultUnreadable("key_file")
            if (startsWith(bytes, 0, UTF16_BE) || startsWith(bytes, 0, UTF16_LE)) {
                // UTF-16 text that opens with markup is XML the scan cannot read; anything else stops a parser at
                // its first character, and is hashed.
                if (firstWideUnit(bytes, bigEndian = startsWith(bytes, 0, UTF16_BE)) == '<'.code) {
                    throw VaultUnreadable("key_file")
                }
                return false
            }
            if (WIDE_STARTS.any { startsWith(bytes, 0, it) }) throw VaultUnreadable("key_file")
            if (!looksLikeXml(bytes)) return false
            if (containsAscii(bytes, "<!DOCTYPE") || containsAscii(bytes, "<!ENTITY")) return false
            checkXml(bytes, "key_file")
            return true
        }

        /** The first UTF-16 unit after the mark that is not XML white space, or -1. */
        private fun firstWideUnit(bytes: ByteArray, bigEndian: Boolean): Int {
            var at = 2
            while (at + 1 < bytes.size) {
                val high = bytes[if (bigEndian) at else at + 1].toInt() and 0xFF
                val low = bytes[if (bigEndian) at + 1 else at].toInt() and 0xFF
                val unit = (high shl 8) or low
                if (unit != 0x20 && unit != 0x09 && unit != 0x0D && unit != 0x0A) return unit
                at += 2
            }
            return -1
        }

        private fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)

        /** Whether the first byte past an optional UTF-8 byte-order mark and XML white space is `<`. */
        private fun looksLikeXml(bytes: ByteArray): Boolean {
            var at = if (startsWith(bytes, 0, UTF8_BOM)) UTF8_BOM.size else 0
            while (at < bytes.size && bytes[at] in XML_SPACE) at += 1
            return at < bytes.size && bytes[at] == LT
        }

        /**
         * Refuses, as VaultUnreadable(reason): a document a parser would read as UTF-16, UTF-32 or EBCDIC; an XML
         * declaration (the text from `<?xml` up to the first `?>`) that names an encoding other than UTF-8;
         * `<!DOCTYPE` or `<!ENTITY` anywhere, in any case; and elements nested deeper than MAX_DEPTH. Only the
         * declaration is read for the encoding, so a value that mentions one, such as a note, is left alone. KeePass
         * escapes `<` inside values. More than maxItems Group elements, or Entry elements outside a History, is
         * VaultUnreadable(ImportRunner.TOO_MANY_ITEMS), as Preview.of would count them after the parse.
         */
        internal fun checkXml(bytes: ByteArray, reason: String, maxItems: Int = Int.MAX_VALUE) {
            if (WIDE_STARTS.any { startsWith(bytes, 0, it) }) throw VaultUnreadable(reason)
            val start = if (startsWith(bytes, 0, UTF8_BOM)) UTF8_BOM.size else 0
            if (asciiAt(bytes, start, "<?xml")) {
                val end = indexOfAscii(bytes, start, "?>", start + MAX_DECLARATION)
                if (end < 0) throw VaultUnreadable(reason)
                val declaration = String(bytes, start, end - start, Charsets.ISO_8859_1)
                val encoding = ENCODING.find(declaration)?.groupValues?.get(1)
                if (encoding != null && !encoding.equals("utf-8", ignoreCase = true)) throw VaultUnreadable(reason)
            }
            if (containsAscii(bytes, "<!DOCTYPE") || containsAscii(bytes, "<!ENTITY")) throw VaultUnreadable(reason)
            scanElements(bytes, reason, maxItems)
        }

        /**
         * The element nesting of bytes, refused past MAX_DEPTH as VaultUnreadable(reason) before any parser sees
         * them: kotpass's XML path (the DOM builder, the copy of its tree, and kotpass's own reader and writer)
         * recurses once per element, so a deep enough file would overflow the stack of the thread that reads it.
         * Comments, CDATA sections and processing instructions are skipped whole and quoted attribute values are
         * honoured, so neither can hide a tag, and an empty element (`<a/>`) opens nothing. Markup a parser would
         * refuse before it nests anything deeper (an unclosed tag or section, an end tag with no start, or another
         * `<!` declaration) is refused here too.
         */
        private fun scanElements(bytes: ByteArray, reason: String, maxItems: Int) {
            var depth = 0
            var groups = 0
            var entries = 0
            // The depth of the History element the scan is in, or -1: entries inside one are copies, not items.
            var history = -1
            var at = indexOfByte(bytes, LT, 0)
            while (at >= 0) {
                val next = when {
                    exactAt(bytes, at, "<!--") -> after(bytes, at + 4, "-->", reason)
                    exactAt(bytes, at, "<![CDATA[") -> after(bytes, at + 9, "]]>", reason)
                    exactAt(bytes, at, "<?") -> after(bytes, at + 2, "?>", reason)
                    exactAt(bytes, at, "<!") -> throw VaultUnreadable(reason)
                    exactAt(bytes, at, "</") -> {
                        depth -= 1
                        if (depth < 0) throw VaultUnreadable(reason)
                        if (depth < history) history = -1
                        after(bytes, at + 2, ">", reason)
                    }
                    else -> {
                        val close = tagEnd(bytes, at + 1)
                        if (close < 0) throw VaultUnreadable(reason)
                        if (nameAt(bytes, at + 1, "Group")) groups += 1
                        if (history < 0 && nameAt(bytes, at + 1, "Entry")) entries += 1
                        if (groups > maxItems || entries > maxItems) throw VaultUnreadable(ImportRunner.TOO_MANY_ITEMS)
                        if (bytes[close - 1] != SLASH) {
                            depth += 1
                            if (depth > MAX_DEPTH) throw VaultUnreadable(reason)
                            if (history < 0 && nameAt(bytes, at + 1, "History")) history = depth
                        }
                        close + 1
                    }
                }
                at = indexOfByte(bytes, LT, next)
            }
        }

        /** The index of the `>` that ends the start tag whose name begins at from, outside quoted values, or -1. */
        private fun tagEnd(bytes: ByteArray, from: Int): Int {
            var quote: Byte = 0
            for (i in from until bytes.size) {
                val byte = bytes[i]
                if (quote != 0.toByte()) {
                    if (byte == quote) quote = 0
                } else if (byte == QUOTE || byte == APOSTROPHE) {
                    quote = byte
                } else if (byte == GT) {
                    return i
                }
            }
            return -1
        }

        /** The index just past the first text at or after from, ASCII and exact; none is VaultUnreadable(reason). */
        private fun after(bytes: ByteArray, from: Int, text: String, reason: String): Int {
            for (i in from..bytes.size - text.length) {
                if (exactAt(bytes, i, text)) return i + text.length
            }
            throw VaultUnreadable(reason)
        }

        /** Whether bytes starts with prefix, compared in full whatever the first difference. */
        private fun startsWithBytes(bytes: ByteArray, prefix: ByteString): Boolean {
            if (bytes.size < prefix.size) return false
            var diff = 0
            for (i in 0 until prefix.size) diff = diff or (bytes[i].toInt() xor prefix[i].toInt())
            return diff == 0
        }

        /** Whether the element name at from is name exactly: name, then white space, `/` or `>`. */
        private fun nameAt(bytes: ByteArray, from: Int, name: String): Boolean {
            if (!exactAt(bytes, from, name)) return false
            val next = from + name.length
            return next < bytes.size && (bytes[next] in XML_SPACE || bytes[next] == SLASH || bytes[next] == GT)
        }

        private fun exactAt(bytes: ByteArray, at: Int, text: String): Boolean {
            if (at < 0 || bytes.size - at < text.length) return false
            for (i in text.indices) if (bytes[at + i] != text[i].code.toByte()) return false
            return true
        }

        private fun indexOfByte(bytes: ByteArray, byte: Byte, from: Int): Int {
            for (i in from until bytes.size) if (bytes[i] == byte) return i
            return -1
        }

        private fun startsWith(bytes: ByteArray, at: Int, prefix: ByteArray): Boolean {
            if (bytes.size - at < prefix.size) return false
            for (i in prefix.indices) if (bytes[at + i] != prefix[i]) return false
            return true
        }

        private fun upper(byte: Byte): Int {
            val value = byte.toInt() and 0xFF
            return if (value in 'a'.code..'z'.code) value - 32 else value
        }

        /** Whether text, ASCII, sits at bytes[at], letters in any case. */
        private fun asciiAt(bytes: ByteArray, at: Int, text: String): Boolean {
            if (at < 0 || bytes.size - at < text.length) return false
            for (i in text.indices) if (upper(bytes[at + i]) != text[i].uppercaseChar().code) return false
            return true
        }

        private fun indexOfAscii(bytes: ByteArray, from: Int, text: String, limit: Int): Int {
            val last = min(bytes.size - text.length, limit)
            for (i in from..last) if (asciiAt(bytes, i, text)) return i
            return -1
        }

        private fun containsAscii(bytes: ByteArray, text: String): Boolean {
            for (i in 0..bytes.size - text.length) {
                if (bytes[i] == '<'.code.toByte() && asciiAt(bytes, i, text)) return true
            }
            return false
        }

        /** Inflates plain, counting, and drops what it read: past max bytes it is CONTENT_TOO_LARGE. */
        private fun requireInflatedAtMost(plain: ByteArray, max: Long) {
            val chunk = ByteArray(INFLATE_CHUNK)
            try {
                GZIPInputStream(ByteArrayInputStream(plain)).use { inflated ->
                    var total = 0L
                    while (true) {
                        val read = inflated.read(chunk)
                        if (read < 0) break
                        total += read
                        if (total > max) throw VaultUnreadable(ImportRunner.CONTENT_TOO_LARGE)
                    }
                }
            } finally {
                chunk.fill(0)
            }
        }
    }
}

// ---- The key derivation's cost ------------------------------------------------------

/** Above this estimate the owner is asked before the key derivation runs (binding answer 2). Never a refusal. */
internal const val KDF_BUDGET_MS = 120_000L

/**
 * What the key derivation costs on this phone, measured once per process: one AES-KDF round (two AES block
 * updates, as kotpass's AesKdf runs them) in nanoseconds, and one MiB of one Argon2 pass in milliseconds.
 */
internal data class KdfSample(val aesPairNanos: Double, val argon2MsPerMiB: Double)

/**
 * The key derivation's time for info's KDF, from sample: AES-KDF is rounds times one round; Argon2 is memory in MiB
 * times iterations times one MiB, since kotpass runs the lanes one after another, so they do not divide the time.
 * retry doubles it: with a key file and no password the file is tried with no password and then with an empty one,
 * as FSB's openFile does, and each try runs the whole derivation.
 */
internal fun estimateMs(info: HeaderInfo, sample: KdfSample, retry: Boolean = false): Long {
    val kdf = info.kdf
    val once = when (kdf.name) {
        "aes" -> (kdf.rounds ?: 0L).toDouble() * sample.aesPairNanos / 1_000_000.0
        "argon2d", "argon2id" ->
            (kdf.memoryBytes ?: 0L).toDouble() / MIB * (kdf.iterations ?: 0L).toDouble() * sample.argon2MsPerMiB
        else -> 0.0
    }
    val total = if (retry) once * 2 else once
    return ceil(total).coerceIn(0.0, Long.MAX_VALUE.toDouble()).toLong()
}

private const val SAMPLE_AES_PAIRS = 100_000
private const val SAMPLE_ARGON2_MIB = 8L
private const val SAMPLE_RUNS = 2

/**
 * Times 100,000 AES-KDF rounds with the same JCA calls kotpass makes, and one encode of an empty database whose KDF
 * is Argon2d at 8 MiB and one iteration. Each is run twice and the faster run kept: the first pays for the code's
 * first compile, which a long key derivation pays once and then runs warm. Random keys only; nothing here is a
 * secret, and every array is zeroed.
 */
internal fun measureKdfSample(): KdfSample {
    val random = SecureRandom()
    val seed = ByteArray(32).also(random::nextBytes)
    val block = ByteArray(32).also(random::nextBytes)
    val aes = try {
        // ECB with no padding is what AES-KDF is; this only times it.
        val cipher = Cipher.getInstance("AES/ECB/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(seed, "AES"))
        (1..SAMPLE_RUNS).minOf {
            val start = System.nanoTime()
            repeat(SAMPLE_AES_PAIRS) {
                cipher.update(block, 0, 16, block, 0)
                cipher.update(block, 16, 16, block, 16)
            }
            (System.nanoTime() - start).toDouble() / SAMPLE_AES_PAIRS
        }
    } finally {
        seed.fill(0)
        block.fill(0)
    }
    val key = ByteArray(VaultFile.KEY_BYTES).also(random::nextBytes)
    val copies = KeyCopies()
    val argon2 = try {
        val empty = VaultFile.create(key, copies, random) as KeePassDatabase.Ver4x
        val salt = ByteArray(32).also(random::nextBytes)
        val sampled = empty.copy(
            header = empty.header.copy(
                kdfParameters = KdfParameters.Argon2(
                    variant = KdfParameters.Argon2.Variant.Argon2d,
                    salt = salt.toByteString(),
                    parallelism = 1U,
                    memory = (SAMPLE_ARGON2_MIB * MIB).toULong(),
                    iterations = 1UL,
                    version = 0x13U,
                    secretKey = null,
                    associatedData = null,
                ),
            ),
        )
        try {
            (1..SAMPLE_RUNS).minOf {
                val start = System.nanoTime()
                VaultFile.encode(sampled, random)
                (System.nanoTime() - start).toDouble() / 1_000_000.0 / SAMPLE_ARGON2_MIB
            }
        } finally {
            salt.fill(0)
        }
    } finally {
        copies.close()
        key.fill(0)
    }
    return KdfSample(aes, argon2)
}

// ---- The runner -------------------------------------------------------------------

/**
 * Where an import is. Checking: the header, the key file and the estimate. NeedsConsent: the estimate is over
 * KDF_BUDGET_MS and waits for proceed or cancel. Opening: the key derivation. Reading: the payload, after it.
 * Preview: ImportRunner.opened() holds the file. Failed: ImportRunner.failure says why.
 */
internal enum class ImportStage { Idle, Checking, NeedsConsent, Opening, Reading, Preview, Failed }

/** The opened file and its preview, held for the process until the import ends. toString holds counts only. */
internal class Opened(val source: KeePassDatabase, val preview: Preview, val lockGeneration: Int) {
    override fun toString(): String = "Opened($preview)"
}

/**
 * What the preview reads from the phone's own vault, without a fingerprint: the plaintext index, the denied groups,
 * the switches, and the launcher apps for app suggestions. toString holds counts only.
 */
internal data class OwnVault(
    val index: VaultIndex,
    val denied: Set<String>,
    val switches: VaultSwitches,
    val launchables: List<Launchable>,
    /** The root id each agent switch was last turned on for by an import (TurnOnOnce's marks), or "". */
    val loginsMark: String = "",
    val cardsMark: String = "",
) {
    override fun toString(): String =
        "OwnVault(entries=${index.entries.size}, groups=${index.groups.size}, denied=${denied.size}, apps=${launchables.size})"

    companion object {
        /** Blocking: prefs and the package manager. Call it off the main thread, as ImportRunner does. */
        fun load(context: Context): OwnVault {
            val prefs = VaultStore.prefs(context)
            fun mark(key: String) = runCatching { prefs.getString(key, null) }.getOrNull().orEmpty()
            return OwnVault(
                VaultStore.index(context),
                VaultStore.denied(context),
                VaultStore.switches(context),
                runCatching { AppCatalog().query(context.packageManager) }.getOrDefault(emptyList()),
                loginsMark = mark(TurnOnOnce.LOGINS_MARK),
                cardsMark = mark(TurnOnOnce.CARDS_MARK),
            )
        }
    }
}

/**
 * Opens a .kdbx file for import on one thread, fsb-vault-import, so two key derivations never hold memory at once
 * (binding answer 2; RESEARCH Q3). The order is fixed: the header check, which refuses a file over FSB's
 * IMPORT_LIMITS or the phone's memory cap before any timing sample or key derivation; the key file's scan; the
 * timing sample, once per process; the estimate, with the owner asked above KDF_BUDGET_MS; the guarded decode; the
 * preview.
 *
 * kotpass's key derivation cannot be stopped. cancel() moves the generation on and zeroes the file, the password
 * and the key file of the job waiting for consent and of the job on the thread, so whatever the running job finds
 * is dropped when it finishes, and the next job waits its turn on the thread. The opened file lives in a
 * process-level holder, not in the screen, and goes on cancel, failure, finish, or the moment the Vault tab locks:
 * VaultLock calls cancel() from every lock, a screen-off included, while the app's screens are stopped. A screen
 * that is recreated does not find it again: the import screen's session cancels the import whenever it leaves,
 * a configuration change included (the app's screens are portrait only, so that is rare).
 *
 * failure is a VaultUnreadable reason (too_large, not_kdbx, version, corrupt, cipher, kdf, kdf_limits, kdf_lanes,
 * argon2_version, bad_key, key_file), CONTENT_TOO_LARGE, TOO_MANY_ITEMS, or FAILED for anything else.
 */
internal object ImportRunner {
    /** FSB's tooManyItems: more than Preview.MAX_PREVIEW_IDS entries or groups. */
    const val TOO_MANY_ITEMS = "too_many_items"

    /** Anything the reasons above do not name: FSB's failed copy. */
    const val FAILED = "failed"

    /**
     * A file within the size limit whose contents are not: its payload inflates past the guard's cap, its XML is
     * over the XML cap, or reading it ran out of heap once it was decrypted. The phone's own copy, since FSB's
     * too_large names the 25 MB file limit.
     */
    const val CONTENT_TOO_LARGE = "content_too_large"

    private val executor = Executors.newSingleThreadExecutor { task ->
        Thread(null, task, "fsb-vault-import", VAULT_THREAD_STACK_BYTES).apply { isDaemon = true }
    }
    private val generation = AtomicInteger()
    private val lock = Any()
    private val mutableStage = MutableStateFlow(ImportStage.Idle)

    /** Set only by a job of the current generation, or by open, cancel and finish. */
    val stage: StateFlow<ImportStage> = mutableStage

    private val mutableBehind = MutableStateFlow(false)

    /**
     * True while the current job waits on the import thread behind an earlier one, such as a dropped import whose
     * key derivation still runs; false once the current job's turn comes, and on cancel.
     */
    val behind: StateFlow<Boolean> = mutableBehind

    /** Why the last import failed, while stage is Failed. */
    @Volatile var failure: String? = null
        private set

    /** The key derivation's estimate in milliseconds, while stage is NeedsConsent. */
    @Volatile var estimate: Long = 0L
        private set

    @Volatile private var held: Opened? = null
    private var pending: Job? = null

    /**
     * The jobs handed to the import thread and not yet over, queued or running: a cancel or a newer open zeroes what
     * they hold at once, not when a key derivation ahead of them ends. Under lock.
     */
    private val live = ArrayList<Job>()
    @Volatile private var sample: KdfSample? = null

    /** Tests only: where jobs run, what times the KDF, the guard to open with, and the lock's generation. */
    @Volatile internal var execute: (Runnable) -> Unit = { executor.execute(it) }
    @Volatile internal var sampler: () -> KdfSample = ::measureKdfSample
    @Volatile internal var guardOf: (() -> Unit) -> StreamGuard = { StreamGuard.forImport(it) }
    @Volatile internal var lockGeneration: () -> Int = { VaultLock.generation }

    init {
        // Every lock drops the import at once: the opened file, a job waiting for consent, and a running job's arrays.
        VaultLock.onLock(::cancel)
    }

    /** Tests only: forgets the measured sample, so the next open measures again. */
    internal fun forgetSample() {
        sample = null
    }

    /** One open: the bytes it owns and zeroes, and the generations it belongs to. */
    private class Job(
        val generation: Int,
        val lockGeneration: Int,
        val bytes: ByteArray,
        val password: CharArray,
        val keyFile: ByteArray?,
        val own: () -> OwnVault,
    ) {
        var info: HeaderInfo? = null

        fun wipe() {
            bytes.fill(0)
            password.fill('\u0000')
            keyFile?.fill(0)
        }

        override fun toString(): String = "Job($generation)"
    }

    /**
     * Opens bytes, a .kdbx file read with readCapped, with password and an optional key file. Takes all three:
     * each is zeroed once the open no longer needs it, whatever the outcome. own reads the phone's vault for the
     * preview, on the import thread. A later open, or cancel, drops this one.
     */
    fun open(bytes: ByteArray, password: CharArray, keyFile: ByteArray?, own: () -> OwnVault) {
        val job = synchronized(lock) {
            pending?.wipe()
            pending = null
            wipeLive()
            held = null
            failure = null
            estimate = 0L
            mutableStage.value = ImportStage.Checking
            Job(generation.incrementAndGet(), lockGeneration(), bytes, password, keyFile, own)
        }
        submit(job) { checkFirst(job) }
    }

    /** The owner chose Continue over the estimate: the key derivation runs. */
    fun proceed() {
        val job = synchronized(lock) {
            val waiting = pending ?: return
            pending = null
            if (!current(waiting)) {
                waiting.wipe()
                return
            }
            mutableStage.value = ImportStage.Opening
            waiting
        }
        submit(job) { openJob(job) }
    }

    /**
     * Drops the import, whatever its stage, and zeroes the arrays of the job waiting and of the job running. A key
     * derivation already running finishes and is then discarded.
     */
    fun cancel() {
        synchronized(lock) {
            generation.incrementAndGet()
            pending?.wipe()
            pending = null
            wipeLive()
            held = null
            failure = null
            estimate = 0L
            mutableBehind.value = false
            mutableStage.value = ImportStage.Idle
        }
    }

    /** The import is done: the opened file is dropped, as on cancel. */
    fun finish() = cancel()

    /**
     * The opened file and its preview, or null. Reads only: a lock drops the file through cancel() when it happens,
     * and a file from before a lock is never handed out, so this is safe to call during composition.
     */
    fun opened(): Opened? {
        val now = held ?: return null
        return if (now.lockGeneration == lockGeneration()) now else null
    }

    private fun submit(job: Job, work: () -> Unit) {
        synchronized(lock) {
            // An earlier job still on the thread, a dropped one finishing its key derivation, goes first.
            if (generation.get() == job.generation) mutableBehind.value = live.any { it !== job }
            live += job
        }
        try {
            execute(Runnable { runLive(job, work) })
        } catch (_: RejectedExecutionException) {
            synchronized(lock) { live.remove(job) }
            endWith(job, FAILED)
        }
    }

    /** work for job, which stays live until it ends; a job dropped before its turn is zeroed and does not run. */
    private fun runLive(job: Job, work: () -> Unit) {
        try {
            synchronized(lock) {
                if (generation.get() != job.generation) {
                    job.wipe()
                    return
                }
                mutableBehind.value = false
            }
            work()
        } finally {
            synchronized(lock) { live.remove(job) }
        }
    }

    /** Zeroes every live job's arrays. A running job then fails, or finds its generation gone; either way it is dropped. */
    private fun wipeLive() {
        for (job in live) job.wipe()
    }

    private fun current(job: Job): Boolean =
        generation.get() == job.generation && lockGeneration() == job.lockGeneration

    private fun post(job: Job, next: ImportStage) {
        synchronized(lock) {
            if (current(job)) mutableStage.value = next
        }
    }

    /** The job is over with reason, or dropped when it is no longer current. Its bytes are zeroed either way. */
    private fun endWith(job: Job, reason: String) {
        synchronized(lock) {
            job.wipe()
            if (generation.get() != job.generation) return
            held = null
            if (lockGeneration() != job.lockGeneration) {
                // The tab locked under the import: nothing to say, and nothing kept.
                failure = null
                mutableStage.value = ImportStage.Idle
                return
            }
            failure = reason
            mutableStage.value = ImportStage.Failed
        }
    }

    private fun sampleOnce(): KdfSample = sample ?: sampler().also { sample = it }

    private fun checkFirst(job: Job) {
        var waiting = false
        try {
            if (!current(job)) return
            // The header first: a refused file never reaches the timing sample or a key derivation.
            val info = when (val verdict = KdbxHeaderCheck.check(job.bytes, own = false)) {
                is KdbxHeaderCheck.Verdict.Refused -> return endWith(job, verdict.reason)
                is KdbxHeaderCheck.Verdict.Ok -> verdict.info
            }
            job.keyFile?.let { StreamGuard.scanKeyFile(it) }
            val cost = estimateMs(info, sampleOnce(), retry = job.keyFile != null && job.password.isEmpty())
            job.info = info
            if (cost > KDF_BUDGET_MS) {
                synchronized(lock) {
                    if (!current(job)) return
                    estimate = cost
                    pending = job
                    waiting = true
                    mutableStage.value = ImportStage.NeedsConsent
                }
                return
            }
            openJob(job)
        } catch (refused: VaultUnreadable) {
            endWith(job, refused.reason)
        } catch (_: OutOfMemoryError) {
            endWith(job, "kdf_limits")
        } catch (_: StackOverflowError) {
            // Nesting past what the stream guard lets through: the file's structure, not its size or key.
            endWith(job, "corrupt")
        } catch (_: Exception) {
            endWith(job, FAILED)
        } finally {
            if (!waiting) job.wipe()
        }
    }

    private fun openJob(job: Job) {
        val decrypted = AtomicBoolean(false)
        try {
            if (!current(job)) return endWith(job, FAILED)
            post(job, ImportStage.Opening)
            val guard = guardOf {
                decrypted.set(true)
                post(job, ImportStage.Reading)
            }
            val db = openWith(job, guard)
            job.wipe()
            if (!current(job)) return endWith(job, FAILED)
            val preview = Preview.of(db, job.own())
            synchronized(lock) {
                if (!current(job)) return endWith(job, FAILED)
                held = Opened(db, preview, job.lockGeneration)
                mutableStage.value = ImportStage.Preview
            }
        } catch (refused: VaultUnreadable) {
            endWith(job, refused.reason)
        } catch (_: OutOfMemoryError) {
            // Before the payload was decrypted, the key derivation ran out of heap; after it, the file's content did.
            endWith(job, if (decrypted.get()) CONTENT_TOO_LARGE else "kdf_limits")
        } catch (_: StackOverflowError) {
            endWith(job, "corrupt")
        } catch (_: Exception) {
            endWith(job, FAILED)
        } finally {
            job.wipe()
        }
    }

    /**
     * The file under the job's credentials, as FSB's openFile tries them: with a key file and no password, the key
     * file alone and then with an empty password, since KeePass tells the two apart. Each try gets its own copy of
     * the key file as kotpass is to read it (StreamGuard.keyFileMaterial), because kotpass keeps and masks a
     * 32-byte key in place, and each copy is zeroed after it.
     */
    private fun openWith(job: Job, guard: StreamGuard): KeePassDatabase {
        val key = job.keyFile
        if (key != null && job.password.isEmpty()) {
            try {
                return withKey(key) { material -> VaultFile.decodeGuarded(job.bytes, credentials { Credentials.from(material) }, guard) }
            } catch (refused: VaultUnreadable) {
                if (refused.reason != "bad_key") throw refused
            }
        }
        return withPassword(job.password) { typed ->
            if (key == null) {
                VaultFile.decodeGuarded(job.bytes, Credentials.from(typed), guard)
            } else {
                withKey(key) { material -> VaultFile.decodeGuarded(job.bytes, credentials { Credentials.from(typed, material) }, guard) }
            }
        }
    }

    /** A key file kotpass cannot read (a broken or too deeply nested XML key file) is FSB's badKeyFile. */
    private fun credentials(make: () -> Credentials): Credentials = try {
        make()
    } catch (_: Exception) {
        throw VaultUnreadable("key_file")
    } catch (_: StackOverflowError) {
        throw VaultUnreadable("key_file")
    }

    /** block with the key file as kotpass is to read it (StreamGuard.keyFileMaterial), a new array zeroed after. */
    private fun <T> withKey(key: ByteArray, block: (ByteArray) -> T): T {
        val material = StreamGuard.keyFileMaterial(key)
        try {
            return block(material)
        } finally {
            material.fill(0)
        }
    }

    /**
     * The password as kotpass takes it: its UTF-8 bytes, masked in place by EncryptedValue, which keeps that very
     * array, and zeroed when block returns. A lone surrogate becomes U+FFFD, as a browser's TextEncoder writes it.
     * The encoder writes into one buffer sized for the worst case, 3 bytes per char (a pair of surrogates takes 4
     * bytes for 2 chars), so it never grows and leaves a copy behind; that buffer is zeroed once its bytes are
     * copied out.
     */
    private fun <T> withPassword(password: CharArray, block: (EncryptedValue) -> T): T {
        val encoder = Charsets.UTF_8.newEncoder()
            .onMalformedInput(CodingErrorAction.REPLACE)
            .onUnmappableCharacter(CodingErrorAction.REPLACE)
            .replaceWith(byteArrayOf(0xEF.toByte(), 0xBF.toByte(), 0xBD.toByte()))
        val out = ByteBuffer.allocate(password.size * 3)
        val bytes = try {
            val encoded = encoder.encode(CharBuffer.wrap(password), out, true)
            val flushed = encoder.flush(out)
            check(!encoded.isOverflow && !flushed.isOverflow) { "password buffer" }
            out.array().copyOf(out.position())
        } finally {
            out.array().fill(0)
        }
        try {
            return block(EncryptedValue.fromBinary(bytes))
        } finally {
            bytes.fill(0)
        }
    }
}

// ---- The preview ------------------------------------------------------------------

/** Logins and cards agents may use: outside the root, and (for the own vault) directly in its root. */
internal data class Usable(val logins: Int, val cards: Int, val rootLogins: Int = 0, val rootCards: Int = 0)

/**
 * One group of the file for the preview's tick tree. logins and cards count those agents could use directly in it
 * (not hidden, not in the Recycle Bin); group.entries counts every entry directly in it. toString holds counts only.
 */
internal data class GroupCount(val group: IndexGroup, val logins: Int, val cards: Int) {
    override fun toString(): String = "GroupCount(entries=${group.entries}, logins=$logins, cards=$cards)"
}

/**
 * Which agent switches an import could turn on (FSB's settingsToTurnOn): off now, never turned on by an import for
 * this vault, and with no agent-visible entry of that kind in the vault already. For the preview's line only; the
 * import's own run decides, from what it reads then (TurnOnOnce).
 */
internal data class TurnsOn(val logins: Boolean, val cards: Boolean)

/** A launcher app offered for a login or card with no app. It starts unticked; only ticked ones are applied. */
internal data class AppSuggestion(val id: String, val kind: VaultKind, val title: String, val app: String, val label: String) {
    override fun toString(): String = "AppSuggestion(kind=$kind)"
}

/** Merge keeps the vault and brings the file in; Replace empties the vault file first (binding answer 1). */
internal enum class ImportMode { Merge, Replace }

/**
 * What an import would bring, for its preview: FSB's summarize counts (a Recycle Bin entry counts only there),
 * what the vault already holds (FSB's importPreview and usableHeld), the file's groups with what agents could use
 * in each, and app suggestions. Built without the vault's key: the own side comes from the plaintext index. Ids
 * of groups are FSB's hexId. toString holds counts only.
 */
internal data class Preview(
    val logins: Int,
    val cards: Int,
    val other: Int,
    /** KeePassXC's BrowserHideEntry. */
    val hidden: Int,
    /** Logins and cards that name no app; on the phone an entry without one is never offered to an agent. */
    val noApp: Int,
    val recycleBin: Int,
    val total: Int,
    /** File entries, outside its Recycle Bin, that the vault's index already lists. */
    val existing: Int,
    val vaultEmpty: Boolean,
    /** The file's groups, root first, each before its subgroups, the Recycle Bin left out. */
    val groups: List<GroupCount>,
    val fileRootId: String,
    /** The vault's root, or "" when the phone has no vault file yet (or an index that cannot say). */
    val ownRootId: String,
    /** Entries directly in the vault's root and not in the file; in a merge the file's root row covers them too. */
    val ownRootEntries: Int,
    /** The vault's logins and cards agents may use now, those also in the file left out (they count there). */
    val ownUsable: Usable,
    /** The shown group ids (the file's) that the vault denies now, the file's root read from the vault's root. */
    val ownDenied: Set<String>,
    val turnsOnPossible: TurnsOn,
    val suggestions: List<AppSuggestion>,
) {
    override fun toString(): String =
        "Preview(logins=$logins, cards=$cards, other=$other, hidden=$hidden, noApp=$noApp, recycleBin=$recycleBin, " +
            "total=$total, existing=$existing, vaultEmpty=$vaultEmpty, groups=${groups.size}, " +
            "ownRootEntries=$ownRootEntries, ownUsable=$ownUsable, ownDenied=${ownDenied.size}, " +
            "suggestions=${suggestions.size})"

    companion object {
        /** FSB's MAX_PREVIEW_IDS (`extension/vault/vault-service.js:255` at 83b9b3ba). */
        const val MAX_PREVIEW_IDS = 200_000

        /**
         * The preview of source against the phone's vault. More than MAX_PREVIEW_IDS entries or groups is
         * VaultUnreadable(ImportRunner.TOO_MANY_ITEMS). allowed is the save rule for app suggestions.
         */
        fun of(source: KeePassDatabase, own: OwnVault, allowed: (String) -> Boolean = VaultEntryRules::appAllowed): Preview {
            if (sizeOf(source.content.group).let { it.first > MAX_PREVIEW_IDS || it.second > MAX_PREVIEW_IDS }) {
                throw VaultUnreadable(ImportRunner.TOO_MANY_ITEMS)
            }
            val views = VaultModel.viewsOf(source)
            val tree = VaultIndex.groupsOf(source)
            var logins = 0
            var cards = 0
            var other = 0
            var hidden = 0
            var noApp = 0
            var recycleBin = 0
            val perGroup = HashMap<String, IntArray>()
            for (view in views) {
                if (view.inRecycleBin) {
                    recycleBin += 1
                    continue
                }
                if (VaultModel.isHiddenFromAgents(view.customData)) hidden += 1
                val kind = VaultModel.classify(view.fields, view.customData)
                when (kind) {
                    VaultKind.Login -> logins += 1
                    VaultKind.Card -> cards += 1
                    null -> other += 1
                }
                if (kind == null) continue
                // The Lock screen PIN entry (quick task 261216-tr0) is never an agent's login, whatever its hide flag or
                // apps say, and needs no app: it counts toward neither (review 2B WR-06).
                if (DevicePinEntry.isMarked(view.customData)) continue
                if (VaultModel.appsOf(view.fields).isEmpty()) noApp += 1
                if (VaultModel.isAgentVisible(view)) {
                    val row = perGroup.getOrPut(view.groupId) { IntArray(2) }
                    row[if (kind == VaultKind.Login) 0 else 1] += 1
                }
            }
            val inFile = views.filterNot { it.inRecycleBin }.mapTo(HashSet()) { it.id }
            val fileRootId = VaultModel.hexId(source.content.group.uuid)
            val ownRootId = ownRootOf(own.index)
            val rename = { id: String -> if (ownRootId.isNotEmpty() && id == fileRootId) ownRootId else id }
            val groups = tree.filterNot { it.binned }.map { group ->
                val row = perGroup[group.id]
                GroupCount(group, row?.get(0) ?: 0, row?.get(1) ?: 0)
            }
            return Preview(
                logins = logins,
                cards = cards,
                other = other,
                hidden = hidden,
                noApp = noApp,
                recycleBin = recycleBin,
                total = views.size,
                existing = own.index.entries.count { it.id in inFile },
                vaultEmpty = own.index.entries.isEmpty() && own.index.total == 0,
                groups = groups,
                fileRootId = fileRootId,
                ownRootId = ownRootId,
                ownRootEntries = ownRootEntries(own.index, ownRootId, inFile),
                ownUsable = usableHeld(own.index, own.denied, ownRootId, inFile),
                ownDenied = groups.map { it.group.id }.filterTo(LinkedHashSet()) { rename(it) in own.denied },
                turnsOnPossible = turnsOnPossible(own, ownRootId),
                suggestions = suggestApps(views, own.launchables, allowed),
            )
        }

        /** FSB's settingsToTurnOn over the vault as the preview sees it; TurnOnOnce.writes decides for real. */
        private fun turnsOnPossible(own: OwnVault, ownRootId: String): TurnsOn {
            fun possible(on: Boolean, mark: String, kind: VaultKind): Boolean =
                !on && (ownRootId.isEmpty() || mark != ownRootId) &&
                    own.index.entries.none { it.kind == kind && !it.hidden }
            return TurnsOn(
                logins = possible(own.switches.agentLogins, own.loginsMark, VaultKind.Login),
                cards = possible(own.switches.agentCards, own.cardsMark, VaultKind.Card),
            )
        }

        /** Entries and groups in the tree, root included, without building views. */
        private fun sizeOf(root: Group): Pair<Int, Int> {
            var entries = 0
            var groups = 0
            val stack = ArrayDeque(listOf(root))
            while (stack.isNotEmpty()) {
                val group = stack.removeLast()
                groups += 1
                entries += group.entries.size
                if (entries > MAX_PREVIEW_IDS || groups > MAX_PREVIEW_IDS) break
                stack.addAll(group.groups)
            }
            return entries to groups
        }

        /** The vault's root group id: the index's root, or the first id of any entry's chain; "" when neither says. */
        private fun ownRootOf(index: VaultIndex): String =
            index.groups.firstOrNull { it.parentId == null }?.id
                ?: index.entries.firstOrNull()?.groupIds?.firstOrNull()
                ?: ""

        private fun ownRootEntries(index: VaultIndex, rootId: String, inFile: Set<String>): Int {
            if (rootId.isEmpty()) return 0
            val listed = index.entries.filter { it.groupId == rootId }
            val root = index.groups.firstOrNull { it.id == rootId }
                ?: return listed.count { it.id !in inFile }
            // The group's count holds every entry in it; the index lists only logins and cards.
            return (root.entries - listed.count { it.id in inFile }).coerceAtLeast(0)
        }

        /** FSB's usableHeld over the index: the root counted apart, whatever its own setting. */
        private fun usableHeld(index: VaultIndex, denied: Set<String>, rootId: String, inFile: Set<String>): Usable {
            var logins = 0
            var cards = 0
            var rootLogins = 0
            var rootCards = 0
            for (entry in index.entries) {
                if (entry.hidden || entry.id in inFile) continue
                val login = entry.kind == VaultKind.Login
                if (rootId.isNotEmpty() && entry.groupId == rootId) {
                    if (login) rootLogins += 1 else rootCards += 1
                } else if (!VaultModel.inDeniedGroup(entry.groupIds, denied)) {
                    if (login) logins += 1 else cards += 1
                }
            }
            return Usable(logins, cards, rootLogins, rootCards)
        }
    }
}

/**
 * The logins and cards agents could use after the import, with the file's groups ticked as on (an id it does not
 * name is ticked; the root follows its own tick only, as GroupTicks.allowed reads it). Merge adds what the vault
 * holds now, and its root's entries when the file's root row is ticked. Replace counts the file only, since it
 * deletes the vault's entries, so a switch is never turned on for entries Replace removes.
 */
internal fun usableAfter(preview: Preview, mode: ImportMode, on: Map<String, Boolean>): Usable {
    val groups = preview.groups.map { it.group }
    var logins = 0
    var cards = 0
    for (row in preview.groups) {
        if (!GroupTicks.allowed(groups, on, row.group.id)) continue
        logins += row.logins
        cards += row.cards
    }
    if (mode == ImportMode.Merge) {
        logins += preview.ownUsable.logins
        cards += preview.ownUsable.cards
        if (GroupTicks.allowed(groups, on, preview.fileRootId)) {
            logins += preview.ownUsable.rootLogins
            cards += preview.ownUsable.rootCards
        }
    }
    return Usable(logins, cards)
}

/**
 * The denied set after an import, pure. The file's root id is first renamed to the vault's root in shown and
 * unticked, in both modes, as FSB's importVault renames it on write (`vault-service.js:2240`): neither Merge nor
 * Replace keeps the file's root, so a choice stored under its id would never apply. ownRootId "" (no vault file
 * yet) leaves the id as it is; VaultOps renames it to the root the import actually writes. Merge: every shown
 * group follows its tick and the rest keep their setting. Replace: exactly the unticked groups.
 */
internal fun deniedAfter(
    mode: ImportMode,
    current: Set<String>,
    shown: Set<String>,
    unticked: Set<String>,
    fileRootId: String,
    ownRootId: String,
): Set<String> {
    val rename = { id: String -> if (ownRootId.isNotEmpty() && id == fileRootId) ownRootId else id }
    val shownHere = shown.mapTo(LinkedHashSet(), rename)
    val untickedHere = unticked.mapTo(LinkedHashSet(), rename)
    return when (mode) {
        ImportMode.Merge -> (current - shownHere) + untickedHere
        ImportMode.Replace -> untickedHere
    }
}

/**
 * The preview's choices, stored by the import's own run (VaultSequence): denied is the whole denied set after the
 * import (deniedAfter). turnOn is null from the preview; the import's op fills it in from the file it wrote
 * (TurnOnOnce.of), so no switch is set from a snapshot the preview took. stored is the denied set as the preview
 * read it, for refusal only.
 */
internal data class ImportChoices(
    val denied: Set<String>,
    val turnOn: TurnOnOnce? = null,
    val stored: Set<String> = emptySet(),
) {
    /**
     * FSB's group-choices limit (`groupChoicesOf`), checked before anything runs: null when the choices fit, or
     * FSB's tooManyGroupsOff when more than VaultStore.MAX_DENIED groups would be off. The run first stores the
     * stricter union of the stored set and the new one, so that union is what must fit; one that does not is the
     * groups sentence here, not a failure of the run.
     */
    fun refusal(): String? = if ((stored + denied).size > VaultStore.MAX_DENIED) VaultCopy.TOO_MANY_GROUPS_OFF else null

    override fun toString(): String = "ImportChoices(denied=${denied.size}, stored=${stored.size}, turnOn=$turnOn)"
}

/**
 * FSB's turnOnOnce for one import (`settingsToTurnOn` and `turnOnOnce` in `extension/vault/vault-service.js` at
 * 83b9b3ba). For each kind the import leaves agents able to use, the vault's agent switch is turned on only when no
 * import turned it on for this vault before, and the vault is marked either way, even when the switch is on
 * already: an off the owner sets later sticks, and later imports leave it alone. root is the 32-hex id of the root
 * the import wrote, which is the vault's identity across imports (Replace keeps it). A kind the vault held
 * agent-visible entries of before the import counts as turned on before, as FSB marks a kind on the save that left
 * usable entries of it; that reading ignores the vault's group choices, so it errs toward leaving a switch off.
 * The marks live in the vault's prefs, read by writes in the same run that stores the import's choices. toString
 * names no id.
 */
internal data class TurnOnOnce(
    val root: String,
    val logins: Boolean,
    val cards: Boolean,
    val heldLogins: Boolean = false,
    val heldCards: Boolean = false,
) {
    /**
     * The prefs this import writes, given the marks stored now: each kind's mark set to root, a String, and the
     * kind's switch set to true, where that kind was never marked for root. Empty when nothing changes. Pure.
     */
    fun writes(stored: (String) -> String?): Map<String, Any> {
        val out = LinkedHashMap<String, Any>()
        if (logins && stored(LOGINS_MARK) != root) {
            out[LOGINS_MARK] = root
            if (!heldLogins) out[VaultIndex.AGENT_LOGINS] = true
        }
        if (cards && stored(CARDS_MARK) != root) {
            out[CARDS_MARK] = root
            if (!heldCards) out[VaultIndex.AGENT_CARDS] = true
        }
        return out
    }

    override fun toString(): String = "TurnOnOnce(logins=$logins, cards=$cards, heldLogins=$heldLogins, heldCards=$heldCards)"

    companion object {
        /** The root id of the vault the agent logins switch was turned on, or marked, for by an import. */
        const val LOGINS_MARK = "vault.agent.logins.auto"

        /** The same for the agent cards switch. */
        const val CARDS_MARK = "vault.agent.cards.auto"

        /**
         * The import's turnOn: the kinds agents could use in merged, outside a group in denied (the denied set
         * after the import, in merged's ids), and the kinds own, the vault before the import, already held
         * agent-visible. null when merged leaves agents nothing to use.
         */
        fun of(own: KeePassDatabase, merged: KeePassDatabase, denied: Set<String>): TurnOnOnce? {
            val after = kinds(merged) { !VaultModel.inDeniedGroup(it.groupIds, denied) }
            if (!after.first && !after.second) return null
            val before = kinds(own) { true }
            return TurnOnOnce(VaultModel.hexId(merged.content.group.uuid), after.first, after.second, before.first, before.second)
        }

        /**
         * Whether db holds an agent-visible login, and a card, that counts. The Lock screen PIN entry never does, so it
         * never turns an agent switch on (quick task 261216-tr0, review 2B WR-06).
         */
        private fun kinds(db: KeePassDatabase, counts: (EntryView) -> Boolean): Pair<Boolean, Boolean> {
            var logins = false
            var cards = false
            for (view in VaultModel.viewsOf(db)) {
                if (!VaultModel.isAgentVisible(view) || DevicePinEntry.isMarked(view.customData) || !counts(view)) continue
                when (VaultModel.classify(view.fields, view.customData)) {
                    VaultKind.Login -> logins = true
                    VaultKind.Card -> cards = true
                    null -> Unit
                }
                if (logins && cards) break
            }
            return logins to cards
        }
    }
}

// ---- App suggestions --------------------------------------------------------------

private const val MIN_HOST_LABEL = 3
private val SECOND_LEVEL = setOf("co", "com", "net", "org", "gov", "edu", "ac", "or", "ne", "go")

/**
 * A launcher app for each login or card, outside the Recycle Bin, that names no app: the one app whose label equals
 * the entry's title, ignoring case, or else the one app whose package contains the registrable label of the
 * entry's first web address (netflix.com and com.netflix.mediaclient). Only apps allowed passes (the save rule,
 * VaultEntryRules.appAllowed) are offered, and an entry two apps match equally gets none. Each starts unticked. The
 * Lock screen PIN entry never gets one (quick task 261216-tr0, review 2B WR-06).
 */
internal fun suggestApps(
    entries: List<EntryView>,
    launchables: List<Launchable>,
    allowed: (String) -> Boolean = VaultEntryRules::appAllowed,
): List<AppSuggestion> {
    val apps = launchables.filter { allowed(it.packageName) }.distinctBy { it.packageName }
    if (apps.isEmpty()) return emptyList()
    val out = ArrayList<AppSuggestion>()
    for (view in entries) {
        if (view.inRecycleBin || DevicePinEntry.isMarked(view.customData)) continue
        val kind = VaultModel.classify(view.fields, view.customData) ?: continue
        if (VaultModel.appsOf(view.fields).isNotEmpty()) continue
        val title = VaultModel.fieldText(view.fields, VaultModel.Fields.TITLE)
        val byLabel = if (title.isEmpty()) null else apps.filter { it.label.trim().equals(title, ignoreCase = true) }.singleOrNull()
        val pick = byLabel ?: hostLabel(view.fields)?.let { label ->
            apps.filter { it.packageName.lowercase().contains(label) }.singleOrNull()
        } ?: continue
        out += AppSuggestion(view.id, kind, title, pick.packageName, pick.label)
    }
    return out
}

/** The registrable label of the entry's first web address ("netflix" for www.netflix.co.uk), or null. */
private fun hostLabel(fields: Map<String, String>): String? {
    for (url in VaultModel.siteUrls(fields)) {
        if (url.startsWith(VaultModel.ANDROID_APP_SCHEME, ignoreCase = true)) continue
        val host = hostOf(url) ?: continue
        val labels = host.trimEnd('.').split('.').filter { it.isNotEmpty() }
        if (labels.size < 2 || labels.all { label -> label.all(Char::isDigit) }) continue
        val last = labels[labels.size - 1]
        val second = labels[labels.size - 2]
        val label = if (labels.size >= 3 && last.length == 2 && second in SECOND_LEVEL) labels[labels.size - 3] else second
        return label.lowercase().takeIf { it.length >= MIN_HOST_LABEL }
    }
    return null
}

private fun hostOf(url: String): String? {
    val text = url.trim()
    val withScheme = if (text.contains("://")) text else "https://$text"
    return runCatching { URI(withScheme).host }.getOrNull()?.lowercase()?.takeIf { it.isNotEmpty() && ':' !in it }
}

// ---- Merge and Replace ------------------------------------------------------------

/**
 * What a merge did, in FSB's mergeInto shape, plus mapped: entries given the app the owner ticked. total counts the
 * file's entries outside its Recycle Bin; skippedRecycleBin those inside it. changedVault is false when the import
 * left the vault exactly as it was, so its run wrote nothing, counted no change and arms no backup nudge. toString
 * holds counts only.
 */
internal data class ImportStats(
    val added: Int,
    val updated: Int,
    val unchanged: Int,
    val moved: Int = 0,
    val inRecycleBin: Int = 0,
    val skippedRecycleBin: Int = 0,
    val groupsAdded: Int = 0,
    val total: Int = 0,
    val mapped: Int = 0,
    val changedVault: Boolean = true,
)

/**
 * A port of FSB's mergeInto (`extension/vault/kdbx-engine.js:1183` at 83b9b3ba) over kotpass's immutable models, in
 * two passes: the target is indexed into a mutable tree and the file is walked into it, then the tree is rebuilt.
 * UUIDs are kept. The file's root goes into the target's root. An entry the target holds is merged where it is: the
 * newer copy by modification time wins and the older goes into its history unless a copy with that time is there,
 * trimmed to the target's HistoryMaxItems (a new entry keeps all of its own). An entry the file moved more recently
 * follows it (locationChanged). A newer group of the file gives its data to the target's, except the root. The
 * file's deletion records are ignored and its Recycle Bin is skipped. Custom icons and database custom data the
 * target lacks are added, FSB_* data excepted, and every attachment an entry refers to joins the target's pool.
 * kotpass's entry and group modifiers that reset times or overwrite the deletion records are not used.
 */
internal object ImportMerge {
    private const val FSB_PREFIX = "FSB_"

    /** One group of the target while the merge runs: its own data, and its subgroups and entries in order. */
    private class Node(var group: Group, val parent: Node?) {
        val children = ArrayList<Node>()
        val entries = ArrayList<Entry>()
        override fun toString(): String = "Node"
    }

    private fun bare(group: Group): Group = group.copy(groups = emptyList(), entries = emptyList())

    private fun seconds(time: java.time.Instant?): Long = time?.epochSecond?.let { it * 1000L } ?: 0L

    private fun modTime(entry: Entry): Long = VaultModel.modifiedOf(entry)

    private fun modTime(group: Group): Long = seconds(group.times?.lastModificationTime)

    private fun locationTime(entry: Entry): Long = seconds(entry.times?.locationChanged)

    /**
     * The vault's own database with its content emptied for Replace: its root with the root's own data kept (UUID,
     * name, times and the rest) and no entries or groups, no attachments or deletion records, and its meta, header
     * and key as they were. Keeping the root's data means Replace with what the vault already holds changes nothing.
     * A Recycle Bin the meta names goes with the groups, so the meta names none after it (the merge skips the file's
     * bin), and the time it changed is now.
     */
    fun emptied(own: KeePassDatabase, now: java.time.Instant = java.time.Instant.now()): KeePassDatabase {
        val root = own.content.group
        return own.modifyContent {
            val bin = meta.recycleBinUuid
            copy(
                group = bare(root),
                deletedObjects = emptyList(),
                meta = if (bin == null) meta else meta.copy(recycleBinUuid = null, recycleBinChanged = now),
            )
        }.modifyBinaries { emptyMap() }
    }

    /**
     * Whether merged, an import's result, holds exactly what the vault own holds: the same meta, deletion records
     * and attachments (a pool keyed by content hash), and the same tree, group for group and entry for entry in
     * order. A field is compared by its kind (protected or not) and its text, since a protected value read from
     * another file carries its own mask; everything else about an entry, its history included, must be equal. A
     * merge keeps the vault's own objects where nothing changed, so that case is cheap.
     */
    fun unchanged(own: KeePassDatabase, merged: KeePassDatabase): Boolean {
        if (merged.binaries.keys != own.binaries.keys) return false
        val a = own.content
        val b = merged.content
        if (a.meta != b.meta || a.deletedObjects != b.deletedObjects) return false
        val stack = ArrayDeque(listOf(a.group to b.group))
        while (stack.isNotEmpty()) {
            val (x, y) = stack.removeLast()
            if (x === y) continue
            if (bare(x) != bare(y) || x.entries.size != y.entries.size || x.groups.size != y.groups.size) return false
            for (i in x.entries.indices) if (!sameEntry(x.entries[i], y.entries[i])) return false
            for (i in x.groups.indices) stack.addLast(x.groups[i] to y.groups[i])
        }
        return true
    }

    /** One entry against another, as unchanged compares them. A history copy holds no history, so this is shallow. */
    private fun sameEntry(x: Entry, y: Entry): Boolean {
        if (x === y) return true
        if (x.copy(fields = y.fields, history = y.history) != y || x.history.size != y.history.size) return false
        if (x.fields != y.fields) {
            if (x.fields.keys != y.fields.keys) return false
            for ((key, value) in x.fields) {
                val other = y.fields[key] ?: return false
                if (value.javaClass != other.javaClass || value.content != other.content) return false
            }
        }
        return x.history.indices.all { sameEntry(x.history[it], y.history[it]) }
    }

    /**
     * source merged into target, then appMap (entry id to package) applied to the entries that name no app yet and
     * sit outside the target's Recycle Bin, through VaultModel's writers. A package allowed refuses is skipped.
     */
    fun merge(
        target: KeePassDatabase,
        source: KeePassDatabase,
        appMap: Map<String, String> = emptyMap(),
        allowed: (String) -> Boolean = VaultEntryRules::appAllowed,
    ): Pair<KeePassDatabase, ImportStats> {
        val groups = HashMap<UUID, Node>()
        val entryAt = HashMap<UUID, Node>()
        val root = mirror(target.content.group, groups, entryAt)
        val targetBin = VaultModel.recycleBinOf(target)
        val sourceBin = VaultModel.recycleBinOf(source)
        val max = target.content.meta.historyMaxItems
        var added = 0
        var updated = 0
        var unchanged = 0
        var moved = 0
        var inRecycleBin = 0
        var skipped = 0
        var groupsAdded = 0
        var total = 0

        fun inTargetBin(node: Node): Boolean {
            if (targetBin == null) return false
            var at: Node? = node
            while (at != null) {
                if (at.group.uuid == targetBin) return true
                at = at.parent
            }
            return false
        }

        // FSB's visit, depth first in the same order, without recursion: a group is matched or made when it is
        // reached, then its entries, then its subgroups one after another.
        val stack = ArrayDeque<Pair<Group, Node?>>()
        stack.addLast(source.content.group to null)
        while (stack.isNotEmpty()) {
            val (from, parent) = stack.removeLast()
            val into = if (parent == null) {
                root
            } else {
                val found = groups[from.uuid]
                when {
                    found == null -> Node(bare(from), parent).also {
                        parent.children += it
                        groups[from.uuid] = it
                        groupsAdded += 1
                    }
                    found !== root && modTime(from) > modTime(found.group) -> found.also {
                        it.group = bare(from).copy(uuid = it.group.uuid)
                    }
                    else -> found
                }
            }
            for (entry in from.entries) {
                total += 1
                var node = entryAt[entry.uuid]
                if (node != null) {
                    var index = node.entries.indexOfFirst { it.uuid == entry.uuid }
                    var held = node.entries[index]
                    // relocateEntry: the file moved its copy more recently, so the target's follows.
                    if (node !== into && locationTime(entry) > locationTime(held)) {
                        node.entries.removeAt(index)
                        held = held.copy(
                            previousParentGroup = node.group.uuid,
                            times = (held.times ?: TimeData.create()).copy(locationChanged = entry.times?.locationChanged),
                        )
                        into.entries += held
                        node = into
                        index = into.entries.size - 1
                        entryAt[entry.uuid] = into
                        moved += 1
                    }
                    val (merged, newer) = mergeEntry(held, entry, max)
                    node.entries[index] = merged
                    if (newer) updated += 1 else unchanged += 1
                } else {
                    // The Lock screen PIN entry comes in with no history, so no earlier PIN stays in the file (IN-04).
                    val history = if (DevicePinEntry.isMarked(entry)) emptyList() else entry.history.map { it.copy(history = emptyList()) }
                    into.entries += entry.copy(history = history)
                    entryAt[entry.uuid] = into
                    node = into
                    added += 1
                }
                if (inTargetBin(node)) inRecycleBin += 1
            }
            for (child in from.groups.asReversed()) {
                if (sourceBin != null && child.uuid == sourceBin) {
                    skipped += countEntries(child)
                    continue
                }
                stack.addLast(child to into)
            }
        }

        var mapped = 0
        for ((id, app) in appMap) {
            val uuid = runCatching { UUID.fromString(id) }.getOrNull() ?: continue
            val node = entryAt[uuid] ?: continue
            if (inTargetBin(node) || !allowed(app)) continue
            val index = node.entries.indexOfFirst { it.uuid == uuid }
            if (index < 0) continue
            val entry = node.entries[index]
            // The Lock screen PIN entry never takes an app, whatever the map asks (review 2B WR-06).
            if (DevicePinEntry.isMarked(entry)) continue
            val fields = VaultModel.textOf(entry.fields)
            if (VaultModel.appsOf(fields).isNotEmpty()) continue
            val written = when (VaultModel.classify(fields, entry.customData.mapValues { it.value.value })) {
                VaultKind.Login -> VaultModel.writeLogin(entry, LoginInput(app = app))
                VaultKind.Card -> VaultModel.writeCard(entry, CardInput(app = app))
                null -> continue
            }
            node.entries[index] = written
            mapped += 1
        }

        val rebuilt = rebuild(root)
        val meta = target.content.meta
        val icons = LinkedHashMap(meta.customIcons)
        for ((id, icon) in source.content.meta.customIcons) icons.putIfAbsent(id, icon)
        val data = LinkedHashMap(meta.customData)
        for ((key, value) in source.content.meta.customData) {
            if (!key.startsWith(FSB_PREFIX) && key !in data) data[key] = value
        }
        val have = target.binaries
        val pool = source.binaries
        val missing = LinkedHashMap<ByteString, BinaryData>()
        for (hash in referenced(rebuilt)) {
            if (hash !in have) pool[hash]?.let { missing[hash] = it }
        }
        val merged = target.modifyContent { copy(group = rebuilt, meta = meta.copy(customIcons = icons, customData = data)) }
            .let { db -> if (missing.isEmpty()) db else db.modifyBinaries { it + missing } }
        return merged to ImportStats(added, updated, unchanged, moved, inRecycleBin, skipped, groupsAdded, total, mapped)
    }

    /**
     * FSB's mergeEntry: of two copies of one entry, the newer (by modification time, whole seconds) becomes the
     * entry and the older goes into its history unless a copy with its time is already there; then the history is
     * trimmed to max (-1 keeps it all). The second value is true when the file's copy won. When either copy is the
     * Lock screen PIN entry, the result keeps no history at all, so no earlier PIN stays in the file or in an export
     * (quick task 261216-tr0, review 2A IN-04, 2B WR-06).
     */
    private fun mergeEntry(held: Entry, incoming: Entry, max: Int): Pair<Entry, Boolean> {
        val local = modTime(held)
        val remote = modTime(incoming)
        val (result, newer) = if (remote > local) {
            val history = mergeHistories(held.history + held.copy(history = emptyList()), incoming.history)
            incoming.copy(uuid = held.uuid, history = history) to true
        } else {
            val remoteHistory = if (remote < local) incoming.history + incoming.copy(history = emptyList()) else incoming.history
            held.copy(history = mergeHistories(held.history, remoteHistory)) to false
        }
        if (DevicePinEntry.isMarked(held) || DevicePinEntry.isMarked(incoming)) return result.copy(history = emptyList()) to newer
        val trimmed = if (max >= 0 && result.history.size > max) result.copy(history = result.history.takeLast(max)) else result
        return trimmed to newer
    }

    /**
     * FSB's mergeHistories: every local copy, then each incoming copy the local ones do not already hold, oldest
     * first. A copy with no time is told apart by its fields and tags, compared only while the merge runs.
     */
    private fun mergeHistories(local: List<Entry>, incoming: List<Entry>): List<Entry> {
        val seen = HashSet<Any>()
        local.forEach { seen += keyOf(it) }
        val merged = ArrayList(local)
        for (old in incoming) {
            if (!seen.add(keyOf(old))) continue
            merged += old.copy(history = emptyList())
        }
        return merged.sortedBy { modTime(it) }
    }

    private fun keyOf(entry: Entry): Any {
        val time = modTime(entry)
        if (time != 0L) return time
        return entry.fields.entries.map { it.key to it.value.content }.sortedBy { it.first } to entry.tags.sorted()
    }

    private fun countEntries(group: Group): Int {
        var count = 0
        val stack = ArrayDeque(listOf(group))
        while (stack.isNotEmpty()) {
            val next = stack.removeLast()
            count += next.entries.size
            stack.addAll(next.groups)
        }
        return count
    }

    /** The target as a mutable tree, every group and entry indexed by UUID. */
    private fun mirror(top: Group, groups: HashMap<UUID, Node>, entryAt: HashMap<UUID, Node>): Node {
        val root = Node(bare(top), null)
        val stack = ArrayDeque<Pair<Group, Node>>()
        stack.addLast(top to root)
        groups[top.uuid] = root
        while (stack.isNotEmpty()) {
            val (group, node) = stack.removeLast()
            node.entries += group.entries
            for (entry in group.entries) entryAt[entry.uuid] = node
            for (child in group.groups) {
                val made = Node(bare(child), node)
                node.children += made
                groups[child.uuid] = made
                stack.addLast(child to made)
            }
        }
        return root
    }

    /** The tree as kotpass groups again, children before parents, without recursion. */
    private fun rebuild(root: Node): Group {
        val order = ArrayList<Node>()
        val stack = ArrayDeque(listOf(root))
        while (stack.isNotEmpty()) {
            val node = stack.removeLast()
            order += node
            stack.addAll(node.children)
        }
        val built = HashMap<Node, Group>()
        for (node in order.asReversed()) {
            built[node] = node.group.copy(groups = node.children.map { built.getValue(it) }, entries = node.entries.toList())
        }
        return built.getValue(root)
    }

    /** Every attachment hash an entry, or a copy in its history, refers to. */
    private fun referenced(root: Group): Set<ByteString> {
        val hashes = LinkedHashSet<ByteString>()
        val stack = ArrayDeque(listOf(root))
        while (stack.isNotEmpty()) {
            val group = stack.removeLast()
            for (entry in group.entries) {
                entry.binaries.forEach { hashes += it.hash }
                entry.history.forEach { old -> old.binaries.forEach { hashes += it.hash } }
            }
            stack.addAll(group.groups)
        }
        return hashes
    }

    /**
     * denied with the file's root id renamed to merged's root, when the file's root is not the vault's and no other
     * group of merged carries that id: the rename deniedAfter makes, done again with the root the import wrote, for
     * a vault with no file yet whose root did not exist at preview time.
     */
    fun rootRenamed(denied: Set<String>, source: KeePassDatabase, merged: KeePassDatabase): Set<String> {
        val fileRoot = VaultModel.hexId(source.content.group.uuid)
        val ownRoot = VaultModel.hexId(merged.content.group.uuid)
        if (fileRoot == ownRoot || fileRoot !in denied) return denied
        if (VaultIndex.groupsOf(merged).any { it.parentId != null && it.id == fileRoot }) return denied
        return denied - fileRoot + ownRoot
    }
}
