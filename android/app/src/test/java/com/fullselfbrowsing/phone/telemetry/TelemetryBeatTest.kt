package com.fullselfbrowsing.phone.telemetry

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.Delayed
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

class TelemetryBeatTest {
    private var now = 1_797_854_425_000L

    /** Keeps what is scheduled, and runs it when the test moves the time there. */
    private inner class Clockwork : ScheduledThreadPoolExecutor(1) {
        inner class Task(val at: Long, val run: Runnable) : ScheduledFuture<Unit> {
            var off = false
            override fun cancel(mayInterruptIfRunning: Boolean) = true.also { off = true }
            override fun isCancelled() = off
            override fun isDone() = off
            override fun get() = Unit
            override fun get(timeout: Long, unit: TimeUnit) = Unit
            override fun getDelay(unit: TimeUnit) = unit.convert(at - now, TimeUnit.MILLISECONDS)
            override fun compareTo(other: Delayed) = 0
        }

        private val tasks = mutableListOf<Task>()
        val due get() = tasks.filterNot { it.off }.map { it.at - now }

        override fun schedule(command: Runnable, delay: Long, unit: TimeUnit): ScheduledFuture<*> {
            if (isShutdown) throw java.util.concurrent.RejectedExecutionException()
            return Task(now + unit.toMillis(delay), command).also { tasks += it }
        }

        fun pass(ms: Long) {
            val end = now + ms
            while (true) {
                val next = tasks.filterNot { it.off }.filter { it.at <= end }.minByOrNull { it.at } ?: break
                now = maxOf(now, next.at)
                tasks -= next
                next.run.run()
            }
            now = end
        }
    }

    private val store = MemoryTelemetryStore()
    private val clockwork = Clockwork()
    private val beats = mutableListOf<Long>()
    private val announced = mutableListOf<Long>()
    private var jitter = 0L
    private var body: () -> Unit = {}
    private val beat = TelemetryBeat(store, { beats += now; body() }, { announced += now }, { now }, { jitter }, clockwork)
    private val start = now
    private val minute = 60_000L

    @After fun stop() {
        clockwork.shutdownNow()
    }

    @Test
    fun aConnectedPhoneBeatsEveryFiveMinutesAndItsJitter() {
        beat.connected()
        clockwork.pass(0)
        assertEquals("nothing was sent for five minutes or more", listOf(start), beats)
        jitter = 30_000
        clockwork.pass(16 * minute)
        // The delay of the second was drawn before the jitter changed.
        assertEquals(listOf(0L, 5 * minute, 10 * minute + 30_000, 16 * minute), beats.map { it - start })
    }

    @Test
    fun aPhoneWithNoTerminalSchedulesOnlyTheAnnouncement() {
        beat.started()
        assertEquals(listOf(30_000L), clockwork.due)
        clockwork.pass(60 * minute)
        assertEquals(listOf(start + 30_000), announced)
        assertEquals(emptyList<Long>(), beats)
        assertEquals(emptyList<Long>(), clockwork.due)
    }

    @Test
    fun aDropCancelsTheNextBeatAndAReconnectNeverBeatsEarly() {
        beat.connected()
        clockwork.pass(minute)
        beat.disconnected()
        assertEquals(emptyList<Long>(), clockwork.due)
        jitter = 7_000
        clockwork.pass(minute)
        beat.connected()
        assertEquals("five minutes after the last one", listOf(3 * minute + 7_000), clockwork.due)
        // A socket that keeps dropping never sends more often.
        repeat(10) { beat.disconnected(); beat.connected() }
        assertEquals(1, clockwork.due.size)
        clockwork.pass(3 * minute + 7_000)
        assertEquals(2, beats.size)
        beat.disconnected()
        clockwork.pass(5 * minute)
        assertEquals(2, beats.size)
        beat.connected()
        assertEquals("overdue", listOf(0L), clockwork.due)
    }

    @Test
    fun aDropDuringABeatLeavesNothingScheduled() {
        body = { beat.disconnected() }
        beat.connected()
        clockwork.pass(0)
        assertEquals(emptyList<Long>(), clockwork.due)
        // And back again during it: one beat is waiting, not two.
        now += 5 * minute
        body = { beat.disconnected(); beat.connected() }
        beat.connected()
        clockwork.pass(0)
        assertEquals(listOf(5 * minute), clockwork.due)
    }

    @Test
    fun aClockSetBackDoesNotSilenceTheBeat() {
        store.map[TelemetryStore.LAST_BEAT] = (now + 365L * 24 * 60 * minute).toString()
        beat.connected()
        assertEquals(listOf(0L), clockwork.due)
        store.map[TelemetryStore.LAST_BEAT] = "soon"
        beat.connected()
        assertEquals(listOf(0L), clockwork.due)
    }

    @Test
    fun aBeatThatThrowsIsFollowedByTheNext() {
        body = { error("no") }
        beat.connected()
        clockwork.pass(10 * minute)
        assertEquals(3, beats.size)
    }

    @Test
    fun aClosedBeatRunsNothingMore() {
        beat.started()
        beat.connected()
        beat.close()
        assertTrue(clockwork.isShutdown)
        beat.connected()
        beat.started()
        beat.disconnected()
        assertFalse(beats.isNotEmpty())
    }

    @Test
    fun theRealJitterIsUpToThirtySeconds() {
        assertEquals(5 * minute, TelemetryBeat.BEAT_MS)
        assertEquals(30_000L, TelemetryBeat.JITTER_MS)
        // On the real thread: closing drops the announcement, which shutdown() alone would still run.
        val real = TelemetryBeat(store, { beats += 1 }, { announced += 1 })
        real.started()
        real.close()
        assertEquals(emptyList<Long>(), announced)
    }
}
