package com.fullselfbrowsing.phone.shell

import android.content.Context
import com.fullselfbrowsing.phone.bridge.TokenStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update

internal object HandsetState {
    val bound = MutableStateFlow(false)
    val reconnecting = MutableStateFlow(false)
    /** The last Wi-Fi pairing attempt ended without a binding, and without an answer from the computer. */
    val pairFailed = MutableStateFlow(false)
    /**
     * The computer refused the last pairing's code, over the cable or Wi-Fi: Allow shows it as expired, not as a
     * computer that was not found (review IN-54). Cleared where [pairFailed] is.
     */
    val pairRefused = MutableStateFlow(false)
    /** A Wi-Fi binding has dropped and keeps failing to reconnect. */
    val unreachable = MutableStateFlow(false)
    /**
     * The binding has dropped, over the cable or Wi-Fi, and the reconnects have stalled (`BridgeClient.onReconnectStalled`):
     * the phone is away from its terminal, or no terminal runs there. It goes on dialling, but nothing calls that
     * "Reconnecting" any more (owner, 2026-12-25, quick task 261225-x79).
     */
    val away = MutableStateFlow(false)
    val paused = MutableStateFlow(false)
    val stopped = MutableStateFlow("")
    val agent = MutableStateFlow(ConsentCopy.agentLabel)
    /**
     * Moves on with every pairing, after its binding is written, so a screen showing the binding reads it again. A
     * re-pair while bound leaves [bound] true, which alone would not say the binding changed (review WR-05).
     */
    val bindingVersion = MutableStateFlow(0L)
    /**
     * Counts the times the binding's computer was found at another address (quick task 261226-0b3), so a screen that
     * shows the address reads it again. It is not [bindingVersion]: the binding is the same one, and the onboarding
     * reads a higher [bindingVersion] as a pairing that landed.
     */
    val dialVersion = MutableStateFlow(0L)

    /** The binding's computer answered at another address, which is stored by now. */
    fun dialMoved() = dialVersion.update { it + 1 }
    /** The binding dropped while Reconnect automatically is off; no retry is scheduled. */
    val waiting = MutableStateFlow(false)
    /**
     * Moves on by one at every Unpair, so the control panel returns to Overview from any tab, even when [bound] was
     * already false or a Safeguard request opened the panel (amendment 16, D-02). It never opens the onboarding.
     */
    val unpairs = MutableStateFlow(0L)
    /** A protected session was interrupted and the phone locked: the agent waits for Resume agent (quick task 261216-j18). */
    val interrupted = MutableStateFlow(false)
    /** Continuous voice can start: its switch is on, with a key or on the free trial, and the microphone is allowed (Phase 14). */
    val voiceReady = MutableStateFlow(false)
    /** The voice autopilot is on: FSB listens. */
    val voiceOn = MutableStateFlow(false)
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
        // Once, for a phone that paired before the flag existed: a live binding, one that still has its secret, counts as
        // onboarded (D-18). It is written down because Unpair and Kill strip the secret, and only the secret: the device
        // id and the rest stay, so a phone unpaired before this build opens on the onboarding once (review IN-51). Only
        // whether a secret is there is asked; it is never kept.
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
        pairRefused.value = false
        unreachable.value = false
        away.value = false
        waiting.value = false
        bound.value = true
        // OkHttp's reader thread pairs while another may unpair: one atomic bump each, so none is lost (review IN-53).
        bindingVersion.update { it + 1 }
    }

    fun stop(c: Context, reason: String) {
        state(c).edit().putString("stopped", reason).apply()
        stopped.value = reason
        pairFailed.value = false
        pairRefused.value = false
        unreachable.value = false
        away.value = false
        waiting.value = false
        bound.value = false
    }

    /**
     * This phone was unpaired: by its owner, or by the computer while the phone was connected (review VG-01). Only the
     * in-memory state changes: nothing is written, and the reason a stop left in [stopped], the agent's name and
     * [onboarded] stay as they are (D-02).
     */
    fun unpaired() {
        bound.value = false
        reconnecting.value = false
        unreachable.value = false
        away.value = false
        pairFailed.value = false
        pairRefused.value = false
        waiting.value = false
        bindingVersion.update { it + 1 }
        unpairs.update { it + 1 }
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
     * The last [ANSWERS] round trips, oldest first: the beats the connection trace draws. Eight hold more than a 4 s
     * sweep at one ping every 2 s.
     */
    val answers = MutableStateFlow<List<Answer>>(emptyList())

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
            if (answers.compareAndSet(was, (was + Answer(at, ms)).takeLast(ANSWERS))) break
        }
    }
}

/**
 * One answered ping: when its answer came, on the bridge's clock (`SystemClock.elapsedRealtime`), and its round trip
 * in ms.
 */
internal data class Answer(val at: Long, val ms: Long)
