package com.fullselfbrowsing.phone.indicator

/**
 * A view's clock for motion that has to start on screen. The overlay asks for the pill's spawn before
 * the system shows it. On the S24 Ultra (2026-12-16) a window coming up from GONE took about 130 ms to
 * reach the display, and a capture can hold the overlay clear over its first frames. On the frame
 * clock the seed's pop ran out unseen, so its first frame on screen showed it already popped.
 *
 * [start] marks the motion's start on the frame clock. Until a frame is drawn in view this clock
 * stays at that time. From that frame on it runs, trailing the frame clock by the wait. Main thread only.
 */
internal class FirstFrameClock {
    /** How far this clock trails the frame clock. */
    var lag = 0L
        private set
    private var startedAt = 0L
    private var waiting = false

    /** A motion starts at [now] on the frame clock. This clock waits there for its first frame in view. */
    fun start(now: Long) {
        lag = 0L
        startedAt = now
        waiting = true
    }

    /** The time to draw a frame at [frameTime]. [inView] is false while that frame cannot be seen. */
    fun frame(frameTime: Long, inView: Boolean): Long {
        if (waiting) {
            lag = maxOf(0L, frameTime - startedAt)
            if (inView) waiting = false
        }
        return frameTime - lag
    }

    /** The time at [frameTime] between frames: a touch, or a new state applied before the next frame. */
    fun at(frameTime: Long): Long = frameTime - lag
}
