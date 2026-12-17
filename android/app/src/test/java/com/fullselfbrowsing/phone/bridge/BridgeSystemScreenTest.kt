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
}
