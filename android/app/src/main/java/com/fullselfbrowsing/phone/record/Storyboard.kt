package com.fullselfbrowsing.phone.record

import java.util.Locale

/**
 * What playback shows at one instant. [base] and [over] index the timeline's frames, -1 for none.
 * [fade] is how much of [over] shows. [markAgeMs] is the age of the action's highlight, -1 when none is drawn.
 */
internal data class StoryState(
    val base: Int,
    val over: Int,
    val fade: Float,
    val action: Int,
    val markAgeMs: Long,
    val acting: Boolean,
)

/**
 * Turns a recording into playback time. Every action gets the same beat, however long the agent took, and
 * everything drawn is a function of the playback position alone. A seek or a speed change therefore shows
 * exactly the frame that time always shows: nothing accumulates, so nothing can drift.
 *
 * A beat: settle onto the screen before the action, the highlight and ripple, a crossfade to the screen
 * after it, and a hold.
 */
internal class Storyboard(timeline: RecordingTimeline) {
    private val frames = timeline.frames
    private val actions = timeline.actions
    private val before = IntArray(actions.size)
    private val after = IntArray(actions.size)
    private val lastFrame = frames.indices.maxByOrNull { frames[it].at } ?: -1

    val durationMs: Long = LEAD_MS + actions.size * BEAT_MS + TAIL_MS
    /** Where each action's beat starts. */
    val ticks: List<Long> = actions.indices.map { LEAD_MS + it * BEAT_MS }

    init {
        for (index in actions.indices) {
            val at = actions[index].at
            val nextAt = actions.getOrNull(index + 1)?.at ?: Long.MAX_VALUE
            var shownBefore = -1
            var shownAfter = -1
            frames.forEachIndexed { frame, recorded ->
                if (recorded.at <= at && (shownBefore < 0 || recorded.at >= frames[shownBefore].at)) shownBefore = frame
                if (recorded.at > at && recorded.at < nextAt && (shownAfter < 0 || recorded.at < frames[shownAfter].at)) {
                    shownAfter = frame
                }
            }
            if (shownBefore < 0 && frames.isNotEmpty()) shownBefore = 0
            before[index] = shownBefore
            after[index] = if (shownAfter >= 0) shownAfter else shownBefore
        }
    }

    /** With [animate] false, as when the system's animations are off, stills cut and the highlight holds still. */
    fun stateAt(t: Long, animate: Boolean = true): StoryState {
        val time = t.coerceIn(0, durationMs)
        if (actions.isEmpty()) return StoryState(lastFrame, -1, 0f, -1, -1, false)
        if (time < LEAD_MS) return StoryState(before[0], -1, 0f, -1, -1, false)
        val index = ((time - LEAD_MS) / BEAT_MS).toInt()
        if (index >= actions.size) return StoryState(after[actions.size - 1], -1, 0f, actions.size - 1, -1, false)
        val beat = time - LEAD_MS - index * BEAT_MS
        val shown = if (index == 0) before[0] else after[index - 1]
        val from = before[index]
        val to = after[index]
        // The highlight belongs to a picture of the screen. A slate has none to point at.
        val marked = actions[index].marked && frames.getOrNull(from)?.still != null
        return when {
            beat < SETTLE_MS ->
                if (shown != from) cross(shown, from, beat, index, animate)
                else StoryState(from, -1, 0f, index, -1, false)
            beat < MARK_END_MS -> {
                val age = if (!marked) -1 else if (animate) beat - SETTLE_MS else 0
                StoryState(from, -1, 0f, index, age, true)
            }
            beat < FADE_END_MS ->
                if (to != from) cross(from, to, beat - MARK_END_MS, index, animate)
                else StoryState(from, -1, 0f, index, -1, false)
            else -> StoryState(to, -1, 0f, index, -1, false)
        }
    }

    /** The action whose beat holds [t], or -1 before the first. */
    fun actionAt(t: Long): Int {
        val time = t.coerceIn(0, durationMs)
        if (actions.isEmpty() || time < LEAD_MS) return -1
        return ((time - LEAD_MS) / BEAT_MS).toInt().coerceAtMost(actions.size - 1)
    }

    /** The start of the current beat, or of the one before when [t] is just past that start. */
    fun previous(t: Long): Long {
        val index = actionAt(t)
        if (index < 0) return 0
        val start = ticks[index]
        if (t - start >= BACK_MS) return start
        return if (index > 0) ticks[index - 1] else 0
    }

    fun next(t: Long): Long = ticks.getOrNull(actionAt(t) + 1) ?: durationMs

    /** When the action happened in the real session, as m:ss. */
    fun elapsedLabel(index: Int): String = clock(actions[index].at)

    private fun cross(from: Int, to: Int, elapsed: Long, index: Int, animate: Boolean): StoryState {
        val linear = elapsed / FADE_MS.toFloat()
        val fade = if (animate) linear * linear * (3 - 2 * linear) else if (elapsed < FADE_MS / 2) 0f else 1f
        return StoryState(from, to, fade, index, -1, false)
    }

    companion object {
        const val BEAT_MS = 1600L
        const val LEAD_MS = 400L
        const val TAIL_MS = 600L
        /** The settle and the crossfade use the medium motion token. */
        const val FADE_MS = 250L
        /** Where in a beat the highlight starts. */
        const val SETTLE_MS = FADE_MS
        /** Where it ends: it lasts as long as it does live. */
        const val MARK_END_MS = SETTLE_MS + 850L
        private const val FADE_END_MS = MARK_END_MS + FADE_MS
        private const val BACK_MS = 300L

        fun clock(ms: Long): String = String.format(Locale.ROOT, "%d:%02d", ms / 60_000, ms / 1_000 % 60)

        /**
         * How far playback moves for one display frame [frameNanos] long. A longer gap, as when the app was
         * in the background, counts as [MAX_FRAME_MS], so playback resumes where it was rather than skipping ahead.
         */
        fun advance(frameNanos: Long, speed: Float): Double = (frameNanos / 1_000_000.0).coerceIn(0.0, MAX_FRAME_MS) * speed

        private const val MAX_FRAME_MS = 100.0
    }
}
