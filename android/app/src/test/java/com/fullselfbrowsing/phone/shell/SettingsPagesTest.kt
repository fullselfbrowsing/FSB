package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Nearby terminal, Appearance and Language (13-08; D-17, D-18, D-19, D-28, D-30, D-38): the facts each state shows, no
 * secret read, Unpair only through its confirm and as it always ran, every choice saved on tap through the writes, the
 * language read again after each choice, and the pill pictures as the design draws them. TestWords supplies the English.
 */
class SettingsPagesTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val file = "$shell/SettingsPages.kt"

    /** D-17 and D-38: the rows of each form, and the page closing itself once no binding is left. */
    @Test fun theFactsFollowTheState() {
        val watched = listOf(Fact.RoundTrip, Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires)
        assertEquals(watched, terminalFacts(CardState.Bound))
        assertEquals(watched, terminalFacts(CardState.Reconnecting))
        // Disconnected: no Round trip, and Reconnect last (`SettingsTerminalLost.html`).
        assertEquals(listOf(Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires, Fact.Reconnect),
            terminalFacts(CardState.Disconnected))
        // FSB off: no Round trip and no Reconnect (`SettingsUnpairOff.html`).
        assertEquals(listOf(Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires), terminalFacts(CardState.FsbOff))
        assertEquals(emptyList<Fact>(), terminalFacts(CardState.NotPaired))
        // Round trip only while there is a connection to time, and Reconnect only while a drop waits for the owner.
        for (state in CardState.entries) {
            assertEquals("$state", state == CardState.Bound || state == CardState.Reconnecting, Fact.RoundTrip in terminalFacts(state))
            assertEquals("$state", state == CardState.Disconnected, Fact.Reconnect in terminalFacts(state))
        }
        // Round trip reads as the home card's right side: empty before the first answer (UD-2), "No answer yet" while
        // reconnecting.
        assertNull(cardRight(CardState.Bound, null))
        assertEquals("24 ms", cardRight(CardState.Bound, 24L))
        assertEquals(SettingsCopy.NO_ANSWER, cardRight(CardState.Reconnecting, 24L))

        val source = repoFile(file)
        val page = body(source, "internal fun TerminalPage(")
        assertTrue(page.contains("SettingsPage(status, SettingsCopy.NEARBY_TERMINAL, back, scroll) {"))
        assertTrue(page.contains("LaunchedEffect(state) { if (state == CardState.NotPaired) back() }"))
        assertTrue(page.contains("val facts = terminalFacts(state)"))
        assertTrue(page.contains("val roundTrip by HandsetState.roundTrip.collectAsState()"))
        assertTrue(body(source, "private fun RoundTrip(").contains("val words = cardRight(state, roundTrip) ?: return"))
        assertTrue(body(source, "private fun RoundTrip(").contains("fontFeatureSettings = \"tnum\""))
        // The address and this phone's name in the mono, kept left to right (T-13-28).
        assertTrue(page.contains("FactValue(if (read) leftToRight(SettingsCopy.address(dial)) else \"\", FACT_MONO)"))
        assertTrue(page.contains("FactValue(if (read) leftToRight(SettingsCopy.terminalName(deviceId)) else \"\", FACT_MONO)"))
        assertTrue(source.contains("private val FACT_MONO = settingsText(14.sp, 21.sp, spacing = (-.22).sp, family = mono)"))
        assertTrue(page.contains("SettingsCopy.bindingExpires(binding?.first, true, now, ZoneId.systemDefault())"))
        // Overview's Reconnect, and Reconnect automatically saved on tap through the one launcher (D-28).
        assertTrue(page.contains("Fact.Reconnect -> AccentRow(OverviewCopy.RECONNECT) { PhoneAccessibilityService.active?.reconnectNow() }"))
        assertTrue(page.contains("SwitchRow(SettingsCopy.RECONNECT, reconnect) { on ->"))
        assertTrue(page.contains("scope.settingsWrite { SettingsWrites.phone(app) { it.copy(reconnect = on) } }"))
        assertTrue(page.contains("val reconnect = phoneSettings().reconnect"))
        // The design's order: facts, Reconnect automatically and its note, Unpair.
        val steps = listOf("FactsRow(SettingsCopy.ROUND_TRIP)", "SwitchRow(SettingsCopy.RECONNECT", "CardNote(SettingsCopy.RECONNECT_HINT)",
            "DangerRow(SettingsCopy.UNPAIR)")
        val at = steps.map { page.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        assertEquals("Nearby terminal", SettingsCopy.NEARBY_TERMINAL)
        assertEquals("Round trip", SettingsCopy.ROUND_TRIP)
        assertEquals("This phone", SettingsCopy.THIS_PHONE)
        assertEquals("Reconnect automatically", SettingsCopy.RECONNECT)
        assertEquals("Reconnect", OverviewCopy.RECONNECT)
        assertEquals("No answer yet", SettingsCopy.NO_ANSWER)
    }

    /** T-13-26: the page takes the dial, the device id and the expiry from the host, and reads no secret or unlock. */
    @Test fun nearbyTerminalReadsNoSecret() {
        val source = repoFile(file)
        for (word in listOf("readSecret", "readFingerprint", "TokenStore", "BuildConfig", "autoUnlock", "DevicePin")) {
            assertFalse(word, source.contains(word))
        }
        assertTrue(source.contains("internal fun TerminalPage(\n    status: String,\n    scroll: ScrollState,\n    back: () -> Unit,\n" +
            "    state: CardState,\n    dial: String?,\n    deviceId: String?,\n    binding: Pair<Long?, Boolean>?,\n    now: Long,\n" +
            "    serviceOn: Boolean,\n    bound: Boolean,\n    unpaired: () -> Unit,\n)"))
        // The panel's one clock is passed in; no page here reads its own.
        assertFalse(source.contains("System.currentTimeMillis()"))
        assertFalse(source.contains("startActivity("))
    }

    /** T-13-27: Unpair runs once, only from its confirm, on the main thread as before, then says so and goes on. */
    @Test fun unpairAsksFirstAndRunsAsToday() {
        val source = repoFile(file)
        val call = "SettingsActions.unpair(context)"
        assertEquals(1, Regex(Regex.escape("SettingsActions.unpair(")).findAll(source).count())
        val at = source.indexOf(call)
        assertTrue(at >= 0)
        val confirm = blocks(source, "cancel = { asking = false }) {").filter { at in it }
        assertEquals(1, confirm.size)
        val action = source.substring(confirm.single())
        // The confirm closes, Unpair runs, the toast shows on the application's context, and the host moves on.
        val order = listOf("asking = false", call, "Toast.makeText(app, SettingsCopy.UNPAIRED, Toast.LENGTH_SHORT).show()", "unpaired()")
        val steps = order.map { action.indexOf(it) }
        assertTrue("$steps", steps.all { it >= 0 })
        assertEquals(steps.sorted(), steps)
        // On the main thread, straight from the tap, as SettingsActions.unpair asks.
        for (word in listOf("withContext", "launch", "settingsWrite", "Dispatchers")) assertFalse(word, action.contains(word))
        // The row only asks; the confirm is the design's, with the body for FSB on or off and bound or not.
        assertTrue(source.contains("DangerRow(SettingsCopy.UNPAIR) { asking = true }"))
        assertTrue(source.contains(
            "ConfirmPanel(SettingsCopy.UNPAIR_TITLE, SettingsCopy.unpairBody(SettingsCopy.terminalName(deviceId), serviceOn, bound),"))
        assertTrue(source.contains("SettingsCopy.UNPAIR_CONFIRM, cancel = { asking = false }) {"))
        // Offered, and asked, only while the record is read with a secret in it.
        assertTrue(source.contains("val unpairable = binding?.second == true && deviceId != null"))
        val offered = blocks(source, "if (unpairable) SettingsSection {")
        assertEquals(1, offered.size)
        assertTrue(source.indexOf("DangerRow(SettingsCopy.UNPAIR)") in offered.single())
        assertTrue(source.contains("if (asking && unpairable) {"))
        assertTrue(source.contains("var asking by rememberSaveable { mutableStateOf(false) }"))
        assertEquals("Unpair this agent", SettingsCopy.UNPAIR)
        assertEquals("Unpair this agent?", SettingsCopy.UNPAIR_TITLE)
        assertEquals("Unpair", SettingsCopy.UNPAIR_CONFIRM)
        assertEquals("Agent unpaired", SettingsCopy.UNPAIRED)
    }

    /** The text of [signature]'s function, from the signature to the closing brace at the start of a line. */
    private fun body(source: String, signature: String): String {
        val at = source.indexOf(signature)
        assertTrue("$signature is there", at >= 0)
        assertEquals("$signature once", -1, source.indexOf(signature, at + 1))
        val end = source.indexOf("\n}\n", at)
        assertTrue("$signature is closed", end > at)
        return source.substring(at, end + 2)
    }

    /** The ranges of the brace blocks that each [opener], which ends in `{`, starts, as SettingsCopyTest finds them. */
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
}
