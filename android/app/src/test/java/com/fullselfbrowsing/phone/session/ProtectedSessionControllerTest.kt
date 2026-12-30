package com.fullselfbrowsing.phone.session

import com.fullselfbrowsing.phone.act.HeldStart
import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.act.SettledWait
import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Quick task 261216-j18: the protected session, driven through fakes on a virtual clock. One case per row of the
 * owner's test table that a JVM can run, named for the row, and the edges CONTEXT.md C2 and C5 to C11 settle.
 */
class ProtectedSessionControllerTest {
    /** Every port call, in order, from every fake. */
    private val log = ArrayList<String>()
    private val clock = FakeScheduler()
    private val device = FakeDevice()
    private val platform = FakePlatform()
    private val outlet = FakeOutlet()
    private val store = ProtectedSessionStore(MemoryPrefs())
    private val ledger = FakeLedger(store)
    private val states = ArrayList<Pair<State, Reason?>>()

    /** Runs inside the controller's own state callback, between a state change and the port calls after it. */
    private var onStateHook: (State) -> Unit = {}

    /** Runs while the ledger settles what FSB owes. */
    private var onSettle: () -> Unit = {}

    /** How often the controller asked whether waking is on. */
    private var asked = 0

    /** Bypass permissions, as the owner's switch. */
    private var bypassing = false

    // The owner's table.

    @Test
    fun fsbHasThePhoneFromTheWakeToTheLock() {
        // Quick task 261223-uld: an update waits in these, and a relock that was not confirmed (INTERRUPTED) is the owner's.
        assertEquals(setOf(State.WAKING, State.AWAITING_AUTHENTICATION, State.ACTIVE, State.RELOCKING),
            State.entries.filter { it.live }.toSet())
    }

    @Test
    fun withTheSwitchOffNothingChangesAndNoCallWakes() {
        val session = controller(enabled = false)
        for (asleep in listOf(true, false)) {
            device.interactive = !asleep
            device.keyguard = asleep
            for (raw in everyKindOfCall()) assertNull(raw, session.send(raw))
        }
        assertTrue("no port or ledger call: $log", log.isEmpty())
        assertEquals(0, clock.pending())
        assertEquals(State.IDLE, session.state)
        assertTrue(states.isEmpty())
        assertFalse(session.enabled)
    }

    @Test
    fun anAwakePhoneIsNeverAskedWhetherFsbCouldUnlockIt() {
        // The answer decrypts the PIN's copy (WakeReady), so a call on a phone in use does not wait for it.
        unlockedAndAwake()
        val session = controller()
        for (raw in everyKindOfCall()) assertNull(raw, session.send(raw))
        assertEquals(0, asked)
        assertTrue("$log", log.isEmpty())
    }

    @Test
    fun anAsleepPhoneWithNoSecureLockWakesAndRunsTheHeldCall() {
        val session = asleepWithoutALock()
        val held = session.send(snapshot("s1"))
        assertTrue(held!!.hold)
        assertNotNull("owed before the wake", store.owed())
        clock.advance(ProtectedSessionController.POLL_MS * 3)
        assertEquals(
            "the layer is up before the wake screen leaves",
            listOf("owe", "startWake", "clearRefs", "showLayer", "finishWake", "replay:s1"),
            order("owe", "startWake", "finishWake", "clearRefs", "showLayer", "replay"),
        )
        assertEquals(State.ACTIVE, session.state)
        assertTrue(session.active)
        val replayed = outlet.replays.single()
        assertEquals("s1", replayed.id)
        assertEquals(snapshot("s1"), replayed.raw)
        assertEquals(AGENT, replayed.agent)
        assertEquals(GEN, replayed.generation)
        assertEquals(RUN, replayed.run)
        // The replay's own answer goes out as it is.
        val answer = HandleResult(true, null, mapOf("text" to "screen"))
        assertSame(answer, session.after("s1", answer))
        assertTrue(outlet.answers.isEmpty())
        assertEquals(
            listOf(State.WAKING, State.AWAITING_AUTHENTICATION, State.ACTIVE),
            states.map { it.first },
        )
    }

    @Test
    fun aSecureLockWaitsTwentySecondsThenLocksAndSaysAuthenticationTimeout() {
        val session = securelyLocked()
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.AUTH_WAIT_MS - ProtectedSessionController.POLL_MS)
        assertEquals(State.AWAITING_AUTHENTICATION, session.state)
        assertTrue(outlet.answers.isEmpty())
        assertFalse(log.contains("requestLock"))
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.RELOCKING, session.state)
        assertTrue(log.contains("requestLock"))
        // Not cleared before the lock reads back.
        assertNotNull(store.owed())
        assertTrue(outlet.answers.isEmpty())
        clock.advance(ProtectedSessionController.POLL_MS)
        val (id, generation, result) = outlet.answers.single()
        assertEquals("s1", id)
        assertEquals(GEN, generation)
        assertFalse(result.success)
        assertEquals("authentication_timeout", result.errorCode)
        assertEquals(
            mapOf("status" to "locked", "reason" to "authentication_timeout", "device_locked" to true, "resume_required" to false),
            result.payload,
        )
        assertNull(store.owed())
        assertNull(store.kept())
        assertTrue(outlet.frames.isEmpty())
        assertEquals(State.IDLE, session.state)
        assertTrue(outlet.replays.isEmpty())
    }

    @Test
    fun theOwnerUnlockingWithinTheWaitRunsTheHeldCall() {
        val session = securelyLocked()
        assertTrue(session.send(navigate("n1"))!!.hold)
        clock.advance(12_000)
        assertEquals(State.AWAITING_AUTHENTICATION, session.state)
        assertTrue(outlet.reruns.isEmpty())
        ownerUnlocks()
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals("n1", outlet.reruns.single().id)
        assertTrue(outlet.answers.isEmpty())
        // Quick task 261223-30e: the phone is theirs. No session, no cover, no touch layer, and no lock is owed.
        assertEquals(State.IDLE, session.state)
        assertFalse(session.active)
        assertTrue(outlet.replays.isEmpty())
        assertNull(store.owed())
        assertEquals(listOf("clearRefs", "settle", "finishWake", "rerun:n1"),
            order("clearRefs", "showLayer", "settle", "finishWake", "requestLock", "rerun"))
        assertEquals(listOf(State.WAKING, State.AWAITING_AUTHENTICATION, State.IDLE), states.map { it.first })
        // Its answer is the call's own, not the session's.
        val answer = HandleResult(true, null)
        assertSame(answer, session.after("n1", answer))
        // Nothing of the wake is left to lock the phone later, and a touch or a dark screen ends nothing.
        assertEquals(0, clock.pending())
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        device.interactive = false
        session.screenOff()
        clock.advance(ProtectedSessionController.IDLE_MS * 2)
        assertEquals(State.IDLE, session.state)
        assertFalse(log.contains("requestLock"))
    }

    @Test
    fun anUnlockBeforeTheFirstPollIsTheOwnersToo() {
        // A finger on the power key wakes and unlocks the phone before the wake screen has drawn.
        val session = securelyLocked(FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED)))
        assertTrue(session.send(snapshot("s1"))!!.hold)
        ownerUnlocks()
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.IDLE, session.state)
        assertEquals("s1", outlet.reruns.single().id)
        assertFalse(log.contains("attempt"))
        assertFalse(log.contains("showLayer"))
    }

    @Test
    fun aPhoneTheOwnerUnlockedIsWokenAgainOnceItHasLocked() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.NOT_READY, KeyguardAttempt.SUBMITTED))
        val session = securelyLocked(keyguard)
        session.send(snapshot("s1"))
        clock.advance(ProtectedSessionController.POLL_MS)
        ownerUnlocks()
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.IDLE, session.state)
        // On the unlocked phone a call is any other call.
        assertNull(session.send(snapshot("s2")))
        // Locked again by the owner, the next call wakes it, and FSB's own PIN starts a session as ever.
        device.interactive = false
        device.keyguard = true
        device.locked = true
        assertTrue(session.send(snapshot("s3"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 6)
        assertEquals(State.ACTIVE, session.state)
        assertEquals("s3", outlet.replays.single().id)
        assertNotNull(store.owed())
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertTrue("a touch on a phone FSB unlocked still locks it", log.contains("requestLock"))
        assertEquals(State.INTERRUPTED, session.state)
    }

    @Test
    fun aStopOrAnEndRacingTheOwnersUnlockRunsNothing() {
        // The stop landed before the poll that saw the unlock.
        val stopped = securelyLocked()
        stopped.send(snapshot("s1"))
        clock.advance(ProtectedSessionController.POLL_MS)
        ownerUnlocks()
        stopped.stop()
        clock.advance(1_000)
        assertEquals(State.STOPPED, stopped.state)
        assertTrue(outlet.reruns.isEmpty())

        reset()
        val dark = securelyLocked()
        dark.send(snapshot("s2"))
        clock.advance(ProtectedSessionController.POLL_MS)
        device.interactive = false
        dark.screenOff()
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals("authentication_timeout", outlet.answers.single().third.errorCode)
        assertTrue(outlet.reruns.isEmpty())
    }

    @Test
    fun aCallThatLandsWhileTheOwnersPhoneIsHandedOverWakesNothing() {
        // The old debt is being settled: a wake that wrote its own now would lose it.
        val session = securelyLocked()
        session.send(snapshot("s1"))
        clock.advance(ProtectedSessionController.POLL_MS)
        ownerUnlocks()
        var during: HandleResult? = null
        onSettle = {
            device.keyguard = true
            device.locked = true
            during = session.send(snapshot("s2"))
        }
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals("phone_waking", during!!.errorCode)
        assertEquals(1, log.count { it == "startWake" })
    }

    @Test
    fun aTouchOnTheLayerLocksVerifiesAndAnswersTheHeldCall() {
        val session = active()
        log.clear()
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        assertEquals(State.RELOCKING, session.state)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(
            "the layer comes down after the lock",
            listOf("cancelInFlight", "requestLock", "hideLayer", "finishWake"),
            order("cancelInFlight", "requestLock", "hideLayer", "finishWake"),
        )
        val (id, _, result) = outlet.answers.single()
        assertEquals("s1", id)
        assertEquals("unexpected_touch", result.errorCode)
        assertEquals("interrupted", result.payload["status"])
        assertEquals("unexpected_touch", result.payload["reason"])
        assertEquals(true, result.payload["device_locked"])
        assertEquals(true, result.payload["resume_required"])
        assertFalse(result.payload.containsKey("lock_error"))
        // The agent read it on its own call in time: no frame as well.
        assertTrue(outlet.frames.isEmpty())
        assertEquals(State.INTERRUPTED, session.state)
        assertNull(store.owed())
        assertEquals(Reason.UNEXPECTED_TOUCH, store.kept()!!.reason)
        // The call's own late answer is not sent.
        assertTrue(session.after("s1", HandleResult(true, null)).hold)
    }

    @Test
    fun aReplayIsWantedOnlyWhileTheSessionStillWaitsForItsCall() {
        // Review A-WR-01: the replay waits for FSB's own screen to leave the front, and a touch can land meanwhile.
        val session = active()
        val wanted = outlet.wanted.single()
        assertTrue(wanted())
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        assertFalse("an interruption answered the call: the replay runs nothing", wanted())
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.INTERRUPTED, session.state)
        assertFalse(wanted())
        assertEquals("unexpected_touch", outlet.answers.single().third.errorCode)

        // A stop, and the call's own answer, end the wait too.
        reset()
        val stopped = active()
        stopped.stop()
        assertFalse(outlet.wanted.single()())
        reset()
        val answered = active()
        assertTrue(outlet.wanted.single()())
        answered.after("s1", HandleResult(true, null))
        assertFalse(outlet.wanted.single()())
    }

    @Test
    fun aTouchWithNoCallInFlightSendsTheInterruptionFrame() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertTrue(outlet.answers.isEmpty())
        val frame = JSONObject(outlet.frames.single())
        assertEquals(SessionEnd.FRAME, frame.getString("type"))
        val payload = frame.getJSONObject("payload")
        assertEquals(setOf("status", "reason", "device_locked", "resume_required", "at", "agent"), payload.keys().asSequence().toSet())
        assertEquals("interrupted", payload.getString("status"))
        assertEquals("unexpected_touch", payload.getString("reason"))
        assertTrue(payload.getBoolean("device_locked"))
        assertTrue(payload.getBoolean("resume_required"))
        assertEquals(AGENT, payload.getString("agent"))
        assertEquals(WALL + clock.now, payload.getLong("at"))
    }

    @Test
    fun aCallThatNeedsApprovalLocksBeforeAnyGate() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        log.clear()
        val held = session.send(frame("f1", "mcp:fill-credential"))
        assertTrue(held!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(listOf("requestLock", "answer:f1"), order("requestLock", "answer"))
        val result = outlet.answers.single().third
        assertEquals("approval_required", result.errorCode)
        assertEquals(true, result.payload["resume_required"])
        assertEquals(State.INTERRUPTED, session.state)
    }

    /** Quick task 261228-03e: with Bypass permissions on, a login, a card and a capability need nobody on the phone. */
    @Test
    fun withBypassPermissionsACallThatNeedsTheOwnerRunsInTheSession() {
        bypassing = true
        val session = active()
        session.after("s1", HandleResult(true, null))
        log.clear()
        for ((id, type) in listOf("f1" to "mcp:fill-credential", "u1" to "mcp:use-payment-method", "i1" to "mcp:capabilities-invoke")) {
            assertNull(type, session.send(frame(id, type)))
            assertTrue(type, session.after(id, HandleResult(true, null)).success)
        }
        assertEquals(State.ACTIVE, session.state)
        assertTrue("nothing locked: $log", order("requestLock", "answer").isEmpty())
        // Turned off while the session runs, the next one ends it as before.
        bypassing = false
        assertTrue(session.send(frame("f2", "mcp:fill-credential"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals("approval_required", outlet.answers.single().third.errorCode)
        assertEquals(State.INTERRUPTED, session.state)
    }

    @Test
    fun withBypassPermissionsSuchACallStillWakesNothingAndIsStillATakeoverFromAnotherAgent() {
        bypassing = true
        val asleep = asleepWithoutALock()
        assertEquals("phone_asleep", asleep.send(frame("f1", "mcp:fill-credential"))!!.errorCode)
        assertTrue("$log", log.isEmpty())
        val session = active()
        assertTrue(session.send(frame("f2", "mcp:fill-credential", agent = OTHER))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.INTERRUPTED, session.state)
        assertEquals(Reason.ANOTHER_AGENT, store.kept()!!.reason)
    }

    @Test
    fun approvalRequiredDuringASessionLocksAndReportsTrue() {
        assertFalse(controller().approvalRequired())
        val session = active()
        assertTrue(session.approvalRequired())
        assertEquals(State.RELOCKING, session.state)
        assertTrue(session.approvalRequired())
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.INTERRUPTED, session.state)
        assertEquals(Reason.APPROVAL_REQUIRED, store.kept()!!.reason)
        assertEquals("approval_required", outlet.answers.single().third.errorCode)
        assertTrue(session.approvalRequired())
        assertEquals(1, log.count { it == "requestLock" })
    }

    @Test
    fun aDroppedConnectionLocksKeepsTheInterruptionAndSendsItAfterReauth() {
        val session = active()
        outlet.socketUp = false
        session.connectionLost()
        clock.advance(ProtectedSessionController.POLL_MS)
        assertTrue(log.contains("requestLock"))
        assertEquals(State.INTERRUPTED, session.state)
        assertEquals(Reason.CONNECTION_LOST, store.kept()!!.reason)
        assertTrue(store.kept()!!.lockVerified)
        assertEquals(listOf("answer:s1", "frame"), order("answer", "frame"))
        assertTrue("nothing reached the agent", outlet.frames.isEmpty())
        outlet.socketUp = true
        session.authSocketOpened()
        clock.advance(0)
        assertEquals(1, outlet.frames.size)
        assertEquals("connection_lost", JSONObject(outlet.frames.single()).getJSONObject("payload").getString("reason"))
        session.authSocketOpened()
        clock.advance(0)
        assertEquals(2, outlet.frames.size)
        assertEquals(outlet.frames[0], outlet.frames[1])
    }

    @Test
    fun everyCallButPingAndDiagnosticsGetsTheSameInterruptionUntilResume() {
        val session = active()
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        clock.advance(ProtectedSessionController.POLL_MS)
        val expected = store.kept()!!.result()
        for (raw in everyKindOfCall()) {
            val type = EnvelopeCodec.field(raw, "type")
            val result = session.send(raw)
            if (type == "mcp:ping" || type == "mcp:get-diagnostics") {
                assertNull(raw, result)
            } else {
                assertEquals(raw, expected.errorCode, result!!.errorCode)
                assertEquals(raw, expected.payload, result.payload)
                assertFalse(result.hold)
            }
        }
        // Another agent's call too.
        assertEquals("unexpected_touch", session.send(snapshot("x", agent = OTHER))!!.errorCode)
        session.resume()
        assertEquals(State.INTERRUPTED, session.state)
        clock.advance(0)
        assertEquals(State.IDLE, session.state)
        assertNull(store.kept())
        assertNull(store.owed())
        // The owner unlocked the phone to tap Resume agent: calls run as before.
        device.interactive = true
        device.keyguard = false
        device.locked = false
        assertNull(session.send(snapshot("s2")))
    }

    @Test
    fun aRestartWithLockOwedLocksFirstThenWaitsForResume() {
        store.owe(Owed(AGENT, 3L, RUN, 1_000L))
        unlockedAndAwake()
        outlet.socketUp = false
        val session = controller()
        session.recover(paired = true)
        assertEquals(State.RELOCKING, session.state)
        assertEquals("phone_waking", session.send(snapshot("s1"))!!.errorCode)
        assertTrue(log.isEmpty())
        clock.advance(0)
        assertEquals("the lock comes first", "requestLock", log.first())
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.INTERRUPTED, session.state)
        val kept = store.kept()!!
        assertEquals(Reason.SERVICE_RESTART, kept.reason)
        assertTrue(kept.lockVerified)
        assertEquals(AGENT, kept.agent)
        assertNull(store.owed())
        assertTrue(log.contains("frame"))
        assertEquals("service_restart", session.send(snapshot("s2"))!!.errorCode)
        outlet.socketUp = true
        session.authSocketOpened()
        clock.advance(0)
        assertEquals("service_restart", JSONObject(outlet.frames.single()).getJSONObject("payload").getString("reason"))
        session.resume()
        clock.advance(0)
        assertEquals(State.IDLE, session.state)
        assertNull(store.kept())
    }

    @Test
    fun aRestartWithNoPairingLeftLocksAndForgetsTheSession() {
        store.owe(Owed(AGENT, 3L, RUN, 1_000L))
        store.keep(SessionEnd(Reason.UNEXPECTED_TOUCH, true, 5L, AGENT))
        unlockedAndAwake()
        val session = controller()
        session.recover(paired = false)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(1, log.count { it == "requestLock" })
        assertNull(store.owed())
        assertNull(store.kept())
        assertEquals(State.IDLE, session.state)
        assertFalse(states.any { it.first == State.INTERRUPTED })
        assertFalse(log.contains("frame"))
        // Only a kept interruption, with no pairing: forgotten without a lock.
        store.keep(SessionEnd(Reason.SCREEN_OFF, true, 6L, AGENT))
        log.clear()
        controller().recover(paired = false)
        assertNull(store.kept())
        assertFalse(log.contains("requestLock"))

        // Review A-IN-05: a lock that is not confirmed leaves what FSB owes for the next start to lock again.
        reset()
        store.owe(Owed(AGENT, 3L, RUN, 1_000L))
        store.keep(SessionEnd(Reason.UNEXPECTED_TOUCH, true, 5L, AGENT))
        unlockedAndAwake()
        platform.lockWorks = false
        val unsure = controller()
        unsure.recover(paired = false)
        clock.advance(ProtectedSessionController.VERIFY_MS + ProtectedSessionController.POLL_MS * 2)
        assertEquals(State.IDLE, unsure.state)
        assertNotNull("still owed", store.owed())
        assertNull(store.kept())
        assertFalse(states.any { it.first == State.INTERRUPTED })
        assertFalse(log.contains("frame"))
        log.clear()
        controller().recover(paired = false)
        clock.advance(0)
        assertEquals("the next start locks again", 1, log.count { it == "requestLock" })
    }

    @Test
    fun aRestartWhoseLockIsNotConfirmedSaysLockNotConfirmed() {
        store.owe(Owed(AGENT, 3L, RUN, 1_000L))
        unlockedAndAwake()
        platform.lockWorks = false
        val session = controller()
        session.recover(paired = true)
        clock.advance(ProtectedSessionController.VERIFY_MS + ProtectedSessionController.POLL_MS * 2)
        assertEquals(State.INTERRUPTED, session.state)
        assertFalse(store.kept()!!.lockVerified)
        assertNotNull("still owed", store.owed())
        val result = session.send(snapshot("s1"))!!
        assertEquals("lock_not_confirmed", result.errorCode)
        assertEquals("interrupted", result.payload["status"])
        assertEquals("service_restart", result.payload["reason"])
        assertEquals(false, result.payload["device_locked"])
        assertEquals(true, result.payload["resume_required"])
        assertEquals("lock_not_confirmed", result.payload["lock_error"])
    }

    @Test
    fun anAwakeUnlockedPhoneNeverStartsASession() {
        unlockedAndAwake()
        val session = controller()
        for (raw in everyKindOfCall()) assertNull(raw, session.send(raw))
        assertTrue("no port or ledger call: $log", log.isEmpty())
        assertEquals(State.IDLE, session.state)
        assertFalse(session.recordingBlocked)
        assertFalse(session.screenUnsafe())
        // Nothing to do for the gesture and approval checks either: today's pause-on-touch stays in charge.
        assertFalse(session.gestureRefused())
        assertFalse(session.approvalRequired())
        assertEquals(0, clock.pending())
    }

    @Test
    fun aTaskEndLocksVerifiesAndNestsTheSessionInTheResult() {
        for (tool in listOf("complete_task", "partial_task")) {
            reset()
            val session = active()
            session.after("s1", HandleResult(true, null))
            assertNull(session.send(taskEnd("t1", tool)))
            val own = HandleResult(true, null, mapOf("status" to "completed", "tool" to tool))
            assertTrue(session.after("t1", own).hold)
            clock.advance(ProtectedSessionController.POLL_MS)
            val (id, _, result) = outlet.answers.single()
            assertEquals("t1", id)
            assertTrue(tool, result.success)
            assertNull(result.errorCode)
            assertEquals("completed", result.payload["status"])
            assertEquals(tool, result.payload["tool"])
            assertEquals(
                mapOf("status" to "locked", "reason" to "task_complete", "device_locked" to true, "resume_required" to false),
                result.payload["protected_session"],
            )
            assertEquals(State.IDLE, session.state)
            assertNull(store.owed())
            assertNull(store.kept())
            assertTrue(outlet.frames.isEmpty())
        }
    }

    @Test
    fun failTaskEndsAsTaskFailed() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        assertNull(session.send(taskEnd("t1", "fail_task")))
        assertTrue(session.after("t1", HandleResult(true, null, mapOf("status" to "failed", "tool" to "fail_task"))).hold)
        clock.advance(ProtectedSessionController.POLL_MS)
        val result = outlet.answers.single().third
        assertTrue(result.success)
        assertEquals("failed", result.payload["status"])
        @Suppress("UNCHECKED_CAST")
        val nested = result.payload["protected_session"] as Map<String, Any>
        assertEquals("task_failed", nested["reason"])
        assertEquals("locked", nested["status"])
        assertEquals(State.IDLE, session.state)
    }

    @Test
    fun aTaskEndWhoseLockIsNotConfirmedIsNotASuccess() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        platform.lockWorks = false
        session.send(taskEnd("t1", "complete_task"))
        session.after("t1", HandleResult(true, null, mapOf("status" to "completed", "tool" to "complete_task")))
        clock.advance(ProtectedSessionController.VERIFY_MS + ProtectedSessionController.POLL_MS * 2)
        val result = outlet.answers.single().third
        assertFalse(result.success)
        assertEquals("lock_not_confirmed", result.errorCode)
        assertEquals("completed", result.payload["status"])
        assertEquals("complete_task", result.payload["tool"])
        @Suppress("UNCHECKED_CAST")
        val nested = result.payload["protected_session"] as Map<String, Any>
        assertEquals("interrupted", nested["status"])
        assertEquals("task_complete", nested["reason"])
        assertEquals(false, nested["device_locked"])
        assertEquals(true, nested["resume_required"])
        assertEquals("lock_not_confirmed", nested["lock_error"])
        assertEquals(State.INTERRUPTED, session.state)
        assertNotNull(store.owed())
    }

    // Edges.

    @Test
    fun aGestureIsRefusedInASessionAndTheSessionGoesOn() {
        // Quick task 261221-5vr amends D-04 of 261216-j18, which ended the session and locked the phone.
        val session = active()
        val before = ArrayList(log)
        assertTrue(session.gestureRefused())
        assertTrue(session.gestureRefused())
        assertEquals("nothing is cancelled, locked or stored", before, log)
        assertEquals(State.ACTIVE, session.state)
        assertTrue("no call is answered for the session", outlet.answers.isEmpty())
        assertNull(store.kept())
        // The call's own refusal goes out as it is, and the session takes the next one.
        val own = HandleResult(false, "gesture_blocked")
        assertSame(own, session.after("s1", own))
        assertNull(session.send(snapshot("s2")))
        // From the wake until the session is over, a gesture stays refused.
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        assertTrue(session.gestureRefused())
        clock.advance(ProtectedSessionController.VERIFY_MS)
        assertEquals(State.INTERRUPTED, session.state)
        assertTrue(session.gestureRefused())
        session.stop()
        assertFalse(session.gestureRefused())
    }

    @Test
    fun aLockThatCannotBeConfirmedHoldsEveryCallAsLockNotConfirmed() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        platform.lockWorks = false
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        clock.advance(ProtectedSessionController.VERIFY_MS - ProtectedSessionController.POLL_MS)
        assertEquals(State.RELOCKING, session.state)
        clock.advance(ProtectedSessionController.POLL_MS * 2)
        assertEquals(State.INTERRUPTED, session.state)
        assertNotNull("still owed", store.owed())
        val kept = store.kept()!!
        assertFalse(kept.lockVerified)
        for (raw in listOf(snapshot("s2"), click("c1"), taskEnd("t1", "complete_task"))) {
            val result = session.send(raw)!!
            assertEquals("lock_not_confirmed", result.errorCode)
            assertEquals("lock_not_confirmed", result.payload["lock_error"])
            assertEquals(false, result.payload["device_locked"])
            assertEquals("interrupted", result.payload["status"])
            assertEquals(true, result.payload["resume_required"])
        }
        assertEquals("lock_not_confirmed", JSONObject(outlet.frames.single()).getJSONObject("payload").getString("lock_error"))
    }

    @Test
    fun aNewRunFromTheSameAgentEndsTheSessionAsIdleTimeout() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        assertTrue(session.send(snapshot("s2", run = "run-2"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS)
        val (id, _, result) = outlet.answers.single()
        assertEquals("s2", id)
        assertEquals("idle_timeout", result.errorCode)
        assertEquals("locked", result.payload["status"])
        assertEquals(false, result.payload["resume_required"])
        assertEquals(State.IDLE, session.state)
        assertTrue(outlet.frames.isEmpty())
        assertNull(store.kept())
        assertNull(store.owed())
    }

    @Test
    fun sixtySecondsWithoutACallLocksAsIdleTimeout() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        clock.advance(30_000)
        // A call from the agent starts the minute again.
        assertNull(session.send(snapshot("s2")))
        session.after("s2", HandleResult(true, null))
        clock.advance(ProtectedSessionController.IDLE_MS - 1)
        assertEquals(State.ACTIVE, session.state)
        clock.advance(1)
        assertEquals(State.RELOCKING, session.state)
        assertEquals(Reason.IDLE_TIMEOUT, states.last().second)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.IDLE, session.state)
        assertTrue(outlet.answers.isEmpty())
        assertTrue("a clean end sends no frame", outlet.frames.isEmpty())
        assertNull(store.owed())
        assertNull(store.kept())
    }

    @Test
    fun anotherAgentEndsTheSessionAsAnotherAgent() {
        for (intruder in listOf("other agent", "other connection")) {
            reset()
            val session = active()
            session.after("s1", HandleResult(true, null))
            val raw = snapshot("x1", agent = if (intruder == "other agent") OTHER else AGENT)
            val generation = if (intruder == "other agent") GEN else GEN + 1
            assertTrue(intruder, session.before(raw, "mcp:get-page-snapshot", generation, clock.now)!!.hold)
            clock.advance(ProtectedSessionController.POLL_MS)
            val (id, answeredOn, result) = outlet.answers.single()
            assertEquals("x1", id)
            assertEquals(generation, answeredOn)
            assertEquals("another_agent", result.errorCode)
            assertEquals("interrupted", result.payload["status"])
            assertEquals(State.INTERRUPTED, session.state)
            assertEquals(Reason.ANOTHER_AGENT, store.kept()!!.reason)
        }
    }

    @Test
    fun anotherAgentsCallStillAlertsTheSessionAgent() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        assertTrue(session.send(snapshot("x1", agent = OTHER))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals("another_agent", outlet.answers.single().third.errorCode)
        val payload = JSONObject(outlet.frames.single()).getJSONObject("payload")
        assertEquals(AGENT, payload.getString("agent"))
        assertEquals("another_agent", payload.getString("reason"))
    }

    @Test
    fun aCallNamingNoAgentThatReadsOrActsEndsTheSessionAsAnotherAgent() {
        // Review B-CR-01: a read of the browser://dom/snapshot resource names no agent, while the server names the
        // agent on every call it knows the agent of. Such a call is never the session's.
        for (raw in listOf(
            frame("d1", "mcp:get-dom", agent = null),
            frame("c1", "mcp:execute-action", tool = "click", agent = null, ref = "e4"),
            frame("f1", "mcp:fill-credential", agent = null),
            frame("t1", "mcp:task-status", tool = "complete_task", agent = null),
        )) {
            reset()
            val session = active()
            session.after("s1", HandleResult(true, null))
            assertTrue(raw, session.send(raw)!!.hold)
            clock.advance(ProtectedSessionController.POLL_MS)
            val (id, _, result) = outlet.answers.single()
            assertEquals(EnvelopeCodec.field(raw, "id"), id)
            assertEquals(raw, "another_agent", result.errorCode)
            assertEquals(raw, State.INTERRUPTED, session.state)
            assertEquals(Reason.ANOTHER_AGENT, store.kept()!!.reason)
            // The session's agent read nothing on a call of its own, so the frame tells it.
            assertEquals(AGENT, JSONObject(outlet.frames.single()).getJSONObject("payload").getString("agent"))
        }
    }

    @Test
    fun aListingNamingNoAgentPassesAndTheSessionGoesOn() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        for (raw in listOf(
            frame("l1", "mcp:list-credentials", agent = null),
            frame("g1", "mcp:get-logs", agent = null),
            frame("t1", "mcp:get-tabs", agent = null),
        )) {
            assertNull(raw, session.send(raw))
        }
        assertEquals(State.ACTIVE, session.state)
        assertTrue(outlet.answers.isEmpty())
        assertFalse(log.contains("requestLock"))
    }

    @Test
    fun anotherAgentsListTabsNeitherEndsTheSessionNorKeepsIt() {
        // Quick task 261221-5vr: list_tabs is every agent's while one of them drives the phone.
        val session = active()
        session.after("s1", HandleResult(true, null))
        clock.advance(ProtectedSessionController.IDLE_MS - 1_000)
        assertNull(session.send(frame("g1", "mcp:get-tabs", agent = OTHER)))
        val answer = HandleResult(true, null)
        assertSame("its answer goes out as it is", answer, session.after("g1", answer))
        assertEquals(State.ACTIVE, session.state)
        assertTrue(outlet.answers.isEmpty())
        assertFalse(log.contains("requestLock"))
        // It was no call of the session's, so the quiet minute runs on.
        clock.advance(2_000)
        assertNotEquals(State.ACTIVE, session.state)
    }

    @Test
    fun anotherAgentsListTabsOnANewSocketStillEndsTheSession() {
        val session = active()
        session.after("s1", HandleResult(true, null))
        val raw = frame("g1", "mcp:get-tabs", agent = OTHER)
        assertTrue(session.before(raw, "mcp:get-tabs", 99L, clock.now)!!.hold)
        assertNotEquals(State.ACTIVE, session.state)
    }

    @Test
    fun aCallNamingItsAgentAtTheTopLevelIsTheSessionAgentsCall() {
        // The server names the agent at the top level for a phone-only tool, whose payload holds only its arguments.
        val session = active()
        session.after("s1", HandleResult(true, null))
        clock.advance(ProtectedSessionController.IDLE_MS - 1_000)
        val memory = """{"id":"m1","type":"mcp:search-memory","agentId":"$AGENT","payload":{"query":"milk"}}"""
        assertNull(session.send(memory))
        val answer = HandleResult(true, null, mapOf("results" to "none"))
        assertSame(answer, session.after("m1", answer))
        // The call started the minute again.
        clock.advance(ProtectedSessionController.IDLE_MS - 1_000)
        assertEquals(State.ACTIVE, session.state)
        // Another agent's call, named the same way, is a takeover.
        val other = """{"id":"m2","type":"mcp:search-memory","agentId":"$OTHER","payload":{"query":"milk"}}"""
        assertTrue(session.send(other)!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals("another_agent", outlet.answers.single().third.errorCode)
    }

    @Test
    fun theScreenTurningOffEndsTheSessionAsScreenOff() {
        val session = active()
        // A late broadcast, with the screen on again, is not this session's screen going off (review A-WR-03).
        session.screenOff()
        assertEquals(State.ACTIVE, session.state)
        device.interactive = false
        session.screenOff()
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.INTERRUPTED, session.state)
        assertEquals("screen_off", outlet.answers.single().third.errorCode)
        assertEquals(Reason.SCREEN_OFF, store.kept()!!.reason)
        // Interrupting again while interrupted does nothing.
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        session.screenOff()
        assertEquals(Reason.SCREEN_OFF, store.kept()!!.reason)
        assertEquals(1, log.count { it == "requestLock" })
    }

    @Test
    fun theScreenTurningOffDuringTheUnlockWaitEndsItAsAuthenticationTimeout() {
        // Review A-WR-03: the power key, or a screen timeout shorter than the wait, declines the wake. No Resume.
        val session = securelyLocked()
        assertTrue(session.send(snapshot("s1"))!!.hold)
        // Still dark before the wake turns the screen on: nothing ends.
        session.screenOff()
        assertEquals(State.WAKING, session.state)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.AWAITING_AUTHENTICATION, session.state)
        session.screenOff()
        assertEquals("the screen is still on", State.AWAITING_AUTHENTICATION, session.state)
        device.interactive = false
        session.screenOff()
        assertEquals(State.RELOCKING, session.state)
        clock.advance(ProtectedSessionController.POLL_MS)
        val (id, _, result) = outlet.answers.single()
        assertEquals("s1", id)
        assertEquals("authentication_timeout", result.errorCode)
        assertEquals(
            mapOf("status" to "locked", "reason" to "authentication_timeout", "device_locked" to true, "resume_required" to false),
            result.payload,
        )
        assertEquals(State.IDLE, session.state)
        assertNull(store.kept())
        assertNull(store.owed())
        assertTrue(outlet.frames.isEmpty())
        assertTrue(outlet.replays.isEmpty())
        assertFalse(states.any { it.first == State.INTERRUPTED })
    }

    @Test
    fun aLayerThatCannotBeShownLocksAsProtectionUnavailable() {
        platform.layerWorks = false
        val session = asleepWithoutALock()
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 2)
        assertTrue(outlet.replays.isEmpty())
        assertEquals("protection_unavailable", outlet.answers.single().third.errorCode)
        assertEquals(State.INTERRUPTED, session.state)
        // Nothing covers the app here, so the wake screen stays over it until the phone is locked.
        assertEquals(
            listOf("showLayer", "cancelInFlight", "requestLock", "hideLayer", "finishWake"),
            order("showLayer", "cancelInFlight", "requestLock", "hideLayer", "finishWake"),
        )
    }

    @Test
    fun theLayerStaysUpUntilTheLockIsConfirmedAndNoLongerThanTheWaitForIt() {
        // Quick task 261222-me6: the app under it must not show on the way to the lock.
        platform.lockWorks = false
        val session = active()
        log.clear()
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        clock.advance(ProtectedSessionController.VERIFY_MS - ProtectedSessionController.POLL_MS)
        assertEquals(State.RELOCKING, session.state)
        assertEquals(listOf("requestLock"), order("requestLock", "hideLayer", "finishWake"))
        // A phone that never locks is the owner's again: the layer does not keep them out.
        clock.advance(ProtectedSessionController.POLL_MS * 2)
        assertEquals(State.INTERRUPTED, session.state)
        assertEquals(listOf("requestLock", "hideLayer", "finishWake"), order("requestLock", "hideLayer", "finishWake"))
        assertNotNull("the lock is still owed", store.owed())

        // One that locks late: down as soon as it has.
        reset()
        platform.lockWorks = false
        val late = active()
        log.clear()
        late.interrupt(Reason.UNEXPECTED_TOUCH)
        clock.advance(2_000)
        assertFalse(log.contains("hideLayer"))
        device.interactive = false
        device.keyguard = true
        device.locked = device.secure
        clock.advance(ProtectedSessionController.POLL_MS)
        assertTrue(log.contains("hideLayer"))
        assertEquals(State.INTERRUPTED, late.state)
    }

    @Test
    fun callsDuringTheWakeAnswerPhoneWaking() {
        val session = securelyLocked()
        assertTrue(session.send(snapshot("s1"))!!.hold)
        assertEquals(State.WAKING, session.state)
        assertEquals("phone_waking", session.send(snapshot("s2"))!!.errorCode)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.AWAITING_AUTHENTICATION, session.state)
        for (raw in listOf(snapshot("s3"), snapshot("s4", agent = OTHER), click("c1"), taskEnd("t1", "complete_task"), frame("g1", "mcp:get-tabs"))) {
            val result = session.send(raw)!!
            assertEquals(raw, "phone_waking", result.errorCode)
            assertFalse(result.hold)
        }
        assertNull(session.send(frame("p1", "mcp:ping")))
        assertNull(session.send(frame("d1", "mcp:get-diagnostics")))
        assertEquals("only one wake", 1, log.count { it == "startWake" })
        assertEquals(1, log.count { it == "owe" })
    }

    @Test
    fun aStopOrAnEndBetweenTheWakeAndItsScreenFinishesTheScreenItStarted() {
        // Review A-WR-02: Kill, the volume chord or a no-go app stops the agent on the main thread at any moment.
        val session = asleepWithoutALock()
        onStateHook = { state -> if (state == State.WAKING) session.stop() }
        assertTrue(session.send(snapshot("s1"))!!.hold)
        assertEquals(State.STOPPED, session.state)
        assertEquals(listOf("finishWake", "startWake", "finishWake"), order("startWake", "finishWake"))
        clock.advance(ProtectedSessionController.AUTH_WAIT_MS)
        assertTrue(outlet.replays.isEmpty())
        assertEquals("finishWake", order("startWake", "finishWake").last())

        // A dropped connection whose relock runs before the wake screen starts.
        reset()
        val ended = asleepWithoutALock()
        onStateHook = { state ->
            if (state == State.WAKING) {
                ended.connectionLost()
                clock.advance(0)
            }
        }
        assertTrue(ended.send(snapshot("s2"))!!.hold)
        assertEquals(listOf("startWake", "finishWake"), order("startWake", "finishWake"))
        clock.advance(ProtectedSessionController.VERIFY_MS + ProtectedSessionController.POLL_MS * 2)
        assertTrue(outlet.replays.isEmpty())
        assertEquals("finishWake", order("startWake", "finishWake").last())
    }

    @Test
    fun aRefActionOnAnAsleepPhoneAnswersPhoneAsleepWithoutAStop() {
        val session = asleepWithoutALock()
        for (raw in listOf(click("c1"), frame("b1", "mcp:go-back"), frame("f1", "mcp:fill-credential"), frame("u1", "mcp:use-payment-method"), frame("i1", "mcp:capabilities-invoke"))) {
            val result = session.send(raw)!!
            assertEquals(raw, "phone_asleep", result.errorCode)
            assertFalse(result.hold)
        }
        // Discovery and the task end take today's path.
        assertNull(session.send(frame("g1", "mcp:get-tabs")))
        assertNull(session.send(taskEnd("t1", "complete_task")))
        // A wake call with no agent or no id wakes nothing.
        assertEquals("phone_asleep", session.send(snapshot("s1", agent = null))!!.errorCode)
        assertTrue("nothing woke and nothing was owed: $log", log.isEmpty())
        assertEquals(State.IDLE, session.state)
    }

    @Test
    fun stopLocksOnceWhenASessionIsLiveAndNeverWhenIdle() {
        val idle = controller()
        idle.stop()
        assertTrue(log.isEmpty())
        assertEquals(State.STOPPED, idle.state)
        assertNull("nothing wakes after a stop", idle.send(snapshot("s0")))

        val session = active()
        log.clear()
        session.stop()
        assertEquals(listOf("requestLock", "hideLayer", "finishWake"), order("hideLayer", "finishWake", "requestLock", "cancelInFlight"))
        clock.advance(ProtectedSessionController.IDLE_MS + ProtectedSessionController.VERIFY_MS * 2)
        assertEquals(1, log.count { it == "requestLock" })
        assertNotNull("not verified, so still owed", store.owed())
        assertFalse(log.contains("settle"))
        assertEquals(State.STOPPED, session.state)
        assertTrue(outlet.answers.isEmpty())
        assertTrue(session.after("s1", HandleResult(true, null)).hold)

        // Stopped while relocking: still one lock request.
        reset()
        val relocking = active()
        relocking.interrupt(Reason.UNEXPECTED_TOUCH)
        relocking.stop()
        clock.advance(ProtectedSessionController.VERIFY_MS * 2)
        assertEquals(1, log.count { it == "requestLock" })
        assertNotNull(store.owed())

        // Interrupted: no port call.
        reset()
        val interrupted = active()
        interrupted.interrupt(Reason.UNEXPECTED_TOUCH)
        clock.advance(ProtectedSessionController.POLL_MS)
        log.clear()
        interrupted.stop()
        assertTrue(log.isEmpty())
        assertEquals(State.STOPPED, interrupted.state)
    }

    @Test
    fun aWakeWhoseRecordCannotBeWrittenDoesNotStart() {
        ledger.oweWorks = false
        val session = asleepWithoutALock()
        val result = session.send(snapshot("s1"))!!
        assertEquals("phone_asleep", result.errorCode)
        assertFalse(result.hold)
        assertFalse(log.contains("startWake"))
        assertEquals(State.IDLE, session.state)
        assertEquals(0, clock.pending())
    }

    @Test
    fun aLateInterruptionAlsoSendsTheFrame() {
        val session = asleepWithoutALock()
        assertTrue(session.send(navigate("n1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.ACTIVE, session.state)
        // The held call arrived at 0; the server stops waiting for a navigate at 30 s.
        clock.advance(HeldStart.SERVER_WAIT_MS - HeldStart.MARGIN_MS - ProtectedSessionController.POLL_MS)
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals("n1", outlet.answers.single().first)
        assertEquals("unexpected_touch", JSONObject(outlet.frames.single()).getJSONObject("payload").getString("reason"))
    }

    @Test
    fun aSnapshotAnsweredInsideTheServersLongerWaitSendsNoFrame() {
        // Review A-IN-03: the server waits 45 s for get_page_snapshot, read_page and capture_screenshot.
        assertEquals(45_000L, HeldStart.serverWaitMs(snapshot("s1")))
        assertEquals(45_000L, HeldStart.serverWaitMs(frame("r1", "mcp:read-page")))
        assertEquals(45_000L, HeldStart.serverWaitMs(frame("c1", "mcp:capture-screenshot")))
        assertEquals(HeldStart.SERVER_WAIT_MS, HeldStart.serverWaitMs(navigate("n1")))
        assertEquals(HeldStart.SERVER_WAIT_MS, HeldStart.serverWaitMs(frame("d1", "mcp:get-dom")))
        val session = active()
        // Past the 30 s a navigate gets, inside the snapshot's 45 s: the agent reads the end on its own call.
        clock.advance(HeldStart.SERVER_WAIT_MS)
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals("s1", outlet.answers.single().first)
        assertTrue("read on the call, so no frame as well", outlet.frames.isEmpty())
    }

    @Test
    fun aCallTheIdleTimerDropsIsClosed() {
        // Review A-IN-03: the woken call never answers, so the idle timer drops it once the server stopped waiting.
        val session = active()
        clock.advance(ProtectedSessionController.IDLE_MS)
        assertEquals(State.RELOCKING, session.state)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.IDLE, session.state)
        assertTrue(outlet.answers.isEmpty())
        // Its own answer, when it finally comes, is held and not sent after the session ended.
        assertTrue(session.after("s1", HandleResult(true, null)).hold)
    }

    @Test
    fun refsAreClearedBeforeTheHeldCallRuns() {
        val session = securelyLocked(typedSlowly())
        session.send(snapshot("s1"))
        clock.advance(2_000)
        assertFalse(log.contains("clearRefs"))
        device.keyguard = false
        device.locked = false
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(listOf("clearRefs", "showLayer", "finishWake", "replay:s1"), order("finishWake", "clearRefs", "showLayer", "replay"))
    }

    @Test
    fun nothingIsRecordedWhileWakingAuthenticatingOrRelocking() {
        val session = securelyLocked(typedSlowly())
        assertFalse(session.recordingBlocked)
        session.send(snapshot("s1"))
        assertEquals(State.WAKING, session.state)
        assertTrue(session.recordingBlocked)
        assertTrue(session.screenUnsafe())
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.AWAITING_AUTHENTICATION, session.state)
        assertTrue(session.recordingBlocked)
        device.keyguard = false
        device.locked = false
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.ACTIVE, session.state)
        assertFalse(session.recordingBlocked)
        assertFalse(session.screenUnsafe())
        session.interrupt(Reason.UNEXPECTED_TOUCH)
        assertTrue(session.recordingBlocked)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.INTERRUPTED, session.state)
        // Review A-IN-02: the owner may have the phone unlocked in hand, after lock_not_confirmed for one.
        assertTrue(session.recordingBlocked)
        assertTrue(session.screenUnsafe())
        session.resume()
        clock.advance(0)
        assertEquals(State.IDLE, session.state)
        assertFalse(session.recordingBlocked)
    }

    @Test
    fun getTextWakesAndRunsAgainstClearedRefs() {
        val refs = RefTable()
        val node = UiNode(windowId = 3, className = "android.widget.TextView", text = "Total", bounds = Bounds(0, 0, 100, 40))
        refs.publish(listOf(node))
        val ref = refs.assign(node)
        assertEquals(ref, refs.resolve(ref))
        platform.refs = refs
        val raw = EnvelopeCodec.encode(
            "g1",
            "mcp:execute-action",
            """{"tool":"getText","agentId":"$AGENT","recordingRunId":"$RUN","params":{"ref":"$ref"}}""",
        )
        assertEquals(CallClass.WAKE, CallClass.of("mcp:execute-action", "getText"))
        val session = asleepWithoutALock()
        assertTrue(session.send(raw)!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 2)
        assertEquals("g1", outlet.replays.single().id)
        assertEquals("refStale", refs.resolve(ref))
    }

    @Test
    fun theWaitsFitInsideTheServersWait() {
        val wakes = listOf(
            snapshot("s1"),
            frame("r1", "mcp:read-page"),
            frame("d1", "mcp:get-dom"),
            frame("c1", "mcp:capture-screenshot"),
            navigate("n1"),
            frame("o1", "mcp:execute-action", tool = "open_tab"),
            frame("w1", "mcp:execute-action", tool = "switch_tab"),
            frame("t1", "mcp:execute-action", tool = "getText"),
            frame("k1", "mcp:execute-action", tool = "capture_screenshot"),
        )
        for (raw in wakes) {
            assertEquals(raw, CallClass.WAKE, CallClass.of(EnvelopeCodec.field(raw, "type")!!, EnvelopeCodec.field(raw, "tool")))
            assertTrue(raw, ProtectedSessionController.AUTH_WAIT_MS + HeldStart.budgetMs(raw) <= HeldStart.SERVER_WAIT_MS)
        }
        assertTrue(ProtectedSessionController.AUTH_WAIT_MS + ProtectedSessionController.VERIFY_MS + HeldStart.MARGIN_MS <= HeldStart.SERVER_WAIT_MS)
        assertTrue(
            ProtectedSessionController.AUTH_WAIT_MS + HeldStart.FOREGROUND_WAIT_MS + SettledWait.MAX_MS + HeldStart.MARGIN_MS <=
                HeldStart.SERVER_WAIT_MS,
        )
        assertEquals(20_000L, ProtectedSessionController.AUTH_WAIT_MS)
        assertEquals(60_000L, ProtectedSessionController.IDLE_MS)
    }

    @Test
    fun everyEndAndRefusalHasWords() {
        // Every reason is a code some call is answered with: a task end's own call keeps its result, but the other
        // calls it ends are answered task_complete or task_failed (review A-WR-05).
        val codes = Reason.entries.map { it.wire } +
            listOf(SessionEnd.LOCK_NOT_CONFIRMED, ProtectedSessionController.PHONE_ASLEEP, ProtectedSessionController.PHONE_WAKING)
        assertEquals(15, codes.size)
        val lock = Regex("\\blocked\\b")
        for (code in codes) {
            assertTrue("$code has no words", code in ResultWords.codes)
            val words = ResultWords.wordsFor(code)
            val pair = words.why + " " + words.next
            if (lock.containsMatchIn(pair)) assertTrue("$code names a lock without the unlock", pair.contains("unlock"))
        }
    }

    @Test
    fun aTaskEndAnswersTheOtherCallsItEndsWithWords() {
        // Review A-WR-05: the woken call is still in flight when the agent's parallel task end comes back.
        for ((tool, code) in listOf("complete_task" to "task_complete", "fail_task" to "task_failed")) {
            reset()
            val session = active()
            assertNull(session.send(taskEnd("t1", tool)))
            assertTrue(session.after("t1", HandleResult(true, null, mapOf("status" to "completed", "tool" to tool))).hold)
            clock.advance(ProtectedSessionController.POLL_MS)
            val answers = outlet.answers.associate { it.first to it.third }
            assertTrue(tool, answers.getValue("t1").success)
            val other = answers.getValue("s1")
            assertFalse(other.success)
            assertEquals(code, other.errorCode)
            assertEquals(false, other.payload["resume_required"])
            val sent = JSONObject(BridgeClient.resultJson("s1", other)).getJSONObject("payload")
            assertEquals(ResultWords.wordsFor(code).why, sent.getString("error"))
            assertEquals(ResultWords.wordsFor(code).next, sent.getString("recoveryHint"))
            assertFalse(sent.getString("error") == ResultWords.GENERAL.why)
            assertEquals(State.IDLE, session.state)
        }
    }

    // Real lock-screen auto-unlock (quick task 261216-tr0).

    @Test
    fun withAutoUnlockOnASecurelyLockedPhoneIsUnlockedByTheEnteredPinAndTheCallRuns() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED))
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 3)
        assertEquals(1, keyguard.attemptTimes.size)
        assertEquals(State.ACTIVE, session.state)
        assertEquals("s1", outlet.replays.single().id)
        // A wake that unlocked never trips the breaker.
        assertEquals(0, keyguard.submissionFailures)
    }

    @Test
    fun atMostOnePinIsSubmittedPerWakeAndTheKeypadIsRetriedUntilItIsReady() {
        val keyguard = FakeKeyguard(
            script = mutableListOf(KeyguardAttempt.NOT_READY, KeyguardAttempt.NOT_READY, KeyguardAttempt.SUBMITTED),
        )
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.UNLOCK_RETRY_MS * 3)
        // Exactly three attempts, each at least FILL_RETRY_MS apart, then the submission unlocks and the call runs.
        assertEquals(3, keyguard.attemptTimes.size)
        keyguard.attemptTimes.zipWithNext().forEach { (first, second) ->
            assertTrue("$first then $second", second - first >= ProtectedSessionController.UNLOCK_RETRY_MS)
        }
        assertEquals(State.ACTIVE, session.state)
        assertEquals("s1", outlet.replays.single().id)
        // Once submitted, nothing attempts again this wake.
        clock.advance(ProtectedSessionController.UNLOCK_RETRY_MS * 3)
        assertEquals(3, keyguard.attemptTimes.size)
    }

    @Test
    fun unavailableStopsAttemptingAndTheWaitRunsOutAsAuthenticationTimeout() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.UNAVAILABLE))
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.AUTH_WAIT_MS + ProtectedSessionController.POLL_MS * 2)
        // One attempt only: UNAVAILABLE is a stable "do not try", so the wake stops attempting and falls back to manual.
        assertEquals(1, keyguard.attemptTimes.size)
        assertEquals("authentication_timeout", outlet.answers.single().third.errorCode)
        assertTrue(outlet.replays.isEmpty())
        assertEquals(State.IDLE, session.state)
    }

    @Test
    fun aSubmittedPinThatNeverUnlocksTripsTheBreakerOnce() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED), unlocksOnSubmit = false)
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.PIN_VERDICT_MS)
        assertEquals("the phone may still be opening", State.AWAITING_AUTHENTICATION, session.state)
        clock.advance(ProtectedSessionController.POLL_MS * 5)
        // One full attempt, it did not unlock, so the wake ends and trips the cross-wake breaker exactly once. It does
        // not wait for a hand: that unlock would start a session on the owner's own phone (quick task 261223-30e).
        assertEquals(1, keyguard.attemptTimes.size)
        assertEquals(1, keyguard.submissionFailures)
        val result = outlet.answers.single().third
        assertEquals("locked", result.errorCode)
        assertEquals(ResultWords.fieldsOf(ResultWords.LOCKED_PIN_FAILED), result.payload)
        assertTrue(outlet.replays.isEmpty())
        assertEquals(State.IDLE, session.state)
        assertTrue("the phone is locked again", device.locked && device.keyguard)
        assertNull("nothing is owed", ledger.owed())
    }

    /** Digits that landed but were never confirmed open nothing either, and are not typed again: the same end. */
    @Test
    fun aPinPressedInPartEndsTheWakeAsOneThatFailed() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.NOT_READY), pressesWhenNotReady = true)
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.PIN_VERDICT_MS + ProtectedSessionController.POLL_MS * 5)
        assertEquals(1, keyguard.attemptTimes.size)
        assertEquals(1, keyguard.submissionFailures)
        assertEquals("locked", outlet.answers.single().third.errorCode)
        assertEquals(State.IDLE, session.state)
    }

    /** A lock that could not be confirmed is told first, whatever came of the PIN. */
    @Test
    fun aFailedPinOnAPhoneThatWouldNotLockAgainStillSaysSo() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED), unlocksOnSubmit = false)
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 2)
        platform.lockWorks = false
        // The owner opens the phone as FSB locks it.
        onStateHook = { state ->
            if (state == State.RELOCKING) {
                device.locked = false
                device.keyguard = false
            }
        }
        clock.advance(ProtectedSessionController.PIN_VERDICT_MS + ProtectedSessionController.VERIFY_MS + ProtectedSessionController.POLL_MS * 5)
        assertEquals(SessionEnd.LOCK_NOT_CONFIRMED, outlet.answers.single().third.errorCode)
        assertEquals(State.INTERRUPTED, session.state)
    }

    @Test
    fun aWakeThatNeverSubmitsDoesNotTripTheBreaker() {
        // Always NOT_READY (empty script) and the owner never unlocks: the wait runs out with no PIN ever submitted.
        val keyguard = FakeKeyguard(script = mutableListOf())
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.AUTH_WAIT_MS + ProtectedSessionController.POLL_MS * 2)
        assertEquals("authentication_timeout", outlet.answers.single().third.errorCode)
        assertEquals(0, keyguard.submissionFailures)
        assertTrue("it kept trying the keypad", keyguard.attemptTimes.isNotEmpty())
        assertEquals(State.IDLE, session.state)
    }

    @Test
    fun aSwipeKeyguardNeverTriggersAnAttempt() {
        // asleepWithoutALock is not deviceLocked: the wake dismisses it, so auto-unlock never enters the real PIN.
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED))
        val session = asleepWithoutALock(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 3)
        assertEquals(State.ACTIVE, session.state)
        assertEquals(0, keyguard.attemptTimes.size)
        assertEquals(0, keyguard.submissionFailures)
    }

    /** A wake that pressed a PIN, then lost the socket mid-wait: the breaker must trip, not just on the timeout (BL-01). */
    @Test
    fun aSubmittedPinThenConnectionLossTripsTheBreakerOnce() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED), unlocksOnSubmit = false)
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 2)
        assertEquals(1, keyguard.attemptTimes.size)
        assertEquals(State.AWAITING_AUTHENTICATION, session.state)
        // The agent's socket drops well before the 20 s timeout. Without the fix the breaker never trips and the next
        // wake retries the still-wrong PIN — toward the permanent lock.
        session.connectionLost()
        assertEquals(1, keyguard.submissionFailures)
        assertTrue("the woken call never ran", outlet.replays.isEmpty())
    }

    /** A wake that pressed a PIN, then a direct interrupt mid-wait: the breaker must trip (BL-01). */
    @Test
    fun aSubmittedPinThenInterruptTripsTheBreakerOnce() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED), unlocksOnSubmit = false)
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 2)
        assertEquals(1, keyguard.attemptTimes.size)
        session.interrupt(Reason.ANOTHER_AGENT)
        assertEquals(1, keyguard.submissionFailures)
        assertTrue(outlet.replays.isEmpty())
    }

    /** A wake that pressed a PIN, then the screen goes off mid-wait: the breaker must trip (BL-01). */
    @Test
    fun aSubmittedPinThenScreenOffTripsTheBreakerOnce() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED), unlocksOnSubmit = false)
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 2)
        assertEquals(1, keyguard.attemptTimes.size)
        // The S24 bouncer self-dims / the owner presses power during the ~0.6 s settle window: the screen goes off.
        device.interactive = false
        session.screenOff()
        assertEquals(1, keyguard.submissionFailures)
        assertTrue(outlet.replays.isEmpty())
    }

    /** A wake that pressed a PIN, then a stop (a no-go app, a lock, the volume chord) mid-wait: the breaker must trip (BL-01). */
    @Test
    fun aSubmittedPinThenStopTripsTheBreakerOnce() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED), unlocksOnSubmit = false)
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 2)
        assertEquals(1, keyguard.attemptTimes.size)
        session.stop()
        assertEquals(1, keyguard.submissionFailures)
        assertEquals(State.STOPPED, session.state)
    }

    /** The unlock path (the PIN worked, or the owner unlocked) never trips: a success resets Android's attempt counter. */
    @Test
    fun aSubmittedPinThatUnlockedNeverTripsTheBreaker() {
        val keyguard = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED), unlocksOnSubmit = true)
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS * 3)
        assertEquals(State.ACTIVE, session.state)
        assertEquals("reaching ACTIVE never trips", 0, keyguard.submissionFailures)
        // A screen-off AFTER the unlock (now an active session) still does not trip the PIN breaker.
        device.interactive = false
        session.screenOff()
        assertEquals(0, keyguard.submissionFailures)
    }

    /** A tripped breaker (modelled as enabled=false) makes the next wake enter no real PIN at all (WR-03/WR-01-B). */
    @Test
    fun aTrippedBreakerStopsTheNextWakeFromAttempting() {
        val keyguard = FakeKeyguard(enabled = false, script = mutableListOf(KeyguardAttempt.SUBMITTED))
        val session = securelyLocked(keyguard = keyguard)
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.AUTH_WAIT_MS + ProtectedSessionController.POLL_MS * 2)
        assertEquals("no real PIN is entered when the gate is off", 0, keyguard.attemptTimes.size)
        assertEquals(0, keyguard.submissionFailures)
        assertEquals("authentication_timeout", outlet.answers.single().third.errorCode)
        assertEquals(State.IDLE, session.state)
    }

    // Harness.

    private fun controller(
        enabled: Boolean = true,
        keyguard: KeyguardUnlock = KeyguardUnlock.OFF,
    ) = ProtectedSessionController(
        device, platform, outlet, ledger, clock.scheduler,
        clock = { clock.now },
        wallClock = { WALL + clock.now },
        enabledSetting = { asked += 1; enabled },
        onState = { state, reason ->
            states += state to reason
            onStateHook(state)
        },
        keyguard = keyguard,
        bypass = { bypassing },
    )

    private fun ProtectedSessionController.send(raw: String): HandleResult? =
        before(raw, EnvelopeCodec.field(raw, "type")!!, GEN, clock.now)

    /** Asleep, behind a swipe keyguard the wake dismisses. */
    private fun asleepWithoutALock(
        keyguard: KeyguardUnlock = KeyguardUnlock.OFF,
    ): ProtectedSessionController {
        device.interactive = false
        device.keyguard = true
        device.secure = false
        device.locked = false
        platform.wakeDismisses = true
        return controller(keyguard = keyguard)
    }

    /** Asleep behind a secure lock that has locked: the owner has to unlock. */
    private fun securelyLocked(
        keyguard: KeyguardUnlock = KeyguardUnlock.OFF,
    ): ProtectedSessionController {
        device.interactive = false
        device.keyguard = true
        device.secure = true
        device.locked = true
        platform.wakeDismisses = false
        return controller(keyguard = keyguard)
    }

    /** A PIN FSB typed, on a phone that takes its time to open. */
    private fun typedSlowly() = FakeKeyguard(script = mutableListOf(KeyguardAttempt.SUBMITTED), unlocksOnSubmit = false)

    /** The owner's own fingerprint, face or PIN. */
    private fun ownerUnlocks() {
        device.interactive = true
        device.keyguard = false
        device.locked = false
    }

    private fun unlockedAndAwake() {
        device.interactive = true
        device.keyguard = false
        device.secure = true
        device.locked = false
    }

    /** A live session whose woken call, s1, is in flight. */
    private fun active(): ProtectedSessionController {
        val session = asleepWithoutALock()
        assertTrue(session.send(snapshot("s1"))!!.hold)
        clock.advance(ProtectedSessionController.POLL_MS)
        assertEquals(State.ACTIVE, session.state)
        assertEquals("s1", outlet.replays.single().id)
        return session
    }

    private fun reset() {
        log.clear()
        states.clear()
        outlet.answers.clear()
        outlet.replays.clear()
        outlet.reruns.clear()
        outlet.wanted.clear()
        outlet.frames.clear()
        outlet.socketUp = true
        store.settle()
        store.release()
        platform.lockWorks = true
        platform.layerWorks = true
        onStateHook = {}
        onSettle = {}
        log.clear()
    }

    /** The log's entries that start with one of [names], in order. */
    private fun order(vararg names: String): List<String> = log.filter { entry -> names.any { entry == it || entry.startsWith("$it:") } }

    private fun frame(id: String, type: String, tool: String? = null, agent: String? = AGENT, run: String? = RUN, ref: String? = null): String {
        val fields = ArrayList<String>()
        tool?.let { fields += "\"tool\":\"$it\"" }
        agent?.let { fields += "\"agentId\":\"$it\"" }
        run?.let { fields += "\"recordingRunId\":\"$it\"" }
        ref?.let { fields += "\"params\":{\"ref\":\"$it\"}" }
        return EnvelopeCodec.encode(id, type, fields.joinToString(prefix = "{", postfix = "}"))
    }

    private fun snapshot(id: String, agent: String? = AGENT, run: String? = RUN) = frame(id, "mcp:get-page-snapshot", agent = agent, run = run)

    private fun navigate(id: String) = frame(id, "mcp:execute-action", tool = "navigate")

    private fun click(id: String) = frame(id, "mcp:execute-action", tool = "click", ref = "e4")

    private fun taskEnd(id: String, tool: String) = frame(id, "mcp:task-status", tool = tool)

    /** One call of every class, the connection checks included. */
    private fun everyKindOfCall() = listOf(
        frame("p1", "mcp:ping"),
        frame("d1", "mcp:get-diagnostics"),
        snapshot("s1"),
        navigate("n1"),
        frame("x1", "mcp:capture-screenshot"),
        click("c1"),
        frame("b1", "mcp:go-back"),
        taskEnd("t1", "complete_task"),
        frame("f1", "mcp:fill-credential"),
        frame("g1", "mcp:get-tabs"),
        frame("l1", "mcp:list-credentials", agent = null),
    )

    // Fakes.

    private class FakeScheduler {
        var now = 0L
        private var seq = 0L

        private class Task(val due: Long, val seq: Long, val run: () -> Unit) {
            var cancelled = false
        }

        private val tasks = ArrayList<Task>()

        val scheduler = Scheduler { delayMs, task ->
            val entry = Task(now + delayMs, seq++, task)
            tasks += entry
            val cancel: () -> Unit = { entry.cancelled = true }
            cancel
        }

        /** Moves the clock on by [ms], running every task that falls due on the way, in order. */
        fun advance(ms: Long) {
            val target = now + ms
            while (true) {
                val next = tasks.filter { !it.cancelled && it.due <= target }
                    .minWithOrNull(compareBy<Task>({ it.due }, { it.seq })) ?: break
                tasks.remove(next)
                now = next.due
                next.run()
            }
            now = target
            tasks.removeAll { it.cancelled }
        }

        fun pending(): Int = tasks.count { !it.cancelled }
    }

    private inner class FakeDevice : Device {
        var interactive = false
        var keyguard = true
        var secure = false
        var locked = false
        var reads = 0

        override fun interactive(): Boolean = interactive.also { reads += 1 }
        override fun keyguardLocked(): Boolean = keyguard.also { reads += 1 }
        override fun deviceSecure(): Boolean = secure.also { reads += 1 }
        override fun deviceLocked(): Boolean = locked.also { reads += 1 }
    }

    private inner class FakePlatform : Platform {
        var wakeDismisses = true
        var lockWorks = true
        var layerWorks = true
        var refs: RefTable? = null

        override fun startWake() {
            log += "startWake"
            device.interactive = true
            if (wakeDismisses) device.keyguard = false
        }

        override fun finishWake() {
            log += "finishWake"
        }

        override fun clearRefs() {
            log += "clearRefs"
            refs?.clear()
        }

        override fun showLayer(): Boolean {
            log += "showLayer"
            return layerWorks
        }

        override fun hideLayer() {
            log += "hideLayer"
        }

        override fun requestLock() {
            log += "requestLock"
            if (lockWorks) {
                device.interactive = false
                device.keyguard = true
                device.locked = device.secure
            }
        }

        override fun cancelInFlight() {
            log += "cancelInFlight"
        }
    }

    /**
     * The real lock-screen auto-unlock port, scripted (quick task 261216-tr0). Each [attempt] pops the next outcome
     * (empty = NOT_READY, the keypad not ready yet), records when it was called, and on SUBMITTED optionally unlocks
     * the device so the next poll activates — as a correct PIN does on the phone.
     */
    private inner class FakeKeyguard(
        override val enabled: Boolean = true,
        private val script: MutableList<KeyguardAttempt> = mutableListOf(),
        private val unlocksOnSubmit: Boolean = true,
        /** A digit landed before the keypad went away: the latch fires, and nothing is submitted. */
        private val pressesWhenNotReady: Boolean = false,
    ) : KeyguardUnlock {
        val attemptTimes = ArrayList<Long>()
        var submissionFailures = 0
            private set

        override fun attempt(onAttempt: () -> Unit): KeyguardAttempt {
            log += "attempt"
            attemptTimes += clock.now
            val outcome = if (script.isEmpty()) KeyguardAttempt.NOT_READY else script.removeAt(0)
            // A SUBMITTED outcome means the real keypad was found and digits were pressed: fire the pre-press latch the
            // instant before the (modelled) submission, as KeyguardAutoUnlock does on the phone (tr0 BL-02). NOT_READY
            // (keypad not ready) and UNAVAILABLE press nothing, so they never latch.
            if (outcome == KeyguardAttempt.SUBMITTED) {
                onAttempt()
                if (unlocksOnSubmit) {
                    device.locked = false
                    device.keyguard = false
                }
            }
            if (pressesWhenNotReady && outcome == KeyguardAttempt.NOT_READY) onAttempt()
            return outcome
        }

        override fun submissionFailed() {
            log += "submissionFailed"
            submissionFailures += 1
        }
    }

    private inner class FakeOutlet : Outlet {
        val answers = ArrayList<Triple<String, Long, HandleResult>>()
        val replays = ArrayList<HeldCall>()

        /** Calls run again on a phone the owner unlocked, outside any session. */
        val reruns = ArrayList<HeldCall>()
        val wanted = ArrayList<() -> Boolean>()
        val frames = ArrayList<String>()
        var socketUp = true

        override fun answer(id: String, generation: Long, result: HandleResult): Boolean {
            log += "answer:$id"
            if (socketUp) answers += Triple(id, generation, result)
            return socketUp
        }

        override fun replay(call: HeldCall, wanted: () -> Boolean) {
            log += "replay:${call.id}"
            replays += call
            this.wanted += wanted
        }

        override fun rerun(call: HeldCall) {
            log += "rerun:${call.id}"
            reruns += call
        }

        override fun sendFrame(json: String): Boolean {
            log += "frame"
            if (socketUp) frames += json
            return socketUp
        }
    }

    private inner class FakeLedger(private val inner: Ledger) : Ledger {
        var oweWorks = true

        override fun owe(owed: Owed): Boolean {
            log += "owe"
            return oweWorks && inner.owe(owed)
        }

        override fun owed(): Owed? = inner.owed()

        override fun settle(): Boolean {
            log += "settle"
            onSettle()
            return inner.settle()
        }

        override fun keep(end: SessionEnd): Boolean {
            log += "keep"
            return inner.keep(end)
        }

        override fun kept(): SessionEnd? = inner.kept()

        override fun release(): Boolean {
            log += "release"
            return inner.release()
        }
    }

    private companion object {
        const val AGENT = "0123456789abcdef0123456789abcdef"
        const val OTHER = "fedcba9876543210fedcba9876543210"
        const val RUN = "run-1"
        const val GEN = 7L
        const val WALL = 1_800_000_000_000L
    }
}
