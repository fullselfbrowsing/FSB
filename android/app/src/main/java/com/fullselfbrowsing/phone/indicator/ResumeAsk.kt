package com.fullselfbrowsing.phone.indicator

/**
 * Resume agent tapped on the notification over the lock screen (quick task 261223-30e). Anyone can tap it there, so it
 * counts only once the owner has unlocked the phone for it, once, and within [KEEP_MS]. The app's screen that asks for the
 * unlock can be opened by any app, so it says only that the phone is unlocked: whether Resume was tapped is kept here.
 */
internal class ResumeAsk(private val clock: () -> Long) {
    private var askedAt: Long? = null

    @Synchronized fun asked() {
        askedAt = clock()
    }

    /** Whether a tap is waiting. It no longer is afterwards. */
    @Synchronized fun take(): Boolean {
        val at = askedAt
        askedAt = null
        return at != null && clock() - at in 0..KEEP_MS
    }

    companion object {
        /** Time to type a long PIN, and for a finger that needs a second try. */
        const val KEEP_MS = 60_000L
    }
}
