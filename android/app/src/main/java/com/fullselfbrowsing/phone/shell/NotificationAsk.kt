package com.fullselfbrowsing.phone.shell

/**
 * When the pairing page asks for the notification permission: once, on Android 13 and later, and only while FSB's
 * accessibility service is off.
 *
 * The permission dialog belongs to the permission controller, which is always blocked for the agent. With the
 * service on, that dialog coming to the front would stop the agent, end the pairing and turn FSB off in
 * Accessibility. So the service counts as on when it is connected, and also when it is only enabled in Accessibility
 * settings: right after a cold start the service can be enabled before `onServiceConnected` runs, and it would
 * connect while the dialog shows. The service has no exemption for this dialog, and gets none.
 */
internal object NotificationAsk {
    /** The prefs file the flag lives in, the one HandsetState keeps. */
    const val PREFS = "handset"
    const val ASKED_KEY = "notificationsAsked"

    fun due(sdk: Int, granted: Boolean, askedBefore: Boolean, serviceActive: Boolean, serviceEnabled: Boolean) =
        sdk >= 33 && !granted && !askedBefore && !serviceActive && !serviceEnabled
}
