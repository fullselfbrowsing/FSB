package com.fullselfbrowsing.phone.shell

import android.content.Context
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

    private fun state(c: Context) = c.getSharedPreferences("handset", Context.MODE_PRIVATE)

    fun restore(c: Context) {
        stopped.value = state(c).getString("stopped", "").orEmpty()
        agent.value = state(c).getString("agent", ConsentCopy.agentLabel) ?: ConsentCopy.agentLabel
    }

    fun paired(c: Context, label: String) {
        state(c).edit().putString("agent", label).remove("stopped").apply()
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
     * left in [stopped] and the agent's name stay as they are.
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
}
