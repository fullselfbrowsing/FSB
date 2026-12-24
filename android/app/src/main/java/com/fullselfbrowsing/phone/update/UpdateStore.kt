package com.fullselfbrowsing.phone.update

import android.content.Context
import android.content.SharedPreferences

/**
 * What the updater keeps between runs, in a prefs file of its own. It is about this phone's copy of the app, so it is
 * excluded from backup and from phone-to-phone transfer. The switch is the owner's choice and is kept with the others,
 * in [com.fullselfbrowsing.phone.shell.PhoneSettings].
 */
internal class UpdateStore(private val prefs: SharedPreferences) {
    /** The newest release GitHub named, newer than this app or not. */
    var release: Release?
        get() = Release.of(read { getString(RELEASE, null) })
        set(value) = prefs.edit().putString(RELEASE, value?.toJson()).apply()

    /** Whether GitHub was ever asked and answered. */
    var checked: Boolean
        get() = read { getBoolean(CHECKED, false) } == true
        set(value) = prefs.edit().putBoolean(CHECKED, value).apply()

    /** The version, by its code, that this phone could not install. It is not tried again without the owner. */
    var failed: Long by code(FAILED)

    /** The version Android would not install without a tap, though nothing told FSB so before. */
    var needsTap: Long by code(NEEDS_TAP)

    /** The version the "ready" notification was shown for: one for each. */
    var told: Long by code(TOLD)

    /** The version handed to Android. On disk before it is, because installing it ends this process. */
    var installing: Long
        get() = read { getLong(INSTALLING, 0L) } ?: 0L
        set(value) {
            prefs.edit().putLong(INSTALLING, value).commit()
        }

    private fun code(key: String) = object : kotlin.properties.ReadWriteProperty<UpdateStore, Long> {
        override fun getValue(thisRef: UpdateStore, property: kotlin.reflect.KProperty<*>): Long = read { getLong(key, 0L) } ?: 0L
        override fun setValue(thisRef: UpdateStore, property: kotlin.reflect.KProperty<*>, value: Long) =
            prefs.edit().putLong(key, value).apply()
    }

    /** A value of another type reads as none, as in the app's other stores. */
    private fun <T> read(get: SharedPreferences.() -> T): T? = runCatching { prefs.get() }.getOrNull()

    companion object {
        const val PREFS = "phone-update"
        private const val RELEASE = "release"
        private const val CHECKED = "checked"
        private const val FAILED = "failed"
        private const val NEEDS_TAP = "needsTap"
        private const val TOLD = "told"
        private const val INSTALLING = "installing"

        fun of(context: Context) = UpdateStore(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE))
    }
}
