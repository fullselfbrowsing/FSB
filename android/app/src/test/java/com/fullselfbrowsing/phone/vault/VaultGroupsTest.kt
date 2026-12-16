package com.fullselfbrowsing.phone.vault

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * GroupTicks, the port of FSB's groupPicker: a group turned off greys out the groups inside it, except the root,
 * whose row covers only the entries in no group, as VaultModel.inDeniedGroup treats a denied root.
 */
class VaultGroupsTest {
    private val root = "r".repeat(32)
    private val work = "a".repeat(32)
    private val mail = "b".repeat(32)
    private val deep = "c".repeat(32)
    private val home = "d".repeat(32)

    // Root, Work, Work/Mail, Work/Mail/Deep, Home: root first, each group before its subgroups.
    private val groups = listOf(
        IndexGroup(root, "Root", null, 0, binned = false, save = false, entries = 1),
        IndexGroup(work, "Work", root, 1, binned = false, save = true, entries = 2),
        IndexGroup(mail, "Mail", work, 2, binned = false, save = false, entries = 3),
        IndexGroup(deep, "Deep", mail, 3, binned = false, save = false, entries = 0),
        IndexGroup(home, "Home", root, 1, binned = false, save = false, entries = 4),
    )

    @Test fun untickingAGroupDisablesEveryGroupInsideIt() {
        val on = mapOf(work to false)
        assertFalse(GroupTicks.disabled(groups, on, work))
        assertTrue(GroupTicks.disabled(groups, on, mail))
        assertTrue(GroupTicks.disabled(groups, on, deep))
        assertFalse(GroupTicks.disabled(groups, on, home))
        assertFalse(GroupTicks.allowed(groups, on, work))
        // Still ticked, but under a group that is off.
        assertFalse(GroupTicks.allowed(groups, on, mail))
        assertFalse(GroupTicks.allowed(groups, on, deep))
        assertTrue(GroupTicks.allowed(groups, on, home))
        assertTrue(GroupTicks.allowed(groups, on, root))
        // A middle group off disables only what is under it.
        val middle = mapOf(mail to false)
        assertFalse(GroupTicks.disabled(groups, middle, mail))
        assertTrue(GroupTicks.disabled(groups, middle, deep))
        assertTrue(GroupTicks.allowed(groups, middle, work))
    }

    @Test fun untickingTheRootDisablesNothingAndCoversOnlyItsOwnEntries() {
        val on = mapOf(root to false)
        for (group in groups) assertFalse(group.name, GroupTicks.disabled(groups, on, group.id))
        assertFalse(GroupTicks.allowed(groups, on, root))
        for (id in listOf(work, mail, deep, home)) assertTrue(GroupTicks.allowed(groups, on, id))
        // The root's own tick follows only its own box.
        assertTrue(GroupTicks.allowed(groups, mapOf(work to false, home to false), root))

        // The same rule where agents are refused: a denied root covers entries directly in it and nothing below.
        val denied = GroupTicks.deniedFrom(groups, on)
        assertEquals(setOf(root), denied)
        assertTrue(VaultModel.inDeniedGroup(listOf(root), denied))
        assertFalse(VaultModel.inDeniedGroup(listOf(root, work), denied))
        assertFalse(VaultModel.inDeniedGroup(listOf(root, work, mail), denied))
        // And a denied group covers every group inside it.
        assertTrue(VaultModel.inDeniedGroup(listOf(root, work, mail, deep), setOf(work)))
    }

    @Test fun deniedFromReturnsTheUntickedGroupsAndTicksOfReadsThemBack() {
        val on = mapOf(work to false, deep to false, home to true)
        assertEquals(setOf(work, deep), GroupTicks.deniedFrom(groups, on))
        assertEquals(emptySet<String>(), GroupTicks.deniedFrom(groups, emptyMap()))
        val ticks = GroupTicks.ticksOf(groups, setOf(work, deep, "gone".repeat(8)))
        assertEquals(setOf(work, deep), GroupTicks.deniedFrom(groups, ticks))
        assertEquals(groups.size, ticks.size)
    }

    @Test fun choicesNameOnlyWhatIsOffAndWhatWasOffAndIsOnAgain() {
        val wasOn = GroupTicks.ticksOf(groups, setOf(home))
        // Work turned off, Home turned back on; Mail and Deep untouched and on, so not named.
        val on = wasOn + mapOf(work to false, home to true)
        assertEquals(listOf(GroupChoice(work, false), GroupChoice(home, true)), GroupTicks.choices(groups, on, wasOn))
        // Nothing changed: only what is off is named, which the stored set already holds.
        assertEquals(listOf(GroupChoice(home, false)), GroupTicks.choices(groups, wasOn, wasOn))
    }

    @Test fun withChoicesKeepsEveryGroupItIsNotToldAbout() {
        val unseen = "e".repeat(32)
        val stored = setOf(unseen, home)
        assertEquals(setOf(unseen, work), GroupTicks.withChoices(stored, listOf(GroupChoice(work, false), GroupChoice(home, true)), 10))
        // Past the cap: refused whole, since dropping an id would open a group the owner turned off.
        assertEquals(null, GroupTicks.withChoices(stored, listOf(GroupChoice(work, false)), 2))
        assertEquals(setOf(unseen, home, work), GroupTicks.withChoices(stored, listOf(GroupChoice(work, false)), 3))
    }

    @Test fun reachableAllAgreesWithReachableForEveryTickSet() {
        val sets = listOf(emptyMap(), mapOf(root to false), mapOf(work to false), mapOf(mail to false),
            mapOf(work to false, home to false), mapOf(root to false, mail to false))
        for (on in sets) {
            val all = GroupTicks.reachableAll(groups, on)
            for (group in groups) assertEquals("$on ${group.name}", GroupTicks.reachable(groups, on, group.id), all[group.id])
        }
        assertEquals(emptyMap<String, Boolean>(), GroupTicks.reachableAll(emptyList(), emptyMap()))
        assertTrue(GroupTicks.reachable(emptyList(), emptyMap(), work))
    }
}
