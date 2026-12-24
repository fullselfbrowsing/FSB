package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.Element
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quick task 261221-6gm: the element a text names, for click by text and for select_option. */
class TextTargetTest {
    private fun line(ref: String, name: String, interactive: Boolean = true) = Element(
        ref = ref, role = if (interactive) "button" else "text", name = name, flags = emptyList(), value = null,
        region = "", bounds = Bounds(0, 0, 10, 10), enabled = true, checked = false, interactive = interactive,
    )

    private fun refs(match: TextMatch): List<String> = when (match) {
        is TextMatch.One -> listOf(match.element.ref)
        is TextMatch.Several -> match.elements.map { it.ref }
        TextMatch.None -> emptyList()
    }

    private fun find(text: String, vararg lines: Element) = refs(TextTarget.find(text, lines.toList()))

    @Test
    fun aWholeNameWinsOverOneThatOnlyHoldsTheText() {
        assertEquals(listOf("e2"), find("Save", line("e1", "Save as a copy"), line("e2", "Save"), line("e3", "Saved items")))
        assertEquals(listOf("e2"), find("  sAvE ", line("e1", "Save as a copy"), line("e2", "Save")))
        assertEquals(listOf("e1"), find("Save as", line("e1", "Save  as a copy"), line("e2", "Save")))
    }

    @Test
    fun aRowIsNamedByOneOfItsTexts() {
        val wifi = line("e1", "Wi-Fi, Connected to Home")
        assertEquals(listOf("e1"), find("Wi-Fi", wifi, line("e2", "Wi-Fi calling, Off")))
        assertEquals("the whole name wins over a part of a row", listOf("e3"), find("Wi-Fi", wifi, line("e3", "Wi-Fi")))
    }

    @Test
    fun theOppositeOfTheTextIsNeverPressed() {
        assertEquals(emptyList<String>(), find("Follow", line("e1", "Unfollow")))
        assertEquals(emptyList<String>(), find("install", line("e1", "Uninstall")))
        assertEquals(listOf("e2"), find("follow", line("e1", "Unfollow Sam"), line("e2", "Follow Sam")))
        // A mark before it is not a word.
        assertEquals(listOf("e1"), find("follow", line("e1", "+Follow")))
    }

    @Test
    fun aControlWinsOverPlainTextWithTheSameName() {
        assertEquals(listOf("e2"), find("Battery", line("e1", "Battery", interactive = false), line("e2", "Battery")))
        // Plain text is still what is meant when nothing else shows it.
        assertEquals(listOf("e1"), find("Battery", line("e1", "Battery", interactive = false)))
    }

    @Test
    fun severalThatFitEquallyAreAllGivenAndNoneIsChosen() {
        assertEquals(listOf("e1", "e3"), find("Delete", line("e1", "Delete"), line("e2", "Edit"), line("e3", "Delete")))
        assertEquals(emptyList<String>(), find("Nope", line("e1", "Delete")))
        assertEquals("no text names nothing", emptyList<String>(), find("  ", line("e1", "")))
    }

    @Test
    fun aScriptWithoutSpacesIsMatchedAnywhere() {
        val settings = "\u8bbe\u7f6e"
        assertEquals(listOf("e1"), find(settings, line("e1", "\u7cfb\u7edf$settings")))
    }

    @Test
    fun aClickIsSentOnWithTheRefItsTextNames() {
        val raw = """{"id":"7","type":"mcp:execute-action","agentId":"a","payload":{"tool":"click","params":{"text":"Send"}}}"""
        val target = TextTarget.resolve(raw, "Send", listOf(line("e4", "Attach"), line("e9", "Send")))
        assertNull(target.refusal)
        assertEquals("e9", EnvelopeCodec.field(target.raw, "ref"))
        assertEquals("7", EnvelopeCodec.field(target.raw, "id"))
        assertEquals("a", EnvelopeCodec.field(target.raw, "agentId"))
        assertEquals("click", EnvelopeCodec.field(target.raw, "tool"))
    }

    @Test
    fun aTextThatNamesNoneOrSeveralIsRefusedWithWhatMatched() {
        val raw = """{"id":"7","type":"mcp:execute-action","payload":{"tool":"click","params":{"text":"Send"}}}"""
        val none = TextTarget.resolve(raw, "Send", listOf(line("e4", "Attach")))
        assertSame(raw, none.raw)
        assertEquals("text_not_found", none.refusal?.errorCode)
        val several = TextTarget.resolve(raw, "Send", List(10) { line("e$it", "Send") }).refusal!!
        assertEquals("text_ambiguous", several.errorCode)
        assertFalse(several.success)
        assertFalse(several.hold)
        val hint = several.payload["recoveryHint"] as String
        assertTrue(hint, hint.contains("<<untrusted-content>>`e0: button \"Send\"`"))
        assertTrue(hint, hint.contains("`e7: button") && hint.contains("and 2 more") && !hint.contains("`e8:"))
        assertFalse("screen text stays out of the reason", (several.payload["error"] as String).contains("e0"))
    }
}
