package com.fullselfbrowsing.phone.shell

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sign
import kotlin.math.sin

/**
 * The onboarding's flight engine: the formulas of the design's `camera()` (android/design/onboarding/html/Main.html lines
 * 458-581), ported 1:1 (D-08). Every step is a plane on the z axis. The step in focus rests at depth 0, later ones wait
 * behind it, and earlier ones have flown past. A step change dives through what was pressed or scanned, and going back
 * runs the same flight in reverse.
 *
 * Distances are in stage px, which are dp at the design's 1 px = 1 dp (D-05), and times are in milliseconds.
 */
internal object Depth {
    /** `perspective`, the camera's distance from the plane in focus (line 460). */
    const val P = 1200f

    /** The follow's fraction per 16.67 ms frame for an item with k 0 (line 460, used on line 524). */
    const val BASE = .12f

    /** A forward flight of one hop (line 460). */
    const val T_FWD = 594f

    /** A backward flight of one hop (line 460). */
    const val T_BACK = 522f

    /** Each hop past the first adds this much, for up to three more hops (line 535). */
    const val HOP = 109f

    /** The stagger's spread (line 460). */
    const val SPREAD = 188f

    /** A soft flight, the one that follows a drag (line 535). */
    const val SOFT_MS = 406f

    /** A soft flight's spread (line 535). */
    const val SOFT_SPREAD = 80f

    /** An item this close to its goal is at rest, and an item this close to depth 0 shows with no effect (line 496). */
    const val REST = .0005f

    /** Below this opacity an item is hidden (line 500). */
    const val HIDDEN = .004f

    /** Blur is applied only above this (line 500). */
    const val BLUR_MIN = .05f

    /** Saturation is applied only below this, and only with a blur (line 500). */
    const val SAT_MAX = .99f

    /** From one blur to the next ([step]). */
    const val STEP = 1.2f

    /** The vanishing point's fraction per 16.67 ms frame (line 521). */
    const val VP_FOLLOW = .265f

    /** The vanishing point snaps to its aim once both offsets are within this (line 521). */
    const val VP_SNAP = .3f

    /** The aim is clamped to this fraction of the stage's width and height either side of its centre (line 516). */
    const val AIM = .42f

    /** The follow's fraction per frame under reduced motion (line 524). */
    const val CALM_FOLLOW = .3f

    /** One frame at 60 Hz, the unit both follows are paced in (lines 520-524). */
    const val FRAME_MS = 16.67f

    /** The longest step a frame takes (line 520). */
    const val MAX_FRAME_MS = 64f

    /** How far a drag may go towards a step it may not take yet (line 568). */
    const val HELD = .15f

    /** A drag past this, either way, moves the step on release (line 559). */
    const val SETTLE = .1f

    /** A drag past this is a direction: the aim follows it, and the next flight is soft (lines 546 and 555). */
    const val DRIFT = .02f

    /** `inOut`, the curve of every flight but a soft one (line 461). */
    fun inOut(u: Float): Float = if (u < .5f) 4f * u * u * u else 1f - (-2f * u + 2f).pow(3) / 2f

    /** `out`, the soft flight's curve (line 461). */
    fun out(u: Float): Float = 1f - (1f - u).pow(3)

    /**
     * `zOf` (line 489): the translation towards the camera at depth [p]. Calm: 0. Ahead (p >= 0): -900p. Past: up to
     * 760 in front, or up to 1000 for the [door], the item the flight goes through.
     */
    fun z(p: Float, door: Boolean, calm: Boolean): Float = when {
        calm -> 0f
        p >= 0f -> -p * 900f
        door -> min(-p * 1500f, 1000f)
        else -> min(-p * 820f, 760f)
    }

    /** What `apply()` gives an item at depth [d] (lines 491-495). Calm, it only fades. */
    fun look(d: Float, door: Boolean, calm: Boolean): Look = when {
        calm -> Look((1f - abs(d) * 1.6f).coerceIn(0f, 1f), 0f, 1f)
        d >= 0f -> Look(
            if (d < 1f) 1f - d * .91f else max(0f, .09f - (d - 1f) * .18f),
            min(d * 12f, 16f),
            1f - min(d, 1f) * .7f,
        )
        door -> Look((1f - (-d - .25f) / .5f).coerceIn(0f, 1f), min(-d * 10f, 8f), 1f)
        else -> Look(max(0f, 1f + d * 1.55f), min(-d * 14f, 12f), 1f)
    }

    /**
     * The depth an item's blur and saturation are drawn for: [d] to within a tenth, in steps of a fifth, so that a picture
     * once blurred serves the frames until the next step. From 1 on it is 1: an item there shows at .09 at most, and a
     * stronger blur of it cannot be seen. Its opacity and its place always follow [d] itself.
     */
    fun step(d: Float): Float = when {
        d == 0f -> 0f
        abs(d) >= 1f -> d.sign
        else -> d.sign * STEP.pow((ln(abs(d)) / ln(STEP)).roundToInt())
    }

    /** The scale of an item at [z] about the vanishing point, CSS perspective's projection (Pattern 2). */
    fun scale(z: Float): Float = P / (P - z)

    /** A flight's duration (line 535): [hops] past the first add [HOP] each, up to three. */
    fun duration(hops: Int, back: Boolean, soft: Boolean): Float =
        if (soft) SOFT_MS else (if (back) T_BACK else T_FWD) + (hops - 1).coerceIn(0, 3) * HOP

    /**
     * An item's delay in a flight (line 540). With k' = k going forward, or 1 - k going back: the door starts at
     * [spread] x .55 forward or .4 back; an item [going] (on the plane being left, or past it) at k' x [spread] x .55; an
     * item arriving at [spread] x .4 + k' x [spread] x .8.
     */
    fun delay(k: Float, dir: Int, going: Boolean, isDoor: Boolean, spread: Float): Float {
        val kk = if (dir < 0) 1f - k else k
        return when {
            isDoor -> spread * (if (dir < 0) .4f else .55f)
            going -> kk * spread * .55f
            else -> spread * .4f + kk * spread * .8f
        }
    }

    /** The fraction of the way to its goal an item with no tween moves in [dtMs] (line 524). */
    fun follow(dtMs: Float, k: Float, calm: Boolean): Float =
        1f - (1f - (if (calm) CALM_FOLLOW else BASE / (1f + k * .9f))).pow(dtMs / FRAME_MS)

    /** The fraction of the way to its aim the vanishing point moves in [dtMs] (line 521). */
    fun vanishingStep(dtMs: Float): Float = 1f - (1f - VP_FOLLOW).pow(dtMs / FRAME_MS)

    /**
     * The cue's value for the lead item at depth [leadP] (line 508): sin(pi x |p|), with |p| clamped to 0..1, rounded to
     * .001 as `Math.round` rounds. It lifts and warms the cue, and the bloom shows at opacity v and scale .3 + .9v.
     */
    fun cue(leadP: Float): Float {
        val v = sin(PI * abs(leadP.toDouble()).coerceIn(0.0, 1.0))
        return (floor(v * 1000.0 + .5) / 1000.0).toFloat()
    }

    /**
     * Opacity on API 30, which has no RenderEffect (R-7, UD-13). A blurred item fades instead, to 0 at a blur of 8, so the
     * next plane at rest (blur 12) is not drawn. Below [BLUR_MIN], where the design draws no blur, [alpha] is unchanged.
     */
    fun api30Alpha(alpha: Float, blur: Float): Float =
        if (blur > BLUR_MIN) alpha * (1f - (blur - 2f) / 6f).coerceIn(0f, 1f) else alpha

    /** A frame's step (line 520): the time since the last frame, at most [MAX_FRAME_MS], or [FRAME_MS] when it is 0. */
    fun frameDt(t: Double, last: Double): Float {
        val dt = (t - last).coerceIn(0.0, MAX_FRAME_MS.toDouble())
        return if (dt > 0.0) dt.toFloat() else FRAME_MS
    }

    /**
     * A drag's travel (line 568): [dy] up the stage, in half stage heights. It stops at [HELD] towards a way the flow does
     * not allow yet.
     */
    fun drag(dy: Float, stageHeight: Float, mayBack: Boolean, mayForward: Boolean): Float {
        val g = if (stageHeight > 0f) dy / (stageHeight * .5f) else 0f
        return g.coerceIn(if (mayBack) -1f else -HELD, if (mayForward) 1f else HELD)
    }
}

/**
 * An item's look at one depth (lines 491-495): opacity, CSS blur in dp, and saturation. The design draws a blur only above
 * [Depth.BLUR_MIN], a saturation only with a blur and below [Depth.SAT_MAX], and nothing below [Depth.HIDDEN] (line 500).
 */
internal data class Look(val alpha: Float, val blur: Float, val saturation: Float) {
    val hidden: Boolean get() = alpha < Depth.HIDDEN
    val blurs: Boolean get() = blur > Depth.BLUR_MIN
    val desaturates: Boolean get() = blurs && saturation < Depth.SAT_MAX
}

/** A flight's tween of one item (line 541): from [from] to [to], starting at [t0] after its delay, over [dur]. */
internal class ObTween(val from: Float, val to: Float, val t0: Double, val dur: Float, val soft: Boolean) {
    /** `out` for a soft flight, otherwise `inOut` (line 535). */
    fun ease(u: Float): Float = if (soft) Depth.out(u) else Depth.inOut(u)
}

/**
 * One element that flies: a `data-di` element of the design (line 473). It belongs to [plane], the step's index, and
 * [k] (0..1, its `data-di`) is its place in the stagger: 0 leaves first and arrives first. An [always] item is the door
 * once [selected], whatever was pressed (`data-door="always"`, line 517).
 *
 * Plain fields, never Compose state: the frame loop writes them and the stage's draw reads them (Pattern 1).
 */
internal class ObItem(val plane: Int, k: Float, val always: Boolean = false) {
    val k: Float = k.coerceIn(0f, 1f)

    /** Depth: 0 in focus, 1 a step behind, -1 a step past. */
    var p: Float = 0f

    /** The running tween, or null while the item follows its goal. */
    var tween: ObTween? = null

    /** The item is the door of the running flight. Its depth then reads with the door's look (lines 489 and 494). */
    var door: Boolean = false

    /** The design's `.sel` on a `data-door="always"` element: the finder after a code read, the flow after Paired. */
    var selected: Boolean = false

    /** When the item was last pressed (line 573). Within [OnboardingFlow.DOOR_MS] of it, a forward flight goes through it. */
    var pressedAt: Double = Double.NEGATIVE_INFINITY

    /** The item's rest centre, from the stage centre, in stage px. The stage measures it (Pattern 2). */
    var cx: Float = 0f
    var cy: Float = 0f

    /** Its plane's fit scale, 1 on a 384 x 832 screen. The stage divides the projection's translation by it (Pattern 2). */
    var fit: Float = 1f

    /** At depth 0, where the design clears every effect (line 498). */
    val resting: Boolean get() = abs(p) < Depth.REST

    /**
     * Takes the rest centre and fit the stage measured. True when they changed on an item away from focus: its layer was
     * drawn with the old ones, as every layer first is before the stage has measured, and must be drawn again (12-10).
     */
    fun restAt(cx: Float, cy: Float, fit: Float): Boolean {
        if (cx == this.cx && cy == this.cy && fit == this.fit) return false
        this.cx = cx
        this.cy = cy
        this.fit = fit
        return !resting
    }
}

/** How a drag ends (`settle()`, lines 558-562). */
internal enum class Settle {
    /** Forward: the step moves on, with a soft flight. */
    Next,

    /** Back: the step moves back, with a soft flight. */
    Back,

    /** Forward, but the step waits for something: the nudge shows, and the items go home. */
    Nudge,

    /** Not far enough, or a way that is not allowed: the items go home. */
    Home,
}

/**
 * The camera: the design's `camera()` (Main.html lines 458-581) holding the items by plane, ported 1:1 (D-08). It flies
 * between planes, follows a drag, moves the vanishing point and gives the cue. Under reduced motion ([calm]) it turns
 * every flight into a fade itself, with no tweens, no door and no aim (D-09, Pattern 11).
 *
 * [pace] is how much of the design's time everything that moves takes: 1 is the design's own, and the app's is
 * [ObMotion.PACE]. Every time given to the camera is real, and so is the time a press counts for.
 *
 * Nothing here draws. The stage registers items with [add] and [remove], measures them, and calls [frame] on each frame
 * while it returns true.
 *
 * Not ported (UI-SPEC "Not ported"):
 * - `strip()`, the DOM observers and the 250 ms click swallow;
 * - `layout()`, `origins()` and `centre()`. The stage measures each item's rest centre instead, so nothing is un-projected.
 */
internal class ObCamera(planes: Int = 5, private val pace: Float = 1f) {
    /** Reduced motion. Read again on every resume (D-09). */
    var calm: Boolean = false

    /** The vanishing point's offset from the stage centre, in stage px (`vp`, line 464). */
    var vx: Float = 0f
        private set
    var vy: Float = 0f
        private set

    /** The plane in focus, the step on screen (`current()`, line 464). */
    var at: Int = 0
        private set

    private val count = planes
    private val items = ArrayList<ObItem>()

    /** Each plane's door, stored as the flight left it, for the flight back (`L.door`, line 517). */
    private val doors = arrayOfNulls<Door>(planes)
    private var width = 0f
    private var height = 0f
    private var tx = 0f
    private var ty = 0f
    private var g = 0f
    private var gDir = 0
    private var holding = false

    /** A flight is on until [frame] lands it (`flight`, line 543). */
    private var flying = false

    /** The running flight's door (`flight.door`). */
    private var way: ObItem? = null

    /** The last press (`press`, line 573). */
    private var pressed: ObItem? = null

    /** A door and its rest centre when the flight left its plane (line 517). */
    private class Door(val item: ObItem, val x: Float, val y: Float)

    init {
        require(planes > 0 && pace > 0f)
    }

    /** The stage's size, in stage px, for the aim's clamp (`W` and `H`, line 477). */
    fun setStage(width: Float, height: Float) {
        this.width = max(width, 0f)
        this.height = max(height, 0f)
    }

    /** Registers [item], at rest at its plane's goal (`track()`, line 473). */
    fun add(item: ObItem) {
        require(item.plane in 0 until count) { "No plane ${item.plane}" }
        if (items.any { it === item }) return
        item.p = goal(item)
        item.tween = null
        item.door = false
        items += item
    }

    /** Drops [item]: it no longer moves, leads the cue or serves as a door (`isConnected`, lines 472, 517 and 536). */
    fun remove(item: ObItem) {
        items.removeAll { it === item }
        if (pressed === item) pressed = null
    }

    /** A press on [item] at [now]: within [OnboardingFlow.DOOR_MS], a forward flight goes through it (line 573). */
    fun press(item: ObItem, now: Double) {
        item.pressedAt = now
        pressed = item
    }

    /**
     * Puts the step [at] in focus (`set()`, lines 545-551). A drag still held past [Depth.DRIFT] makes the flight soft.
     * An [instant] set, or one to the same step, puts every item at its goal at once. Calm, the tweens are cleared and the
     * items fade there at the calm pace. Otherwise the items fly.
     */
    fun set(at: Int, instant: Boolean, now: Double) {
        require(at in 0 until count) { "No plane $at" }
        val from = this.at
        val soft = abs(g) > Depth.DRIFT
        val dir = (at - from).sign
        this.at = at
        g = 0f
        holding = false
        when {
            instant || dir == 0 -> for (item in items) {
                item.tween = null
                item.p = goal(item)
            }
            calm -> for (item in items) item.tween = null
            else -> fly(from, dir, soft, now)
        }
        gDir = 0
    }

    /**
     * A drag held at [g], in half stage heights up (`grab()`, lines 553-557). The first call of a hold clears the
     * tweens. When the drag's direction changes, the aim follows: forward through what would be the door when
     * [mayForward], back through the plane behind's stored door. [now] is for the door's press window (line 517).
     */
    fun grab(g: Float, mayForward: Boolean, now: Double) {
        this.g = g
        if (!holding) {
            for (item in items) item.tween = null
            holding = true
        }
        val dir = if (g > Depth.DRIFT) 1 else if (g < -Depth.DRIFT) -1 else 0
        if (dir == gDir || calm) return
        gDir = dir
        when {
            dir == 0 -> aim(null)
            dir > 0 -> aim(if (mayForward) leave(at, now) else null)
            else -> aim(doors.getOrNull(at - 1)?.takeIf { live(it.item) })
        }
    }

    /**
     * The drag ends (`settle()`, lines 558-562). Past [Depth.SETTLE] a way that is allowed gives [Settle.Next] or
     * [Settle.Back], and the drag is kept so the [set] that follows is soft. A forward way that is not allowed gives
     * [Settle.Nudge], and anything else [Settle.Home]. Both of those let go: the items follow home, and the aim returns to
     * the centre. With no drag held, nothing changes.
     */
    fun release(mayBack: Boolean, mayForward: Boolean): Settle {
        if (!holding) return Settle.Home
        holding = false
        val dir = if (g > Depth.SETTLE) 1 else if (g < -Depth.SETTLE) -1 else 0
        if (dir > 0 && mayForward) return Settle.Next
        if (dir < 0 && mayBack) return Settle.Back
        g = 0f
        gDir = 0
        aim(null)
        return if (dir > 0) Settle.Nudge else Settle.Home
    }

    /**
     * One frame at [t] that steps [dt] milliseconds (`frame()`, lines 519-529): the vanishing point, the tweens once
     * their delay has passed, and the follow with its snap. When nothing moves, the flight lands. Returns whether anything
     * still moves, so the stage's loop can stop.
     */
    fun frame(t: Double, dt: Float): Boolean {
        var moving = false
        val step = dt / pace
        val dx = tx - vx
        val dy = ty - vy
        if (dx != 0f || dy != 0f) {
            if (abs(dx) < Depth.VP_SNAP && abs(dy) < Depth.VP_SNAP) {
                vx = tx
                vy = ty
            } else {
                val f = Depth.vanishingStep(step)
                vx += dx * f
                vy += dy * f
                moving = true
            }
        }
        for (item in items) {
            val tw = item.tween
            if (tw != null) {
                val u = (t - tw.t0) / tw.dur
                if (u >= 1.0) {
                    item.p = tw.to
                    item.tween = null
                } else {
                    if (u > 0.0) item.p = tw.from + (tw.to - tw.from) * tw.ease(u.toFloat())
                    moving = true
                }
            } else {
                val to = goal(item)
                item.p += (to - item.p) * Depth.follow(step, item.k, calm)
                if (abs(to - item.p) < Depth.REST) item.p = to else moving = true
            }
        }
        if (!moving && flying) {
            land()
            moving = vx != tx || vy != ty
        }
        return moving
    }

    /** The cue's value (`cue()`, line 507): from the plane in focus's item with the smallest k, or 0 when calm. */
    fun cue(): Float {
        if (calm) return 0f
        var lead: ObItem? = null
        for (item in items) if (item.plane == at && (lead == null || item.k < lead.k)) lead = item
        return lead?.let { Depth.cue(it.p) } ?: 0f
    }

    /**
     * The z order of [plane] (`sync()`, line 504): 3 in focus, 4 flown past (in front), 2 for the next plane, and 1 for
     * the planes further behind.
     */
    fun zOrder(plane: Int): Float {
        val to = plane - at
        return when {
            to == 0 -> 3f
            to < 0 -> 4f
            to < 1.5f -> 2f
            else -> 1f
        }
    }

    /** `goal(L)`: the plane's distance from the one in focus, less the drag (line 464). */
    private fun goal(item: ObItem): Float = (item.plane - at) - g

    private fun live(item: ObItem): Boolean = items.any { it === item }

    /** The aim (line 516): a door's rest centre, clamped to [Depth.AIM] of the stage either side, or the centre. */
    private fun aim(door: Door?) {
        tx = door?.x?.coerceIn(-width * Depth.AIM, width * Depth.AIM) ?: 0f
        ty = door?.y?.coerceIn(-height * Depth.AIM, height * Depth.AIM) ?: 0f
    }

    /**
     * The door out of [plane] (`leave()`, line 517): its selected `always` item, else the item pressed on it within
     * [OnboardingFlow.DOOR_MS]. Stored on the plane for the flight back.
     */
    private fun leave(plane: Int, now: Double): Door? {
        val item = items.firstOrNull { it.plane == plane && it.always && it.selected }
            ?: pressed?.takeIf { now - it.pressedAt < OnboardingFlow.DOOR_MS && it.plane == plane && live(it) }
        val door = item?.let { Door(it, it.cx, it.cy) }
        doors[plane] = door
        return door
    }

    /** The flight has landed (`land()`, line 518): the door is an item again, and the aim returns to the centre. */
    private fun land() {
        way?.door = false
        way = null
        flying = false
        aim(null)
    }

    /**
     * A flight from [from] to [at] (`fly()`, lines 533-544). Going forward it goes through the door out of the plane being
     * left; after a drag forward, through the door the drag aimed at. Going back it goes through the door the plane
     * arrived at was left by, if that is still on screen. Every item that is not at its goal gets a tween with its delay.
     */
    private fun fly(from: Int, dir: Int, soft: Boolean, now: Double) {
        way?.door = false
        val hops = abs(from - at)
        val dur = Depth.duration(hops, back = dir < 0, soft = soft)
        val spread = if (soft) Depth.SOFT_SPREAD else Depth.SPREAD
        val stored = doors[from]
        val door = when {
            dir > 0 -> if (soft && stored != null && gDir > 0) stored else leave(from, now)
            else -> doors[at]?.takeIf { live(it.item) }
        }
        aim(door)
        val through = door?.item?.takeIf { live(it) }
        through?.door = true
        for (item in items) {
            val end = goal(item)
            if (abs(end - item.p) < Depth.REST) {
                item.p = end
                item.tween = null
                continue
            }
            val going = if (dir < 0) item.p > -.001f else item.p < .001f
            val delay = Depth.delay(item.k, dir, going, item === through, spread)
            item.tween = ObTween(item.p, end, now + delay * pace, dur * pace, soft)
        }
        way = through
        flying = true
    }
}
