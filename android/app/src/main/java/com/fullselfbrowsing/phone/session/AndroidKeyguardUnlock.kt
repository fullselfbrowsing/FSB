package com.fullselfbrowsing.phone.session

import com.fullselfbrowsing.phone.BuildConfig
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.shell.PhoneSettings
import com.fullselfbrowsing.phone.vault.LockPinVault

/**
 * The keyguard auto-unlock port on Android (quick task 261216-tr0), analogous to [TestLockScreen]. It reads the
 * switches and the circuit breaker, decrypts the PIN on-device through [LockPinVault.use], and hands the plaintext
 * digits to [KeyguardAutoUnlock], which presses them on the real bouncer; the plaintext is zeroed by `use` after
 * the attempt.
 *
 * This file HOLDS the PIN, so it is the quietest in the feature: it names no logger, bridge, audit log, usage meter
 * or handset state, and writes nothing. The only diagnostics are KeyguardAutoUnlock's PIN-free node dump.
 */
internal class AndroidKeyguardUnlock(private val service: PhoneAccessibilityService) : KeyguardUnlock {
    override val enabled: Boolean
        get() {
            if (!BuildConfig.DEBUG) return false
            val settings = PhoneSettings.read(service)
            // Effective only with Allow agent to wake phone on, a PIN stored, and the breaker not tripped.
            return settings.wakeForAgent &&
                settings.autoUnlock &&
                LockPinVault.has(service) &&
                !LockPinVault.breakerTripped(service)
        }

    override fun attempt(onAttempt: () -> Unit): KeyguardAttempt {
        if (!enabled) return KeyguardAttempt.UNAVAILABLE
        var outcome = KeyguardAttempt.NOT_READY
        LockPinVault.use(service) { pin ->
            outcome = KeyguardAutoUnlock.attempt(service, pin, onAttempt)
            outcome == KeyguardAttempt.SUBMITTED
        }
        return outcome
    }

    /** A wake that submitted a full PIN but never unlocked: latch auto-unlock off until a corrected PIN is saved. */
    override fun submissionFailed() {
        LockPinVault.tripBreaker(service)
    }
}
