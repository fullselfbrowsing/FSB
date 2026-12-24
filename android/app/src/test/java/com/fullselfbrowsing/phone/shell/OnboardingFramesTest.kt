package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.abs

/**
 * The flight engine against the design's motion frame pages (android/design/onboarding/html Through1-5.html, Code1-5.html,
 * SwipeHalf.html and SwipeBlocked.html), which print every flying element's inline `translate`, `opacity` and `filter`
 * as the design's `camera()` set them (D-05, D-08). Each value is held to the page's printed precision.
 */
class OnboardingFramesTest {
    private val folder = "android/design/onboarding/html"

    /** The 12 motion frame pages, and the inline triples each prints. */
    private val pages = linkedMapOf(
        "Through1.html" to 17, "Through2.html" to 17, "Through3.html" to 17, "Through4.html" to 19, "Through5.html" to 19,
        "Code1.html" to 20, "Code2.html" to 20, "Code3.html" to 20, "Code4.html" to 22, "Code5.html" to 22,
        "SwipeHalf.html" to 18, "SwipeBlocked.html" to 19,
    )

    /** `apply()`'s inline style (Main.html lines 499-501): z, opacity, then blur and saturation when drawn, and hidden. */
    private val triple =
        Regex("""translate: 0px 0px (-?[\d.]+)px; opacity: ([\d.]+)(?:; filter: blur\(([\d.]+)px\)(?: saturate\(([\d.]+)\))?)?(; visibility: hidden)?""")

    /** The bloom's inline style (`origins()` and `cue()`, lines 487 and 509): where it is, its opacity and its scale. */
    private val bloom =
        Regex("""width: 860px; height: 860px;[^"]*left: (-?[\d.]+)px; top: (-?[\d.]+)px; opacity: ([\d.]+); transform: translate\(-50%, -50%\) scale\(([\d.]+)\)""")

    /** One printed frame of one element. B defaults to 0 and S to 1, as a missing filter draws neither. */
    private class Frame(val z: Float, val alpha: Float, val blur: Float, val saturation: Float, val hidden: Boolean, val text: String)

    private fun html(page: String): String = repoFile("$folder/$page").readText()

    private fun frames(page: String): List<Frame> = triple.findAll(html(page)).map {
        val (z, alpha, blur, saturation, hidden) = it.destructured
        Frame(z.toFloat(), alpha.toFloat(), blur.ifEmpty { "0" }.toFloat(), saturation.ifEmpty { "1" }.toFloat(), hidden.isNotEmpty(), it.value)
    }.toList()

    /**
     * [look] as `apply()` prints it matches [frame]: alpha within .001, blur and saturation within .01. A blur at or under
     * .05 is not drawn, and a saturation is drawn only with a blur and under .99 (line 500).
     */
    private fun same(look: Look, frame: Frame): Boolean =
        abs(look.alpha - frame.alpha) <= .001f &&
            abs((if (look.blurs) look.blur else 0f) - frame.blur) <= .01f &&
            abs((if (look.desaturates) look.saturation else 1f) - frame.saturation) <= .01f &&
            look.hidden == frame.hidden

    @Test fun everyInlineFrameIsTheEnginesLook() {
        var checked = 0
        var clamped = 0
        for ((page, count) in pages) {
            val frames = frames(page)
            assertEquals("$page's inline frames", count, frames.size)
            for (frame in frames) {
                // At the clamps opacity is 0 whatever d is, so d cannot be recovered from z.
                if (frame.z == 760f || frame.z == 1000f) {
                    clamped++
                    continue
                }
                // Ahead, z = -900d. In front, z is -820d flown past, or -1500d for the door: one of the two must match.
                val readings = if (frame.z < 0f) listOf(-frame.z / 900f to false) else listOf(-frame.z / 820f to false, -frame.z / 1500f to true)
                val match = readings.firstOrNull { (d, door) -> same(Depth.look(d, door, calm = false), frame) }
                assertNotNull("$page: ${frame.text}", match)
                val (d, door) = match!!
                assertEquals("$page: ${frame.text}", frame.z, Depth.z(d, door, calm = false), .051f)
                checked++
            }
        }
        assertEquals(pages.values.sum(), checked + clamped)
        assertTrue(checked > 200)
    }

    @Test fun through1sBloomIsTheArrivingLeadsCue() {
        val (_, _, opacity, scale) = bloom.find(html("Through1.html"))!!.destructured
        assertEquals(.037f, opacity.toFloat(), 0f)
        assertEquals(.333f, scale.toFloat(), 0f)
        // Access's eyebrow, the lead, is at .98836 at 160 ms (12-RESEARCH "Code Examples").
        val cue = Depth.cue(.98836f)
        assertEquals(opacity.toFloat(), cue, 0f)
        assertEquals(scale.toFloat(), .3f + .9f * cue, .0005f)
    }

    @Test fun theDragPagesBloomFromTheirLead() {
        for (page in listOf("SwipeHalf.html", "SwipeBlocked.html")) {
            // The first element is the eyebrow, the lead of the plane in focus, dragged towards the camera.
            val lead = frames(page).first()
            val cue = Depth.cue(-lead.z / 820f)
            val (left, top, opacity, scale) = bloom.find(html(page))!!.destructured
            assertEquals(page, opacity.toFloat(), cue, .00051f)
            assertEquals(page, scale.toFloat(), .3f + .9f * cue, .00051f)
            // Nothing was pressed, so the vanishing point stays at the stage centre.
            assertEquals(page, 192f, left.toFloat(), 0f)
            assertEquals(page, 416f, top.toFloat(), 0f)
        }
    }

    /**
     * The planes' items in markup order, with k (UI-SPEC "Items per plane"), as the frame pages list them: Welcome with
     * Get started at .8; Access while off; Pair with the finder at .42; Allow with the flow at .3; Done, whose meta (.5)
     * comes after the vast mark.
     */
    private val markup = listOf(
        listOf(0f, .3f, .5f, .58f, .66f, .8f, .9f),
        listOf(0f, .08f, .2f, .38f, .46f, .55f, .62f, .7f, .75f, .8f),
        listOf(0f, .08f, .2f, .3f, .42f, .55f, .7f, .75f, .8f),
        listOf(0f, .08f, .16f, .3f, .42f, .49f, .56f, .63f, .7f, .75f, .8f),
        listOf(0f, .1f, .2f, .3f, .37f, .44f, .51f, .55f, .62f, .7f, .5f),
    )

    /** One recorded frame: the page, its time after the flight began (android/design/onboarding/screens.csv), its planes. */
    private class Shot(val page: String, val t: Double, val planes: List<Int>)

    private fun scene(): Pair<ObCamera, List<List<ObItem>>> {
        val camera = ObCamera().apply { setStage(384f, 832f) }
        val items = markup.mapIndexed { plane, ks ->
            ks.mapIndexed { i, k -> ObItem(plane, k, always = (plane == 2 && i == 4) || (plane == 3 && i == 3)) }
        }
        items.flatten().forEach(camera::add)
        return camera to items
    }

    private fun runTo(camera: ObCamera, until: Double) {
        var t = 0.0
        while (t < until) {
            val next = minOf(t + Depth.FRAME_MS, until)
            camera.frame(next, (next - t).toFloat())
            t = next
        }
    }

    /**
     * The two recorded flights, replayed: "Diving through the button" (Get started pressed, Welcome to Access) and "Diving
     * through the code" (the finder selected, Pair to Allow). Every element of every page comes out at the printed z,
     * opacity, blur and saturation, and the bloom at its printed opacity and scale, and within 1 of its place. The
     * doors' centres are where the bloom settles: Get started's 268 below the stage centre (top 684), the finder's 6 left
     * and 40 below (left 186, top 456). The page's frame timing decides the frame the vanishing point snaps on, hence 1.
     */
    @Test fun theRecordedFlightsReplayEveryElement() {
        var blooms = 0
        val button = listOf(Shot("Through1.html", 160.0, listOf(0, 1)), Shot("Through2.html", 280.0, listOf(0, 1)),
            Shot("Through3.html", 380.0, listOf(0, 1)), Shot("Through4.html", 480.0, listOf(1, 2)), Shot("Through5.html", 620.0, listOf(1, 2)))
        for (shot in button) {
            val (camera, items) = scene()
            val getStarted = items[0][5].apply { cy = 268f }
            camera.press(getStarted, 0.0)
            camera.set(1, instant = false, now = 0.0)
            runTo(camera, shot.t)
            blooms += compare(shot, camera, items)
        }
        val code = listOf(Shot("Code1.html", 200.0, listOf(2, 3)), Shot("Code2.html", 300.0, listOf(2, 3)),
            Shot("Code3.html", 380.0, listOf(2, 3)), Shot("Code4.html", 460.0, listOf(3, 4)), Shot("Code5.html", 580.0, listOf(3, 4)))
        for (shot in code) {
            val (camera, items) = scene()
            camera.set(2, instant = true, now = 0.0)
            items[2][4].apply {
                cx = -6f
                cy = 40f
                selected = true
            }
            camera.set(3, instant = false, now = 0.0)
            runTo(camera, shot.t)
            blooms += compare(shot, camera, items)
        }
        // Through5's export has no bloom; every other page has one.
        assertEquals(9, blooms)
    }

    /** Compares [shot]'s page with the replay, element by element. Returns 1 when the page has a bloom to compare. */
    private fun compare(shot: Shot, camera: ObCamera, items: List<List<ObItem>>): Int {
        val frames = frames(shot.page)
        val shown = shot.planes.flatMap { items[it] }
        assertEquals(shot.page, frames.size, shown.size)
        for ((frame, item) in frames.zip(shown)) {
            val look = Depth.look(item.p, item.door, calm = false)
            assertEquals("${shot.page}: ${frame.text}", frame.z, Depth.z(item.p, item.door, calm = false), .051f)
            assertTrue("${shot.page}: ${frame.text} against $look", same(look, frame))
        }
        val found = bloom.find(html(shot.page)) ?: return 0
        val (left, top, opacity, scale) = found.destructured
        val cue = camera.cue()
        assertEquals(shot.page, opacity.toFloat(), cue, .00051f)
        assertEquals(shot.page, scale.toFloat(), .3f + .9f * cue, .00051f)
        assertEquals(shot.page, left.toFloat(), 192f + camera.vx, 1f)
        assertEquals(shot.page, top.toFloat(), 416f + camera.vy, 1f)
        return 1
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
