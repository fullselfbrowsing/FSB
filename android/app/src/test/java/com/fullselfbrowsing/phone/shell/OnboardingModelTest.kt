package com.fullselfbrowsing.phone.shell

import androidx.compose.ui.graphics.ImageBitmap
import com.fullselfbrowsing.phone.bridge.ParsedQr
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.lang.reflect.Proxy

/**
 * The onboarding's ViewModel (plan 12-05, Pattern 10): the code Pair read lives only here, goes through the pairing
 * payload's checks, and is dropped by forget and reset; Allow's request keeps the pairing review's order and records the
 * binding version before it is sent; the camera's answer applies once.
 */
class OnboardingModelTest {
    // HandsetState is one object for the process, so each flow a test touches is put back as it was.
    private val pairFailed = HandsetState.pairFailed.value
    private val pairRefused = HandsetState.pairRefused.value
    private val bindingVersion = HandsetState.bindingVersion.value

    @After fun restore() {
        HandsetState.pairFailed.value = pairFailed
        HandsetState.pairRefused.value = pairRefused
        HandsetState.bindingVersion.value = bindingVersion
    }

    /** A pairing code as the terminal's QR carries it: over the cable unless [purpose] says otherwise. */
    private fun code(dial: String = "ws://127.0.0.1:7225", purpose: String = "fsb-device-pair", exp: Long = 2_000L) =
        """{"v":1,"purpose":"$purpose","token":"abc","exp":$exp,"dial":"$dial"}"""

    /** A frame that is never drawn: the model only holds it, and Compose's state compares it as an object. */
    private fun frame(): ImageBitmap =
        Proxy.newProxyInstance(javaClass.classLoader, arrayOf(ImageBitmap::class.java)) { proxy, method, args ->
            when (method.name) {
                "equals" -> proxy === args?.getOrNull(0)
                "hashCode" -> System.identityHashCode(proxy)
                "toString" -> "frame"
                else -> null
            }
        } as ImageBitmap

    @Test fun readKeepsAValidCodeAndClearsPairFailed() {
        HandsetState.pairFailed.value = true
        HandsetState.pairRefused.value = true
        val model = OnboardingModel()
        assertTrue(model.read(code(), now = 1_000L))
        val qr = model.scanned
        assertNotNull(qr)
        assertEquals("abc", qr!!.token)
        assertEquals("fsb-device-pair", qr.purpose)
        assertEquals("ws://127.0.0.1:7225", qr.dial)
        assertEquals(2_000L, qr.exp)
        assertFalse(HandsetState.pairFailed.value)
        // A new code is not the last one the computer refused (review IN-54), and forgetting it drops that too.
        assertFalse(HandsetState.pairRefused.value)
        HandsetState.pairRefused.value = true
        model.forget()
        assertFalse(HandsetState.pairRefused.value)
    }

    @Test fun readRefusesExpiredForeignAndGarbage() {
        val refused = listOf(
            // Read after its expiry.
            code() to 3_000L,
            // A cable code that dials an address on the network.
            code(dial = "ws://10.0.0.5:7225") to 1_000L,
            "not json" to 1_000L,
        )
        for ((raw, now) in refused) {
            HandsetState.pairFailed.value = true
            val model = OnboardingModel()
            assertFalse(raw, model.read(raw, now))
            assertNull(raw, model.scanned)
            // Only a code that passes forgets the last Wi-Fi failure.
            assertTrue(raw, HandsetState.pairFailed.value)
        }
        // A refused code leaves the one already kept as it was.
        val model = OnboardingModel()
        assertTrue(model.read(code(), 1_000L))
        assertFalse(model.read("not json", 1_000L))
        assertFalse(model.read(code(), 3_000L))
        assertEquals("abc", model.scanned?.token)
    }

    @Test fun allowExpiredNeverCallsTheService() {
        val model = OnboardingModel()
        var calls = 0
        val begin: (ParsedQr) -> Boolean = { calls++; true }
        val savePending: (ParsedQr) -> Boolean = { calls++; true }
        // Nothing read yet.
        assertEquals(PairState.Expired, model.allow(1_000L, begin, savePending))
        assertEquals(PairState.Expired, model.allow(1_000L, null, savePending))
        // A code that ran out between the read and Allow.
        assertTrue(model.read(code(), 1_000L))
        assertEquals(PairState.Expired, model.allow(2_001L, begin, savePending))
        assertEquals(PairState.Expired, model.allow(2_001L, null, savePending))
        assertEquals(0, calls)
        // Nothing was sent, so no binding counts as this pairing's.
        assertFalse(model.paired(true, HandsetState.bindingVersion.value + 1))
    }

    @Test fun allowWithoutServiceSavesThePendingPair() {
        val model = OnboardingModel()
        assertTrue(model.read(code(), 1_000L))
        val saved = mutableListOf<ParsedQr>()
        // The expiry itself is still in time, as PairingPayload reads it.
        assertEquals(PairState.Busy, model.allow(2_000L, null) { saved += it; true })
        assertEquals(1, saved.size)
        assertSame(model.scanned, saved.single())
        assertEquals("abc", saved.single().token)
        assertEquals("ws://127.0.0.1:7225", saved.single().dial)
    }

    @Test fun aCodeThatCannotBeSavedLeavesAllowToBeTappedAgain() {
        // Review IN-57: a full or read-only disk. Nothing was sent, so Allow stays Idle and no binding is this pairing's.
        HandsetState.bindingVersion.value = 5L
        val model = OnboardingModel()
        assertTrue(model.read(code(), 1_000L))
        assertEquals(PairState.Idle, model.allow(1_500L, null) { false })
        assertFalse(model.paired(true, 6L))
        // The code stays, so the next tap can still keep it and send it.
        assertNotNull(model.scanned)
        assertEquals(PairState.Busy, model.allow(1_600L, null) { true })
        assertTrue(model.paired(true, 6L))
        // Leaving after a save that failed has nothing to withdraw.
        val failed = OnboardingModel()
        assertTrue(failed.read(code(), 1_000L))
        assertEquals(PairState.Idle, failed.allow(1_500L, null) { false })
        val withdrawn = mutableListOf<Long>()
        failed.withdraw { withdrawn += it }
        assertTrue(withdrawn.isEmpty())
    }

    @Test fun allowRecordsTheVersionBeforeBeginning() {
        HandsetState.bindingVersion.value = 5L
        val model = OnboardingModel()
        assertTrue(model.read(code(), 1_000L))
        // Before anything is sent, a bound phone is not this pairing's.
        assertFalse(model.paired(true, 6L))
        var seen = -1L
        val result = model.allow(1_500L, begin = { qr ->
            assertEquals("abc", qr.token)
            seen = HandsetState.bindingVersion.value
            // The service binds before it answers.
            HandsetState.bindingVersion.value = 6L
            true
        }, savePending = { fail("the service is running"); false })
        assertEquals(PairState.Busy, result)
        assertEquals(5L, seen)
        assertTrue(model.paired(true, 6L))
        // The version as it was sent, and a version that moved on an Unpair, are not a binding.
        assertFalse(model.paired(true, 5L))
        assertFalse(model.paired(false, 6L))
    }

    @Test fun usedTokenShowsExpired() {
        val model = OnboardingModel()
        assertTrue(model.read(code(), 1_000L))
        var saved = 0
        assertEquals(PairState.Expired, model.allow(1_500L, begin = { false }, savePending = { saved++; true }))
        assertEquals(0, saved)
    }

    @Test fun dontPairWithdrawsThePairingAndForgetAndResetDropTheCode() {
        HandsetState.bindingVersion.value = 5L
        val model = OnboardingModel()
        assertTrue(model.read(code(), 1_000L))
        model.freeze(frame())
        assertNotNull(model.frozen)
        assertEquals(PairState.Busy, model.allow(1_500L, begin = { true }, savePending = { true }))
        HandsetState.pairFailed.value = true
        // Don't pair, or any other way back to Pair while it is in flight, withdraws the pairing sent at version 5,
        // once, and drops the code with it (review CR-51, D-24).
        val withdrawn = mutableListOf<Long>()
        model.withdraw { withdrawn += it }
        assertEquals(listOf(5L), withdrawn)
        assertNull(model.scanned)
        assertNull(model.frozen)
        assertFalse(HandsetState.pairFailed.value)
        // The pairing sent with the code is forgotten with it, so nothing is left to withdraw.
        assertFalse(model.paired(true, 6L))
        model.withdraw { withdrawn += it }
        assertEquals(listOf(5L), withdrawn)
        // Allow has nothing to send now.
        assertEquals(PairState.Expired, model.allow(1_500L, begin = { fail("no code"); true }, savePending = { fail("no code"); false }))

        // Leaving with nothing in flight, as Scan a fresh code does, forgets the code alone.
        assertTrue(model.read(code(), 1_000L))
        model.freeze(frame())
        HandsetState.pairFailed.value = true
        model.forget()
        assertNull(model.scanned)
        assertNull(model.frozen)
        assertFalse(HandsetState.pairFailed.value)

        assertTrue(model.read(code(), 1_000L))
        model.freeze(frame())
        model.cameraAnswered(granted = false, forGood = true)
        model.flow = Onboarding(step = ObStep.Pair, on = true, scan = ScanState.Found)
        HandsetState.pairFailed.value = true
        model.reset()
        assertNull(model.scanned)
        assertNull(model.frozen)
        assertNull(model.cameraAnswer)
        assertNull(model.flow)
        assertFalse(HandsetState.pairFailed.value)
    }

    @Test fun cameraAnswerAppliesOnce() {
        val model = OnboardingModel()
        assertNull(model.takeCameraAnswer())
        model.cameraAnswered(granted = false, forGood = true)
        val answer = model.takeCameraAnswer()
        assertNotNull(answer)
        assertFalse(answer!!.granted)
        assertTrue(answer.forGood)
        assertNull(model.cameraAnswer)
        assertNull(model.takeCameraAnswer())
        // A later answer replaces nothing and is taken in its turn.
        model.cameraAnswered(granted = true, forGood = false)
        assertTrue(model.takeCameraAnswer()!!.granted)
        assertNull(model.takeCameraAnswer())
    }

    @Test fun theFrameIsHeldAndLetGo() {
        val model = OnboardingModel()
        assertNull(model.frozen)
        val frame = frame()
        model.freeze(frame)
        assertSame(frame, model.frozen)
        model.releaseFrame()
        assertNull(model.frozen)
        // Freezing nothing, as a camera with no picture yet gives, holds nothing.
        model.freeze(frame)
        model.freeze(null)
        assertNull(model.frozen)
    }
}
