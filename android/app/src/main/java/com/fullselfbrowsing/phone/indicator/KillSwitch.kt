package com.fullselfbrowsing.phone.indicator

import java.io.File

object KillSwitch {
    const val SESSION_FILE = "fsb-device-session"
    const val SECRET_KEY = "secret"

    /**
     * Held by everything that reads the session file and writes it back changed: [revoke] here, and the bridge's
     * single-line writes (TokenStore). Without it a line written back from an earlier read could restore the secret a
     * revoke had just removed.
     */
    val sessionLock = Any()
    const val ACTION = "com.fullselfbrowsing.phone.KILL"

    /** Sent when the owner swipes the agent notification away, so the service posts it again. */
    const val REPOST = "com.fullselfbrowsing.phone.REPOST"

    /** Resume agent on the agent notification (quick task 261223-30e): it does what the Overview's button does. */
    const val RESUME = "com.fullselfbrowsing.phone.RESUME"

    /**
     * The Kill red the owner asked for, #dc2626, on the agent notification and the Kill Switch button alike. It is
     * the light danger token's hue, kept in dark too: FsbTokens softens danger in dark, and Kill stays this red.
     */
    const val RED = 0xFFDC2626

    // Why the agent stopped, as the stop is kept. English in every language: ShellCopy.stopReason says it on screen.
    const val BY_OWNER = "You stopped the agent."
    /** Only older builds stopped for a lock. Kept so that a stop they stored still says why. */
    const val LOCKED = "The phone was locked."
    const val PROTECTION = "Advanced Protection is enabled."
    const val PROTECTION_UNKNOWN = "Advanced Protection status could not be verified."
    const val LOST = "The pairing connection was lost."
    const val INSTRUCTIONS = "The screen contained instructions aimed at the agent."
    /** Only older builds stopped for a screen the check was unsure about. Kept so that a stop they stored says why. */
    const val UNVERIFIED = "The agent could not verify that the screen instructions were safe."

    fun revoke(filesDir: File, disableSelf: () -> Unit = {}) {
        synchronized(sessionLock) {
            val file = File(filesDir, SESSION_FILE)
            if (file.isFile) {
                val kept = file.readLines().filterNot { line ->
                    line.substringBefore("=").trim() == SECRET_KEY
                }
                val text = if (kept.isEmpty()) "" else kept.joinToString("\n") + "\n"
                file.writeText(text)
            }
        }
        disableSelf()
    }
}
