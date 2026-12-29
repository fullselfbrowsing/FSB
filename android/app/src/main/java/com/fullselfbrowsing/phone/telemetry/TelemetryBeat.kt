package com.fullselfbrowsing.phone.telemetry

import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import kotlin.random.Random

/**
 * When reports go out: the alarm of FSB's `extension/utils/telemetry-collector.js` and `background.js` at 83c8ca67, on
 * a thread of its own instead of a system alarm. While a terminal is connected it beats every 5 minutes plus up to
 * 30 seconds. With none connected nothing is scheduled but the one announcement. Nothing here wakes the phone: the
 * thread's clock stands still while it sleeps.
 */
internal class TelemetryBeat(
    private val store: TelemetryStore,
    private val beat: () -> Unit,
    private val announce: () -> Unit,
    private val clock: () -> Long = System::currentTimeMillis,
    private val jitter: () -> Long = { Random.nextLong(JITTER_MS + 1) },
    private val executor: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { task ->
        Thread(task, "fsb-telemetry").apply { isDaemon = true }
    },
) {
    private var next: Future<*>? = null

    /** The service started: the announcement follows, connected or not. It is sent once in the life of an install. */
    fun started() {
        runCatching { executor.schedule({ runCatching(announce) }, ANNOUNCE_AFTER_MS, TimeUnit.MILLISECONDS) }
    }

    /** The binding's socket opened. A beat that fell due while none was open runs at once. */
    @Synchronized
    fun connected() {
        val since = clock() - (store.get(TelemetryStore.LAST_BEAT)?.toLongOrNull() ?: 0L)
        // A clock set back since the last beat makes it look like the future. That beat is due, not years away.
        schedule(if (since in 0 until BEAT_MS) BEAT_MS - since + jitter() else 0L)
    }

    @Synchronized
    fun disconnected() {
        next?.cancel(false)
        next = null
    }

    @Synchronized
    fun close() {
        next = null
        // Not shutdown(), which would still run what is scheduled.
        executor.shutdownNow()
    }

    @Synchronized
    private fun schedule(delayMs: Long) {
        next?.cancel(false)
        next = runCatching { executor.schedule(::run, delayMs, TimeUnit.MILLISECONDS) }.getOrNull()
    }

    private fun run() {
        store.put(mapOf(TelemetryStore.LAST_BEAT to clock().toString()))
        runCatching(beat)
        synchronized(this) { if (next != null) schedule(BEAT_MS + jitter()) }
    }

    companion object {
        const val BEAT_MS = 5L * 60 * 1000
        const val JITTER_MS = 30_000L
        const val ANNOUNCE_AFTER_MS = 30_000L
    }
}
