package com.fullselfbrowsing.phone.session

import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quick task 261216-j18, D-03 and D-05: what FSB owes the phone, and the kept interruption. */
class ProtectedSessionStoreTest {
    @Test
    fun theOwedRecordIsWrittenWithCommitAndReadsBack() {
        val prefs = CountingPrefs()
        val store = ProtectedSessionStore(prefs)
        val owed = Owed("0123456789abcdef0123456789abcdef", 4L, "run-1", 12_345L)
        assertTrue(store.owe(owed))
        assertEquals(owed, store.owed())
        assertTrue(store.keep(SessionEnd(Reason.UNEXPECTED_TOUCH, true, 99L, owed.agent)))
        assertTrue(store.settle())
        assertTrue(store.release())
        assertEquals(0, prefs.applies)
        assertEquals(4, prefs.commits)
        // A run the server did not name reads back as none.
        assertTrue(store.owe(owed.copy(run = null)))
        assertEquals(owed.copy(run = null), store.owed())
        assertEquals(0, prefs.applies)
        assertEquals("protected-session", ProtectedSessionStore.PREFS)
    }

    @Test
    fun theCountingPrefsCountChainedWritesToo() {
        // Review W-B of the plan check: MemoryPrefs' editor returns itself, which would let a chained commit or
        // apply bypass the count.
        val prefs = CountingPrefs()
        prefs.edit().putString("a", "1").putInt("b", 2).commit()
        prefs.edit().putBoolean("c", true).putLong("d", 4L).putFloat("e", 5f).putStringSet("f", mutableSetOf("g")).apply()
        prefs.edit().remove("a").clear().commit()
        assertEquals(2, prefs.commits)
        assertEquals(1, prefs.applies)
        assertTrue(prefs.all.isEmpty())
        prefs.edit().putString("h", "i").commit()
        assertEquals("i", prefs.getString("h", null))
        assertEquals(3, prefs.commits)
    }

    @Test
    fun aKeptInterruptionSurvivesANewStore() {
        val prefs = MemoryPrefs()
        val end = SessionEnd(Reason.CONNECTION_LOST, false, 1_800_000_000_123L, "0123456789abcdef0123456789abcdef")
        assertTrue(ProtectedSessionStore(prefs).keep(end))
        assertTrue(ProtectedSessionStore(prefs).owe(Owed("a", 1L, null, 2L)))
        val again = ProtectedSessionStore(prefs)
        assertEquals(end, again.kept())
        assertEquals("lock_not_confirmed", again.kept()!!.errorCode)
        assertEquals(Owed("a", 1L, null, 2L), again.owed())
        // A kept end with no agent reads back too.
        val anonymous = SessionEnd(Reason.SERVICE_RESTART, true, 5L, null)
        assertTrue(again.keep(anonymous))
        assertEquals(anonymous, ProtectedSessionStore(prefs).kept())
    }

    @Test
    fun aDamagedRecordReadsAsNone() {
        val damaged = listOf<(SharedPreferences.Editor) -> Unit>(
            { it.putString(ProtectedSessionStore.OWED, "{not json") },
            { it.putString(ProtectedSessionStore.OWED, """{"agent":"","generation":1,"startedAt":2}""") },
            { it.putString(ProtectedSessionStore.OWED, """{"agent":"a","generation":"1","startedAt":2}""") },
            { it.putString(ProtectedSessionStore.OWED, """{"agent":"a","generation":1}""") },
            { it.putString(ProtectedSessionStore.OWED, """{"agent":"a","generation":1,"run":7,"startedAt":2}""") },
            { it.putInt(ProtectedSessionStore.OWED, 1) },
        )
        for (write in damaged) {
            val prefs = StrictPrefs()
            prefs.edit().also(write).commit()
            assertNull(prefs.all.toString(), ProtectedSessionStore(prefs).owed())
        }
        val kept = listOf<(SharedPreferences.Editor) -> Unit>(
            { it.putString(ProtectedSessionStore.INTERRUPTION, "[]") },
            { it.putString(ProtectedSessionStore.INTERRUPTION, """{"reason":"pocket_dial","lockVerified":true,"at":1}""") },
            { it.putString(ProtectedSessionStore.INTERRUPTION, """{"reason":"screen_off","lockVerified":"yes","at":1}""") },
            { it.putString(ProtectedSessionStore.INTERRUPTION, """{"reason":"screen_off","lockVerified":true,"at":1.5}""") },
            { it.putString(ProtectedSessionStore.INTERRUPTION, """{"reason":"screen_off","lockVerified":true,"at":1,"agent":3}""") },
            { it.putBoolean(ProtectedSessionStore.INTERRUPTION, true) },
        )
        for (write in kept) {
            val prefs = StrictPrefs()
            prefs.edit().also(write).commit()
            assertNull(prefs.all.toString(), ProtectedSessionStore(prefs).kept())
        }
        assertNull(ProtectedSessionStore(MemoryPrefs()).owed())
        assertNull(ProtectedSessionStore(MemoryPrefs()).kept())
        assertNull(SessionEnd.decode(null))
    }

    @Test
    fun settleAndReleaseClearEachOne() {
        val prefs = MemoryPrefs()
        val store = ProtectedSessionStore(prefs)
        val end = SessionEnd(Reason.SCREEN_OFF, true, 3L, "a")
        store.owe(Owed("a", 1L, "r", 2L))
        store.keep(end)
        assertTrue(store.settle())
        assertNull(store.owed())
        assertEquals(end, store.kept())
        store.owe(Owed("a", 1L, "r", 2L))
        assertTrue(store.release())
        assertNull(store.kept())
        assertEquals(Owed("a", 1L, "r", 2L), store.owed())
        assertTrue(store.settle())
        assertTrue(prefs.all.isEmpty())
        // Nothing to clear is still a write that landed.
        assertTrue(store.settle())
        assertTrue(store.release())
    }

    @Test
    fun aWriteThatDoesNotLandSaysSo() {
        val refusing = object : SharedPreferences by MemoryPrefs() {
            override fun edit(): SharedPreferences.Editor = throw IllegalStateException("disk full")
        }
        val store = ProtectedSessionStore(refusing)
        assertFalse(store.owe(Owed("a", 1L, null, 2L)))
        assertFalse(store.keep(SessionEnd(Reason.SCREEN_OFF, true, 3L, "a")))
        assertFalse(store.settle())
        assertFalse(store.release())
    }

    /** Reads as Android's prefs do: a stored value of another type throws ClassCastException. */
    private class StrictPrefs(private val inner: MemoryPrefs = MemoryPrefs()) : SharedPreferences by inner {
        override fun getString(key: String?, defValue: String?): String? = (inner.all[key] as String?) ?: defValue
    }
}

/**
 * A SharedPreferences that counts how its edits end: [commits] for `commit()`, [applies] for `apply()`. Every editor
 * call returns this wrapper, so a chained `edit().putString(...).commit()` is counted too. MemoryPrefs is final and its
 * editor private, so this wraps it by delegation. Quick task 261216-j18's TestLockTest uses it as well.
 */
internal class CountingPrefs(private val inner: SharedPreferences = MemoryPrefs()) : SharedPreferences by inner {
    var commits = 0
    var applies = 0

    override fun edit(): SharedPreferences.Editor {
        val editor = inner.edit()
        return object : SharedPreferences.Editor by editor {
            override fun putString(key: String?, value: String?): SharedPreferences.Editor = also { editor.putString(key, value) }
            override fun putStringSet(key: String?, values: MutableSet<String>?): SharedPreferences.Editor =
                also { editor.putStringSet(key, values) }
            override fun putInt(key: String?, value: Int): SharedPreferences.Editor = also { editor.putInt(key, value) }
            override fun putLong(key: String?, value: Long): SharedPreferences.Editor = also { editor.putLong(key, value) }
            override fun putFloat(key: String?, value: Float): SharedPreferences.Editor = also { editor.putFloat(key, value) }
            override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor = also { editor.putBoolean(key, value) }
            override fun remove(key: String?): SharedPreferences.Editor = also { editor.remove(key) }
            override fun clear(): SharedPreferences.Editor = also { editor.clear() }

            override fun commit(): Boolean {
                commits += 1
                return editor.commit()
            }

            override fun apply() {
                applies += 1
                editor.apply()
            }
        }
    }
}
