package com.fullselfbrowsing.phone.session

import android.content.Context
import com.fullselfbrowsing.phone.shell.PhoneSettings
import com.fullselfbrowsing.phone.vault.LockPinVault
import com.fullselfbrowsing.phone.vault.VaultKeyWrap

/**
 * Whether FSB may wake this phone for an agent (quick task 261223-30e). The owner's rule: waking is on only while FSB can
 * also unlock the phone. A phone it woke and could not unlock waited for the owner's hand, hid the agent's app behind the
 * privacy screen, and locked again at their first touch. Everything that asks whether waking is on asks this: the
 * protected session, the Settings page and the agent's `settings` tool.
 */
internal enum class WakeReady {
    /** The switch is on, and FSB can unlock the phone: it holds the PIN, or the phone has no secure screen lock. */
    On,

    /** Allow agent to wake phone is off. */
    Off,

    /** The switch is on with no PIN that FSB can type: none was saved, or its copy is gone. */
    NeedsPin,

    /** The last PIN FSB typed did not unlock the phone, so it types none until the owner has checked it. */
    PinFailed;

    companion object {
        /**
         * The rule. [has] and [tripped] are asked only once the answer turns on them, since [has] decrypts the PIN's copy
         * to know that it still can. [AndroidKeyguardUnlock.gate], which guards the typing itself, has the last word.
         */
        fun of(wakeForAgent: Boolean, secure: Boolean, autoUnlock: Boolean, has: () -> Boolean, tripped: () -> Boolean): WakeReady {
            if (!wakeForAgent) return Off
            if (!secure) return On
            if (!autoUnlock || !has()) return NeedsPin
            return if (AndroidKeyguardUnlock.gate(wakeForAgent, autoUnlock, has = true, tripped = tripped())) On else PinFailed
        }

        /** This phone's answer now. It may ask the Keystore, so nothing calls it on every frame. Never throws. */
        fun read(context: Context): WakeReady = runCatching {
            of(
                wakeForAgent = PhoneSettings.read(context).wakeForAgent,
                secure = VaultKeyWrap.secure(context),
                autoUnlock = PhoneSettings.autoUnlock(context),
                has = { LockPinVault.has(context) },
                tripped = { LockPinVault.breakerTripped(context) },
            )
        }.getOrDefault(Off)
    }
}
