package com.fullselfbrowsing.phone.shell

import android.content.Context
import com.fullselfbrowsing.phone.bridge.TokenStore
import kotlinx.coroutines.flow.MutableStateFlow

internal object HandsetState {
    val bound = MutableStateFlow(false)
    val reconnecting = MutableStateFlow(false)
    /** The last Wi-Fi pairing attempt ended without a binding. */
    val pairFailed = MutableStateFlow(false)
    /** A Wi-Fi binding has dropped and keeps failing to reconnect. */
    val unreachable = MutableStateFlow(false)
    val paused = MutableStateFlow(false)
    val stopped = MutableStateFlow("")
    val agent = MutableStateFlow(ConsentCopy.agentLabel)
    /**
     * Moves on with every pairing, after its binding is written, so a screen showing the binding reads it again. A
     * re-pair while bound leaves [bound] true, which alone would not say the binding changed (review WR-05).
     */
    val bindingVersion = MutableStateFlow(0L)
    /** The binding dropped while Reconnect automatically is off; no retry is scheduled. */
    val waiting = MutableStateFlow(false)
    /**
     * Moves on by one at every Unpair, so the shell leaves the control panel for the pairing page even when [bound]
     * was already false or a Safeguard request opened the panel (amendment 16).
     */
    val unpairs = MutableStateFlow(0L)
    /** A protected session was interrupted and the phone locked: the agent waits for Resume agent (quick task 261216-j18). */
    val interrupted = MutableStateFlow(false)
    /**
     * The onboarding is behind this phone (D-18): Done was reached, paired or skipped, or the phone paired. Kept in the
     * "handset" prefs and never cleared, so an Unpair leaves it and the app goes on opening on Overview (D-02).
     */
    val onboarded = MutableStateFlow(false)

    private const val ONBOARDED = "onboarded"

    private fun state(c: Context) = c.getSharedPreferences("handset", Context.MODE_PRIVATE)

    fun restore(c: Context) {
        val prefs = state(c)
        stopped.value = prefs.getString("stopped", "").orEmpty()
        agent.value = prefs.getString("agent", ConsentCopy.agentLabel) ?: ConsentCopy.agentLabel
        // Once, for a phone that paired before the flag existed: a stored binding counts as onboarded. It is written
        // down because an Unpair deletes the binding. Only whether a secret is there is asked; it is never kept.
        if (!prefs.contains(ONBOARDED) && TokenStore(c.filesDir).readSecret() != null) prefs.edit().putBoolean(ONBOARDED, true).apply()
        onboarded.value = prefs.getBoolean(ONBOARDED, false)
    }

    /** Done was reached, paired or skipped (D-18). */
    fun onboarded(c: Context) {
        state(c).edit().putBoolean(ONBOARDED, true).apply()
        onboarded.value = true
    }

    fun paired(c: Context, label: String) {
        // Any pairing counts as onboarded (D-18).
        state(c).edit().putString("agent", label).remove("stopped").putBoolean(ONBOARDED, true).apply()
        onboarded.value = true
        agent.value = label
        stopped.value = ""
        pairFailed.value = false
        unreachable.value = false
        waiting.value = false
        bound.value = true
        bindingVersion.value = bindingVersion.value + 1
    }

    fun stop(c: Context, reason: String) {
        state(c).edit().putString("stopped", reason).apply()
        stopped.value = reason
        pairFailed.value = false
        unreachable.value = false
        waiting.value = false
        bound.value = false
    }

    /**
     * The owner unpaired this phone. Only the in-memory state changes: nothing is written, and the reason a stop
     * left in [stopped], the agent's name and [onboarded] stay as they are (D-02).
     */
    fun unpaired() {
        bound.value = false
        reconnecting.value = false
        unreachable.value = false
        pairFailed.value = false
        waiting.value = false
        bindingVersion.value = bindingVersion.value + 1
        unpairs.value = unpairs.value + 1
    }

    fun dismiss(c: Context) {
        state(c).edit().remove("stopped").apply()
        stopped.value = ""
    }

    /**
     * The latest round trip in ms: the bridge's timed `mcp:ping` to the hub's `mcp:pong`, measured on the phone (D-15).
     * Null before the first answer of a connection and after any reset: a new connection, a drop, an Unpair or a stop.
     */
    val roundTrip = MutableStateFlow<Long?>(null)

    /**
     * When the last [ANSWERS] round trips were answered, on the bridge's clock (`SystemClock.elapsedRealtime`), oldest
     * first: the beats the connection trace draws. Eight hold more than a 4 s sweep at one ping every 2 s.
     */
    val answers = MutableStateFlow<List<Long>>(emptyList())

    private const val ANSWERS = 8

    /** A round trip of [ms] was answered [at], or, with null, the measure reset and both are cleared. */
    fun answered(ms: Long?, at: Long) {
        if (ms == null) {
            roundTrip.value = null
            answers.value = emptyList()
            return
        }
        roundTrip.value = ms
        // A pong and a reset come on different threads, so the list is changed in one step.
        while (true) {
            val was = answers.value
            if (answers.compareAndSet(was, (was + at).takeLast(ANSWERS))) break
        }
    }
}
