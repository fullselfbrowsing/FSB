package com.fullselfbrowsing.phone.shell

/**
 * When FSB asks for the notification permission, which it does once at most, on Android 13 and later. There are two
 * ways to the ask. The pairing page asks on its own ([due]), and only while FSB's accessibility service is off. The
 * Settings tab's Notifications switch asks when the owner turns it on ([askFromSettings]), and that ask may run with
 * the service on: the open-ask exemption below covers it, so the dialog never stops the agent. The owner's tap in
 * that dialog still pauses the agent, as any touch outside FSB's own screens does, and Resume agent continues it.
 *
 * The permission dialog belongs to the permission controller, which is always blocked for the agent. With the
 * service on, that dialog coming to the front would stop the agent, end the pairing and turn FSB off in
 * Accessibility. So the service counts as on when it is connected, and also when it is only enabled in Accessibility
 * settings: right after a cold start the service can be enabled before `onServiceConnected` runs, and it would
 * connect while the dialog shows.
 *
 * Those checks run just before the dialog opens, and the dialog can outlive them: the owner can leave it unanswered,
 * turn FSB on and come back to it. So while FSB's own ask is open
 * ([ConsentActivity.awaitingNotificationPermission]), the service lets the permission controller come to the front
 * without stopping the agent, and refuses agent requests, as it does for the camera ask. The ask counts as open from
 * the launch until its answer, and for [OPEN_MS] at most, so a lost answer cannot keep the exemption (review WR-02).
 */
internal object NotificationAsk {
    /** The prefs file the flag lives in, the one HandsetState keeps. */
    const val PREFS = "handset"
    const val ASKED_KEY = "notificationsAsked"

    /** The longest FSB's own ask counts as open: time to turn FSB on in Accessibility settings and come back. */
    const val OPEN_MS = 10 * 60_000L

    fun due(sdk: Int, granted: Boolean, askedBefore: Boolean, serviceActive: Boolean, serviceEnabled: Boolean) =
        sdk >= 33 && !granted && !askedBefore && !serviceActive && !serviceEnabled

    /**
     * Whether the Settings tab's Notifications switch asks for the permission, rather than opening the app's
     * notification settings: on Android 13 and later, not granted, and never asked. Unlike [due], this ask may run
     * with the service on. It is marked open before it starts, so the open-ask exemption
     * ([ConsentActivity.awaitingNotificationPermission]) lets the permission controller come to the front without
     * stopping the agent, and agent requests are refused while it shows.
     */
    fun askFromSettings(sdk: Int, granted: Boolean, askedBefore: Boolean) = sdk >= 33 && !granted && !askedBefore

    /**
     * Whether an ask opened at [openedAt] is still open at [now], both in elapsed realtime. 0 means no ask is open.
     * A clock that reads earlier than the opening, as after a reboot, closes it.
     */
    fun open(openedAt: Long, now: Long): Boolean = openedAt > 0L && now >= openedAt && now - openedAt < OPEN_MS

    /**
     * Whether [setting], the `ENABLED_ACCESSIBILITY_SERVICES` value, names the service class [cls] of package [pkg].
     * Entries are colon-separated `package/class`, read as `ComponentName.unflattenFromString` reads them: a class
     * that starts with a dot is relative to its package, and an entry with no class names nothing.
     */
    fun serviceEnabled(setting: String?, pkg: String, cls: String): Boolean =
        setting.orEmpty().split(':').any { raw ->
            val entry = raw.trim()
            val slash = entry.indexOf('/')
            if (slash < 0 || slash + 1 >= entry.length) return@any false
            val owner = entry.substring(0, slash)
            val name = entry.substring(slash + 1).let { if (it.startsWith('.')) owner + it else it }
            owner == pkg && name == cls
        }
}
