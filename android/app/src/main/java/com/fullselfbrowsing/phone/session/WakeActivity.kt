package com.fullselfbrowsing.phone.session

import android.app.KeyguardManager
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import com.fullselfbrowsing.phone.shell.PhoneSettings
import java.lang.ref.WeakReference

/**
 * The protected session's wake screen (quick task 261216-j18, D-03): a translucent FSB screen with no content that
 * turns the display on over the lock screen and asks Android to dismiss the keyguard. A keyguard with no secure lock,
 * or one still inside its unlock window, goes away by itself; a secure one shows Android's own prompt to the owner.
 * FSB never reads what the lock screen shows, holds no wake lock, and takes no permission for it.
 *
 * The session's poll, not a callback, decides when the phone is unlocked, so the screen only has to stay up until
 * the session finishes it.
 *
 * With the privacy screen on it is solid, in the cover's own black, and Android does not draw the app under it (quick
 * task 261222-me6). The app would be on the screen from the moment the keyguard starts to go, which is before the
 * session's next poll puts the cover up.
 */
internal class WakeActivity : ComponentActivity() {
    private var asks = 0
    private val askAgain = Runnable { ask() }

    override fun onCreate(savedInstanceState: Bundle?) {
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        super.onCreate(savedInstanceState)
        // The session may have finished the wake before Android got to this screen: it ends at once.
        if (!wanted) {
            finish()
            return
        }
        current = WeakReference(this)
        showing = true
        // TR0-SCREEN-ON (quick task 261216-tr0): keep the display on for the full 20 s auth wait. On the owner's S24
        // the bouncer self-dims at ~10 s and cancels a pending unlock; held while this is the wanted wake screen,
        // cleared on finish. Moot when auto-unlock fires at once, but the manual fallback needs the whole window.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (PhoneSettings.read(this).coversApp) {
            window.setBackgroundDrawable(ColorDrawable(PixelsView.GROUND))
            // Not over the app but in place of it: Android fades the screens in together as the keyguard goes, and the
            // app would show through this one until it is whole.
            setTranslucent(false)
            // Under the system bars and the cutout too.
            window.setDecorFitsSystemWindows(false)
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (!wanted) {
            finish()
            return
        }
        asks = 0
        window.decorView.removeCallbacks(askAgain)
        ask()
    }

    /**
     * Asks Android to dismiss the keyguard, and again every ASK_AGAIN_MS, ASKS times at most, while this screen still has
     * the focus over a locked phone. Stock Android 15 drops the first request: it opens its PIN screen, then hides it as
     * this screen settles over the lock screen, and nothing would show it again (seen on 2026-12-21, phase 11, step 8). A
     * PIN screen that is up holds the focus, so it is never asked for twice.
     */
    private fun ask() {
        val keyguard = getSystemService(KeyguardManager::class.java) ?: return
        if (!wanted || isFinishing || !keyguard.isKeyguardLocked) return
        if (asks == 0 || hasWindowFocus()) {
            keyguard.requestDismissKeyguard(this, null)
            asks += 1
        }
        if (asks < ASKS) window.decorView.postDelayed(askAgain, ASK_AGAIN_MS)
    }

    override fun onPause() {
        // Finishing: Android may take seconds to destroy it, and until then FSB's own screens would refuse the agent.
        if (isFinishing && current?.get() === this) showing = false
        window.decorView.removeCallbacks(askAgain)
        super.onPause()
    }

    override fun onDestroy() {
        if (current?.get() === this) {
            current = null
            showing = false
        }
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        super.onDestroy()
    }

    companion object {
        private const val ASKS = 4
        private const val ASK_AGAIN_MS = 700L

        @Volatile private var current: WeakReference<WakeActivity>? = null

        /** Set by the session before it starts the screen, and cleared by [finishIfShowing]. */
        @Volatile
        internal var wanted: Boolean = false

        /** True from the wake screen's start until FSB asks it to finish. */
        @Volatile
        var showing: Boolean = false
            private set

        /** Finishes the wake screen, from any thread, and one still starting. It stops counting as shown at once. */
        fun finishIfShowing() {
            wanted = false
            showing = false
            val activity = current?.get() ?: return
            activity.runOnUiThread { activity.finish() }
        }
    }
}
