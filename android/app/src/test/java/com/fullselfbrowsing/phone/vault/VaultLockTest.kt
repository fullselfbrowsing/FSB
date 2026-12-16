package com.fullselfbrowsing.phone.vault

import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.shell.VaultSurface
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * The Vault tab's PIN lock: FSB's throttle, the verifier store, the picker hold, the surface the service reads, and
 * the reset order. Everything runs on fakes: a memory prefs, a fake clock and a fake derivation that counts calls.
 */
class VaultLockTest {
    private var clock = 1_000_000L
    private var derives = 0
    private var failuresSeen = -1
    private var throwOnDerive = false
    private val prefs = MemoryPrefs()

    /** Not PBKDF2: a cheap stand-in whose output depends on the PIN, the salt and the count. */
    private val fakeDerive: (CharArray, ByteArray, Int) -> ByteArray = { pin, salt, count ->
        derives++
        failuresSeen = prefs.getInt(VaultLockStore.FAILURES, 0)
        if (throwOnDerive) throw IllegalStateException("derivation failed")
        val bytes = ByteArray(32)
        pin.forEachIndexed { i, c -> bytes[i % 32] = (bytes[i % 32].toInt() xor c.code).toByte() }
        salt.forEachIndexed { i, b -> bytes[(i + 7) % 32] = (bytes[(i + 7) % 32].toInt() xor b.toInt()).toByte() }
        bytes[31] = (bytes[31].toInt() xor count).toByte()
        bytes
    }

    private fun store() = VaultLockStore(prefs, { clock }, fakeDerive, { 1_000 }, SecureRandom())

    private var defaultClock: () -> Long = { 0L }
    private var defaultPicker: (Long) -> Boolean = { false }

    @Before fun keepTheSurface() {
        defaultClock = VaultSurface.clock
        defaultPicker = VaultSurface.pickerOpen
    }

    @After fun restoreTheSurface() {
        repeat(8) { VaultSurface.leave() }
        VaultSurface.clock = defaultClock
        VaultSurface.pickerOpen = defaultPicker
    }

    @Test fun theThrottleIsFsbs() {
        val expected = listOf(0L, 0L, 0L, 0L, 0L, 30_000L, 60_000L, 120_000L, 240_000L, 480_000L, 900_000L)
        assertEquals(expected, (0..10).map(PinThrottle::delayAfter))
        assertEquals(900_000L, PinThrottle.delayAfter(40))
        assertEquals(900_000L, PinThrottle.delayAfter(Int.MAX_VALUE))
        assertEquals(listOf(5, 4, 3, 2, 1, 0, 0), (0..6).map(PinThrottle::attemptsLeft))
        // A wait in force, and one that has run out.
        assertEquals(30_000L, PinThrottle.retryAfter(5, lockedUntil = 130_000L, now = 100_000L))
        assertEquals(0L, PinThrottle.retryAfter(5, lockedUntil = 130_000L, now = 140_000L))
        // A clock set back an hour cannot stretch the wait past what the count allows.
        assertEquals(30_000L, PinThrottle.retryAfter(5, lockedUntil = 130_000L, now = 130_000L - 3_600_000L))
        assertEquals(0L, PinThrottle.retryAfter(4, lockedUntil = Long.MAX_VALUE, now = 0L))
    }

    @Test fun onlySixOrEightDigitsAreStoredAndARefusalNeverDerives() {
        val lock = store()
        for (bad in listOf("", "12345", "1234567", "123456789", "12345a", "١٢٣٤٥٦", "12 456")) {
            assertFalse(bad, lock.set(bad.toCharArray()))
        }
        assertEquals(0, derives)
        assertFalse(lock.isSet())
        assertEquals(0, lock.length())
        assertTrue(lock.set("123456".toCharArray()))
        assertEquals(6, lock.length())
        assertTrue(lock.set("12345678".toCharArray()))
        assertEquals(8, lock.length())
        assertEquals(2, derives)
    }

    @Test fun theStoreZeroesThePinItWasHanded() {
        val lock = store()
        val pin = "123456".toCharArray()
        assertTrue(lock.set(pin))
        assertTrue(pin.all { it == '\u0000' })
        val wrong = "999999".toCharArray()
        lock.verify(wrong)
        assertTrue(wrong.all { it == '\u0000' })
        val refused = "12".toCharArray()
        assertEquals(PinResult.BadLength, lock.verify(refused))
        assertTrue(refused.all { it == '\u0000' })
    }

    @Test fun aRightPinClearsTheCountAndWrongOnesCountDown() {
        val lock = store()
        assertEquals(PinResult.NotSetUp, lock.verify("123456".toCharArray()))
        assertTrue(lock.set("123456".toCharArray()))
        assertEquals(PinResult.Wrong(4, 0L), lock.verify("000000".toCharArray()))
        assertEquals(PinResult.Wrong(3, 0L), lock.verify("000000".toCharArray()))
        assertEquals(PinResult.Ok, lock.verify("123456".toCharArray()))
        assertFalse(prefs.contains(VaultLockStore.FAILURES))
        assertFalse(prefs.contains(VaultLockStore.LOCKED_UNTIL))
        for (left in 4 downTo 1) assertEquals(PinResult.Wrong(left, 0L), lock.verify("000000".toCharArray()))
        // The fifth wrong try starts FSB's first wait.
        assertEquals(PinResult.Wrong(0, 30_000L), lock.verify("000000".toCharArray()))
        assertEquals(30_000L, lock.waitMs())
        val before = derives
        // A try during the wait, even the right PIN, derives nothing.
        assertEquals(PinResult.Wait(30_000L), lock.verify("123456".toCharArray()))
        clock += 10_000L
        assertEquals(PinResult.Wait(20_000L), lock.verify("000000".toCharArray()))
        assertEquals(before, derives)
        // After the wait it tries again; a sixth wrong one doubles the wait.
        clock += 20_000L
        assertEquals(0L, lock.waitMs())
        assertEquals(PinResult.Wrong(0, 60_000L), lock.verify("000000".toCharArray()))
        assertEquals(before + 1, derives)
        clock += 60_000L
        assertEquals(PinResult.Ok, lock.verify("123456".toCharArray()))
        assertEquals(0L, lock.waitMs())
    }

    @Test fun aPinOfTheWrongLengthIsNeitherDerivedNorCounted() {
        val lock = store()
        assertTrue(lock.set("12345678".toCharArray()))
        val before = derives
        for (other in listOf("123456", "1234567", "123456789", "1234567a")) {
            assertEquals(other, PinResult.BadLength, lock.verify(other.toCharArray()))
        }
        assertEquals(before, derives)
        assertFalse(prefs.contains(VaultLockStore.FAILURES))
    }

    @Test fun theTryIsCommittedBeforeTheDerivationAndAFailedDerivationIsNotCounted() {
        val lock = store()
        assertTrue(lock.set("123456".toCharArray()))
        assertEquals(PinResult.Wrong(4, 0L), lock.verify("000000".toCharArray()))
        // The derivation already sees this try counted, so a crash during it counts too (FSB's countedTry).
        assertEquals(1, failuresSeen)
        lock.verify("000000".toCharArray())
        assertEquals(2, failuresSeen)
        throwOnDerive = true
        assertEquals(PinResult.Failed, lock.verify("123456".toCharArray()))
        assertEquals(3, failuresSeen)
        // Put back as it was.
        assertEquals(2, prefs.getInt(VaultLockStore.FAILURES, 0))
        throwOnDerive = false
        assertEquals(PinResult.Wrong(2, 0L), lock.verify("000000".toCharArray()))
    }

    @Test fun eachPinGetsItsOwnSaltAndTheHashIsNotThePin() {
        val lock = store()
        assertTrue(lock.set("123456".toCharArray()))
        val first = Base64.getDecoder().decode(prefs.getString(VaultLockStore.SALT, null))
        val hash = prefs.getString(VaultLockStore.HASH, null)!!
        assertEquals(16, first.size)
        assertEquals(32, Base64.getDecoder().decode(hash).size)
        assertFalse(hash.contains("123456"))
        assertFalse(prefs.all.values.any { it.toString().contains("123456") })
        assertEquals(1, prefs.getInt(VaultLockStore.VERSION, 0))
        assertEquals(1_000, prefs.getInt(VaultLockStore.ITERATIONS, 0))
        assertTrue(lock.set("123456".toCharArray()))
        val second = Base64.getDecoder().decode(prefs.getString(VaultLockStore.SALT, null))
        assertEquals(16, second.size)
        assertFalse(first.contentEquals(second))
    }

    @Test fun aWrongCurrentPinChangesNothingAndClearForgetsIt() {
        val lock = store()
        assertTrue(lock.set("123456".toCharArray()))
        val hash = prefs.getString(VaultLockStore.HASH, null)
        assertEquals(PinResult.Wrong(4, 0L), lock.change("000000".toCharArray(), "87654321".toCharArray()))
        assertEquals(hash, prefs.getString(VaultLockStore.HASH, null))
        assertEquals(6, lock.length())
        // A new PIN that is not valid is refused before the current one is tried.
        val before = derives
        assertEquals(PinResult.BadLength, lock.change("123456".toCharArray(), "1234".toCharArray()))
        assertEquals(before, derives)
        assertEquals(PinResult.Ok, lock.change("123456".toCharArray(), "87654321".toCharArray()))
        assertEquals(8, lock.length())
        assertNotEquals(hash, prefs.getString(VaultLockStore.HASH, null))
        assertEquals(PinResult.BadLength, lock.verify("123456".toCharArray()))
        assertEquals(PinResult.Ok, lock.verify("87654321".toCharArray()))
        assertTrue(lock.clear())
        assertFalse(lock.isSet())
        assertEquals(PinResult.NotSetUp, lock.verify("87654321".toCharArray()))
        assertTrue(prefs.all.isEmpty())
    }

    @Test fun pbkdf2MatchesTheJavaxReferenceAndCalibrationClamps() {
        val salt = ByteArray(16) { it.toByte() }
        val reference = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
            .generateSecret(PBEKeySpec("123456".toCharArray(), salt, 1_000, 256)).encoded
        val derived = VaultLock.pbkdf2("123456".toCharArray(), salt, 1_000)
        assertEquals(32, derived.size)
        assertArrayEquals(reference, derived)
        assertFalse(reference.contentEquals(VaultLock.pbkdf2("123457".toCharArray(), salt, 1_000)))
        assertEquals(2_000_000, VaultLock.calibrate(1L))
        assertEquals(2_000_000, VaultLock.calibrate(0L))
        assertEquals(2_000_000, VaultLock.calibrate(-5L))
        assertEquals(100_000, VaultLock.calibrate(1_000L))
        assertEquals(250_000, VaultLock.calibrate(20L))
        assertEquals(listOf(6, 8), VaultLock.LENGTHS)
        assertEquals("fsb-phone-vault-lock", VaultLock.PREFS)
    }

    @Test fun leavingWithoutAHoldLocks() {
        val session = LockSession()
        assertTrue(session.leave(0L))
        assertFalse(session.pickerOpen(0L))
        assertFalse(session.cameBack(1_000L))
    }

    @Test fun aPickerHoldKeepsTheTabUnlockedForOneDepartureOfUpToFiveMinutes() {
        val session = LockSession()
        session.holdForPicker(1_000L)
        assertFalse(session.leave(1_000L + LockSession.HOLD_START_MS - 1))
        val left = 1_000L + LockSession.HOLD_START_MS - 1
        assertTrue(session.pickerOpen(left))
        assertTrue(session.pickerOpen(left + LockSession.HOLD_MS - 1))
        assertFalse(session.pickerOpen(left + LockSession.HOLD_MS))
        assertFalse(session.cameBack(left + LockSession.HOLD_MS - 1))
        assertFalse(session.pickerOpen(left))
        // The hold was used up by that one departure.
        assertTrue(session.leave(left + 60_000L))
    }

    @Test fun aStaleHoldOrALateOrBackwardReturnLocks() {
        val late = LockSession()
        late.holdForPicker(0L)
        assertTrue(late.leave(11_000L))
        assertFalse(late.pickerOpen(11_000L))

        val slow = LockSession()
        slow.holdForPicker(0L)
        assertFalse(slow.leave(500L))
        assertTrue(slow.cameBack(500L + LockSession.HOLD_MS))

        val backwards = LockSession()
        backwards.holdForPicker(10_000L)
        assertFalse(backwards.leave(10_500L))
        assertFalse(backwards.pickerOpen(9_000L))
        assertTrue(backwards.cameBack(9_000L))

        // A hold set with the clock gone back does not count either.
        val skewed = LockSession()
        skewed.holdForPicker(50_000L)
        assertTrue(skewed.leave(40_000L))
    }

    @Test fun releaseHoldMakesTheNextDepartureLock() {
        val session = LockSession()
        session.holdForPicker(0L)
        session.releaseHold()
        assertTrue(session.leave(100L))
        assertFalse(session.pickerOpen(100L))
    }

    @Test fun aScreenOffLocksWhateverTheHold() {
        val session = LockSession()
        session.holdForPicker(0L)
        assertFalse(session.leave(100L))
        assertTrue(session.pickerOpen(200L))
        assertTrue(session.screenOff())
        assertFalse(session.pickerOpen(200L))
        assertFalse(session.cameBack(300L))
        // A hold set and not yet used is dropped too.
        session.holdForPicker(400L)
        assertTrue(session.screenOff())
        assertTrue(session.leave(500L))
    }

    @Test fun theSurfaceNeverGoesBelowZeroAndCountsAnOpenPicker() {
        VaultSurface.pickerOpen = { false }
        assertFalse(VaultSurface.visible)
        VaultSurface.leave()
        VaultSurface.enter()
        assertTrue(VaultSurface.visible)
        VaultSurface.enter()
        VaultSurface.leave()
        assertTrue(VaultSurface.visible)
        VaultSurface.leave()
        assertFalse(VaultSurface.visible)
        VaultSurface.leave()
        VaultSurface.leave()
        assertFalse(VaultSurface.visible)
        // A stray leave earlier cannot hide a screen that enters later.
        VaultSurface.enter()
        assertTrue(VaultSurface.visible)
        VaultSurface.leave()
        var asked = -1L
        VaultSurface.clock = { 4_242L }
        VaultSurface.pickerOpen = { now -> asked = now; true }
        assertTrue(VaultSurface.visible)
        assertEquals(4_242L, asked)
    }

    @Test fun aResetDeletesTheFileThenTheStateThenTheLegacyEntries() {
        val calls = mutableListOf<String>()
        fun ports(file: Boolean = true, state: Boolean = true, legacy: Boolean = true) = object : VaultRecovery.WipePorts {
            override fun deleteFile(): Boolean = file.also { calls += "deleteFile" }
            override fun clearState(): Boolean = state.also { calls += "clearState" }
            override fun removeLegacy(): Boolean = legacy.also { calls += "removeLegacy" }
        }
        assertTrue(VaultRecovery.reset(ports()))
        assertEquals(listOf("deleteFile", "clearState", "removeLegacy"), calls)
        calls.clear()
        assertFalse(VaultRecovery.reset(ports(file = false)))
        assertEquals(listOf("deleteFile"), calls)
        calls.clear()
        assertFalse(VaultRecovery.reset(ports(state = false)))
        assertEquals(listOf("deleteFile", "clearState"), calls)
        calls.clear()
        assertFalse(VaultRecovery.reset(ports(legacy = false)))
        assertEquals(listOf("deleteFile", "clearState", "removeLegacy"), calls)
    }
}
