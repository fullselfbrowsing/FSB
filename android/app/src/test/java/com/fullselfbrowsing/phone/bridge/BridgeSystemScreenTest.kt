package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

/**
 * Quick task 261216-pn4: the bridge's own decide, before the executor runs, for Android's permission screen and
 * package installer.
 */
class BridgeSystemScreenTest {
    private val permissions = "com.google.android.permissioncontroller"

    private fun client(supervisor: SafetySupervisor, context: ActionContext): BridgeClient =
        BridgeClient(TokenStore(Files.createTempDirectory("fsb-system-screen").toFile()), supervisor).apply {
            contextProvider = { context }
        }

    private fun frame(tool: String, params: String) =
        """{"id":"a","type":"mcp:execute-action","payload":{"tool":"$tool","params":$params}}"""

    @Test
    fun theBridgeHandsTheKeyToTheSupervisor() {
        // Review IN-04: Back on the screen in front opens no sheet; Enter does.
        val supervisor = SafetySupervisor(access = { null }, onRefusal = { _, _, _, _ -> })
        val client = client(supervisor, ActionContext(packageName = permissions))
        // No executor is wired here, so an allowed call ends as not-ready.
        assertEquals("not-ready", client.handle(frame("keyPress", """{"key":"back"}""")).errorCode)
        assertFalse(supervisor.gate.isPending)
        val enter = client.handle(frame("keyPress", """{"key":"enter"}"""))
        assertEquals("confirmation_pending", enter.errorCode)
        assertTrue(enter.hold)
        assertEquals(Effect.PermissionGrant, supervisor.gate.pendingEffect)
    }

    @Test
    fun aRefOnASystemScreenThatIsNotInFrontIsRefusedBeforeAnySheet() {
        // Review WR-01: in split screen the ref's own app is the permission controller, and mail is in front.
        val supervisor = SafetySupervisor(access = { null }, onRefusal = { _, _, _, _ -> })
        val client = client(supervisor, ActionContext(packageName = permissions, foreground = "com.example.mail"))
        val asked = mutableListOf<String>()
        client.onConfirmation = { asked += it }
        val result = client.handle(frame("click", """{"ref":"e4"}"""))
        assertEquals("system_screen_not_in_front", result.errorCode)
        assertFalse(result.hold)
        assertFalse(supervisor.gate.isPending)
        assertTrue(asked.isEmpty())
        // A read of that ref, or leaving, opens no sheet, so it is not refused by this rule.
        assertEquals("not-ready", client.handle(frame("getText", """{"ref":"e4"}""")).errorCode)
        assertEquals("not-ready", client.handle(frame("back", """{"ref":"e4"}""")).errorCode)
        // With the screen in front, the same tap asks the owner.
        val front = client(supervisor, ActionContext(packageName = permissions, foreground = permissions))
        assertEquals("confirmation_pending", front.handle(frame("click", """{"ref":"e4"}""")).errorCode)
        assertEquals(Effect.PermissionGrant, supervisor.gate.pendingEffect)
    }

    @Test
    fun aLockedPhoneIsRefusedAsLockedAndALostPairingStillStopsTheAgent() {
        for ((context, code) in listOf(
            ActionContext(packageName = permissions, foreground = "com.example.mail", locked = true) to "locked",
            ActionContext(packageName = permissions, foreground = "com.example.mail", pairingLost = true) to "pairing_lost",
        )) {
            val supervisor = SafetySupervisor(access = { null }, onRefusal = { _, _, _, _ -> })
            val client = client(supervisor, context)
            val stops = mutableListOf<String>()
            client.onRefusal = { stops += it }
            assertEquals(code, client.handle(frame("click", """{"ref":"e4"}""")).errorCode)
            // The service acts on what onRefusal hears, and locked is not among it (AppAccessStopsTest).
            assertEquals(listOf(code), stops)
            assertEquals(code == "pairing_lost", supervisor.selfDisabled)
        }
    }
}
