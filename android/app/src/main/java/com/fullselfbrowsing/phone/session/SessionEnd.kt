package com.fullselfbrowsing.phone.session

import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.bridge.HandleResult
import org.json.JSONObject

/**
 * Why a protected session ended (quick task 261216-j18, D-04 and D-05). [wire] is the name the agent reads in
 * `reason`. An [Kind.INTERRUPTION] needs the owner's Resume agent; a [Kind.CLEAN] end and an [Kind.AUTH] timeout do
 * not, when the lock is confirmed.
 */
internal enum class Reason(val wire: String, val kind: Kind) {
    UNEXPECTED_TOUCH("unexpected_touch", Kind.INTERRUPTION),

    /** Only read, from an end an earlier build stored. A gesture is refused and ends nothing since 261221-5vr. */
    GESTURE_REQUIRED("gesture_required", Kind.INTERRUPTION),
    APPROVAL_REQUIRED("approval_required", Kind.INTERRUPTION),
    CONNECTION_LOST("connection_lost", Kind.INTERRUPTION),
    ANOTHER_AGENT("another_agent", Kind.INTERRUPTION),
    PROTECTION_UNAVAILABLE("protection_unavailable", Kind.INTERRUPTION),
    SCREEN_OFF("screen_off", Kind.INTERRUPTION),
    SERVICE_RESTART("service_restart", Kind.INTERRUPTION),
    IDLE_TIMEOUT("idle_timeout", Kind.CLEAN),
    TASK_COMPLETE("task_complete", Kind.CLEAN),
    TASK_FAILED("task_failed", Kind.CLEAN),
    AUTHENTICATION_TIMEOUT("authentication_timeout", Kind.AUTH);

    enum class Kind { INTERRUPTION, CLEAN, AUTH }

    companion object {
        fun ofWire(wire: String?): Reason? = entries.firstOrNull { it.wire == wire }
    }
}

/**
 * How a protected session ended, in the fixed shape the agent reads (D-05, C5, C6, C10): `status`, `reason`,
 * `device_locked`, `resume_required` and, only when the lock could not be confirmed, `lock_error`. [lockVerified] is
 * true only after FSB read the phone as locked again; `device_locked` is never true without that check.
 *
 * [agent] is the agent the session was bound to. The `device:interruption` frame names it, so the server keeps the
 * alert for that agent only (C3). Nothing here holds a touch, a credential or anything read from the screen.
 */
internal data class SessionEnd(val reason: Reason, val lockVerified: Boolean, val at: Long, val agent: String?) {
    /** "interrupted" for an interruption or an unconfirmed lock, else "locked". */
    val status: String get() = if (reason.kind == Reason.Kind.INTERRUPTION || !lockVerified) INTERRUPTED else LOCKED

    val deviceLocked: Boolean get() = lockVerified

    val resumeRequired: Boolean get() = status == INTERRUPTED

    val lockError: String? get() = if (lockVerified) null else LOCK_NOT_CONFIRMED

    /** The code a call ended by this session is answered with. */
    val errorCode: String get() = if (lockVerified) reason.wire else LOCK_NOT_CONFIRMED

    /** The fixed keys, in order. */
    fun fields(): Map<String, Any> {
        val fields = LinkedHashMap<String, Any>()
        fields["status"] = status
        fields["reason"] = reason.wire
        fields["device_locked"] = deviceLocked
        fields["resume_required"] = resumeRequired
        lockError?.let { fields["lock_error"] = it }
        return fields
    }

    /** The answer to a call this end closes. Never a success. */
    fun result(): HandleResult = HandleResult(false, errorCode, fields())

    /** The `device:interruption` envelope: the fixed keys, `at` and `agent`. Null when no agent is known. */
    fun frameJson(): String? {
        val bound = agent ?: return null
        val payload = buildString {
            append("{\"status\":\"").append(status).append('"')
            append(",\"reason\":\"").append(reason.wire).append('"')
            append(",\"device_locked\":").append(deviceLocked)
            append(",\"resume_required\":").append(resumeRequired)
            lockError?.let { append(",\"lock_error\":\"").append(it).append('"') }
            append(",\"at\":").append(at)
            append(",\"agent\":\"").append(EnvelopeCodec.escape(bound)).append('"')
            append('}')
        }
        return EnvelopeCodec.encode("interruption-$at", FRAME, payload)
    }

    /** The stored form, read back by [decode]. */
    fun encode(): String {
        val json = JSONObject()
        json.put("reason", reason.wire)
        json.put("lockVerified", lockVerified)
        json.put("at", at)
        agent?.let { json.put("agent", it) }
        return json.toString()
    }

    companion object {
        const val FRAME = "device:interruption"
        const val LOCK_NOT_CONFIRMED = "lock_not_confirmed"
        const val INTERRUPTED = "interrupted"
        const val LOCKED = "locked"

        /** Null for a missing, damaged or unknown record. */
        fun decode(text: String?): SessionEnd? {
            if (text == null) return null
            return runCatching {
                val json = JSONObject(text)
                val reason = Reason.ofWire(json.opt("reason") as? String) ?: return null
                val verified = json.opt("lockVerified") as? Boolean ?: return null
                val at = when (val raw = json.opt("at")) {
                    is Int -> raw.toLong()
                    is Long -> raw
                    else -> return null
                }
                val agent = when (val raw = json.opt("agent")) {
                    null, JSONObject.NULL -> null
                    is String -> raw
                    else -> return null
                }
                SessionEnd(reason, verified, at, agent)
            }.getOrNull()
        }
    }
}
