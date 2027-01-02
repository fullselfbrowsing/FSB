package com.fullselfbrowsing.phone.shell

import android.os.SystemClock
import com.fullselfbrowsing.phone.vault.VaultLock
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max

/**
 * Whether a vault screen is in front, for the whole process: the Vault tab while its activity is started. It also
 * reads as visible while a vault file picker the tab opened is in front, for at most LockSession.HOLD_MS. While it is
 * visible, the service refuses the agent's reads and writes (confirmation_pending). A touch on the system's
 * biometric prompt over it does not pause the agent only while that prompt is one of the tab's own (prompting): its
 * unlock, the switch, the one-time update, the legacy move, or an operation on a vault not yet updated. An agent's
 * fill opens no prompt. The prompt before a change of whom voice listens to counts here too ([confirmOwner]), over
 * FSB's own page and not the tab. Any other touch on systemui, such as the shade, still does.
 */
internal object VaultSurface {
    private val count = AtomicInteger()
    private val prompts = AtomicInteger()

    @Volatile
    internal var clock: () -> Long = { SystemClock.elapsedRealtime() }

    @Volatile
    internal var pickerOpen: (Long) -> Boolean = VaultLock::pickerOpen

    fun enter() {
        count.incrementAndGet()
    }

    /**
     * Never below 0, so a stray leave cannot hide a screen that enters later. The last screen leaving also ends any
     * prompt still counted, since the system closes a prompt whose app went to the back: a callback that never came
     * cannot keep the exemption alive into a later visit.
     */
    fun leave() {
        if (count.updateAndGet { max(0, it - 1) } == 0) prompts.set(0)
    }

    val visible: Boolean get() = count.get() > 0 || pickerOpen(clock())

    /**
     * One of the tab's own biometric prompts is open: the unlock's, the switch's, the one-time update's, a legacy
     * move's, or an operation's on a vault not yet updated. An agent's fill opens none (quick task 261216-pn6).
     */
    val prompting: Boolean get() = prompts.get() > 0

    /**
     * Counts a prompt the tab is about to open. The function it returns ends it, once, however many times it is
     * called, so a prompt that answers twice, or is cancelled and then answers, ends only itself.
     */
    fun promptOpened(): () -> Unit {
        prompts.incrementAndGet()
        val open = AtomicBoolean(true)
        return { if (open.compareAndSet(true, false)) prompts.updateAndGet { max(0, it - 1) } }
    }
}
