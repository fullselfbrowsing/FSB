package com.fullselfbrowsing.phone.record

import android.content.SharedPreferences

/**
 * Where [UsageMeter] keeps its day buckets. The meter reads it once, when it is built, and after that only writes,
 * so the Overview never waits on a file. Keys are `d/<yyyy-MM-dd>/<model id>` and `priceAs`; values are JSON text.
 */
interface UsageStore {
    /** Every entry, read once. */
    fun read(): Map<String, String>

    fun write(key: String, value: String)

    /** Takes these keys away together. Nothing happens for none. */
    fun remove(keys: Collection<String>)
}

/** The store over the `phone-usage` prefs file. [SharedPreferences.Editor.apply] writes in the background. */
class PrefsUsageStore(private val prefs: SharedPreferences) : UsageStore {
    override fun read(): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        for ((key, value) in prefs.all) if (value is String) out[key] = value
        return out
    }

    override fun write(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    override fun remove(keys: Collection<String>) {
        if (keys.isEmpty()) return
        val editor = prefs.edit()
        for (key in keys) editor.remove(key)
        editor.apply()
    }
}
