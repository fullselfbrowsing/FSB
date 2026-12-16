package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.IndexGroup
import com.fullselfbrowsing.phone.vault.VaultModel
import org.junit.Assert.assertEquals
import org.junit.Test

/** The form's group select names an unknown group "Unnamed group", not "Not in a group" (B-IN-07). */
class GroupSelectLabelTest {
    private val root = "a".repeat(32)
    private val work = "b".repeat(32)
    private val listed = listOf(
        IndexGroup(root, "Root", null, 0, binned = false, save = false, entries = 0),
        IndexGroup(work, "Work", root, 1, binned = false, save = false, entries = 1),
    )

    @Test fun eachSelectionReadsAsItIs() {
        assertEquals("Work", groupSelectLabel(listed, root, work, offerSave = false))
        assertEquals(VaultCopy.TOP_LEVEL, groupSelectLabel(listed, root, root, offerSave = false))
        assertEquals(VaultModel.SAVE_GROUP_NAME, groupSelectLabel(listed, root, null, offerSave = true))
        assertEquals(VaultCopy.TOP_LEVEL, groupSelectLabel(listed, root, null, offerSave = false))
        // A group a stale index does not list.
        assertEquals(VaultCopy.UNNAMED_GROUP, groupSelectLabel(listed, root, "c".repeat(32), offerSave = false))
    }
}
