package com.fullselfbrowsing.phone.shell

/**
 * The onboarding's camera question (D-20, Pattern 8): Android's prompt, or App info, whose Permissions page also belongs
 * to the permission controller. ConsentActivity asks it and keeps when it opened; while it is open, agent requests are
 * refused because a device screen counts as visible ([ConsentActivity.awaitingCameraPermission]).
 */
internal object CameraAsk {
    /**
     * Whether a question opened at [openedAt] is still open at [now], both in elapsed realtime, with 0 for none. It closes
     * at [NotificationAsk.OPEN_MS], as the notification ask does (review WR-54): App info, or a prompt left for another
     * app, sends nothing back while FSB is away, and the agent is not refused for hours because of it. A clock that reads
     * earlier than the opening, as after a reboot, closes it.
     */
    fun open(openedAt: Long, now: Long): Boolean = NotificationAsk.open(openedAt, now)
}
