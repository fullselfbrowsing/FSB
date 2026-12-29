package com.fullselfbrowsing.phone.act

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Reviews WR-08 and WR-09 of quick task 261216-0s3: how a gesture's wait ends. */
class GestureWaitTest {
    @Test
    fun theFirstResultDecides() {
        val done = GestureWait()
        done.completed()
        done.cancelled()
        assertEquals(GestureEnd.DONE, done.await(1_000))
        val cancelled = GestureWait()
        cancelled.cancelled()
        cancelled.completed()
        assertEquals(GestureEnd.CANCELLED, cancelled.await(1_000))
    }

    @Test
    fun aGestureNeverConfirmedIsUnconfirmedNotFailed() {
        assertEquals(GestureEnd.UNCONFIRMED, GestureWait().await(20))
    }

    @Test
    fun aStopFromAnotherThreadEndsTheWaitAtOnce() {
        // The main thread's stop no longer sits out the gesture's time behind the session lock.
        val wait = GestureWait()
        val stopper = Thread {
            Thread.sleep(50)
            wait.abandon()
        }
        val started = System.nanoTime()
        stopper.start()
        assertEquals(GestureEnd.CANCELLED, wait.await(10_000))
        val tookMs = (System.nanoTime() - started) / 1_000_000
        assertTrue("took $tookMs ms", tookMs < 5_000)
        stopper.join()
        // A callback that arrives after the stop does not turn it into a success.
        wait.completed()
        assertEquals(GestureEnd.CANCELLED, wait.await(0))
    }
}
