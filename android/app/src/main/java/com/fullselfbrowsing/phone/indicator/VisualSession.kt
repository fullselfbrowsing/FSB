package com.fullselfbrowsing.phone.indicator

import com.fullselfbrowsing.phone.record.PackageMemory
import com.fullselfbrowsing.phone.record.RecordedPill
import com.fullselfbrowsing.phone.shell.NoticeCopy
import org.json.JSONObject
import java.util.Locale

/**
 * The visual_reason, client and is_final one action tool call carries. The server sends them on
 * `mcp:execute-action` as the `visualSession` sidecar (buildVisualSessionSidecar in tools/manual.ts),
 * and the Chrome extension reads the same three fields to drive its status pill.
 */
internal data class VisualCall(val reason: String, val client: String, val isFinal: Boolean) {
    /**
     * This call with each app's package in its reason shown as the name [label] gives. Agents open apps by package,
     * and some write it in the reason too. A package with no name stays as written.
     */
    fun named(label: (String) -> String?): VisualCall {
        val names = LinkedHashSet<String>()
        var text = APP.replace(reason) { app -> label(app.groupValues[1])?.also { names.add(it) } ?: app.value }
        // "WhatsApp (com.whatsapp)" already had the name: say it once.
        for (name in names) text = text.replace("$name ($name)", name, ignoreCase = true)
        return copy(reason = text.take(MAX_REASON))
    }

    companion object {
        const val MAX_REASON = 300
        const val MAX_CLIENT = 64
        private val SPACE = Regex("\\s+")

        /**
         * A package, alone or in the app:// address the phone reports, and never part of a web address. The letters
         * are spelled out because `\w` takes every alphabet on Android but only ASCII in a JVM test.
         */
        private val APP =
            Regex("""(?<![A-Za-z0-9_./=])(?:app://)?(${PackageMemory.packagePattern.pattern})(?:/\.[A-Za-z0-9_]+)?""")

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
 * The Chrome extension's implicit MCP visual session, kept on the phone so the overlay behaves the same, but for when
 * it leaves.
 *
 * - An action call with a [VisualCall] ticks the session before it runs. The first tick starts it,
 *   and each later one replaces the status line. The client named by the first tick is kept.
 * - The overlay leaves the screen [QUIET_MS] after the agent's last sign of work: a call, or the end of an action. The
 *   extension's stays [DEATH_MS] (owner, 2026-12-23). It leaves at once when the phone locks ([rest]). The next action
 *   brings it back, a capability among them ([noteWork]), and so does a result. A read keeps it up but does not bring
 *   it back.
 * - The session itself goes on without the overlay until [DEATH_MS] after that sign (MCP_VISUAL_LIFECYCLE_DEATH_MS), so
 *   that a task keeps one timer. The terminal's recording run ends on the same minute.
 * - A call marked final clears the session once its action has finished.
 * - A new status is written on the extension's cadence (`_scheduleTextWrite`): the first write of a
 *   session and a result at once, any other once max([TEXT_DEBOUNCE_MS], [MIN_DISPLAY_MS]) has passed
 *   since the last write, coalesced to the latest. The tone changes at once.
 * - The status folds [FOLD_AFTER_MS] after it was last written (PILL_FOLD_AFTER_MS), never while an
 *   action runs. A change of status or tone, and every write, opens it again.
 * - A task result freezes the timer, holds [FINAL_HOLD_MS] (PILL_FINAL_HOLD_MS), then clears.
 * - The viewport glow shows only while a session runs (thinking) or an action runs (acting).
 * - Each bridge frame keeps the pill's motion, orbit for a read and sweep otherwise, going for
 *   [ACTIVITY_TTL_MS] (the toolbar icon's claim in `utils/action-icon.js`).
 *
 * The caller owns the clocks and the threading: this class reads [now] and [real] and nothing else, and is
 * not safe to share between threads without a lock. [now] is the screen's clock, which stands still while the phone
 * sleeps: the pill's cadence, timer and motion run on it. [real] goes on, and says how long anything stays. On the
 * other clock, what a phone locked in the middle of a task had left would still be there at the unlock, hours later.
 */
internal class VisualSession(private val now: () -> Long, private val real: () -> Long) {
    /** The pill's states and their colours, from visual-feedback.js `.pl-host.<tone>` (--c1, --ring). */
    enum class Tone(val accent: Int, val ring: Int) {
        THINKING(0xffff8c00.toInt(), 0x4dff8c00),
        ACTING(0xffff7a00.toInt(), 0x6bff8c00),
        WAITING(0xff94a3b8.toInt(), 0x38ffffff),
        GUARDED(0xfff5a524.toInt(), 0xa6f5a524.toInt()),
        DONE(0xff34d399.toInt(), 0x8c34d399.toInt()),
        PARTIAL(0xfff5a524.toInt(), 0xa6f5a524.toInt()),
        ERROR(0xfff87171.toInt(), 0x8cf87171.toInt()),
        STOPPED(0xff94a3b8.toInt(), 0x38ffffff);

        /** A result: the timer is frozen, the track is full and the pill holds still (`PILL_ENDED`). */
        val ended: Boolean get() = this == DONE || this == PARTIAL || this == ERROR || this == STOPPED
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
        /** The pill's motion and when it began, or null when it holds still. */
        val motion: Motion?,
        /** When the view next changes by itself, on the same clock, or -1 when it will not. */
        val wakeAt: Long,
    )

    /** A motion on the pill, played from [startedAt] on the session's clock. */
    data class Motion(val form: IconActivity.Form, val startedAt: Long)

    private var startedAt = NONE
    /** The agent's last sign of work, on the [real] clock. */
    private var seenAt = NONE
    /** The overlay has left the screen and the session goes on: nothing shows until the next action or a result. */
    private var away = false
    private var client = ""
    private var status = ""
    private var acting = false
    private var paused = false
    private var reconnecting = false
    private var folded = false
    private var foldAt = NONE
    private var result: Result? = null
    private var finalText = ""
    /** When the result came: the timer stops there on the screen's clock, and the hold counts from it on the [real] one. */
    private var frozenAt = NONE
    private var heldFrom = NONE
    private var lastShown: Pair<String, Tone>? = null
    /** The status on the pill, which trails the wanted one by the write cadence. */
    private var written = ""
    private var lastWriteAt = NONE
    private var writeAt = NONE
    private var claim: IconActivity.Form? = null
    private var claimSince = NONE
    private var claimUntil = NONE

    val up: Boolean get() = startedAt != NONE
    val running: Boolean get() = up && result == null
    val isActing: Boolean get() = acting

    /** An action call that carries a sidecar, before the action runs. */
    fun tick(call: VisualCall) {
        val t = now()
        expire()
        // A finished pill still holding is taken over by the new session, timer and all.
        if (!running) start(t, call.client)
        seenAt = real()
        away = false
        status = call.reason
        restate(t)
    }

    /** An action starts. Without a session this lights the glow for the action alone. */
    fun actionStarted() {
        acting = true
        foldAt = NONE
        restyle()
    }

    /** The action ended. [final] is the call's is_final, which ends the session. */
    fun actionEnded(final: Boolean = false) {
        acting = false
        if (final) {
            clear()
            return
        }
        seenAt = real()
        restyle()
        armFold(now())
    }

    /**
     * A bridge frame asked for [form]. The motion lasts [ACTIVITY_TTL_MS] from the latest frame and
     * keeps its start while the form stays the same, so the pill does not jump back to the start.
     * The frame is a sign of work too, unless the agent is paused: one that keeps trying does not hold the pill up.
     */
    fun noteActivity(form: IconActivity.Form) {
        val t = now()
        expire()
        if (!paused) seenAt = real()
        if (claim != form || t >= claimUntil) {
            claim = form
            claimSince = t
        }
        claimUntil = t + ACTIVITY_TTL_MS
    }

    /**
     * The agent did something on the phone that has no line of its own: a capability, once the owner approved it. An
     * overlay that left while they decided is back with the line it had.
     */
    fun noteWork() {
        expire()
        if (!running) return
        seenAt = real()
        if (!away) return
        away = false
        restate(now())
    }

    /** The owner paused the agent or let it go on. Each is shown for its own [QUIET_MS], on an overlay that is up. */
    fun setPaused(value: Boolean) {
        if (paused == value) return
        paused = value
        expire()
        if (!up || away) return
        seenAt = real()
        restate(now())
    }

    fun setReconnecting(value: Boolean) {
        if (reconnecting == value) return
        reconnecting = value
        if (up && !away) restate(now())
    }

    /**
     * A task result. It only changes a session that is up, the way the extension's complete_task
     * leaves the page alone when no session is running. A pill already showing a result keeps it.
     */
    fun finish(outcome: Result, text: String = "") {
        expire()
        if (!running) return
        val t = now()
        away = false
        result = outcome
        finalText = text
        frozenAt = t
        heldFrom = real()
        restate(t)
    }

    /**
     * The overlay leaves the screen at once and stays off it until the agent's next action, because the phone locked.
     * Hiding it for the lock screen alone brought it back at the unlock, over an agent that was paused.
     */
    fun rest() {
        if (up) leave()
    }

    /** Ends the session at once: the pill leaves and the glow fades out. */
    fun clear() {
        startedAt = NONE
        seenAt = NONE
        away = false
        client = ""
        status = ""
        folded = false
        foldAt = NONE
        result = null
        finalText = ""
        frozenAt = NONE
        heldFrom = NONE
        lastShown = null
        written = ""
        lastWriteAt = NONE
        writeAt = NONE
    }

    /** Applies whatever came due by now: a held write, the fold, a result's hold, or the overlay's or the session's end. */
    fun advance() {
        val t = now()
        expire()
        if (running && !acting && !away && real() >= seenAt + QUIET_MS) leave()
        // A held write happened when its timer was due, so the dwell and the fold count from then.
        if (writeAt != NONE && t >= writeAt) write(writeAt)
        if (foldAt != NONE && t >= foldAt) {
            folded = true
            foldAt = NONE
        }
        if (claim != null && t >= claimUntil) claim = null
    }

    fun view(): View {
        val t = now()
        // Off the screen is as with no session at all: only an action under way still has its glow.
        val onScreen = up && !away
        val glow = when {
            paused -> null
            acting -> Glow.ACTING
            onScreen && result == null -> Glow.THINKING
            else -> null
        }
        val tone = effectiveTone()
        val form = claim?.takeIf { onScreen && t < claimUntil && result == null && tone != Tone.WAITING }
        return View(
            pill = onScreen,
            title = client.uppercase(Locale.ROOT),
            status = if (onScreen) written else "",
            folded = onScreen && folded && written.isNotEmpty(),
            tone = tone,
            final = result != null,
            time = if (onScreen) elapsed((if (frozenAt != NONE) frozenAt else t) - startedAt) else "",
            glow = glow,
            motion = form?.let { Motion(it, claimSince) },
            wakeAt = wakeAt(t),
        )
    }

    /**
     * The pill for a session's recording, or null when no session runs. The status is the one the agent asked for:
     * the pill itself may still hold the line before it, for the write cadence, or have left the screen.
     */
    fun recorded(): RecordedPill? {
        expire()
        return if (running) RecordedPill(client.uppercase(Locale.ROOT), status, now() - startedAt) else null
    }

    private fun start(t: Long, label: String) {
        clear()
        startedAt = t
        client = label
    }

    /**
     * Ends a session whose minute is over, and a result whose hold is. Asked first wherever it matters: on a phone that
     * slept, no frame did it.
     */
    private fun expire() {
        if (!up) return
        val over = if (result != null) real() >= heldFrom + FINAL_HOLD_MS else !acting && real() >= seenAt + DEATH_MS
        if (over) clear()
    }

    /** What was still due on the pill is dropped, and the next line is written at once, as a session's first is. */
    private fun leave() {
        away = true
        foldAt = NONE
        writeAt = NONE
        lastWriteAt = NONE
    }

    /** The status line and its tone, before an action in flight turns thinking into acting. */
    private fun shown(): Pair<String, Tone> {
        val outcome = result
        return when {
            outcome != null -> (if (outcome == Result.DONE) NoticeCopy.PILL_DONE else finalText.ifBlank { status }) to outcome.tone
            paused -> NoticeCopy.PILL_PAUSED to Tone.GUARDED
            reconnecting -> NoticeCopy.PILL_RECONNECTING to Tone.WAITING
            else -> status to Tone.THINKING
        }
    }

    /** The tone the pill shows: thinking turns to acting while an action runs (`_effectiveTone`). */
    private fun effectiveTone(): Tone {
        val tone = shown().second
        return if (tone == Tone.THINKING && acting) Tone.ACTING else tone
    }

    /** The extension's `update()`: a new status or tone opens the pill, and the text is written on its cadence. */
    private fun restate(t: Long) {
        val next = shown().first to effectiveTone()
        if (next != lastShown) {
            lastShown = next
            folded = false
            foldAt = NONE
        }
        scheduleWrite(t, final = result != null)
    }

    /** An action starting or ending changes only the tone the next status is compared with. */
    private fun restyle() {
        if (up) lastShown = lastShown?.first?.let { it to effectiveTone() }
    }

    /**
     * `_scheduleTextWrite`: a result and the session's first write go at once; otherwise the write
     * waits until [TEXT_DEBOUNCE_MS] and [MIN_DISPLAY_MS] since the last write have passed. A write
     * already waiting takes whatever status is wanted when it comes due.
     */
    private fun scheduleWrite(t: Long, final: Boolean) {
        if (final) {
            write(t)
            return
        }
        val first = lastWriteAt == NONE
        val wait = maxOf(TEXT_DEBOUNCE_MS, if (first) 0L else MIN_DISPLAY_MS)
        val since = if (first) Long.MAX_VALUE else t - lastWriteAt
        if (since >= wait && writeAt == NONE) {
            write(t)
            return
        }
        if (writeAt == NONE) writeAt = t + maxOf(0L, wait - since)
    }

    /** `_flushPendingText`: the wanted status goes on the pill, which opens, and the fold is armed. */
    private fun write(t: Long) {
        writeAt = NONE
        written = shown().first
        lastWriteAt = t
        folded = false
        armFold(t)
    }

    /** `_armFold`: the fold is set again from now, unless the pill must stay open. */
    private fun armFold(t: Long) {
        foldAt = NONE
        if (!running || away || acting || paused || reconnecting || folded) return
        foldAt = t + FOLD_AFTER_MS
    }

    private fun wakeAt(t: Long): Long {
        if (!up) return NONE
        val due = ArrayList<Long>(5)
        // How long things stay is on the other clock, this far ahead of the screen's.
        val ahead = real() - t
        if (result != null) due.add(heldFrom + FINAL_HOLD_MS - ahead)
        else if (!acting) due.add(seenAt + (if (away) DEATH_MS else QUIET_MS) - ahead)
        // The timer's next whole second.
        if (running && !away) due.add(startedAt + ((t - startedAt) / 1000 + 1) * 1000)
        if (foldAt != NONE) due.add(foldAt)
        if (writeAt != NONE) due.add(writeAt)
        if (!away && claim != null && claimUntil > t) due.add(claimUntil)
        return due.minOrNull() ?: NONE
    }

    companion object {
        /** How long the overlay stays after the agent's last sign of work. The phone's own (owner, 2026-12-23). */
        const val QUIET_MS = 18_000L

        /** How long the session, its timer and its client's name outlive that sign. */
        const val DEATH_MS = 60_000L
        const val FOLD_AFTER_MS = 2_600L
        const val FINAL_HOLD_MS = 3_000L
        /** PROGRESS_TEXT_DEBOUNCE_MS and MIN_DISPLAY_DURATION_MS. */
        const val TEXT_DEBOUNCE_MS = 400L
        const val MIN_DISPLAY_MS = 1_200L
        /** How long one bridge frame keeps the pill's motion going (ACTIVITY_TTL_MS). */
        const val ACTIVITY_TTL_MS = 60_000L
        private const val NONE = -1L

        /** `M:SS`, as the extension's pill writes it. */
        fun elapsed(ms: Long): String {
            val seconds = (ms.coerceAtLeast(0) / 1000)
            val rest = seconds % 60
            return "${seconds / 60}:${if (rest < 10) "0" else ""}$rest"
        }
    }
}
