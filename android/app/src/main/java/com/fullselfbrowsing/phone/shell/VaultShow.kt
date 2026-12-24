package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.LockState
import kotlinx.coroutines.delay

/**
 * How long Show keeps a value on screen, for the saved entries' passwords and card numbers and the Lock screen PIN
 * alike (quick task 261216-tr0, review 2B IN-10). The README, DEVICE-GAP and the tab's own words promise 10 s.
 */
internal const val SHOW_MS = 10_000L

/**
 * A value Show put on screen: its entry's id, the value, and the tab's lock generation (VaultLock.generation) it was
 * read in. Held in plain remember state by the screen and dropped with it. toString names no value.
 */
internal class Shown(val id: String, val value: String, val generation: Int) {
    override fun toString(): String = "Shown"
}

/**
 * Show's rules as pure functions (review 2B IN-08), so a JVM test runs them as the screen does: the composables keep
 * the state and call these from their effects. There is no Compose UI test in this project's stack, so which effect
 * calls them stays pinned by VaultTabSourceTest.
 */
internal object ShowRules {
    /**
     * Whether shown may stay on screen: the tab is Unlocked, still in the lock generation the value was read in, and
     * its entry is still listed. A lock, a lock followed by an unlock, or the entry leaving the list drops it.
     */
    fun stays(shown: Shown?, lock: LockState, generation: Int, ids: Collection<String>): Boolean =
        shown != null && lock == LockState.Unlocked && generation == shown.generation && shown.id in ids

    /**
     * Holds for SHOW_MS, then hides. A hold cancelled first, as a composable's effect is cancelled when the value
     * changes or the screen leaves, never hides: a new Show starts its own full time, and a dropped value is already
     * gone. wait is delay on the phone; a test passes its own.
     */
    suspend fun hideAfter(wait: suspend (Long) -> Unit = { delay(it) }, hide: () -> Unit) {
        wait(SHOW_MS)
        hide()
    }
}
