package com.fullselfbrowsing.phone.shell

import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max

/**
 * How many instances of one screen are started: past their onStart and not yet at their onStop (review WR-56). A new
 * instance can start before the one it replaces stops, so a flag that each start sets and each stop clears would read
 * false while the new one is in front. Never below 0, as [VaultSurface] is, so a stray stop cannot hide a screen that
 * starts later.
 */
internal class StartedScreens {
    private val count = AtomicInteger()

    /** At least one instance is started. */
    val any: Boolean get() = count.get() > 0

    fun started() {
        count.incrementAndGet()
    }

    fun stopped() {
        count.updateAndGet { max(0, it - 1) }
    }
}
