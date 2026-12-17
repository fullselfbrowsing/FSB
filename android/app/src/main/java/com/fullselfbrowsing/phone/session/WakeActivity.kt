package com.fullselfbrowsing.phone.session

import android.app.KeyguardManager
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import java.lang.ref.WeakReference

/**
 * The protected session's wake screen (quick task 261216-j18, D-03): a translucent FSB screen with no content that
 * turns the display on over the lock screen and asks Android to dismiss the keyguard. A keyguard with no secure lock,
 * or one still inside its unlock window, goes away by itself; a secure one shows Android's own prompt to the owner.
 * FSB never reads what the lock screen shows, holds no wake lock, and takes no permission for it.
 *
 * The session's poll, not a callback, decides when the phone is unlocked, so the screen only has to stay up until
 * the session finishes it.
 */
internal class WakeActivity : ComponentActivity() {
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
    }

    override fun onResume() {
        super.onResume()
        if (!wanted) {
            finish()
            return
        }
        val keyguard = getSystemService(KeyguardManager::class.java)
        if (keyguard != null && keyguard.isKeyguardLocked) keyguard.requestDismissKeyguard(this, null)
    }

    override fun onPause() {
        // Finishing: Android may take seconds to destroy it, and until then FSB's own screens would refuse the agent.
        if (isFinishing && current?.get() === this) showing = false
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
