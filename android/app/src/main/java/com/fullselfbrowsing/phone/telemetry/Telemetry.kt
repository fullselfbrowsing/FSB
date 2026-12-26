package com.fullselfbrowsing.phone.telemetry

import android.content.Context
import android.util.Log
import com.fullselfbrowsing.phone.BuildConfig
import com.fullselfbrowsing.phone.bridge.HandleResult

/**
 * The phone app's anonymous telemetry, put together for the service: what FSB's `extension/background.js` wires up at
 * 83c8ca67. Usage beats, the token totals of voice tasks, and failure diagnostics, on until the owner turns them off in
 * Settings. The README says what is sent.
 *
 * Every call here is safe on the bridge's thread and under its lock: it writes a few counts and never waits for the
 * network. Nothing it does can fail a call of the agent's.
 */
internal class Telemetry(context: Context, activeAgents: () -> Int) {
    private val store = TelemetryGate.storeOf(context)
    private val gate = TelemetryGate.of(context)
    private val post = HttpTelemetryPost()
    // Counts and status codes only, never the id or a body.
    private val log: (String) -> Unit = { if (BuildConfig.DEBUG) Log.d(TAG, it) }
    private val identity = InstallIdentity(store)
    private val usage = UsageReporter(store, gate, identity, post, activeAgents, log = log)
    private val tasks = TaskReporter(store, gate, identity, post, log = log)
    private val failures = FailureReporter(store, gate, post, BuildConfig.VERSION_NAME, log)
    private val beat = TelemetryBeat(store, beat = {
        // One must not stop the others.
        runCatching { failures.flush() }
        runCatching { usage.flush() }
        runCatching { tasks.flush() }
    }, announce = usage::announceOnce)

    /** For [com.fullselfbrowsing.phone.record.UsageMeter.onCounted]. One value, so it can be taken off again. */
    val counted: (client: String?, model: String, modelInput: Long, modelOutput: Long) -> Unit =
        { client, model, modelInput, modelOutput -> runCatching { usage.counted(client, model, modelInput, modelOutput) } }

    fun started() = beat.started()

    fun answered(type: String, tool: String?, argKeys: Set<String>, result: HandleResult) {
        runCatching { FailureClassifier.row(type, tool, argKeys, result)?.let(failures::record) }
    }

    /** A voice task is over: what the model used for it in all, and whether every request of it named its numbers. */
    fun taskEnded(tokens: Long, cached: Long, whole: Boolean) {
        runCatching { tasks.ended(tokens, cached, whole) }
    }

    fun connected() {
        runCatching { beat.connected() }
    }

    fun disconnected() = beat.disconnected()

    /** A switch changed: the clear is made now, and a POST it no longer allows is cancelled. */
    fun switched() {
        runCatching { gate.check() }
        runCatching { post.recheck() }
    }

    fun close() {
        beat.close()
        post.cancel()
    }

    private companion object {
        const val TAG = "FsbTelemetry"
    }
}
