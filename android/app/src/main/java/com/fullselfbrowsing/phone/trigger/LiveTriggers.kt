package com.fullselfbrowsing.phone.trigger

import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.project.WindowFilter
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.PasswordMask
import com.fullselfbrowsing.phone.safety.TypedSecrets
import org.json.JSONObject
import java.util.UUID

internal class LiveTriggers(
    private val refs: RefTable,
    private val secrets: TypedSecrets,
    /**
     * The owner's answer for a watched app: app_off, app_ask, or null for Auto. A watch whose app the owner has set to
     * Off or Ask since it was armed stops at its next evaluation and reports nothing more (review WR-02).
     */
    private val access: (String) -> String? = AppAccess::answer,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val watches = LinkedHashMap<String, Watch>()

    @Synchronized
    fun arm(pkg: String, nodes: List<UiNode>, input: JSONObject): HandleResult {
        expire()
        if (input.optString("watch", "live-observe") != "live-observe") return failure("watch_not_supported")
        if (!input.optBoolean("detached", true)) return failure("blocking_watch_not_supported")
        val condition = input.optJSONObject("condition")?.let { TriggerCondition.parse(it) }
            ?: return failure("invalid_condition")
        val id = input.optString("trigger_id").ifBlank { UUID.randomUUID().toString() }
        if (!validId.matches(id)) return failure("invalid_trigger_id")
        if (id in watches) return failure("trigger_id_in_use")
        if (watches.values.count { it.active } >= ACTIVE_LIMIT) return failure("trigger_cap")
        val selector = input.optString("selector")
        val candidates = nodesFor(pkg, nodes)
        val target = if (refPattern.matches(selector)) {
            val key = refs.keyFor(selector) ?: return failure("refStale")
            val located = refs.locate(nodes, key)
            candidates.firstOrNull { it === located }
        } else {
            candidates.singleOrNull { it.resourceId == selector && selector.isNotBlank() }
        } ?: return failure("locator_unavailable")
        val locator = when {
            !target.uniqueId.isNullOrBlank() -> Locator(target.uniqueId, true)
            target.resourceId.isNotBlank() -> Locator(target.resourceId, false)
            else -> return failure("stable_locator_required")
        }
        val extract = input.optString("extract", "text")
        val attribute = input.optString("attribute", input.optString("attrName"))
        if (extract !in setOf("text", "number", "attribute") ||
            extract == "attribute" && attribute !in setOf("text", "content_description", "checked", "selected", "enabled")
        ) return failure("invalid_extraction")
        val baseline = extract(target, extract, attribute, otpWindows(candidates)) ?: return failure("locator_unavailable")
        val timeout = input.optLong("timeout_ms", DEFAULT_TIMEOUT)
        if (timeout !in 1..MAX_TIMEOUT) return failure("invalid_timeout")
        while (watches.size >= HISTORY_LIMIT) {
            val firstTerminal = watches.values.firstOrNull { !it.active } ?: break
            watches.remove(firstTerminal.id)
        }
        val watch = Watch(id, pkg, locator, extract, attribute, baseline, condition, now() + timeout,
            input.optBoolean("rearm_on_fire"))
        watches[id] = watch
        return ok(watch.payload() + mapOf("outcome" to "detached", "detached" to true))
    }

    @Synchronized
    fun onContentChanged(pkg: String, nodes: List<UiNode>) {
        expire()
        val active = watches.values.filter { it.active && it.pkg == pkg }
        if (active.isEmpty()) return
        val candidates = nodesFor(pkg, nodes)
        val otpWindows = otpWindows(candidates)
        for (watch in active) {
            val node = candidates.singleOrNull {
                if (watch.locator.unique) it.uniqueId == watch.locator.value
                else it.resourceId == watch.locator.value
            } ?: continue
            val value = extract(node, watch.extract, watch.attribute, otpWindows) ?: continue
            val satisfied = watch.condition.evaluate(watch.baseline, value) ?: continue
            if (satisfied && !watch.satisfied) {
                watch.fires++
                watch.lastFired = now()
                if (!watch.rearm) watch.status = "fired"
                watch.baseline = value
                watch.satisfied = watch.condition.evaluate(value, value) == true
            } else {
                watch.satisfied = satisfied
            }
        }
    }

    /** Whether any watch is still waiting for its change. */
    @Synchronized
    fun watching(): Boolean {
        expire()
        return watches.values.any { it.active }
    }

    @Synchronized
    fun hasActive(pkg: String): Boolean {
        expire()
        return watches.values.any { it.active && it.pkg == pkg }
    }

    @Synchronized
    fun clear() {
        watches.clear()
    }

    @Synchronized
    fun status(id: String): HandleResult {
        expire()
        return watches[id]?.let { ok(it.payload()) } ?: failure("trigger_not_found")
    }

    @Synchronized
    fun stop(id: String): HandleResult {
        expire()
        val watch = watches[id] ?: return ok(mapOf("trigger_id" to id, "stopped" to false))
        if (watch.active) watch.status = "stopped"
        return ok(watch.payload())
    }

    @Synchronized
    fun list(input: JSONObject): HandleResult {
        expire()
        val filter = input.optString("status")
        val includeTerminal = input.optBoolean("include_terminal") || filter.isNotBlank()
        return ok(mapOf("triggers" to watches.values.asSequence()
            .filter { includeTerminal || it.active }
            .filter { filter.isBlank() || it.status == filter }
            .map { it.payload() }.toList()))
    }

    /** Every evaluation starts here: a watch past its deadline times out, and one on an app now Off or Ask stops. */
    private fun expire() {
        val time = now()
        for (watch in watches.values) {
            if (!watch.active) continue
            if (time >= watch.deadline) {
                watch.status = "timed_out"
                continue
            }
            access(watch.pkg)?.let { code ->
                watch.status = "stopped"
                watch.stoppedBy = code
            }
        }
    }

    private fun nodesFor(pkg: String, nodes: List<UiNode>): List<UiNode> = buildList {
        fun walk(node: UiNode) {
            if (!WindowFilter.keep(node) || node.packageName != pkg) return
            // A box that is not on screen can hold what is (ScreenCapture).
            if (node.visible) add(node)
            node.children.forEach(::walk)
        }
        nodes.forEach(::walk)
    }

    private fun otpWindows(nodes: List<UiNode>): Set<Int> = nodes.asSequence()
        .filter { node ->
            val id = node.resourceId.substringAfterLast('/').replace('_', ' ')
            PasswordMask.matchesOtp(MaskNode(node.text, node.hint, node.contentDescription)) ||
                PasswordMask.matchesOtp(MaskNode(id))
        }
        .map { it.windowId }.toSet()

    private fun extract(node: UiNode, mode: String, attribute: String, otpWindows: Set<Int>): String? {
        val sensitiveInput = node.editable || node.className.endsWith("EditText") || node.windowId in otpWindows
        if (sensitiveInput && (PasswordMask.looksLikeCode(node.text) || PasswordMask.looksLikeCode(node.contentDescription))) {
            return null
        }
        val masked = PasswordMask.maskNode(node, secrets, otpContext = sensitiveInput)
        if (masked.text != node.text || masked.hint != node.hint ||
            masked.contentDescription != node.contentDescription || masked.password
        ) return null
        val value = if (mode != "attribute") node.text.ifBlank { node.contentDescription } else when (attribute) {
            "content_description" -> node.contentDescription
            "checked" -> Projector.controlOf(node).checked.toString()
            "selected" -> (node.selected || Projector.controlOf(node).selected).toString()
            "enabled" -> (node.enabled && Projector.controlOf(node).enabled).toString()
            else -> node.text
        }
        return value.trim().take(2_048)
    }

    private data class Locator(val value: String, val unique: Boolean)

    private data class Watch(
        val id: String,
        val pkg: String,
        val locator: Locator,
        val extract: String,
        val attribute: String,
        var baseline: String,
        val condition: TriggerCondition,
        val deadline: Long,
        val rearm: Boolean,
        var status: String = "armed",
        var satisfied: Boolean = false,
        var fires: Int = 0,
        var lastFired: Long? = null,
        /** The access code that stopped this watch, or null when it was not stopped by the owner's mode. */
        var stoppedBy: String? = null,
    ) {
        val active get() = status == "armed"

        fun payload(): Map<String, Any?> = mapOf(
            "trigger_id" to id,
            "package" to pkg,
            "watch" to "live-observe",
            "status" to status,
            "fire_count" to fires,
            "last_event" to lastFired?.let { mapOf("timestamp" to it, "matched" to true) },
        ) + (stoppedBy?.let { code -> mapOf("stopped_reason" to code, "note" to STOPPED_FOR_ACCESS) } ?: emptyMap())
    }

    companion object {
        private const val ACTIVE_LIMIT = 8
        private const val HISTORY_LIMIT = 64
        private const val DEFAULT_TIMEOUT = 120_000L
        private const val MAX_TIMEOUT = 240_000L
        private val validId = Regex("[A-Za-z0-9_-]{1,80}")
        const val STOPPED_FOR_ACCESS = "The phone's owner set this app to Off or Ask in FSB on the phone, so the " +
            "phone stopped this watch and reports nothing more from it."
        private val refPattern = Regex("e[1-9][0-9]{0,9}")
        private fun ok(data: Map<String, Any?>) = HandleResult(true, null, data)
        private fun failure(code: String) = HandleResult(false, code)
    }
}
