package com.fullselfbrowsing.phone.indicator

import java.io.File

object KillSwitch {
    const val SESSION_FILE = "fsb-device-session"
    const val SECRET_KEY = "secret"
    const val ACTION = "com.fullselfbrowsing.phone.KILL"

    /** Sent when the owner swipes the agent notification away, so the service posts it again. */
    const val REPOST = "com.fullselfbrowsing.phone.REPOST"

    /**
     * The Kill red the owner asked for, #dc2626, on the agent notification and the Kill Switch button alike. It is
     * the light danger token's hue, kept in dark too: FsbTokens softens danger in dark, and Kill stays this red.
     */
    const val RED = 0xFFDC2626

    /** Why the agent stopped, when the owner stopped it. Every other stop gives its own reason. */
    const val BY_OWNER = "You stopped the agent."

    fun revoke(filesDir: File, disableSelf: () -> Unit = {}) {
        val file = File(filesDir, SESSION_FILE)
        if (file.isFile) {
            val kept = file.readLines().filterNot { line ->
                line.substringBefore("=").trim() == SECRET_KEY
            }
            val text = if (kept.isEmpty()) "" else kept.joinToString("\n") + "\n"
            file.writeText(text)
        }
        disableSelf()
    }
}
