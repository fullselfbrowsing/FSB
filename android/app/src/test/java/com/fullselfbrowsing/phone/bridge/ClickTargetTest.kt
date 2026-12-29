package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.act.TextTarget
import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.Element
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

/**
 * Quick task 261221-6gm: a click by text is decided, held and run as a click on the ref it names. Decided on the text
 * alone, a "Send" reached by any other word would have been pressed without the owner.
 */
class ClickTargetTest {
    private val names = mapOf("e3" to "Send", "e4" to "Attach")
    private val lines = names.map { (ref, name) ->
        Element(ref, "button", name, emptyList(), null, "", Bounds(0, 0, 10, 10), enabled = true, checked = false, interactive = true)
    }
    private val supervisor = SafetySupervisor(access = { null }, onRefusal = { _, _, _, _ -> })
    private val ran = ArrayList<String>()
    private val asked = ArrayList<String>()
    private val client = BridgeClient(TokenStore(Files.createTempDirectory("fsb-click-target").toFile()), supervisor).apply {
        targetResolver = { raw -> EnvelopeCodec.field(raw, "text")?.let { TextTarget.resolve(raw, it, lines) } ?: ClickTarget(raw) }
        contextProvider = { raw -> ActionContext(packageName = "com.example.mail", nodeLabel = names[EnvelopeCodec.field(raw, "ref")]) }
        actionHandler = { raw, _ ->
            ran += raw
            HandleResult(true, null)
        }
        onConfirmation = { asked += it }
    }

    private fun click(params: String) = client.handle("""{"id":"c1","type":"mcp:execute-action","payload":{"tool":"click","params":$params}}""")

    @Test
    fun theCallThatRunsNamesTheElement() {
        assertTrue(click("""{"text":"attach"}""").success)
        assertEquals("e4", EnvelopeCodec.field(ran.single(), "ref"))
        assertTrue(click("""{"ref":"e4"}""").success)
        assertEquals(2, ran.size)
    }

    @Test
    fun theOwnerIsAskedAboutTheElementAndNotTheText() {
        val held = click("""{"text":"sen"}""")
        assertEquals("confirmation_pending", held.errorCode)
        assertTrue(held.hold)
        assertEquals(Effect.Send, supervisor.gate.pendingEffect)
        assertEquals("the held call names the element, so what runs after a tap on Allow is what was asked", "e3", EnvelopeCodec.field(asked.single(), "ref"))
        assertEquals(0, ran.size)
    }

    @Test
    fun aTextThatNamesNothingOpensNoSheetAndRunsNothing() {
        val none = click("""{"text":"Delete account"}""")
        assertEquals("text_not_found", none.errorCode)
        assertFalse(none.hold)
        assertFalse(supervisor.gate.isPending)
        assertEquals(0, ran.size)
    }

    @Test
    fun aParamIsSetWhereTheToolsArgumentsAre() {
        val nested = JSONObject(EnvelopeCodec.withParam("""{"id":"1","payload":{"tool":"click","params":{"text":"a\"b"}}}""", "ref", "e1"))
        assertEquals("e1", nested.getJSONObject("payload").getJSONObject("params").getString("ref"))
        assertEquals("a\"b", nested.getJSONObject("payload").getJSONObject("params").getString("text"))
        assertFalse(nested.getJSONObject("payload").has("ref"))
        val flat = JSONObject(EnvelopeCodec.withParam("""{"id":"1","payload":{"tool":"click"}}""", "ref", "e1"))
        assertEquals("e1", flat.getJSONObject("payload").getString("ref"))
        assertEquals("not a frame", EnvelopeCodec.withParam("not a frame", "ref", "e1"))
        assertNull(EnvelopeCodec.field(EnvelopeCodec.withParam("""{"id":"1"}""", "ref", "e1"), "ref"))
    }
}
