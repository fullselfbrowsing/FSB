package com.fullselfbrowsing.phone.capability

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AuditLog
import com.fullselfbrowsing.phone.safety.ConfirmationGate
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.PhoneAction
import com.fullselfbrowsing.phone.shell.ConfirmationActivity
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

internal data class CapabilityForeground(val packageName: String, val windowId: Int)

internal class CapabilityController(
    private val service: PhoneAccessibilityService,
    private val foreground: () -> CapabilityForeground,
    private val locked: () -> Boolean,
    private val showGate: () -> Unit,
) {
    private val catalog = CapabilityCatalog(service)
    private val main = Handler(Looper.getMainLooper())
    private val inFlight = AtomicBoolean()
    @Volatile private var offeredReply: ReplyGrant? = null
    private var pending: Pending? = null
    private val supervisor get() = service.supervisor
    private val gate get() = supervisor.gate

    val busy: Boolean get() = inFlight.get()

    fun accept(reply: ReplyGrant): Boolean {
        if (busy || gate.isPending || supervisor.selfDisabled || locked() ||
            !connected(reply.generation) || !reply.isValid(service)
        ) return false
        offeredReply = reply
        return true
    }

    fun handle(raw: String): HandleResult? {
        val type = EnvelopeCodec.field(raw, "type")
        if (type != SEARCH && type != INVOKE) return null
        val envelope = runCatching { JSONObject(raw) }.getOrNull() ?: return failure("invalid_arguments")
        val payload = envelope.optJSONObject("payload") ?: return failure("invalid_arguments")
        val generation = service.bridge.driver
        if (locked() || !connected(generation) || supervisor.selfDisabled) return failure("capability_unavailable")
        if (type == SEARCH) {
            val origin = foreground().packageName
            return search(payload, origin, generation)
        }
        val slug = (payload.opt("slug") as? String)?.takeIf { it.matches(slugPattern) }
            ?: return failure("invalid_arguments")
        val params = payload.optJSONObject("params")
        if (payload.has("params") && params == null) return failure("invalid_arguments")
        val id = envelope.opt("id") as? String ?: return failure("invalid_arguments")
        if (!inFlight.compareAndSet(false, true)) return failure("confirmation_pending")
        val request = Request(id, generation, slug, params)
        main.post { prepare(request) }
        return HandleResult(false, "confirmation_pending", hold = true)
    }

    private fun search(payload: JSONObject, foreground: String, generation: Long): HandleResult {
        val query = (payload.opt("query") as? String)?.takeIf { it.length <= 250 }
            ?: return failure("invalid_arguments")
        val serviceName = payload.optString("service").ifBlank { payload.optString("origin") }.ifBlank { null }
        if (serviceName != null && !packageNamePattern.matches(serviceName)) return failure("invalid_arguments")
        val limit = payload.optInt("topN", 5).coerceIn(1, 5)
        val matches = catalog.search(query, serviceName, foreground, activeReply(generation)).take(limit)
        return HandleResult(true, null, mapOf("results" to matches.map { it.descriptor() }))
    }

    private fun prepare(request: Request) {
        if (!connected(request.generation) || locked() || supervisor.selfDisabled || supervisor.latch.paused) {
            complete(request, failure("capability_unavailable"))
            return
        }
        if (gate.refresh() || ConfirmationActivity.isShowing()) {
            complete(request, failure("confirmation_pending"))
            return
        }
        val source = foreground()
        // An Off or Ask app in front may still reach an Auto app's capability: that leaves the app. The target
        // is checked next.
        if (source.packageName == service.packageName || source.windowId == 0) {
            complete(request, failure("capability_unavailable"))
            return
        }
        val reply = activeReply(request.generation)
        val definition = catalog.describe(request.slug, reply)
        if (definition == null) {
            val code = when {
                request.slug.startsWith("remote-input.") -> "remote_input_unavailable"
                request.slug.startsWith("shortcut.") -> "app_shortcut_unavailable"
                else -> "capability_not_found"
            }
            complete(request, failure(code))
            return
        }
        CapabilityCatalog.targetRefusal(definition)?.let { code ->
            AppAccess.noteRefusal(definition.service, TOOL, code, "unsure")
            complete(request, failure(code))
            return
        }
        val audited = Audited(definition.service, "unsure", "auto")
        val parameter = definition.parseParameter(request.params)
        if (parameter == null) {
            complete(request, failure("invalid_arguments"), audited)
            return
        }
        val resolved = runCatching { catalog.resolve(definition, parameter, reply) }.getOrNull()
        if (resolved == null) {
            complete(request, failure(unavailable(definition)), audited)
            return
        }
        service.screenRefusal()?.let {
            complete(request, failure(it), audited)
            return
        }
        val approval = Pending(
            request, definition, parameter, resolved.identity, resolved.details, source,
            UUID.randomUUID().toString(), SystemClock.elapsedRealtime() + APPROVAL_MS, resolved.effect,
        )
        val decision = supervisor.decide(action(approval, resolved))
        if (decision.bypassed != null) {
            // Bypass permissions: no sheet to wait for, and every check an approved one meets still runs.
            val unasked = approval.copy(consent = AuditLog.BYPASSED)
            pending = unasked
            resumeAfterDismissal(unasked)
            return
        }
        if (decision.code != "confirmation_pending" || gate.pendingTool != TOOL) {
            // A capability asks the owner or is bypassed, so a decision that lets it through as ordinary is refused too.
            complete(request, failure(if (decision.success) "confirmation_required" else decision.code), audited)
            return
        }
        pending = approval
        if (runCatching(showGate).isFailure) {
            gate.cancel()
            return
        }
        main.postDelayed({
            if (pending === approval && gate.pendingTool == TOOL) gate.timeOut()
        }, APPROVAL_MS)
    }

    fun resolveApproval(approved: Boolean): Boolean {
        val approval = pending ?: return false
        if (!approved || !gate.matches(TOOL, approval.definition.service, approval.ref)) {
            gate.clearApproval()
            // A timeout or a closed prompt is not the owner's no (review IN-04). An approval that does not match
            // this call stays declined.
            val consent = if (approved) ConfirmationGate.DECLINED else gate.closedAs
            complete(approval.request, failure("confirmation_denied"), approval.audited(consent))
        } else {
            resumeAfterDismissal(approval)
        }
        return true
    }

    private fun resumeAfterDismissal(approval: Pending) {
        if (pending !== approval) return
        if (SystemClock.elapsedRealtime() >= approval.expiresAt ||
            !connected(approval.request.generation) || locked() || supervisor.selfDisabled || supervisor.latch.paused
        ) {
            gate.clearApproval()
            complete(approval.request, failure("approval_expired"), approval.audited())
            return
        }
        val current = foreground()
        if (current.packageName == service.packageName || ConfirmationActivity.isShowing()) {
            main.postDelayed({ resumeAfterDismissal(approval) }, 50)
            return
        }
        if (current != approval.source) {
            gate.clearApproval()
            complete(approval.request, failure("foreground_changed"), approval.audited())
            return
        }
        service.bridge.withSession(approval.request.generation) { execute(approval) }
            ?: complete(approval.request, failure("device_disconnected"), approval.audited())
    }

    private fun execute(approval: Pending) {
        val request = approval.request
        val audited = approval.audited()
        val reply = activeReply(request.generation)
        val resolved = runCatching { catalog.resolve(approval.definition, approval.parameter, reply) }.getOrNull()
        if (resolved == null || resolved.identity != approval.targetIdentity || resolved.details != approval.details) {
            gate.clearApproval()
            complete(request, failure(unavailable(approval.definition)), audited)
            return
        }
        val screenError = service.screenRefusal()
        // The owner may have turned Bypass permissions off while this waited for FSB to leave the front.
        val allowed = if (approval.consent == AuditLog.BYPASSED) supervisor.bypassing
            else gate.matches(TOOL, approval.definition.service, approval.ref)
        if (screenError != null || !allowed) {
            gate.clearApproval()
            complete(request, failure(screenError ?: "confirmation_required"), audited)
            return
        }
        val decision = supervisor.decide(action(approval, resolved))
        if (!decision.success) {
            gate.clearApproval()
            complete(request, failure(decision.code), audited)
            return
        }
        if (foreground() != approval.source || !connected(request.generation) ||
            locked() || supervisor.selfDisabled || supervisor.latch.paused
        ) {
            complete(request, failure("capability_unavailable"), audited)
            return
        }
        if (resolved.effect == Effect.Send) offeredReply = null
        val dispatched = runCatching(resolved.launch).isSuccess
        val result = if (dispatched) {
            // The owner may have taken longer to approve it than a quiet overlay stays.
            service.badge.noteWork()
            service.recordManualStep(approval.definition.service, TOOL)
            HandleResult(true, null, mapOf("slug" to approval.definition.slug, "service" to approval.definition.service))
        } else failure(unavailable(approval.definition))
        complete(request, result, audited)
    }

    fun disconnect() {
        offeredReply = null
        val generation = service.bridge.driver
        main.post {
            val approval = pending?.takeIf { it.request.generation == generation } ?: return@post
            if (gate.pendingTool == TOOL) {
                gate.cancel()
            } else {
                gate.clearApproval()
                complete(approval.request, failure("device_disconnected"), approval.audited())
            }
        }
    }

    private fun action(approval: Pending, resolved: ResolvedCapability) = PhoneAction(
        tool = TOOL,
        packageName = approval.definition.service,
        ref = approval.ref,
        effect = resolved.effect,
        confirmationDetails = approval.details,
        params = mapOf("locked" to locked(), "pairingLost" to !connected(approval.request.generation)),
    )

    private fun connected(generation: Long): Boolean =
        service.bridge.linkUp(generation) &&
            (generation == BridgeClient.LOCAL || (generation > 0 && service.bridge.reconnectAuth().ok))

    private fun activeReply(generation: Long): ReplyGrant? =
        offeredReply?.takeIf { it.generation == generation && it.isValid(service) }

    /**
     * The single exit of every invoke. Once the capability is known, [audited] writes its one audit row. An access
     * refusal was already written where it was noted, so it is not written twice.
     */
    private fun complete(request: Request, result: HandleResult, audited: Audited? = null) {
        pending = null
        inFlight.set(false)
        service.bridge.sendResult(request.id, result, request.generation)
        if (audited != null && result.errorCode !in AppAccess.ACCESS_CODES) {
            AuditLog.current?.record(
                audited.service,
                AuditLog.capabilityTool(request.slug),
                audited.effect,
                consent = audited.consent,
                outcome = result.errorCode ?: "ok",
                capability = true,
            )
        }
    }

    private fun unavailable(definition: Capability): String = CapabilityCatalog.unavailableCode(definition)

    private data class Request(val id: String, val generation: Long, val slug: String, val params: JSONObject?)
    private data class Pending(
        val request: Request,
        val definition: Capability,
        val parameter: String,
        val targetIdentity: String,
        val details: String,
        val source: CapabilityForeground,
        val ref: String,
        val expiresAt: Long,
        val effect: Effect,
        /** Who let it run, for its audit row: the owner on the sheet, or Bypass permissions. */
        val consent: String = ConfirmationGate.APPROVED,
    ) {
        fun audited(consent: String = this.consent) = Audited(definition.service, effect.name.lowercase(), consent)
    }

    /** What an invoke's audit row names besides its tool and outcome: never the shortcut's label or id. */
    private data class Audited(val service: String, val effect: String, val consent: String)

    private companion object {
        const val SEARCH = "mcp:capabilities-search"
        const val INVOKE = "mcp:capabilities-invoke"
        const val TOOL = "invoke_capability"
        const val APPROVAL_MS = 35_000L
        val slugPattern = Regex("[a-zA-Z0-9_.-]{1,180}")
        fun failure(code: String) = HandleResult(false, code)
    }
}
