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

    /**
     * The flag in the handset prefs ([NotificationAsk.PREFS]): Android showed the camera's rationale, so the camera was
     * refused at least once since it was last granted (review IN-55).
     */
    const val REFUSED_KEY = "cameraRefused"

    /**
     * Whether Android refused the camera for good, so that only App info can turn it on (D-15): not [granted], and no
     * [rationale] after the answer. Android 11 and later answer a dismissed prompt, a tap outside it or Back, the same
     * way, and show the prompt again at the next ask. Only a refusal shows the rationale, and only after one, once
     * [refusedBefore], does an answer without it mean for good (review IN-55).
     */
    fun forGood(granted: Boolean, rationale: Boolean, refusedBefore: Boolean): Boolean = !granted && !rationale && refusedBefore

    /** Whether the camera counts as refused before the next ask: a rationale says so, and a grant forgets it. */
    fun refusedAfter(granted: Boolean, rationale: Boolean, refusedBefore: Boolean): Boolean =
        !granted && (rationale || refusedBefore)
}
