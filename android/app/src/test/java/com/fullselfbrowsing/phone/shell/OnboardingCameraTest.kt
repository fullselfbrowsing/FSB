package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The flight engine against the design's `camera()` (android/design/onboarding/html/Main.html lines 458-581): its formulas,
 * the golden values of the motion frame pages worked from them (12-RESEARCH "Code Examples"), the door, the drag's settle,
 * the calm branch and the rest snap (D-08, D-09).
 */
class OnboardingCameraTest {
    /** The design's frame, 384 x 832, whose stage centre is (192, 416). */
    private fun camera(calm: Boolean = false) = ObCamera().apply {
        setStage(384f, 832f)
        this.calm = calm
    }

    /** Welcome's items in markup order (UI-SPEC "Items per plane"). Get started is the one at .8. */
    private val welcomeK = listOf(0f, .3f, .5f, .58f, .66f, .8f, .9f)

    /** Access's items while FSB is off, the blocked note included. */
    private val accessK = listOf(0f, .08f, .2f, .38f, .46f, .55f, .62f, .7f, .75f, .8f)

    private class Run(val camera: ObCamera, val welcome: List<ObItem>, val access: List<ObItem>) {
        val getStarted get() = welcome[5]
        val all get() = welcome + access
        var t = 0.0

        /** Steps 16.67 ms frames up to [until], the last one shorter. */
        fun runTo(until: Double) {
            while (t < until) {
                val next = minOf(t + Depth.FRAME_MS, until)
                camera.frame(next, (next - t).toFloat())
                t = next
            }
        }
    }

    /**
     * Through1-5: Get started, whose centre is 268 below the stage's (the bloom's top settles at 684 = 416 + 268), is
     * pressed at 0, and the flight from Welcome to Access starts at 0.
     */
    private fun through(calm: Boolean = false): Run {
        val camera = camera(calm)
        val welcome = welcomeK.map { ObItem(0, it) }
        val access = accessK.map { ObItem(1, it) }
        (welcome + access).forEach(camera::add)
        welcome[5].cy = 268f
        camera.press(welcome[5], 0.0)
        camera.set(1, instant = false, now = 0.0)
        return Run(camera, welcome, access)
    }

    private fun tweenOf(item: ObItem): ObTween = item.tween ?: throw AssertionError("no tween")

    // The curves, the durations and the stagger (lines 461, 535 and 540)

    @Test fun curvesAreTheScripts() {
        assertEquals(.0625f, Depth.inOut(.25f), 1e-6f)
        assertEquals(.875f, Depth.out(.5f), 1e-6f)
        assertEquals(.5f, Depth.inOut(.5f), 1e-6f)
        assertEquals(0f, Depth.inOut(0f), 1e-6f)
        assertEquals(1f, Depth.inOut(1f), 1e-6f)
        assertEquals(1f, Depth.out(1f), 1e-6f)
    }

    @Test fun durationsAddAHopForEachStepPastTheFirstUpToThree() {
        assertEquals(594f, Depth.duration(1, back = false, soft = false), 0f)
        assertEquals(522f, Depth.duration(1, back = true, soft = false), 0f)
        assertEquals(703f, Depth.duration(2, back = false, soft = false), 0f)
        assertEquals(921f, Depth.duration(4, back = false, soft = false), 0f)
        assertEquals(921f, Depth.duration(5, back = false, soft = false), 0f)
        assertEquals(406f, Depth.duration(1, back = false, soft = true), 0f)
        assertEquals(406f, Depth.duration(3, back = true, soft = true), 0f)
    }

    @Test fun delaysAreTheStaggersOfFly() {
        val spread = Depth.SPREAD
        assertEquals("the door, forward", 103.4f, Depth.delay(.8f, 1, going = true, isDoor = true, spread = spread), 1e-3f)
        assertEquals("the door, back", 75.2f, Depth.delay(.8f, -1, going = true, isDoor = true, spread = spread), 1e-3f)
        assertEquals("going at k .8", 82.72f, Depth.delay(.8f, 1, going = true, isDoor = false, spread = spread), 1e-3f)
        assertEquals("an arriving lead", 75.2f, Depth.delay(0f, 1, going = false, isDoor = false, spread = spread), 1e-3f)
        // Going back, k' is 1 - k: the item that arrived last leaves first.
        assertEquals(0f, Depth.delay(1f, -1, going = true, isDoor = false, spread = spread), 1e-3f)
        assertEquals(225.6f, Depth.delay(0f, -1, going = false, isDoor = false, spread = spread), 1e-3f)
    }

    // The app's pace: 35% off every step change, and nothing else about it (owner, 2026-12-22, quick task 261223-32z)

    /** Every item's depth and the vanishing point on each frame of one flight, until nothing moves. */
    private fun flown(pace: Float, from: Int, to: Int, drag: Float = 0f): Pair<List<List<Float>>, Double> {
        val camera = ObCamera(pace = pace).apply { setStage(384f, 832f) }
        val items = welcomeK.map { ObItem(0, it) } + accessK.map { ObItem(1, it) } + accessK.map { ObItem(2, it) }
        items.forEach(camera::add)
        items[5].cy = 268f
        var t = 0.0
        val seen = ArrayList<List<Float>>()
        fun frame(): Boolean {
            t += 8.0 * pace
            return camera.frame(t, 8f * pace).also { seen += items.map(ObItem::p) + listOf(camera.vx, camera.vy) }
        }
        camera.set(from, instant = true, now = t)
        camera.press(items[5], t)
        if (drag != 0f) {
            camera.grab(drag, mayForward = true, now = t)
            repeat(40) { frame() }
        }
        val left = t
        camera.set(to, instant = false, now = t)
        val slowest = items.mapNotNull(ObItem::tween).maxOf { it.t0 - left + it.dur }
        while (frame()) assertTrue("it lands", seen.size < 2_000)
        return seen to slowest
    }

    @Test fun theAppsFlightsAreTheDesignsIn35PercentLessTime() {
        assertEquals(.65f, ObMotion.PACE, 0f)
        for ((from, to, drag) in listOf(Triple(0, 1, 0f), Triple(1, 0, 0f), Triple(0, 2, 0f), Triple(0, 1, .4f), Triple(1, 0, -.4f))) {
            val (design, designMs) = flown(1f, from, to, drag)
            val (app, appMs) = flown(ObMotion.PACE, from, to, drag)
            val name = "$from to $to after $drag"
            assertEquals(name, designMs * .65, appMs, .01)
            // Frame for frame the same places, so the same curves, stagger, door and vanishing point.
            assertEquals(name, design.size, app.size)
            for ((theirs, mine) in design.zip(app)) for (i in theirs.indices) assertEquals(name, theirs[i], mine[i], .002f)
        }
        val times = listOf(false to false, true to false, false to true).map { (back, soft) -> Math.round(Depth.duration(1, back, soft) * ObMotion.PACE) }
        assertEquals("forward, back, and after a drag", listOf(386, 339, 264), times)
    }

    @Test fun aPressCountsForAsLongAtAnyPace() {
        for ((after, door) in listOf(1_599.0 to true, 1_600.0 to false)) {
            val camera = ObCamera(pace = ObMotion.PACE).apply { setStage(384f, 832f) }
            val button = ObItem(0, .8f)
            camera.add(button)
            camera.press(button, 0.0)
            camera.set(1, instant = false, now = after)
            assertEquals("$after ms after the press", door, button.door)
        }
    }

    @Test fun aBlurIsTakenInStepsTooSmallToSee() {
        assertEquals(0f, Depth.step(0f), 0f)
        for (d in listOf(1f, 1.4f, 2f, 4f)) assertEquals("the next plane at rest has the design's blur, and one behind it no more", 1f, Depth.step(d), 0f)
        assertEquals(-1f, Depth.step(-1.3f), 0f)
        val steps = (1..1000).map { it / 1000f }.map { d ->
            val near = Depth.step(d)
            assertEquals("$d", 1f, near / d, .1f)
            assertEquals(-near, Depth.step(-d), 0f)
            near
        }
        assertEquals("never back", steps.sorted(), steps)
        // From one plane to the next, where every frame had a blur of its own.
        assertTrue(steps.filter { it >= .05f }.distinct().size <= 18)
    }

    // Golden values (12-RESEARCH "Code Examples"), worked from the formulas and printed by the frame pages

    @Test fun through1At160IsThePagesFrame() {
        val run = through()
        run.runTo(160.0)
        val h1 = run.welcome[0]
        assertEquals(-.07817f, h1.p, 1e-5f)
        assertEquals(64.1f, Depth.z(h1.p, h1.door, calm = false), .05f)
        val look = Depth.look(h1.p, h1.door, calm = false)
        assertEquals(.879f, look.alpha, .0005f)
        assertEquals(1.09f, look.blur, .005f)

        assertEquals(.98836f, run.access[0].p, 1e-5f)
        assertEquals(.037f, run.camera.cue(), 0f)
        assertEquals("the bloom's scale", .333f, .3f + .9f * run.camera.cue(), .0005f)

        // The vanishing point heads for Get started's centre: 268 x (1 - .735^(160 / 16.67)).
        assertEquals(254f, run.camera.vy, 1f)
        assertEquals(0f, run.camera.vx, 0f)
        assertTrue("Get started is the door", run.getStarted.door)
        assertEquals(5.2f, Depth.z(run.getStarted.p, door = true, calm = false), .05f)
    }

    @Test fun through3At380IsThePagesFrame() {
        val run = through()
        run.runTo(380.0)
        val eyebrow = run.access[0]
        assertEquals(-415.5f, Depth.z(eyebrow.p, eyebrow.door, calm = false), .05f)
        val look = Depth.look(eyebrow.p, eyebrow.door, calm = false)
        assertEquals(.580f, look.alpha, .0005f)
        assertEquals(5.54f, look.blur, .005f)
        assertEquals(.68f, look.saturation, .005f)
        assertTrue(look.desaturates)
        // The bloom: opacity .993 at scale 1.194.
        assertEquals(.993f, run.camera.cue(), 0f)
        assertEquals(1.194f, .3f + .9f * run.camera.cue(), .0005f)
    }

    @Test fun dragFramesAreThePagesLooks() {
        val half = Depth.look(-.41159f, door = false, calm = false)
        assertEquals(.362f, half.alpha, .0005f)
        assertEquals(5.76f, half.blur, .005f)
        val blocked = Depth.look(-.14927f, door = false, calm = false)
        assertEquals(.769f, blocked.alpha, .0005f)
        assertEquals(2.09f, blocked.blur, .005f)
    }

    // The door and the vanishing point (lines 516-518 and 536)

    @Test fun aSelectedAlwaysItemIsTheDoorAndTheAimStaysOnTheStage() {
        val camera = camera()
        val note = ObItem(2, .3f)
        val finder = ObItem(2, .42f, always = true).apply {
            cx = -6f
            cy = 500f
        }
        val allow = ObItem(3, 0f)
        listOf(note, finder, allow).forEach(camera::add)
        camera.set(2, instant = true, now = 0.0)
        // Pressed long ago, the note is not the door; the finder, once selected, is.
        camera.press(note, 0.0)
        finder.selected = true
        camera.set(3, instant = false, now = 5_000.0)
        assertTrue(finder.door)
        assertFalse(note.door)
        assertEquals(5_000.0 + 103.4, tweenOf(finder).t0, 1e-3)
        // Before the flight lands, the aim is the finder's centre, clamped to .42 of the stage's height: 349.44.
        repeat(30) { camera.frame(5_000.0 + 16.67 * (it + 1), Depth.FRAME_MS) }
        assertEquals(-6f, camera.vx, 0f)
        assertEquals(349.44f, camera.vy, 1e-3f)
    }

    @Test fun aPressCountsAsTheDoorForSixteenHundredMilliseconds() {
        fun pressedButton(setAt: Double): ObItem {
            val camera = camera()
            val button = ObItem(0, .8f).apply { cy = 268f }
            camera.add(button)
            camera.add(ObItem(1, 0f))
            camera.press(button, 0.0)
            camera.set(1, instant = false, now = setAt)
            return button
        }
        assertTrue(pressedButton(setAt = 1_599.0).door)
        assertFalse(pressedButton(setAt = 1_600.0).door)
    }

    @Test fun goingBackFliesThroughTheDoorThePlaneWasLeftBy() {
        val run = through()
        run.runTo(2_000.0)
        assertFalse("landed: the door is an item again", run.getStarted.door)
        assertEquals(0f, run.camera.vy, 0f)
        run.camera.set(0, instant = false, now = 3_000.0)
        assertTrue(run.getStarted.door)
        val tween = tweenOf(run.getStarted)
        assertEquals("the door, back", 3_000.0 + 75.2, tween.t0, 1e-3)
        assertEquals(522f, tween.dur, 0f)
        assertFalse(tween.soft)
        // An item on the plane being left, going back, starts at (1 - k) x spread x .55.
        assertEquals(3_000.0 + 103.4, tweenOf(run.access[0]).t0, 1e-3)
        run.runTo(3_400.0)
        assertTrue("the aim is the stored door", run.camera.vy > 250f)
    }

    @Test fun aFlightLandsAndTheLoopCanStop() {
        val run = through()
        var frames = 0
        var moving = true
        while (moving && frames < 1_000) {
            frames++
            run.t += Depth.FRAME_MS
            moving = run.camera.frame(run.t, Depth.FRAME_MS)
        }
        assertFalse("the loop stops", moving)
        assertTrue("it stops soon after the flight: $frames frames", frames < 200)
        assertFalse(run.getStarted.door)
        assertEquals(0f, run.camera.vx, 0f)
        assertEquals(0f, run.camera.vy, 0f)
        for (item in run.welcome) assertEquals(-1f, item.p, 0f)
        for (item in run.access) assertEquals(0f, item.p, 0f)
        assertTrue(run.access.all { it.resting })
        assertTrue(run.all.all { it.tween == null })
        assertFalse("nothing left to move", run.camera.frame(run.t + 16.67, Depth.FRAME_MS))
    }

    @Test fun aRailJumpOfTwoStepsTakes703AndHasNoDoor() {
        val camera = camera()
        val items = (0..2).map { ObItem(it, 0f) }
        items.forEach(camera::add)
        camera.set(2, instant = false, now = 0.0)
        assertEquals(703f, tweenOf(items[1]).dur, 0f)
        assertNull(items.firstOrNull { it.door })
        camera.frame(100.0, Depth.FRAME_MS)
        assertEquals(0f, camera.vy, 0f)
    }

    // The drag (lines 553-562)

    /** Access in focus, with one item on Welcome, two on Access and one on Pair. */
    private fun onAccess(): Pair<ObCamera, List<ObItem>> {
        val camera = camera()
        val items = listOf(ObItem(0, 0f), ObItem(1, 0f), ObItem(1, .5f), ObItem(2, 0f))
        items.forEach(camera::add)
        camera.set(1, instant = true, now = 0.0)
        return camera to items
    }

    @Test fun aLongDragForwardMovesOnWithASoftFlight() {
        val (camera, items) = onAccess()
        camera.grab(.5f, mayForward = true, now = 100.0)
        assertEquals(Settle.Next, camera.release(mayBack = true, mayForward = true))
        camera.set(2, instant = false, now = 200.0)
        val tween = tweenOf(items[1])
        assertEquals(406f, tween.dur, 0f)
        assertTrue(tween.soft)
        // Soft: spread 80, so an item going at k .5 waits .5 x 80 x .55.
        assertEquals(200.0 + 22.0, tweenOf(items[2]).t0, 1e-3)
    }

    @Test fun aShortDragGoesHome() {
        val (camera, items) = onAccess()
        camera.grab(.05f, mayForward = true, now = 100.0)
        assertEquals(Settle.Home, camera.release(mayBack = true, mayForward = true))
        camera.set(2, instant = false, now = 200.0)
        assertEquals("the drag was let go, so the flight is not soft", 594f, tweenOf(items[1]).dur, 0f)
    }

    @Test fun aBlockedDragForwardNudgesAndTheItemsFollowHome() {
        val (camera, items) = onAccess()
        camera.grab(.15f, mayForward = false, now = 100.0)
        repeat(20) { camera.frame(100.0 + 16.67 * (it + 1), Depth.FRAME_MS) }
        assertTrue("held under the finger", items[1].p < -.1f)
        assertEquals(Settle.Nudge, camera.release(mayBack = true, mayForward = false))
        repeat(300) { camera.frame(500.0 + 16.67 * it, Depth.FRAME_MS) }
        assertEquals(0f, items[1].p, 0f)
        assertEquals(-1f, items[0].p, 0f)
        assertEquals(1f, items[3].p, 0f)
        camera.set(2, instant = false, now = 10_000.0)
        assertEquals(594f, tweenOf(items[1]).dur, 0f)
    }

    @Test fun aLongDragBackMovesBackWithASoftFlight() {
        val (camera, items) = onAccess()
        camera.grab(-.5f, mayForward = true, now = 100.0)
        assertEquals(Settle.Back, camera.release(mayBack = true, mayForward = true))
        camera.set(0, instant = false, now = 200.0)
        val tween = tweenOf(items[1])
        assertEquals(406f, tween.dur, 0f)
        assertTrue(tween.soft)
    }

    @Test fun aDragBackFromWelcomeGoesHome() {
        val camera = camera()
        camera.add(ObItem(0, 0f))
        camera.add(ObItem(1, 0f))
        camera.grab(-.5f, mayForward = true, now = 100.0)
        assertEquals(Settle.Home, camera.release(mayBack = false, mayForward = true))
        assertEquals("with no drag held, a release changes nothing", Settle.Home, camera.release(mayBack = true, mayForward = true))
    }

    @Test fun aDragClearsTheTweensAndTheItemsFollowTheFinger() {
        val (camera, items) = onAccess()
        camera.set(2, instant = false, now = 0.0)
        assertNotNull(items[1].tween)
        camera.grab(.3f, mayForward = true, now = 50.0)
        assertTrue("the first grab of a hold clears the tweens", items.all { it.tween == null })
        repeat(300) { camera.frame(100.0 + 16.67 * it, Depth.FRAME_MS) }
        assertEquals("Pair in focus, held .3 forward", -.3f, items[3].p, 0f)
        assertEquals(-1.3f, items[1].p, 0f)
        assertEquals(Settle.Next, camera.release(mayBack = true, mayForward = true))
    }

    @Test fun aDragIsHalfTheStagePerStepAndHeldWhereItMayNotGo() {
        assertEquals(.5f, Depth.drag(208f, 832f, mayBack = true, mayForward = true), 1e-6f)
        assertEquals(1f, Depth.drag(900f, 832f, mayBack = true, mayForward = true), 0f)
        assertEquals(.15f, Depth.drag(416f, 832f, mayBack = true, mayForward = false), 0f)
        assertEquals(-.15f, Depth.drag(-416f, 832f, mayBack = false, mayForward = true), 0f)
        assertEquals(-1f, Depth.drag(-900f, 832f, mayBack = true, mayForward = true), 0f)
    }

    // Reduced motion (D-09)

    @Test fun calmFlightsAreFades() {
        for (p in listOf(.5f, -.5f, 1.2f, -2f)) for (door in listOf(false, true)) assertEquals(0f, Depth.z(p, door, calm = true), 0f)
        val ahead = Depth.look(.3f, door = false, calm = true)
        assertEquals(.52f, ahead.alpha, 1e-6f)
        assertEquals(0f, ahead.blur, 0f)
        assertEquals(1f, ahead.saturation, 0f)
        val door = Depth.look(-.2f, door = true, calm = true)
        assertEquals(.68f, door.alpha, 1e-6f)
        assertEquals(0f, door.blur, 0f)
        assertEquals(0f, Depth.look(-.7f, door = false, calm = true).alpha, 0f)
        assertEquals(1f, Depth.look(0f, door = false, calm = true).alpha, 0f)

        val run = through(calm = true)
        assertTrue("calm: no tweens", run.all.all { it.tween == null })
        assertTrue("calm: no door", run.all.none { it.door })
        run.runTo(200.0)
        assertEquals("calm: no aim", 0f, run.camera.vy, 0f)
        assertEquals("calm: no cue", 0f, run.camera.cue(), 0f)
        assertTrue("the items still fade towards their goals", run.access[0].p < .1f)
    }

    @Test fun calmItemsFollowAtPoint3() {
        assertEquals(.3f, Depth.follow(Depth.FRAME_MS, 0f, calm = true), 1e-6f)
        assertEquals(.3f, Depth.follow(Depth.FRAME_MS, 1f, calm = true), 1e-6f)
        assertEquals(.12f, Depth.follow(Depth.FRAME_MS, 0f, calm = false), 1e-6f)
        assertEquals(.12f / 1.9f, Depth.follow(Depth.FRAME_MS, 1f, calm = false), 1e-6f)

        val camera = camera(calm = true)
        val welcome = ObItem(0, .9f)
        val access = ObItem(1, 0f)
        camera.add(welcome)
        camera.add(access)
        camera.set(1, instant = false, now = 0.0)
        assertNull(welcome.tween)
        camera.frame(16.67, Depth.FRAME_MS)
        assertEquals(-.3f, welcome.p, 1e-5f)
        assertEquals(.7f, access.p, 1e-5f)
        assertEquals(0f, camera.cue(), 0f)
    }

    @Test fun aCalmDragAimsNowhere() {
        val camera = camera(calm = true)
        val button = ObItem(0, .8f).apply { cy = 268f }
        camera.add(button)
        camera.add(ObItem(1, 0f))
        camera.press(button, 0.0)
        camera.grab(.5f, mayForward = true, now = 10.0)
        repeat(30) { camera.frame(20.0 + 16.67 * it, Depth.FRAME_MS) }
        assertEquals(0f, camera.vy, 0f)
    }

    // Rest, z order, add and remove

    @Test fun anItemWithinRestOfItsGoalSnapsAndTheLoopStops() {
        val camera = camera()
        val item = ObItem(1, 0f)
        camera.add(item)
        camera.set(1, instant = true, now = 0.0)
        item.p = .0004f
        assertFalse(camera.frame(16.67, Depth.FRAME_MS))
        assertEquals(0f, item.p, 0f)
        assertTrue(item.resting)
        item.p = .001f
        assertTrue(camera.frame(33.34, Depth.FRAME_MS))
    }

    @Test fun zOrderPutsThePlanesFlownPastInFront() {
        val camera = camera()
        camera.set(2, instant = true, now = 0.0)
        assertEquals(listOf(4f, 4f, 3f, 2f, 1f), (0..4).map { camera.zOrder(it) })
        camera.set(0, instant = true, now = 0.0)
        assertEquals(listOf(3f, 2f, 1f, 1f, 1f), (0..4).map { camera.zOrder(it) })
    }

    @Test fun anAddedItemRestsAtItsGoalAndARemovedOneStops() {
        val camera = camera()
        camera.set(2, instant = true, now = 0.0)
        val late = ObItem(1, .3f)
        camera.add(late)
        assertEquals(-1f, late.p, 0f)
        assertEquals(1f, ObItem(0, 3f).k, 0f)
        assertEquals(0f, ObItem(0, -1f).k, 0f)

        val gone = ObItem(0, 0f)
        camera.add(gone)
        camera.set(0, instant = false, now = 0.0)
        assertNotNull(gone.tween)
        camera.remove(gone)
        val p = gone.p
        camera.frame(300.0, Depth.FRAME_MS)
        assertEquals(p, gone.p, 0f)
    }

    @Test fun api30FadesWhatWouldBlur() {
        assertEquals(0f, Depth.api30Alpha(.09f, 12f), 0f)
        assertEquals(.5f, Depth.api30Alpha(1f, 5f), 1e-6f)
        assertEquals(1f, Depth.api30Alpha(1f, .04f), 0f)
        assertEquals(1f, Depth.api30Alpha(1f, 1f), 0f)
    }

    /** 12-10: the layers first draw before the stage measures, so a measured rest away from focus draws them again. */
    @Test fun aMeasuredRestAwayFromFocusDrawsAgain() {
        val behind = ObItem(1, .5f).apply { p = 1f }
        assertTrue(behind.restAt(12f, -40f, 1f))
        assertEquals(12f, behind.cx, 0f)
        assertEquals(-40f, behind.cy, 0f)
        assertFalse(behind.restAt(12f, -40f, 1f))
        assertTrue(behind.restAt(12f, -40f, .8f))
        assertEquals(.8f, behind.fit, 0f)
        val inFocus = ObItem(0, .5f)
        assertFalse(inFocus.restAt(5f, 6f, 1f))
        assertEquals(5f, inFocus.cx, 0f)
        assertEquals(6f, inFocus.cy, 0f)
    }

    @Test fun aFrameStepsAtMost64() {
        assertEquals(16.67f, Depth.frameDt(100.0, 100.0), 0f)
        assertEquals(10f, Depth.frameDt(110.0, 100.0), 1e-4f)
        assertEquals(64f, Depth.frameDt(500.0, 100.0), 0f)
        assertEquals(16.67f, Depth.frameDt(90.0, 100.0), 0f)
    }
}
