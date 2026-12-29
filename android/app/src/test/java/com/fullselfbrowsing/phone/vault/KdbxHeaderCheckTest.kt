package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.database.Credentials
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.util.UUID

/** FSB's header refusals, before any key derivation runs. */
class KdbxHeaderCheckTest {
    private val big = 4L * 1024 * 1024 * 1024

    // ---- Fixtures -------------------------------------------------------------

    @Test fun everyFixtureIsAcceptedForImportWithWhatFsbReadsInIt() {
        val expected = mapOf(
            "/kdbx/fsb-export.kdbx" to Triple("4.0", "aes", "argon2d"),
            "/kdbx/kdbxweb/Argon2.kdbx" to Triple("4.0", "aes", "argon2d"),
            "/kdbx/kdbxweb/Argon2id.kdbx" to Triple("4.0", "aes", "argon2id"),
            "/kdbx/kdbxweb/Argon2ChaCha.kdbx" to Triple("4.0", "chacha20", "argon2d"),
            "/kdbx/kdbxweb/KDBX4.1.kdbx" to Triple("4.1", "aes", "aes"),
            "/kdbx/kdbxweb/KeyV2.kdbx" to Triple("3.1", "aes", "aes"),
            "/kdbx/keepassxc/keepassxc-password.kdbx" to Triple("4.1", "aes", "aes"),
            "/kdbx/keepassxc/keepassxc-keyfile.kdbx" to Triple("3.1", "aes", "aes"),
        )
        for ((path, info) in expected) {
            val verdict = KdbxHeaderCheck.check(resource(path), own = false, maxArgon2Bytes = big)
            assertTrue("$path: $verdict", verdict is KdbxHeaderCheck.Verdict.Ok)
            val header = (verdict as KdbxHeaderCheck.Verdict.Ok).info
            assertEquals(path, info, Triple(header.version, header.cipher, header.kdf.name))
        }
    }

    @Test fun inOwnFileModeOnlyAFileThePhoneWroteIsAccepted() {
        val own = VaultFile.encode(VaultFile.create(ByteArray(32) { 1 }, KeyCopies()))
        val verdict = KdbxHeaderCheck.check(own, own = true)
        assertTrue("$verdict", verdict is KdbxHeaderCheck.Verdict.Ok)
        val info = (verdict as KdbxHeaderCheck.Verdict.Ok).info
        assertEquals("4.0", info.version)
        assertEquals("aes", info.cipher)
        assertEquals(KdfInfo(name = "aes", rounds = 1), info.kdf)
        for (path in listOf(
            "/kdbx/fsb-export.kdbx", "/kdbx/kdbxweb/Argon2.kdbx", "/kdbx/kdbxweb/Argon2id.kdbx",
            "/kdbx/kdbxweb/Argon2ChaCha.kdbx", "/kdbx/kdbxweb/KDBX4.1.kdbx", "/kdbx/kdbxweb/KeyV2.kdbx",
            "/kdbx/keepassxc/keepassxc-password.kdbx", "/kdbx/keepassxc/keepassxc-keyfile.kdbx",
        )) {
            assertRefused(path, "unexpected_header", KdbxHeaderCheck.check(resource(path), own = true, maxArgon2Bytes = big))
        }
        assertRefused("1001 rounds", "unexpected_header", check(header(kdf = aesKdf(1001)), own = true))
        assertRefused("ChaCha20 at 1 round is FSB's too", null, check(header(cipher = CHACHA20, kdf = aesKdf(1)), own = true))
    }

    @Test fun compressedIsTheHeadersGzipFlag() {
        for (path in listOf("/kdbx/keepassxc/keepassxc-password.kdbx", "/kdbx/keepassxc/keepassxc-keyfile.kdbx")) {
            val info = (KdbxHeaderCheck.check(resource(path), own = false, maxArgon2Bytes = big) as KdbxHeaderCheck.Verdict.Ok).info
            assertTrue(path, info.compressed)
        }
        val own = VaultFile.encode(VaultFile.create(ByteArray(32) { 1 }, KeyCopies()))
        assertTrue((KdbxHeaderCheck.check(own, own = true) as KdbxHeaderCheck.Verdict.Ok).info.compressed)
        assertTrue((check(header(compression = 1)) as KdbxHeaderCheck.Verdict.Ok).info.compressed)
        assertFalse((check(header(compression = 0)) as KdbxHeaderCheck.Verdict.Ok).info.compressed)
    }

    // ---- Crafted headers --------------------------------------------------------

    @Test fun signaturesAndVersionsAreRefusedAsKdbxwebRefusesThem() {
        assertRefused("ok", null, check(header()))
        assertRefused("zip", "not_kdbx", check(byteArrayOf(0x50, 0x4B, 3, 4, 20, 0, 0, 0, 8, 0)))
        assertRefused("KDBX 2", "not_kdbx", check(header(signature2 = 0xB54BFB65L)))
        assertRefused("4.2", "version", check(header(minor = 2)))
        assertRefused("5.0", "version", check(header(major = 5, minor = 0)))
        assertRefused("2.0", "version", check(header(major = 2, minor = 0)))
        assertRefused("3.2", "version", check(header(major = 3, minor = 2)))
        assertRefused("7 bytes", "corrupt", check(ByteArray(7)))
        assertRefused("truncated", "corrupt", check(header().copyOf(40)))
        assertRefused("no KDF", "corrupt", check(header(kdf = null)))
        assertRefused("unknown field", "corrupt", check(header(extra = listOf(13 to ByteArray(4)))))
        assertRefused("compression 2", "kdf", check(header(compression = 2)))
        assertRefused("short cipher id", "cipher", check(header(cipher = ByteArray(15))))
        assertRefused("dictionary version 2", "version", check(header(kdf = variants(major = 2) { bytes("\$UUID", AES_KDF); u64("R", 1) })))
    }

    @Test fun theDictionaryVersionIsTakenOnlyWhereFsbsEngineAndKotpassBothTakeIt() {
        fun dictionary(major: Int, minor: Int = 0) =
            check(header(kdf = variants(major = major, minor = minor) { bytes("\$UUID", AES_KDF); u64("R", 1) }))
        // kdbxweb refuses a major of 0; kotpass would read it.
        assertRefused("dictionary 0.0", "version", dictionary(0))
        assertRefused("dictionary 0.1", "version", dictionary(0, minor = 1))
        // kotpass compares signed shorts, so it would read 0x80 to 0xFF; kdbxweb refuses them.
        assertRefused("dictionary 0x80", "version", dictionary(0x80))
        assertRefused("dictionary 0xFF", "version", dictionary(0xFF))
        assertRefused("dictionary 2", "version", dictionary(2))
        // Both read major 1 and ignore the minor byte.
        assertRefused("dictionary 1.0", null, dictionary(1))
        assertRefused("dictionary 1.255", null, dictionary(1, minor = 0xFF))
        assertRefused("over 25 MiB", "too_large", check(header() + ByteArray(25 * 1024 * 1024)))
    }

    @Test fun ciphersFsbCannotReadAreRefusedBeforeTheKdfIsLookedAt() {
        assertRefused("Twofish", "cipher", check(header(cipher = TWOFISH)))
        assertRefused("Twofish over every limit", "cipher", check(header(cipher = TWOFISH, kdf = argon2(memory = Long.MAX_VALUE))))
        assertRefused("unknown cipher", "cipher", check(header(cipher = uuid(UUID.randomUUID()))))
        assertRefused("ChaCha20", null, check(header(cipher = CHACHA20)))
    }

    @Test fun kdfParametersOverFsbsLimitsAreRefused() {
        assertRefused("AES rounds 1e9", null, check(header(kdf = aesKdf(1_000_000_000))))
        assertRefused("AES rounds over 1e9", "kdf_limits", check(header(kdf = aesKdf(1_000_000_001))))
        assertRefused("AES rounds 2^64-1", "kdf_limits", check(header(kdf = aesKdf(-1))))
        assertRefused("AES rounds 0", "corrupt", check(header(kdf = aesKdf(0))))
        assertRefused("AES rounds missing", "corrupt", check(header(kdf = variants { bytes("\$UUID", AES_KDF) })))
        assertRefused("Argon2 at 1 GiB", null, check(header(kdf = argon2(memory = 1L shl 30))))
        assertRefused("Argon2 over 1 GiB", "kdf_limits", check(header(kdf = argon2(memory = (1L shl 30) + 1024))))
        assertRefused("Argon2 iterations 100", null, check(header(kdf = argon2(iterations = 100))))
        assertRefused("Argon2 iterations 101", "kdf_limits", check(header(kdf = argon2(iterations = 101))))
        assertRefused("Argon2 lanes 16", null, check(header(kdf = argon2(lanes = 16))))
        assertRefused("Argon2 lanes 17", "kdf_lanes", check(header(kdf = argon2(lanes = 17))))
        assertRefused("Argon2 lanes 0", "corrupt", check(header(kdf = argon2(lanes = 0))))
        assertRefused("Argon2 0x10", "argon2_version", check(header(kdf = argon2(version = 0x10))))
        assertRefused("Argon2 0x14", "argon2_version", check(header(kdf = argon2(version = 0x14))))
        assertRefused("Argon2 no version", "corrupt", check(header(kdf = argon2(version = null))))
        assertRefused("Argon2 with K", "kdf", check(header(kdf = argon2(extra = { bytes("K", ByteArray(8)) }))))
        assertRefused("Argon2 with A", "kdf", check(header(kdf = argon2(extra = { bytes("A", ByteArray(0)) }))))
        assertRefused("Argon2id", null, check(header(kdf = argon2(variant = ARGON2ID))))
        assertRefused("unknown KDF", "kdf", check(header(kdf = variants { bytes("\$UUID", uuid(UUID.randomUUID())) })))
        assertRefused("no KDF id", "kdf", check(header(kdf = variants { u64("R", 1) })))
    }

    @Test fun theDeviceGateRefusesArgon2MemoryOverItsShareOfTheHeapAfterFsbsLimits() {
        val sixtyFour = header(kdf = argon2(memory = 64L * 1024 * 1024))
        assertRefused("fits", null, KdbxHeaderCheck.check(sixtyFour, own = false, maxArgon2Bytes = 128L * 1024 * 1024))
        assertRefused("too big here", "kdf_limits", KdbxHeaderCheck.check(sixtyFour, own = false, maxArgon2Bytes = 32L * 1024 * 1024))
        // FSB's own limit answers first.
        val lanes = header(kdf = argon2(memory = 64L * 1024 * 1024, lanes = 17))
        assertRefused("lanes first", "kdf_lanes", KdbxHeaderCheck.check(lanes, own = false, maxArgon2Bytes = 1024))
        // The gate is for Argon2 only.
        assertRefused("AES", null, KdbxHeaderCheck.check(header(kdf = aesKdf(1000)), own = false, maxArgon2Bytes = 1))
    }

    @Test fun theArgon2AllowanceIsHalfTheHeapLessThreeTimesTheFile() {
        val mib = 1024L * 1024
        assertEquals(256 * mib - 75 * mib, KdbxHeaderCheck.argon2Allowance((25 * mib).toInt(), maxMemory = 512 * mib))
        assertEquals(64 * mib, KdbxHeaderCheck.argon2Allowance(0, maxMemory = 128 * mib))
        assertEquals(0L, KdbxHeaderCheck.argon2Allowance(Int.MAX_VALUE, maxMemory = 64 * mib))
        // The default is the allowance for the file's own size on this heap.
        val sixtyFour = header(kdf = argon2(memory = 64 * mib))
        val fits = KdbxHeaderCheck.argon2Allowance(sixtyFour.size, maxMemory = 128 * mib + 6L * sixtyFour.size)
        assertEquals(64 * mib, fits)
        assertRefused("fits", null, KdbxHeaderCheck.check(sixtyFour, own = false, maxArgon2Bytes = fits))
        assertRefused("one byte short", "kdf_limits", KdbxHeaderCheck.check(sixtyFour, own = false, maxArgon2Bytes = fits - 1))
        val heap = Runtime.getRuntime().maxMemory()
        assertEquals(heap / 2 - 3L * sixtyFour.size, KdbxHeaderCheck.argon2Allowance(sixtyFour.size))
    }

    @Test fun aRefusedHeaderNeverReachesTheDecoder() {
        var calls = 0
        val decoder = { _: ByteArray, _: Credentials -> calls += 1; error("the KDF ran") }
        val credentials = Credentials.from(EncryptedValue.fromString("x"))
        for ((bytes, reason) in listOf(
            header(cipher = TWOFISH) to "cipher",
            header(kdf = argon2(memory = 8L * 1024 * 1024 * 1024)) to "kdf_limits",
            header(minor = 2) to "version",
        )) {
            try {
                VaultFile.decode(bytes, credentials, own = false, decoder = decoder)
                fail("decoded a refused header")
            } catch (refused: VaultUnreadable) {
                assertEquals(reason, refused.reason)
            }
        }
        assertEquals(0, calls)
        try {
            VaultFile.decode(header(), credentials, own = false, decoder = decoder)
            fail("the decoder's failure was lost")
        } catch (refused: VaultUnreadable) {
            assertEquals("corrupt", refused.reason)
        }
        assertEquals("an accepted header reaches the decoder", 1, calls)
        val imported = header(kdf = aesKdf(60_000))
        assertTrue(KdbxHeaderCheck.check(imported, own = false) is KdbxHeaderCheck.Verdict.Ok)
        assertFalse(KdbxHeaderCheck.check(imported, own = true) is KdbxHeaderCheck.Verdict.Ok)
        try {
            VaultFile.decode(imported, credentials, own = true, decoder = decoder)
            fail("decoded a header that is not the phone's own")
        } catch (refused: VaultUnreadable) {
            assertEquals("unexpected_header", refused.reason)
        }
        assertEquals(1, calls)
    }

    // ---- Helpers ------------------------------------------------------------------

    private fun check(bytes: ByteArray, own: Boolean = false) = KdbxHeaderCheck.check(bytes, own, maxArgon2Bytes = big)

    private fun assertRefused(label: String, reason: String?, verdict: KdbxHeaderCheck.Verdict) {
        if (reason == null) {
            assertTrue("$label: $verdict", verdict is KdbxHeaderCheck.Verdict.Ok)
        } else {
            assertEquals(label, KdbxHeaderCheck.Verdict.Refused(reason), verdict)
        }
    }

    private fun resource(path: String): ByteArray = javaClass.getResourceAsStream(path)!!.use { it.readBytes() }

    private class Out {
        val bytes = ByteArrayOutputStream()
        fun u8(value: Int) = bytes.write(value)
        fun u16(value: Int) { u8(value and 0xFF); u8((value shr 8) and 0xFF) }
        fun u32(value: Long) { u16((value and 0xFFFF).toInt()); u16(((value shr 16) and 0xFFFF).toInt()) }
        fun u64(value: Long) { u32(value and 0xFFFFFFFFL); u32((value ushr 32) and 0xFFFFFFFFL) }
        fun raw(value: ByteArray) = bytes.write(value)
    }

    private class Variants(val out: Out) {
        private fun key(type: Int, name: String, length: Int) {
            out.u8(type)
            val key = name.toByteArray()
            out.u32(key.size.toLong())
            out.raw(key)
            out.u32(length.toLong())
        }
        fun u32(name: String, value: Long) { key(0x04, name, 4); out.u32(value) }
        fun u64(name: String, value: Long) { key(0x05, name, 8); out.u64(value) }
        fun bytes(name: String, value: ByteArray) { key(0x42, name, value.size); out.raw(value) }
    }

    private fun variants(major: Int = 1, minor: Int = 0, block: Variants.() -> Unit): ByteArray {
        val out = Out()
        out.u8(minor)
        out.u8(major)
        Variants(out).block()
        out.u8(0)
        return out.bytes.toByteArray()
    }

    private fun aesKdf(rounds: Long) = variants {
        bytes("\$UUID", AES_KDF)
        u64("R", rounds)
        bytes("S", ByteArray(32))
    }

    private fun argon2(
        memory: Long = 64L * 1024 * 1024,
        iterations: Long = 2,
        lanes: Long = 2,
        version: Long? = 0x13,
        variant: ByteArray = ARGON2D,
        extra: Variants.() -> Unit = {},
    ) = variants {
        bytes("\$UUID", variant)
        bytes("S", ByteArray(32))
        u32("P", lanes)
        u64("M", memory)
        u64("I", iterations)
        version?.let { u32("V", it) }
        extra()
    }

    private fun header(
        signature2: Long = 0xB54BFB67L,
        major: Int = 4,
        minor: Int = 0,
        cipher: ByteArray = AES,
        compression: Long = 1,
        kdf: ByteArray? = aesKdf(1),
        extra: List<Pair<Int, ByteArray>> = emptyList(),
    ): ByteArray {
        val out = Out()
        out.u32(0x9AA2D903L)
        out.u32(signature2)
        out.u16(minor)
        out.u16(major)
        fun field(id: Int, value: ByteArray) {
            out.u8(id)
            if (major >= 4) out.u32(value.size.toLong()) else out.u16(value.size)
            out.raw(value)
        }
        field(2, cipher)
        field(3, Out().apply { u32(compression) }.bytes.toByteArray())
        field(4, ByteArray(32))
        field(7, ByteArray(16))
        kdf?.let { field(11, it) }
        extra.forEach { (id, value) -> field(id, value) }
        field(0, byteArrayOf(13, 10, 13, 10))
        out.raw(ByteArray(64) { it.toByte() })
        return out.bytes.toByteArray()
    }

    private companion object {
        fun uuid(value: UUID): ByteArray =
            ByteBuffer.allocate(16).putLong(value.mostSignificantBits).putLong(value.leastSignificantBits).array()

        val AES = uuid(UUID.fromString("31c1f2e6-bf71-4350-be58-05216afc5aff"))
        val CHACHA20 = uuid(UUID.fromString("d6038a2b-8b6f-4cb5-a524-339a31dbb59a"))
        val TWOFISH = uuid(UUID.fromString("ad68f29f-576f-4bb9-a36a-d47af965346c"))
        val AES_KDF = uuid(UUID.fromString("c9d9f39a-628a-4460-bf74-0d08c18a4fea"))
        val ARGON2D = uuid(UUID.fromString("ef636ddf-8c29-444b-91f7-a9a403e30a0c"))
        val ARGON2ID = uuid(UUID.fromString("9e298b19-56db-4773-b23d-fc3ec6f0a1e6"))
    }
}
