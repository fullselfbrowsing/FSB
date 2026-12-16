package com.fullselfbrowsing.phone.shell

import android.app.Activity
import android.os.Build

/**
 * Keeps this screen's picture off its card in the recent apps screen, and leaves every other
 * capture alone, so the phone's owner can still take a screenshot or a screen recording of it.
 *
 * The agent can open the recent apps screen and take a screenshot there. The accessibility service
 * refuses the agent's own capture while one of the app's screens is open, but not that card.
 * Before Android 13 the platform blanks the card only through FLAG_SECURE, which blocks the owner too,
 * so there the card shows the screen.
 */
internal fun Activity.blankRecentsPreview() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false)
}
