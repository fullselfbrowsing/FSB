package com.fullselfbrowsing.phone.shell

import android.content.Context
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.indicator.PillPosition
import com.fullselfbrowsing.phone.session.WakeReady
import org.json.JSONObject

/**
 * The `settings` tool on the phone (quick task 261221-5vr): the answers to `mcp:get-settings` and `mcp:set-setting`,
 * in the shapes the extension gives for a browser. An agent reads every setting of the FSB app and changes only the
 * five that alter how the app looks or how large a screenshot is. Everything that decides what the agent may do, what
 * is kept, or how the phone wakes and unlocks is the owner's to change, in the app.
 *
 * The answers are built from [entries] alone, so the vault, its PIN, the phone's own PIN and the pairing secret, which
 * are no settings here, can never be in one. A write goes through [PhoneAppearance.save] and [PhoneSettings.save], the
 * same stores the Settings pages write as they are tapped and read back through their listeners, so an open page
 * follows an agent's change. It reads and saves under [SettingsWrites.lock], as the pages' writes do. A refused value
 * is never repeated in the refusal.
 */
internal class AgentSettings(
    private val context: Context,
    /** The owner's app rules: the default, and each app set apart from it. */
    private val rules: () -> Map<String, Any>,
    /** Whether FSB would wake the phone now, not only what the switch stores. */
    private val waking: () -> Boolean = { WakeReady.read(context) == WakeReady.On },
) {
    private class Stored(val look: PhoneAppearance, val phone: PhoneSettings)

    private inner class Entry(
        val key: String,
        val type: String,
        val values: List<Any>? = null,
        val read: (Stored) -> Any,
        /** Null for a setting only the owner changes. */
        val write: ((Stored, Any) -> Unit)? = null,
    )

    private val entries = listOf(
        Entry("theme", ENUM, listOf("System", "Dark", "Light"), { it.look.theme }) { now, value ->
            now.look.copy(theme = value as String).save(context)
        },
        Entry("pillPosition", ENUM, PillPosition.entries.map { it.key }, { it.look.pillPosition }) { now, value ->
            now.look.copy(pillPosition = value as String).save(context)
        },
        Entry("highlights", BOOLEAN, read = { it.look.highlights }) { now, value ->
            now.look.copy(highlights = value as Boolean).save(context)
        },
        Entry("ripples", BOOLEAN, read = { it.look.ripples }) { now, value ->
            now.look.copy(ripples = value as Boolean).save(context)
        },
        Entry("screenshotPx", INTEGER, PhoneSettings.SCREENSHOT_CHOICES, { it.phone.screenshotPx }) { now, value ->
            now.phone.copy(screenshotPx = value as Int).save(context)
        },
        Entry("recording", BOOLEAN, read = { it.look.recording }),
        Entry("reconnect", BOOLEAN, read = { it.phone.reconnect }),
        Entry("retentionDays", INTEGER, PhoneSettings.RETENTION_CHOICES, { it.phone.retentionDays }),
        Entry("storageMb", INTEGER, PhoneSettings.STORAGE_CHOICES, { it.phone.storageMb }),
        Entry("volumeKill", BOOLEAN, read = { it.phone.volumeKill }),
        Entry("approvalSeconds", INTEGER, PhoneSettings.APPROVAL_CHOICES, { it.phone.approvalSeconds }),
        Entry("bypassPermissions", BOOLEAN, read = { it.phone.bypassPermissions }),
        Entry("wakeForAgent", BOOLEAN, read = { waking() }),
        Entry("privacyScreen", BOOLEAN, read = { it.phone.privacyScreen }),
        Entry("autoUnlock", BOOLEAN, read = { PhoneSettings.autoUnlock(context) }),
        Entry("usageReports", BOOLEAN, read = { it.phone.usageReports }),
        Entry("failureReports", BOOLEAN, read = { it.phone.failureReports }),
        Entry("replayPx", INTEGER, PhoneSettings.REPLAY_CHOICES, { it.phone.replayPx }),
        Entry("changeReports", BOOLEAN, read = { it.phone.changeReports }),
        Entry("debugMode", BOOLEAN, read = { it.phone.debugMode }),
        Entry("autoUpdate", BOOLEAN, read = { it.phone.autoUpdate }),
        Entry(APP_RULES, "object", read = { rules() }),
    )

    /** The answer to one `settings` frame. [payload] is the frame's own. */
    fun handle(type: String, payload: JSONObject): HandleResult {
        if (type == READ && !payload.has("key")) {
            val now = stored()
            return HandleResult(true, null, mapOf(
                "settings" to entries.associate { it.key to it.read(now) },
                "readOnly" to entries.filter { it.write == null }.map { it.key },
            ))
        }
        val entry = entries.firstOrNull { it.key == payload.opt("key") } ?: return HandleResult(false, "SETTING_UNKNOWN_KEY")
        return if (type == READ) describe(entry) else write(entry, payload.opt("value"))
    }

    private fun describe(entry: Entry): HandleResult = HandleResult(true, null, buildMap {
        put("key", entry.key)
        put("value", entry.read(stored()))
        put("type", entry.type)
        put("writable", entry.write != null)
        entry.values?.let { put("values", it) }
    })

    @Synchronized
    private fun write(entry: Entry, raw: Any?): HandleResult {
        val save = entry.write ?: return HandleResult(false, "SETTING_READ_ONLY", mapOf(
            "error" to "${entry.key} can be changed only by the phone's owner.",
            "recoveryHint" to "Ask the user to change it in the FSB app on the phone, under ${tab(entry.key)}.",
        ))
        val value = parse(entry, raw) ?: return HandleResult(false, "SETTING_VALUE_INVALID", mapOf(
            "error" to "That value does not fit ${entry.key}. Allowed: ${allowed(entry)}.",
        ))
        // Read and saved under the Settings pages' own lock: both save a whole store, so without it either could put
        // back an older value of a setting the other had just changed (review IN-01).
        val (previous, changed) = synchronized(SettingsWrites.lock) {
            val now = stored()
            val previous = entry.read(now)
            val changed = value != previous
            if (changed) save(now, value)
            previous to changed
        }
        return HandleResult(true, null, mapOf(
            "key" to entry.key, "value" to value, "previous" to previous,
            "changed" to if (changed) listOf(entry.key) else emptyList<String>(),
        ))
    }

    /** The tab of the app that holds a setting only the owner changes. */
    private fun tab(key: String): String = when (key) {
        APP_RULES -> "Safeguard"
        "autoUnlock" -> "Vault"
        else -> "Settings"
    }

    /** The exact value a write asks for, or null. The server sends every value as a string. */
    private fun parse(entry: Entry, raw: Any?): Any? = when (entry.type) {
        BOOLEAN -> (raw as? String)?.toBooleanStrictOrNull()
        INTEGER -> (raw as? String)?.toIntOrNull()?.takeIf { it in entry.values.orEmpty() }
        else -> raw?.takeIf { it in entry.values.orEmpty() }
    }

    private fun allowed(entry: Entry): String = (entry.values ?: listOf(true, false)).joinToString(", ")

    private fun stored() = Stored(PhoneAppearance.read(context), PhoneSettings.read(context))

    companion object {
        const val READ = "mcp:get-settings"
        const val WRITE = "mcp:set-setting"
        const val APP_RULES = "appRules"
        private const val BOOLEAN = "boolean"
        private const val INTEGER = "integer"
        private const val ENUM = "enum"
    }
}
