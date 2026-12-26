package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SessionBinTest {
    private val deleted = ArrayList<String>()
    private val queue = ArrayList<() -> Unit>()
    private val bin = SessionBin { queue.add(it) }

    private fun delete(id: String) = bin.delete(id) { deleted.add(id) }
    private fun runDisk() {
        queue.toList().also { queue.clear() }.forEach { it() }
    }

    @Test fun aDeletedSessionIsHiddenAtOnceAndKeptUntilItsTimeIsUp() {
        delete("a")
        assertTrue(bin.hides("a"))
        assertEquals("a", bin.waiting)
        assertTrue(queue.isEmpty())
        bin.empty()
        assertNull(bin.waiting)
        // Hidden while its files go: the list on screen was read before.
        assertTrue(bin.hides("a"))
        assertTrue(deleted.isEmpty())
        runDisk()
        assertEquals(listOf("a"), deleted)
    }

    @Test fun undoBringsItBackAndNothingIsDeleted() {
        delete("a")
        bin.undo()
        assertFalse(bin.hides("a"))
        assertNull(bin.waiting)
        // Its time running out, or leaving the app, finds nothing to do.
        bin.empty()
        runDisk()
        assertTrue(deleted.isEmpty())
    }

    @Test fun aSecondDeletionEndsTheFirstOnesUndo() {
        delete("a")
        delete("b")
        runDisk()
        assertEquals(listOf("a"), deleted)
        assertEquals("b", bin.waiting)
        bin.undo()
        assertFalse(bin.hides("b"))
        assertTrue(bin.hides("a"))
    }

    @Test fun eachSessionIsDeletedOnce() {
        delete("a")
        bin.empty()
        bin.empty()
        runDisk()
        assertEquals(listOf("a"), deleted)
    }

    @Test fun undoLastsSixSeconds() = assertEquals(6_000L, SessionBin.UNDO_MS)
}
