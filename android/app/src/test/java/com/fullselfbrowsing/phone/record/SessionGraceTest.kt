package com.fullselfbrowsing.phone.record

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Review CR-01 and WR-02 of quick task 261216-11l: the minute after a drop. */
class SessionGraceTest {
    private class Rig {
        val scheduled = ArrayList<Pair<Runnable, Long>>()
        var expired = 0
        val grace = SessionGrace(
            schedule = { task, delay -> scheduled.add(task to delay) },
            cancel = { task -> scheduled.removeAll { it.first === task } },
            expire = { expired++ },
        )
    }

    @Test
    fun repeatedDropsArmTheMinuteOnce() {
        val rig = Rig()
        repeat(6) { rig.grace.dropped() }
        assertEquals(listOf(SessionGrace.GRACE_MS), rig.scheduled.map { it.second })
        assertTrue(rig.grace.pending)
        rig.scheduled.single().first.run()
        assertEquals(1, rig.expired)
        assertFalse(rig.grace.pending)
        // A runnable that already fired does nothing a second time.
        rig.scheduled.single().first.run()
        assertEquals(1, rig.expired)
    }

    @Test
    fun comingBackDisarmsItAndTheNextDropStartsAFreshMinute() {
        val rig = Rig()
        rig.grace.dropped()
        val first = rig.scheduled.single().first
        rig.grace.back()
        assertTrue(rig.scheduled.isEmpty())
        // A timer the handler had already started when the socket came back does not end the session.
        first.run()
        assertEquals(0, rig.expired)
        rig.grace.dropped()
        assertEquals(1, rig.scheduled.size)
    }
}
