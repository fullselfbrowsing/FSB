package com.fullselfbrowsing.phone.vault

import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.BadPaddingException
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * Quick task 261216-tr0, TR0-PIN-AT-REST + TR0-CIRCUIT-BREAKER: the phone's real lock-screen PIN at rest. The codec is
 * exercised on the JVM with a plain JCE AES key, since AndroidKeyStore is not available in a unit test; storage, the
 * breaker, and agent-invisibility are exercised with MemoryPrefs; the alias spec and secret discipline are checked
 * against the source. How the session enters the PIN is KeyguardUnlockTest's; this is the key, the storage and the breaker.
 */
class LockPinVaultTest {
    private fun aesKey(): SecretKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()

    @Test
    fun theCodecRoundTripsAsciiDigitsAndHidesThem() {
        val key = aesKey()
        val pin = "013472"
        val text = LockPinVault.encode(key, pin.toByteArray(Charsets.US_ASCII))
        // The stored form is {iv, data} and the base64 never carries the digits in the clear.
        val json = JSONObject(text)
        assertTrue(json.has("iv") && json.has("data"))
        assertFalse(text.contains(pin))
        assertEquals(pin, LockPinVault.decode(key, text).toString(Charsets.US_ASCII))
        // A fresh encode of the same PIN differs: the GCM IV is random each time.
        assertFalse(text == LockPinVault.encode(key, pin.toByteArray(Charsets.US_ASCII)))
    }

    @Test
    fun aTamperedByteFailsToDecryptRatherThanReturningWrongDigits() {
        val key = aesKey()
        val text = LockPinVault.encode(key, "123456".toByteArray(Charsets.US_ASCII))
        val json = JSONObject(text)
        val data = Base64.getDecoder().decode(json.getString("data"))
        data[0] = (data[0].toInt() xor 0x01).toByte()
        val tampered = JSONObject()
            .put("iv", json.getString("iv"))
            .put("data", Base64.getEncoder().encodeToString(data))
            .toString()
        val thrown = runCatching { LockPinVault.decode(key, tampered) }.exceptionOrNull()
        assertTrue("expected a bad tag, got $thrown", thrown is AEADBadTagException || thrown is BadPaddingException)
    }

    @Test
    fun theStoredPinRoundTripsUnderTheReservedKeyAndThenClears() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        assertFalse(LockPinVault.has(prefs))
        assertTrue(LockPinVault.store(prefs, key, "428913".toCharArray()))
        assertTrue(LockPinVault.has(prefs))
        val raw = prefs.getString(LockPinVault.LOCKPIN, null)!!
        val json = JSONObject(raw)
        assertTrue(json.has("iv") && json.has("data"))
        assertFalse("the digits are never stored in the clear", raw.contains("428913"))
        // use() decrypts and hands the digits to the block.
        var seen: String? = null
        assertTrue(LockPinVault.use(prefs, key) { digits -> seen = String(digits); true })
        assertEquals("428913", seen)
        // clear() removes it, and a later use() reads no PIN.
        assertTrue(LockPinVault.clear(prefs))
        assertFalse(LockPinVault.has(prefs))
        assertFalse(LockPinVault.use(prefs, key) { true })
    }

    @Test
    fun anAbsentCorruptOrWrongTypeValueReadsAsNoPin() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        // Absent.
        assertFalse(LockPinVault.use(prefs, key) { true })
        // Present but not JSON: unreadable, so use() is false and never throws.
        prefs.edit().putString(LockPinVault.LOCKPIN, "not json").commit()
        assertFalse(LockPinVault.use(prefs, key) { true })
        // Valid JSON but wrong key / tampered: still false.
        val other = aesKey()
        prefs.edit().putString(LockPinVault.LOCKPIN, LockPinVault.encode(other, "111111".toByteArray(Charsets.US_ASCII))).commit()
        assertFalse(LockPinVault.use(prefs, key) { true })
    }

    @Test
    fun theCircuitBreakerTripsReadsAndResets() {
        val prefs = MemoryPrefs()
        assertFalse(LockPinVault.breakerTripped(prefs))
        assertTrue(LockPinVault.tripBreaker(prefs))
        assertTrue(LockPinVault.breakerTripped(prefs))
        assertTrue(LockPinVault.resetBreaker(prefs))
        assertFalse(LockPinVault.breakerTripped(prefs))
    }

    @Test
    fun storingACorrectedPinReEnablesAutoUnlock() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        LockPinVault.tripBreaker(prefs)
        assertTrue(LockPinVault.breakerTripped(prefs))
        assertTrue(LockPinVault.store(prefs, key, "246810".toCharArray()))
        assertFalse("store() resets the breaker", LockPinVault.breakerTripped(prefs))
    }

    @Test
    fun hasReportsPresentAndValidAndRejectsACorruptValue() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        // Absent: not present.
        assertFalse(LockPinVault.has(prefs, key))
        // Present and valid.
        assertTrue(LockPinVault.store(prefs, key, "428913".toCharArray()))
        assertTrue(LockPinVault.has(prefs, key))
        // Present but undecryptable: reads as NOT set, so Settings never shows "Saved" for a dead PIN (IN-01).
        prefs.edit().putString(LockPinVault.LOCKPIN, "not json").commit()
        assertFalse("a corrupt value is not a valid PIN", LockPinVault.has(prefs, key))
        // The presence-only overload still sees it there — the two now say different, accurate things.
        assertTrue(LockPinVault.has(prefs))
        // Valid JSON under the wrong key: still reads as not set.
        val other = aesKey()
        prefs.edit().putString(LockPinVault.LOCKPIN, LockPinVault.encode(other, "111111".toByteArray(Charsets.US_ASCII))).commit()
        assertFalse(LockPinVault.has(prefs, key))
    }

    @Test
    fun storeValidatesTheLengthAndDigits() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        // Too short (< MIN_PIN): refused, nothing stored (IN-03).
        assertFalse(LockPinVault.store(prefs, key, "123".toCharArray()))
        assertFalse(LockPinVault.has(prefs))
        // Too long (> MAX_PIN): refused — a PIN longer than the real one can never match and would burn an attempt.
        assertFalse(LockPinVault.store(prefs, key, "1".repeat(LockPinVault.MAX_PIN + 1).toCharArray()))
        assertFalse(LockPinVault.has(prefs))
        // A non-digit can never match a numeric bouncer: refused.
        assertFalse(LockPinVault.store(prefs, key, "12a4".toCharArray()))
        assertFalse(LockPinVault.has(prefs))
        // The boundaries store.
        assertTrue(LockPinVault.store(prefs, key, "1".repeat(LockPinVault.MIN_PIN).toCharArray()))
        assertTrue(LockPinVault.store(prefs, key, "1".repeat(LockPinVault.MAX_PIN).toCharArray()))
    }

    @Test
    fun keyGetOrCreateIsSynchronized() {
        // IN-02: the alias get-or-create is guarded so concurrent stores cannot both generate and orphan a ciphertext.
        val source = main("vault/LockPinVault.kt")
        assertTrue(source.contains("private val keyLock = Any()"))
        assertTrue(source.contains("synchronized(keyLock)"))
    }

    @Test
    fun theReservedKeysAreInvisibleToTheAgentVault() {
        val uuid = "12345678-1234-1234-1234-123456789abc"
        val legacy = VaultMigration.legacyKeys(setOf(LockPinVault.LOCKPIN, LockPinVault.TRIPPED, uuid))
        assertEquals("only the dashed-UUID key is a legacy entry", listOf(uuid), legacy)
        for (reserved in listOf(LockPinVault.LOCKPIN, LockPinVault.TRIPPED)) {
            assertTrue("$reserved is the dotted, dash-free shape", reserved.contains('.') && !reserved.contains('-'))
        }
        // The agent's vault surfaces never name the lock PIN, so they can never read or list it.
        for (name in listOf("VaultFillCheck.kt", "VaultIndex.kt", "VaultModel.kt")) {
            val source = main("vault/$name")
            for (needle in listOf("vault.lockpin", "LockPinVault", "lockpin")) {
                assertFalse("$name names $needle", source.contains(needle))
            }
        }
    }

    @Test
    fun theLockPinFileWritesNothingDownAndUsesANoAuthKey() {
        val source = main("vault/LockPinVault.kt")
        for (needle in listOf("EnvelopeCodec", "Log.", "AuditLog", "UsageMeter", "println(", "HandsetState", "bridge.")) {
            assertFalse("LockPinVault.kt names $needle", source.contains(needle))
        }
        // The no-auth key: user auth off, and never unlocked-device-required (which re-locks the key while locked).
        assertTrue(source.contains("setUserAuthenticationRequired(false)"))
        assertFalse(source.contains("setUnlockedDeviceRequired"))
        // The PIN ciphertext lives in the vault prefs, which are already out of backup and transfer; no new store.
        assertTrue(source.contains("PhoneVault.PREFS"))
    }

    @Test
    fun theSettingsSwitchDefaultsOffAndReadsOffInRelease() {
        val source = main("shell/PhoneSettings.kt")
        assertTrue(source.contains("val autoUnlock: Boolean = false"))
        assertTrue(source.contains("const val AUTO_UNLOCK ="))
        assertTrue(source.contains(".putBoolean(AUTO_UNLOCK, autoUnlock)"))
        assertTrue(source.contains("autoUnlock = debug && orDefault(d.autoUnlock) { getBoolean(AUTO_UNLOCK, d.autoUnlock) }"))
    }

    private fun main(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/$relative").readText()
    }
}
