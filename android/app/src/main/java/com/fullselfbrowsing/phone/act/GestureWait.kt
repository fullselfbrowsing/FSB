package com.fullselfbrowsing.phone.act

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** How a sent gesture ended, as far as the phone can tell. */
enum class GestureEnd {
    /** The platform said it ran to the end. */
    DONE,

    /** The platform cancelled it, or the agent was stopped or the person touched the screen while it ran. */
    CANCELLED,

    /** The platform took it and never said how it ended within its time. It may have run. */
    UNCONFIRMED,
}

/**
 * The wait for one gesture's result. The platform's callback calls [completed] or [cancelled] on the main
 * thread; a stop or a touch calls [abandon] from any thread, which ends the wait at once, so nothing that
 * stops the agent has to sit out the gesture's time. The first of these to arrive decides the result.
 */
class GestureWait {
    private val finished = CountDownLatch(1)

    @Volatile
    private var end: GestureEnd? = null

    fun completed() = settle(GestureEnd.DONE)

    fun cancelled() = settle(GestureEnd.CANCELLED)

    fun abandon() = settle(GestureEnd.CANCELLED)

    /** Waits up to [timeoutMs] for the result. A wait that runs out is [GestureEnd.UNCONFIRMED]. */
    fun await(timeoutMs: Long): GestureEnd {
        if (!finished.await(timeoutMs.coerceAtLeast(0L), TimeUnit.MILLISECONDS)) {
            return end ?: GestureEnd.UNCONFIRMED
        }
        return end ?: GestureEnd.UNCONFIRMED
    }

    @Synchronized
    private fun settle(result: GestureEnd) {
        if (end != null) return
        end = result
        finished.countDown()
    }
}
