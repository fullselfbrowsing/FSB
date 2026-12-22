package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.CubicBezier
import com.fullselfbrowsing.phone.indicator.Keyframes
import com.fullselfbrowsing.phone.indicator.Transitioned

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

    /** Sets [property] to [target] at [now] with this transition, as a style change does (CSS Transitions rules). */
    fun <T> drive(property: Transitioned<T>, target: T, now: Long, calm: Boolean) =
        property.set(target, now, ms(calm), 0L, curve)
}

/**
 * The onboarding stage's own motion and words, from the design's CSS and script (Main.html lines 16-17, 150-161, 200-218,
 * 224, 234 and 636-640), as plain functions (D-08). Each returns its CSS base value when calm (D-09, Pattern 11): the glow
 * still, at scale 1, translate 0 and opacity 1, the spinner and the switch's pulse stopped, and every transition instant.
 * The flights are [ObCamera]'s.
 */
internal object ObMotion {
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

    /**
     * What each rail tick says to TalkBack (line 638), in step order: the current step's place ("Access, step 2 of 5"),
     * a step it reaches ahead or behind ("Go to Pair", "Back to Welcome"), or one not reached yet ("Allow, not reached
     * yet").
     */
    fun railSaid(flow: Onboarding): List<String> {
        val steps = ObStep.entries.size
        return flow.ticks().map { tick ->
            val index = tick.step.ordinal
            val name = OnboardingCopy.name(index)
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
        val nudge = flow.nudge?.let { OnboardingCopy.nudge(it.ordinal) }.orEmpty()
        return when {
            nudge.isNotEmpty() -> nudge
            flow.step == ObStep.Welcome -> OnboardingCopy.CUE_BEGIN
            else -> OnboardingCopy.name(flow.step.ordinal)
        }
    }
}
