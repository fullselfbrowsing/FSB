package com.fullselfbrowsing.phone.vault

import android.content.Context
import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.shell.VaultSurface
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * The Vault tab's PIN lock: FSB's throttle, the verifier store, the 6-digit rule (amendment 17), the fingerprint
 * unlock setting and its unlock (amendment 18), the picker hold, the surface the service reads, and the reset order.
 * Everything runs on fakes: a memory prefs, a fake clock and a fake derivation that counts calls.
 */
class VaultLockTest {
    /** Elapsed realtime and the boot count, the throttle's only clocks. */
    private var clock = 1_000_000L
    private var boot = 7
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

    private fun store() = VaultLockStore(prefs, { clock }, { boot }, fakeDerive, { 1_000 }, SecureRandom())

    private var defaultClock: () -> Long = { 0L }
    private var defaultPicker: (Long) -> Boolean = { false }

    @Before fun keepTheSurface() {
        defaultClock = VaultSurface.clock
        defaultPicker = VaultSurface.pickerOpen
        VaultLock.resetForTest()
    }

    @After fun restoreTheSurface() {
        repeat(8) { VaultSurface.leave() }
        VaultSurface.clock = defaultClock
        VaultSurface.pickerOpen = defaultPicker
        // The lock is process-wide: put it back, so no test's lock or seams leak into the next.
        VaultLock.resetForTest()
    }

    /** A Context over the memory prefs, for VaultLock itself. */
    private val context = object : ContextWrapper(null) {
        override fun getApplicationContext(): Context = this
        override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = prefs
    }

    /** What VaultLock posted to the main thread, held until the test runs it. */
    private val posted = LinkedBlockingQueue<Runnable>()

    private fun nextPosted(): Runnable = posted.poll(10, TimeUnit.SECONDS) ?: error("nothing was posted")

    /** VaultLock with its posts held for the test, and a receiver call that counts. */
    private var registers = 0
    private var unregisters = 0

    private fun heldLock(registers: Boolean = true) {
        VaultLock.post = { posted.put(it) }
        VaultLock.register = { _, _ -> this.registers++; registers }
        VaultLock.unregister = { _, _ -> unregisters++ }
        VaultLock.elapsed = { clock }
        VaultLock.bootCount = { boot }
    }

    /** A PIN stored with the real PBKDF2 at 1,000 iterations, so VaultLock's own verify matches it. */
    private fun realPin(pin: String = "123456") {
        assertTrue(VaultLockStore(prefs, { clock }, { boot }, VaultLock::pbkdf2, { 1_000 }, SecureRandom()).set(pin.toCharArray()))
    }

    @Test fun aRightPinThatArrivesAfterAScreenOffOrALeaveDoesNotUnlock() {
        heldLock()
        realPin()
        VaultLock.install(context)
        assertEquals(LockState.Locked, VaultLock.state.value)
        val results = mutableListOf<PinResult>()
        for (departure in listOf<() -> Unit>({ VaultLock.screenOff() }, { VaultLock.leave(0L) }, { VaultLock.lock() })) {
            VaultLock.unlock(context, "123456".toCharArray()) { results += it }
            // The right PIN was checked on the lock's thread; its answer waits for the main thread.
            val late = nextPosted()
            departure()
            late.run()
            assertEquals(PinResult.Ok, results.last())
            assertEquals(LockState.Locked, VaultLock.state.value)
            assertFalse(VaultLock.receiverRegistered)
        }
        assertEquals(0, registers)
        // With nothing in between, the same answer unlocks.
        VaultLock.unlock(context, "123456".toCharArray()) { results += it }
        nextPosted().run()
        assertEquals(LockState.Unlocked, VaultLock.state.value)
        assertTrue(VaultLock.receiverRegistered)
        // A wrong PIN never unlocks, late or not.
        VaultLock.lock()
        VaultLock.unlock(context, "000000".toCharArray()) { results += it }
        nextPosted().run()
        assertTrue(results.last() is PinResult.Wrong)
        assertEquals(LockState.Locked, VaultLock.state.value)
    }

    @Test fun aSetUpThatFinishesAfterALeaveStoresThePinAndEndsLocked() {
        heldLock()
        VaultLock.install(context)
        assertEquals(LockState.NotSetUp, VaultLock.state.value)
        var stored: Boolean? = null
        VaultLock.setUp(context, "123456".toCharArray()) { stored = it }
        val late = nextPosted()
        VaultLock.leave(0L)
        late.run()
        assertEquals(true, stored)
        assertEquals(LockState.Locked, VaultLock.state.value)
        assertEquals(6, store().length())
        assertFalse(VaultLock.receiverRegistered)
        assertEquals(0, registers)

        // Set up with nothing in between, it unlocks.
        VaultLock.resetForTest()
        prefs.edit().clear().commit()
        heldLock()
        VaultLock.install(context)
        VaultLock.setUp(context, "123456".toCharArray()) { stored = it }
        nextPosted().run()
        assertEquals(LockState.Unlocked, VaultLock.state.value)
        assertTrue(VaultLock.receiverRegistered)
    }

    @Test fun theScreenOffReceiverIsRegisteredExactlyWhileUnlocked() {
        heldLock()
        realPin()
        VaultLock.install(context)
        assertFalse(VaultLock.receiverRegistered)
        assertTrue(VaultLock.unlockByBiometric(context, VaultLock.generation))
        assertEquals(1, registers)
        assertTrue(VaultLock.receiverRegistered)
        // Unlocked again, nothing registers twice.
        assertFalse(VaultLock.unlockByBiometric(context, VaultLock.generation))
        assertEquals(1, registers)
        // Every way the tab locks unregisters it, once.
        val locks = listOf<() -> Unit>({ VaultLock.lock() }, { VaultLock.screenOff() }, { VaultLock.leave(0L) })
        for ((n, lock) in locks.withIndex()) {
            lock()
            assertEquals(LockState.Locked, VaultLock.state.value)
            assertFalse(VaultLock.receiverRegistered)
            assertEquals(n + 1, unregisters)
            lock()
            assertEquals(n + 1, unregisters)
            assertTrue(VaultLock.unlockByBiometric(context, VaultLock.generation))
            assertEquals(n + 2, registers)
        }
        VaultLock.forget(context) {}
        nextPosted().run()
        assertEquals(LockState.NotSetUp, VaultLock.state.value)
        assertFalse(VaultLock.receiverRegistered)
        assertEquals(4, unregisters)
    }

    @Test fun aHoldIsRefusedWithoutTheReceiverSoTheNextDepartureLocks() {
        heldLock(registers = false)
        realPin()
        VaultLock.install(context)
        assertTrue(VaultLock.unlockByBiometric(context, VaultLock.generation))
        assertEquals(LockState.Unlocked, VaultLock.state.value)
        assertFalse(VaultLock.receiverRegistered)
        VaultLock.holdForPicker(1_000L)
        VaultLock.leave(1_500L)
        assertEquals(LockState.Locked, VaultLock.state.value)
        assertFalse(VaultLock.pickerOpen(1_600L))

        // With the receiver registered, the same hold keeps the tab unlocked through the picker, and a screen-off
        // still locks it.
        heldLock(registers = true)
        assertTrue(VaultLock.unlockByBiometric(context, VaultLock.generation))
        VaultLock.holdForPicker(2_000L)
        VaultLock.leave(2_500L)
        assertEquals(LockState.Unlocked, VaultLock.state.value)
        assertTrue(VaultLock.pickerOpen(2_600L))
        VaultLock.screenOff()
        assertEquals(LockState.Locked, VaultLock.state.value)
        assertFalse(VaultLock.pickerOpen(2_700L))
    }

    @Test fun theThrottleIsFsbs() {
        val expected = listOf(0L, 0L, 0L, 0L, 0L, 30_000L, 60_000L, 120_000L, 240_000L, 480_000L, 900_000L)
        assertEquals(expected, (0..10).map(PinThrottle::delayAfter))
        assertEquals(900_000L, PinThrottle.delayAfter(40))
        assertEquals(900_000L, PinThrottle.delayAfter(Int.MAX_VALUE))
        assertEquals(listOf(5, 4, 3, 2, 1, 0, 0), (0..6).map(PinThrottle::attemptsLeft))
        // A wait in force, part run, and one that has run out, all in one boot.
        assertEquals(30_000L, PinThrottle.remaining(5, from = 100_000L, fromBoot = 3, now = 100_000L, boot = 3))
        assertEquals(20_000L, PinThrottle.remaining(5, from = 100_000L, fromBoot = 3, now = 110_000L, boot = 3))
        assertEquals(0L, PinThrottle.remaining(5, from = 100_000L, fromBoot = 3, now = 140_000L, boot = 3))
        // Free tries never wait, whatever is stored.
        assertEquals(0L, PinThrottle.remaining(4, from = null, fromBoot = 3, now = 0L, boot = 9))
        // This boot cannot measure it: nothing stored, another boot, or a clock earlier than the start. The full
        // wait starts again.
        assertEquals(null, PinThrottle.remaining(5, from = null, fromBoot = 3, now = 100_000L, boot = 3))
        assertEquals(null, PinThrottle.remaining(5, from = 100_000L, fromBoot = 3, now = 140_000L, boot = 4))
        assertEquals(null, PinThrottle.remaining(5, from = 100_000L, fromBoot = 3, now = 99_999L, boot = 3))
        // With no boot count from Android, the clock alone tells a reboot apart.
        val unknown = PinThrottle.UNKNOWN_BOOT
        assertEquals(10_000L, PinThrottle.remaining(5, from = 100_000L, fromBoot = unknown, now = 120_000L, boot = unknown))
        assertEquals(null, PinThrottle.remaining(5, from = 100_000L, fromBoot = unknown, now = 5_000L, boot = unknown))
    }

    @Test fun theWallClockIsNeverReadSoSettingItShortensNoWait() {
        // The store is handed elapsed realtime and the boot count only; VaultLock reads no wall clock at all.
        val lock = store()
        assertTrue(lock.set("123456".toCharArray()))
        repeat(5) { lock.verify("000000".toCharArray()) }
        assertEquals(30_000L, lock.waitMs())
        // Setting the wall clock forward or back moves neither clock the throttle reads, so the wait stands, and a
        // try made meanwhile derives nothing.
        val before = derives
        assertEquals(PinResult.Wait(30_000L), lock.verify("123456".toCharArray()))
        assertEquals(before, derives)
        // Only elapsed realtime runs it down.
        clock += 29_999L
        assertEquals(1L, lock.waitMs())
        clock += 1L
        assertEquals(0L, lock.waitMs())
        val source = java.io.File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultLock.kt").readText()
        for (name in listOf("currentTimeMillis", "Instant.now", "Date(")) {
            assertFalse(name, source.contains(name))
        }
        assertTrue(source.contains("SystemClock.elapsedRealtime()"))
        assertTrue(source.contains("Settings.Global.BOOT_COUNT"))
    }

    @Test fun aRebootStartsTheFullWaitAgainFromTheFirstLookAfterIt() {
        val lock = store()
        assertTrue(lock.set("123456".toCharArray()))
        repeat(5) { lock.verify("000000".toCharArray()) }
        clock += 30_000L
        assertEquals(PinResult.Wrong(0, 60_000L), lock.verify("000000".toCharArray()))
        assertEquals(6, prefs.getInt(VaultLockStore.FAILURES, 0))
        clock += 50_000L
        assertEquals(10_000L, lock.waitMs())
        // A reboot: the boot count moves, and elapsed realtime starts again near 0.
        boot += 1
        clock = 20_000L
        val before = derives
        assertEquals(PinResult.Wait(60_000L), lock.verify("123456".toCharArray()))
        assertEquals(before, derives)
        // The restarted wait is stored and runs down from that first look.
        assertEquals(20_000L, prefs.getLong(VaultLockStore.WAIT_FROM, 0L))
        assertEquals(boot, prefs.getInt(VaultLockStore.WAIT_BOOT, 0))
        clock += 59_999L
        assertEquals(1L, lock.waitMs())
        clock += 1L
        assertEquals(0L, lock.waitMs())
        assertEquals(PinResult.Ok, lock.verify("123456".toCharArray()))
        // A reboot whose elapsed clock happens to read later than the start still restarts the wait: the boot
        // count tells the two boots apart.
        repeat(5) { lock.verify("000000".toCharArray()) }
        assertEquals(30_000L, lock.waitMs())
        boot += 1
        clock += 3_600_000L
        assertEquals(30_000L, lock.waitMs())
    }

    @Test fun aWaitFromAnEarlierBuildsWallClockRestartsInFull() {
        // Earlier builds kept the wait's wall-clock end. It is never read: the full wait starts again.
        val lock = store()
        assertTrue(lock.set("123456".toCharArray()))
        prefs.edit().putInt(VaultLockStore.FAILURES, 7).putLong(VaultLockStore.LOCKED_UNTIL, 1L).commit()
        assertEquals(120_000L, lock.waitMs())
        assertFalse(prefs.contains(VaultLockStore.LOCKED_UNTIL))
        assertEquals(clock, prefs.getLong(VaultLockStore.WAIT_FROM, 0L))
        clock += 120_000L
        assertEquals(PinResult.Ok, lock.verify("123456".toCharArray()))
        for (key in listOf(VaultLockStore.FAILURES, VaultLockStore.WAIT_FROM, VaultLockStore.WAIT_BOOT, VaultLockStore.LOCKED_UNTIL)) {
            assertFalse(key, prefs.contains(key))
        }
    }

    @Test fun onlySixDigitsAreStoredAndARefusalNeverDerives() {
        val lock = store()
        for (bad in listOf("", "12345", "1234567", "12345678", "123456789", "12345a", "١٢٣٤٥٦", "12 456")) {
            assertFalse(bad, lock.set(bad.toCharArray()))
        }
        assertEquals(0, derives)
        assertFalse(lock.isSet())
        assertEquals(0, lock.length())
        assertTrue(lock.set("123456".toCharArray()))
        assertEquals(6, lock.length())
        assertEquals(1, derives)
        // An 8-digit PIN is refused like any other length, and the 6-digit one stays.
        assertFalse(lock.set("12345678".toCharArray()))
        assertEquals(6, lock.length())
        assertEquals(1, derives)
        assertEquals(PinResult.Ok, lock.verify("123456".toCharArray()))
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
        assertFalse(prefs.contains(VaultLockStore.WAIT_FROM))
        assertFalse(prefs.contains(VaultLockStore.WAIT_BOOT))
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
        assertTrue(lock.set("123456".toCharArray()))
        val before = derives
        for (other in listOf("12345", "1234567", "12345678", "123456789", "", "12345a")) {
            assertEquals(other, PinResult.BadLength, lock.verify(other.toCharArray()))
        }
        assertEquals(before, derives)
        assertFalse(prefs.contains(VaultLockStore.FAILURES))
        assertFalse(prefs.contains(VaultLockStore.WAIT_FROM))
        // A new PIN of 5, 7 or 8 digits is refused before the current one is tried, so nothing is counted either.
        for (next in listOf("12345", "1234567", "12345678")) {
            assertEquals(next, PinResult.BadLength, lock.change("123456".toCharArray(), next.toCharArray()))
        }
        assertEquals(before, derives)
        assertFalse(prefs.contains(VaultLockStore.FAILURES))
        assertEquals(6, lock.length())
    }

    @Test fun aStoredVerifierOfAnotherLengthStaysSetAndRefusesEveryPin() {
        // No build stores one (amendment 17). If one were found, it would still lock the tab, never read as no PIN.
        val lock = store()
        assertTrue(lock.set("123456".toCharArray()))
        prefs.edit().putInt(VaultLockStore.LENGTH, 8).commit()
        assertTrue(lock.isSet())
        assertEquals(8, lock.length())
        val before = derives
        for (pin in listOf("123456", "12345678")) assertEquals(pin, PinResult.BadLength, lock.verify(pin.toCharArray()))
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
        // Put back as it was, the wait's start included.
        assertEquals(2, prefs.getInt(VaultLockStore.FAILURES, 0))
        assertEquals(clock, prefs.getLong(VaultLockStore.WAIT_FROM, 0L))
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
        assertEquals(PinResult.Wrong(4, 0L), lock.change("000000".toCharArray(), "654321".toCharArray()))
        assertEquals(hash, prefs.getString(VaultLockStore.HASH, null))
        assertEquals(6, lock.length())
        // A new PIN that is not valid is refused before the current one is tried.
        val before = derives
        assertEquals(PinResult.BadLength, lock.change("123456".toCharArray(), "1234".toCharArray()))
        assertEquals(before, derives)
        assertEquals(PinResult.Ok, lock.change("123456".toCharArray(), "654321".toCharArray()))
        assertEquals(6, lock.length())
        assertNotEquals(hash, prefs.getString(VaultLockStore.HASH, null))
        assertEquals(PinResult.Wrong(4, 0L), lock.verify("123456".toCharArray()))
        assertEquals(PinResult.Ok, lock.verify("654321".toCharArray()))
        assertTrue(lock.clear())
        assertFalse(lock.isSet())
        assertEquals(PinResult.NotSetUp, lock.verify("654321".toCharArray()))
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
        assertEquals(6, VaultLock.LENGTH)
        assertEquals("fsb-phone-vault-lock", VaultLock.PREFS)
    }

    @Test fun fingerprintUnlockIsOffByDefaultNeedsAPinAndForgetClearsIt() {
        val lock = store()
        assertFalse(lock.biometric())
        assertEquals("biometric", VaultLockStore.BIOMETRIC)
        // No PIN, no fingerprint unlock: the PIN is its fallback.
        assertFalse(lock.setBiometric(true))
        assertFalse(lock.biometric())
        assertFalse(prefs.contains(VaultLockStore.BIOMETRIC))
        assertTrue(lock.set("123456".toCharArray()))
        assertTrue(lock.setBiometric(true))
        assertTrue(lock.biometric())
        // Changing the PIN keeps it.
        assertEquals(PinResult.Ok, lock.change("123456".toCharArray(), "654321".toCharArray()))
        assertTrue(lock.biometric())
        assertTrue(lock.setBiometric(false))
        assertFalse(lock.biometric())
        assertFalse(prefs.contains(VaultLockStore.BIOMETRIC))
        // Forgot PIN, Delete vault: forget clears the setting with the PIN.
        assertTrue(lock.setBiometric(true))
        assertTrue(lock.clear())
        assertFalse(lock.biometric())
        assertTrue(prefs.all.isEmpty())
        // The setting is a flag and nothing else: no PIN, no key.
        assertTrue(lock.set("123456".toCharArray()))
        assertTrue(lock.setBiometric(true))
        assertEquals(true, prefs.all[VaultLockStore.BIOMETRIC])
    }

    @Test fun clearThrottleEndsTheWaitAndTheCountLikeARightPin() {
        val lock = store()
        assertTrue(lock.set("123456".toCharArray()))
        // Five wrong tries start FSB's first wait; a sixth during it is not counted.
        repeat(6) { lock.verify("000000".toCharArray()) }
        assertEquals(5, prefs.getInt(VaultLockStore.FAILURES, 0))
        assertEquals(30_000L, lock.waitMs())
        assertTrue(lock.clearThrottle())
        assertEquals(0L, lock.waitMs())
        assertFalse(prefs.contains(VaultLockStore.FAILURES))
        assertFalse(prefs.contains(VaultLockStore.WAIT_FROM))
        assertFalse(prefs.contains(VaultLockStore.WAIT_BOOT))
        assertEquals(6, lock.length())
        assertEquals(PinResult.Wrong(4, 0L), lock.verify("000000".toCharArray()))
    }

    /**
     * VaultLock itself, on a fake Context over the memory prefs. Its done callbacks post to the main looper, which a
     * JVM test does not run, so this checks what happens at once and what its thread writes to the prefs.
     */
    @Test fun aFingerprintUnlocksOnlyFromLockedAndOnlyInTheGenerationItStartedIn() {
        assertTrue(store().set("123456".toCharArray()))
        // A wrong-PIN wait in force by the clocks VaultLock reads, which a fingerprint does not wait for.
        VaultLock.elapsed = { clock }
        VaultLock.bootCount = { boot }
        repeat(5) { store().verify("000000".toCharArray()) }
        assertTrue(store().waitMs() > 0L)
        assertTrue(store().setBiometric(true))
        assertTrue(VaultLock.biometricOn(context))

        // Every test starts the process-wide lock at Checking, and install finds the stored PIN.
        assertEquals(LockState.Checking, VaultLock.state.value)
        VaultLock.install(context)
        assertEquals(LockState.Locked, VaultLock.state.value)

        // A success from an earlier generation does not unlock: the tab locked, or the app was left, meanwhile.
        val before = VaultLock.generation
        VaultLock.screenOff()
        assertNotEquals(before, VaultLock.generation)
        assertFalse(VaultLock.unlockByBiometric(context, before))
        assertEquals(LockState.Locked, VaultLock.state.value)
        assertTrue(prefs.contains(VaultLockStore.FAILURES))

        // The same generation unlocks, whatever the PIN wait, and clears the count and the wait on the lock's thread.
        val started = VaultLock.generation
        assertTrue(VaultLock.unlockByBiometric(context, started))
        assertEquals(LockState.Unlocked, VaultLock.state.value)
        eventually("the throttle is cleared") {
            !prefs.contains(VaultLockStore.FAILURES) && !prefs.contains(VaultLockStore.WAIT_FROM)
        }
        assertEquals(0L, store().waitMs())
        // The PIN and the setting stay.
        assertEquals(6, store().length())
        assertTrue(store().biometric())

        // Only from Locked: a second success while Unlocked changes nothing.
        assertFalse(VaultLock.unlockByBiometric(context, VaultLock.generation))
        assertEquals(LockState.Unlocked, VaultLock.state.value)

        // Locked again, the earlier generation is spent.
        VaultLock.lock()
        assertEquals(LockState.Locked, VaultLock.state.value)
        assertFalse(VaultLock.unlockByBiometric(context, started))
        assertEquals(LockState.Locked, VaultLock.state.value)

        // The setting is written on the lock's thread, and forget clears it with the PIN.
        VaultLock.setBiometric(context, false) {}
        eventually("the setting is off") { !prefs.contains(VaultLockStore.BIOMETRIC) }
        assertFalse(VaultLock.biometricOn(context))
        VaultLock.setBiometric(context, true) {}
        eventually("the setting is on") { prefs.contains(VaultLockStore.BIOMETRIC) }
        VaultLock.forget(context) {}
        eventually("forget clears the PIN and the setting") { prefs.all.isEmpty() }
        assertFalse(VaultLock.biometricOn(context))
        VaultLock.lock()
    }

    private fun eventually(what: String, check: () -> Boolean) {
        val end = System.nanoTime() + 5_000_000_000L
        while (!check()) {
            if (System.nanoTime() > end) fail(what)
            Thread.sleep(10)
        }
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

    @Test fun aTabPromptCountsOnlyWhileOpenAndEndsOnceHoweverItAnswers() {
        VaultSurface.pickerOpen = { false }
        assertFalse(VaultSurface.prompting)
        VaultSurface.enter()
        val unlock = VaultSurface.promptOpened()
        assertTrue(VaultSurface.prompting)
        val show = VaultSurface.promptOpened()
        // A prompt that answers twice, or is cancelled and then answers, ends only itself.
        unlock()
        unlock()
        assertTrue(VaultSurface.prompting)
        show()
        assertFalse(VaultSurface.prompting)
        // A callback that never comes is ended when the last vault screen leaves, so the next visit starts at none.
        VaultSurface.promptOpened()
        VaultSurface.enter()
        VaultSurface.leave()
        assertTrue(VaultSurface.prompting)
        VaultSurface.leave()
        assertFalse(VaultSurface.prompting)
        VaultSurface.enter()
        assertFalse(VaultSurface.prompting)
        VaultSurface.leave()
    }

    /**
     * The locked-usable copy of the Lock screen PIN goes first, in its own commit, before the file (quick task
     * 261216-tr0, review 2A CR-01); a copy that will not go stops the reset with the vault left as it was.
     */
    @Test fun aResetDropsThePinCopyThenDeletesTheFileThenTheStateThenTheLegacyEntries() {
        val calls = mutableListOf<String>()
        fun ports(pin: Boolean = true, file: Boolean = true, state: Boolean = true, legacy: Boolean = true) = object : VaultRecovery.WipePorts {
            override fun dropDevicePin(): Boolean = pin.also { calls += "dropDevicePin" }
            override fun deleteFile(): Boolean = file.also { calls += "deleteFile" }
            override fun clearState(): Boolean = state.also { calls += "clearState" }
            override fun removeLegacy(): Boolean = legacy.also { calls += "removeLegacy" }
        }
        assertTrue(VaultRecovery.reset(ports()))
        assertEquals(listOf("dropDevicePin", "deleteFile", "clearState", "removeLegacy"), calls)
        calls.clear()
        assertFalse(VaultRecovery.reset(ports(pin = false)))
        assertEquals(listOf("dropDevicePin"), calls)
        calls.clear()
        assertFalse(VaultRecovery.reset(ports(file = false)))
        assertEquals(listOf("dropDevicePin", "deleteFile"), calls)
        calls.clear()
        assertFalse(VaultRecovery.reset(ports(state = false)))
        assertEquals(listOf("dropDevicePin", "deleteFile", "clearState"), calls)
        calls.clear()
        assertFalse(VaultRecovery.reset(ports(legacy = false)))
        assertEquals(listOf("dropDevicePin", "deleteFile", "clearState", "removeLegacy"), calls)
    }
}
