package com.fullselfbrowsing.phone.safety

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Review IN-04: a held action's audit row says how its prompt closed. A timeout or a dropped socket is not the
 * owner declining, and an access refusal is written once.
 */
class ConfirmationGateTest {
    private var now = 1_000_000L
    private val gate = ConfirmationGate { now }
    private val heard = ArrayList<Pair<Boolean, String>>()

    init {
        // The word is read inside the callback, as the service and the controllers read it.
        gate.onResolved = { approved -> heard.add(approved to gate.closedAs) }
    }

    @Test
    fun theOwnersAnswersAreApprovedAndDeclined() {
        gate.open("click", "com.example.mail")
        gate.resolve(true)
        gate.open("click", "com.example.mail")
        gate.resolve(false)
        assertEquals(listOf(true to ConfirmationGate.APPROVED, false to ConfirmationGate.DECLINED), heard)
    }

    @Test
    fun aPromptNoOneAnsweredInTimeIsATimeout() {
        gate.open("click", "com.example.mail")
        now += ConfirmationGate.TIMEOUT_MS
        assertFalse(gate.refresh())
        // An answer after the minute approves nothing and is a timeout too.
        gate.open("click", "com.example.mail")
        now += ConfirmationGate.TIMEOUT_MS
        gate.resolve(true)
        assertFalse(gate.consumeApproval("click", "com.example.mail"))
        // A caller's own deadline.
        gate.open("invoke_capability", "com.example.mail")
        gate.timeOut()
        assertEquals(List(3) { false to ConfirmationGate.TIMEOUT }, heard)
    }

    @Test
    fun aPromptThePhoneClosedIsCancelled() {
        gate.open("click", "com.example.mail")
        gate.cancel()
        assertEquals(listOf(false to ConfirmationGate.CANCELLED), heard)
        assertFalse(gate.isPending)
        assertFalse(gate.consumeApproval("click", "com.example.mail"))
    }

    @Test
    fun everyWordTheGateSaysIsAConsentTheLogKeeps() {
        for (word in listOf(ConfirmationGate.APPROVED, ConfirmationGate.DECLINED, ConfirmationGate.TIMEOUT,
            ConfirmationGate.CANCELLED)) assertTrue(word, word in AuditLog.CONSENTS)
    }

    @Test
    fun theServiceAndTheControllersWriteTheGatesWord() {
        val service = source("PhoneAccessibilityService.kt")
        val disconnected = service.substringAfter("client.onDisconnected = {").substringBefore("client.onConfirmation")
        assertTrue(disconnected.contains("supervisor.gate.cancel()"))
        assertFalse(disconnected.contains("gate.resolve(false)"))
        val resolved = service.substringAfter("supervisor.gate.onResolved = resolved@{").substringBefore("notifier =")
        assertTrue(resolved.contains("auditHeld(pending, supervisor.gate.closedAs, \"confirmation_denied\")"))
        assertFalse(resolved.contains("auditHeld(pending, \"declined\""))
        // An access refusal was written where it was noted.
        val held = service.substringAfter("private fun auditHeld(").substringBefore("\n    }\n")
        assertTrue(held.contains("if (outcome in AppAccess.ACCESS_CODES) return"))

        val capability = source("capability/CapabilityController.kt")
        assertFalse(capability.contains("audited(\"declined\")"))
        assertFalse(capability.contains("gate.resolve(false)"))
        assertTrue(capability.contains("gate.timeOut()"))
        assertTrue(capability.contains("val consent = if (approved) ConfirmationGate.DECLINED else gate.closedAs"))

        val vault = source("vault/VaultController.kt")
        assertFalse(vault.contains("gate.resolve(false)"))
        assertTrue(vault.contains("fill.answer = if (approved) ConfirmationGate.DECLINED else gate.closedAs"))
        assertTrue(vault.contains("if (error == \"vault_timed_out\") ConfirmationGate.TIMEOUT else ConfirmationGate.CANCELLED"))
    }

    private fun source(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/$relative").readText()
    }
}
