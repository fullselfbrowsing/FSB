package com.fullselfbrowsing.phone.indicator

import java.io.File

object KillSwitch {
    const val SESSION_FILE = "fsb-device-session"
    const val SECRET_KEY = "secret"
    const val ACTION = "com.fullselfbrowsing.phone.KILL"

    /** Sent when the owner swipes the agent notification away, so the service posts it again. */
    const val REPOST = "com.fullselfbrowsing.phone.REPOST"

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
