package com.fullselfbrowsing.phone.vault

import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Groups agents can use stores a delta, as FSB's setAgentGroups does (B-WR-02): the owner's changed ticks are applied
 * to the stored denied set on the vault thread, so a denied group the screen's index did not show stays denied.
 */
class VaultDeniedSaveTest {
    private val shown = "a".repeat(32)
    private val other = "b".repeat(32)
    // Denied by an import whose index never committed, so the Groups screen never listed it.
    private val unseen = "c".repeat(32)

    private fun prefsWith(vararg denied: String) = MemoryPrefs().apply {
        edit().putString(VaultIndex.DENIED, JSONArray(denied.toList()).toString()).commit()
    }

    private fun stored(prefs: MemoryPrefs): Set<String> = VaultStore.deniedOf(prefs.getString(VaultIndex.DENIED, null))

    @Test fun aDeniedGroupTheScreenDidNotShowSurvivesASave() {
        val prefs = prefsWith(unseen, other)
        val saved = VaultStore.applyDenied(prefs, listOf(GroupChoice(shown, false), GroupChoice(other, true)))
        assertEquals(VaultStore.DeniedSave.Saved, saved)
        assertEquals(setOf(unseen, shown), stored(prefs))
    }

    @Test fun anIdThatIsNotAGroupIdIsNeverStored() {
        val prefs = prefsWith(unseen)
        assertEquals(VaultStore.DeniedSave.Saved, VaultStore.applyDenied(prefs, listOf(GroupChoice("not-a-group", false))))
        assertEquals(setOf(unseen), stored(prefs))
        // Nor can one turn a stored group back on.
        assertEquals(VaultStore.DeniedSave.Saved, VaultStore.applyDenied(prefs, listOf(GroupChoice(unseen.uppercase(), true))))
        assertEquals(setOf(unseen), stored(prefs))
    }

    @Test fun moreThanTheCapIsRefusedWithNothingWritten() {
        val full = (0 until VaultStore.MAX_DENIED).map { "%032x".format(it) }
        val prefs = prefsWith(*full.toTypedArray())
        val before = prefs.getString(VaultIndex.DENIED, null)
        assertEquals(VaultStore.DeniedSave.TooMany, VaultStore.applyDenied(prefs, listOf(GroupChoice(shown, false))))
        assertEquals(before, prefs.getString(VaultIndex.DENIED, null))
        // Turning one back on in the same save keeps it within the cap.
        assertEquals(VaultStore.DeniedSave.Saved,
            VaultStore.applyDenied(prefs, listOf(GroupChoice(shown, false), GroupChoice(full.first(), true))))
        assertEquals(VaultStore.MAX_DENIED, stored(prefs).size)
    }
}
