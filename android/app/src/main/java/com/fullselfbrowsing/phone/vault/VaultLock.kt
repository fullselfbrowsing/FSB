package com.fullselfbrowsing.phone.vault

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.Executors
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/** Where the Vault tab's lock stands. Checking until the stored PIN has been looked for, once per process. */
internal enum class LockState { Checking, NotSetUp, Locked, Unlocked }

/** What one PIN try came to. */
internal sealed interface PinResult {
    data object Ok : PinResult

    /** The PIN did not match. The try was counted; retryAfterMs is the wait it started, 0 while tries are free. */
    data class Wrong(val attemptsLeft: Int, val retryAfterMs: Long) : PinResult

    /** Too many wrong tries: nothing was tried, and the next try opens in retryAfterMs. */
    data class Wait(val retryAfterMs: Long) : PinResult

    /** Not 6 digits, or not the stored PIN's length. Refused before any derivation, and not counted. */
    data object BadLength : PinResult

    data object NotSetUp : PinResult

    /** The prefs or the derivation failed. The try was not counted. */
    data object Failed : PinResult
}

/**
 * FSB's PIN throttle (vault-keys.js THROTTLE, delayAfter and throttleStatus): five free tries, then a wait of
 * 30 s that doubles with each further wrong try, up to 15 minutes.
 *
 * The wait is timed in elapsed realtime, which the owner cannot set, within one boot, told apart by Android's boot
 * count. Moving the wall clock, forward or back, changes nothing. Elapsed realtime starts again at every boot, so
 * after a reboot the full wait the count allows starts again from the first look at it.
 */
internal object PinThrottle {
    const val FREE_ATTEMPTS = 5
    const val BASE_DELAY_MS = 30_000L
    const val MAX_DELAY_MS = 900_000L

    /** The boot count when Android does not give one. Two unknown boots are told apart by the clock alone. */
    const val UNKNOWN_BOOT = -1

    fun delayAfter(failures: Int): Long =
        if (failures < FREE_ATTEMPTS) 0L else minOf(BASE_DELAY_MS shl minOf(failures - FREE_ATTEMPTS, 16), MAX_DELAY_MS)

    /**
     * How long the next try still waits, 0 when it may run now. from is the elapsed realtime the wait began at, in
     * boot fromBoot. Null when this boot cannot measure it: no start was stored, the boot count differs, or the clock
     * reads earlier than the start, which only a reboot does. The caller then starts the full wait again, now.
     */
    fun remaining(failures: Int, from: Long?, fromBoot: Int, now: Long, boot: Int): Long? {
        val delay = delayAfter(failures)
        if (delay == 0L) return 0L
        if (from == null || fromBoot != boot || now < from) return null
        return (from + delay - now).coerceIn(0L, delay)
    }

    fun attemptsLeft(failures: Int): Int = maxOf(0, FREE_ATTEMPTS - failures)
}

/**
 * The stored PIN verifier: a PBKDF2-HMAC-SHA256 hash with a 16-byte random salt, and FSB's throttle. The PIN locks
 * the Vault tab and nothing else: it derives, wraps and unwraps no key. Every value is read through the vault file's
 * key. Once the vault is updated (2026-12-16, quick task 261216-pn6) that key needs no fingerprint and works only
 * while the phone is unlocked; on a vault not yet updated each operation still asks for one biometric.
 *
 * PBKDF2 is not memory-hard. Anyone holding a copy of these prefs could try every 6-digit PIN on a GPU in seconds
 * to minutes. The tab lock is still the gate in front of the values: once the vault is updated, the PIN or the tab's
 * fingerprint is all that stands before Show and Export on an unlocked phone, and before that one biometric per
 * operation stands behind it too. The throttle is the defence against guessing on the phone. An offline crack needs
 * these prefs, which are app-private and kept out of cloud backup and phone-to-phone transfer, so it needs root, and
 * root on an unlocked phone can already use the vault file's key, fsb.phone.vault.key, without any PIN. Opening the
 * tab opens no key, so the hash gives root nothing it does not already have (review IN-05).
 *
 * Every write is a commit(), so a counted try is on disk before the derivation runs: a crash during it counts the
 * try, as FSB's countedTry does. The throttle's clock is elapsed, elapsed realtime, with boot, Android's boot count
 * (PinThrottle): the wall clock is never read, so setting it neither shortens nor stretches a wait.
 */
internal class VaultLockStore(
    private val prefs: SharedPreferences,
    private val elapsed: () -> Long,
    private val boot: () -> Int,
    private val derive: (CharArray, ByteArray, Int) -> ByteArray,
    private val iterations: () -> Int,
    private val random: SecureRandom,
) {
    fun isSet(): Boolean = length() != 0

    /**
     * The stored PIN's length while a complete verifier is stored, otherwise 0. Only 6 is ever stored (amendment 17).
     * A complete verifier of any other length still counts as set, and verify refuses every PIN against it, so a
     * stray one can only be reset, never read as no PIN at all.
     */
    fun length(): Int {
        val length = runCatching { prefs.getInt(LENGTH, 0) }.getOrDefault(0)
        val complete = prefs.contains(HASH) && prefs.contains(SALT) && prefs.contains(ITERATIONS)
        return if (complete && length > 0) length else 0
    }

    /** Stores a new PIN, which must be exactly 6 digits, and clears the throttle. Zeroes pin. */
    fun set(pin: CharArray): Boolean {
        try {
            if (!valid(pin)) return false
            val salt = ByteArray(SALT_BYTES).also(random::nextBytes)
            var hash: ByteArray? = null
            return try {
                val count = iterations()
                hash = derive(pin, salt, count)
                prefs.edit()
                    .putInt(VERSION, 1)
                    .putString(SALT, encode(salt))
                    .putString(HASH, encode(hash))
                    .putInt(ITERATIONS, count)
                    .putInt(LENGTH, pin.size)
                    .remove(FAILURES)
                    .remove(WAIT_FROM)
                    .remove(WAIT_BOOT)
                    .remove(LOCKED_UNTIL)
                    .commit()
            } catch (_: Exception) {
                false
            } finally {
                hash?.fill(0)
                salt.fill(0)
            }
        } finally {
            pin.fill('\u0000')
        }
    }

    /**
     * One counted try (FSB's countedTry). A PIN that is not 6 digits, or not the stored PIN's length, is refused
     * without a derivation and is not counted. While a wait runs, nothing is derived. Otherwise the failure count and the next wait are committed
     * first; a match clears them, and a derivation that throws puts the old ones back. Zeroes pin.
     */
    fun verify(pin: CharArray): PinResult {
        try {
            val length = length()
            if (length == 0) return PinResult.NotSetUp
            if (pin.size != length || pin.size != VaultLock.LENGTH || !digits(pin)) return PinResult.BadLength
            val failures = runCatching { prefs.getInt(FAILURES, 0) }.getOrDefault(0).coerceAtLeast(0)
            val wait = pendingWait(failures)
            if (wait > 0) return PinResult.Wait(wait)
            val before = waitStart()
            val (salt, stored, count) = try {
                Triple(decode(prefs.getString(SALT, null)), decode(prefs.getString(HASH, null)), prefs.getInt(ITERATIONS, 0))
            } catch (_: Exception) {
                return PinResult.Failed
            }
            val counted = failures + 1
            val committed = try {
                prefs.edit().putInt(FAILURES, counted).putLong(WAIT_FROM, elapsed()).putInt(WAIT_BOOT, boot())
                    .remove(LOCKED_UNTIL).commit()
            } catch (_: Exception) {
                false
            }
            if (!committed) {
                salt.fill(0)
                stored.fill(0)
                return PinResult.Failed
            }
            var derived: ByteArray? = null
            try {
                derived = derive(pin, salt, count)
            } catch (_: Exception) {
                restore(failures, before)
                stored.fill(0)
                return PinResult.Failed
            } finally {
                salt.fill(0)
            }
            try {
                if (MessageDigest.isEqual(stored, derived)) {
                    clearThrottle()
                    return PinResult.Ok
                }
                return PinResult.Wrong(PinThrottle.attemptsLeft(counted), PinThrottle.delayAfter(counted))
            } finally {
                derived?.fill(0)
                stored.fill(0)
            }
        } finally {
            pin.fill('\u0000')
        }
    }

    /**
     * Changes the PIN: the current one is a counted try, and on Ok the new one, which must be 6 digits, is
     * stored with a new salt. A new PIN that is not valid is refused before the current one is tried. Zeroes both.
     */
    fun change(current: CharArray, next: CharArray): PinResult {
        try {
            if (!valid(next)) return PinResult.BadLength
            val checked = verify(current)
            if (checked != PinResult.Ok) return checked
            return if (set(next)) PinResult.Ok else PinResult.Failed
        } finally {
            current.fill('\u0000')
            next.fill('\u0000')
        }
    }

    /** Forgets the PIN, the throttle and the fingerprint unlock setting. */
    fun clear(): Boolean = runCatching { prefs.edit().clear().commit() }.getOrDefault(false)

    /** Clears the wrong-PIN count and its wait, as a right PIN does. */
    fun clearThrottle(): Boolean = runCatching {
        prefs.edit().remove(FAILURES).remove(WAIT_FROM).remove(WAIT_BOOT).remove(LOCKED_UNTIL).commit()
    }.getOrDefault(false)

    /** Whether the owner turned on fingerprint unlock of the tab (amendment 18). Off by default. */
    fun biometric(): Boolean = runCatching { prefs.getBoolean(BIOMETRIC, false) }.getOrDefault(false)

    /**
     * Stores the fingerprint unlock setting. Turning it on needs a stored PIN, which stays the fallback, so it is
     * refused with none. Turning it off removes the setting.
     */
    fun setBiometric(on: Boolean): Boolean = runCatching {
        if (on) isSet() && prefs.edit().putBoolean(BIOMETRIC, true).commit()
        else prefs.edit().remove(BIOMETRIC).commit()
    }.getOrDefault(false)

    /** How long the next try must wait, 0 when it may run now. */
    fun waitMs(): Long = pendingWait(runCatching { prefs.getInt(FAILURES, 0) }.getOrDefault(0).coerceAtLeast(0))

    /** The stored start of the wait and its boot, or null with none. */
    private fun waitStart(): Pair<Long, Int>? = runCatching {
        if (!prefs.contains(WAIT_FROM)) null
        else prefs.getLong(WAIT_FROM, 0L) to prefs.getInt(WAIT_BOOT, PinThrottle.UNKNOWN_BOOT)
    }.getOrNull()

    /**
     * The wait in force for failures. When this boot cannot measure it (PinThrottle.remaining), the full wait starts
     * again now, and that start is committed, so it runs down from here.
     */
    private fun pendingWait(failures: Int): Long {
        val delay = PinThrottle.delayAfter(failures)
        if (delay == 0L) return 0L
        val now = elapsed()
        val bootNow = boot()
        val start = waitStart()
        PinThrottle.remaining(failures, start?.first, start?.second ?: PinThrottle.UNKNOWN_BOOT, now, bootNow)?.let { return it }
        runCatching { prefs.edit().putLong(WAIT_FROM, now).putInt(WAIT_BOOT, bootNow).remove(LOCKED_UNTIL).commit() }
        return delay
    }

    private fun restore(failures: Int, start: Pair<Long, Int>?) {
        runCatching {
            val edit = prefs.edit()
            if (failures == 0) edit.remove(FAILURES) else edit.putInt(FAILURES, failures)
            if (start == null) edit.remove(WAIT_FROM).remove(WAIT_BOOT)
            else edit.putLong(WAIT_FROM, start.first).putInt(WAIT_BOOT, start.second)
            edit.commit()
        }
    }

    private fun valid(pin: CharArray): Boolean = pin.size == VaultLock.LENGTH && digits(pin)

    private fun digits(pin: CharArray): Boolean = pin.all { it in '0'..'9' }

    private fun encode(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)

    private fun decode(text: String?): ByteArray = Base64.getDecoder().decode(requireNotNull(text))

    companion object {
        const val VERSION = "v"
        const val SALT = "salt"
        const val HASH = "hash"
        const val ITERATIONS = "iterations"
        const val LENGTH = "length"
        const val FAILURES = "failures"

        /** The elapsed realtime the current wait began at, and the boot count it was read in. */
        const val WAIT_FROM = "waitFrom"
        const val WAIT_BOOT = "waitBoot"

        /** The wall-clock end of a wait, as earlier builds kept it. Never read; removed on the next throttle write. */
        const val LOCKED_UNTIL = "lockedUntil"
        const val BIOMETRIC = "biometric"
        const val SALT_BYTES = 16
    }
}

/**
 * Keeps the tab unlocked while the owner is in a system file picker, which stops the app's screen like any other
 * departure (binding answer 8, modelled on NotificationAsk's opened-at window). A hold set just before a picker
 * opens turns the next stop into a recorded departure; coming back within HOLD_MS keeps the tab unlocked, and
 * coming back later, or with the clock gone backwards, locks it. A screen-off locks it whatever the hold
 * (amendment 15). Times are elapsed realtime.
 */
internal class LockSession {
    private var heldAt: Long? = null
    private var leftAt: Long? = null

    @Synchronized
    fun holdForPicker(now: Long) {
        heldAt = now
    }

    @Synchronized
    fun releaseHold() {
        heldAt = null
    }

    /** True to lock. A hold set within the last HOLD_START_MS is consumed and the departure recorded instead. */
    @Synchronized
    fun leave(now: Long): Boolean {
        val held = heldAt
        heldAt = null
        if (held != null && now >= held && now - held < HOLD_START_MS) {
            leftAt = now
            return false
        }
        leftAt = null
        return true
    }

    /** True to lock: the recorded departure was HOLD_MS or more ago, or the clock reads earlier than it. */
    @Synchronized
    fun cameBack(now: Long): Boolean {
        val left = leftAt ?: return false
        leftAt = null
        return now < left || now - left >= HOLD_MS
    }

    /** Always true: a screen-off locks, and drops any hold and recorded departure. */
    @Synchronized
    fun screenOff(): Boolean {
        heldAt = null
        leftAt = null
        return true
    }

    /** Whether a picker the tab opened is still in front, as far as the recorded departure says. */
    @Synchronized
    fun pickerOpen(now: Long): Boolean {
        val left = leftAt ?: return false
        return now - left in 0 until HOLD_MS
    }

    companion object {
        /** A hold counts only for the stop that follows it within this long. */
        const val HOLD_START_MS = 10_000L

        /** The longest a picker may stay open with the tab kept unlocked. */
        const val HOLD_MS = 300_000L
    }
}

/**
 * The Vault tab's lock, for the whole process. Unlocked lives in memory only, so process death locks it too. The tab
 * locks on Lock Vault, whenever the app's screen stops for anything but a configuration change (except across one
 * picker hold), and on every screen-off. generation moves on every lock and forget, so work started while unlocked
 * can tell that the tab locked under it.
 *
 * The PIN is 6 digits (amendment 17). The owner may also turn on fingerprint unlock (amendment 18): the tab proves
 * a strong biometric by itself and then calls unlockByBiometric. This object only stores that setting and unlocks;
 * it holds no key and checks no fingerprint.
 *
 * Derivations run on the one fsb-vault-lock thread, never on main and never behind a vault-file operation. Every
 * done runs on the main thread.
 */
internal object VaultLock {
    const val PREFS = "fsb-phone-vault-lock"
    const val LENGTH = 6

    /** Iterations timed once to calibrate, and the derivation time they are scaled to. */
    private const val SAMPLE_ITERATIONS = 20_000L
    private const val TARGET_MS = 250L
    const val MIN_ITERATIONS = 100_000
    const val MAX_ITERATIONS = 2_000_000

    private val mutableState = MutableStateFlow(LockState.Checking)
    val state: StateFlow<LockState> = mutableState

    @Volatile
    var generation = 0
        private set

    private val executor = Executors.newSingleThreadExecutor { task -> Thread(task, "fsb-vault-lock").apply { isDaemon = true } }
    private val main by lazy { Handler(Looper.getMainLooper()) }

    /**
     * Runs a done on the main thread: the main looper's post on a phone. A test sets it, and can run what was posted
     * after it moved the lock, to see that a late result does not unlock.
     */
    @Volatile
    internal var post: (Runnable) -> Unit = ::mainPost

    /**
     * Registers the screen-off receiver on the application context: true when it is registered. A test sets it, and
     * unregister, to see that the receiver is held exactly while Unlocked.
     */
    @Volatile
    internal var register: (Context, BroadcastReceiver) -> Boolean = ::registerScreenOff

    @Volatile
    internal var unregister: (Context, BroadcastReceiver) -> Unit = ::unregisterScreenOff

    private fun mainPost(task: Runnable) {
        main.post(task)
    }

    private fun registerScreenOff(app: Context, receiver: BroadcastReceiver): Boolean = runCatching {
        ContextCompat.registerReceiver(app, receiver, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)
    }.isSuccess

    private fun unregisterScreenOff(app: Context, receiver: BroadcastReceiver) {
        runCatching { app.unregisterReceiver(receiver) }
    }
    private val random by lazy { SecureRandom() }
    private val session = LockSession()

    private var registered: Context? = null
    private val screenOffReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_SCREEN_OFF) screenOff()
        }
    }

    /** Looks for a stored PIN once, off the main thread. Later calls do nothing. */
    fun install(context: Context) {
        if (mutableState.value != LockState.Checking) return
        val set = store(context.applicationContext).isSet()
        synchronized(this) {
            if (mutableState.value == LockState.Checking) {
                mutableState.value = if (set) LockState.Locked else LockState.NotSetUp
            }
        }
    }

    /** Stores the first PIN and unlocks. Only from NotSetUp; false with nothing stored otherwise. */
    fun setUp(context: Context, pin: CharArray, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        val started = generation
        executor.execute {
            val ok = try {
                val store = store(app)
                mutableState.value == LockState.NotSetUp && !store.isSet() && store.set(pin)
            } catch (_: Exception) {
                false
            } finally {
                pin.fill('\u0000')
            }
            post {
                if (ok) {
                    // A lock or a departure while it was stored leaves the new PIN set and the tab locked.
                    moveTo(app, if (generation == started) LockState.Unlocked else LockState.Locked)
                }
                done(ok)
            }
        }
    }

    /** One counted try that unlocks on Ok, unless the tab was locked again while it ran. */
    fun unlock(context: Context, pin: CharArray, done: (PinResult) -> Unit) {
        val app = context.applicationContext
        val started = generation
        executor.execute {
            val result = verify(app, pin)
            post {
                if (result == PinResult.Ok && generation == started && mutableState.value == LockState.Locked) {
                    moveTo(app, LockState.Unlocked)
                }
                done(result)
            }
        }
    }

    /** One counted try that leaves the lock as it is: the PIN asked again before an export. */
    fun check(context: Context, pin: CharArray, done: (PinResult) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val result = verify(app, pin)
            post { done(result) }
        }
    }

    fun change(context: Context, current: CharArray, next: CharArray, done: (PinResult) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val result = try {
                store(app).change(current, next)
            } catch (_: Exception) {
                PinResult.Failed
            } finally {
                current.fill('\u0000')
                next.fill('\u0000')
            }
            post { done(result) }
        }
    }

    /** Lock Vault, and every other lock: drops any picker hold too. */
    fun lock() {
        session.screenOff()
        lockNow()
    }

    /**
     * Unlocks after the tab's fingerprint prompt succeeded, exactly as a right PIN does, and clears the wrong-PIN
     * count and its wait. Only from Locked, and only when startedGeneration, read before the prompt opened, is
     * still the generation: a success that arrives after a lock, a departure, a screen-off or a forget does not
     * unlock. A PIN throttle wait does not stop it. On the main thread; true when it unlocked.
     */
    fun unlockByBiometric(context: Context, startedGeneration: Int): Boolean {
        val app = context.applicationContext
        synchronized(this) {
            if (generation != startedGeneration || mutableState.value != LockState.Locked) return false
            moveTo(app, LockState.Unlocked)
        }
        executor.execute { runCatching { store(app).clearThrottle() } }
        return true
    }

    /** Whether fingerprint unlock of the tab is on. Reads prefs, so not on the main thread. */
    fun biometricOn(context: Context): Boolean = store(context.applicationContext).biometric()

    /** Turns fingerprint unlock of the tab on or off. On needs a stored PIN. done runs on main. */
    fun setBiometric(context: Context, on: Boolean, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val ok = try {
                store(app).setBiometric(on)
            } catch (_: Exception) {
                false
            }
            post { done(ok) }
        }
    }

    /**
     * Forgets the PIN and the fingerprint unlock setting after the vault was reset or deleted, and returns to Not
     * set up.
     */
    fun forget(context: Context, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val ok = try {
                store(app).clear()
            } catch (_: Exception) {
                false
            }
            post {
                session.screenOff()
                lockNow()
                if (ok) moveTo(app, LockState.NotSetUp)
                done(ok)
            }
        }
    }

    /**
     * Called just before a vault file picker opens. Only an unlocked tab holds, and only while the screen-off
     * receiver is registered, so a screen-off during the picker always locks.
     */
    @Synchronized
    fun holdForPicker(now: Long) {
        if (mutableState.value == LockState.Unlocked && registered != null) session.holdForPicker(now)
    }

    fun releaseHold() = session.releaseHold()

    /** The app's screen stopped for anything but a configuration change. */
    fun leave(now: Long) {
        if (session.leave(now)) lockNow()
    }

    /** The app's screen started again. */
    fun cameBack(now: Long) {
        if (session.cameBack(now)) lockNow()
    }

    /** The screen went off: lock, whatever the hold (amendment 15). */
    fun screenOff() {
        session.screenOff()
        lockNow()
    }

    fun pickerOpen(now: Long): Boolean = session.pickerOpen(now)

    /** Whether the screen-off receiver is registered now. For tests. */
    internal val receiverRegistered: Boolean
        @Synchronized get() = registered != null

    /**
     * Tests only: back to Checking, with no hold, the receiver unregistered, and the phone's clocks, poster and
     * receiver calls put back, so one test's lock never leaks into the next. The generation keeps counting.
     */
    @Synchronized
    internal fun resetForTest() {
        session.screenOff()
        val was = registered
        registered = null
        if (was != null) runCatching { unregister(was, screenOffReceiver) }
        generation++
        mutableState.value = LockState.Checking
        post = ::mainPost
        register = ::registerScreenOff
        unregister = ::unregisterScreenOff
        elapsed = { SystemClock.elapsedRealtime() }
        bootCount = ::phoneBootCount
    }

    /** The stored PIN's length, 6, or 0 with none. Reads prefs, so not on the main thread. */
    fun pinLength(context: Context): Int = store(context.applicationContext).length()

    /** PBKDF2-HMAC-SHA256 with a 256-bit output. The spec's copy of the PIN is cleared whatever happens. */
    fun pbkdf2(pin: CharArray, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(pin, salt, iterations, 256)
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }

    /** The iteration count that takes about TARGET_MS, from the time SAMPLE_ITERATIONS took, clamped. */
    fun calibrate(sampleMs: Long): Int {
        val ms = maxOf(1L, sampleMs)
        val scaled = TARGET_MS * SAMPLE_ITERATIONS / ms
        return scaled.coerceIn(MIN_ITERATIONS.toLong(), MAX_ITERATIONS.toLong()).toInt()
    }

    private fun measuredIterations(): Int {
        val pin = CharArray(LENGTH) { '0' }
        val salt = ByteArray(VaultLockStore.SALT_BYTES)
        val started = System.nanoTime()
        pbkdf2(pin, salt, SAMPLE_ITERATIONS.toInt()).fill(0)
        val elapsed = (System.nanoTime() - started) / 1_000_000L
        pin.fill('\u0000')
        return calibrate(elapsed)
    }

    private fun verify(app: Context, pin: CharArray): PinResult = try {
        store(app).verify(pin)
    } catch (_: Exception) {
        PinResult.Failed
    } finally {
        pin.fill('\u0000')
    }

    /** The throttle's clocks (PinThrottle): elapsed realtime and Android's boot count. Tests set them. */
    @Volatile
    internal var elapsed: () -> Long = { SystemClock.elapsedRealtime() }

    @Volatile
    internal var bootCount: (Context) -> Int = ::phoneBootCount

    private fun phoneBootCount(app: Context): Int =
        runCatching { Settings.Global.getInt(app.contentResolver, Settings.Global.BOOT_COUNT, PinThrottle.UNKNOWN_BOOT) }
            .getOrDefault(PinThrottle.UNKNOWN_BOOT)

    private fun store(app: Context): VaultLockStore = VaultLockStore(
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE),
        elapsed,
        { bootCount(app) },
        ::pbkdf2,
        ::measuredIterations,
        random,
    )

    /** Called on every lock and forget, after generation moves, on the locking thread. */
    private val lockListeners = java.util.concurrent.CopyOnWriteArrayList<() -> Unit>()

    /** Runs listener on every later lock, so work the tab started can drop what it holds at once. Added once. */
    fun onLock(listener: () -> Unit) {
        lockListeners.addIfAbsent(listener)
    }

    @Synchronized
    private fun lockNow() {
        generation++
        if (mutableState.value == LockState.Unlocked) moveTo(null, LockState.Locked)
        for (listener in lockListeners) runCatching { listener() }
    }

    /** Moves the state, with the screen-off receiver registered exactly while it is Unlocked. */
    @Synchronized
    private fun moveTo(app: Context?, next: LockState) {
        mutableState.value = next
        if (next == LockState.Unlocked) {
            if (registered == null && app != null) {
                val ok = runCatching { register(app, screenOffReceiver) }.getOrDefault(false)
                if (ok) registered = app
            }
        } else {
            val was = registered
            registered = null
            if (was != null) runCatching { unregister(was, screenOffReceiver) }
        }
    }
}
