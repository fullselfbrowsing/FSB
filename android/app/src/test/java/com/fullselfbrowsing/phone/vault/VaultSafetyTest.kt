package com.fullselfbrowsing.phone.vault

import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.project.DomProjector
import com.fullselfbrowsing.phone.project.Fixture
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.record.SessionRecorder
import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.safety.TypedSecrets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

class VaultSafetyTest {
    @Test
    fun echoedSecretsAreRedactedInBothProjectionsAndLogs() {
        val secrets = TypedSecrets().apply {
            rememberVaultValue("vault-fixture-value")
            rememberVaultValue("4444333322221111", digits = true)
        }
        val app = "com.example.checkout"
        val echoed = "Values vault-fixture-value and 4444 3333-2222 1111"
        val nodes = listOf(UiNode(className = "TextView", text = echoed, contentDescription = echoed, packageName = app))
        val snapshot = Projector(secrets = secrets).project(Fixture(nodes, app, "Fixture", ".Screen")).snapshot
        val dom = DomProjector.project(nodes, 10, secrets)
        val recorder = SessionRecorder(secrets)
        recorder.record(app, echoed)
        for (output in listOf(snapshot, dom, recorder.logSink.toString())) {
            assertFalse(output.contains("vault-fixture-value"))
            assertFalse(output.contains("4444"))
            assertTrue(output.contains("••••"))
        }
        assertTrue(snapshot.startsWith(DataMark.PREFIX))
        assertTrue(dom.startsWith(DataMark.PREFIX))
    }

    @Test
    fun privateSurfaceBlocksReadWriteAndVaultRoutesUntilItCloses() {
        val files = Files.createTempDirectory("vault-surface").toFile()
        val client = BridgeClient(TokenStore(files), SafetySupervisor())
        var protected = true
        client.privateSurfaceVisible = { protected }
        client.phoneToolHandler = { HandleResult(false, "vault_empty") }
        client.snapshotProvider = { error("snapshot taken during private approval") }
        client.actionHandler = { _, _ -> error("action crossed private approval") }
        for (type in listOf("mcp:get-page-snapshot", "mcp:capture-screenshot", "mcp:execute-action", "mcp:list-credentials")) {
            assertEquals("confirmation_pending", client.handle(message(type)).errorCode)
        }
        assertTrue(client.handle(message("mcp:ping")).success)
        protected = false
        assertEquals("vault_empty", client.handle(message("mcp:list-credentials")).errorCode)
    }

    @Test
    fun listMetadataContainsOnlyTheOpaqueIdPackageAndMaskedValue() {
        val entry = VaultEntry("opaque-id", "com.example.checkout", VaultKind.Card, "•••• 1111")
        assertEquals(mapOf("id" to "opaque-id", "package" to "com.example.checkout", "maskedCard" to "•••• 1111"),
            entry.metadata())
    }

    private fun message(type: String) = """{"id":"test","type":"$type","payload":{}}"""
    @Test
    fun nothingSavedIsAnEmptyListAndAFillStillFails() {
        val source = java.io.File(
            System.getProperty("fsb.repo.root"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt",
        ).readText()
        val handle = source.substringAfter("fun handle(raw: String): HandleResult? {").substringBefore("\n    }\n")
        val list = handle.indexOf("if (type.startsWith(\"mcp:list-\"))")
        val empty = handle.indexOf("if (choices.isEmpty()) return HandleResult(true, null, mapOf(key to emptyList<Any>(), \"status\" to EMPTY_STATUS))")
        val fillFails = handle.indexOf("if (choices.isEmpty()) return failure(\"vault_empty\")")
        assertTrue(list in 0 until empty)
        // The fill path keeps its typed error, after the list has answered.
        assertTrue(empty < fillFails)
        assertTrue(handle.indexOf("if (blocked(target)) return failure(\"vault_unavailable\")") in 0 until list)
    }
}
