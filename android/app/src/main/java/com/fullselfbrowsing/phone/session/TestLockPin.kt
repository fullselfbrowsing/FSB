package com.fullselfbrowsing.phone.session

import android.content.Context
import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.security.SecureRandom
import java.util.Locale

/**
 * The test lock screen's PIN (quick task 261216-j18, D-07): six synthetic digits from [SecureRandom], made the first
 * time Settings is saved with Test lock screen on, and kept after that in their own `test-lock` prefs file, which is
 * out of backup and phone-to-phone transfer. It is not the phone's PIN and never stands in for it.
 *
 * Only the test lock screen, Auto-Login and the Settings row read it. It never goes on the bridge, into a log, a
 * recording, the audit log or the usage meter, and it has nothing to do with the vault.
 */
internal object TestLockPin {
    const val PREFS = "test-lock"
    private const val PIN = "pin"
    private val SIX_DIGITS = Regex("[0-9]{6}")

    private val writes = MutableStateFlow(0)

    /** Moves on after each [ensure] from a context, once its commit is done, so a screen showing the PIN reads it again. */
    val written: StateFlow<Int> = writes.asStateFlow()

    /** The stored PIN, or a new one, written with commit. Off the main thread: it may wait on the disk. */
    @Synchronized
    fun ensure(context: Context): String {
        val pin = ensure(prefs(context))
        writes.value = writes.value + 1
        return pin
    }

    /** The stored PIN, or null. It never makes one. */
    fun read(context: Context): String? = read(prefs(context))

    internal fun ensure(prefs: SharedPreferences, random: SecureRandom = SecureRandom()): String {
        read(prefs)?.let { return it }
        // Locale.ROOT: a phone set to a language with its own digits still gets the ASCII digits the keypad has.
        val pin = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000))
        prefs.edit().putString(PIN, pin).commit()
        return pin
    }

    /** Six ASCII digits, or null for a missing value, a value of another type or anything else. */
    internal fun read(prefs: SharedPreferences): String? =
        runCatching { prefs.getString(PIN, null) }.getOrNull()?.takeIf { SIX_DIGITS.matches(it) }

    private fun prefs(context: Context): SharedPreferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
