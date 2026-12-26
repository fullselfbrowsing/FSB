package com.fullselfbrowsing.phone.shell

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The stage's one way from Allow back to Pair (review CR-51 and X-01, D-24), driven through a real host and model: the
 * hook runs inside [OnboardingHost.update] before the step changes, so it reads Allow's pairing as it stood.
 */
class OnboardingLeaveTest {
    // HandsetState is one object for the process, so each flow a test touches is put back as it was.
    private val bindingVersion = HandsetState.bindingVersion.value
    private val pairFailed = HandsetState.pairFailed.value
    private val pairRefused = HandsetState.pairRefused.value

    @After fun restore() {
        HandsetState.bindingVersion.value = bindingVersion
        HandsetState.pairFailed.value = pairFailed
        HandsetState.pairRefused.value = pairRefused
    }

    /** A cable code as the terminal's QR carries it, read at 1 s and good until 2 s. */
    private val code = """{"v":1,"purpose":"fsb-device-pair","token":"abc","exp":2000,"dial":"ws://127.0.0.1:7225"}"""

    /** Allow with its code read, as Pair leaves it. */
    private val allow = Onboarding(step = ObStep.Allow, on = true, scan = ScanState.Found)

    /** Allow's pairing in each state it can be left in once Allow pairing sent the code. */
    private val sentStates = mapOf(
        "pairing" to allow.pairing(PairState.Busy),
        "expired while pairing" to allow.pairing(PairState.Busy).expire(),
        "refused by the computer" to allow.pairing(PairState.Busy).answered(paired = false, refused = true, failed = false),
        "lost" to allow.pairing(PairState.Busy).answered(paired = false, refused = false, failed = true),
        "paired" to allow.pairing(PairState.Busy).answered(paired = true, refused = false, failed = false),
    )

    /**
     * A model whose code Allow sent at binding version 5, and a host at [flow] watched by the stage's hook, which records
     * each version it withdraws in [withdrawn].
     */
    private fun sent(flow: Onboarding, withdrawn: MutableList<Long>): Pair<OnboardingHost, OnboardingModel> {
        HandsetState.bindingVersion.value = 5L
        val model = OnboardingModel()
        assertTrue(model.read(code, now = 1_000L))
        assertEquals(PairState.Busy, model.allow(1_500L, begin = { true }, savePending = { true }))
        val host = OnboardingHost(flow, reduced = true)
        host.leaving += leavingAllow(host, model) { withdrawn += it }
        return host to model
    }

    @Test fun leavingAllowForPairWithdrawsEveryPairingSentThatIsNotDone() {
        assertEquals(PairState.Busy, sentStates.getValue("pairing").pair)
        assertEquals(PairState.Expired, sentStates.getValue("expired while pairing").pair)
        assertEquals(PairState.Expired, sentStates.getValue("refused by the computer").pair)
        assertEquals(PairState.Lost, sentStates.getValue("lost").pair)
        assertEquals(PairState.Done, sentStates.getValue("paired").pair)
        // Don't pair, Scan a fresh code, system Back, a swipe and Up are back(); the rail's Pair tick is go(Pair).
        val routes = mapOf<String, (OnboardingHost) -> Unit>("back" to { it.back() }, "rail" to { it.go(ObStep.Pair) })
        for ((state, flow) in sentStates) for ((route, leave) in routes) {
            val what = "$state, $route"
            val withdrawn = mutableListOf<Long>()
            val (host, model) = sent(flow, withdrawn)
            leave(host)
            assertEquals(what, ObStep.Pair, host.flow.step)
            // Every way off a pairing that is not done withdraws it, once: in flight, a code that ran out while it was, a
            // code the computer refused and a computer not found alike, since a binding could still land after each
            // (review X-01). A paired Allow is a pairing the person completed, so its code is only forgotten.
            assertEquals(what, if (state == "paired") emptyList() else listOf(5L), withdrawn)
            // Either way the code and the memory of what was sent are gone, so on Allow as it was, nothing is left to
            // withdraw again.
            assertNull(what, model.scanned)
            assertFalse(what, model.paired(true, 6L))
            host.update { flow }
            host.back()
            assertEquals(what, if (state == "paired") emptyList() else listOf(5L), withdrawn)
        }
    }

    @Test fun aCodeReadAgainAfterOneSentRanOutStillWithdrawsTheOneSent() {
        // Busy, the code runs out, and the rail goes around Allow to Pair, where a new code is read: the pairing starts
        // over at Idle while the one sent can still land. Leaving Allow for Pair withdraws that one too (review X-01).
        val withdrawn = mutableListOf<Long>()
        val ranOut = sentStates.getValue("expired while pairing").go(ObStep.Access).go(ObStep.Pair)
        val (host, model) = sent(ranOut, withdrawn)
        assertTrue(model.read(code, now = 1_100L))
        host.update { it.scanned(ScanState.Live).found() }
        host.next()
        assertEquals(ObStep.Allow, host.flow.step)
        assertEquals(PairState.Idle, host.flow.pair)
        host.back()
        assertEquals(listOf(5L), withdrawn)
    }

    @Test fun onlyTheWayToPairWithdrawsAndNothingSentIsNothingToWithdraw() {
        // Leaving Allow any other way keeps the pairing, which shows the truth when it lands, and so does Skip (D-24).
        for (flow in sentStates.values) {
            val withdrawn = mutableListOf<Long>()
            val (host, model) = sent(flow, withdrawn)
            host.go(ObStep.Access)
            assertTrue(withdrawn.isEmpty())
            assertNotNull(model.scanned)
            host.update { it.skip() }
            assertTrue(withdrawn.isEmpty())
            assertNotNull(model.scanned)
        }
        // A code read and never sent: Don't pair only forgets it.
        val model = OnboardingModel()
        assertTrue(model.read(code, now = 1_000L))
        val host = OnboardingHost(allow, reduced = true)
        val withdrawn = mutableListOf<Long>()
        host.leaving += leavingAllow(host, model) { withdrawn += it }
        host.back()
        assertEquals(ObStep.Pair, host.flow.step)
        assertTrue(withdrawn.isEmpty())
        assertNull(model.scanned)
    }
}
