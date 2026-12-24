package com.fullselfbrowsing.phone.record

/**
 * Ends the agent's session when its socket dropped and did not come back within [graceMs].
 *
 * The timer is armed once per outage. A reconnect attempt that fails reports the drop again, and those
 * reports do not restart it, so a phone whose computer has gone away still writes the session a minute
 * after the first drop. [back] disarms it when the socket opens again. When it fires, [expire] decides
 * under the request lock whether the bridge is still down, since an attempt may be under way at that
 * moment; if it is not down, the next failed attempt arms the timer again.
 */
class SessionGrace(
    private val schedule: (Runnable, Long) -> Unit,
    private val cancel: (Runnable) -> Unit,
    private val expire: () -> Unit,
    private val graceMs: Long = GRACE_MS,
) {
    private var armed = false

    private val fire = Runnable {
        val due = synchronized(this) {
            val was = armed
            armed = false
            was
        }
        if (due) expire()
    }

    /** The socket dropped. Arms the timer unless it already runs for this outage. */
    @Synchronized
    fun dropped() {
        if (armed) return
        armed = true
        schedule(fire, graceMs)
    }

    /** The socket is back, or the session ended another way: the timer has nothing left to end. */
    @Synchronized
    fun back() {
        armed = false
        cancel(fire)
    }

    @get:Synchronized
    val pending: Boolean
        get() = armed

    companion object {
        const val GRACE_MS = 60_000L
    }
}
