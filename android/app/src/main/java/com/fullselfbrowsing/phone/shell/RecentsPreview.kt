package com.fullselfbrowsing.phone.shell

import android.app.Activity
import android.os.Build
import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect

/**
 * Keeps this screen's picture off its card in the recent apps screen, and leaves every other
 * capture alone, so the phone's owner can still take a screenshot or a screen recording of it.
 *
 * The agent can open the recent apps screen and take a screenshot there. The accessibility service
 * refuses the agent's own capture while one of the app's screens is open, but not that card.
 * Before Android 13 the platform blanks the card only through FLAG_SECURE, which blocks the owner too,
 * so there the card shows the screen, except while the onboarding's finder holds a pairing code
 * ([KeepCodeOffRecents], review IN-58).
 */
internal fun Activity.blankRecentsPreview() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false)
}

/**
 * Before Android 13, keeps a pairing code off the recent apps card while [held]: the finder's frame frozen at a read,
 * Found or Bad, and on its flight to Allow (review IN-58). The code is a live token for up to 60 s. Those versions blank
 * the card only through FLAG_SECURE, which blocks the owner's screenshot too, so the flag is on only while the frame is
 * held, and comes off once it is let go or the step leaves. Android 13 and later blank the card for the whole screen
 * ([blankRecentsPreview]) and leave the owner's capture alone.
 */
@Composable
internal fun KeepCodeOffRecents(held: Boolean) {
    val activity = LocalActivity.current ?: return
    val secure = RecentsCard.secure(Build.VERSION.SDK_INT, held)
    DisposableEffect(activity, secure) {
        if (secure) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose { if (secure) activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    }
}

/** When a pairing code needs the secure flag to stay off the recent apps card (review IN-58). */
internal object RecentsCard {
    /** Only before Android 13, which cannot blank the card by itself, and only while a frozen code frame is [held]. */
    fun secure(sdk: Int, held: Boolean): Boolean = held && sdk < Build.VERSION_CODES.TIRAMISU
}
