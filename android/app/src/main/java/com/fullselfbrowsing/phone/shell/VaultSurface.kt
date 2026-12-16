package com.fullselfbrowsing.phone.shell

import android.os.SystemClock
import com.fullselfbrowsing.phone.vault.VaultLock
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max

/**
 * Whether a vault screen is in front, for the whole process: the Vault tab while its activity is started, and
 * VaultActivity's authorization screen while it is started. It also reads as visible while a vault file picker the
 * tab opened is in front, for at most LockSession.HOLD_MS. While it is visible, the service refuses the agent's
 * reads and writes (confirmation_pending) and lets a touch on the biometric prompt through.
 */
internal object VaultSurface {
    private val count = AtomicInteger()

    @Volatile
    internal var clock: () -> Long = { SystemClock.elapsedRealtime() }

    @Volatile
    internal var pickerOpen: (Long) -> Boolean = VaultLock::pickerOpen

    fun enter() {
        count.incrementAndGet()
    }

    /** Never below 0, so a stray leave cannot hide a screen that enters later. */
    fun leave() {
        count.updateAndGet { max(0, it - 1) }
    }

    val visible: Boolean get() = count.get() > 0 || pickerOpen(clock())
}
