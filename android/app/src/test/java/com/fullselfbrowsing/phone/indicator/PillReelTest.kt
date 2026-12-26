package com.fullselfbrowsing.phone.indicator

import com.fullselfbrowsing.phone.indicator.VisualSession.Tone
import com.fullselfbrowsing.phone.record.RecordedAction
import com.fullselfbrowsing.phone.record.RecordedFrame
import com.fullselfbrowsing.phone.record.RecordedPill
import com.fullselfbrowsing.phone.record.RecordingTimeline
import com.fullselfbrowsing.phone.record.Storyboard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.Modifier
import java.util.TreeMap

/**
 * The status pill in playback (quick task 261221-84k): what it says when, and that a position always shows the same
 * pill. Text has no width on the JVM, so the shapes here are the ones a pill with empty text takes.
 */
class PillReelTest {
    private fun step(at: Long, status: String?, tool: String = "click") =
        RecordedAction(at, tool, "Tapped control", "com.android.settings", pill = status?.let { RecordedPill("CLAUDE", it, at) })

    private fun recording(
        vararg steps: RecordedAction,
        status: String = "completed",
        end: RecordedPill? = RecordedPill("CLAUDE", "Tapping Send", 65_000),
    ) = RecordingTimeline(
        "6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b", 0, 1080, 2400, 3f,
        listOf(RecordedFrame(0, "0001.webp", null, 1080, 2400)), steps.toList(), status = status, pill = end,
    )

    private val three = recording(
        step(0, "Opening WhatsApp"), step(9_000, "Finding Rory", "waitForElement"), step(61_000, "Tapping Send"),
    )

    private fun RecordingTimeline.cues() = PillReel.cues(this, Storyboard(this).ticks)
    private fun RecordingTimeline.reel() = PillReel(this, Storyboard(this).ticks)
    private fun RecordingTimeline.at(t: Long) = cues().last { it.at <= t }.view

    private fun look(position: PillPosition = PillPosition.TOP, motion: Boolean = true, animate: Boolean = true) =
        PillReel.Look(PillPainter.Screen.of(360f, 800f, top = 40f, bottom = 24f), position, motion, animate)

    @Test fun thePillIsUpAndAtRestWhenPlaybackOpensPaused() {
        val pill = three.reel().seek(0, look(motion = false))
        assertTrue(pill.up)
        assertFalse("nothing is still opening", pill.moving(0))
        val pose = pill.pose(0)
        assertEquals(1f, pose.opacity, 0f)
        assertEquals(1f, pose.scale, 0f)
        // Open, with one line, in its slot: centred, below the status bar.
        assertEquals(PillGeometry.fullHeight(1), pose.h, 0f)
        assertEquals(180f, pose.left + pose.w / 2f, 1e-3f)
        assertEquals(40f, pose.top, 0f)
        assertEquals("Opening WhatsApp", three.at(0).status)
    }

    @Test fun thePillDocksWhereTheSettingPutsIt() {
        val pose = three.reel().seek(0, look(PillPosition.BOTTOM)).pose(0)
        assertEquals(800f - 24f, pose.top + pose.h, 1e-3f)
    }

    @Test fun eachActionsLineStandsWhereNextLands() {
        val story = Storyboard(three)
        val reel = three.reel()
        three.actions.forEachIndexed { index, action ->
            val tick = story.ticks[index]
            // Next, and the caption under the stage, name this action from here on.
            assertEquals(index, story.actionAt(tick))
            val view = three.at(tick)
            assertEquals(action.pill!!.status, view.status)
            assertEquals("CLAUDE", view.title)
            assertEquals(VisualSession.elapsed(action.at), view.time)
            assertFalse("line $index has crossed over", reel.seek(tick, look(motion = false)).moving(tick))
        }
        assertEquals(listOf("0:00", "0:09", "1:01"), story.ticks.map { three.at(it).time })
    }

    @Test fun thePillLooksBusyExactlyWhileItsHighlightShows() {
        val story = Storyboard(three)
        for (t in 0..story.durationMs) {
            assertEquals("at $t", story.stateAt(t).acting, three.at(t).tone == Tone.ACTING)
        }
    }

    @Test fun afterTheLastActionThePillSaysHowTheSessionEnded() {
        fun ending(status: String, end: RecordedPill? = RecordedPill("CLAUDE", "Tapping Send", 65_000)) =
            recording(step(0, "Opening WhatsApp"), step(9_000, "Tapping Send"), status = status, end = end)
                .let { it.at(Storyboard(it).durationMs) }
        val done = ending("completed")
        assertEquals("Done" to Tone.DONE, done.status to done.tone)
        assertEquals("the timer stops when the task did", "1:05", done.time)
        val failed = ending("failed")
        assertEquals("Task failed" to Tone.ERROR, failed.status to failed.tone)
        // An unpaired or dropped session is saved as partial too, and its pill showed no result.
        val partial = ending("partial")
        assertEquals("Tapping Send" to Tone.THINKING, partial.status to partial.tone)
        // A call marked final took the pill away before the task closed, so no result was ever on it.
        assertFalse(ending("completed", end = null).pill)
    }

    @Test fun theResultIsUpBeforePlaybackEnds() {
        val last = Storyboard(three).durationMs
        val pill = three.reel().seek(last, look())
        assertTrue(pill.up)
        assertFalse(pill.moving(last))
    }

    @Test fun anActionWithNoPillShowsNone() {
        val gap = recording(step(0, "Opening WhatsApp"), step(9_000, null), step(12_000, "Tapping Send"))
        val story = Storyboard(gap)
        val reel = gap.reel()
        assertTrue(reel.seek(story.ticks[0], look()).up)
        // Gone by the time the highlight of the step that had none is over.
        assertFalse(gap.at(story.ticks[1]).pill)
        assertFalse(reel.seek(story.ticks[1] + Storyboard.MARK_END_MS - 1, look()).up)
        assertTrue(reel.seek(story.ticks[2], look()).up)
        assertEquals("Tapping Send", gap.at(story.ticks[2]).status)
    }

    @Test fun aRecordingFromBeforeThePillWasKeptPlaysWithoutOne() {
        val old = recording(step(0, null), step(9_000, null), end = null)
        assertTrue(old.cues().isEmpty())
        val reel = old.reel()
        for (t in listOf(0L, 700L, 2_500L, Storyboard(old).durationMs)) assertFalse(reel.seek(t, look()).up)
        assertTrue(recording(end = null).cues().isEmpty())
    }

    @Test fun aWaitOrbitsAndTheRestSweeps() {
        val forms = three.cues().map { it.view.motion?.form }
        val sweep = IconActivity.Form.SWEEP
        val orbit = IconActivity.Form.ORBIT
        assertEquals(listOf(sweep, sweep, orbit, orbit, sweep, sweep, null), forms)
        // One motion runs on through the actions that share it, so the sweep does not jump back at each.
        val same = recording(step(0, "Opening WhatsApp"), step(9_000, "Tapping Send"), status = "partial").cues()
        assertEquals(1, same.map { it.view.motion }.toSet().size)
    }

    @Test fun withHighlightsOffThePillHoldsStillAndWithAnimationsOffItCuts() {
        val tick = Storyboard(three).ticks[1]
        assertTrue(three.reel().seek(tick, look()).moving(tick))
        assertFalse(three.reel().seek(tick, look(motion = false)).moving(tick))
        // Each change is complete as it is made, and nothing moves until the next one.
        val cut = three.reel()
        val still = look(animate = false)
        three.cues().zipWithNext { cue, next ->
            assertEquals("from ${cue.at}", state(cut.seek(cue.at, still), cue.at), state(cut.seek(next.at - 1, still), next.at - 1))
        }
    }

    @Test fun aPositionShowsTheSamePillHoweverItWasReached() {
        // One of each: a spawn, lines, a wait's bead, a step with no pill, a return and a result.
        val recording = recording(
            step(0, "Opening WhatsApp"), step(9_000, "Finding Rory", "waitForElement"), step(12_000, "Typing the reply"),
            step(20_000, null), step(61_000, "Tapping Send"),
        )
        val times = (0..Storyboard(recording).durationMs step 16).toList()
        val played = recording.reel()
        val frames = times.map { state(played.seek(it, look()), it) }
        val back = recording.reel()
        for (index in times.indices.reversed()) {
            val t = times[index]
            assertEquals("dragged back to $t", frames[index], state(back.seek(t, look()), t))
            assertEquals("one jump to $t", frames[index], state(recording.reel().seek(t, look()), t))
        }
        assertTrue("the pill did move", frames.toSet().size > times.size / 2)
    }

    @Test fun aSettingChangedDuringPlaybackShowsWhatItWouldHaveShownAllAlong() {
        val t = Storyboard(three).ticks[1] + 100
        val changed = three.reel()
        changed.seek(t, look())
        assertEquals(state(three.reel().seek(t, look(PillPosition.BOTTOM)), t), state(changed.seek(t, look(PillPosition.BOTTOM)), t))
    }

    /**
     * All the painter holds that can show, read at [t]: its box, its texts, and every value under a transition. A
     * field that remembered which frames were drawn would differ between two ways to the same position.
     */
    private fun state(painter: PillPainter, t: Long): Map<String, Any?> {
        val out = TreeMap<String, Any?>()
        fun read(owner: Any, prefix: String) {
            for (field in owner.javaClass.declaredFields) {
                if (Modifier.isStatic(field.modifiers)) continue
                field.isAccessible = true
                val value = field.get(owner) ?: continue
                when {
                    value is Transitioned<*> -> out[prefix + field.name] = value.value(t)
                    value is Number || value is String || value is Boolean || value is Enum<*> -> out[prefix + field.name] = value
                    field.type.simpleName == "Item" -> read(value, prefix + field.name + ".")
                }
            }
        }
        read(painter, "")
        // The fields this reads are the ones the pill is drawn from.
        assertTrue(out.keys.containsAll(listOf("shapeW", "inText", "outText", "textAt", "time", "tone", "orbitAt", "status.opacity")))
        // A pill that is gone draws nothing, whatever it still remembers.
        return if (painter.up) out + ("pose" to painter.pose(t)) else mapOf("up" to false)
    }
}
