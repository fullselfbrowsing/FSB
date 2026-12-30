package com.fullselfbrowsing.phone.vault

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.indicator.VisualSession
import com.fullselfbrowsing.phone.project.LiveTree
import com.fullselfbrowsing.phone.project.VaultField
import com.fullselfbrowsing.phone.project.WindowFilter
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AuditLog
import com.fullselfbrowsing.phone.safety.ConfirmationGate
import com.fullselfbrowsing.phone.safety.PhoneAction
import com.fullselfbrowsing.phone.shell.NoticeCopy
import org.json.JSONObject

internal data class VaultForeground(val app: String, val window: Int)

internal class VaultController(
    private val service: PhoneAccessibilityService,
    private val tree: LiveTree,
    private val foreground: () -> VaultForeground,
    private val locked: () -> Boolean,
    private val showGate: () -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private val gate get() = service.supervisor.gate
    @Volatile private var pending: Fill? = null
    @Volatile var containsFilledSecrets = false
        private set

    val busy: Boolean get() = pending != null

    fun handle(raw: String): HandleResult? {
        val type = EnvelopeCodec.field(raw, "type") ?: return null
        val kind = when (type) {
            "mcp:list-credentials", "mcp:fill-credential" -> VaultKind.Login
            "mcp:list-payments", "mcp:use-payment-method" -> VaultKind.Card
            else -> return null
        }
        val target = foreground()
        if (blocked(target)) return failure("vault_unavailable")
        accessCode(target.app)?.let { code ->
            val tool = type.removePrefix("mcp:").replace('-', '_')
            val effect = if (tool.startsWith("list_")) "read" else "ordinary"
            AppAccess.noteRefusal(target.app, tool, code, effect)
            return failure(code)
        }
        val switches = VaultStore.switches(service)
        if (kind == VaultKind.Login && !switches.agentLogins) return failure("vault_logins_disabled")
        if (kind == VaultKind.Card && !switches.agentCards) return failure("vault_cards_disabled")
        // Listing reads the index, with no prompt. A fill is checked again against the opened file.
        val choices = VaultStore.index(service).agentEntries(target.app, kind)
        if (type.startsWith("mcp:list-")) {
            val key = if (kind == VaultKind.Login) "credentials" else "paymentMethods"
            // Nothing saved is an answer, not a failure: the list is empty, as the extension returns it.
            if (choices.isEmpty()) return HandleResult(true, null, mapOf(key to emptyList<Any>(), "status" to EMPTY_STATUS))
            return HandleResult(true, null, mapOf(key to choices.map { it.metadata(target.app) }))
        }
        if (choices.isEmpty()) return failure("vault_empty")
        val frame = runCatching { JSONObject(raw) }.getOrNull() ?: return failure("invalid_arguments")
        if (frame.optString("type") != type) return failure("invalid_arguments")
        val args = frame.optJSONObject("payload") ?: return failure("invalid_arguments")
        val input = VaultFillInput.parse(args, kind) ?: return failure("invalid_arguments")
        val entry = choices.find { it.id == input.entryId } ?: return failure("vault_entry_unavailable")
        // A card field the agent named that this card does not hold is refused before the sheet.
        // The index knows only which fields a card has; the opened file is checked again.
        val missing = CardField.entries.filter { it in input.fields && it.wire !in entry.has }.map { it.wire }
        if (missing.isNotEmpty()) return failure("vault_field_empty", unfilled = missing)
        val replyId = frame.optString("id").takeIf { it.length in 1..128 } ?: return failure("invalid_arguments")
        val fill = Fill(
            replyId,
            entry,
            target,
            input,
            service.bridge.driver,
            SystemClock.elapsedRealtime() + FILL_TIMEOUT_MS,
        )
        synchronized(this) {
            if (pending != null) return failure("confirmation_pending")
            pending = fill
        }
        // From here the fill's own deadline runs, the probe's wait on the vault thread included.
        main.postDelayed({ finish(fill, "vault_timed_out") }, (fill.deadline - SystemClock.elapsedRealtime()).coerceAtLeast(0))
        // A vault that cannot fill now is refused before any card sheet opens and before a login fill starts, so the
        // owner never approves a card that then cannot fill (review WR-02, A-07). The vault thread checks the screen
        // lock, the stored version and the key, and initializes the key's cipher with no prompt: no value is read.
        // A fill no longer live, a lock among the reasons, answers vault_unavailable whatever the probe found: below
        // API 33 a lock the Keystore reports only by its code reads as unreadable there (review IN-07).
        VaultStore.probeFill(service) { code ->
            if (code == null) begin(fill) else finish(fill, if (!live(fill)) "vault_unavailable" else code)
        }
        return HandleResult(false, null, hold = true)
    }

    private fun begin(fill: Fill) {
        if (!live(fill)) return finish(fill, "vault_unavailable")
        if (foreground() != fill.target) return finish(fill, "manual_entry_required")
        val decision = service.supervisor.decide(PhoneAction(
            tool = "vault_fill",
            packageName = fill.target.app,
            params = mapOf("locked" to locked(), "pairingLost" to service.bridge.linkLost),
        ))
        if (!decision.success) return finish(fill, decision.code)
        if (!checkFields(fill)) return finish(fill, "manual_entry_required")
        fill.bypassed = fill.entry.kind == VaultKind.Card && service.supervisor.bypassing
        if (fill.entry.kind == VaultKind.Card && !fill.bypassed) {
            fill.waitingForApproval = true
            // The card as FSB's approval names it, its title with its brand and last four, then the other fields
            // this fill types.
            val details = cardApprovalDetails(fill.entry, fill.input.fields.keys)
            gate.open("use_payment_method", fill.target.app, fill.input.ref, details)
            try {
                showGate()
            } catch (_: RuntimeException) {
                finish(fill, "vault_approval_unavailable")
            }
        } else {
            // A login fills as FSB's extension fills it, with no prompt: the vault thread opens the file. So does a card
            // while Bypass permissions is on.
            open(fill)
        }
    }

    fun resolvePayment(approved: Boolean): Boolean {
        val fill = pending?.takeIf { it.waitingForApproval } ?: return false
        fill.waitingForApproval = false
        if (approved && gate.consumeApproval("use_payment_method", fill.target.app, fill.input.ref) && live(fill)) {
            fill.approved = true
            // The owner's tap on the sheet is the card's one consent; the file opens with no fingerprint.
            open(fill)
        } else {
            // A timeout or a closed prompt is not the owner's no (review IN-04). An approval the fill can no longer
            // use stays declined.
            fill.answer = if (approved) ConfirmationGate.DECLINED else gate.closedAs
            finish(fill, "vault_approval_denied")
        }
        return true
    }

    /**
     * Opens the vault file on the vault thread, which computes the key there with no prompt, and checks the fill
     * against it: the file decides, not the index. A fill never makes a key: with none stored there is nothing to
     * open. Only the values this fill types come back; the key and the database stay on that thread and are dropped
     * there. A failure answers its code through fillCode, or vault_unavailable once the fill is no longer live: a
     * locked phone is never a lost key.
     */
    private fun open(fill: Fill) {
        val id = fill.entry.id
        val kind = fill.entry.kind
        val app = fill.target.app
        val wantUsername = fill.input.usernameRef != null
        val wanted = fill.input.fields.keys
        VaultStore.runUnprompted(service, write = false, op = { db ->
            OpResult(fillCheck(VaultFile.views(db), id, kind, app, VaultStore.switches(service),
                wantUsername, wanted))
        }) { outcome ->
            val check = when (outcome) {
                is Outcome.Done -> outcome.value
                // A fill that stopped being live while the vault thread worked, a lock among the reasons, answers as
                // a locked phone does: below API 33 the Keystore's lock error reads as unreadable (review IN-07).
                is Outcome.Failed ->
                    return@runUnprompted finish(fill, if (!live(fill)) "vault_unavailable" else fillCode(outcome.failure))
            }
            when (check) {
                FillCheck.Missing -> finish(fill, "vault_entry_unavailable")
                FillCheck.LoginsOff -> finish(fill, "vault_logins_disabled")
                FillCheck.CardsOff -> finish(fill, "vault_cards_disabled")
                is FillCheck.Empty -> finish(fill, "vault_field_empty", check.unfilled)
                is FillCheck.Ready -> awaitForeground(fill, check.values, SystemClock.elapsedRealtime() + FOREGROUND_TIMEOUT_MS)
            }
        }
    }

    fun disconnect() {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            pending?.let { finish(it, "device_disconnected") }
        } else {
            main.post { pending?.takeUnless(::live)?.let { finish(it, "device_disconnected") } }
        }
    }

    private fun awaitForeground(fill: Fill, values: FillValues, returnBy: Long) {
        if (!live(fill)) return finish(fill, "vault_unavailable")
        val current = foreground()
        if (current == fill.target) {
            service.bridge.withSession(fill.generation) { apply(fill, values) } ?: finish(fill, "device_disconnected")
            return
        }
        if (SystemClock.elapsedRealtime() >= returnBy) return finish(fill, "manual_entry_required")
        main.postDelayed({ awaitForeground(fill, values, returnBy) }, 50)
    }

    private fun apply(fill: Fill, values: FillValues) {
        if (!checkFields(fill)) return finish(fill, "manual_entry_required")
        val success = runCatching {
            val username = values.username
            val value = values.secret
            if (!live(fill) || foreground() != fill.target) return@runCatching false
            containsFilledSecrets = true
            val kind = if (fill.entry.kind == VaultKind.Login) VaultField.Password else VaultField.CardNumber
            // Every value of a card is remembered for redaction before the first one is typed.
            if (kind == VaultField.CardNumber) {
                rememberCard(service.secrets, values)
            } else {
                service.secrets.rememberVaultValue(value)
            }
            val userRef = fill.input.usernameRef
            val tool = if (kind == VaultField.Password) "fill_credential" else "use_payment_method"
            if (userRef != null) {
                service.secrets.rememberVaultValue(username)
                if (!write(fill, userRef, VaultField.Username, username)) return@runCatching false
                service.recordManualStep(fill.target.app, tool)
            }
            val filled = write(fill, fill.input.ref, kind, value)
            if (filled && userRef == null) service.recordManualStep(fill.target.app, tool)
            // Then a card's other fields, in CardField order, stopping at the first that cannot be typed.
            filled && CardField.entries.filter { it in values.extras }.all { field ->
                val ref = fill.input.fields[field] ?: return@all false
                write(fill, ref, fieldKind(field), values.extras.getValue(field))
            }
        }.getOrDefault(false)
        finish(fill, if (success) null else "manual_entry_required")
    }

    private fun checkFields(fill: Fill): Boolean {
        val kind = if (fill.entry.kind == VaultKind.Login) VaultField.Password else VaultField.CardNumber
        val target = fill.target
        if (!tree.vaultField(fill.input.ref, target.app, target.window, kind)) return false
        for ((field, ref) in fill.input.fields) {
            if (!tree.vaultField(ref, target.app, target.window, fieldKind(field))) return false
        }
        val user = fill.input.usernameRef ?: return true
        return tree.vaultField(user, target.app, target.window, VaultField.Username)
    }

    private fun write(fill: Fill, ref: String, kind: VaultField, value: String): Boolean =
        live(fill) && foreground() == fill.target &&
            service.screenRefusal() == null &&
            tree.vaultField(ref, fill.target.app, fill.target.window, kind, value)

    /** A card that Bypass permissions fills with no sheet is live only while the owner leaves that on. */
    private fun live(fill: Fill): Boolean =
        pending === fill && SystemClock.elapsedRealtime() < fill.deadline &&
            service.bridge.linkUp(fill.generation) && (!fill.bypassed || service.supervisor.bypassing) &&
            !service.supervisor.selfDisabled && !service.pauseLatch.paused && !locked()

    private fun blocked(target: VaultForeground): Boolean =
        target.app == WindowFilter.OWN_PACKAGE || locked() || service.bridge.linkLost || service.supervisor.selfDisabled

    private fun finish(fill: Fill, error: String?, unfilled: List<String>? = null) {
        synchronized(this) {
            if (pending !== fill) return
            pending = null
        }
        if (error !in AppAccess.ACCESS_CODES) audit(fill, error)
        if (fill.waitingForApproval) gate.cancel()
        if (service.bridge.linkUp(fill.generation)) {
            val result = if (error == null) {
                HandleResult(true, null, mapOf("filled" to true))
            } else failure(error, unfilled)
            if (error == null) service.badge.finish(VisualSession.Result.DONE)
            else service.badge.finish(VisualSession.Result.STOPPED, NoticeCopy.PILL_FILL_STOPPED)
            service.bridge.sendResult(fill.replyId, result, fill.generation)
        }
    }

    /**
     * The fill's one audit row: the app, the tool, the effect kind, the consent and the outcome. Never the entry
     * id, the username, a masked value or a field name. An access refusal was written where it was noted.
     */
    private fun audit(fill: Fill, error: String?) {
        val login = fill.entry.kind == VaultKind.Login
        val consent = when {
            // The fill ended while its approval was still open: no one declined it (review IN-04).
            fill.waitingForApproval ->
                if (error == "vault_timed_out") ConfirmationGate.TIMEOUT else ConfirmationGate.CANCELLED
            error == "vault_approval_denied" -> fill.answer ?: ConfirmationGate.DECLINED
            fill.approved -> ConfirmationGate.APPROVED
            fill.bypassed -> AuditLog.BYPASSED
            else -> "auto"
        }
        AuditLog.current?.record(
            fill.target.app,
            if (login) "fill_credential" else "use_payment_method",
            if (login) "ordinary" else "purchase",
            consent = consent,
            outcome = error ?: "ok",
        )
    }

    /** unfilled names the empty fields of a vault_field_empty refusal. Names only, never a value. */
    private fun failure(code: String, unfilled: List<String>? = null): HandleResult {
        val status = when (code) {
            "vault_empty" -> EMPTY_STATUS
            "manual_entry_required" -> "fill stopped, enter the value on the phone"
            else -> null
        }
        val payload = if (unfilled == null) mapOf("status" to status) else mapOf("status" to status, "unfilled" to unfilled)
        return HandleResult(false, code, payload)
    }

    private data class Fill(
        val replyId: String,
        val entry: IndexEntry,
        val target: VaultForeground,
        val input: VaultFillInput,
        val generation: Long,
        val deadline: Long,
        var waitingForApproval: Boolean = false,
        var approved: Boolean = false,
        /** A card that Bypass permissions fills with no sheet. */
        var bypassed: Boolean = false,
        /** How the card's approval closed when it did not approve, for the audit row. */
        var answer: String? = null,
    )

    internal companion object {
        private const val FILL_TIMEOUT_MS = 40_000L
        private const val FOREGROUND_TIMEOUT_MS = 2_000L
        const val EMPTY_STATUS = "none saved for this app"

        /**
         * Why the vault answers nothing for [app], or null when it may: app_off or app_ask for an app the owner set to
         * Off or Ask. App access no longer answers no_go (quick task 261216-pn4), so there is nothing to map.
         */
        fun accessCode(app: String): String? = AppAccess.answer(app)
    }
}

/** fields maps a card's other fields to their refs, in CardField order. A login has none. */
internal data class VaultFillInput(
    val entryId: String,
    val ref: String,
    val usernameRef: String?,
    val fields: Map<CardField, String> = emptyMap(),
) {
    companion object {
        private val uuid = Regex("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
        private val nodeRef = Regex("e[1-9][0-9]{0,8}")

        fun parse(args: JSONObject, kind: VaultKind): VaultFillInput? {
            val idField = if (kind == VaultKind.Login) "credential_id" else "payment_method_id"
            val allowed = if (kind == VaultKind.Login) setOf(idField, "ref", "username_ref") else setOf(idField, "ref", "fields")
            if (args.keys().asSequence().any { it !in allowed }) return null
            val id = (args.opt(idField) as? String)?.takeIf(uuid::matches) ?: return null
            val ref = (args.opt("ref") as? String)?.takeIf(nodeRef::matches) ?: return null
            val user = if (args.has("username_ref")) {
                (args.opt("username_ref") as? String)?.takeIf { nodeRef.matches(it) && it != ref } ?: return null
            } else null
            val fields = if (args.has("fields")) cardFields(args.opt("fields"), ref) ?: return null else emptyMap()
            return VaultFillInput(id, ref, user, fields)
        }

        /** The server's validCardFields: 1 to 10 known keys, each on its own ref, none on the number's ref. */
        private fun cardFields(value: Any?, ref: String): Map<CardField, String>? {
            val map = value as? JSONObject ?: return null
            val keys = map.keys().asSequence().toList()
            if (keys.isEmpty() || keys.size > CardField.entries.size) return null
            val named = HashMap<CardField, String>()
            val seen = hashSetOf(ref)
            for (key in keys) {
                val field = CardField.ofWire(key) ?: return null
                val target = (map.opt(key) as? String)?.takeIf(nodeRef::matches) ?: return null
                if (!seen.add(target)) return null
                named[field] = target
            }
            return CardField.entries.filter { it in named }.associateWith { named.getValue(it) }
        }
    }
}
