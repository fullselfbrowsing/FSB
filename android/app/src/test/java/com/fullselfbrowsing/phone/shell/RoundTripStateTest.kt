package com.fullselfbrowsing.phone.shell

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The round trip the Settings card and trace read (D-15): what HandsetState keeps of it, and how the service feeds it
 * and switches the ping interval for the screens that watch it.
 */
class RoundTripStateTest {
    // HandsetState is one object for the process, so the two flows are put back as they were found.
    private val roundTrip = HandsetState.roundTrip.value
    private val answers = HandsetState.answers.value

    @After fun restore() {
        HandsetState.roundTrip.value = roundTrip
        HandsetState.answers.value = answers
    }

    @Test fun anAnswerSetsTheRoundTripAndKeepsTheLastEight() {
        HandsetState.answered(null, 0L)
        for (i in 1..10) HandsetState.answered(10L * i, 1_000L * i)
        assertEquals(100L, HandsetState.roundTrip.value)
        // Each beat of the trace is drawn from its own ping, so the time and the ms stay together.
        assertEquals((3..10).map { Answer(at = 1_000L * it, ms = 10L * it) }, HandsetState.answers.value)
    }

    @Test fun aResetClearsBoth() {
        HandsetState.answered(24L, 5_000L)
        HandsetState.answered(null, 0L)
        assertNull(HandsetState.roundTrip.value)
        assertTrue(HandsetState.answers.value.isEmpty())
    }

    @Test fun theServiceTellsOnlyHandsetState() {
        val service = repoFile(SERVICE)
        val found = blocks(service, "onRoundTrip = {")
        assertEquals(1, found.size)
        val block = service.substring(found.single())
        assertTrue(block, block.contains("HandsetState.answered("))
        for (other in listOf("debugLog", "telemetry", "badge", "refreshNotification")) {
            assertFalse("$other in $block", block.contains(other))
        }
    }

    @Test fun watchingSwitchesTheIntervalAtTheEdges() {
        val service = repoFile(SERVICE)
        val signature = "internal fun watchRoundTrip(): AutoCloseable {"
        assertEquals(1, service.split(signature).size - 1)
        val body = service.substring(blocks(service, signature).single())
        assertTrue(body, body.contains("pingEvery(BridgeClient.FAST_PING_MS)"))
        assertTrue(body, body.contains("pingEvery(BridgeClient.PING_MS)"))
        // The close is idempotent: a second close does not count down again.
        assertTrue(body, body.contains("AtomicBoolean"))
        // The count is the service's own AtomicInteger, declared beside it.
        val counter = Regex("""private val (\w+) = (?:java\.util\.concurrent\.atomic\.)?AtomicInteger\(\)""").find(service)
        assertTrue("no AtomicInteger counter", counter != null)
        assertTrue(body, body.contains("${counter!!.groupValues[1]}.incrementAndGet() == 1"))
        assertTrue(body, body.contains("${counter.groupValues[1]}.decrementAndGet() == 0"))
    }

    @Test fun theNewStateSitsAfterDismiss() {
        // D-01: the new members land after dismiss only, so Phase 12's edits above it merge cleanly.
        val state = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt")
        val dismiss = state.indexOf("fun dismiss(")
        assertTrue(dismiss >= 0)
        assertTrue(dismiss < state.indexOf("val roundTrip"))
        assertTrue(dismiss < state.indexOf("val answers"))
        assertTrue(dismiss < state.indexOf("fun answered("))
    }

    /** The ranges of each brace block that [opener], ending in its own `{`, opens. */
    private fun blocks(source: String, opener: String): List<IntRange> {
        val found = ArrayList<IntRange>()
        var from = 0
        while (true) {
            val at = source.indexOf(opener, from)
            if (at < 0) break
            val open = at + opener.length - 1
            var depth = 0
            var end = open
            while (end < source.length) {
                if (source[end] == '{') depth++
                if (source[end] == '}' && --depth == 0) break
                end++
            }
            found += open..end
            from = open + 1
        }
        return found
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }

    private companion object {
        const val SERVICE = "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt"
    }
}
