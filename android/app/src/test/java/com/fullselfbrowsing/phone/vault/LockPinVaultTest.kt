package com.fullselfbrowsing.phone.vault

import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.BadPaddingException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * Quick task 261216-tr0, TR0-PIN-AT-REST + TR0-CIRCUIT-BREAKER, and plan 2's revision R2: the one locked-usable copy of
 * the vault's Lock screen PIN entry. The codec is exercised on the JVM with a plain JCE AES key, since AndroidKeyStore
 * is not available in a unit test; the reconcile (sync), the breaker and agent-invisibility are exercised with
 * MemoryPrefs; the copy's one writer, its clears and the alias spec are checked against the source, over code lines
 * only. How the session enters the PIN is KeyguardUnlockTest's; this is the key, the copy and the breaker.
 */
class LockPinVaultTest {
    private fun aesKey(): SecretKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()

    private fun sync(prefs: SharedPreferences, key: SecretKey, pin: String?, ownerSaved: Boolean = false): Boolean =
        LockPinVault.sync(prefs, { key }, pin?.toCharArray(), ownerSaved)

    private fun stored(prefs: SharedPreferences): String? = prefs.getString(LockPinVault.LOCKPIN, null)

    private fun pinIn(prefs: SharedPreferences, key: SecretKey): String? {
        var seen: String? = null
        LockPinVault.use(prefs, key) { digits -> seen = String(digits); true }
        return seen
    }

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
    fun aValidPinWritesAnEncryptedCopyThatUseReadsBackAndClearRemoves() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        assertFalse(LockPinVault.has(prefs))
        assertTrue(sync(prefs, key, "428913"))
        assertTrue(LockPinVault.has(prefs))
        val raw = stored(prefs)!!
        val json = JSONObject(raw)
        assertTrue(json.has("iv") && json.has("data"))
        assertFalse("the digits are never stored in the clear", raw.contains("428913"))
        // use() decrypts and hands the digits to the block.
        assertEquals("428913", pinIn(prefs, key))
        // clear() removes it, and a later use() reads no PIN.
        assertTrue(LockPinVault.clear(prefs))
        assertFalse(LockPinVault.has(prefs))
        assertFalse(LockPinVault.use(prefs, key) { true })
    }

    @Test
    fun theSamePinLeavesTheCopyAsItIsAndADifferentOneRewritesIt() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        assertTrue(sync(prefs, key, "428913"))
        val first = stored(prefs)
        // The same digits: nothing is written, so the ciphertext (with its random IV) is the very same string.
        assertTrue(sync(prefs, key, "428913"))
        assertEquals(first, stored(prefs))
        // Different digits: a new ciphertext, which reads back as them.
        assertTrue(sync(prefs, key, "55667788"))
        assertNotEquals(first, stored(prefs))
        assertEquals("55667788", pinIn(prefs, key))
        // The caller's array is the caller's to zero; sync leaves it as it was.
        val pin = "123456".toCharArray()
        assertTrue(LockPinVault.sync(prefs, { key }, pin, false))
        assertEquals("123456", String(pin))
    }

    @Test
    fun anAbsentOrInvalidPinClearsTheCopyAndNeverTouchesTheBreakerOrTheKey() {
        val key = aesKey()
        for (pin in listOf(null, "123", "1".repeat(DevicePinEntry.MAX_DIGITS + 1), "12a4", " 1234", "")) {
            val prefs = MemoryPrefs()
            assertTrue(sync(prefs, key, "428913"))
            LockPinVault.tripBreaker(prefs)
            var asked = 0
            assertTrue("$pin", LockPinVault.sync(prefs, { asked++; key }, pin?.toCharArray(), false))
            assertFalse("$pin leaves no copy", LockPinVault.has(prefs))
            assertTrue("$pin leaves the breaker", LockPinVault.breakerTripped(prefs))
            assertEquals("$pin asks the key nothing", 0, asked)
            // With no copy there is nothing to clear, and still nothing is asked.
            assertTrue(LockPinVault.sync(prefs, { asked++; key }, pin?.toCharArray(), true))
            assertEquals(0, asked)
            assertTrue("an owner's save with no valid PIN keeps the breaker", LockPinVault.breakerTripped(prefs))
        }
    }

    @Test
    fun theBoundariesWriteAndMatchTheEntrysOwnRule() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        assertEquals(DevicePinEntry.MIN_DIGITS, LockPinVault.MIN_PIN)
        assertEquals(DevicePinEntry.MAX_DIGITS, LockPinVault.MAX_PIN)
        assertTrue(sync(prefs, key, "1".repeat(LockPinVault.MIN_PIN)))
        assertEquals("1".repeat(LockPinVault.MIN_PIN), pinIn(prefs, key))
        assertTrue(sync(prefs, key, "1".repeat(LockPinVault.MAX_PIN)))
        assertEquals("1".repeat(LockPinVault.MAX_PIN), pinIn(prefs, key))
        // Fullwidth digits are not ASCII digits: no copy.
        assertTrue(sync(prefs, key, "１２３４"))
        assertFalse(LockPinVault.has(prefs))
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
    fun onlyTheOwnersSaveWithAValidPinResetsTheBreaker() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        assertTrue(sync(prefs, key, "246810"))
        LockPinVault.tripBreaker(prefs)
        // A reconcile that is not the owner's save keeps it, the copy unchanged.
        val before = stored(prefs)
        assertTrue(sync(prefs, key, "246810", ownerSaved = false))
        assertTrue(LockPinVault.breakerTripped(prefs))
        assertTrue(sync(prefs, key, "13579", ownerSaved = false))
        assertTrue(LockPinVault.breakerTripped(prefs))
        // The owner's save resets it, even when the PIN is the one already kept, and keeps that ciphertext.
        assertTrue(sync(prefs, key, "246810", ownerSaved = false))
        val kept = stored(prefs)
        assertNotEquals(before, kept)
        assertTrue(sync(prefs, key, "246810", ownerSaved = true))
        assertFalse("the owner's save resets the breaker", LockPinVault.breakerTripped(prefs))
        assertEquals(kept, stored(prefs))
        // And with a changed PIN, in the same commit as the copy.
        LockPinVault.tripBreaker(prefs)
        assertTrue(sync(prefs, key, "97531", ownerSaved = true))
        assertFalse(LockPinVault.breakerTripped(prefs))
        assertEquals("97531", pinIn(prefs, key))
        // The owner's save with no valid PIN keeps it, and clears the copy.
        LockPinVault.tripBreaker(prefs)
        assertTrue(sync(prefs, key, null, ownerSaved = true))
        assertTrue(LockPinVault.breakerTripped(prefs))
        assertFalse(LockPinVault.has(prefs))
    }

    @Test
    fun hasReportsPresentAndValidAndRejectsACorruptValue() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        // Absent: not present.
        assertFalse(LockPinVault.has(prefs, key))
        // Present and valid.
        assertTrue(sync(prefs, key, "428913"))
        assertTrue(LockPinVault.has(prefs, key))
        // Present but undecryptable: reads as NOT set, so Settings never shows "Saved" for a dead PIN (IN-01).
        prefs.edit().putString(LockPinVault.LOCKPIN, "not json").commit()
        assertFalse("a corrupt value is not a valid PIN", LockPinVault.has(prefs, key))
        // The presence-only overload still sees it there; the two say different, accurate things.
        assertTrue(LockPinVault.has(prefs))
        // Valid JSON under the wrong key: still reads as not set.
        val other = aesKey()
        prefs.edit().putString(LockPinVault.LOCKPIN, LockPinVault.encode(other, "111111".toByteArray(Charsets.US_ASCII))).commit()
        assertFalse(LockPinVault.has(prefs, key))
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

    /** W1: a key that cannot be had leaves no copy, never the old one, and leaves the breaker as it is. */
    @Test
    fun aKeyThatThrowsLeavesNoCopy() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        assertTrue(sync(prefs, key, "428913"))
        LockPinVault.tripBreaker(prefs)
        for (ownerSaved in listOf(false, true)) {
            assertTrue(sync(prefs, key, "428913"))
            assertFalse(LockPinVault.sync(prefs, { throw IllegalStateException("keystore") }, "55667788".toCharArray(), ownerSaved))
            assertFalse(LockPinVault.has(prefs))
            assertTrue(LockPinVault.breakerTripped(prefs))
            // Even the same PIN cannot be proven to be held without the key, so it goes too.
            assertTrue(sync(prefs, key, "428913"))
            assertFalse(LockPinVault.sync(prefs, { throw IllegalStateException("keystore") }, "428913".toCharArray(), ownerSaved))
            assertFalse(LockPinVault.has(prefs))
            assertTrue(LockPinVault.breakerTripped(prefs))
        }
    }

    /** W1: a copy that will not decrypt is never kept: replaced when the key works, removed when it throws. */
    @Test
    fun aCorruptCopyIsReplacedOrRemovedNeverKept() {
        val key = aesKey()
        val corrupt = listOf("not json", LockPinVault.encode(aesKey(), "428913".toByteArray(Charsets.US_ASCII)))
        for (bad in corrupt) {
            val works = MemoryPrefs()
            works.edit().putString(LockPinVault.LOCKPIN, bad).commit()
            assertTrue(sync(works, key, "428913"))
            assertNotEquals(bad, stored(works))
            assertEquals("428913", pinIn(works, key))

            val throws = MemoryPrefs()
            throws.edit().putString(LockPinVault.LOCKPIN, bad).commit()
            assertFalse(LockPinVault.sync(throws, { throw IllegalStateException("keystore") }, "428913".toCharArray(), false))
            assertFalse(LockPinVault.has(throws))
        }
    }

    /**
     * I-d: Android's commit changes the prefs in memory and keeps the change when its disk write fails, answering false.
     * A changed PIN whose commit answers that leaves no copy, removed in its own commit, and sync says false.
     */
    @Test
    fun aCommitThatFailsLeavesNoCopy() {
        val key = aesKey()
        // No copy before.
        val fresh = FirstCommitFails()
        assertFalse(LockPinVault.sync(fresh, { key }, "428913".toCharArray(), false))
        assertFalse(LockPinVault.has(fresh))
        assertEquals(2, fresh.commits)
        // An older copy before: it does not survive either.
        val older = FirstCommitFails()
        older.inner.edit().putString(LockPinVault.LOCKPIN, LockPinVault.encode(key, "111111".toByteArray(Charsets.US_ASCII))).commit()
        older.inner.edit().putBoolean(LockPinVault.TRIPPED, true).commit()
        assertFalse(LockPinVault.sync(older, { key }, "428913".toCharArray(), false))
        assertFalse(LockPinVault.has(older))
        assertTrue(LockPinVault.breakerTripped(older))
        assertEquals(2, older.commits)
    }

    @Test
    fun keyGetOrCreateIsSynchronized() {
        // IN-02: the alias get-or-create is guarded so concurrent writers cannot both generate and orphan a ciphertext.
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
        // The agent's vault surfaces, the entry's pure model and the run's order never name the copy, so they can never
        // read or list it.
        for (name in listOf("VaultFillCheck.kt", "VaultIndex.kt", "VaultModel.kt", "DevicePinEntry.kt", "VaultSequence.kt")) {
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

    /**
     * I4, W-G: the copy has one writer, reached only from the run's reconcile, and its clears are the ones P-05 names.
     * Every count is of code lines, comment lines excluded.
     */
    @Test
    fun theCopyHasOneWriterReachedOnlyFromTheRunsReconcile() {
        val pinFile = codeLines(main("vault/LockPinVault.kt"))
        assertTrue(pinFile.none { it.contains("fun store(") })
        assertFalse(pinFile.any { it.contains("fun resetBreaker(context: Context)") })
        assertEquals(1, pinFile.count { it.contains("putString(LOCKPIN") })
        assertTrue(pinFile.any { it.contains("fun sync(context: Context, pin: CharArray?, ownerSaved: Boolean): Boolean") })
        assertTrue(pinFile.any { it.contains("MessageDigest.isEqual(") })

        // Across main: one writer of the copy, one sync call and one clear call, both in VaultStore.kt.
        val mainCode = mainFiles().associate { it.name to codeLines(it.readText()) }
        val writers = mainCode.filterValues { lines -> lines.any { Regex("""putString\([^)]*LOCKPIN""").containsMatchIn(it) } }.keys
        assertEquals(setOf("LockPinVault.kt"), writers)
        for (call in listOf("LockPinVault.sync(", "LockPinVault.clear(")) {
            val at = mainCode.flatMap { (name, lines) -> lines.filter { it.contains(call) }.map { name } }
            assertEquals(call, listOf("VaultStore.kt"), at)
        }
        assertEquals(1, mainCode.values.sumOf { lines -> lines.count { it.contains("VaultFile.save(") } })

        // The ports: only a debug build reads a PIN out of db, and its digits are zeroed.
        val store = main("vault/VaultStore.kt")
        val ports = store.substringAfter("private fun ports(context: Context, cipher: Cipher): VaultPorts {").substringBefore("\n    }\n")
        assertTrue(ports.contains("override fun syncDevicePin(db: KeePassDatabase, ownerSaved: Boolean) {"))
        assertTrue(ports.contains("DevicePinEntry.pinFor(BuildConfig.DEBUG, VaultFile.views(db))"))
        assertTrue(ports.contains("pin?.fill('\\u0000')"))
        assertTrue(ports.indexOf("LockPinVault.sync(context, pin, ownerSaved)") in 0 until ports.indexOf("pin?.fill('\\u0000')"))
        // The reset's one commit takes the copy with the key and the index.
        val clear = store.substringAfter("override fun clearState(): Boolean = prefs.edit()").substringBefore(".commit()")
        assertTrue(clear.contains(".remove(VaultIndex.KEY)"))
        assertTrue(clear.contains(".remove(LockPinVault.LOCKPIN)"))
        assertFalse(clear.contains("TRIPPED"))
        // A lost key clears it, on the vault thread: the key step, the tab's recovery read and a fill's probe.
        val op = store.substringAfter("fun operationCipher(context: Context, write: Boolean, allowPrompt: Boolean)").substringBefore("\n    }\n")
        assertTrue(op.contains("val step = when (choice) {"))
        assertTrue(op.indexOf("if (lostKeyForgetsCopy(step)) forgetDevicePin(context)") in 0 until op.indexOf("return step"))
        val recovery = store.substringAfter("fun recoveryStep(context: Context): VaultRecovery.Step").substringBefore("\n\n")
        assertTrue(recovery.contains(".also { if (lostRecoveryForgetsCopy(it)) forgetDevicePin(context) }"))
        val probe = store.substringAfter("fun probeFill(context: Context, done: (String?) -> Unit) {").substringBefore("\n    }\n")
        val forget = probe.indexOf("if (lostFillForgetsCopy(code)) forgetDevicePin(app)")
        assertTrue(forget in probe.indexOf("probeCode(") until probe.indexOf("main.post { done(code) }"))
        val forgets = store.substringAfter("private fun forgetDevicePin(context: Context) {").substringBefore("\n    }\n")
        assertTrue(forgets.contains("executor.execute"))
        assertTrue(forgets.contains("LockPinVault.clear(app)"))
        assertEquals(4, codeLines(store).count { it.contains("forgetDevicePin(") && !it.contains("private fun forgetDevicePin(") })
        // The tab's unlock-time open: no prompt, no change, and no vault at all clears the copy.
        val reconcile = store.substringAfter("fun reconcileDevicePin(context: Context, done: () -> Unit) {").substringBefore("\n    }\n")
        assertTrue(reconcile.contains("runUnprompted(app, write = false, op = { OpResult(Unit) })"))
        assertTrue(reconcile.contains("if (noVaultForgetsCopy(outcome)) forgetDevicePin(app)"))
        assertTrue(reconcile.indexOf("forgetDevicePin(app)") < reconcile.indexOf("done()"))

        // The run: one reconcile, first in its finally, from the database the file holds.
        val sequence = main("vault/VaultSequence.kt")
        val code = codeLines(sequence)
        assertEquals(1, code.count { it.contains("ports.syncDevicePin(") })
        assertEquals(1, code.count { it.contains("ports.writeFile(") })
        assertEquals(1, code.count { it.contains("sync(ports, ") })
        assertEquals(1, code.count { it.contains("held = opened") })
        assertEquals(1, code.count { it.contains("held = changed") })
        assertEquals(1, code.count { it.contains("ownerSaved = answer.devicePinSaved") })
        val run = sequence.substringAfter("    fun <T> run(").substringBefore("\n    }\n")
        assertTrue(run.indexOf("held = changed") > run.indexOf("ports.writeFile("))
        assertTrue(run.indexOf("ownerSaved = answer.devicePinSaved") > run.indexOf("ports.writeFile("))
        val end = run.substringAfter("} finally {").lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }
        assertEquals(listOf("held?.let { sync(ports, it, ownerSaved) }", "key?.fill(0)", "copies.close()", "}"), end)
        val swallow = sequence.substringAfter("private fun sync(ports: VaultPorts, db: KeePassDatabase, ownerSaved: Boolean) {")
            .substringBefore("\n    }\n")
        for (caught in listOf("catch (_: Exception)", "catch (_: OutOfMemoryError)", "catch (_: StackOverflowError)")) {
            assertTrue(caught, swallow.contains(caught))
        }
    }

    /** P-05: only a lost key clears the copy; a locked phone, or a Keystore that did not answer, never does. */
    @Test
    fun onlyALostKeyClearsTheCopy() {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        for (failure in VaultFailure.entries) {
            assertEquals("$failure", failure == VaultFailure.KeyLost, lostKeyForgetsCopy(KeyStep.Blocked(failure)))
        }
        assertFalse(lostKeyForgetsCopy(KeyStep.Blocked(VaultFailure.DeviceLocked)))
        assertFalse(lostKeyForgetsCopy(KeyStep.Refused))
        for (wrapping in listOf(true, false)) for (prompt in listOf(true, false)) {
            assertFalse(lostKeyForgetsCopy(KeyStep.Ready(cipher, wrapping, prompt)))
        }

        for (step in VaultRecovery.Step.entries) {
            assertEquals("$step", step != VaultRecovery.Step.None, lostRecoveryForgetsCopy(step))
        }

        assertTrue(lostFillForgetsCopy("vault_key_invalidated"))
        for (code in listOf("vault_unavailable", "vault_unreadable", "vault_update_pending", "vault_needs_screen_lock", null)) {
            assertFalse("$code", lostFillForgetsCopy(code))
        }
        // No fill failure's own code is the lost version-1 key, a locked phone's least of all.
        for (failure in VaultFailure.entries) assertFalse("$failure", lostFillForgetsCopy(fillCode(failure)))

        // The tab's unlock-time open clears it only when there is no vault key at all.
        for (failure in VaultFailure.entries) {
            assertEquals("$failure", failure == VaultFailure.NoKey, noVaultForgetsCopy(Outcome.Failed(failure)))
        }
        assertFalse(noVaultForgetsCopy(Outcome.Done(Unit)))
    }

    @Test
    fun theSettingsSwitchDefaultsOffAndReadsOffInRelease() {
        val source = main("shell/PhoneSettings.kt")
        assertTrue(source.contains("val autoUnlock: Boolean = false"))
        assertTrue(source.contains("const val AUTO_UNLOCK ="))
        assertTrue(source.contains(".putBoolean(AUTO_UNLOCK, autoUnlock)"))
        assertTrue(source.contains("autoUnlock = debug && orDefault(d.autoUnlock) { getBoolean(AUTO_UNLOCK, d.autoUnlock) }"))
    }

    /**
     * MemoryPrefs whose first commit applies its change and then answers false, as Android's commit does when its disk
     * write fails; later commits answer true. Its editor's putString, remove and commit return the wrapper.
     */
    private class FirstCommitFails(val inner: MemoryPrefs = MemoryPrefs()) : SharedPreferences by inner {
        var commits = 0

        override fun edit(): SharedPreferences.Editor = Editor(inner.edit())

        private inner class Editor(private val base: SharedPreferences.Editor) : SharedPreferences.Editor by base {
            override fun putString(key: String?, value: String?): SharedPreferences.Editor = also { base.putString(key, value) }
            override fun remove(key: String?): SharedPreferences.Editor = also { base.remove(key) }
            override fun commit(): Boolean {
                base.commit()
                commits++
                return commits > 1
            }
        }
    }

    /** The lines of source that are code, not comments (the plan's gate: `^\s*(\*|//|/\*)` lines are comments). */
    private fun codeLines(source: String): List<String> =
        source.lines().filterNot { Regex("""^\s*(\*|//|/\*)""").containsMatchIn(it) }

    private fun mainFiles(): List<File> {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java").walk().filter { it.isFile && it.extension == "kt" }.toList()
    }

    private fun main(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/$relative").readText()
    }
}
