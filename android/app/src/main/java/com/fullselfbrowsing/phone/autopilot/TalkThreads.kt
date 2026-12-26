package com.fullselfbrowsing.phone.autopilot

import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.RejectedExecutionException

/**
 * The threads of one talk: its tasks run one after another, what they ask of the phone does the same on a thread of its
 * own, and the short questions to the model run beside both.
 */
internal class TalkThreads {
    private val tasks = Executors.newSingleThreadExecutor { Thread(it, "fsb-autopilot") }
    private val calls = Executors.newSingleThreadExecutor { Thread(it, "fsb-autopilot-phone") }
    private val asks = Executors.newCachedThreadPool { Thread(it, "fsb-voice-ask") }

    fun task(work: () -> Unit) = tasks.execute(work)
    fun call(work: () -> Unit): Future<*> = calls.submit(work)

    /** A question that comes after [hush] is not asked. Whoever asks goes on without an answer after a while. */
    fun ask(work: () -> Unit) {
        try {
            asks.execute(work)
        } catch (_: RejectedExecutionException) {
        }
    }

    /** No task begins after the one at work, which keeps the phone until it has let go of it. Then [then], on its thread. */
    fun close(then: () -> Unit) {
        tasks.execute {
            calls.shutdown()
            then()
        }
        tasks.shutdown()
    }

    /** Gives up the questions under way. */
    fun hush() {
        asks.shutdownNow()
    }
}
