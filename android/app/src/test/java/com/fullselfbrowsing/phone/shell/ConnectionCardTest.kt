package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Settings home's connection card (13-07; D-13, D-15, D-30, D-38): its state follows the header's, its TalkBack name
 * joins what it draws, only a drop that waits and a missing pairing have a button, and the fast ping is held only while
 * the activity is started. TestWords supplies the English.
 */
class ConnectionCardTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    /** All 16 combinations: the card's state and [overviewStatus]'s word, with Paused off, always agree. */
    @Test fun everyStateIsMappedAsTheHeaderIs() {
        val word = mapOf(
            CardState.Bound to "Bound",
            CardState.Reconnecting to "Reconnecting",
            CardState.Disconnected to "Disconnected",
            CardState.NotPaired to "Not paired",
            CardState.FsbOff to "FSB off",
        )
        val seen = HashSet<CardState>()
        for (bound in listOf(false, true)) for (reconnecting in listOf(false, true))
            for (waiting in listOf(false, true)) for (pairedButOff in listOf(false, true)) {
                val card = connectionCard(bound, reconnecting, waiting, pairedButOff)
                val header = overviewStatus(bound, reconnecting, paused = false, pairedButOff = pairedButOff, waiting = waiting)
                val at = "bound=$bound reconnecting=$reconnecting waiting=$waiting pairedButOff=$pairedButOff"
                assertEquals(at, header, word.getValue(card))
                seen += card
            }
        assertEquals("every form is reached", CardState.entries.toSet(), seen)
        // The rules written out, so a change to both functions at once still fails.
        assertEquals(CardState.FsbOff, connectionCard(bound = false, reconnecting = true, waiting = true, pairedButOff = true))
        assertEquals(CardState.NotPaired, connectionCard(bound = false, reconnecting = true, waiting = true, pairedButOff = false))
        assertEquals(CardState.Disconnected, connectionCard(bound = true, reconnecting = true, waiting = true, pairedButOff = true))
        assertEquals(CardState.Reconnecting, connectionCard(bound = true, reconnecting = true, waiting = false, pairedButOff = false))
        assertEquals(CardState.Bound, connectionCard(bound = true, reconnecting = false, waiting = true, pairedButOff = true))
        // Paused is bound: the header says Paused, the card stays Bound.
        assertEquals("Paused", overviewStatus(bound = true, reconnecting = false, paused = true))
        assertEquals(CardState.Bound, connectionCard(bound = true, reconnecting = false, waiting = false, pairedButOff = false))
    }

    /** One name from the visible lines (UD-3), with the ms only while bound and answered (UD-2). */
    @Test fun theLabelJoinsTheVisibleLines() {
        val wifi = "wss://192.168.1.24:7227"
        assertEquals("Nearby terminal, 24 ms, 192.168.1.24:7227 · Wi-Fi", cardLabel(CardState.Bound, wifi, 24L))
        assertEquals("Nearby terminal, 192.168.1.24:7227 · Wi-Fi", cardLabel(CardState.Bound, wifi, null))
        assertEquals("Nearby terminal, No answer yet, 127.0.0.1:7225 · USB cable", cardLabel(CardState.Reconnecting, null, null))
        // A round trip left from before the drop is never read while reconnecting or disconnected.
        assertEquals("Nearby terminal, No answer yet, 127.0.0.1:7225 · USB cable", cardLabel(CardState.Reconnecting, null, 40L))
        assertEquals("Nearby terminal, 192.168.1.24:7227 · Wi-Fi", cardLabel(CardState.Disconnected, wifi, 40L))
        assertEquals("No terminal, No pairing is stored on this phone.", cardLabel(CardState.NotPaired, null, null))
        // FSB off: the stored facts, no ms (D-38).
        assertEquals("Nearby terminal, 192.168.1.24:7227 · Wi-Fi", cardLabel(CardState.FsbOff, wifi, 24L))
        // The lines in order, as drawn.
        assertEquals(listOf("Nearby terminal", "24 ms", "127.0.0.1:7225 · USB cable"), cardLines(CardState.Bound, null, 24L))
        assertNull(cardRight(CardState.Disconnected, 24L))
    }

    @Test fun onlyDisconnectedAndNotPairedHaveAButton() {
        assertEquals(CardButton.Reconnect, CardState.Disconnected.button())
        assertEquals(CardButton.Pair, CardState.NotPaired.button())
        for (state in listOf(CardState.Bound, CardState.Reconnecting, CardState.FsbOff)) assertNull(state.toString(), state.button())
        assertFalse(CardState.NotPaired.pressable())
        for (state in CardState.entries - CardState.NotPaired) assertTrue(state.toString(), state.pressable())
    }

    @Test fun theTraceFollowsTheState() {
        assertEquals(TraceState.Bound, CardState.Bound.trace())
        assertEquals(TraceState.Reconnecting, CardState.Reconnecting.trace())
        assertEquals(TraceState.Disconnected, CardState.Disconnected.trace())
        assertEquals(TraceState.Still, CardState.NotPaired.trace())
        assertEquals(TraceState.Still, CardState.FsbOff.trace())
    }

    /** D-15: the 2 s ping is held only while the activity is started, never by a plain DisposableEffect. */
    @Test fun watchingIsHeldOnlyWhileStarted() {
        val source = repoFile("$shell/ConnectionCard.kt")
        val watch = block(source, "internal fun WatchRoundTrip()")
        assertTrue(watch, watch.contains("PhoneAccessibilityService.activeState.collectAsState().value ?: return"))
        assertTrue(watch, watch.contains("LifecycleStartEffect("))
        assertTrue(watch, watch.contains("watchRoundTrip()"))
        assertTrue(watch, watch.contains("onStopOrDispose { hold.close() }"))
        // The hold is taken inside the effect, so it is never taken while stopped.
        assertTrue(watch, watch.indexOf("LifecycleStartEffect(") < watch.indexOf("watchRoundTrip()"))
        assertFalse("ConnectionCard.kt's code has a DisposableEffect", code(source).contains("DisposableEffect("))
        assertTrue(source.contains("import androidx.lifecycle.compose.LifecycleStartEffect"))
    }

    /** [source] without its comments, so a KDoc that names what it avoids does not count. */
    private fun code(source: String): String =
        source.replace(Regex("/\\*.*?\\*/", RegexOption.DOT_MATCHES_ALL), "").replace(Regex("//[^\n]*"), "")

    /** The body of the function whose header is [header], from its first `{` to the brace that closes it. */
    private fun block(source: String, header: String): String {
        val at = source.indexOf(header)
        assertTrue("no $header", at >= 0)
        val open = source.indexOf('{', at)
        var depth = 0
        var end = open
        while (end < source.length) {
            if (source[end] == '{') depth++
            if (source[end] == '}' && --depth == 0) break
            end++
        }
        return source.substring(open, end + 1)
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
