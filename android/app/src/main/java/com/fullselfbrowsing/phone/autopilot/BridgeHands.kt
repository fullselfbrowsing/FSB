package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.HandleResult
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.math.max
import kotlin.math.min
import org.json.JSONObject

/**
 * The hands of one task: each call goes into the bridge the way a terminal's frame does, on a thread that takes them one
 * after another, and its answer comes back here, at once or after the owner has decided about it.
 */
internal class BridgeHands(
    /** Runs a call away from the task's thread, after the one before it. */
    private val aside: (() -> Unit) -> Unit,
    /** The bridge's answer to a frame, or null once the task is over. */
    private val handle: (frame: String) -> HandleResult?,
    private val frontApp: () -> String,
    private val secretAt: (ref: String?) -> Boolean,
    /** Whether the user's touch has paused FSB. */
    private val paused: () -> Boolean,
    private val clock: () -> Long,
    private val pauseMs: Long = PAUSE_MS,
    /** The phone answered a call, and whether it did what was asked. For the usage figures. */
    private val acted: (ok: Boolean) -> Unit = {},
) : PhoneHands {
    private class Call {
        var result: HandleResult? = null
        var over = false
        /** Since when the call waits for the owner. */
        var asksSince: Long? = null
        var askedMs = 0L
    }

    private val lock = ReentrantLock()
    private val changed = lock.newCondition()
    private var waiting: Pair<String, Call>? = null

    override fun front(): String = frontApp()

    override fun secret(ref: String?): Boolean = secretAt(ref)

    override fun send(id: String, frame: String, timeoutMs: Long, halt: Halt): PhoneAnswer {
        val call = Call()
        lock.withLock { waiting = id to call }
        aside {
            val result = if (halt.halted) null else runCatching { handle(frame) }.getOrNull()
            lock.withLock {
                if (result?.hold == true) call.asksSince = clock() else finish(call, result)
                changed.signalAll()
            }
        }
        val endsAt = clock() + timeoutMs
        halt.during({ lock.withLock { changed.signalAll() } }) {
            lock.withLock {
                while (!call.over && !halt.halted) {
                    // The time the owner takes to decide is theirs. The phone ends their question itself, well before this.
                    val asks = call.asksSince
                    val left = if (asks != null) asks + ASK_MS - clock() else endsAt - clock()
                    if (left <= 0) break
                    changed.await(min(left, WAIT_MS), TimeUnit.MILLISECONDS)
                }
                waiting = null
            }
        }
        val asked = if (call.asksSince != null && !call.over) max(0, clock() - (call.asksSince ?: 0)) else call.askedMs
        return PhoneAnswer(call.result?.let { json(id, it) }, asked)
    }

    /** The answer of a call that waited for the owner. */
    fun answered(id: String, result: HandleResult) = lock.withLock {
        val call = waiting?.takeIf { it.first == id }?.second ?: return@withLock
        finish(call, result)
        changed.signalAll()
    }

    private fun finish(call: Call, result: HandleResult?) {
        if (call.over) return
        call.over = true
        call.result = result
        if (result != null) acted(result.success)
        call.askedMs = call.asksSince?.let { max(0, clock() - it) } ?: 0
    }

    /** Waits for the owner to let FSB go on: with Resume agent, or with the next thing they say. */
    override fun resumed(halt: Halt): Boolean {
        val until = clock() + pauseMs
        halt.during({ lock.withLock { changed.signalAll() } }) {
            lock.withLock { while (paused() && !halt.halted && clock() < until) changed.await(POLL_MS, TimeUnit.MILLISECONDS) }
        }
        return !paused()
    }

    private fun json(id: String, result: HandleResult): JSONObject? =
        runCatching { JSONObject(BridgeClient.resultJson(id, result)).getJSONObject("payload") }.getOrNull()

    companion object {
        /** A paused task waits this long for the owner. */
        const val PAUSE_MS = 300_000L
        private const val POLL_MS = 200L
        private const val WAIT_MS = 1_000L
        private const val ASK_MS = 60_000L
    }
}
