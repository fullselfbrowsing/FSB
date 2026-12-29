package com.fullselfbrowsing.phone.telemetry

import android.content.Context
import com.fullselfbrowsing.phone.shell.PhoneSettings
import java.util.UUID

/** What the owner's switches allow now. [window] changes at every flip, so a report can tell it is from before one. */
internal data class Consent(val usage: Boolean, val failures: Boolean, val window: String)

/**
 * The owner's two switches and the reporting window they opened. It ports `setTelemetryOptOut` of FSB's
 * `extension/utils/install-identity.js` and the window rules of `extension/enterprise-mode.js` and
 * `telemetry-collector.js` at 83c8ca67.
 *
 * A flip of the usage switch, either way, clears everything counted and queued, and a flip of the diagnostics switch
 * clears the failure counts. So nothing counted before a flip is sent after it. The clear and the note that it was made
 * are one write. Diagnostics are off whenever usage is.
 *
 * The switches are read again at every question. The Settings save asks too, so a flip made while the service is off
 * in Accessibility is applied then, and turning a switch off and on again there still clears.
 */
internal class TelemetryGate(
    private val store: TelemetryStore,
    private val mint: () -> String = { UUID.randomUUID().toString() },
    private val settings: () -> PhoneSettings,
) {
    fun check(): Consent = locked {
        val now = runCatching(settings).getOrNull() ?: return@locked NOTHING
        val usage = now.usageReports.toString()
        val failures = now.failureReports.toString()
        val usageFlipped = store.get(TelemetryStore.APPLIED_USAGE) != usage
        var window = store.get(TelemetryStore.WINDOW)
        if (window == null || usageFlipped || store.get(TelemetryStore.APPLIED_FAILURES) != failures) {
            window = mint()
            val applied = buildMap<String, String?> {
                put(TelemetryStore.APPLIED_USAGE, usage)
                put(TelemetryStore.APPLIED_FAILURES, failures)
                put(TelemetryStore.WINDOW, window)
                put(TelemetryStore.FAILURE_COUNTS, null)
                put(TelemetryStore.FAILURE_WINDOW, null)
                if (usageFlipped) {
                    put(TelemetryStore.USAGE_QUEUE, null)
                    put(TelemetryStore.USAGE_PENDING, null)
                    put(TelemetryStore.TASKS, null)
                }
            }
            // A flip that could not be applied reports nothing. The next question tries again.
            if (!store.put(applied)) return@locked NOTHING
        }
        Consent(usage = now.usageReports, failures = now.usageReports && now.failureReports, window = window)
    }

    companion object {
        private val NOTHING = Consent(usage = false, failures = false, window = "")
        private val lock = Any()

        /**
         * Whatever reads the store and writes it back is one step under the process's one lock: a stopping service and
         * its successor share the file. No network runs inside it.
         */
        fun <T> locked(block: () -> T): T = synchronized(lock, block)

        fun of(context: Context): TelemetryGate = TelemetryGate(storeOf(context)) { PhoneSettings.read(context) }

        fun storeOf(context: Context): TelemetryStore =
            PrefsTelemetryStore(context.getSharedPreferences(TelemetryStore.PREFS, Context.MODE_PRIVATE))
    }
}
