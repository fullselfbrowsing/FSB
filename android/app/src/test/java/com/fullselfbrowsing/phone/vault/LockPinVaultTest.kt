package com.fullselfbrowsing.phone.vault

import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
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
 * Quick task 261216-tr0, TR0-PIN-AT-REST + TR0-CIRCUIT-BREAKER, plan 2's revision R2 and review 2's fix pass 1 (D1 to
 * D6): the one locked-usable copy of the vault's Lock screen PIN entry. The codec is exercised on the JVM with a plain
 * JCE AES key, since AndroidKeyStore is not available in a unit test; the keep-or-clear, the write-ahead drop, the
 * owner's arm, the breaker and their generations are exercised with MemoryPrefs; the copy's one writer, its clears and
 * the alias spec are checked against the source, over code lines only. How the session enters the PIN is
 * KeyguardUnlockTest's; this is the key, the copy and the breaker.
 */
class LockPinVaultTest {
    private fun aesKey(): SecretKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()

    /** The owner's Save of pin (D1), the switch on, with what the copy held before the write. */
    private fun save(
        prefs: SharedPreferences,
        key: SecretKey,
        pin: String?,
        gen: LockPinVault.Generation = LockPinVault.Generation(),
        allowed: Boolean = true,
    ): PinArm {
        val before = LockPinVault.before(prefs, { key }, allowed, { pin?.toCharArray() }, gen)
        checkNotNull(before)
        return LockPinVault.arm(prefs, { key }, allowed, DevicePinAction.Save, before, { pin?.toCharArray() }, gen)
    }

    private fun keep(prefs: SharedPreferences, key: SecretKey, pin: String?, allowed: Boolean = true): Boolean =
        LockPinVault.keepOrClear(prefs, { key }, allowed, { pin?.toCharArray() }, LockPinVault.Generation())

    private fun stored(prefs: SharedPreferences): String? = prefs.getString(LockPinVault.LOCKPIN, null)

    private fun pinIn(prefs: SharedPreferences, key: SecretKey): String? {
        var seen: String? = null
        LockPinVault.use(prefs, key) { digits -> seen = String(digits); true }
        return seen
    }

    /** A copy as plan 1's writer left it: {iv, data} with no version, under the "v1" AAD. */
    private fun planOneCopy(key: SecretKey, pin: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key) }
        cipher.updateAAD("fsb.phone.lockpin\nv1".encodeToByteArray())
        val data = cipher.doFinal(pin.toByteArray(Charsets.US_ASCII))
        return JSONObject()
            .put("iv", Base64.getEncoder().encodeToString(cipher.iv))
            .put("data", Base64.getEncoder().encodeToString(data))
            .toString()
    }

    @Test
    fun theCodecRoundTripsAsciiDigitsMarksItsVersionAndHidesThem() {
        val key = aesKey()
        val pin = "013472"
        val text = LockPinVault.encode(key, pin.toByteArray(Charsets.US_ASCII))
        // The stored form is {v, iv, data}, v being this build's version, and the base64 never carries the digits.
        val json = JSONObject(text)
        assertTrue(json.has("iv") && json.has("data"))
        assertEquals(2, json.getInt("v"))
        assertEquals(LockPinVault.VERSION, json.getInt("v"))
        assertFalse(text.contains(pin))
        assertEquals(pin, LockPinVault.decode(key, text).toString(Charsets.US_ASCII))
        // A fresh encode of the same PIN differs: the GCM IV is random each time.
        assertFalse(text == LockPinVault.encode(key, pin.toByteArray(Charsets.US_ASCII)))
        // The version is bound into the ciphertext too: claiming it on a plan-1 copy does not make it decrypt.
        val forged = JSONObject(planOneCopy(key, pin)).put("v", 2).toString()
        assertTrue(runCatching { LockPinVault.decode(key, forged) }.isFailure)
    }

    @Test
    fun aTamperedByteFailsToDecryptRatherThanReturningWrongDigits() {
        val key = aesKey()
        val text = LockPinVault.encode(key, "123456".toByteArray(Charsets.US_ASCII))
        val json = JSONObject(text)
        val data = Base64.getDecoder().decode(json.getString("data"))
        data[0] = (data[0].toInt() xor 0x01).toByte()
        val tampered = JSONObject(text).put("data", Base64.getEncoder().encodeToString(data)).toString()
        val thrown = runCatching { LockPinVault.decode(key, tampered) }.exceptionOrNull()
        assertTrue("expected a bad tag, got $thrown", thrown is AEADBadTagException || thrown is BadPaddingException)
    }

    @Test
    fun theOwnersSaveWritesAnEncryptedCopyThatUseReadsBackAndClearRemoves() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        assertFalse(LockPinVault.has(prefs))
        assertEquals(PinArm.Armed, save(prefs, key, "428913"))
        assertTrue(LockPinVault.has(prefs))
        val raw = stored(prefs)!!
        assertFalse("the digits are never stored in the clear", raw.contains("428913"))
        assertEquals("428913", pinIn(prefs, key))
        assertTrue(LockPinVault.clear(prefs, LockPinVault.Generation()))
        assertFalse(LockPinVault.has(prefs))
        assertFalse(LockPinVault.use(prefs, key) { true })
    }

    /** D1: an automatic reconcile keeps a copy that equals the entry, clears any other, and never writes one. */
    @Test
    fun anAutomaticReconcileOnlyKeepsOrClearsAndNeverWrites() {
        val key = aesKey()
        // No copy: nothing is written, whatever the file holds, and the entry is not even read.
        val none = MemoryPrefs()
        var read = 0
        assertTrue(LockPinVault.keepOrClear(none, { key }, true, { read++; "428913".toCharArray() }, LockPinVault.Generation()))
        assertFalse(LockPinVault.has(none))
        assertEquals("nothing to compare, nothing decrypted", 0, read)
        // The same PIN: the very same ciphertext is kept.
        val prefs = MemoryPrefs()
        assertEquals(PinArm.Armed, save(prefs, key, "428913"))
        val first = stored(prefs)
        assertTrue(keep(prefs, key, "428913"))
        assertEquals(first, stored(prefs))
        // A different PIN, none, two entries (null) or an invalid one: the copy goes, never rewritten to it.
        for (pin in listOf("55667788", null, "12a4", "123")) {
            val other = MemoryPrefs()
            assertEquals(PinArm.Armed, save(other, key, "428913"))
            LockPinVault.tripBreaker(other, LockPinVault.Generation())
            assertTrue("$pin", keep(other, key, pin))
            assertFalse("$pin leaves no copy", LockPinVault.has(other))
            assertTrue("$pin leaves the breaker", LockPinVault.breakerTripped(other))
        }
        // The switch off, a release build or no secure lock (allowed false): the copy goes, the key and entry unasked.
        val off = MemoryPrefs()
        assertEquals(PinArm.Armed, save(off, key, "428913"))
        var asked = 0
        assertTrue(LockPinVault.keepOrClear(off, { asked++; key }, false, { asked++; "428913".toCharArray() }, LockPinVault.Generation()))
        assertFalse(LockPinVault.has(off))
        assertEquals(0, asked)
        // A key that cannot be had: the copy cannot be proven to hold the PIN, so it goes.
        val broken = MemoryPrefs()
        assertEquals(PinArm.Armed, save(broken, key, "428913"))
        assertTrue(LockPinVault.keepOrClear(broken, { throw IllegalStateException("keystore") }, true, { "428913".toCharArray() }, LockPinVault.Generation()))
        assertFalse(LockPinVault.has(broken))
    }

    /** D6, review 2A IN-01: a copy an older build wrote is never used and goes at the first reconcile, or at service start. */
    @Test
    fun anUnversionedCopyIsNeverUsedAndIsCleared() {
        val key = aesKey()
        for (how in listOf("keep", "before", "tidy", "arm")) {
            val prefs = MemoryPrefs()
            prefs.edit().putString(LockPinVault.LOCKPIN, planOneCopy(key, "428913")).commit()
            assertTrue(LockPinVault.has(prefs))
            // The wake path's reads see no PIN.
            assertFalse(LockPinVault.has(prefs, key))
            assertFalse(LockPinVault.use(prefs, key) { true })
            when (how) {
                "keep" -> assertTrue(keep(prefs, key, "428913"))
                "before" -> assertEquals(PinBefore(known = false, same = false, trips = 0),
                    LockPinVault.before(prefs, { key }, true, { "428913".toCharArray() }, LockPinVault.Generation()))
                "tidy" -> assertTrue(LockPinVault.tidy(prefs, true, LockPinVault.Generation()))
                // An owner's action replaces it with this version's copy.
                "arm" -> assertEquals(PinArm.Armed, LockPinVault.arm(prefs, { key }, true, DevicePinAction.Arm, null,
                    { "428913".toCharArray() }, LockPinVault.Generation()))
            }
            if (how == "arm") {
                assertEquals(LockPinVault.VERSION, JSONObject(stored(prefs)!!).getInt("v"))
                assertEquals("428913", pinIn(prefs, key))
            } else {
                assertFalse("$how leaves no copy", LockPinVault.has(prefs))
            }
        }
        // tidy keeps a copy of this version only while it is allowed (D2, D5).
        val prefs = MemoryPrefs()
        assertEquals(PinArm.Armed, save(prefs, key, "428913"))
        assertTrue(LockPinVault.tidy(prefs, true, LockPinVault.Generation()))
        assertTrue(LockPinVault.has(prefs))
        assertTrue(LockPinVault.tidy(prefs, false, LockPinVault.Generation()))
        assertFalse(LockPinVault.has(prefs))
    }

    /** CR-01: before a write, a copy that does not hold the PIN being written goes in its own commit. */
    @Test
    fun beforeAWriteTheCopyStaysOnlyWhenItHoldsThePinBeingWritten() {
        val key = aesKey()
        val gen = LockPinVault.Generation()
        // No copy.
        assertEquals(PinBefore(known = false, same = false, trips = 0),
            LockPinVault.before(MemoryPrefs(), { key }, true, { "428913".toCharArray() }, gen))
        // The same PIN: kept.
        val prefs = MemoryPrefs()
        assertEquals(PinArm.Armed, save(prefs, key, "428913"))
        val first = stored(prefs)
        assertEquals(PinBefore(known = true, same = true, trips = 0),
            LockPinVault.before(prefs, { key }, true, { "428913".toCharArray() }, gen))
        assertEquals(first, stored(prefs))
        // A different PIN, or none (a delete): gone, and known.
        for (pin in listOf("55667788", null)) {
            val other = MemoryPrefs()
            assertEquals(PinArm.Armed, save(other, key, "428913"))
            assertEquals(PinBefore(known = true, same = false, trips = 0),
                LockPinVault.before(other, { key }, true, { pin?.toCharArray() }, gen))
            assertFalse(LockPinVault.has(other))
        }
        // A copy that cannot be read: gone, and not known.
        val broken = MemoryPrefs()
        broken.edit().putString(LockPinVault.LOCKPIN, "not json").commit()
        assertEquals(PinBefore(known = false, same = false, trips = 0),
            LockPinVault.before(broken, { key }, true, { "428913".toCharArray() }, gen))
        assertFalse(LockPinVault.has(broken))
        // A removal that does not commit: null, so the caller writes nothing.
        val failing = FirstCommitFails()
        failing.inner.edit().putString(LockPinVault.LOCKPIN, LockPinVault.encode(key, "428913".toByteArray(Charsets.US_ASCII))).commit()
        assertNull(LockPinVault.before(failing, { key }, true, { "55667788".toCharArray() }, gen))
    }

    @Test
    fun theBoundariesWriteAndMatchTheEntrysOwnRule() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        assertEquals(DevicePinEntry.MIN_DIGITS, LockPinVault.MIN_PIN)
        assertEquals(DevicePinEntry.MAX_DIGITS, LockPinVault.MAX_PIN)
        assertEquals(PinArm.Armed, save(prefs, key, "1".repeat(LockPinVault.MIN_PIN)))
        assertEquals("1".repeat(LockPinVault.MIN_PIN), pinIn(prefs, key))
        assertEquals(PinArm.Armed, save(prefs, key, "1".repeat(LockPinVault.MAX_PIN)))
        assertEquals("1".repeat(LockPinVault.MAX_PIN), pinIn(prefs, key))
        // Out of the rule, fullwidth digits included: no copy, and NotArmed.
        for (pin in listOf("１２３４", "123", "1".repeat(LockPinVault.MAX_PIN + 1), "12a4", " 1234", "")) {
            assertEquals(pin, PinArm.NotArmed, save(prefs, key, pin))
            assertFalse(pin, LockPinVault.has(prefs))
        }
    }

    /**
     * D3: only the Vault tab resets the breaker. A save of a different PIN does, in the same commit as the copy; a save
     * of the PIN that failed does not (FailedBefore); a save with no copy to compare does not (Tripped); turning the
     * switch on never does, and says whether the copy already held that PIN; Use it anyway does, for the copy as it is. A
     * trip keeps the copy.
     */
    @Test
    fun theBreakerResetsOnlyForADifferentPinOrUseItAnyway() {
        val key = aesKey()
        val gen = LockPinVault.Generation()
        val prefs = MemoryPrefs()
        assertEquals(PinArm.Armed, save(prefs, key, "246810", gen))
        val kept = stored(prefs)
        assertTrue(LockPinVault.tripBreaker(prefs, gen))
        assertEquals("a trip keeps the copy", kept, stored(prefs))
        // The same digits: kept off, and the copy is the very same.
        assertEquals(PinArm.FailedBefore, save(prefs, key, "246810", gen))
        assertTrue(LockPinVault.breakerTripped(prefs))
        assertEquals(kept, stored(prefs))
        // An automatic reconcile never resets it.
        assertTrue(keep(prefs, key, "246810"))
        assertTrue(LockPinVault.breakerTripped(prefs))
        // Turning the switch on never resets it. The copy it finds is the PIN that failed, so it can say so.
        assertEquals(PinArm.FailedBefore, LockPinVault.arm(prefs, { key }, true, DevicePinAction.Arm, null, { "246810".toCharArray() }, gen))
        assertTrue(LockPinVault.breakerTripped(prefs))
        // Use it anyway does, and writes nothing.
        assertEquals(PinArm.Armed, LockPinVault.arm(prefs, { key }, true, DevicePinAction.Confirm, null, { "246810".toCharArray() }, gen))
        assertFalse(LockPinVault.breakerTripped(prefs))
        assertEquals(kept, stored(prefs))
        // A different PIN after a trip resets it with the copy.
        LockPinVault.tripBreaker(prefs, gen)
        assertEquals(PinArm.Armed, save(prefs, key, "97531", gen))
        assertFalse(LockPinVault.breakerTripped(prefs))
        assertEquals("97531", pinIn(prefs, key))
        // With no copy to compare (the switch was off, or the entry deleted): the copy is written and the breaker kept.
        LockPinVault.tripBreaker(prefs, gen)
        LockPinVault.clear(prefs, gen)
        assertEquals(PinArm.Tripped, save(prefs, key, "13579", gen))
        assertTrue(LockPinVault.breakerTripped(prefs))
        assertEquals("13579", pinIn(prefs, key))
        // Use it anyway never writes a copy, and resets nothing without one; nor for a copy that is not the entry's.
        LockPinVault.clear(prefs, gen)
        assertEquals(PinArm.NotArmed, LockPinVault.arm(prefs, { key }, true, DevicePinAction.Confirm, null, { "13579".toCharArray() }, gen))
        assertFalse(LockPinVault.has(prefs))
        assertTrue(LockPinVault.breakerTripped(prefs))
        assertEquals(PinArm.Tripped, LockPinVault.arm(prefs, { key }, true, DevicePinAction.Arm, null, { "13579".toCharArray() }, gen))
        assertEquals(PinArm.NotArmed, LockPinVault.arm(prefs, { key }, true, DevicePinAction.Confirm, null, { "24680".toCharArray() }, gen))
        assertFalse("a copy that is not the entry's goes", LockPinVault.has(prefs))
        assertTrue(LockPinVault.breakerTripped(prefs))
        // An owner's action with the switch off, or no valid PIN, writes nothing, clears the copy and keeps the breaker.
        assertEquals(PinArm.Tripped, LockPinVault.arm(prefs, { key }, true, DevicePinAction.Arm, null, { "13579".toCharArray() }, gen))
        assertEquals(PinArm.NotArmed, save(prefs, key, "24680", gen, allowed = false))
        assertFalse(LockPinVault.has(prefs))
        assertTrue(LockPinVault.breakerTripped(prefs))
        assertEquals(PinArm.NotArmed, LockPinVault.arm(prefs, { key }, true, DevicePinAction.Arm, null, { null }, gen))
        assertFalse(LockPinVault.has(prefs))
    }

    /**
     * Review 2A IN-06: a trip that lands while an owner's save is in flight, between its read of the copy and its
     * commit, is never reset by it, whatever PIN it writes; nothing interleaves into an armed PIN that just failed.
     */
    @Test
    fun aTripDuringAnOwnersSaveIsNeverResetByIt() {
        val key = aesKey()
        for (next in listOf("246810", "97531")) {
            val gen = LockPinVault.Generation()
            val prefs = MemoryPrefs()
            assertEquals(PinArm.Armed, save(prefs, key, "246810", gen))
            val before = checkNotNull(LockPinVault.before(prefs, { key }, true, { next.toCharArray() }, gen))
            // The wake that was typing the old copy fails now.
            LockPinVault.tripBreaker(prefs, gen)
            val arm = LockPinVault.arm(prefs, { key }, true, DevicePinAction.Save, before, { next.toCharArray() }, gen)
            assertEquals(next, if (next == "246810") PinArm.FailedBefore else PinArm.Tripped, arm)
            assertTrue(next, LockPinVault.breakerTripped(prefs))
            assertEquals(next, pinIn(prefs, key))
        }
        // A trip already there when the save read the copy is the one the compare is about: a different PIN resets it.
        val gen = LockPinVault.Generation()
        val prefs = MemoryPrefs()
        assertEquals(PinArm.Armed, save(prefs, key, "246810", gen))
        LockPinVault.tripBreaker(prefs, gen)
        assertEquals(PinArm.Armed, save(prefs, key, "97531", gen))
        assertFalse(LockPinVault.breakerTripped(prefs))
    }

    /** Review 2A WR-06: a removal queued before an owner's write never wipes that write; one queued after it does. */
    @Test
    fun aQueuedRemovalNeverWipesACopyTheOwnerWroteAfterIt() {
        val key = aesKey()
        val gen = LockPinVault.Generation()
        val prefs = MemoryPrefs()
        val queued = gen.owner
        assertEquals(PinArm.Armed, save(prefs, key, "428913", gen))
        assertTrue(gen.owner > queued)
        assertTrue(LockPinVault.clearUnlessOwnerWroteSince(prefs, queued, gen))
        assertEquals("428913", pinIn(prefs, key))
        // A keep, a trip or a removal does not move the owner generation: a removal read after the write still runs.
        val now = gen.owner
        assertTrue(keep(prefs, key, "428913"))
        LockPinVault.tripBreaker(prefs, gen)
        assertEquals(now, gen.owner)
        assertTrue(LockPinVault.clearUnlessOwnerWroteSince(prefs, now, gen))
        assertFalse(LockPinVault.has(prefs))
        // The same PIN saved again writes nothing, so it moves nothing either.
        assertEquals(PinArm.Tripped, save(prefs, key, "428913", gen))
        val after = gen.owner
        assertEquals(PinArm.FailedBefore, save(prefs, key, "428913", gen))
        assertEquals(after, gen.owner)
    }

    @Test
    fun hasReportsPresentAndValidAndRejectsACorruptValue() {
        val key = aesKey()
        val prefs = MemoryPrefs()
        // Absent: not present.
        assertFalse(LockPinVault.has(prefs, key))
        // Present and valid.
        assertEquals(PinArm.Armed, save(prefs, key, "428913"))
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
        assertFalse(LockPinVault.use(prefs, key) { true })
        prefs.edit().putString(LockPinVault.LOCKPIN, "not json").commit()
        assertFalse(LockPinVault.use(prefs, key) { true })
        val other = aesKey()
        prefs.edit().putString(LockPinVault.LOCKPIN, LockPinVault.encode(other, "111111".toByteArray(Charsets.US_ASCII))).commit()
        assertFalse(LockPinVault.use(prefs, key) { true })
    }

    /** W1: a key that cannot be had leaves no copy, never the old one, and leaves the breaker as it is. */
    @Test
    fun aKeyThatThrowsLeavesNoCopy() {
        val key = aesKey()
        val gen = LockPinVault.Generation()
        for (action in listOf(DevicePinAction.Save, DevicePinAction.Arm, DevicePinAction.Confirm)) {
            for (pin in listOf("55667788", "428913")) {
                val prefs = MemoryPrefs()
                assertEquals(PinArm.Armed, save(prefs, key, "428913", gen))
                LockPinVault.tripBreaker(prefs, gen)
                assertEquals("$action $pin", PinArm.NotArmed,
                    LockPinVault.arm(prefs, { throw IllegalStateException("keystore") }, true, action, null, { pin.toCharArray() }, gen))
                assertFalse("$action $pin", LockPinVault.has(prefs))
                assertTrue(LockPinVault.breakerTripped(prefs))
            }
        }
    }

    /** W1: a copy that will not decrypt is never kept: replaced by an owner's write, removed by a reconcile. */
    @Test
    fun aCorruptCopyIsReplacedOrRemovedNeverKept() {
        val key = aesKey()
        val corrupt = listOf("not json", LockPinVault.encode(aesKey(), "428913".toByteArray(Charsets.US_ASCII)))
        for (bad in corrupt) {
            val works = MemoryPrefs()
            works.edit().putString(LockPinVault.LOCKPIN, bad).commit()
            assertEquals(PinArm.Armed, save(works, key, "428913"))
            assertNotEquals(bad, stored(works))
            assertEquals("428913", pinIn(works, key))

            val reconciled = MemoryPrefs()
            reconciled.edit().putString(LockPinVault.LOCKPIN, bad).commit()
            assertTrue(keep(reconciled, key, "428913"))
            assertFalse(LockPinVault.has(reconciled))
        }
    }

    /**
     * I-d, WR-08: Android's commit changes the prefs in memory and keeps the change when its disk write fails, answering
     * false. An owner's write whose commit answers that leaves no copy, removed in its own commit, and a breaker it
     * reset in that commit is put back.
     */
    @Test
    fun aCommitThatFailsLeavesNoCopyAndKeepsTheBreaker() {
        val key = aesKey()
        // No copy before.
        val fresh = FirstCommitFails()
        assertEquals(PinArm.NotArmed, LockPinVault.arm(fresh, { key }, true, DevicePinAction.Save,
            PinBefore(known = false, same = false, trips = 0), { "428913".toCharArray() }, LockPinVault.Generation()))
        assertFalse(LockPinVault.has(fresh))
        // An older copy and a tripped breaker before, and an owner's save of a different PIN: neither survives wrong.
        for (ownerSaved in listOf(false, true)) {
            val older = FirstCommitFails()
            older.inner.edit().putString(LockPinVault.LOCKPIN, LockPinVault.encode(key, "111111".toByteArray(Charsets.US_ASCII))).commit()
            older.inner.edit().putBoolean(LockPinVault.TRIPPED, true).commit()
            val gen = LockPinVault.Generation()
            val before = if (ownerSaved) PinBefore(known = true, same = false, trips = 0) else null
            val action = if (ownerSaved) DevicePinAction.Save else DevicePinAction.Arm
            assertEquals(PinArm.NotArmed, LockPinVault.arm(older, { key }, true, action, before, { "428913".toCharArray() }, gen))
            assertFalse(LockPinVault.has(older))
            assertTrue("ownerSaved=$ownerSaved keeps the breaker", LockPinVault.breakerTripped(older))
            assertEquals(0L, gen.owner)
        }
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
        // The ciphertext is bound to its version.
        assertTrue(source.contains("private const val PIN_AAD = \"fsb.phone.lockpin\\nv2\""))
    }

    /**
     * I4, W-G, review 2 fix pass 1: the copy has one writer, reached only from an owner's action, and only the Vault tab
     * resets the breaker. Every count is of code lines, comment lines excluded.
     */
    @Test
    fun theCopyHasOneWriterReachedOnlyFromAnOwnersAction() {
        val pinFile = codeLines(main("vault/LockPinVault.kt"))
        assertTrue(pinFile.none { it.contains("fun store(") || it.contains("fun sync(") })
        // IN-03: no unguarded reset, anywhere in main.
        assertTrue(pinFile.none { it.contains("fun resetBreaker(") })
        assertEquals(1, pinFile.count { it.contains("putString(LOCKPIN") })
        assertTrue(pinFile.any { it.contains("MessageDigest.isEqual(") })
        // The breaker comes off in two places only, both in the owner's arm: Use it anyway, and a save's reset.
        assertEquals(2, pinFile.count { it.contains("remove(TRIPPED)") })
        val armHeld = main("vault/LockPinVault.kt").substringAfter("    private fun armHeld(").substringBefore("\n    }\n")
        assertEquals(2, Regex(Regex.escape("remove(TRIPPED)")).findAll(armHeld).count())
        assertTrue(armHeld.contains("if (!same) edit.putString(LOCKPIN, encode(secret, plain))"))
        assertTrue(armHeld.contains("val reset = action == DevicePinAction.Save && tripped && before != null && before.known &&"))
        assertTrue(armHeld.contains("!before.same && gen.trips == before.trips"))
        // The trip keeps the copy and moves the trip generation, under the same lock.
        val trip = main("vault/LockPinVault.kt").substringAfter("internal fun tripBreaker(prefs: SharedPreferences, gen: Generation): Boolean {")
            .substringBefore("\n    }\n")
        assertTrue(trip.contains("synchronized(gen)"))
        assertTrue(trip.contains("gen.trips += 1"))
        assertFalse(trip.contains("LOCKPIN"))

        // Across main: one writer of the copy, and every call of the copy's operations in VaultStore.kt.
        val mainCode = mainFiles().associate { it.name to codeLines(it.readText()) }
        val writers = mainCode.filterValues { lines -> lines.any { Regex("""putString\([^)]*LOCKPIN""").containsMatchIn(it) } }.keys
        assertEquals(setOf("LockPinVault.kt"), writers)
        assertTrue(mainCode.values.none { lines -> lines.any { it.contains("resetBreaker(") } })
        for (call in listOf("LockPinVault.arm(", "LockPinVault.before(", "LockPinVault.keepOrClear(", "LockPinVault.clear(",
            "LockPinVault.clearUnlessOwnerWroteSince(", "LockPinVault.tidy(")) {
            val at = mainCode.flatMap { (name, lines) -> lines.filter { it.contains(call) }.map { name } }
            assertEquals(call, listOf("VaultStore.kt"), at)
        }
        assertEquals(1, mainCode.values.sumOf { lines -> lines.count { it.contains("VaultFile.save(") } })

        // The ports: the one PIN pinOf answers, and only an owner's action can write the copy.
        val store = main("vault/VaultStore.kt")
        val ports = store.substringAfter("private fun ports(context: Context, cipher: Cipher): VaultPorts {").substringBefore("\n    }\n")
        assertTrue(ports.contains("override fun syncDevicePin(db: KeePassDatabase) {"))
        assertTrue(ports.contains("LockPinVault.keepOrClear(context, copyAllowed(context)) { DevicePinEntry.pinOf(db) }"))
        assertTrue(ports.contains("LockPinVault.before(context, copyAllowed(context)) { DevicePinEntry.pinOf(changed) }"))
        assertTrue(ports.contains("LockPinVault.arm(context, copyAllowed(context), action, before) { DevicePinEntry.pinOf(db) }"))
        // The copy may exist only with the owner's switch on and a secure screen lock (D2, D5), in every build since
        // phase 11, step 8.
        val allowed = store.substringAfter("private fun copyAllowed(context: Context): Boolean =").substringBefore("\n\n")
        for (part in listOf("PhoneSettings.autoUnlock(context)", "VaultKeyWrap.secure(context)")) {
            assertTrue(part, allowed.contains(part))
        }
        assertFalse(store.contains("BuildConfig"))
        // The reset drops the copy before the file, and its one commit takes the copy again with the key and the index.
        val reset = store.substringAfter("private fun resetPorts(context: Context): VaultRecovery.ResetPorts {").substringBefore("\n    }\n")
        assertTrue(reset.contains("override fun dropDevicePin(): Boolean = dropCopy(context)"))
        val clear = store.substringAfter("override fun clearState(): Boolean = prefs.edit()").substringBefore(".commit()")
        assertTrue(clear.contains(".remove(VaultIndex.KEY)"))
        assertTrue(clear.contains(".remove(LockPinVault.LOCKPIN)"))
        assertFalse(clear.contains("TRIPPED"))
        // A lost key or no secure lock clears it: the key step, the screen-lock read, the tab's recovery read and a
        // fill's probe; on the vault thread at once, elsewhere queued behind the owner generation (WR-06).
        val op = store.substringAfter("fun operationCipher(context: Context, write: Boolean, allowPrompt: Boolean)").substringBefore("\n    }\n")
        assertTrue(op.indexOf("if (lostKeyForgetsCopy(step)) forgetDevicePin(context)") in 0 until op.indexOf("return step"))
        assertTrue(store.contains("fun screenLock(context: Context): Boolean = VaultKeyWrap.secure(context).also { if (!it) forgetDevicePin(context) }"))
        val recovery = store.substringAfter("fun recoveryStep(context: Context): VaultRecovery.Step").substringBefore("\n\n")
        assertTrue(recovery.contains(".also { if (lostRecoveryForgetsCopy(it)) forgetDevicePin(context) }"))
        val probe = store.substringAfter("fun probeFill(context: Context, done: (String?) -> Unit) {").substringBefore("\n    }\n")
        val forget = probe.indexOf("if (lostFillForgetsCopy(code)) forgetDevicePin(app)")
        assertTrue(forget in probe.indexOf("probeCode(") until probe.indexOf("main.post { done(code) }"))
        val forgets = store.substringAfter("private fun forgetDevicePin(context: Context) {").substringBefore("\n    }\n")
        assertTrue(forgets.indexOf("if (Thread.currentThread() === vaultThread) {") in 0 until forgets.indexOf("dropCopy(app)"))
        assertTrue(forgets.indexOf("val seen = LockPinVault.ownerGeneration()") in 0 until forgets.indexOf("executor.execute"))
        assertTrue(forgets.contains("executor.execute { LockPinVault.clearUnlessOwnerWroteSince(app, seen) }"))
        assertEquals(5, codeLines(store).count { it.contains("forgetDevicePin(") && !it.contains("private fun forgetDevicePin(") })
        // The tab's unlock-time open: no prompt, no change, and no vault at all clears the copy on the vault thread,
        // before main hears of it (WR-06).
        val reconcile = store.substringAfter("fun reconcileDevicePin(context: Context, done: () -> Unit) {").substringBefore("\n    }\n")
        assertTrue(reconcile.contains("runUnprompted(app, write = false, op = { OpResult(Unit) }, settle = { outcome ->"))
        assertTrue(reconcile.contains("if (noVaultForgetsCopy(outcome)) forgetDevicePin(app)"))
        val unprompted = store.substringAfter("    fun <T> runUnprompted(").substringBefore("\n    }\n")
        assertTrue(unprompted.indexOf("runCatching { settle(outcome) }") in 0 until unprompted.indexOf("main.post { done(outcome) }"))

        // The run: the copy dropped before the write, set right after it by an owner's save only, and one keep-or-clear
        // first in its finally.
        val sequence = main("vault/VaultSequence.kt")
        val code = codeLines(sequence)
        assertEquals(1, code.count { it.contains("ports.syncDevicePin(") })
        assertEquals(1, code.count { it.contains("ports.dropDevicePinBefore(") })
        assertEquals(1, code.count { it.contains("ports.armDevicePin(") })
        assertEquals(1, code.count { it.contains("ports.writeFile(") })
        assertEquals(1, code.count { it.contains("sync(ports, ") })
        assertEquals(1, code.count { it.contains("held = opened") })
        assertEquals(1, code.count { it.contains("held = changed") })
        val run = sequence.substringAfter("    fun <T> run(").substringBefore("\n    }\n")
        val drop = run.indexOf("val pinBefore = dropBefore(ports, changed)")
        val write = run.indexOf("ports.writeFile(")
        val save = run.indexOf("if (action == DevicePinAction.Save) armed = arm(ports, changed, action, pinBefore)")
        assertTrue(drop in 0 until write)
        // A copy that could not be cleared stops the run there, before the write.
        assertTrue(run.contains("val pinBefore = dropBefore(ports, changed) ?: return Outcome.Failed(VaultFailure.OpError)"))
        assertTrue(save > run.indexOf("held = changed"))
        assertTrue(save < run.indexOf("turnOn(ports, answer.turnOn)"))
        assertTrue(save < run.indexOf("ports.commitIndex(VaultIndex.build(VaultFile.views(changed)"))
        assertTrue(run.contains("if (action == DevicePinAction.Arm || action == DevicePinAction.Confirm) armed = arm(ports, opened, action, null)"))
        val end = run.substringAfter("} finally {").lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }
        assertEquals(listOf("held?.let { sync(ports, it) }", "key?.fill(0)", "copies.close()", "}"), end)
        for (wrapper in listOf("private fun sync(ports: VaultPorts, db: KeePassDatabase) {",
            "private fun dropBefore(ports: VaultPorts, changed: KeePassDatabase): PinBefore? = try {",
            "private fun arm(ports: VaultPorts, db: KeePassDatabase, action: DevicePinAction, before: PinBefore?): PinArm = try {")) {
            val body = sequence.substringAfter(wrapper).substringBefore("\n    }\n")
            for (caught in listOf("catch (_: Exception)", "catch (_: OutOfMemoryError)", "catch (_: StackOverflowError)")) {
                assertTrue("$wrapper $caught", body.contains(caught))
            }
        }
    }

    /** P-05 and D5: a lost key or no secure screen lock clears the copy; a locked phone, or a Keystore that did not answer, never does. */
    @Test
    fun onlyALostKeyOrNoScreenLockClearsTheCopy() {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        for (failure in VaultFailure.entries) {
            assertEquals("$failure", failure == VaultFailure.KeyLost || failure == VaultFailure.NoScreenLock,
                lostKeyForgetsCopy(KeyStep.Blocked(failure)))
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
        assertTrue(lostFillForgetsCopy("vault_needs_screen_lock"))
        for (code in listOf("vault_unavailable", "vault_unreadable", "vault_update_pending", null)) {
            assertFalse("$code", lostFillForgetsCopy(code))
        }
        // A fill failure's own code clears the copy only for no screen lock, never for a locked phone.
        for (failure in VaultFailure.entries) {
            assertEquals("$failure", failure == VaultFailure.NoScreenLock, lostFillForgetsCopy(fillCode(failure)))
        }

        // The tab's unlock-time open clears it only when there is no vault key at all.
        for (failure in VaultFailure.entries) {
            assertEquals("$failure", failure == VaultFailure.NoKey, noVaultForgetsCopy(Outcome.Failed(failure)))
        }
        assertFalse(noVaultForgetsCopy(Outcome.Done(Unit)))
    }

    @Test
    fun theSwitchDefaultsOffAndOnlyTheVaultTabTurnsItOn() {
        val source = main("shell/PhoneSettings.kt")
        assertTrue(source.contains("orDefault(false) { prefs(context).getBoolean(AUTO_UNLOCK, false) }"))
        assertEquals(1, codeLines(source).count { it.contains("putBoolean(AUTO_UNLOCK") })
        // Stored on by the store's allowUnlocking alone, which only the Vault tab's switch and its first save call.
        val on = mainFiles().filter { file -> codeLines(file.readText()).any { it.contains("saveAutoUnlock(") && it.contains("true") } }
        assertEquals(listOf("VaultStore.kt"), on.map { it.name })
        val callers = mainFiles().filter { file -> codeLines(file.readText()).any { it.contains("VaultStore.allowUnlocking(") } }
        assertEquals(listOf("VaultDevicePin.kt"), callers.map { it.name })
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
