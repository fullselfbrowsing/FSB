package com.fullselfbrowsing.phone

import android.content.Context

/**
 * What features the app no longer has left on the phone: the test lock screen's made-up PIN, and the switches of the
 * test lock and Auto-Login (removed with the redesign of 2026-12-21). Reads the disk, so never on the main thread.
 */
internal object Retired {
    private val FILES = listOf("test-lock")
    private val SETTINGS = listOf("autoLogin", "testLock")

    fun clean(context: Context) {
        FILES.forEach { context.deleteSharedPreferences(it) }
        val prefs = com.fullselfbrowsing.phone.shell.PhoneSettings.prefs(context)
        val left = SETTINGS.filter(prefs::contains)
        if (left.isNotEmpty()) prefs.edit().apply { left.forEach(::remove) }.apply()
    }
}
