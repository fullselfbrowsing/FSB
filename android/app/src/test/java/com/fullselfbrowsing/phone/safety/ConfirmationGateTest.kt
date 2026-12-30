package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.shell.ApprovalCopy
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

    /** Quick task 261228-prh: the gate keeps what the owner said yes to, for as long as that yes holds. */
    @Test
    fun whatAnApprovalIsForIsKnownUntilItIsUsedOrGone() {
        fun known() = gate.approvedEffect to gate.approvedWords
        val nothing = null to null
        fun approve() {
            gate.open("cdpClickAt", "com.example.mail", effect = Effect.Delete, words = "delete")
            assertEquals("nobody has answered yet", nothing, known())
            gate.resolve(true)
            assertEquals(Effect.Delete to "delete", known())
        }
        approve()
        assertTrue(gate.consumeApproval("cdpClickAt", "com.example.mail"))
        assertEquals(nothing, known())
        approve()
        gate.clearApproval()
        assertEquals(nothing, known())
        approve()
        gate.open("click", "com.example.mail", effect = Effect.Send, words = "send")
        assertEquals(nothing, known())
        gate.resolve(false)
        assertEquals(nothing, known())
        gate.open("click", "com.example.mail", effect = Effect.Send, words = "send")
        now += ConfirmationGate.TIMEOUT_MS
        gate.resolve(true)
        assertEquals("an answer that came too late", nothing, known())
        // What asks about no words has none, whatever was asked about before, or still is.
        gate.open("click", "com.example.mail", effect = Effect.Send)
        gate.resolve(true)
        assertEquals(Effect.Send to null, known())
        gate.open("click", "com.example.mail", effect = Effect.Delete, words = "delete")
        gate.open("click", "com.example.mail", effect = Effect.Send)
        gate.resolve(true)
        assertEquals(Effect.Send to null, known())
        // A dropped socket closes whatever there is, so a yes that has not run yet goes with it.
        approve()
        gate.cancel()
        assertEquals(nothing, known())
        assertFalse(gate.matches("cdpClickAt", "com.example.mail"))
    }

    @Test
    fun aPromptNoOneAnsweredInTimeIsATimeout() {
        gate.open("click", "com.example.mail")
        now += ConfirmationGate.TIMEOUT_MS
        assertFalse(gate.refresh())
        // An answer after the window approves nothing and is a timeout too.
        gate.open("click", "com.example.mail")
        now += ConfirmationGate.TIMEOUT_MS
        gate.resolve(true)
        assertFalse(gate.consumeApproval("click", "com.example.mail"))
        // A caller's own deadline.
        gate.open("invoke_capability", "com.example.mail")
        gate.timeOut()
        assertEquals(List(3) { false to ConfirmationGate.TIMEOUT }, heard)
    }

    // Quick task 261216-hhy (answer 1, amendment 17): the gate never outlives the server's wait.

    @Test
    fun anOrdinaryPromptClosesAtTheOwnersTimeoutAndNeverAfterTwentySeconds() {
        assertEquals(20_000L, ConfirmationGate.TIMEOUT_MS)
        gate.open("click", "com.example.mail")
        now += ConfirmationGate.TIMEOUT_MS - 1
        assertTrue(gate.isPending)
        now += 1
        assertFalse(gate.refresh())

        gate.timeoutMs = { 10_000L }
        gate.open("click", "com.example.mail")
        now += 9_999
        assertTrue(gate.refresh())
        now += 1
        assertFalse(gate.refresh())

        // A longer value is clamped to the default.
        gate.timeoutMs = { 60_000L }
        gate.open("click", "com.example.mail")
        assertEquals(ConfirmationGate.TIMEOUT_MS, gate.remainingMs())
        now += ConfirmationGate.TIMEOUT_MS
        assertFalse(gate.refresh())
        assertEquals(List(3) { false to ConfirmationGate.TIMEOUT }, heard)

        // A value that cannot be read is the default, and one under a second is a second.
        gate.timeoutMs = { error("unreadable") }
        gate.open("click", "com.example.mail")
        assertEquals(ConfirmationGate.TIMEOUT_MS, gate.remainingMs())
        gate.timeoutMs = { 0L }
        gate.open("click", "com.example.mail")
        assertEquals(1_000L, gate.remainingMs())
    }

    @Test
    fun aSaveWhileAPromptIsOpenDoesNotMoveItsDeadline() {
        gate.timeoutMs = { 10_000L }
        gate.open("click", "com.example.mail")
        gate.timeoutMs = { 20_000L }
        now += 10_000
        assertFalse(gate.isPending)
        assertFalse(gate.refresh())

        gate.open("click", "com.example.mail")
        gate.timeoutMs = { 10_000L }
        now += 15_000
        assertTrue(gate.isPending)
        gate.resolve(true)
        assertTrue(gate.consumeApproval("click", "com.example.mail"))
        assertEquals(listOf(false to ConfirmationGate.TIMEOUT, true to ConfirmationGate.APPROVED), heard)
    }

    @Test
    fun cardPaymentAndCapabilityPromptsKeepTheirOwnDeadline() {
        // Their controllers' own 40 s and 35 s timers close them first, so a card approval ends as vault_timed_out.
        assertEquals(40_000L, ConfirmationGate.OWN_DEADLINE_MS)
        gate.timeoutMs = { 10_000L }
        for (tool in listOf("use_payment_method", "invoke_capability")) {
            gate.open(tool, "com.example.shop")
            assertEquals(tool, ConfirmationGate.OWN_DEADLINE_MS, gate.remainingMs())
            now += 39_000
            assertTrue(tool, gate.refresh())
            now += ConfirmationGate.OWN_DEADLINE_MS - 39_000
            assertFalse(tool, gate.refresh())
        }
        assertEquals(List(2) { false to ConfirmationGate.TIMEOUT }, heard)
        // Any other tool takes the owner's choice.
        gate.open("click", "com.example.shop")
        assertEquals(10_000L, gate.remainingMs())
    }

    @Test
    fun theTimeLeftCountsDownToZero() {
        assertEquals(0L, gate.remainingMs())
        gate.open("click", "com.example.mail")
        assertEquals(ConfirmationGate.TIMEOUT_MS, gate.remainingMs())
        now += 5_000
        assertEquals(ConfirmationGate.TIMEOUT_MS - 5_000, gate.remainingMs())
        now += ConfirmationGate.TIMEOUT_MS
        assertEquals(0L, gate.remainingMs())
        gate.resolve(false)
        assertEquals(0L, gate.remainingMs())
        gate.open("click", "com.example.mail")
        gate.resolve(true)
        assertEquals(0L, gate.remainingMs())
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
        assertTrue(disconnected.contains("dropWaiting()"))
        assertTrue(service.substringAfter("private fun dropWaiting() {").substringBefore("\n    }\n").contains("dropApproval()"))
        val dropped = service.substringAfter("private fun dropApproval() {").substringBefore("\n    }\n")
        assertTrue(dropped.contains("supervisor.gate.cancel()"))
        assertFalse(dropped.contains("gate.resolve(false)"))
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

    /** Quick task 261228-03e: an action let through unasked is in the audit log as well, once, whoever ran it. */
    @Test
    fun whatBypassPermissionsLetsThroughIsWrittenWhereItRan() {
        val service = source("PhoneAccessibilityService.kt")
        // The bridge and the executor both decide an action, so neither writes it: the row is written when the call is
        // over, before a call that stopped the agent returns.
        val dispatched = service.substringAfter("private fun dispatchAction(").substringBefore("\n    }\n")
        val row = dispatched.indexOf(
            "result.bypassed?.let { auditBypassed(it, tool, if (supervisor.selfDisabled) \"self_disabled\" else result.errorCode ?: \"ok\") }")
        assertTrue(row > dispatched.indexOf("executor.execute(raw"))
        assertTrue(row < dispatched.indexOf("if (supervisor.selfDisabled) return HandleResult(false, \"self_disabled\")"))
        assertEquals("one call of it", 2, service.split("auditBypassed(").size - 1)
        val written = service.substringAfter("private fun auditBypassed(").substringBefore("\n    }\n")
        assertTrue(written.contains("if (outcome in AppAccess.ACCESS_CODES) return"))
        assertTrue(written.contains("consent = AuditLog.BYPASSED"))
        assertTrue(source("vault/VaultController.kt").contains("fill.bypassed -> AuditLog.BYPASSED"))
        // A capability opens no sheet. Of the checks that follow one, only the owner's answer is left out, and in its
        // place the switch must still be on when it runs.
        val capability = source("capability/CapabilityController.kt")
        val unasked = capability.substringAfter("if (decision.bypassed != null) {").substringBefore("\n        }\n")
        assertTrue(unasked.contains("val unasked = approval.copy(consent = AuditLog.BYPASSED)"))
        assertTrue(unasked.contains("resumeAfterDismissal(unasked)"))
        assertFalse(unasked.contains("showConfirmation"))
        assertTrue(capability.contains(
            "val allowed = if (approval.consent == AuditLog.BYPASSED) supervisor.bypassing\n" +
                "            else gate.matches(TOOL, approval.definition.service, approval.ref)"))
        assertTrue(capability.contains("if (screenError != null || !allowed) {"))
    }

    /** A capability's details end with the agent's own text, so a question there is not the sheet's question. */
    @Test
    fun onlyTheSupervisorsOwnQuestionIsTheSheetsTitle() {
        assertEquals("Send this message?", ApprovalCopy.title(payment = false, details = "Send this message?"))
        assertEquals("Approve this deletion?", ApprovalCopy.title(payment = false, details = "Approve this deletion?"))
        assertEquals("Fill your card?", ApprovalCopy.title(payment = true, details = "Work card, Visa 4242"))
        val asked = "Confirm this action?"
        assertEquals(asked, ApprovalCopy.title(payment = false, details = ApprovalCopy.reply("com.example.chat", "Family", "Are you free tonight?")))
        assertEquals(asked, ApprovalCopy.title(payment = false, details = ApprovalCopy.opens("Find a place in Google Maps", "com.example.maps", "Where is the station?")))
        assertEquals(asked, ApprovalCopy.title(payment = false, details = "Review the requested action on your phone."))
        assertEquals(asked, ApprovalCopy.title(payment = false, details = null))
    }

    /**
     * D-01: the approval sheet answers the prompt and nothing else. It has Decline and its confirm button (Allow, Send
     * or Fill card) only, no Stop, and never ends the pairing; the Kill Switch, the notification's Kill and the volume
     * chord stay where they are. D-06: a card's line no longer promises a fingerprint, and the sheet keeps its arm.
     */
    @Test
    fun theApprovalSheetOffersOnlyDeclineAndItsConfirm() {
        val sheet = source("shell/ConfirmationActivity.kt")
        for (gone in listOf("stopAgent", "onStop:", "onStop =", "TextButton(", "\"Stop\"")) assertFalse(gone, sheet.contains(gone))
        assertEquals(2, Regex("\\bButton\\(").findAll(sheet).count())
        assertTrue(sheet.contains("Button(onDismiss,"))
        assertTrue(sheet.contains("Button(onConfirm,"))
        assertTrue(sheet.contains("Text(ApprovalCopy.DECLINE)"))
        assertEquals("Decline", ApprovalCopy.DECLINE)
        assertTrue(sheet.contains("if (payment) Text(ApprovalCopy.CARD_BODY)"))
        assertEquals("FSB fills the saved card on this phone. You decide whether to pay.", ApprovalCopy.CARD_BODY)
        assertFalse(sheet.contains("biometric", ignoreCase = true))
        assertTrue(sheet.contains("Text(ApprovalCopy.confirm(payment, details))"))
        assertEquals("Fill card", ApprovalCopy.confirm(payment = true, details = "Work card, Visa 4242"))
        assertEquals("Send", ApprovalCopy.confirm(payment = false, details = "Send this message?"))
        assertEquals("Allow", ApprovalCopy.confirm(payment = false, details = "Approve this deletion?"))
        assertEquals("Allow", ApprovalCopy.confirm(payment = false, details = null))
        // Fill card, Send and Allow still arm after 700 ms, and a back press is still a decline.
        assertTrue(sheet.contains("val armAt = SystemClock.elapsedRealtime() + 700"))
        assertTrue(sheet.contains("LaunchedEffect(Unit) { delay(700); armed = true }"))
        assertTrue(sheet.contains("enabled = armed"))
        assertTrue(sheet.substringAfter("override fun handleOnBackPressed() {").substringBefore("}").contains("answer(false)"))
        // The Kill Switch still ends the pairing from the control panel.
        assertTrue(source("shell/ConsentActivity.kt").contains("stopAgent()"))
    }

    private fun source(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/$relative").readText()
    }
}
