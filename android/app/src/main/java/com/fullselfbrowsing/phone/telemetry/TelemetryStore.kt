package com.fullselfbrowsing.phone.telemetry

import android.content.SharedPreferences

/**
 * What the telemetry keeps on this phone, in a prefs file of its own, `phone-telemetry`. It stands in for the
 * `chrome.storage.local` keys of FSB's `extension/utils/install-identity.js`, `telemetry-collector.js` and
 * `failure-diagnostics.js` at 83c8ca67. Values are text, JSON where there is more than one.
 *
 * The file holds the install id, so it is excluded from backup and from phone-to-phone transfer.
 */
internal interface TelemetryStore {
    fun get(key: String): String?

    /**
     * Writes these together; null takes a key away. With [durable] it waits for the disk, and false means the values
     * may be lost with the process.
     */
    fun put(values: Map<String, String?>, durable: Boolean = false): Boolean

    companion object {
        const val PREFS = "phone-telemetry"

        const val INSTALL = "installUuid"
        const val ANNOUNCED = "announced"
        const val APPLIED_USAGE = "appliedUsage"
        const val APPLIED_FAILURES = "appliedFailures"

        /** Names the reporting window: a new one starts at every flip of a switch. */
        const val WINDOW = "consentGeneration"
        const val USAGE_PENDING = "usagePending"
        const val USAGE_QUEUE = "usageQueue"

        /** What the voice tasks used that no terminal has been connected since to send. */
        const val TASKS = "taskTokens"
        const val FAILURE_COUNTS = "failureCounts"

        /** The [WINDOW] the failure counts belong to. */
        const val FAILURE_WINDOW = "failureGeneration"
        const val LAST_BEAT = "lastBeatAt"
    }
}

internal class PrefsTelemetryStore(private val prefs: SharedPreferences) : TelemetryStore {
    override fun get(key: String): String? = runCatching { prefs.getString(key, null) }.getOrNull()

    override fun put(values: Map<String, String?>, durable: Boolean): Boolean = runCatching {
        val editor = prefs.edit()
        for ((key, value) in values) if (value == null) editor.remove(key) else editor.putString(key, value)
        if (durable) editor.commit() else {
            editor.apply()
            true
        }
    }.getOrDefault(false)
}
