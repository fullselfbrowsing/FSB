package com.fullselfbrowsing.phone.indicator

import org.json.JSONObject
import java.util.Locale

/**
 * The visual_reason, client and is_final one action tool call carries. The server sends them on
 * `mcp:execute-action` as the `visualSession` sidecar (buildVisualSessionSidecar in tools/manual.ts),
 * and the Chrome extension reads the same three fields to drive its status pill.
 */
internal data class VisualCall(val reason: String, val client: String, val isFinal: Boolean) {
    companion object {
        const val MAX_REASON = 300
        const val MAX_CLIENT = 64
        private val SPACE = Regex("\\s+")

        /** The sidecar of one frame, or null when the call carried none. Read-only tools never carry one. */
        fun of(raw: String): VisualCall? {
            val frame = runCatching { JSONObject(raw) }.getOrNull() ?: return null
            val sidecar = frame.optJSONObject("payload")?.optJSONObject("visualSession") ?: return null
            val reason = (sidecar.opt("visualReason") as? String)?.replace(SPACE, " ")?.trim().orEmpty()
            val client = (sidecar.opt("client") as? String)?.replace(SPACE, " ")?.trim().orEmpty()
            if (reason.isEmpty() || client.isEmpty()) return null
            return VisualCall(reason.take(MAX_REASON), client.take(MAX_CLIENT), sidecar.opt("isFinal") == true)
        }
    }
}

/**
 * The Chrome extension's implicit MCP visual session, kept on the phone so the overlay behaves the same.
 *
 * - An action call with a [VisualCall] ticks the session before it runs. The first tick starts it,
 *   and each later one replaces the status line and pushes the end back to [DEATH_MS] after it
 *   (MCP_VISUAL_LIFECYCLE_DEATH_MS). The client named by the first tick is kept.
 * - A call marked final clears the session once its action has finished.
 * - The status folds [FOLD_AFTER_MS] after it last changed (PILL_FOLD_AFTER_MS), never while an
 *   action runs, and opens again for a new status.
 * - A task result freezes the timer, holds [FINAL_HOLD_MS] (PILL_FINAL_HOLD_MS), then clears.
 * - The viewport glow shows only while a session runs (thinking) or an action runs (acting).
 *
 * The caller owns the clock and the threading: this class reads [now] and nothing else, and is
 * not safe to share between threads without a lock.
 */
internal class VisualSession(private val now: () -> Long) {
    /** The pill's states and their colours, from visual-feedback.js `.pl-host.<tone>` (--c1, --ring). */
    enum class Tone(val accent: Int, val ring: Int) {
        THINKING(0xffff8c00.toInt(), 0x4dff8c00),
        ACTING(0xffff7a00.toInt(), 0x6bff8c00),
        WAITING(0xff94a3b8.toInt(), 0x38ffffff),
        GUARDED(0xfff5a524.toInt(), 0xa6f5a524.toInt()),
        DONE(0xff34d399.toInt(), 0x8c34d399.toInt()),
        PARTIAL(0xfff5a524.toInt(), 0xa6f5a524.toInt()),
        ERROR(0xfff87171.toInt(), 0x8cf87171.toInt()),
        STOPPED(0xff94a3b8.toInt(), 0x38ffffff),
    }

    /** How a task ended, for [finish]. */
    enum class Result(val tone: Tone) { DONE(Tone.DONE), PARTIAL(Tone.PARTIAL), ERROR(Tone.ERROR), STOPPED(Tone.STOPPED) }

    /** The viewport glow's two states on the phone. */
    enum class Glow { THINKING, ACTING }

    /** What the overlay draws at one instant. */
    data class View(
        val pill: Boolean,
        val title: String,
        val status: String,
        val folded: Boolean,
        val tone: Tone,
        val final: Boolean,
        val time: String,
        val glow: Glow?,
        /** When the view next changes by itself, on the same clock, or -1 when it will not. */
        val wakeAt: Long,
    )

    private var startedAt = NONE
    private var lastTickAt = NONE
    private var client = ""
    private var status = ""
    private var acting = false
    private var paused = false
    private var reconnecting = false
    private var folded = false
    private var foldAt = NONE
    private var result: Result? = null
    private var finalText = ""
    private var frozenAt = NONE
    private var lastShown: Pair<String, Tone>? = null

    val up: Boolean get() = startedAt != NONE
    val running: Boolean get() = up && result == null
    val isActing: Boolean get() = acting

    /** An action call that carries a sidecar, before the action runs. */
    fun tick(call: VisualCall) {
        val t = now()
        // A finished pill still holding is taken over by the new session, timer and all.
        if (!running) start(t, call.client)
        lastTickAt = t
        status = call.reason
        restate(t)
    }

    /** An action starts. Without a session this lights the glow for the action alone. */
    fun actionStarted() {
        acting = true
        foldAt = NONE
    }

    /** The action ended. [final] is the call's is_final, which ends the session. */
    fun actionEnded(final: Boolean = false) {
        acting = false
        if (final) {
            clear()
            return
        }
        armFold(now())
    }

    fun setPaused(value: Boolean) {
        if (paused == value) return
        paused = value
        if (up) restate(now())
    }

    fun setReconnecting(value: Boolean) {
        if (reconnecting == value) return
        reconnecting = value
        if (up) restate(now())
    }

    /**
     * A task result. It only changes a session that is up, the way the extension's complete_task
     * leaves the page alone when no session is running. A pill already showing a result keeps it.
     */
    fun finish(outcome: Result, text: String = "") {
        if (!running) return
        val t = now()
        result = outcome
        finalText = text
        frozenAt = t
        restate(t)
    }

    /** Ends the session at once: the pill leaves and the glow fades out. */
    fun clear() {
        startedAt = NONE
        lastTickAt = NONE
        client = ""
        status = ""
        folded = false
        foldAt = NONE
        result = null
        finalText = ""
        frozenAt = NONE
        lastShown = null
    }

    /** Applies whatever came due by now: the fold, the end of a result's hold, or the session's end. */
    fun advance() {
        val t = now()
        if (result != null && t >= frozenAt + FINAL_HOLD_MS) {
            clear()
            return
        }
        if (running && !acting && t >= lastTickAt + DEATH_MS) {
            clear()
            return
        }
        if (foldAt != NONE && t >= foldAt) {
            folded = true
            foldAt = NONE
        }
    }

    fun view(): View {
        val t = now()
        val (text, tone) = shown()
        val glow = when {
            paused -> null
            acting -> Glow.ACTING
            running -> Glow.THINKING
            else -> null
        }
        val toneNow = if (tone == Tone.THINKING && acting) Tone.ACTING else tone
        return View(
            pill = up,
            title = client.uppercase(Locale.ROOT),
            status = text,
            folded = folded && text.isNotEmpty(),
            tone = toneNow,
            final = result != null,
            time = if (up) elapsed((if (frozenAt != NONE) frozenAt else t) - startedAt) else "",
            glow = glow,
            wakeAt = wakeAt(t),
        )
    }

    private fun start(t: Long, label: String) {
        clear()
        startedAt = t
        client = label
    }

    /** The status line and its tone, before an action in flight turns thinking into acting. */
    private fun shown(): Pair<String, Tone> {
        val outcome = result
        return when {
            outcome != null -> (if (outcome == Result.DONE) DONE_TEXT else finalText.ifBlank { status }) to outcome.tone
            paused -> PAUSED_TEXT to Tone.GUARDED
            reconnecting -> RECONNECTING_TEXT to Tone.WAITING
            else -> status to Tone.THINKING
        }
    }

    /** A new status opens the pill again, and the fold is armed once it is written. */
    private fun restate(t: Long) {
        val next = shown()
        if (next != lastShown) {
            lastShown = next
            folded = false
            foldAt = NONE
        }
        armFold(t)
    }

    private fun armFold(t: Long) {
        if (!running || acting || paused || reconnecting || folded || foldAt != NONE) return
        foldAt = t + FOLD_AFTER_MS
    }

    private fun wakeAt(t: Long): Long {
        if (!up) return NONE
        val due = ArrayList<Long>(4)
        if (result != null) due.add(frozenAt + FINAL_HOLD_MS)
        if (running) {
            due.add(if (acting) NONE else lastTickAt + DEATH_MS)
            // The timer's next whole second.
            due.add(startedAt + ((t - startedAt) / 1000 + 1) * 1000)
        }
        if (foldAt != NONE) due.add(foldAt)
        return due.filter { it != NONE }.minOrNull() ?: NONE
    }

    companion object {
        const val DEATH_MS = 60_000L
        const val FOLD_AFTER_MS = 2_600L
        const val FINAL_HOLD_MS = 3_000L
        const val DONE_TEXT = "Done"
        const val PAUSED_TEXT = "Paused · Waiting for you"
        const val RECONNECTING_TEXT = "Reconnecting to terminal"
        private const val NONE = -1L

        /** `M:SS`, as the extension's pill writes it. */
        fun elapsed(ms: Long): String {
            val seconds = (ms.coerceAtLeast(0) / 1000)
            val rest = seconds % 60
            return "${seconds / 60}:${if (rest < 10) "0" else ""}$rest"
        }
    }
}
