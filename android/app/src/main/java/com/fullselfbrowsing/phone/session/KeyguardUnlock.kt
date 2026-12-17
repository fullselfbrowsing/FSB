package com.fullselfbrowsing.phone.session

/**
 * What one auto-unlock attempt came to (quick task 261216-tr0, TR0-LOCKOUT-SAFETY):
 *
 * - [SUBMITTED]: a full, correct-length PIN was entered and submitted ONCE this wake. Never retried this wake, so the
 *   controller stops attempting and lets its own unlock poll read the result.
 * - [NOT_READY]: nothing was pressed this frame, or a partial entry was cleaned up — the keypad, the clear path or the
 *   PIN was not ready. Safe to retry on the next poll.
 * - [UNAVAILABLE]: a stable "do not try": no PIN stored, the switch off, the breaker tripped, or a release build. Stop
 *   for this wake.
 */
internal enum class KeyguardAttempt { SUBMITTED, NOT_READY, UNAVAILABLE }

/**
 * The port the protected session drives to enter the phone's real PIN on the system lock-screen bouncer (TR0). The
 * contract lives apart from its Android implementation so [ProtectedSessionController] depends only on this seam, and
 * every existing controller test keeps [OFF] as its default (no auto-unlock, no behaviour change from j18).
 */
internal interface KeyguardUnlock {
    /** True when auto-unlock may be tried: debug build, the switch and wake switch on, a PIN stored, breaker not tripped. */
    val enabled: Boolean

    /**
     * One attempt for this frame. See [KeyguardAttempt]. Never submits more than one full PIN per wake.
     *
     * [onAttempt] is invoked synchronously the instant the first real digit is about to be pressed — after the field
     * is cleared, before any physical key lands — so the controller can latch "a PIN was attempted this wake" BEFORE
     * the submission, not after it. A screen-off, stop or interruption that races the in-flight press must still trip
     * the breaker (tr0 BL-02); latching after the press loses that race. It is NOT invoked when nothing is pressed (a
     * NOT_READY that returns before the first digit, or UNAVAILABLE). Treat "about to press" as "attempted": fail-closed.
     */
    fun attempt(onAttempt: () -> Unit): KeyguardAttempt

    /**
     * Called by the controller when a wake that submitted a full PIN ended without unlocking, so the port can trip the
     * cross-wake circuit breaker and disable auto-unlock until the owner saves a corrected PIN (TR0-CIRCUIT-BREAKER).
     */
    fun submissionFailed()

    companion object {
        /** No auto-unlock: never enabled, every attempt is [KeyguardAttempt.UNAVAILABLE], and a failure does nothing. */
        val OFF: KeyguardUnlock = object : KeyguardUnlock {
            override val enabled: Boolean = false
            override fun attempt(onAttempt: () -> Unit): KeyguardAttempt = KeyguardAttempt.UNAVAILABLE
            override fun submissionFailed() = Unit
        }
    }
}
