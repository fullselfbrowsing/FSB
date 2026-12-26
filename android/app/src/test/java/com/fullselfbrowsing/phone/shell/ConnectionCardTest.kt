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
        // Quick task 261225-x79: away from its terminal the phone still dials, so the card stays Reconnecting under "Away".
        assertEquals("Away", overviewStatus(bound = true, reconnecting = true, paused = false, away = true))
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

    /**
     * Review IN-02: until the host has read the binding's record, a null dial is "not read yet", not the cable. Line 2
     * is empty, on screen and in the TalkBack name, instead of the loopback address and "USB cable".
     */
    @Test fun lineTwoWaitsForTheRecord() {
        val wifi = "wss://192.168.1.24:7227"
        for (state in listOf(CardState.Bound, CardState.Reconnecting, CardState.Disconnected, CardState.FsbOff)) {
            assertEquals("$state", "", cardLine2(state, null, read = false))
            assertTrue("$state", cardLine2Text(state, null, read = false).let { it.text.isEmpty() && it.spanStyles.isEmpty() })
            for (line in cardLines(state, null, 24L, read = false)) {
                assertFalse("$state: $line", line.contains("127.0.0.1") || line.contains("USB cable") || line.isEmpty())
            }
        }
        assertEquals("Nearby terminal, 24 ms", cardLabel(CardState.Bound, null, 24L, read = false))
        assertEquals("Nearby terminal, No answer yet", cardLabel(CardState.Reconnecting, null, null, read = false))
        assertEquals("Nearby terminal", cardLabel(CardState.FsbOff, null, null, read = false))
        // Not paired says so whatever the read: there is no address to wait for.
        assertEquals("No terminal, No pairing is stored on this phone.", cardLabel(CardState.NotPaired, null, null, read = false))
        // Once read, the stored dial, and a null one is the cable's.
        assertEquals("Nearby terminal, 24 ms, 192.168.1.24:7227 · Wi-Fi", cardLabel(CardState.Bound, wifi, 24L, read = true))
        assertEquals("127.0.0.1:7225 · USB cable", cardLine2(CardState.Bound, null, read = true))
        // The host passes whether its read has landed.
        val host = repoFile("$shell/SettingsHost.kt")
        assertTrue(host.contains("SettingsTab(status, scroll, card, stored?.first, stored != null, roundTrip, answers, ::open, scan)"))
        assertTrue(repoFile("$shell/SettingsTab.kt").contains("ConnectionCard(card, dial, dialRead, roundTrip, answers,"))
        val card = repoFile("$shell/ConnectionCard.kt")
        assertTrue(card.contains("val label = cardLabel(state, dial, roundTrip, dialRead)"))
        assertTrue(card.contains("Text(cardLine2Text(state, dial, dialRead),"))
    }

    @Test fun onlyDisconnectedAndNotPairedHaveAButton() {
        assertEquals(CardButton.Reconnect, CardState.Disconnected.button())
        assertEquals(CardButton.Pair, CardState.NotPaired.button())
        for (state in listOf(CardState.Bound, CardState.Reconnecting, CardState.FsbOff)) assertNull(state.toString(), state.button())
        assertFalse(CardState.NotPaired.pressable())
        for (state in CardState.entries - CardState.NotPaired) assertTrue(state.toString(), state.pressable())
    }

    /** The owner's rule (quick task 261223-ryv): paired and not connected, for any reason, is the flat line. */
    @Test fun theTraceFollowsTheState() {
        assertEquals(TraceState.Bound, CardState.Bound.trace())
        for (state in listOf(CardState.Reconnecting, CardState.Disconnected, CardState.FsbOff)) {
            assertEquals("$state", TraceState.Lost, state.trace())
        }
        assertEquals(TraceState.Still, CardState.NotPaired.trace())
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

    /**
     * Pitfall 8: the button is drawn beside the link in the card's box, not inside the link's clickable, so TalkBack
     * reaches it as its own button. The card is drawn from the parts, with no Material card, button or ripple.
     */
    @Test fun theButtonIsNotInsideTheLink() {
        val source = repoFile("$shell/ConnectionCard.kt")
        val link = block(source, "private fun CardLink(")
        assertTrue(link, link.contains(".clickable(source, indication = null, role = Role.Button, onClick = open)"))
        assertTrue(link, link.contains("ConnectionTrace(state.trace()"))
        for (word in listOf("OverviewCopy.RECONNECT", "OverviewCopy.PAIR", "CardAction(", "label()", "reconnect", "pair")) {
            assertFalse("the link holds $word", link.contains(word))
        }
        for (word in listOf("OverviewCopy.RECONNECT", "OverviewCopy.PAIR")) assertTrue(word, source.contains(word))
        // The card's box holds the link first and the button after it, so the button is read after the card.
        val card = block(source, "internal fun ConnectionCard(state: CardState")
        val box = block(card, "Box(Modifier.fillMaxWidth())")
        assertTrue(box, box.indexOf("CardLink(") in 0 until box.indexOf("CardAction(button, reconnect)"))
        assertTrue(box, box.contains("CardAction(button, pair)"))
        // The button: its own clickable, placed at the card's bottom end with a 48 touch area around its drawing.
        val action = block(source, "private fun BoxScope.CardAction(")
        for (expression in listOf("Alignment.BottomEnd", ".height(BUTTON_TOUCH)", "role = Role.Button", ".pressedWash(source, BUTTON_SHAPE)",
            ".settingsFocusRing(source, BUTTON_SHAPE)", "button.label()")) {
            assertTrue(expression, action.contains(expression))
        }
        for (expression in listOf("clearAndSetSemantics", "contentDescription = label", "\"tnum\"", "R.drawable.ic_st_pulse",
            "R.drawable.ic_st_rotate", "ConnectionTrace(state.trace()", "SettingsCard {", "leftToRight(SettingsCopy.address(dial))")) {
            assertTrue(expression, source.contains(expression))
        }
        // The ms is not a live region: TalkBack does not announce each answer.
        assertFalse(code(source).contains("liveRegion"))
        // Material gives behaviour only: Text and Icon, no indication but the wash.
        val material = Regex("import androidx\\.compose\\.material3\\.(\\w+)").findAll(source).map { it.groupValues[1] }.toSet()
        assertEquals(setOf("Text", "Icon"), material)
        for (word in listOf("ripple(", "LocalIndication", "material3.Button", "material3.Card")) assertFalse(word, source.contains(word))
        var at = source.indexOf(".clickable(")
        while (at >= 0) {
            assertTrue("a clickable has an indication", source.substring(at, source.indexOf('\n', at)).contains("indication = null"))
            at = source.indexOf(".clickable(", at + 1)
        }
    }

    /** Line 2's address is set in monospace and kept left to right; the arrow turns once per 1.1 s and stands still when calm. */
    @Test fun theAddressIsMonoAndTheArrowTurns() {
        val wifi = "wss://192.168.1.24:7227"
        val line = cardLine2Text(CardState.Bound, wifi)
        assertEquals("192.168.1.24:7227 · Wi-Fi", line.text)
        val run = line.spanStyles.single()
        assertEquals("192.168.1.24:7227", line.text.substring(run.start, run.end))
        assertEquals(androidx.compose.ui.text.font.FontFamily.Monospace, run.item.fontFamily)
        assertEquals((-.09f), run.item.letterSpacing.value, 1e-6f)
        assertEquals("127.0.0.1:7225", cardLine2Text(CardState.FsbOff, null).let { it.text.substring(it.spanStyles.single().start, it.spanStyles.single().end) })
        assertTrue(cardLine2Text(CardState.NotPaired, wifi).spanStyles.isEmpty())
        // In Hebrew the run is the isolated address, so its digits and colons keep their order.
        Words.with(FolderWords("values-iw")) {
            val hebrew = cardLine2Text(CardState.Disconnected, wifi)
            val span = hebrew.spanStyles.single()
            assertEquals("\u2066192.168.1.24:7227\u2069", hebrew.text.substring(span.start, span.end))
        }
        assertEquals("Reconnect", CardButton.Reconnect.label())
        assertEquals("Pair", CardButton.Pair.label())
        assertEquals(0f, turnAngle(0L, calm = false), 0f)
        assertEquals(180f, turnAngle(550L, calm = false), 1e-3f)
        assertEquals(0f, turnAngle(1_100L, calm = false), 0f)
        assertEquals(90f, turnAngle(1_100L * 7 + 275L, calm = false), 1e-3f)
        assertEquals(0f, turnAngle(550L, calm = true), 0f)
    }

    /** The words of one language folder, read as the app would in that language. */
    private class FolderWords(folder: String) : WordSource {
        private val file = StringsFile.read(folder)

        override fun text(id: Int): String = file.text.getValue(name(com.fullselfbrowsing.phone.R.string::class.java, id))

        override fun count(id: Int, n: Int): String =
            file.plurals.getValue(name(com.fullselfbrowsing.phone.R.plurals::class.java, id)).getValue("other")

        private fun name(type: Class<*>, id: Int): String = type.fields.first { it.getInt(null) == id }.name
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
