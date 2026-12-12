package com.fullselfbrowsing.phone

import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.HandleResult
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class DiagnosticsTest {
    private val keys = setOf("kind", "model", "appVersion", "foregroundPackage", "foregroundLabel", "windowCount")

    @Test
    fun typeIsTheMessageTheServerSends() {
        assertEquals("mcp:get-diagnostics", Diagnostics.TYPE)
    }

    @Test
    fun payloadHasExactlyTheSixKeys() {
        val payload = Diagnostics.payload("Pixel 8", "1.0.0", "com.android.settings", "Settings", 3)
        assertEquals(keys, payload.keys)
        assertEquals("android", payload["kind"])
        assertEquals("Pixel 8", payload["model"])
        assertEquals("1.0.0", payload["appVersion"])
        assertEquals("com.android.settings", payload["foregroundPackage"])
        assertEquals("Settings", payload["foregroundLabel"])
        assertEquals(3, payload["windowCount"])
    }

    @Test
    fun replyOnTheWireIsSuccessAndTheSixKeysAndNothingElse() {
        val payload = Diagnostics.payload("Pixel 8", "1.0.0", "com.android.settings", "Settings", 3)
        val frame = JSONObject(BridgeClient.resultJson("7", HandleResult(true, null, payload)))
        assertEquals("7", frame.getString("id"))
        assertEquals("mcp:result", frame.getString("type"))
        val reply = frame.getJSONObject("payload")
        assertEquals(keys + "success", reply.keys().asSequence().toSet())
        assertTrue(reply.getBoolean("success"))
        assertEquals("android", reply.getString("kind"))
        // The server reads the count as a whole number, not as text.
        assertEquals(3, reply.get("windowCount"))
        assertEquals("Settings", reply.getString("foregroundLabel"))
    }

    @Test
    fun emptyValuesStayInTheReplyAsEmptyText() {
        val payload = Diagnostics.payload("", "", "com.fullselfbrowsing.phone", "", 0)
        val reply = JSONObject(BridgeClient.resultJson("8", HandleResult(true, null, payload))).getJSONObject("payload")
        assertEquals(keys + "success", reply.keys().asSequence().toSet())
        assertEquals("", reply.getString("appVersion"))
        assertEquals(0, reply.get("windowCount"))
    }

    @Test
    fun serviceAnswersAtTheHeadOfThePhoneToolChain() {
        val service = service()
        assertTrue(service.contains("Diagnostics.TYPE"))
        assertTrue(service.contains("Diagnostics.payload"))
        val start = service.indexOf("client.phoneToolHandler = { raw ->")
        assertTrue(start >= 0)
        val end = service.indexOf("client.privateSurfaceVisible", start)
        assertTrue(end > start)
        val chain = service.substring(start, end)
        val diagnostics = chain.indexOf("diagnostics(raw)")
        val vault = chain.indexOf("vault.handle(raw)")
        assertTrue(diagnostics >= 0)
        assertTrue(vault > diagnostics)
    }

    @Test
    fun serviceAnswerRefusesWhenBlockedAndReadsNoScreenContent() {
        val service = service()
        val start = service.indexOf("private fun diagnostics(raw: String): HandleResult? {")
        assertTrue(start >= 0)
        val end = service.indexOf("\n    }\n", start)
        assertTrue(end > start)
        val body = service.substring(start, end)
        val refusal = body.indexOf("if (recordingBlocked()) return HandleResult(false, \"observation_unavailable\")")
        assertTrue(refusal >= 0)
        assertTrue(body.indexOf("Diagnostics.payload") > refusal)
        assertTrue(body.contains("secrets.redactVault(foreground.label)"))
        for (reader in listOf("readWindows", "projectSnapshot", "liveTree", "perception", "projector", "Screenshot", ".text", "contentDescription")) {
            assertFalse("$reader is read in the diagnostics answer", body.contains(reader))
        }
    }

    private fun service(): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
    }
}
