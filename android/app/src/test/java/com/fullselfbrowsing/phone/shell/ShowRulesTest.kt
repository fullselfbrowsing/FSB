package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.LockState
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-tr0, review 2B IN-08 and IN-10: Show's timer and its drops, run on the JVM through the pure rules
 * the Vault tab's list and Lock screen PIN section call (ShowRules). The project has no Robolectric or Compose UI test,
 * so the effects that call them are pinned from the sources at the end.
 */
class ShowRulesTest {
    private val root = "android/app/src/main/java/com/fullselfbrowsing/phone"

    @Test fun showHoldsForTenSecondsThenHides() = runBlocking {
        assertEquals(10_000L, SHOW_MS)
        val asked = ArrayList<Long>()
        var hidden = false
        ShowRules.hideAfter(wait = { asked += it }) { hidden = true }
        assertEquals(listOf(SHOW_MS), asked)
        assertTrue(hidden)
    }

    @Test fun aHoldCancelledBeforeItsTimeNeverHides() = runBlocking {
        // What a composable's effect does when the value changes (a new Show) or the section leaves the screen.
        val gate = CompletableDeferred<Unit>()
        var hidden = false
        val hold = launch(start = CoroutineStart.UNDISPATCHED) { ShowRules.hideAfter(wait = { gate.await() }) { hidden = true } }
        assertTrue(hold.isActive)
        hold.cancel()
        hold.join()
        gate.complete(Unit)
        assertFalse(hidden)
        assertTrue(hold.isCancelled)
    }

    @Test fun theRealHoldIsAWaitNotAnInstantHide() = runBlocking {
        // The phone's own wait, delay(SHOW_MS): still holding after a moment, and nothing hidden.
        var hidden = false
        val ended = withTimeoutOrNull(200) { ShowRules.hideAfter { hidden = true } }
        assertNull(ended)
        assertFalse(hidden)
    }

    @Test fun aShownValueStaysOnlyWhileUnlockedInItsGenerationAndListed() {
        val shown = Shown("pin-1", "428913", generation = 7)
        val ids = listOf("pin-1")
        assertTrue(ShowRules.stays(shown, LockState.Unlocked, 7, ids))
        // A lock drops it, whatever the generation.
        for (lock in LockState.entries.filter { it != LockState.Unlocked }) {
            assertFalse(lock.name, ShowRules.stays(shown, lock, 7, ids))
        }
        // A lock and an unlock: Unlocked again, in a later generation.
        assertFalse(ShowRules.stays(shown, LockState.Unlocked, 8, ids))
        // The entry left the list: a delete, an import, a reload that no longer lists it.
        assertFalse(ShowRules.stays(shown, LockState.Unlocked, 7, emptyList()))
        assertFalse(ShowRules.stays(shown, LockState.Unlocked, 7, listOf("pin-2")))
        assertFalse(ShowRules.stays(null, LockState.Unlocked, 7, ids))
        // The value never prints.
        assertFalse(shown.toString().contains("428913"))
        assertFalse("$shown".contains("428913"))
    }

    /** The sequence the section runs, step by step, through the same rules: show, time up; show, lock; show, leave. */
    @Test fun theSectionsSequenceDropsTheValueOnTimeLockGenerationAndLeave() = runBlocking {
        var shown: Shown? = null
        fun check(lock: LockState, generation: Int, ids: List<String>) {
            if (shown != null && !ShowRules.stays(shown, lock, generation, ids)) shown = null
        }
        // Time up.
        shown = Shown("a", "1234", 1)
        ShowRules.hideAfter(wait = {}) { shown = null }
        assertNull(shown)
        // A lock while shown.
        shown = Shown("a", "1234", 1)
        check(LockState.Unlocked, 1, listOf("a"))
        assertEquals("a", shown?.id)
        check(LockState.Locked, 2, listOf("a"))
        assertNull(shown)
        // Unlocked again in a later generation: a value read before the lock is not kept.
        shown = Shown("a", "1234", 1)
        check(LockState.Unlocked, 3, listOf("a"))
        assertNull(shown)
        // Leaving: the section's onDispose sets it to null, and the hold it had is cancelled, so it never fires later.
        shown = Shown("a", "1234", 3)
        val gate = CompletableDeferred<Unit>()
        var fired = false
        val hold = launch(start = CoroutineStart.UNDISPATCHED) { ShowRules.hideAfter(wait = { gate.await() }) { fired = true } }
        hold.cancel()
        shown = null
        gate.complete(Unit)
        hold.join()
        assertFalse(fired)
        assertNull(shown)
    }

    @Test fun everyShowUsesTheseRulesAndOneTime() {
        // One list shows passwords, card numbers and the lock screen PIN, so there is one shown value and one rule.
        val list = source("shell/VaultCards.kt")
        for (expression in listOf(
            "var shown by remember { mutableStateOf<Shown?>(null) }",
            "LaunchedEffect(shown) { if (shown != null) ShowRules.hideAfter { shown = null } }",
            "LaunchedEffect(lock, visibleIds, shown) {\n        if (shown != null && !ShowRules.stays(shown, lock, VaultLock.generation, visibleIds)) shown = null\n    }",
            "val visibleIds = visiblePins + visible.map { it.id }",
            "DisposableEffect(Unit) { onDispose { shown = null } }",
            "else -> shown = Shown(id, value, generation)",
        )) assertTrue(expression, list.contains(expression))
        assertFalse(source("shell/VaultDevicePin.kt").contains("Shown("))
        // One Show time: no screen holds its own number of milliseconds.
        val shell = File(File(System.getProperty("fsb.repo.root")), "$root/shell").listFiles()!!.filter { it.name.endsWith(".kt") }
        for (file in shell) assertFalse(file.name, file.readText().contains("delay(10_000)"))
        assertEquals(1, shell.count { it.readText().contains("const val SHOW_MS") })
    }

    private fun source(name: String): String = File(File(System.getProperty("fsb.repo.root")), "$root/$name").readText()
}
