package com.fullselfbrowsing.phone.indicator

import android.graphics.Canvas
import com.fullselfbrowsing.phone.indicator.VisualSession.Tone
import com.fullselfbrowsing.phone.record.RecordedPill
import com.fullselfbrowsing.phone.record.RecordingTimeline
import com.fullselfbrowsing.phone.record.Storyboard
import com.fullselfbrowsing.phone.shell.NoticeCopy

/**
 * The status pill of a recorded session, drawn in playback by the live pill's own code ([PillPainter]). No still
 * holds the pill, because pictures leave the overlay out, so the recording keeps what it said ([RecordedPill]).
 *
 * The pill moves from one state to the next, so what it shows at one moment depends on the changes before it. The
 * reel makes every change at its own playback time and starts over when playback goes back. The same position
 * therefore shows the same pill, however it was reached. [ticks] is where each action's beat starts
 * ([Storyboard.ticks]). Main thread only.
 */
internal class PillReel(timeline: RecordingTimeline, ticks: List<Long>) {
    /** From [at] on playback time the pill shows [view], or leaves when the view has no pill. */
    data class Cue(val at: Long, val view: VisualSession.View)

    /**
     * The still's screen, and the settings the live pill follows: its place, the highlights switch, and the system's
     * animations.
     */
    data class Look(val screen: PillPainter.Screen, val position: PillPosition, val motion: Boolean, val animate: Boolean)

    private val cues = cues(timeline, ticks)
    private val painter = timeline.run { PillPainter(density, PillPainter.Screen.of(width / density, height / density)) }
    private var look: Look? = null
    private var next = 0
    private var at = Long.MIN_VALUE

    /** Draws the pill at playback time [t] on [canvas], in the recorded screen's pixels. */
    fun draw(canvas: Canvas, t: Long, look: Look) = seek(t, look).draw(canvas, t)

    /** The painter, brought to [t]. */
    fun seek(t: Long, look: Look): PillPainter {
        if (t < at || look != this.look) {
            painter.destroy()
            painter.screen = look.screen
            this.look = look
            next = 0
        }
        at = t
        while (next < cues.size && cues[next].at <= t) {
            val cue = cues[next++]
            painter.step(cue.at)
            painter.apply(cue.view, cue.view.pill, look.position, look.motion, cue.at, reduced = !look.animate)
        }
        painter.step(t)
        return painter
    }

    companion object {
        private val GONE = VisualSession.View(
            pill = false, title = "", status = "", folded = false, tone = Tone.THINKING, final = false, time = "",
            glow = null, motion = null, wakeAt = -1L,
        )

        /**
         * Every change of the pill in playback, oldest first; none for a recording that kept no pill.
         *
         * An action's line comes up as the highlight before it ends, so it stands by the time its own beat starts, where
         * Next lands. The first one comes up a beat before playback, which opens paused at 0. The pill has its acting look
         * while the highlight shows. After the last action it says how the session ended, if it was still up then.
         */
        fun cues(timeline: RecordingTimeline, ticks: List<Long>): List<Cue> {
            val actions = timeline.actions
            if (actions.none { it.pill != null }) return emptyList()
            val cues = ArrayList<Cue>(actions.size * 2 + 1)
            var motion: VisualSession.Motion? = null
            var from = -Storyboard.BEAT_MS
            actions.forEachIndexed { index, action ->
                val pill = action.pill
                if (pill == null) {
                    cues.add(Cue(from, GONE))
                } else {
                    // As live: a motion runs on while its form stays the same, and a call with none of its own leaves it be.
                    val form = IconActivity.tool(action.tool)
                    if (form != null && form != motion?.form) motion = VisualSession.Motion(form, from)
                    cues.add(Cue(from, shown(pill, pill.status, Tone.THINKING, motion)))
                    cues.add(Cue(ticks[index] + Storyboard.SETTLE_MS, shown(pill, pill.status, Tone.ACTING, motion)))
                }
                from = ticks[index] + Storyboard.MARK_END_MS
            }
            cues.add(Cue(from, end(timeline, motion)))
            return cues
        }

        /** The pill once the last action is over. A session saved as partial may have shown no result, so its line stays. */
        private fun end(timeline: RecordingTimeline, motion: VisualSession.Motion?): VisualSession.View {
            val pill = timeline.pill ?: return GONE
            return when (timeline.status) {
                "completed" -> shown(pill, NoticeCopy.PILL_DONE, Tone.DONE, null)
                "failed" -> shown(pill, NoticeCopy.PILL_FAILED, Tone.ERROR, null)
                else -> shown(pill, pill.status, Tone.THINKING, motion)
            }
        }

        private fun shown(pill: RecordedPill, status: String, tone: Tone, motion: VisualSession.Motion?) = VisualSession.View(
            pill = true, title = pill.title, status = status, folded = false, tone = tone, final = tone.ended,
            time = VisualSession.elapsed(pill.elapsedMs), glow = null, motion = motion, wakeAt = -1L,
        )
    }
}
