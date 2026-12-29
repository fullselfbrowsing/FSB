package com.fullselfbrowsing.phone.session

import android.content.SharedPreferences
import org.json.JSONObject

/**
 * The protected session's two records, in their own `protected-session` prefs file (quick task 261216-j18, D-03 and
 * D-05):
 * - `owed`: FSB woke the phone and still owes it a confirmed lock. It is written before the wake starts and cleared
 *   only after a lock FSB read back, so a restart locks first.
 * - `interruption`: the latest interruption, kept until the owner taps Resume agent, and sent again after the
 *   bridge authenticates on a new socket.
 *
 * Every write is a synchronous commit, never an apply: the wake must not start, and the record must not be thought
 * gone, before it is on disk. A missing value, a value of another type or a damaged record reads as none. The file
 * names this phone's own state, so it stays out of backup and phone-to-phone transfer.
 */
internal class ProtectedSessionStore(private val prefs: SharedPreferences) : Ledger {
    override fun owe(owed: Owed): Boolean {
        val json = JSONObject()
        json.put("agent", owed.agent)
        json.put("generation", owed.generation)
        owed.run?.let { json.put("run", it) }
        json.put("startedAt", owed.startedAt)
        return write { putString(OWED, json.toString()) }
    }

    override fun owed(): Owed? {
        val text = read(OWED) ?: return null
        return runCatching {
            val json = JSONObject(text)
            val agent = (json.opt("agent") as? String)?.takeIf { it.isNotEmpty() } ?: return null
            val generation = number(json.opt("generation")) ?: return null
            val run = when (val raw = json.opt("run")) {
                null, JSONObject.NULL -> null
                is String -> raw
                else -> return null
            }
            val startedAt = number(json.opt("startedAt")) ?: return null
            Owed(agent, generation, run, startedAt)
        }.getOrNull()
    }

    override fun settle(): Boolean = write { remove(OWED) }

    override fun keep(end: SessionEnd): Boolean = write { putString(INTERRUPTION, end.encode()) }

    override fun kept(): SessionEnd? = SessionEnd.decode(read(INTERRUPTION))

    override fun release(): Boolean = write { remove(INTERRUPTION) }

    private fun write(change: SharedPreferences.Editor.() -> Unit): Boolean =
        try {
            val editor = prefs.edit()
            editor.change()
            editor.commit()
        } catch (_: RuntimeException) {
            false
        }

    /** A stored value of another type throws in Android's prefs, and reads as none here. */
    private fun read(key: String): String? =
        try {
            prefs.getString(key, null)
        } catch (_: RuntimeException) {
            null
        }

    private fun number(value: Any?): Long? = when (value) {
        is Int -> value.toLong()
        is Long -> value
        else -> null
    }

    companion object {
        const val PREFS = "protected-session"
        const val OWED = "owed"
        const val INTERRUPTION = "interruption"
    }
}
