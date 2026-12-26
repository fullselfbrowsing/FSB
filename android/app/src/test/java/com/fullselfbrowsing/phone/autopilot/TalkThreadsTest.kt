package com.fullselfbrowsing.phone.autopilot

import java.util.concurrent.CountDownLatch
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class TalkThreadsTest {
    private fun CountDownLatch.waits() = assertTrue(await(5, TimeUnit.SECONDS))

    /** Seen on 2026-12-24: Stop in the middle of a task took the phone's thread away from it, and the app went down. */
    @Test fun `a task under way can still let go of the phone after the talk is closed`() {
        val threads = TalkThreads()
        val order = java.util.Collections.synchronizedList(mutableListOf<String>())
        val began = CountDownLatch(1)
        val closed = CountDownLatch(1)
        val done = CountDownLatch(1)
        threads.task {
            began.countDown()
            closed.waits()
            threads.call { order += "let go" }.get(5, TimeUnit.SECONDS)
        }
        began.waits()
        threads.close {
            order += "free"
            done.countDown()
        }
        closed.countDown()
        done.waits()
        assertEquals(listOf("let go", "free"), order)
        assertThrows(RejectedExecutionException::class.java) { threads.task {} }
    }

    @Test fun `a question after the talk is over is not asked, and is no fault`() {
        val threads = TalkThreads()
        threads.hush()
        threads.ask { throw AssertionError("asked") }
        threads.close {}
    }
}
