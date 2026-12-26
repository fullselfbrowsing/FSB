package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.bridge.HandleResult
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The hands of a task over the bridge. Phase 14. */
class BridgeHandsTest {
    private val calls = Executors.newSingleThreadExecutor()
    private val halt = Halt()
    @Volatile private var paused = false
    @Volatile private var handle: (String) -> HandleResult? = { HandleResult(true, null, mapOf("text" to "Timers")) }

    private val acted = java.util.Collections.synchronizedList(mutableListOf<Boolean>())
    private val hands = BridgeHands({ calls.execute(it) }, { handle(it) }, { "Clock" }, { it == "e1" }, { paused }, { System.nanoTime() / 1_000_000 }, pauseMs = 400, acted = acted::add)

    @After fun over() { calls.shutdownNow() }

    @Test
    fun anAnswerComesBackAsTheTerminalWouldReadIt() {
        assertEquals("Timers", hands.send("1", "{}", 1_000, halt).payload!!.text("text"))
        handle = { HandleResult(false, "app_off") }
        val refused = hands.send("2", "{}", 1_000, halt).payload!!
        assertEquals("app_off", refused.text("errorCode"))
        assertTrue("with the phone's words", refused.text("recoveryHint").isNotEmpty())
        handle = { null }
        assertNull("a task that is over", hands.send("3", "{}", 1_000, halt).payload)
        assertEquals("each answer counts, with how it went, and no answer does not", listOf(true, false), acted)
        assertTrue(hands.secret("e1"))
        assertFalse(hands.secret(null))
    }

    @Test
    fun aHeldCallWaitsForTheOwnerPastItsOwnTimeAndSaysHowLong() {
        handle = { HandleResult(false, "confirmation_pending", hold = true) }
        thread {
            Thread.sleep(250)
            hands.answered("other", HandleResult(true, null, mapOf("text" to "not this one")))
            hands.answered("1", HandleResult(true, null, mapOf("hadEffect" to true)))
        }
        val answer = hands.send("1", "{}", 100, halt)
        assertTrue(answer.payload!!.getBoolean("hadEffect"))
        assertTrue("${answer.askedMs}", answer.askedMs in 200..2_000)
        hands.answered("1", HandleResult(false, "denied"))
        assertEquals("the owner's answer is the call's, and the question before it is none", listOf(true), acted)
    }

    @Test
    fun aSlowCallIsGivenUpAndTheNextOneWaitsItsTurn() {
        val slow = CountDownLatch(1)
        val order = mutableListOf<String>()
        handle = { frame -> if (frame == "slow") slow.await(5, TimeUnit.SECONDS); order += frame; HandleResult(true, null, mapOf("text" to frame)) }
        assertNull(hands.send("1", "slow", 80, halt).payload)
        thread { Thread.sleep(80); slow.countDown() }
        assertEquals("next", hands.send("2", "next", 2_000, halt).payload!!.text("text"))
        assertEquals(listOf("slow", "next"), order)
        assertEquals("the phone did the slow one all the same", listOf(true, true), acted)
    }

    @Test
    fun aStopEndsEveryWait() {
        handle = { HandleResult(false, "confirmation_pending", hold = true) }
        thread { Thread.sleep(80); halt.halt() }
        val from = System.nanoTime()
        assertNull(hands.send("1", "{}", 5_000, halt).payload)
        paused = true
        assertFalse(hands.resumed(halt))
        assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - from) < 2_000)
        handle = { error("a stopped task sends nothing more") }
        assertNull(hands.send("2", "{}", 5_000, halt).payload)
        assertEquals(emptyList<Boolean>(), acted)
    }

    @Test
    fun aPauseEndsWithTheOwnersWordOrNotAtAll() {
        paused = true
        thread { Thread.sleep(80); paused = false }
        assertTrue(hands.resumed(halt))
        paused = true
        assertFalse("nobody came back", hands.resumed(halt))
    }
}
