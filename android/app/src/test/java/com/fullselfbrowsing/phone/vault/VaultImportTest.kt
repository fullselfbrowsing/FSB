package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.cryptography.format.BaseCiphers
import app.keemobile.kotpass.cryptography.format.CipherProvider
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.decode
import app.keemobile.kotpass.database.encode
import app.keemobile.kotpass.database.modifiers.binaries
import app.keemobile.kotpass.database.modifiers.modifyBinaries
import app.keemobile.kotpass.database.modifiers.modifyContent
import app.keemobile.kotpass.database.modifiers.modifyMeta
import app.keemobile.kotpass.models.BinaryData
import app.keemobile.kotpass.models.BinaryReference
import app.keemobile.kotpass.models.CustomDataValue
import app.keemobile.kotpass.models.DatabaseContent
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryValue
import app.keemobile.kotpass.models.Group
import app.keemobile.kotpass.models.TimeData
import app.keemobile.kotpass.models.XmlContext
import app.keemobile.kotpass.xml.DefaultXmlContentParser
import app.keemobile.kotpass.xml.XmlContentParser
import com.fullselfbrowsing.phone.act.Launchable
import com.fullselfbrowsing.phone.shell.VaultCopy
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer
import java.security.SecureRandom
import java.time.Instant
import java.util.UUID

/**
 * The import core: the stream guard, the runner's order (header, key file, sample, estimate, decode, preview), the
 * preview's counts, Merge and Replace, and the import's group choices stored by the vault's own run.
 */
class VaultImportTest {
    @get:Rule val temp = TemporaryFolder()

    private val random = SecureRandom()
    private var lock = 0

    @Before fun quietRunner() {
        ImportRunner.execute = { it.run() }
        ImportRunner.sampler = { FAST }
        ImportRunner.guardOf = { StreamGuard.forImport(it) }
        ImportRunner.lockGeneration = { lock }
        ImportRunner.forgetSample()
        ImportRunner.cancel()
    }

    @After fun restoreRunner() {
        ImportRunner.cancel()
        ImportRunner.execute = EXECUTE
        ImportRunner.sampler = SAMPLER
        ImportRunner.guardOf = GUARD_OF
        ImportRunner.lockGeneration = LOCK_GENERATION
        ImportRunner.forgetSample()
    }

    // ---- Reading ------------------------------------------------------------------

    @Test fun readCappedReadsTheWholeStreamAndRefusesOneByteMore() {
        val bytes = ByteArray(200_000) { it.toByte() }
        assertArrayEquals(bytes, readCapped(ByteArrayInputStream(bytes), bytes.size.toLong()))
        assertArrayEquals(bytes, readCapped(OneByteAtATime(bytes), bytes.size.toLong()))
        assertArrayEquals(ByteArray(0), readCapped(ByteArrayInputStream(ByteArray(0)), 10))
        assertUnreadable("too_large") { readCapped(ByteArrayInputStream(bytes), bytes.size - 1L) }
        assertUnreadable("too_large") { readCapped(ByteArrayInputStream(ByteArray(1)), 0) }
        assertUnreadable(ImportRunner.CONTENT_TOO_LARGE) { readCapped(ByteArrayInputStream(ByteArray(2)), 1, ImportRunner.CONTENT_TOO_LARGE) }
    }

    @Test fun anOversizedKeyFileIsTooLargeThroughReadCapped() {
        val max = KdbxHeaderCheck.Limits.MAX_KEY_FILE_BYTES
        assertEquals(max.toInt(), readCapped(ByteArrayInputStream(ByteArray(max.toInt())), max).size)
        assertUnreadable("too_large") { readCapped(ByteArrayInputStream(ByteArray(max.toInt() + 1)), max) }
    }

    // ---- Refusals before the key derivation -----------------------------------------

    @Test fun aRefusedFileNeverReachesTheDecoderOrTheTimingSample() {
        val refused = listOf(
            header(cipher = TWOFISH) to "cipher",
            header(kdf = argon2(memory = 8L * 1024 * 1024 * 1024)) to "kdf_limits",
            header(kdf = argon2(lanes = 17)) to "kdf_lanes",
            header() + ByteArray(25 * 1024 * 1024) to "too_large",
            header(minor = 2) to "version",
        )
        val credentials = Credentials.from(EncryptedValue.fromString("x"))
        for ((bytes, reason) in refused) {
            assertUnreadable(reason) {
                VaultFile.decode(bytes, credentials, own = false) { _, _ -> fail("the KDF ran for $reason"); error("") }
            }
        }
        ImportRunner.sampler = { fail("the timing sample ran"); FAST }
        for ((bytes, reason) in refused) {
            val password = "secret".toCharArray()
            ImportRunner.open(bytes, password, null) { fail("the vault was read"); EMPTY_OWN }
            assertEquals(reason, ImportStage.Failed, ImportRunner.stage.value)
            assertEquals(reason, ImportRunner.failure)
            assertTrue(reason, bytes.all { it == 0.toByte() })
            assertTrue(reason, password.all { it == '\u0000' })
        }
    }

    @Test fun aKeyFileWithADtdIsHashedAndNeverParsed() {
        // KeePass refuses a DTD in a key file and hashes the file; the phone hashes it without handing it to a
        // parser, so the DTD is never read. A database keyed with that hash opens with the file.
        val dtd = "<?xml version=\"1.0\"?><!DOCTYPE KeyFile [<!ENTITY k \"x\">]><KeyFile><Key><Data>&k;</Data></Key></KeyFile>"
        val key = dtd.toByteArray()
        assertArrayEquals(sha256(key), StreamGuard.keyFileMaterial(key))
        val html = "<!DOCTYPE html><html><body>a page used as a key file</body></html>".toByteArray()
        assertArrayEquals(sha256(html), StreamGuard.keyFileMaterial(html))
        val file = keyedWith(sha256(html))
        ImportRunner.open(file, "pw".toCharArray(), html.copyOf()) { EMPTY_OWN }
        assertEquals(ImportStage.Preview, ImportRunner.stage.value)
        ImportRunner.finish()

        assertUnreadable("key_file") { StreamGuard.scanKeyFile("<?xml version=\"1.0\" encoding=\"UTF-16\"?><KeyFile/>".toByteArray()) }
        assertUnreadable("key_file") { StreamGuard.scanKeyFile(byteArrayOf(0xFF.toByte(), 0xFE.toByte()) + "<KeyFile/>".toByteArray(Charsets.UTF_16LE)) }
        // A 32 or 64 byte key is raw bytes or hex to kotpass, never XML, so it is not scanned.
        StreamGuard.scanKeyFile("<!DOCTYPE".toByteArray().copyOf(32))
        StreamGuard.scanKeyFile("<!DOCTYPE".toByteArray().copyOf(64))
        StreamGuard.scanKeyFile(resource("/kdbx/keepassxc/keepassxc-keyfile.keyx"))
        StreamGuard.scanKeyFile(resource("/kdbx/kdbxweb/demo.key"))
        StreamGuard.scanKeyFile(resource("/kdbx/kdbxweb/KeyV2.keyx"))
    }

    @Test fun anyOtherFileIsAKeyFileAsKeePassAndFsbReadIt() {
        // An XML key file goes to kotpass's reader as it is; 32 bytes are raw, 64 hex bytes are hex.
        val xml = resource("/kdbx/kdbxweb/KeyV2.keyx")
        assertArrayEquals(xml, StreamGuard.keyFileMaterial(xml))
        val raw = ByteArray(32) { it.toByte() }
        assertArrayEquals(raw, StreamGuard.keyFileMaterial(raw))
        val hex = "0123456789abcdefABCDEF0123456789abcdef0123456789abcdef0123456789".toByteArray()
        assertEquals(64, hex.size)
        assertArrayEquals(hex, StreamGuard.keyFileMaterial(hex))
        // 64 bytes that are not hex, which kotpass would refuse: their SHA-256, as KeePass and kdbxweb hash them.
        val notHex = ByteArray(64) { (it * 7 + 200).toByte() }
        assertArrayEquals(sha256(notHex), StreamGuard.keyFileMaterial(notHex))
        // Binary that starts with a UTF-16 mark but no markup is opaque, and hashed.
        for (mark in listOf(byteArrayOf(0xFE.toByte(), 0xFF.toByte()), byteArrayOf(0xFF.toByte(), 0xFE.toByte()))) {
            val binary = mark + ByteArray(300) { (it * 13 + 1).toByte() }
            StreamGuard.scanKeyFile(binary)
            assertArrayEquals(sha256(binary), StreamGuard.keyFileMaterial(binary))
        }
        // UTF-16 that opens with markup, after white space, and UTF-32 are refused: the scan cannot read them.
        assertUnreadable("key_file") { StreamGuard.scanKeyFile(byteArrayOf(0xFE.toByte(), 0xFF.toByte()) + "  \n<KeyFile/>".toByteArray(Charsets.UTF_16BE)) }
        assertUnreadable("key_file") { StreamGuard.scanKeyFile(byteArrayOf(0x00, 0x00, 0xFE.toByte(), 0xFF.toByte()) + ByteArray(40)) }
        assertUnreadable("key_file") { StreamGuard.scanKeyFile(byteArrayOf(0xFF.toByte(), 0xFE.toByte(), 0x00, 0x00) + ByteArray(40)) }

        // Through the runner: a 64-byte key file that is not hex opens the database keyed with its hash.
        val file = keyedWith(sha256(notHex))
        val key = notHex.copyOf()
        ImportRunner.open(file, "pw".toCharArray(), key) { EMPTY_OWN }
        assertEquals(ImportRunner.failure, ImportStage.Preview, ImportRunner.stage.value)
        assertTrue(key.all { it == 0.toByte() })
    }

    // ---- The XML guard ----------------------------------------------------------------

    @Test fun theXmlGuardRefusesDoctypeEntityWideTextAndOtherEncodings() {
        fun refused(text: String) = assertUnreadable("corrupt") { StreamGuard.checkXml(text.toByteArray(), "corrupt") }
        fun refused(bytes: ByteArray) = assertUnreadable("corrupt") { StreamGuard.checkXml(bytes, "corrupt") }
        fun accepted(text: String) = StreamGuard.checkXml(text.toByteArray(), "corrupt")

        refused("<?xml version=\"1.0\" encoding=\"utf-8\"?><!DOCTYPE KeePassFile><KeePassFile/>")
        refused("<KeePassFile><!entity x \"y\"></KeePassFile>")
        refused("<KeePassFile><Meta/></KeePassFile><!DocType x>")
        refused("<?xml version=\"1.0\" encoding=\"ISO-8859-1\"?><KeePassFile/>")
        refused("<?xml version='1.0' encoding='latin1'?><KeePassFile/>")
        refused("<?xml version=\"1.0\" encoding=\"utf-8\"")
        refused(byteArrayOf(0xFF.toByte(), 0xFE.toByte()) + "<?xml version=\"1.0\"?><KeePassFile/>".toByteArray(Charsets.UTF_16LE))
        refused(byteArrayOf(0xFE.toByte(), 0xFF.toByte()) + "<?xml version=\"1.0\"?><KeePassFile/>".toByteArray(Charsets.UTF_16BE))
        refused("<?xml version=\"1.0\"?><KeePassFile/>".toByteArray(Charsets.UTF_16LE))
        refused("<?xml version=\"1.0\"?><KeePassFile/>".toByteArray(Charsets.UTF_16BE))

        accepted("<?xml version=\"1.0\" ENCODING='UTF-8'?><KeePassFile/>")
        accepted("<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\"?><KeePassFile/>")
        accepted("<?xml version=\"1.0\"?><KeePassFile/>")
        accepted("<KeePassFile/>")
        StreamGuard.checkXml(byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()) + "<?xml version=\"1.0\" encoding=\"UTF-8\"?><KeePassFile/>".toByteArray(), "corrupt")
        // Only the declaration names the encoding: a value that mentions one is text.
        accepted("<?xml version=\"1.0\" encoding=\"utf-8\"?><KeePassFile><Value>encoding=\"latin1\"</Value></KeePassFile>")
    }

    @Test fun aDoctypeInsideAFileIsRefusedOnceTheFileIsDecrypted() {
        val key = newKey()
        val db = VaultModel.createLogin(VaultFile.create(key, KeyCopies()), LoginInput(title = "Mail", username = "ada", password = "pw", app = APP)).db
        val bytes = ByteArrayOutputStream().use { out ->
            db.encode(out, contentParser = WithDoctype)
            out.toByteArray()
        }
        // kotpass's own reader takes it, DTD and all.
        val unguarded = ByteArrayInputStream(bytes).use { KeePassDatabase.decode(it, Credentials.from(key.copyOf())) }
        assertEquals(1, VaultFile.views(unguarded).size)
        assertUnreadable("corrupt") { VaultFile.decodeGuarded(bytes, Credentials.from(key.copyOf()), StreamGuard.standard()) }
        assertUnreadable("corrupt") { VaultFile.decode(bytes, Credentials.from(key.copyOf()), own = false) }
    }

    @Test fun aNoteThatMentionsAnEncodingOrADoctypeStillOpens() {
        val key = newKey()
        val note = "<?xml version=\"1.0\" encoding=\"latin1\"?> then <!DOCTYPE html> and <!ENTITY x \"y\">"
        val db = VaultModel.createLogin(
            VaultFile.create(key, KeyCopies()),
            LoginInput(title = "Notes", username = "ada", password = "pw", notes = note, app = APP),
        ).db
        val opened = VaultFile.decodeGuarded(VaultFile.encode(db), Credentials.from(key.copyOf()), StreamGuard.standard())
        assertEquals(note, VaultFile.views(opened).single().fields["Notes"])
    }

    @Test fun theXmlAndInflateCapsSayTheContentsAreTooLarge() {
        val bytes = resource(PASSWORD_DB)
        assertUnreadable(ImportRunner.CONTENT_TOO_LARGE) {
            VaultFile.decodeGuarded(bytes, passwordCredentials(), StreamGuard(maxInflated = 128L * MIB, maxXml = 1024))
        }
        val key = newKey()
        val zeros = BinaryData.Uncompressed(false, ByteArray(4 * MIB.toInt()))
        val big = VaultModel.createLogin(VaultFile.create(key, KeyCopies()), LoginInput(title = "Big", username = "u", password = "p", app = APP)).db
            .mapEntries { it.copy(binaries = listOf(BinaryReference(zeros.hash, "zeros.bin"))) }
            .modifyBinaries { it + (zeros.hash to zeros) }
        val encoded = VaultFile.encode(big)
        assertTrue("the payload compresses", encoded.size < MIB)
        assertUnreadable(ImportRunner.CONTENT_TOO_LARGE) {
            VaultFile.decodeGuarded(encoded, Credentials.from(key.copyOf()), StreamGuard(maxInflated = MIB, maxXml = 64L * MIB))
        }
        val opened = VaultFile.decodeGuarded(encoded, Credentials.from(key.copyOf()), StreamGuard(maxInflated = 8L * MIB, maxXml = 64L * MIB))
        assertEquals(4 * MIB.toInt(), opened.binaries.getValue(zeros.hash).getContent().size)
    }

    // ---- Items and caps before the parse -------------------------------------------------

    @Test fun theXmlScanCountsGroupsAndEntriesButNotHistoryCopies() {
        fun scan(text: String, max: Int) = StreamGuard.checkXml(text.toByteArray(), "corrupt", max)
        val xml = "<KeePassFile><Root><Group a=\"b\"><Entry><History><Entry/><Entry>x</Entry><Entry/></History></Entry>" +
            "<Entry/><Group/></Group></Root></KeePassFile>"
        scan(xml, 2)
        assertUnreadable(ImportRunner.TOO_MANY_ITEMS) { scan(xml.replace("<Group/>", "<Group/><Group>\n</Group>"), 2) }
        assertUnreadable(ImportRunner.TOO_MANY_ITEMS) { scan(xml.replace("<Entry/><Group/>", "<Entry/><Entry\t/><Group/>"), 2) }
        // After its History closes, the entry's siblings count again.
        assertUnreadable(ImportRunner.TOO_MANY_ITEMS) { scan(xml, 1) }
        // Names that only start with Group or Entry are other elements.
        scan("<Root><GroupX/><EntryTemplatesGroup>x</EntryTemplatesGroup><LastTopVisibleGroup>y</LastTopVisibleGroup></Root>", 0)
        // Without a cap, nothing is counted against.
        StreamGuard.checkXml(("<Root>" + "<Entry/>".repeat(1000) + "</Root>").toByteArray(), "corrupt")
    }

    @Test fun tooManyItemsIsRefusedBeforeTheParseAndThePreview() {
        // The KeePassXC fixture holds 5 groups, its Recycle Bin and root included, and 12 entries.
        val bytes = resource(PASSWORD_DB)
        fun guard(items: Int) = StreamGuard(128L * MIB, 64L * MIB, maxItems = items)
        VaultFile.decodeGuarded(bytes.copyOf(), passwordCredentials(), guard(12))
        assertUnreadable(ImportRunner.TOO_MANY_ITEMS) { VaultFile.decodeGuarded(bytes.copyOf(), passwordCredentials(), guard(11)) }
        assertUnreadable(ImportRunner.TOO_MANY_ITEMS) { VaultFile.decodeGuarded(bytes.copyOf(), passwordCredentials(), guard(4)) }

        ImportRunner.guardOf = { decrypted -> StreamGuard(128L * MIB, 64L * MIB, decrypted, maxItems = 4) }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { fail("the preview read the vault"); EMPTY_OWN }
        assertEquals(ImportStage.Failed, ImportRunner.stage.value)
        assertEquals(ImportRunner.TOO_MANY_ITEMS, ImportRunner.failure)
    }

    @Test fun theImportGuardIsTighterThanTheOwnFilesOnTheSameHeap() {
        val imported = StreamGuard.forImport(512L * MIB)
        assertEquals(128L * MIB, imported.maxInflated)
        assertEquals(16L * MIB, imported.maxXml)
        assertEquals(Preview.MAX_PREVIEW_IDS, imported.maxItems)
        val own = StreamGuard.standard(512L * MIB)
        assertEquals(128L * MIB, own.maxInflated)
        assertEquals(64L * MIB, own.maxXml)
        assertEquals(Int.MAX_VALUE, own.maxItems)
        val small = StreamGuard.forImport(64L * MIB)
        assertEquals(16L * MIB, small.maxInflated)
        assertEquals(2L * MIB, small.maxXml)
        // The defaults read this heap, and the runner opens through the import guard.
        val heap = Runtime.getRuntime().maxMemory()
        assertEquals(minOf(64L * MIB, heap / 32), StreamGuard.forImport().maxXml)
        assertEquals(minOf(64L * MIB, heap / 8), StreamGuard.standard().maxXml)
        assertEquals(Preview.MAX_PREVIEW_IDS, GUARD_OF {}.maxItems)
    }

    // ---- Nesting --------------------------------------------------------------------

    @Test fun theXmlGuardRefusesNestingPastItsCapAndSkipsWhatHidesNoElement() {
        fun nested(depth: Int, inner: String = "") = "<a>".repeat(depth) + inner + "</a>".repeat(depth)
        fun accepted(text: String) = StreamGuard.checkXml(text.toByteArray(), "corrupt")
        fun refused(text: String) = assertUnreadable("corrupt") { StreamGuard.checkXml(text.toByteArray(), "corrupt") }

        accepted(nested(StreamGuard.MAX_DEPTH))
        refused(nested(StreamGuard.MAX_DEPTH + 1))
        refused("<?xml version=\"1.0\"?>" + nested(10_000))
        // Empty elements open nothing, and comments, CDATA and processing instructions hide no tag.
        accepted(nested(StreamGuard.MAX_DEPTH, "<b/><c x=\"/\"/>"))
        accepted(nested(StreamGuard.MAX_DEPTH - 1, "<d></d><e/>"))
        refused(nested(StreamGuard.MAX_DEPTH, "<d></d>"))
        accepted(nested(StreamGuard.MAX_DEPTH, "<!-- <e><f> --><![CDATA[<g><h>]]><?pi <i>?>"))
        // A quoted > does not end a start tag, and a > in text is text.
        accepted(nested(StreamGuard.MAX_DEPTH - 1, "<j v=\"a>b\" w='c>d'>1 > 0</j>"))
        refused(nested(StreamGuard.MAX_DEPTH - 1, "<j v=\"a>b\"><k>x</k></j>"))
        // Markup a parser refuses before it nests deeper is refused here too.
        for (broken in listOf("</a>", "<a></a></a>", "<a", "<a b=\"></a>", "<a><!-- x", "<a><![CDATA[ x", "<a><?pi", "<a><!ELEMENT a ANY></a>")) {
            refused(broken)
        }
        accepted("<KeePassFile><Root><Group><Name>a &lt;b&gt; c</Name></Group></Root></KeePassFile>")
    }

    @Test fun aDeeplyNestedKeyFileIsAKeyFileRefusalOnTheImportThread() {
        // kotpass parses a key file of any size but 32 and 64 as XML, one stack frame and more per element.
        val deep = ("<?xml version=\"1.0\" encoding=\"UTF-8\"?><KeyFile>" + "<a>".repeat(50_000) + "</a>".repeat(50_000) +
            "</KeyFile>").toByteArray()
        assertUnreadable("key_file") { StreamGuard.scanKeyFile(deep.copyOf()) }

        ImportRunner.sampler = { fail("the timing sample ran"); FAST }
        ImportRunner.execute = EXECUTE
        val password = KEYFILE_PASSWORD.toCharArray()
        ImportRunner.open(resource(KEYFILE_DB), password, deep) { EMPTY_OWN }
        awaitSettled()
        assertEquals(ImportStage.Failed, ImportRunner.stage.value)
        assertEquals("key_file", ImportRunner.failure)
        assertTrue(deep.all { it == 0.toByte() })
        assertTrue(password.all { it == '\u0000' })

        // Binary key files are opaque: a stray < in them is not markup, and kotpass hashes them.
        val binary = ByteArray(4096) { (it * 31 + 7).toByte() }.also { it[0] = 0x01 }
        for (i in 100 until 4000 step 37) binary[i] = '<'.code.toByte()
        StreamGuard.scanKeyFile(binary)
        StreamGuard.scanKeyFile(" \r\n\tnot xml </a> <!ELEMENT".toByteArray())
        assertUnreadable("key_file") { StreamGuard.scanKeyFile(" \n</KeyFile>".toByteArray()) }
    }

    @Test fun aDatabaseNestedToNearTheCapOpensOnTheImportThreadAndOnePastItIsCorrupt() {
        val key = newKey()
        ImportRunner.execute = EXECUTE
        val near = VaultFile.encode(nestedVault(key, groups = StreamGuard.MAX_DEPTH - 12))
        ImportRunner.open(near, CharArray(0), key.copyOf()) { EMPTY_OWN }
        awaitSettled()
        assertEquals(ImportRunner.failure, ImportStage.Preview, ImportRunner.stage.value)
        assertEquals(1, checkNotNull(ImportRunner.opened()).preview.logins)
        ImportRunner.finish()

        val past = VaultFile.encode(nestedVault(key, groups = StreamGuard.MAX_DEPTH))
        ImportRunner.open(past, CharArray(0), key.copyOf()) { EMPTY_OWN }
        awaitSettled()
        assertEquals(ImportStage.Failed, ImportRunner.stage.value)
        assertEquals("corrupt", ImportRunner.failure)
        assertUnreadable("corrupt") { VaultFile.decode(VaultFile.encode(nestedVault(key, StreamGuard.MAX_DEPTH)), Credentials.from(key.copyOf()), own = true) }
    }

    @Test fun aStackOverflowWhileOpeningIsCorruptNotACrash() {
        ImportRunner.guardOf = { decrypted -> StreamGuard.standard { decrypted(); throw StackOverflowError() } }
        val bytes = resource(PASSWORD_DB)
        val password = PASSWORD.toCharArray()
        ImportRunner.open(bytes, password, null) { EMPTY_OWN }
        assertEquals(ImportStage.Failed, ImportRunner.stage.value)
        assertEquals("corrupt", ImportRunner.failure)
        assertTrue(bytes.all { it == 0.toByte() })
        assertTrue(password.all { it == '\u0000' })

        ImportRunner.guardOf = { StreamGuard.standard(it) }
        ImportRunner.forgetSample()
        ImportRunner.sampler = { throw StackOverflowError() }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertEquals("corrupt", ImportRunner.failure)

        assertUnreadable("corrupt") {
            VaultFile.decode(resource(PASSWORD_DB), passwordCredentials(), own = false) { _, _ -> throw StackOverflowError() }
        }
    }

    @Test fun aStackOverflowInTheVaultsRunIsAFailureAndPutsTheEarlierChoicesBack() {
        val ports = ChoicePorts(temp.newFolder())
        assertEquals(Outcome.Failed(VaultFailure.OpError), VaultSequence.run<Unit>(ports, wrapping = false, op = { throw StackOverflowError() }))

        val before = "a".repeat(32)
        val writing = ChoicePorts(temp.newFolder()).apply {
            denied = setOf(before)
            writeOverflows = true
        }
        val outcome = VaultSequence.run(writing, wrapping = false, VaultOps.merge(keepass(), emptyMap(), ImportChoices(setOf(WEB), null)))
        assertEquals(Outcome.Failed(VaultFailure.OpError), outcome)
        assertEquals(setOf(before), writing.denied)
        assertFalse(writing.file.exists())

        // The vault's own file nested past the cap is unreadable, not a crash.
        val deep = ChoicePorts(temp.newFolder())
        deep.file.writeBytes(VaultFile.encode(nestedVault(deep.key.copyOf(), StreamGuard.MAX_DEPTH)))
        assertEquals(Outcome.Failed(VaultFailure.Unreadable), VaultSequence.run(deep, wrapping = false, op = { OpResult(Unit) }))
    }

    // ---- Fixtures -------------------------------------------------------------------

    @Test fun everyFixtureOpensThroughTheGuard() {
        val demoKey = resource("/kdbx/kdbxweb/demo.key")
        val opened = mapOf(
            "/kdbx/fsb-export.kdbx" to Credentials.from(EncryptedValue.fromString("fsb fixture passphrase")),
            "/kdbx/kdbxweb/Argon2.kdbx" to Credentials.from(EncryptedValue.fromString("demo"), demoKey.copyOf()),
            "/kdbx/kdbxweb/Argon2id.kdbx" to Credentials.from(EncryptedValue.fromString("demo"), demoKey.copyOf()),
            "/kdbx/kdbxweb/Argon2ChaCha.kdbx" to Credentials.from(EncryptedValue.fromString("demo"), demoKey.copyOf()),
            "/kdbx/kdbxweb/KDBX4.1.kdbx" to Credentials.from(EncryptedValue.fromString("test")),
            PASSWORD_DB to passwordCredentials(),
            KEYFILE_DB to Credentials.from(EncryptedValue.fromString(KEYFILE_PASSWORD), resource(KEYFILE_KEY)),
        )
        for ((path, credentials) in opened) {
            val bytes = resource(path)
            val guarded = VaultFile.decodeGuarded(bytes, credentials, StreamGuard.standard())
            val plain = ByteArrayInputStream(bytes).use { KeePassDatabase.decode(it, credentials) }
            assertTrue(path, VaultFile.views(guarded).isNotEmpty())
            assertEquals(path, VaultFile.views(plain), VaultFile.views(guarded))
        }

        // KeyV2 has a key file and no password: the runner's key-file-only try.
        val key = resource("/kdbx/kdbxweb/KeyV2.keyx")
        ImportRunner.open(resource("/kdbx/kdbxweb/KeyV2.kdbx"), CharArray(0), key) { EMPTY_OWN }
        assertEquals(ImportStage.Preview, ImportRunner.stage.value)
        assertTrue(checkNotNull(ImportRunner.opened()).preview.total > 0)
        assertTrue(key.all { it == 0.toByte() })
    }

    @Test fun aKdbx3PayloadThatDoesNotStartWithTheStreamStartBytesIsAWrongKey() {
        // KeyV2 is KDBX 3.1: its header names the bytes a payload decrypted under the right key starts with.
        val bytes = resource("/kdbx/kdbxweb/KeyV2.kdbx")
        val info = KdbxHeaderCheck.inspect(bytes)
        assertEquals(3, info.versionMajor)
        assertEquals(32, checkNotNull(info.streamStartBytes).size)
        assertNull(KdbxHeaderCheck.inspect(resource("/kdbx/kdbxweb/KDBX4.1.kdbx")).streamStartBytes)

        // A wrong key whose padding checks out decrypts to bytes of the right length that start with anything else.
        var decrypts = 0
        val garbage = BaseCiphers.entries.map { real ->
            object : CipherProvider by real {
                override fun decrypt(key: ByteArray, iv: ByteArray, data: ByteArray): ByteArray {
                    decrypts += 1
                    return real.decrypt(key, iv, data).also { it.fill(0x5A) }
                }
            }
        }
        fun guard(decrypted: () -> Unit = {}) = StreamGuard(128L * MIB, 64L * MIB, decrypted, base = garbage)
        val right = Credentials.from(resource("/kdbx/kdbxweb/KeyV2.keyx"))
        assertUnreadable("bad_key") { VaultFile.decodeGuarded(bytes.copyOf(), right, guard()) }
        assertEquals(1, decrypts)

        // Through the runner, a key file with no password is tried alone and then with an empty password, and both
        // tries end as a wrong key: the retry is not skipped as it would be for corrupt.
        decrypts = 0
        var reading = false
        ImportRunner.guardOf = { decrypted -> guard { reading = true; decrypted() } }
        ImportRunner.open(resource("/kdbx/kdbxweb/KeyV2.kdbx"), CharArray(0), resource("/kdbx/kdbxweb/KeyV2.keyx")) { EMPTY_OWN }
        assertEquals(ImportStage.Failed, ImportRunner.stage.value)
        assertEquals("bad_key", ImportRunner.failure)
        assertEquals(2, decrypts)
        assertFalse("a wrong key never reaches reading", reading)
    }

    @Test fun aKeyFileWithNoPasswordIsTriedAloneThenWithAnEmptyOne() {
        // KeePassXC's key-file fixture also needs its password, so both tries fail as a wrong key.
        ImportRunner.open(resource(KEYFILE_DB), CharArray(0), resource(KEYFILE_KEY)) { EMPTY_OWN }
        assertEquals(ImportStage.Failed, ImportRunner.stage.value)
        assertEquals("bad_key", ImportRunner.failure)

        ImportRunner.open(resource(PASSWORD_DB), "wrong".toCharArray(), null) { EMPTY_OWN }
        assertEquals("bad_key", ImportRunner.failure)

        ImportRunner.open(resource(KEYFILE_DB), KEYFILE_PASSWORD.toCharArray(), resource(KEYFILE_KEY)) { EMPTY_OWN }
        assertEquals(ImportStage.Preview, ImportRunner.stage.value)
        assertEquals(2, checkNotNull(ImportRunner.opened()).preview.logins)
    }

    @Test fun aPasswordIsItsUtf8BytesWithALoneSurrogateAsTheReplacementCharacter() {
        val typed = listOf(
            // ASCII, accents, a CJK character from beyond the BMP (a surrogate pair), and a lone high surrogate.
            "plain-ascii" to "plain-ascii".toByteArray(),
            "caf\u00e9 \u00fc\u00df" to "caf\u00e9 \u00fc\u00df".toByteArray(Charsets.UTF_8),
            "\uD840\uDC00\uD840\uDC00x" to "\uD840\uDC00\uD840\uDC00x".toByteArray(Charsets.UTF_8),
            "a\uD800b" to byteArrayOf('a'.code.toByte(), 0xEF.toByte(), 0xBF.toByte(), 0xBD.toByte(), 'b'.code.toByte()),
            "\uD800" to byteArrayOf(0xEF.toByte(), 0xBF.toByte(), 0xBD.toByte()),
        )
        for ((text, utf8) in typed) {
            val base = VaultModel.createLogin(VaultFile.create(newKey(), KeyCopies()), LoginInput(title = "T", username = "u", password = "p", app = APP)).db
            val file = VaultFile.encode((base as KeePassDatabase.Ver4x).copy(credentials = Credentials.from(EncryptedValue.fromBinary(utf8.copyOf()))))
            val password = text.toCharArray()
            ImportRunner.open(file, password, null) { EMPTY_OWN }
            assertEquals(text, ImportStage.Preview, ImportRunner.stage.value)
            assertTrue(password.all { it == '\u0000' })
            ImportRunner.finish()
        }
        // The encoder writes into one buffer sized for the worst case, never a grown copy.
        val source = java.io.File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultImport.kt").readText()
        val encode = source.substringAfter("private fun <T> withPassword(").substringBefore("\n    }\n")
        assertTrue(encode.contains("ByteBuffer.allocate(password.size * 3)"))
        assertTrue(encode.contains("encoder.encode(CharBuffer.wrap(password), out, true)"))
        assertTrue(encode.contains("out.array().fill(0)"))
        assertFalse(encode.contains("encoder.encode(CharBuffer.wrap(password))"))
    }

    // ---- The estimate -----------------------------------------------------------------

    @Test fun theEstimateIsRoundsOrMemoryTimesIterationsFromTheSample() {
        val sample = KdfSample(aesPairNanos = 132.0, argon2MsPerMiB = 0.9)
        val aes = HeaderInfo(4, 1, "aes", KdfInfo(name = "aes", rounds = 1_000_000))
        assertEquals(132L, estimateMs(aes, sample))
        assertEquals(264L, estimateMs(aes, sample, retry = true))
        val argon2 = HeaderInfo(4, 0, "aes", KdfInfo(name = "argon2d", memoryBytes = 64L * MIB, iterations = 2, parallelism = 2, argon2Version = 19))
        assertEquals(116L, estimateMs(argon2, sample))
        val argon2id = HeaderInfo(4, 0, "chacha20", KdfInfo(name = "argon2id", memoryBytes = 1024L * MIB, iterations = 100, parallelism = 16, argon2Version = 19))
        assertEquals(92_160L, estimateMs(argon2id, sample))
        assertEquals(0L, estimateMs(HeaderInfo(4, 0, "aes", KdfInfo(name = "unknown")), sample))
        assertEquals(120_000L, KDF_BUDGET_MS)
    }

    @Test fun anEstimateOverTheBudgetWaitsForTheOwner() {
        ImportRunner.sampler = { KdfSample(aesPairNanos = 1_000_000.0, argon2MsPerMiB = 1.0) }
        val bytes = resource(PASSWORD_DB)
        val password = PASSWORD.toCharArray()
        ImportRunner.open(bytes, password, null) { EMPTY_OWN }
        assertEquals(ImportStage.NeedsConsent, ImportRunner.stage.value)
        assertEquals(1_000_000L, ImportRunner.estimate)
        assertNull(ImportRunner.opened())
        // Cancel drops the waiting job and zeroes what it held.
        ImportRunner.cancel()
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)
        assertTrue(bytes.all { it == 0.toByte() })
        assertTrue(password.all { it == '\u0000' })
        ImportRunner.proceed()
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)

        val again = PASSWORD.toCharArray()
        ImportRunner.open(resource(PASSWORD_DB), again, null) { EMPTY_OWN }
        assertEquals(ImportStage.NeedsConsent, ImportRunner.stage.value)
        assertFalse(again.all { it == '\u0000' })
        ImportRunner.proceed()
        assertEquals(ImportStage.Preview, ImportRunner.stage.value)
        assertTrue(again.all { it == '\u0000' })
        assertEquals(5, checkNotNull(ImportRunner.opened()).preview.logins)
        ImportRunner.finish()
        assertNull(ImportRunner.opened())
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)
    }

    @Test fun aKeyFileWithNoPasswordDoublesTheEstimate() {
        // KeyV2 is 60,000 AES rounds: 90 s once, 180 s for the two tries.
        ImportRunner.sampler = { KdfSample(aesPairNanos = 1_500_000.0, argon2MsPerMiB = 1.0) }
        ImportRunner.open(resource("/kdbx/kdbxweb/KeyV2.kdbx"), CharArray(0), resource("/kdbx/kdbxweb/KeyV2.keyx")) { EMPTY_OWN }
        assertEquals(ImportStage.NeedsConsent, ImportRunner.stage.value)
        assertEquals(180_000L, ImportRunner.estimate)
        ImportRunner.open(resource("/kdbx/kdbxweb/KeyV2.kdbx"), "x".toCharArray(), resource("/kdbx/kdbxweb/KeyV2.keyx")) { EMPTY_OWN }
        assertEquals("one try fits the budget", ImportStage.Failed, ImportRunner.stage.value)
        assertEquals("bad_key", ImportRunner.failure)
    }

    @Test fun theTimingSampleIsTakenOncePerProcess() {
        var samples = 0
        ImportRunner.sampler = { samples += 1; FAST }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertEquals(1, samples)
        val measured = measureKdfSample()
        assertTrue(measured.aesPairNanos > 0 && measured.argon2MsPerMiB > 0)
    }

    // ---- The runner's generations -------------------------------------------------------

    @Test fun aNewerOpenDropsTheOlderOne() {
        val queue = ArrayList<Runnable>()
        ImportRunner.execute = { queue += it }
        val first = resource(PASSWORD_DB)
        val firstPassword = PASSWORD.toCharArray()
        ImportRunner.open(first, firstPassword, null) { fail("the dropped open read the vault"); EMPTY_OWN }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        queue[0].run()
        assertEquals(ImportStage.Checking, ImportRunner.stage.value)
        assertTrue(first.all { it == 0.toByte() })
        assertTrue(firstPassword.all { it == '\u0000' })
        queue[1].run()
        assertEquals(ImportStage.Preview, ImportRunner.stage.value)
    }

    @Test fun aCancelDuringTheKeyDerivationDiscardsWhatItOpens() {
        ImportRunner.guardOf = { decrypted -> StreamGuard.standard { decrypted(); ImportRunner.cancel() } }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { fail("a cancelled open read the vault"); EMPTY_OWN }
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)
        assertNull(ImportRunner.opened())
        assertNull(ImportRunner.failure)
    }

    @Test fun aLockDropsTheImportAtOnceAndZeroesWhatItHolds() {
        // The real lock: VaultLock calls the runner from every lock, whatever the screen is doing.
        ImportRunner.lockGeneration = { VaultLock.generation }

        // At the preview, the lock itself drops the decrypted file: nothing waits for a later look at it.
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertEquals(ImportStage.Preview, ImportRunner.stage.value)
        assertNotNull(heldFile())
        VaultLock.lock()
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)
        assertNull(heldFile())

        // At the consent question, a screen-off zeroes the waiting file, password and key file.
        ImportRunner.sampler = { KdfSample(aesPairNanos = 1_000_000.0, argon2MsPerMiB = 1.0) }
        ImportRunner.forgetSample()
        val waiting = resource(KEYFILE_DB)
        val waitingPassword = KEYFILE_PASSWORD.toCharArray()
        val waitingKey = resource(KEYFILE_KEY)
        ImportRunner.open(waiting, waitingPassword, waitingKey) { EMPTY_OWN }
        assertEquals(ImportStage.NeedsConsent, ImportRunner.stage.value)
        assertFalse(waitingPassword.all { it == '\u0000' })
        VaultLock.screenOff()
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)
        assertTrue(waiting.all { it == 0.toByte() })
        assertTrue(waitingPassword.all { it == '\u0000' })
        assertTrue(waitingKey.all { it == 0.toByte() })
        ImportRunner.proceed()
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)

        // While the key derivation runs, the lock zeroes the running job's arrays then and there, and what the
        // derivation opens is dropped without a word.
        ImportRunner.sampler = { FAST }
        ImportRunner.forgetSample()
        val running = resource(PASSWORD_DB)
        val typed = PASSWORD.toCharArray()
        var zeroedAtTheLock = false
        ImportRunner.guardOf = { decrypted ->
            StreamGuard.standard {
                decrypted()
                VaultLock.lock()
                zeroedAtTheLock = running.all { it == 0.toByte() } && typed.all { it == '\u0000' }
            }
        }
        ImportRunner.open(running, typed, null) { fail("a locked import read the vault"); EMPTY_OWN }
        assertTrue(zeroedAtTheLock)
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)
        assertNull(ImportRunner.failure)
        assertNull(heldFile())

        // A lock the runner was not told of still keeps the file from being handed out, or kept.
        ImportRunner.guardOf = { StreamGuard.standard(it) }
        ImportRunner.lockGeneration = { lock }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        lock += 1
        assertNull(ImportRunner.opened())
        ImportRunner.guardOf = { decrypted -> StreamGuard.standard { decrypted(); lock += 1 } }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)
        assertNull(ImportRunner.failure)
        assertNull(heldFile())
    }

    @Test fun aNewerOpenOrACancelZeroesAJobStillQueuedBehindAKeyDerivation() {
        val queue = ArrayList<Runnable>()
        ImportRunner.execute = { queue += it }
        val first = resource(PASSWORD_DB)
        val firstPassword = PASSWORD.toCharArray()
        ImportRunner.open(first, firstPassword, null) { EMPTY_OWN }
        // The first job has not had its turn; the newer open zeroes it at once.
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertTrue(first.all { it == 0.toByte() })
        assertTrue(firstPassword.all { it == '\u0000' })
        val second = resource(PASSWORD_DB)
        val secondPassword = PASSWORD.toCharArray()
        ImportRunner.open(second, secondPassword, null) { EMPTY_OWN }
        ImportRunner.cancel()
        assertTrue(second.all { it == 0.toByte() })
        assertTrue(secondPassword.all { it == '\u0000' })
        // Each dropped job then does nothing on its turn.
        queue.forEach { it.run() }
        assertEquals(ImportStage.Idle, ImportRunner.stage.value)
        assertNull(heldFile())
    }

    @Test fun anOpenQueuedBehindAnEarlierJobIsBehindUntilItsTurn() {
        val queue = ArrayList<Runnable>()
        ImportRunner.execute = { queue += it }
        assertFalse(ImportRunner.behind.value)
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertFalse("nothing is ahead of the first", ImportRunner.behind.value)
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertTrue(ImportRunner.behind.value)
        queue[0].run()
        assertTrue("the dropped job's end is not the newer one's turn", ImportRunner.behind.value)
        queue[1].run()
        assertFalse(ImportRunner.behind.value)
        assertEquals(ImportStage.Preview, ImportRunner.stage.value)

        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertTrue(ImportRunner.behind.value)
        ImportRunner.cancel()
        assertFalse(ImportRunner.behind.value)
        queue.forEach { it.run() }
        assertFalse(ImportRunner.behind.value)
    }

    @Test fun runningOutOfHeapIsTheKdfBeforeDecryptionAndTheContentAfter() {
        ImportRunner.guardOf = { throw OutOfMemoryError("Java heap space") }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertEquals("kdf_limits", ImportRunner.failure)

        ImportRunner.guardOf = { decrypted -> StreamGuard.standard { decrypted(); throw OutOfMemoryError("Java heap space") } }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { EMPTY_OWN }
        assertEquals(ImportRunner.CONTENT_TOO_LARGE, ImportRunner.failure)

        ImportRunner.guardOf = { StreamGuard.standard(it) }
        ImportRunner.open(resource(PASSWORD_DB), PASSWORD.toCharArray(), null) { throw IllegalStateException("prefs") }
        assertEquals(ImportRunner.FAILED, ImportRunner.failure)
    }

    // ---- The preview ------------------------------------------------------------------

    @Test fun thePreviewOfTheKeePassXcFileHoldsFsbsCounts() {
        val source = keepass()
        val preview = Preview.of(source, EMPTY_OWN)
        assertEquals(5, preview.logins)
        assertEquals(4, preview.cards)
        assertEquals(2, preview.other)
        assertEquals(1, preview.hidden)
        assertEquals(9, preview.noApp)
        assertEquals(1, preview.recycleBin)
        assertEquals(12, preview.total)
        assertEquals(0, preview.existing)
        assertTrue(preview.vaultEmpty)
        assertEquals(FILE_ROOT, preview.fileRootId)
        assertEquals("", preview.ownRootId)
        assertEquals(listOf("KeePassXC fixture", "Web", "Cards", "Notes"), preview.groups.map { it.group.name })
        assertEquals(
            listOf(Triple(FILE_ROOT, 0, 0), Triple(WEB, 4, 0), Triple(CARDS, 0, 4), Triple(NOTES, 0, 0)),
            preview.groups.map { Triple(it.group.id, it.logins, it.cards) },
        )
        assertEquals(listOf(0, 5, 5, 1), preview.groups.map { it.group.entries })
        assertEquals(Usable(0, 0), preview.ownUsable)
        assertEquals(emptySet<String>(), preview.ownDenied)
        assertEquals(TurnsOn(logins = false, cards = false), preview.turnsOnPossible)
        assertEquals(emptyList<AppSuggestion>(), preview.suggestions)

        val off = Preview.of(source, EMPTY_OWN.copy(switches = VaultSwitches(agentLogins = false, agentCards = true)))
        assertEquals(TurnsOn(logins = true, cards = false), off.turnsOnPossible)

        // The same file once it is the vault: every login and card is there, and none counts twice.
        val (merged, _) = ImportMerge.merge(VaultFile.create(newKey(), KeyCopies()), source)
        val again = Preview.of(source, ownOf(merged))
        assertEquals(9, again.existing)
        assertFalse(again.vaultEmpty)
        assertEquals(VaultModel.hexId(merged.content.group.uuid), again.ownRootId)
        assertEquals(Usable(0, 0), again.ownUsable)
    }

    @Test fun tooManyEntriesOrGroupsIsTooManyItems() {
        val many = (0..Preview.MAX_PREVIEW_IDS).map { Group(uuid = UUID.randomUUID(), name = "g") }
        val wide = keepass().modifyContent { copy(group = group.copy(groups = group.groups + many)) }
        assertUnreadable(ImportRunner.TOO_MANY_ITEMS) { Preview.of(wide, EMPTY_OWN) }
    }

    @Test fun usableAfterFollowsTheTicksAndCountsTheRootApart() {
        val own = ownWithRootAndSavedLogins()
        val preview = Preview.of(keepass(), ownOf(own))
        val ownRoot = VaultModel.hexId(own.content.group.uuid)
        assertEquals(ownRoot, preview.ownRootId)
        assertEquals(Usable(logins = 1, cards = 0, rootLogins = 1, rootCards = 0), preview.ownUsable)
        assertEquals(1, preview.ownRootEntries)

        assertEquals(Usable(6, 4), usableAfter(preview, ImportMode.Merge, emptyMap()))
        assertEquals(Usable(5, 4), usableAfter(preview, ImportMode.Merge, mapOf(FILE_ROOT to false)))
        assertEquals(Usable(2, 4), usableAfter(preview, ImportMode.Merge, mapOf(WEB to false)))
        assertEquals(Usable(6, 0), usableAfter(preview, ImportMode.Merge, mapOf(CARDS to false)))
        // Replace deletes what the vault holds, so only the file counts.
        assertEquals(Usable(4, 4), usableAfter(preview, ImportMode.Replace, emptyMap()))
        assertEquals(Usable(4, 4), usableAfter(preview, ImportMode.Replace, mapOf(FILE_ROOT to false)))
        assertEquals(Usable(0, 4), usableAfter(preview, ImportMode.Replace, mapOf(WEB to false)))

        // A vault group that is off is left out, and the vault's root reads as the file's root row.
        val saveGroup = checkNotNull(VaultModel.findSaveGroup(own)).uuid
        val denied = Preview.of(keepass(), ownOf(own, denied = setOf(VaultModel.hexId(saveGroup), ownRoot)))
        assertEquals(Usable(logins = 0, cards = 0, rootLogins = 1, rootCards = 0), denied.ownUsable)
        assertEquals(setOf(FILE_ROOT), denied.ownDenied)
    }

    @Test fun appSuggestionsMatchALabelOrAHostAndStartUnticked() {
        val views = VaultModel.viewsOf(keepass())
        val apps = listOf(
            Launchable("com.example.android", "Example Mail"),
            Launchable("com.bank.visa", "everyday visa"),
            Launchable("com.cli.tool", "Terminal"),
            Launchable("com.blocked.example", "Blocked"),
        )
        val allowed = { pkg: String -> !pkg.startsWith("com.blocked") }
        val suggested = suggestApps(views, apps, allowed).associate { it.title to it.app }
        assertEquals("com.example.android", suggested["Example"])
        assertEquals("com.bank.visa", suggested["Everyday Visa"])
        // cli.example.com's registrable label is example, not cli.
        assertEquals("com.example.android", suggested["Added by CLI"])
        assertNull("the bin's entry", suggested["Old login"])
        assertNull("not a login or a card", suggested["Wi-Fi"])
        // Two apps match equally: none is offered.
        assertNull(suggestApps(views, apps, { true }).associate { it.title to it.app }["Example"])
        assertEquals(emptyList<AppSuggestion>(), suggestApps(views, listOf(Launchable("org.other.app", "Other")), { true }))
        assertEquals(emptyList<AppSuggestion>(), suggestApps(views, apps, { false }))
        assertEquals("AppSuggestion(kind=Login)", suggestApps(views, apps, allowed).first { it.kind == VaultKind.Login }.toString())
    }

    // ---- Merge ------------------------------------------------------------------------

    @Test fun mergingIntoAnEmptyVaultKeepsIdsSkipsTheBinAndCarriesAttachments() {
        val key = newKey()
        val own = VaultFile.create(key, KeyCopies())
        val source = keepass().modifyMeta { copy(customData = customData + ("FSB_Setting" to CustomDataValue("x"))) }
        val (merged, stats) = ImportMerge.merge(own, source)
        assertEquals(ImportStats(added = 11, updated = 0, unchanged = 0, skippedRecycleBin = 1, groupsAdded = 3, total = 11), stats)
        assertEquals(own.content.group.uuid, merged.content.group.uuid)
        val ids = VaultModel.viewsOf(source).filterNot { it.inRecycleBin }.map { it.id }
        assertEquals(ids.sorted(), VaultModel.viewsOf(merged).map { it.id }.sorted())
        assertTrue(VaultModel.viewsOf(merged).none { it.inRecycleBin })
        assertEquals(listOf("Web", "Cards", "Notes"), merged.content.group.groups.map { it.name })
        assertEquals(emptyList<Any>(), merged.content.deletedObjects)
        assertNull(merged.content.meta.customData["FSB_Setting"])
        assertTrue(merged.content.meta.customData.containsKey("KPXC_BROWSER_fixture-browser"))

        val dir = temp.newFolder()
        VaultFile.save(merged, dir, key, KeyCopies())
        val reopened = VaultFile.open(File(dir, VaultFile.NAME).readBytes(), key.copyOf(), KeyCopies())
        val example = entry(reopened, EXAMPLE)
        assertEquals(listOf("note.txt"), example.binaries.map { it.name })
        assertEquals("attachment for the fixture\n", reopened.binaries.getValue(example.binaries.single().hash).getContent().toString(Charsets.UTF_8))
        assertEquals("canary-password-example", password(example))
        assertEquals(listOf("canary-password-example-old", "canary-password-example"), example.history.map(::password))

        // The second merge of the same file changes nothing.
        val (twice, again) = ImportMerge.merge(merged, source)
        assertEquals(ImportStats(added = 0, updated = 0, unchanged = 11, skippedRecycleBin = 1, total = 11), again)
        assertEquals(VaultModel.viewsOf(merged), VaultModel.viewsOf(twice))
    }

    @Test fun attachmentsFromAKdbx3SourceComeIntoTheVault() {
        // KDBX 3 keeps attachments in the meta, where KDBX 4 keeps them in the inner header.
        val keyFile = resource("/kdbx/kdbxweb/KeyV2.keyx")
        val v3 = VaultFile.decodeGuarded(resource("/kdbx/kdbxweb/KeyV2.kdbx"), Credentials.from(keyFile.copyOf()), StreamGuard.forImport())
        assertTrue(v3 is KeePassDatabase.Ver3x)
        val data = BinaryData.Uncompressed(false, "attached to a KDBX 3 entry".toByteArray())
        val attached = v3.mapEntries { it.copy(binaries = listOf(BinaryReference(data.hash, "note.txt"))) }
            .modifyBinaries { it + (data.hash to data) }
        // Written by kotpass and read back through the guard, so the attachment comes from a real KDBX 3 file.
        val source = VaultFile.decodeGuarded(VaultFile.encode(attached), Credentials.from(keyFile.copyOf()), StreamGuard.forImport())
        assertTrue(source is KeePassDatabase.Ver3x)
        assertArrayEquals(data.getContent(), source.binaries.getValue(data.hash).getContent())

        val key = newKey()
        val (merged, stats) = ImportMerge.merge(VaultFile.create(key, KeyCopies()), source)
        assertTrue(stats.added > 0)
        assertTrue(merged is KeePassDatabase.Ver4x)
        assertArrayEquals(data.getContent(), merged.binaries.getValue(data.hash).getContent())
        val dir = temp.newFolder()
        VaultFile.save(merged, dir, key, KeyCopies())
        val reopened = VaultFile.open(File(dir, VaultFile.NAME).readBytes(), key.copyOf(), KeyCopies())
        assertArrayEquals(data.getContent(), reopened.binaries.getValue(data.hash).getContent())
        assertTrue(VaultModel.viewsOf(reopened).isNotEmpty())
    }

    @Test fun theNewerCopyWinsInBothDirectionsAndTheOlderGoesToHistory() {
        val source = keepass()
        val (merged, _) = ImportMerge.merge(VaultFile.create(newKey(), KeyCopies()), source)
        val change = { entry: Entry ->
            val times = checkNotNull(entry.times)
            entry.copy(
                fields = entry.fields + ("Password" to EntryValue.Encrypted(EncryptedValue.fromString("canary-password-newer"))),
                times = times.copy(lastModificationTime = checkNotNull(times.lastModificationTime).plusSeconds(86_400)),
            )
        }

        val (fileWon, fileStats) = ImportMerge.merge(merged, source.withEntry(EXAMPLE, change))
        assertEquals(1, fileStats.updated)
        assertEquals(10, fileStats.unchanged)
        val updated = entry(fileWon, EXAMPLE)
        assertEquals("canary-password-newer", password(updated))
        // The file's two older copies are the vault's; the vault's current copy, of another time, joins them.
        assertEquals(listOf("canary-password-example-old", "canary-password-example", "canary-password-example"), updated.history.map(::password))

        val (vaultWon, vaultStats) = ImportMerge.merge(merged.withEntry(EXAMPLE, change), source)
        assertEquals(0, vaultStats.updated)
        assertEquals(11, vaultStats.unchanged)
        val kept = entry(vaultWon, EXAMPLE)
        assertEquals("canary-password-newer", password(kept))
        assertEquals(listOf("canary-password-example-old", "canary-password-example", "canary-password-example"), kept.history.map(::password))
        assertEquals(
            "the file's copy keeps its time in the history",
            entry(source, EXAMPLE).times?.lastModificationTime?.epochSecond,
            kept.history.last().times?.lastModificationTime?.epochSecond,
        )
        // Merging the same newer file again adds nothing: a copy with that time is already there.
        val (twice, _) = ImportMerge.merge(vaultWon, source)
        assertEquals(3, entry(twice, EXAMPLE).history.size)

        // The vault's history limit holds.
        val (trimmed, _) = ImportMerge.merge(merged.modifyMeta { copy(historyMaxItems = 1) }, source.withEntry(EXAMPLE, change))
        assertEquals(listOf("canary-password-example"), entry(trimmed, EXAMPLE).history.map(::password))
    }

    @Test fun anEntryTheFileMovedMoreRecentlyFollowsIt() {
        val source = keepass()
        val (merged, _) = ImportMerge.merge(VaultFile.create(newKey(), KeyCopies()), source)
        val later = Instant.now().plusSeconds(60)
        val (moved, stats) = ImportMerge.merge(merged, source.moveEntry(EXAMPLE, "Cards", later))
        assertEquals(1, stats.moved)
        assertEquals(11, stats.unchanged)
        val view = VaultModel.viewsOf(moved).single { it.id == EXAMPLE.toString() }
        assertEquals("Cards", view.group)
        val example = entry(moved, EXAMPLE)
        assertEquals(UUID.fromString(WEB.toUuid()), example.previousParentGroup)
        assertEquals(later.epochSecond, checkNotNull(example.times?.locationChanged).epochSecond)

        // A file that moved it earlier than the vault did leaves it where the vault has it.
        val earlier = Instant.ofEpochSecond(1)
        val (stays, still) = ImportMerge.merge(moved, source.moveEntry(EXAMPLE, "Notes", earlier))
        assertEquals(0, still.moved)
        assertEquals("Cards", VaultModel.viewsOf(stays).single { it.id == EXAMPLE.toString() }.group)
    }

    @Test fun tickedAppsApplyOnlyToAllowedEntriesThatNameNone() {
        val appMap = mapOf(
            EXAMPLE.toString() to "com.example.app",
            VISA.toString() to "com.example.bank",
            HIDDEN.toString() to "com.blocked.app",
            BIN_ENTRY.toString() to "com.example.bin",
            "not-an-id" to "com.example.other",
        )
        val (merged, stats) = ImportMerge.merge(VaultFile.create(newKey(), KeyCopies()), keepass(), appMap) { !it.startsWith("com.blocked") }
        assertEquals(2, stats.mapped)
        fun appsOf(id: UUID) = VaultModel.appsOf(VaultModel.textOf(entry(merged, id).fields))
        assertEquals(listOf("com.example.app"), appsOf(EXAMPLE))
        assertEquals(listOf("com.example.bank"), appsOf(VISA))
        assertEquals(emptyList<String>(), appsOf(HIDDEN))
        assertEquals("Everyday Visa", VaultModel.textOf(entry(merged, VISA).fields)["Title"])
    }

    // ---- Replace ----------------------------------------------------------------------

    @Test fun replaceKeepsTheVaultsHeaderAndKeyAndDropsItsEntries() {
        val key = newKey()
        val own = ownWithRootAndSavedLogins(key)
        val ownIds = VaultModel.viewsOf(own).map { it.id }
        val choices = ImportChoices(emptySet(), null)
        val result = VaultOps.replace(keepass(), emptyMap(), choices)(own)
        val replaced = checkNotNull(result.changed)
        // The switches come from the file Replace wrote; the vault held logins before it, so only cards could turn on.
        val turnOn = TurnOnOnce(VaultModel.hexId(own.content.group.uuid), logins = true, cards = true, heldLogins = true)
        assertEquals(choices.copy(turnOn = turnOn), result.choices)
        assertEquals(11, result.value.added)
        assertEquals(own.header, replaced.header)
        assertEquals(own.content.group.uuid, replaced.content.group.uuid)

        val dir = temp.newFolder()
        VaultFile.save(replaced, dir, key, KeyCopies())
        val bytes = File(dir, VaultFile.NAME).readBytes()
        val info = (KdbxHeaderCheck.check(bytes, own = true) as KdbxHeaderCheck.Verdict.Ok).info
        assertEquals(KdfInfo(name = "aes", rounds = 1), info.kdf)
        val reopened = VaultFile.open(bytes, key.copyOf(), KeyCopies())
        val ids = VaultModel.viewsOf(reopened).map { it.id }
        assertTrue(ids.none { it in ownIds })
        assertEquals(VaultModel.viewsOf(keepass()).filterNot { it.inRecycleBin }.map { it.id }.sorted(), ids.sorted())
        assertNull(VaultModel.findSaveGroup(reopened))
    }

    // ---- Group choices ------------------------------------------------------------------

    @Test fun replaceLeavesNoRecycleBinNamedThatIsNoLongerThere() {
        val key = newKey()
        val created = ownWithRootAndSavedLogins(key)
        val bin = Group(uuid = UUID.randomUUID(), name = "Recycle Bin")
        val at = Instant.parse("2026-12-16T10:00:00Z")
        val own = created.modifyContent { copy(group = group.copy(groups = group.groups + bin)) }
            .modifyMeta { copy(recycleBinUuid = bin.uuid, recycleBinChanged = Instant.parse("2026-01-01T00:00:00Z")) }
        assertEquals(bin.uuid, VaultModel.recycleBinOf(own))
        val emptied = ImportMerge.emptied(own, at)
        assertNull(emptied.content.meta.recycleBinUuid)
        assertEquals(at, emptied.content.meta.recycleBinChanged)
        val replaced = checkNotNull(VaultOps.replace(keepass(), emptyMap(), ImportChoices(emptySet()))(own).changed)
        assertNull(VaultModel.recycleBinOf(replaced))
        // A vault that names no bin keeps its meta as it was.
        assertEquals(created.content.meta, ImportMerge.emptied(created, at).content.meta)
    }

    @Test fun deniedAfterReadsTheFilesRootAsTheVaultsInBothModes() {
        val own = "a".repeat(32)
        val file = "b".repeat(32)
        val web = "c".repeat(32)
        val other = "d".repeat(32)
        val shown = setOf(file, web)
        // Unticking the root row denies the vault's root, never the file's.
        assertEquals(setOf(own), deniedAfter(ImportMode.Merge, emptySet(), shown, setOf(file), file, own))
        assertEquals(setOf(own), deniedAfter(ImportMode.Replace, setOf(other), shown, setOf(file), file, own))
        // Re-ticking it in a Merge clears the vault's own-root denial; groups the file does not name keep theirs.
        assertEquals(setOf(other), deniedAfter(ImportMode.Merge, setOf(own, other), shown, emptySet(), file, own))
        assertEquals(setOf(other, web), deniedAfter(ImportMode.Merge, setOf(own, other), shown, setOf(web), file, own))
        // Replace keeps exactly the unticked groups.
        assertEquals(setOf(web), deniedAfter(ImportMode.Replace, setOf(own, other), shown, setOf(web), file, own))
        // The phone's own export again: the ids are equal and nothing is renamed.
        assertEquals(setOf(own, other), deniedAfter(ImportMode.Merge, setOf(own, other), setOf(own, web), setOf(own), own, own))
        // No vault file yet: the id stays the file's, and the run renames it.
        assertEquals(setOf(file), deniedAfter(ImportMode.Merge, emptySet(), shown, setOf(file), file, ""))
    }

    @Test fun choicesOverTheLimitRefuseTheImportBeforeAnythingRuns() {
        val tooMany = (0..VaultStore.MAX_DENIED).map { "%032x".format(it) }.toSet()
        val choices = ImportChoices(tooMany, null)
        assertEquals(VaultCopy.TOO_MANY_GROUPS_OFF, choices.refusal())
        assertNull(ImportChoices(tooMany.drop(1).toSet(), null).refusal())
        assertEquals("ImportChoices(denied=10001, stored=0, turnOn=null)", choices.toString())
        // The run stores the union with the groups off now first, so that union must fit too.
        val half = tooMany.take(6_000).toSet()
        val otherHalf = (20_000..25_000).map { "%032x".format(it) }.toSet()
        assertNull(ImportChoices(half).refusal())
        assertEquals(VaultCopy.TOO_MANY_GROUPS_OFF, ImportChoices(half, stored = otherHalf).refusal())
        assertNull(ImportChoices(half, stored = half).refusal())

        val ports = ChoicePorts(temp.newFolder())
        val outcome = VaultSequence.run(ports, wrapping = false, VaultOps.merge(keepass(), emptyMap(), choices))
        assertEquals(Outcome.Failed(VaultFailure.OpError), outcome)
        assertTrue(ports.calls.none { it in setOf("readDenied", "commitChoices", "writeFile", "commitIndex") })
        assertFalse(ports.file.exists())
    }

    /**
     * Quick task 261216-tr0, review 2B WR-06 and 2A IN-04: an import treats the Lock screen PIN entry as never an agent's
     * login, even with its hide flag removed and an app named; never suggests or maps an app to it; keeps no PIN history
     * on it; and the rebuilt index lists it only as the PIN.
     */
    @Test fun anImportNeverCountsMapsOrKeepsHistoryForTheLockScreenPinEntry() {
        val id = UUID.randomUUID()
        val now = Instant.now()
        fun pinEntry(pin: String, at: Instant, marked: Boolean = true, history: List<Entry> = emptyList()): Entry {
            val blank = Entry(uuid = id)
            return blank.copy(
                fields = blank.fields + ("Title" to EntryValue.Plain(DevicePinEntry.TITLE)) +
                    ("Password" to EntryValue.Encrypted(EncryptedValue.fromString(pin))),
                // A desktop removed the hide flag: only the marker, if that, is left.
                customData = if (marked) mapOf(VaultModel.CustomData.DEVICE_PIN to CustomDataValue("1")) else emptyMap(),
                times = TimeData.create(at).copy(lastModificationTime = at),
                history = history,
            )
        }
        fun fileWith(entry: Entry): KeePassDatabase {
            val db = VaultFile.create(newKey(), KeyCopies())
            return db.modifyContent { copy(group = group.copy(entries = group.entries + entry)) }
        }
        val older = pinEntry("1111", now.minusSeconds(3_600))
        val source = fileWith(pinEntry("2222", now, history = listOf(older)))

        // The preview counts it toward no agent's logins and asks for no app, and offers no app for it, even one whose
        // label is its title.
        val apps = listOf(Launchable("com.example.android", DevicePinEntry.TITLE))
        val preview = Preview.of(source, EMPTY_OWN.copy(launchables = apps), { true })
        assertTrue(preview.groups.all { it.logins == 0 && it.cards == 0 })
        assertEquals(0, preview.noApp)
        assertEquals(emptyList<AppSuggestion>(), preview.suggestions)
        assertEquals(emptyList<AppSuggestion>(), suggestApps(VaultFile.views(source), apps, { true }))

        // A Merge into an empty vault: no app mapped onto it, no history, and it turns on no agent switch.
        val empty = VaultFile.create(newKey(), KeyCopies())
        val (merged, _) = ImportMerge.merge(empty, source, mapOf(id.toString() to "com.example.android")) { true }
        val added = entry(merged, id)
        assertEquals(emptyList<String>(), VaultModel.appsOf(VaultModel.textOf(added.fields)))
        assertEquals(emptyList<Entry>(), added.history)
        assertEquals("2222", password(added))
        assertNull(TurnOnOnce.of(empty, merged, emptySet()))
        // The index lists it only as the PIN.
        val index = VaultIndex.build(VaultFile.views(merged), "digest", VaultIndex.groupsOf(merged))
        assertEquals(emptyList<IndexEntry>(), index.entries)
        assertEquals(listOf(id.toString()), index.devicePins)

        // A later Merge with a newer copy, and one whose copy lost its marker on a desktop: still no earlier PIN kept.
        val (newer, _) = ImportMerge.merge(merged, fileWith(pinEntry("3333", now.plusSeconds(60), history = listOf(older))))
        assertEquals("3333", password(entry(newer, id)))
        assertEquals(emptyList<Entry>(), entry(newer, id).history)
        val (unmarked, _) = ImportMerge.merge(newer, fileWith(pinEntry("4444", now.plusSeconds(120), marked = false)))
        assertEquals(emptyList<Entry>(), entry(unmarked, id).history)
        // A file older than the vault's copy keeps the vault's, with no history either.
        val (kept, _) = ImportMerge.merge(newer, fileWith(pinEntry("5555", now.minusSeconds(60))))
        assertEquals("3333", password(entry(kept, id)))
        assertEquals(emptyList<Entry>(), entry(kept, id).history)
    }

    /** Review 2 fix pass 1, D1: an import through the run never sets the locked-usable copy, and drops one it changes. */
    @Test fun anImportThroughTheRunNeverSetsTheLockScreenPinCopy() {
        val pinned = VaultFile.create(newKey(), KeyCopies())
        val withPin = checkNotNull(DevicePinEntry.save(pinned, null, "428913").second)
        // No copy: the Merge brings the PIN entry in, and the run writes no copy (ChoicePorts' arm would fail the test).
        val fresh = ChoicePorts(temp.newFolder())
        assertTrue(VaultSequence.run(fresh, wrapping = false, VaultOps.merge(withPin, emptyMap(), ImportChoices(emptySet()))) is Outcome.Done)
        assertNull(fresh.pinCopy)
        assertEquals(listOf<String?>("428913"), fresh.pinSyncs)
        // A copy of another PIN: dropped before the write.
        val other = ChoicePorts(temp.newFolder()).apply { pinCopy = "55667788" }
        assertTrue(VaultSequence.run(other, wrapping = false, VaultOps.replace(withPin, emptyMap(), ImportChoices(emptySet()))) is Outcome.Done)
        assertNull(other.pinCopy)
        // A copy of the very PIN the import brings: kept, never rewritten.
        val same = ChoicePorts(temp.newFolder()).apply { pinCopy = "428913" }
        assertTrue(VaultSequence.run(same, wrapping = false, VaultOps.merge(withPin, emptyMap(), ImportChoices(emptySet()))) is Outcome.Done)
        assertEquals("428913", same.pinCopy)
    }

    @Test fun aMergeStoresItsChoicesInTheSameRunTheStricterSetFirst() {
        val before = "a".repeat(32)
        val after = "b".repeat(32)
        val ports = ChoicePorts(temp.newFolder()).apply { denied = setOf(before) }
        val outcome = VaultSequence.run(ports, wrapping = false, VaultOps.merge(keepass(), emptyMap(), ImportChoices(setOf(after))))
        assertEquals(11, (outcome as Outcome.Done).value.added)
        assertEquals(
            listOf("readDenied", "commitChoices", "writeFile", "commitChoices", "commitIndex"),
            ports.calls.filter { it in setOf("readDenied", "commitChoices", "writeFile", "commitIndex") },
        )
        val root = VaultModel.hexId(VaultFile.open(ports.file.readBytes(), ports.key.copyOf(), KeyCopies()).content.group.uuid)
        // The switches come from the file the run wrote: both kinds are usable there, and the vault held neither.
        val turnOn = TurnOnOnce(root, logins = true, cards = true)
        assertEquals(listOf(setOf(before, after) to null, setOf(after) to turnOn), ports.commits)
        assertEquals(setOf(after), ports.denied)
        assertEquals(
            mapOf(TurnOnOnce.LOGINS_MARK to root, VaultIndex.AGENT_LOGINS to true, TurnOnOnce.CARDS_MARK to root, VaultIndex.AGENT_CARDS to true),
            ports.stored,
        )
        // The index lists the nine logins and cards, of eleven entries.
        assertEquals(9, ports.index.entries.size)
        assertEquals(11, ports.index.total)
    }

    @Test fun aFileThatIsNotWrittenLeavesTheEarlierChoices() {
        val before = "a".repeat(32)
        val after = "b".repeat(32)
        val ports = ChoicePorts(temp.newFolder()).apply {
            denied = setOf(before)
            writeFails = true
        }
        val outcome = VaultSequence.run(ports, wrapping = false, VaultOps.merge(keepass(), emptyMap(), ImportChoices(setOf(after))))
        assertEquals(Outcome.Failed(VaultFailure.OpError), outcome)
        assertEquals(listOf(setOf(before, after) to null, setOf(before) to null), ports.commits)
        assertEquals(setOf(before), ports.denied)
        assertTrue(ports.stored.isEmpty())
        assertFalse(ports.calls.contains("commitIndex"))

        // A stricter set that cannot be stored stops the import before the file changes.
        val refusing = ChoicePorts(temp.newFolder()).apply { commitsFail = true }
        val refused = VaultSequence.run(refusing, wrapping = false, VaultOps.merge(keepass(), emptyMap(), ImportChoices(setOf(after), null)))
        assertEquals(Outcome.Failed(VaultFailure.OpError), refused)
        assertFalse(refusing.calls.contains("writeFile"))
    }

    @Test fun anImportTurnsASwitchOnOnlyTheFirstTimeForThisVaultAndALaterOffSticks() {
        // writes is pure: a first time marks the vault and turns the switch on; a marked vault changes nothing.
        val once = TurnOnOnce(root = WEB, logins = true, cards = false)
        assertEquals(mapOf(TurnOnOnce.LOGINS_MARK to WEB, VaultIndex.AGENT_LOGINS to true), once.writes { null })
        assertEquals(emptyMap<String, Any>(), once.writes { if (it == TurnOnOnce.LOGINS_MARK) WEB else null })
        // Another vault, such as a new one after a reset, has a root of its own: a first time again.
        assertEquals(
            mapOf(TurnOnOnce.LOGINS_MARK to WEB, VaultIndex.AGENT_LOGINS to true),
            once.writes { if (it == TurnOnOnce.LOGINS_MARK) CARDS else null },
        )
        // A kind the vault held before was turned on by its save, as FSB marks it: marked, the switch left alone.
        assertEquals(mapOf<String, Any>(TurnOnOnce.LOGINS_MARK to WEB), once.copy(heldLogins = true).writes { null })
        assertEquals(emptyMap<String, Any>(), TurnOnOnce(WEB, logins = false, cards = false).writes { null })

        // Through the run: the first import marks both kinds and turns them on.
        val ports = ChoicePorts(temp.newFolder())
        assertTrue(VaultSequence.run(ports, wrapping = false, VaultOps.merge(keepass(), emptyMap(), ImportChoices(emptySet()))) is Outcome.Done)
        val root = VaultModel.hexId(VaultFile.open(ports.file.readBytes(), ports.key.copyOf(), KeyCopies()).content.group.uuid)
        assertEquals(true, ports.stored[VaultIndex.AGENT_LOGINS])
        assertEquals(root, ports.stored[TurnOnOnce.LOGINS_MARK])
        // The owner turns logins off; the next import, with new logins in it, leaves the switch off.
        ports.stored[VaultIndex.AGENT_LOGINS] = false
        val more = keepass().mapEntries { it.copy(uuid = UUID.randomUUID()) }
        val again = VaultSequence.run(ports, wrapping = false, VaultOps.merge(more, emptyMap(), ImportChoices(emptySet())))
        assertTrue((again as Outcome.Done).value.added > 0)
        assertEquals(false, ports.stored[VaultIndex.AGENT_LOGINS])
        // Replace keeps the vault's root, so it is the same vault: the off sticks there too.
        assertTrue(VaultSequence.run(ports, wrapping = false, VaultOps.replace(more, emptyMap(), ImportChoices(emptySet()))) is Outcome.Done)
        assertEquals(false, ports.stored[VaultIndex.AGENT_LOGINS])

        // A vault that held logins before its first import keeps the owner's off: its save turned them on once.
        val held = ChoicePorts(temp.newFolder())
        VaultFile.save(ownWithRootAndSavedLogins(held.key.copyOf()), held.dir, held.key.copyOf(), KeyCopies())
        held.stored[VaultIndex.AGENT_LOGINS] = false
        assertTrue(VaultSequence.run(held, wrapping = false, VaultOps.merge(keepass(), emptyMap(), ImportChoices(emptySet()))) is Outcome.Done)
        assertEquals(false, held.stored[VaultIndex.AGENT_LOGINS])
        assertEquals(true, held.stored[VaultIndex.AGENT_CARDS])

        // The preview says so too: a switch that is off but marked for this vault, or whose kind the vault holds,
        // is not one the import turns on.
        val source = keepass()
        val emptyOwn = VaultFile.create(newKey(), KeyCopies())
        val emptyRoot = VaultModel.hexId(emptyOwn.content.group.uuid)
        val offEmpty = ownOf(emptyOwn).copy(switches = VaultSwitches(agentLogins = false, agentCards = false))
        assertEquals(emptyRoot, Preview.of(source, offEmpty).ownRootId)
        assertEquals(TurnsOn(logins = true, cards = true), Preview.of(source, offEmpty).turnsOnPossible)
        assertEquals(TurnsOn(logins = false, cards = true), Preview.of(source, offEmpty.copy(loginsMark = emptyRoot)).turnsOnPossible)
        assertEquals(TurnsOn(logins = true, cards = true), Preview.of(source, offEmpty.copy(loginsMark = WEB)).turnsOnPossible)
        val offHeld = ownOf(ownWithRootAndSavedLogins()).copy(switches = VaultSwitches(agentLogins = false, agentCards = false))
        assertEquals(TurnsOn(logins = false, cards = true), Preview.of(source, offHeld).turnsOnPossible)
    }

    @Test fun theTurnOnMarksAreReservedKeysOfTheirOwn() {
        val legacyKey = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
        val reserved = listOf(VaultIndex.KEY, VaultIndex.INDEX, VaultIndex.DENIED, VaultIndex.AGENT_LOGINS, VaultIndex.AGENT_CARDS,
            VaultIndex.LEGACY_LOST, VaultIndex.BACKUP_AT, VaultIndex.BACKUP_CHANGES)
        for (key in listOf(TurnOnOnce.LOGINS_MARK, TurnOnOnce.CARDS_MARK)) {
            assertTrue(key, key.contains('.'))
            assertFalse(key, key.contains('-'))
            assertFalse(key, legacyKey.matches(key))
            assertFalse(key, key in reserved)
        }
        assertTrue(TurnOnOnce.LOGINS_MARK != TurnOnOnce.CARDS_MARK)
    }

    @Test fun anImportThatChangesNothingWritesNothingAndArmsNoNudge() {
        val ports = ChoicePorts(temp.newFolder())
        val first = VaultSequence.run(ports, wrapping = false, VaultOps.merge(keepass(), emptyMap(), ImportChoices(emptySet())))
        assertTrue((first as Outcome.Done).value.changedVault)
        val written = ports.file.readBytes()
        ports.calls.clear()

        // The same file again: every entry is unchanged, so the run writes nothing and counts no change, while the
        // group choices are still stored.
        val again = VaultSequence.run(ports, wrapping = false, VaultOps.merge(keepass(), emptyMap(), ImportChoices(setOf(WEB))))
        val stats = (again as Outcome.Done).value
        assertFalse(stats.changedVault)
        assertEquals(11, stats.unchanged)
        assertFalse(ports.calls.contains("writeFile"))
        assertArrayEquals(written, ports.file.readBytes())
        assertEquals(setOf(WEB), ports.denied)

        // The phone's own fresh export, imported back, changes nothing either, in Merge and in Replace.
        val own = VaultFile.open(ports.file.readBytes(), ports.key.copyOf(), KeyCopies())
        val passphrase = "an export passphrase for the round trip"
        val export = VaultExport.write(own, passphrase, ExportKdf.MIN_ITERATIONS)
        val source = VaultFile.decode(export.bytes, Credentials.from(EncryptedValue.fromString(passphrase)), own = false)
        val merged = VaultOps.merge(source, emptyMap(), ImportChoices(emptySet()))(own)
        assertNull(merged.changed)
        assertFalse(merged.value.changedVault)
        val replaced = VaultOps.replace(source, emptyMap(), ImportChoices(emptySet()))(own)
        assertNull(replaced.changed)
        assertFalse(replaced.value.changedVault)

        // Anything new is a change: an entry, a newer copy, a ticked app, or an entry Replace drops.
        val added = source.mapEntries { if (it.uuid == EXAMPLE) it.copy(uuid = UUID.randomUUID()) else it }
        assertNotNull(VaultOps.merge(added, emptyMap(), ImportChoices(emptySet()))(own).changed)
        val newer = source.withEntry(EXAMPLE) { it.copy(times = it.times?.copy(lastModificationTime = Instant.now().plusSeconds(60))) }
        assertNotNull(VaultOps.merge(newer, emptyMap(), ImportChoices(emptySet()))(own).changed)
        val fewer = source.mapEntries { it }.let { db ->
            db.modifyContent { copy(group = group.copy(groups = group.groups.drop(1))) }
        }
        assertNotNull(VaultOps.replace(fewer, emptyMap(), ImportChoices(emptySet()))(own).changed)
        // The unchanged test reads values, not masks: one protected value with another text is a change.
        val retyped = source.withEntry(EXAMPLE) {
            it.copy(fields = it.fields + ("Password" to EntryValue.Encrypted(EncryptedValue.fromString("another"))))
        }
        assertFalse(ImportMerge.unchanged(own, ImportMerge.merge(ImportMerge.emptied(own), retyped).first))
    }

    @Test fun theFilesRootIsStoredAsTheRootTheImportWrote() {
        val ports = ChoicePorts(temp.newFolder())
        val source = keepass()
        val preview = Preview.of(source, EMPTY_OWN)
        val denied = deniedAfter(ImportMode.Merge, emptySet(), preview.groups.map { it.group.id }.toSet(), setOf(FILE_ROOT, NOTES), preview.fileRootId, preview.ownRootId)
        assertEquals(setOf(FILE_ROOT, NOTES), denied)
        assertTrue(VaultSequence.run(ports, wrapping = false, VaultOps.merge(source, emptyMap(), ImportChoices(denied, null))) is Outcome.Done)
        val written = VaultFile.open(ports.file.readBytes(), ports.key.copyOf(), KeyCopies())
        val root = VaultModel.hexId(written.content.group.uuid)
        assertTrue(root != FILE_ROOT)
        assertEquals(setOf(root, NOTES), ports.denied)
    }

    @Test fun replaceThroughTheRunStoresExactlyTheUntickedGroups() {
        val ports = ChoicePorts(temp.newFolder()).apply { denied = setOf("a".repeat(32)) }
        val outcome = VaultSequence.run(ports, wrapping = false, VaultOps.replace(keepass(), emptyMap(), ImportChoices(setOf(WEB), null)))
        assertTrue(outcome is Outcome.Done)
        assertEquals(setOf(WEB), ports.denied)
    }

    // ---- What may be printed --------------------------------------------------------------

    @Test fun previewsStatsAndChoicesPrintCountsOnly() {
        val source = keepass()
        val preview = Preview.of(source, EMPTY_OWN)
        val printed = listOf(
            preview.toString(),
            preview.groups.joinToString(),
            ImportStats(1, 2, 3).toString(),
            Opened(source, preview, 0).toString(),
            ImportChoices(setOf(WEB), TurnOnOnce(FILE_ROOT, logins = true, cards = true)).toString(),
            TurnOnOnce(WEB, logins = true, cards = false, heldLogins = true).toString(),
            EMPTY_OWN.toString(),
        ).joinToString("\n")
        for (secret in listOf("Example", "Web", "Notes", "KeePassXC fixture", FILE_ROOT, WEB, EXAMPLE.toString(), "canary")) {
            assertFalse(secret, printed.contains(secret))
        }
    }

    // ---- Helpers ------------------------------------------------------------------------

    /** Ports for the import's run: a stored key, a real file in dir, and the denied set and switches in memory. */
    private class ChoicePorts(val dir: File) : VaultPorts {
        val key = ByteArray(VaultFile.KEY_BYTES).also(SecureRandom()::nextBytes)
        val calls = mutableListOf<String>()
        val commits = mutableListOf<Pair<Set<String>, TurnOnOnce?>>()
        var denied: Set<String> = emptySet()
        /** The switches and marks the choices wrote, as the vault's prefs would hold them. */
        val stored = HashMap<String, Any>()
        var index: VaultIndex = VaultIndex.EMPTY
        var writeFails = false
        var writeOverflows = false
        var commitsFail = false

        val file get() = File(dir, VaultFile.NAME)

        override fun hasKey(): Boolean = true.also { calls += "hasKey" }
        override fun hasFile(): Boolean = file.exists().also { calls += "hasFile" }
        override fun newKey(): ByteArray = error("no first write here")
        override fun unwrap(): ByteArray = key.copyOf().also { calls += "unwrap" }
        override fun wrap(key: ByteArray): String = error("no first write here")
        override fun unwrapNew(blob: String): ByteArray = error("no first write here")
        override fun dropNewKey() = error("no first write here")
        override fun commitKeyIfAbsent(blob: String): Boolean = error("no first write here")
        override fun readFile(): ByteArray? = (if (file.exists()) file.readBytes() else null).also { calls += "readFile" }

        override fun writeFile(db: KeePassDatabase, key: ByteArray, copies: KeyCopies): String {
            calls += "writeFile"
            if (writeFails) throw IOException("disk full")
            if (writeOverflows) throw StackOverflowError()
            return VaultFile.save(db, dir, key, copies)
        }

        override fun readIndex(): VaultIndex = index.also { calls += "readIndex" }

        override fun commitIndex(index: VaultIndex): Boolean {
            calls += "commitIndex"
            this.index = index
            return true
        }

        override fun removeLegacy(ids: List<String>): Boolean = true.also { calls += "removeLegacy" }

        override fun readDenied(): Set<String> = denied.also { calls += "readDenied" }

        override fun commitChoices(denied: Set<String>, turnOn: TurnOnOnce?): Boolean {
            calls += "commitChoices"
            if (commitsFail || denied.size > VaultStore.MAX_DENIED) return false
            commits += denied to turnOn
            this.denied = denied
            turnOn?.writes { stored[it] as? String }?.let(stored::putAll)
            return true
        }

        // The locked-usable copy of the Lock screen PIN, kept out of calls, so the import's ordering reads as it did.
        // pinCopy is a plain model of it: the PIN it holds, or null. Before a write it is kept only when the database
        // about to be written holds that PIN, and the finally keeps or clears it, as VaultStore's ports do over
        // LockPinVault. Nothing here ever sets it: an import is never the owner's action (D1).
        var pinCopy: String? = null
        val pinSyncs = mutableListOf<String?>()

        private fun pinOf(db: KeePassDatabase): String? = DevicePinEntry.pinOf(db)?.let { String(it).also { _ -> it.fill('\u0000') } }

        override fun syncDevicePin(db: KeePassDatabase) {
            val pin = pinOf(db)
            pinSyncs += pin
            if (pinCopy != null && pinCopy != pin) pinCopy = null
        }

        override fun dropDevicePinBefore(changed: KeePassDatabase): PinBefore {
            val had = pinCopy
            val same = had != null && had == pinOf(changed)
            if (!same) pinCopy = null
            return PinBefore(known = had != null, same = same, trips = 0)
        }

        override fun armDevicePin(db: KeePassDatabase, action: DevicePinAction, before: PinBefore?): PinArm {
            throw AssertionError("an import is never the owner's action on the Lock screen PIN")
        }
    }

    /** kotpass's writer with a DOCTYPE, and an ENTITY in it, ahead of the root element. */
    private object WithDoctype : XmlContentParser by DefaultXmlContentParser {
        override fun marshalContent(context: XmlContext.Encode, content: DatabaseContent, pretty: Boolean): String {
            val xml = DefaultXmlContentParser.marshalContent(context, content, pretty)
            check(xml.contains("<KeePassFile>"))
            return xml.replaceFirst("<KeePassFile>", "<!DOCTYPE KeePassFile [<!ENTITY fsb \"entity\">]><KeePassFile>")
        }
    }

    /** A stream that hands out one byte per read, as a slow content provider can. */
    private class OneByteAtATime(bytes: ByteArray) : InputStream() {
        private val inner = ByteArrayInputStream(bytes)
        override fun read(): Int = inner.read()
        override fun read(b: ByteArray, off: Int, len: Int): Int = if (len == 0) 0 else inner.read(b, off, 1)
    }

    private fun resource(path: String): ByteArray = javaClass.getResourceAsStream(path)!!.use { it.readBytes() }

    private fun passwordCredentials() = Credentials.from(EncryptedValue.fromString(PASSWORD))

    private fun keepass(): KeePassDatabase = VaultFile.decodeGuarded(resource(PASSWORD_DB), passwordCredentials(), StreamGuard.standard())

    private fun newKey(): ByteArray = ByteArray(VaultFile.KEY_BYTES).also(random::nextBytes)

    /** A vault with one login in its root and one in FSB's save group. */
    private fun ownWithRootAndSavedLogins(key: ByteArray = newKey()): KeePassDatabase {
        var own = VaultFile.create(key, KeyCopies())
        own = VaultModel.createLogin(own, LoginInput(title = "Root", username = "r", password = "pw-r", app = APP), own.content.group.uuid).db
        own = VaultModel.createLogin(own, LoginInput(title = "Saved", username = "s", password = "pw-s", app = APP)).db
        return own
    }

    private fun ownOf(db: KeePassDatabase, denied: Set<String> = emptySet()) = OwnVault(
        VaultIndex.build(VaultFile.views(db), "digest", VaultIndex.groupsOf(db)),
        denied,
        VaultSwitches(),
        emptyList(),
    )

    private fun entry(db: KeePassDatabase, id: UUID): Entry {
        val stack = ArrayDeque(listOf(db.content.group))
        while (stack.isNotEmpty()) {
            val group = stack.removeLast()
            group.entries.firstOrNull { it.uuid == id }?.let { return it }
            stack.addAll(group.groups)
        }
        error("no entry $id")
    }

    private fun password(entry: Entry): String = entry.fields.getValue("Password").content

    private fun KeePassDatabase.mapEntries(change: (Entry) -> Entry): KeePassDatabase {
        fun walk(group: Group): Group = group.copy(entries = group.entries.map(change), groups = group.groups.map(::walk))
        return modifyContent { copy(group = walk(group)) }
    }

    private fun KeePassDatabase.withEntry(id: UUID, change: (Entry) -> Entry): KeePassDatabase =
        mapEntries { if (it.uuid == id) change(it) else it }

    private fun KeePassDatabase.moveEntry(id: UUID, groupName: String, at: Instant): KeePassDatabase {
        val moving = entry(this, id)
        val moved = moving.copy(times = (moving.times ?: TimeData.create()).copy(locationChanged = at))
        fun walk(group: Group): Group = group.copy(
            entries = group.entries.filterNot { it.uuid == id } + if (group.name == groupName) listOf(moved) else emptyList(),
            groups = group.groups.map(::walk),
        )
        return modifyContent { copy(group = walk(group)) }
    }

    private fun String.toUuid(): String =
        "${substring(0, 8)}-${substring(8, 12)}-${substring(12, 16)}-${substring(16, 20)}-${substring(20)}"

    private fun sha256(bytes: ByteArray): ByteArray = java.security.MessageDigest.getInstance("SHA-256").digest(bytes)

    /** A database with one login, keyed with the password "pw" and a 32-byte key file component. */
    private fun keyedWith(keyFile: ByteArray): ByteArray {
        val base = VaultModel.createLogin(VaultFile.create(newKey(), KeyCopies()), LoginInput(title = "K", username = "u", password = "p", app = APP)).db
        val credentials = Credentials.from(EncryptedValue.fromString("pw"), keyFile.copyOf())
        return VaultFile.encode((base as KeePassDatabase.Ver4x).copy(credentials = credentials))
    }

    /** The runner's held file, read without opened(), which checks the lock on its own. */
    private fun heldFile(): Any? =
        ImportRunner::class.java.getDeclaredField("held").apply { isAccessible = true }.get(ImportRunner)

    /** Waits, on the test thread, for the runner on its own thread to leave Checking, Opening and Reading. */
    private fun awaitSettled() {
        val until = System.nanoTime() + 60_000_000_000L
        while (ImportRunner.stage.value in setOf(ImportStage.Checking, ImportStage.Opening, ImportStage.Reading)) {
            if (System.nanoTime() > until) fail("the import thread did not finish")
            Thread.sleep(10)
        }
    }

    /** A vault with one login at the bottom of groups nested groups deep below its root. */
    private fun nestedVault(key: ByteArray, groups: Int): KeePassDatabase {
        val base = VaultModel.createLogin(
            VaultFile.create(key, KeyCopies()),
            LoginInput(title = "Deep", username = "ada", password = "pw", app = APP),
        ).db
        val logins = base.content.group.entries + base.content.group.groups.flatMap { it.entries }
        var inner = Group(uuid = UUID.randomUUID(), name = "level", entries = logins)
        repeat(groups - 1) { inner = Group(uuid = UUID.randomUUID(), name = "level", groups = listOf(inner)) }
        return base.modifyContent { copy(group = group.copy(entries = emptyList(), groups = listOf(inner))) }
    }

    private fun assertUnreadable(reason: String, block: () -> Unit) {
        try {
            block()
            fail("expected $reason")
        } catch (refused: VaultUnreadable) {
            assertEquals(reason, refused.reason)
        }
    }

    // A KDBX 4 header with only what the header check reads, as KdbxHeaderCheckTest writes it.
    private class Out {
        val bytes = ByteArrayOutputStream()
        fun u8(value: Int) = bytes.write(value)
        fun u16(value: Int) { u8(value and 0xFF); u8((value shr 8) and 0xFF) }
        fun u32(value: Long) { u16((value and 0xFFFF).toInt()); u16(((value shr 16) and 0xFFFF).toInt()) }
        fun u64(value: Long) { u32(value and 0xFFFFFFFFL); u32((value ushr 32) and 0xFFFFFFFFL) }
        fun raw(value: ByteArray) = bytes.write(value)
    }

    private fun variants(block: (Out, (Int, String, Int) -> Unit) -> Unit): ByteArray {
        val out = Out()
        out.u8(0)
        out.u8(1)
        val key = { type: Int, name: String, length: Int ->
            out.u8(type)
            val bytes = name.toByteArray()
            out.u32(bytes.size.toLong())
            out.raw(bytes)
            out.u32(length.toLong())
        }
        block(out, key)
        out.u8(0)
        return out.bytes.toByteArray()
    }

    private fun aesKdf(rounds: Long) = variants { out, key ->
        key(0x42, "\$UUID", 16); out.raw(AES_KDF)
        key(0x05, "R", 8); out.u64(rounds)
        key(0x42, "S", 32); out.raw(ByteArray(32))
    }

    private fun argon2(memory: Long = 64L * MIB, lanes: Long = 2) = variants { out, key ->
        key(0x42, "\$UUID", 16); out.raw(ARGON2D)
        key(0x42, "S", 32); out.raw(ByteArray(32))
        key(0x04, "P", 4); out.u32(lanes)
        key(0x05, "M", 8); out.u64(memory)
        key(0x05, "I", 8); out.u64(2)
        key(0x04, "V", 4); out.u32(0x13)
    }

    private fun header(minor: Int = 0, cipher: ByteArray = AES, kdf: ByteArray = aesKdf(1)): ByteArray {
        val out = Out()
        out.u32(0x9AA2D903L)
        out.u32(0xB54BFB67L)
        out.u16(minor)
        out.u16(4)
        fun field(id: Int, value: ByteArray) {
            out.u8(id)
            out.u32(value.size.toLong())
            out.raw(value)
        }
        field(2, cipher)
        field(3, Out().apply { u32(1) }.bytes.toByteArray())
        field(4, ByteArray(32))
        field(7, ByteArray(16))
        field(11, kdf)
        field(0, byteArrayOf(13, 10, 13, 10))
        out.raw(ByteArray(64) { it.toByte() })
        return out.bytes.toByteArray()
    }

    private companion object {
        const val MIB = 1024L * 1024
        const val APP = "com.example.mail"
        const val PASSWORD = "fsb-fixture-password"
        const val PASSWORD_DB = "/kdbx/keepassxc/keepassxc-password.kdbx"
        const val KEYFILE_DB = "/kdbx/keepassxc/keepassxc-keyfile.kdbx"
        const val KEYFILE_KEY = "/kdbx/keepassxc/keepassxc-keyfile.keyx"
        const val KEYFILE_PASSWORD = "fsb-fixture-keyfile"
        const val FILE_ROOT = "00331c882d4b51beb1e49fc83922ee76"
        const val WEB = "7ac654b7615c525ba4bb8c563c3f43eb"
        const val CARDS = "fcb45c3ee5cc5723a3f01dec6289706c"
        const val NOTES = "c0641b6d9aaa59a2b343072912fc6ce8"
        val EXAMPLE: UUID = UUID.fromString("3cb3e326-295c-5f89-b4f3-849fe668f3da")
        val HIDDEN: UUID = UUID.fromString("c39cb120-4afb-53df-8683-ff3c5d2cb680")
        val VISA: UUID = UUID.fromString("419a1ff6-3c1f-5494-b1d2-70c05a4d091e")
        val BIN_ENTRY: UUID = UUID.fromString("a96bbc57-ad52-5802-9066-738de090688c")

        val FAST = KdfSample(aesPairNanos = 1.0, argon2MsPerMiB = 0.001)
        val EMPTY_OWN = OwnVault(VaultIndex.EMPTY, emptySet(), VaultSwitches(), emptyList())

        val EXECUTE = ImportRunner.execute
        val SAMPLER = ImportRunner.sampler
        val GUARD_OF = ImportRunner.guardOf
        val LOCK_GENERATION = ImportRunner.lockGeneration

        fun uuid(value: UUID): ByteArray =
            ByteBuffer.allocate(16).putLong(value.mostSignificantBits).putLong(value.leastSignificantBits).array()

        val AES = uuid(UUID.fromString("31c1f2e6-bf71-4350-be58-05216afc5aff"))
        val TWOFISH = uuid(UUID.fromString("ad68f29f-576f-4bb9-a36a-d47af965346c"))
        val AES_KDF = uuid(UUID.fromString("c9d9f39a-628a-4460-bf74-0d08c18a4fea"))
        val ARGON2D = uuid(UUID.fromString("ef636ddf-8c29-444b-91f7-a9a403e30a0c"))
    }
}
