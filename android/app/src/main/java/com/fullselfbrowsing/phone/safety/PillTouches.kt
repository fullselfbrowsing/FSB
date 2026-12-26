package com.fullselfbrowsing.phone.safety

/**
 * Tells a touch on the voice pill from one on the phone, which pauses the agent. Android tells of a touch on the pill
 * twice, in no fixed order: to the pill and as an event. So the pill takes back the pause its own touch made. A pause
 * from before that touch stands: the user ends it by speaking, or with Resume agent. Main thread. Times are in
 * milliseconds, from one clock.
 */
class PillTouches(private val latch: PauseLatch) {
    /** When the pill was last touched, and when a touch last paused the agent. */
    private var onPillAt: Long? = null
    private var pausedAt: Long? = null

    /** Whether the touch Android reports at [now] is the one the pill has just had. */
    fun onPill(now: Long): Boolean = onPillAt.isNear(now)

    /**
     * A touch pauses the agent, and the latch trips after this. While the agent is paused already, a touch counts only
     * when it follows closely on the one that paused it, as the second tap of a screen reader's double tap does.
     */
    fun pauses(now: Long) {
        if (!latch.paused || pausedAt.isNear(now)) pausedAt = now
    }

    /** The pill was touched. */
    fun touched(now: Long) {
        onPillAt = now
        if (latch.paused && pausedAt.isNear(now)) latch.clearFromResumeControl()
    }

    private fun Long?.isNear(now: Long): Boolean = this != null && now - this < SAME_TOUCH_MS

    private companion object {
        /** How far apart the two can be. */
        const val SAME_TOUCH_MS = 400L
    }
}
