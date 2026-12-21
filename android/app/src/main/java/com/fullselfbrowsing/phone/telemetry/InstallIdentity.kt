package com.fullselfbrowsing.phone.telemetry

import java.util.UUID

/**
 * The random id that links reports from one install. It ports FSB's `extension/utils/install-identity.js` at 83c8ca67:
 * a UUIDv4 kept on this phone only, never synced, and made only when a report needs it, which is only while usage
 * reporting is on.
 */
internal class InstallIdentity(
    private val store: TelemetryStore,
    private val mint: () -> String = { UUID.randomUUID().toString() },
) {
    /**
     * The id, made on the first call. A stored value that is no UUIDv4 is replaced. Null when a new one did not reach
     * the disk, and then nothing is reported: an id lost with the process would count this phone twice.
     */
    fun getOrCreate(): String? = TelemetryGate.locked {
        stored()?.let { return@locked it }
        val made = mint()
        if (store.put(mapOf(TelemetryStore.INSTALL to made), durable = true)) return@locked made
        store.put(mapOf(TelemetryStore.INSTALL to null))
        null
    }

    /** The kept id, for the owner to see in Settings, or null when none was needed yet. It makes none. */
    fun stored(): String? = store.get(TelemetryStore.INSTALL)?.takeIf(::valid)

    companion object {
        private val UUID_V4 = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", RegexOption.IGNORE_CASE)

        fun valid(id: String): Boolean = UUID_V4.matches(id)
    }
}
