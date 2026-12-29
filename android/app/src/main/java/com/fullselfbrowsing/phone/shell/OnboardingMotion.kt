package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.CubicBezier
import com.fullselfbrowsing.phone.indicator.Keyframes
import com.fullselfbrowsing.phone.indicator.Transitioned
import kotlin.math.roundToLong

/**
 * The glow's drift at one moment (`obGlow`, Main.html line 205): `transform: scale(s) translate(x%, y%)` of the glow box,
 * about its centre, and its opacity.
 *
 * CSS applies the translate inside the scale, so the box moves by [scale] times the translate: [dx] and [dy] give that in
 * px. The progress shift ([ObMotion.glowShiftX]) is the separate `translate` property, which CSS applies outside the
 * `transform`, so it is added unscaled.
 */
internal data class GlowPose(val scale: Float, val dxFraction: Float, val dyFraction: Float, val alpha: Float) {
    /** The drift's horizontal move for a glow box [width] wide. */
    fun dx(width: Float): Float = scale * dxFraction * width

    /** The drift's vertical move for a glow box [height] high. */
    fun dy(height: Float): Float = scale * dyFraction * height
}

/**
 * The finder's recoil at one moment (`obRecoil`, Main.html line 232): `perspective(700px) translate3d(x, 0, z)` as what
 * it draws, a move of [x] in dp and a [scale] about the finder's centre (UD-15).
 */
internal data class Recoil(val x: Float, val scale: Float) {
    companion object {
        /** No recoil: the finder as it stands. */
        val NONE = Recoil(0f, 1f)
    }
}

/**
 * The agent mark's glitch at one moment (`obGlitch`, line 231): a move of [dx], [dy] in dp, a [scale] about its centre,
 * its [alpha] and a blur of [blur] dp, a CSS `blur()` length.
 */
internal data class Glitch(val dx: Float, val dy: Float, val scale: Float, val alpha: Float, val blur: Float) {
    /** This pose [f] of the way to [to], each value on its own line. */
    fun toward(to: Glitch, f: Float): Glitch = Glitch(
        CssMotion.lerp(dx, to.dx, f), CssMotion.lerp(dy, to.dy, f), CssMotion.lerp(scale, to.scale, f),
        CssMotion.lerp(alpha, to.alpha, f), CssMotion.lerp(blur, to.blur, f),
    )

    companion object {
        /** No glitch: `transform:none;opacity:1;filter:none`, the 0% and 100% keyframe. */
        val NONE = Glitch(0f, 0f, 1f, 1f, 0f)
    }
}

/**
 * One CSS transition: its duration and timing function. Under reduced motion every transition is instant, where the
 * design cuts them to `.01s` (line 234).
 */
internal class ObTransition(val durationMs: Long, val curve: CubicBezier) {
    /** The duration to run: 0 when [calm]. */
    fun ms(calm: Boolean): Long = if (calm) 0L else durationMs

    /** The value [elapsedMs] into a change from [from] to [to], or [to] at once when [calm]. */
    fun value(from: Float, to: Float, elapsedMs: Long, calm: Boolean): Float {
        val ms = ms(calm)
        if (ms <= 0L || elapsedMs >= ms) return to
        return CssMotion.lerp(from, to, curve.at(elapsedMs.coerceAtLeast(0L).toFloat() / ms))
    }

    /**
     * Sets [property] to [target] at [now] with this transition, as a style change does (CSS Transitions rules), in [pace]
     * of the design's time.
     */
    fun <T> drive(property: Transitioned<T>, target: T, now: Long, calm: Boolean, pace: Float = 1f) =
        property.set(target, now, (ms(calm) * pace).roundToLong(), 0L, curve)
}

/**
 * The onboarding stage's own motion and words, from the design's CSS and script (Main.html lines 16-17, 150-161, 200-234
 * and 636-640), as plain functions (D-08). Each returns its CSS base value when calm (D-09, Pattern 11): the glow still,
 * at scale 1, translate 0 and opacity 1, the spinner and the switch's pulse stopped, the beam at its top, no recoil and no
 * glitch, the camera sharp at once, the wire's dashes still, no accept, and every transition instant. The flights are
 * [ObCamera]'s.
 */
internal object ObMotion {
    /**
     * How much of the design's time a step change takes: 35% less (owner, 2026-12-22). It is for what moves with the
     * steps, the flights ([ObCamera]) and the stage's own transitions. The pauses, the hints and the motion inside a step
     * keep the design's time, and every number below is the design's.
     */
    const val PACE = .65f

    /** `obGlow`'s loop (line 200). */
    const val GLOW_MS = 16_000L

    /** The glow at rest, the drift's 0% and 100% keyframe, and its pose under reduced motion. */
    val GLOW_BASE = GlowPose(1f, 0f, 0f, 1f)

    /** `obGlow`'s keyframes, 0%, 33%, 66% and 100% (line 205). */
    private val glowAt = floatArrayOf(0f, .33f, .66f, 1f)
    private val glowScale = Keyframes(glowAt, floatArrayOf(1f, 1.08f, .95f, 1f), CssMotion.EASE_IN_OUT)
    private val glowX = Keyframes(glowAt, floatArrayOf(0f, .02f, -.02f, 0f), CssMotion.EASE_IN_OUT)
    private val glowY = Keyframes(glowAt, floatArrayOf(0f, -.03f, .02f, 0f), CssMotion.EASE_IN_OUT)
    private val glowAlpha = Keyframes(glowAt, floatArrayOf(1f, .85f, .9f, 1f), CssMotion.EASE_IN_OUT)

    /**
     * The glow's drift [elapsedMs] into its loop (`.glow{animation:obGlow 16s ease-in-out infinite}`, lines 200 and 205),
     * with `ease-in-out` in each keyframe interval. Calm, it stays at [GLOW_BASE].
     */
    fun glowDrift(elapsedMs: Long, calm: Boolean): GlowPose {
        if (calm) return GLOW_BASE
        val u = Math.floorMod(elapsedMs, GLOW_MS).toFloat() / GLOW_MS
        return GlowPose(glowScale.at(u), glowX.at(u), glowY.at(u), glowAlpha.at(u))
    }

    /**
     * The glow's progress shift (line 212): `translate: calc((var(--prog) - .5) * 16%) 0`, where `--prog` is the step's
     * [index] / 4, of a glow box [glowWidth] wide. The box is 1.2 x the stage's width (`inset: -14% -10%`, line 16), so
     * at 384 wide it is -36.86 on Welcome, 0 on Pair and +36.86 on Done.
     */
    fun glowShiftX(index: Int, glowWidth: Float): Float = (index / 4f - .5f) * .16f * glowWidth

    /** The progress shift's transition (line 212). */
    val GLOW_SHIFT = ObTransition(1_600L, CssMotion.TEXT_IN)

    /** The cue's line, `.cl` (line 160), which the fill runs along. */
    const val CUE_LINE = 84f

    /** The cue's fill (`.cf`, line 161): [fill] (0 on Welcome to 1 on Done, `Onboarding.cueFill`) of [CUE_LINE], in dp. */
    fun cueFillWidth(fill: Float): Float = CUE_LINE * fill

    /** The fill's transition (`.cf{transition:width .7s ...}`, line 216). */
    val CUE_FILL = ObTransition(700L, CssMotion.TEXT_IN)

    /** The cue's opacity: 0 once it is away on Done (`.cue.away`, line 158), otherwise 1. */
    fun cueAwayAlpha(away: Boolean): Float = if (away) 0f else 1f

    /** The cue's fade (`.cue{transition:opacity .2s ease}`, line 218). */
    val CUE_AWAY = ObTransition(200L, CssMotion.EASE)

    /** A rail tick's width (lines 152-154): 18 for the current step, otherwise 10. */
    fun tickWidth(tick: ObTick): Float = if (tick.now) 18f else 10f

    /** A rail tick's opacity (lines 152-154): 1 for the current step, .9 for a step passed, otherwise .4. */
    fun tickAlpha(tick: ObTick): Float = when {
        tick.now -> 1f
        tick.past -> .9f
        else -> .4f
    }

    /** The tick's width transition (`.tick`, line 213). Its colour is `primary` on the current step, otherwise `rail`. */
    val TICK_WIDTH = ObTransition(300L, CssMotion.EASE)

    /** The tick's opacity transition (line 213). */
    val TICK_OPACITY = ObTransition(250L, CssMotion.EASE)

    /** The tick's colour transition (`background-color .25s ease`, line 213). */
    val TICK_COLOR = ObTransition(250L, CssMotion.EASE)

    /**
     * A plane's opacity (line 224): in the light theme a plane not in focus takes [ObFixed.INACTIVE_LIGHT]. Dark has no
     * plane fade.
     */
    fun planeAlpha(current: Boolean, light: Boolean): Float = if (light && !current) ObFixed.INACTIVE_LIGHT else 1f

    /** The light plane fade (`.layer{transition:opacity .35s ease}`, line 224). */
    val PLANE_FADE = ObTransition(ObFixed.INACTIVE_FADE_MS.toLong(), CssMotion.EASE)

    /** `obSpin`'s turn (`.spin{animation:obSpin 1s linear infinite}`, lines 204 and 209). */
    const val SPIN_MS = 1_000L

    /** The waiting button's spinner [elapsedMs] into its turn, in degrees clockwise: linear, and 0 when calm. */
    fun spinAngle(elapsedMs: Long, calm: Boolean): Float =
        if (calm) 0f else Math.floorMod(elapsedMs, SPIN_MS) * 360f / SPIN_MS

    /** `obPulse`'s loop (`.sw.hint{animation:obPulse 1.9s ease-in-out infinite}`, line 203). */
    const val PULSE_MS = 1_900L

    /** `obPulse`'s keyframes, 0%, 50% and 100% (line 208): the ring's spread in dp and its colour's alpha. */
    private val pulseAt = floatArrayOf(0f, .5f, 1f)
    private val pulseSpread = Keyframes(pulseAt, floatArrayOf(0f, 8f, 0f), CssMotion.EASE_IN_OUT)
    private val pulseAlpha = Keyframes(pulseAt, floatArrayOf(.45f, 0f, .45f), CssMotion.EASE_IN_OUT)

    /**
     * The switch hint's ring [elapsedMs] into its loop, as its spread in dp and the alpha of `rgba(255,107,53,a)`, with
     * `ease-in-out` in each interval: (0, .45) at 0% and 100%, (8, 0) at 50%. Calm, there is no ring: (0, 0).
     */
    fun pulse(elapsedMs: Long, calm: Boolean): Pair<Float, Float> {
        if (calm) return 0f to 0f
        val u = Math.floorMod(elapsedMs, PULSE_MS).toFloat() / PULSE_MS
        return pulseSpread.at(u) to pulseAlpha.at(u)
    }

    /** A switch's colours and knob (`.sw,.sw i{transition:... .25s ease}`, line 213). */
    val KNOB = ObTransition(250L, CssMotion.EASE)

    /** How far a switch has turned on, 0 to 1, [elapsedMs] into the change: .25 s `ease`, at once when calm. */
    fun knobProgress(elapsedMs: Long, calm: Boolean): Float = KNOB.value(0f, 1f, elapsedMs, calm)

    /** The large wordmark's light-up (`.vast .mark{transition:color 1.4s ease}`, and its halo's opacity, line 217). */
    val VAST = ObTransition(1_400L, CssMotion.EASE)

    /** How lit the large wordmark is, 0 to 1, [elapsedMs] after Explore FSB: 1.4 s `ease`, lit at once when calm (R-4). */
    fun vastLit(elapsedMs: Long, calm: Boolean): Float = VAST.value(0f, 1f, elapsedMs, calm)

    /** The finder's border and the corners' colour and turn (`.c,.finder{transition:... .25s ease}`, line 213). */
    val FINDER = ObTransition(250L, CssMotion.EASE)

    /** `obBeam`'s run one way (`.beam{animation:obBeam 1.8s ease-in-out infinite alternate}`, line 201). */
    const val BEAM_MS = 1_800L

    /** How far the beam sweeps down (`@keyframes obBeam{...to{transform:translateY(200px)}}`, line 206). */
    const val BEAM_TRAVEL = 200f

    /**
     * The beam's drop below its top [elapsedMs] into its loop, in dp: 0 to [BEAM_TRAVEL] over [BEAM_MS] with
     * `ease-in-out`, then back the same way, as `alternate` runs every other cycle backwards. Calm, it rests at its top.
     */
    fun beamY(elapsedMs: Long, calm: Boolean): Float {
        if (calm) return 0f
        val phase = Math.floorMod(elapsedMs, 2 * BEAM_MS)
        val run = if (phase <= BEAM_MS) phase else 2 * BEAM_MS - phase
        return BEAM_TRAVEL * CssMotion.EASE_IN_OUT.at(run.toFloat() / BEAM_MS)
    }

    /** `obRecoil`'s run (`.finder.no{animation:obRecoil .55s cubic-bezier(.3,.6,.3,1)}`, line 222). */
    const val RECOIL_MS = 550L

    /** `obRecoil`'s timing function, applied in each keyframe interval (line 222). */
    val RECOIL_CURVE = CubicBezier(.3f, .6f, .3f, 1f)

    /** The perspective every recoil keyframe sets (line 232). */
    const val RECOIL_PERSPECTIVE = 700f

    /**
     * `obRecoil`'s keyframes, 0%, 22%, 48%, 72% and 100% (line 232): x and z in dp, and the perspective's inverse, which
     * the first and last keyframes leave out (`none`), so it blends from 0 (UD-15).
     */
    private val recoilAt = floatArrayOf(0f, .22f, .48f, .72f, 1f)
    private val recoilX = Keyframes(recoilAt, floatArrayOf(0f, -9f, 7f, -3f, 0f), RECOIL_CURVE)
    private val recoilZ = Keyframes(recoilAt, floatArrayOf(0f, -64f, -28f, -8f, 0f), RECOIL_CURVE)
    private val recoilInverse = Keyframes(recoilAt,
        floatArrayOf(0f, 1f / RECOIL_PERSPECTIVE, 1f / RECOIL_PERSPECTIVE, 1f / RECOIL_PERSPECTIVE, 0f), RECOIL_CURVE)

    /**
     * The finder's recoil [elapsedMs] after a bad code: x, z and the perspective's inverse each run their keyframes, and
     * the projection makes the scale 1 / (1 - z / P) and the move x times that scale. Outside its run, and when calm,
     * it is [Recoil.NONE].
     */
    fun recoil(elapsedMs: Long, calm: Boolean): Recoil {
        if (calm || elapsedMs <= 0L || elapsedMs >= RECOIL_MS) return Recoil.NONE
        val u = elapsedMs.toFloat() / RECOIL_MS
        val scale = 1f / (1f - recoilZ.at(u) * recoilInverse.at(u))
        return Recoil(recoilX.at(u) * scale, scale)
    }

    /** `obGlitch`'s run (`.mm.glitch{animation:obGlitch 560ms steps(12,end)}`, line 221). */
    const val GLITCH_MS = 560L

    /** `steps(12, end)` (line 221): each keyframe interval moves in 12 even jumps (UD-16). */
    const val GLITCH_STEPS = 12

    /** `obGlitch`'s keyframes (line 231): 0%, 15%, 30%, 45%, 60%, 75% and 100%, and the pose at each. */
    private val glitchAt = floatArrayOf(0f, .15f, .30f, .45f, .60f, .75f, 1f)
    private val glitchPoses = listOf(
        Glitch.NONE,
        Glitch(1f, -1f, 1.12f, .7f, .6f),
        Glitch(-1f, 1f, .9f, .45f, 1.6f),
        Glitch(1f, 0f, 1.15f, .35f, 2.2f),
        Glitch(-1f, -1f, .92f, .6f, 1.4f),
        Glitch(0f, 1f, 1.06f, .8f, .8f),
        Glitch.NONE,
    )

    /**
     * The agent mark's glitch [elapsedMs] into a roll: in each keyframe interval the progress is floor(12 u) / 12, as
     * `steps(12, end)` runs per interval (UD-16). The intervals are measured in whole milliseconds, so a keyframe's own
     * moment lands on it exactly. Outside its run, and when calm, it is [Glitch.NONE].
     */
    fun glitch(elapsedMs: Long, calm: Boolean): Glitch {
        if (calm || elapsedMs <= 0L || elapsedMs >= GLITCH_MS) return Glitch.NONE
        for (i in 0 until glitchAt.size - 1) {
            val start = Math.round(glitchAt[i] * GLITCH_MS)
            val end = Math.round(glitchAt[i + 1] * GLITCH_MS)
            if (elapsedMs <= end) {
                val step = GLITCH_STEPS * (elapsedMs - start) / (end - start)
                return glitchPoses[i].toward(glitchPoses[i + 1], step.toFloat() / GLITCH_STEPS)
            }
        }
        return Glitch.NONE
    }

    /** `.cam`'s blur before it sharpens (`.cam{filter:blur(7px)}`, line 214), a CSS `blur()` length in dp. */
    const val CAM_BLUR = 7f

    /** The blur's wait after the preview streams (`filter .7s ease .15s`, line 214). */
    const val CAM_BLUR_DELAY_MS = 150L

    /** The blur's run (`filter .7s ease .15s`, line 214). */
    const val CAM_BLUR_MS = 700L

    /** `.cam`'s scale before it settles (`.cam{transform:scale(1.14)}`, line 214). */
    const val CAM_SCALE = 1.14f

    /** The scale's run (`transform 1.1s cubic-bezier(0.16,1,0.3,1)`, line 214). */
    const val CAM_SCALE_MS = 1_100L

    /**
     * The camera picture's blur [sinceStreamMs] after the preview started streaming, in dp: [CAM_BLUR] through the
     * .15 s wait, then to 0 over .7 s with `ease`, then 0 (`.cam` to `.cam.sharp`, lines 214-215). Calm, it is sharp.
     */
    fun camBlur(sinceStreamMs: Long, calm: Boolean): Float {
        if (calm) return 0f
        val t = sinceStreamMs - CAM_BLUR_DELAY_MS
        if (t <= 0L) return CAM_BLUR
        if (t >= CAM_BLUR_MS) return 0f
        return CAM_BLUR * (1f - CssMotion.EASE.at(t.toFloat() / CAM_BLUR_MS))
    }

    /**
     * The camera picture's scale [sinceStreamMs] after the preview started streaming: [CAM_SCALE] to 1 over 1.1 s with
     * `CssMotion.TEXT_IN` (lines 214-215). Calm, it is 1.
     */
    fun camScale(sinceStreamMs: Long, calm: Boolean): Float {
        if (calm) return 1f
        if (sinceStreamMs <= 0L) return CAM_SCALE
        if (sinceStreamMs >= CAM_SCALE_MS) return 1f
        return CAM_SCALE - (CAM_SCALE - 1f) * CssMotion.TEXT_IN.at(sinceStreamMs.toFloat() / CAM_SCALE_MS)
    }

    /** `obWire`'s run (`.wire.live{animation:obWire 600ms linear infinite}`, line 202). */
    const val WIRE_MS = 600L

    /** How far the dashes move in a run (`@keyframes obWire{to{background-position:10px 0}}`, line 207): one dash period. */
    const val WIRE_TRAVEL = 10f

    /**
     * How far a live wire's dashes have moved [elapsedMs] into their loop, in dp, from the computer toward the phone:
     * 0 to [WIRE_TRAVEL] over [WIRE_MS], linear, and again from 0, which looks the same since it is one period. Calm,
     * the dashes stand still.
     */
    fun wireShift(elapsedMs: Long, calm: Boolean): Float =
        if (calm) 0f else Math.floorMod(elapsedMs, WIRE_MS).toFloat() / WIRE_MS * WIRE_TRAVEL

    /**
     * The core node's border and halo as it is cut and joined again (`.nbox{transition:...border-color .25s ease,...
     * box-shadow .25s ease}`, line 213). The node's words have no transition: `.node` names none.
     */
    val NODE = ObTransition(250L, CssMotion.EASE)

    /** `obAccept`'s run (`.flow.yes{animation:obAccept .5s cubic-bezier(.3,.6,.3,1)}`, line 223). */
    const val ACCEPT_MS = 500L

    /** `obAccept`'s timing function, applied in each keyframe interval (line 223). */
    val ACCEPT_CURVE = CubicBezier(.3f, .6f, .3f, 1f)

    /** The perspective of `obAccept`'s middle keyframe (line 233). */
    const val ACCEPT_PERSPECTIVE = 700f

    /** How far the flow comes forward at `obAccept`'s middle keyframe (`translateZ(30px)`, line 233). */
    const val ACCEPT_Z = 30f

    /** Where `obAccept`'s middle keyframe sits in the run (`45%`, line 233). */
    const val ACCEPT_AT = .45f

    /**
     * `obAccept`'s keyframes, 0%, 45% and 100% (line 233): z in dp, and the perspective's inverse, which the first and
     * last keyframes leave out (`none`), so it blends from 0 (UD-15).
     */
    private val acceptAt = floatArrayOf(0f, ACCEPT_AT, 1f)
    private val acceptZ = Keyframes(acceptAt, floatArrayOf(0f, ACCEPT_Z, 0f), ACCEPT_CURVE)
    private val acceptInverse = Keyframes(acceptAt, floatArrayOf(0f, 1f / ACCEPT_PERSPECTIVE, 0f), ACCEPT_CURVE)

    /**
     * The flow card's scale [elapsedMs] after the pairing is done (`.flow.yes`, D-08): z and the perspective's inverse
     * each run their keyframes, and the projection makes the scale 1 / (1 - z / P), about the card's centre. Outside its
     * run, and when calm, it is 1.
     */
    fun accept(elapsedMs: Long, calm: Boolean): Float {
        if (calm || elapsedMs <= 0L || elapsedMs >= ACCEPT_MS) return 1f
        val u = elapsedMs.toFloat() / ACCEPT_MS
        return 1f / (1f - acceptZ.at(u) * acceptInverse.at(u))
    }

    /**
     * What each rail tick says to TalkBack (line 638), in step order: the current step's place ("Access, step 2 of 5"),
     * a step it reaches ahead or behind ("Go to Pair", "Back to Welcome"), or one not reached yet ("Allow, not reached
     * yet").
     */
    fun railSaid(flow: Onboarding): List<String> {
        val steps = ObStep.entries.size
        return flow.ticks().map { tick ->
            val index = tick.step.ordinal
            val name = OnboardingCopy.name(index, flow.voice)
            when (tick.say) {
                TickSay.Now -> OnboardingCopy.railNow(name, index + 1, steps)
                TickSay.Go -> OnboardingCopy.railGo(name)
                TickSay.Back -> OnboardingCopy.railBack(name)
                TickSay.Shut -> OnboardingCopy.railShut(name)
            }
        }
    }

    /** The cue's words (line 640, `here`): the nudge while one shows, otherwise Begin on Welcome and the step's name. */
    fun cueSaid(flow: Onboarding): String {
        val nudge = flow.nudge?.let { OnboardingCopy.nudge(it.ordinal, flow.voice) }.orEmpty()
        return when {
            nudge.isNotEmpty() -> nudge
            flow.step == ObStep.Welcome -> OnboardingCopy.CUE_BEGIN
            else -> OnboardingCopy.name(flow.step.ordinal, flow.voice)
        }
    }
}
