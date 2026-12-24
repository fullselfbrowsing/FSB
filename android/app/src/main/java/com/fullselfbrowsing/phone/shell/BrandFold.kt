package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.CubicBezier
import com.fullselfbrowsing.phone.indicator.Keyframes
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/**
 * The launch splash: the showcase's Home logo, where "Full Self-Browsing" folds into the FSB mark, played as the app
 * opens. The source is `android/design/showcase/brand-fold.component.scss` (Full Self Browsing at 1a9abc52, decision 0023).
 * Every part of the fold keeps the site's duration, delay and curve, the S's overshoot included. The splash adds what a
 * launch needs and the site's nav does not: a fade in, shorter holds, and a fade out over the screen underneath, 2.5 s
 * in all.
 *
 * This file is pure, with no Android: the clock, the tracks and the geometry are tested on the JVM. [BrandFoldPainter]
 * draws a frame and [BrandFoldSplash] runs the clock.
 */
internal object BrandFold {
    /** What the splash reads as, and the name the fold spells out. */
    const val NAME = "Full Self-Browsing"

    /** The splash, from its first frame: the name fades in, holds, folds, the mark holds, and the splash fades out. */
    const val FADE_IN_MS = 250L
    const val FOLD_AT_MS = 1200L
    const val FADE_OUT_AT_MS = 2250L
    const val FADE_OUT_MS = 250L
    const val TOTAL_MS = 2500L

    /** One word of the name: its initial, which becomes that part of the mark, and the letters after it. */
    class Word(val initial: Char, val tail: String, val gradient: Int)

    /** As `brand-fold.component.ts` splits the name. `gradient` counts the tail letters in the brand gradient: "elf". */
    val WORDS = listOf(Word('F', "ull ", 0), Word('S', "elf-", 3), Word('B', "rowsing", 0))

    /** The mark's drawn B, from the showcase (`brand-fold.component.html`) and `res/drawable/ic_agent.xml`. */
    const val B_PATH = "M0 0 L40 0 C58 0 70 10 70 26 C70 38 62 46 50 49 C64 51 72 60 72 74 C72 90 60 100 40 100 L0 100 Z"
    const val B_VIEW_X = -3f
    const val B_VIEW_Y = -3f
    const val B_VIEW_W = 78f
    const val B_VIEW_H = 103f

    /** `fsb-wordmark.css`: the B is 0.74em tall with a 0.01em margin; the row's letters are tracked -0.02em. */
    const val B_HEIGHT_EM = .74f
    const val B_MARGIN_EM = .01f
    const val ROW_TRACKING_EM = -.02f

    /** `.fsbx-bp`: the B's outline, in viewBox units. */
    const val B_STROKE = 4f

    /** The site draws the fold at `font-size: 1.5rem`; its pixel values scale from there. */
    const val SITE_FONT_PX = 24f

    /** `.fsbx-l`: a tail letter leaves `translateX(-0.35em) scale(0.55)` about 0 70%, blurred 3px. */
    const val LETTER_SHIFT_EM = -.35f
    const val LETTER_SCALE = .55f
    const val LETTER_ORIGIN_Y = .7f
    const val BLUR_PX = 3f
    const val BLUR_EM = BLUR_PX / SITE_FONT_PX

    /** `.fsbx-cs .fsbx-m`: the heavy S settles from `scale(0.9)` about 50% 80%. */
    const val S_FROM_SCALE = .9f
    const val S_ORIGIN_X = .5f
    const val S_ORIGIN_Y = .8f

    /** `.fsbx-cf::after`: the scan line, 2px tall, 1px up, 2px round, 0.08em past the cap, glowing 6px and 14px. */
    const val SCAN_HEIGHT_PX = 2f
    const val SCAN_MARGIN_PX = -1f
    const val SCAN_RADIUS_PX = 2f
    const val SCAN_OVERHANG_EM = .08f
    const val GLOW_NEAR_PX = 6f
    const val GLOW_FAR_PX = 14f

    /** `--primary-glow-strong` (`--fsb-primary-glow-strong`): the far glow is the brand orange at 40%. */
    const val GLOW_FAR_ALPHA = .4f

    /** `--primary-gradient`: "Self" runs from the brand orange to its tint at this CSS angle. */
    const val GRADIENT_DEG = 135f

    /** `@keyframes fsbx-scan-o`: the scan line shows from 18% to 82% of its run. Read-only: the clock reads them. */
    val SCAN_OFFSETS: List<Float> = listOf(0f, .18f, .82f, 1f)
    val SCAN_VALUES: List<Float> = listOf(0f, 1f, 1f, 0f)

    /** Each tail letter starts this much after the one before it: `calc(var(--j) * 22ms)`. */
    const val STAGGER_MS = 22L

    /** The splash's type: the name spans 84% of the width, at most 56 dp and a quarter of the height. */
    const val NAME_SHARE = .84f
    const val MAX_TYPE_DP = 56f
    const val HEIGHT_SHARE = .25f

    /** The baseline sits this far below the centre, half the mark's 0.72em height, so the mark lands centred. */
    const val BASELINE_DROP_EM = .36f

    /** A CSS timing function by its control points: `ease`, `linear`, or `cubic-bezier(...)`. */
    class Timing(val x1: Float, val y1: Float, val x2: Float, val y2: Float) {
        private val curve = CubicBezier(x1, y1, x2, y2)
        fun at(progress: Float): Float = curve.at(progress)
    }

    val EASE = Timing(.25f, .1f, .25f, 1f)
    val LINEAR = Timing(0f, 0f, 1f, 1f)

    /**
     * One transition or animation of the fold, as the SCSS writes it: the rule's selector, the property (or the
     * keyframes' name), and its duration, timing and delay. Under reduced motion every duration and delay is 0, as
     * the site's media query sets them, so each part jumps from the name to the mark when the fold starts.
     */
    class Track(val selector: String, val property: String, val durationMs: Long, val timing: Timing, val delayMs: Long) {
        /** Linear progress, 0 to 1, [foldMs] after the fold starts and [extraMs] later for a staggered letter. */
        fun progress(foldMs: Float, reduced: Boolean, extraMs: Float = 0f): Float {
            if (reduced) return if (foldMs >= 0f) 1f else 0f
            val local = foldMs - delayMs - extraMs
            if (local <= 0f) return 0f
            if (local >= durationMs) return 1f
            return local / durationMs
        }

        /** The eased share of the change, 0 to 1 (it leaves 1 only for an overshooting curve). */
        fun at(foldMs: Float, reduced: Boolean, extraMs: Float = 0f): Float = timing.at(progress(foldMs, reduced, extraMs))
    }

    private const val SCAN = ":host(.is-moved:not(.is-full)) .fsbx-cf::after"

    val LETTER_OPACITY = Track(".fsbx-l", "opacity", 165, EASE, 0)
    val LETTER_FILTER = Track(".fsbx-l", "filter", 165, EASE, 0)
    val LETTER_TRANSFORM = Track(".fsbx-l", "transform", 220, Timing(.5f, 0f, .2f, 1f), 0)
    val TAIL_WIDTH = Track(".fsbx-tail", "width", 330, Timing(.7f, 0f, .2f, 1f), 28)
    val CAP_WIDTH = Track(".fsbx-cap", "width", 302, Timing(.65f, 0f, .25f, 1f), 66)
    val F_TEXT_CLIP = Track(".fsbx-cf .fsbx-t", "clip-path", 248, Timing(.45f, 0f, .55f, 1f), 165)
    val F_MARK_CLIP = Track(".fsbx-cf .fsbx-m", "clip-path", 248, Timing(.45f, 0f, .55f, 1f), 165)
    val SCAN_MOVE = Track(SCAN, "fsbx-scan-down", 248, Timing(.45f, 0f, .55f, 1f), 165)
    val SCAN_FADE = Track(SCAN, "fsbx-scan-o", 248, LINEAR, 165)
    val S_SWEEP = Track(".fsbx-cs .fsbx-t", "background-size", 209, Timing(.6f, 0f, .3f, 1f), 77)
    val S_TEXT_OPACITY = Track(".fsbx-cs .fsbx-t", "opacity", 121, EASE, 286)
    val S_MARK_OPACITY = Track(".fsbx-cs .fsbx-m", "opacity", 121, EASE, 286)
    val S_MARK_TRANSFORM = Track(".fsbx-cs .fsbx-m", "transform", 231, Timing(.2f, 1.5f, .4f, 1f), 286)
    val B_TEXT_OPACITY = Track(".fsbx-cb .fsbx-t", "opacity", 165, EASE, 138)
    val B_TEXT_FILTER = Track(".fsbx-cb .fsbx-t", "filter", 165, EASE, 138)
    val B_MARK_OPACITY = Track(".fsbx-cb .fsbx-m", "opacity", 66, LINEAR, 154)
    val B_TRACE = Track(".fsbx-bp", "stroke-dashoffset", 275, Timing(.55f, 0f, .3f, 1f), 165)
    val B_FILL = Track(".fsbx-bp", "fill-opacity", 154, EASE, 396)
    val B_STROKE_FADE = Track(".fsbx-bp", "stroke-opacity", 138, EASE, 522)

    /** Every track of the fold, the table `BrandFoldParityTest` holds against the vendored SCSS. */
    val TRACKS = listOf(
        LETTER_OPACITY, LETTER_FILTER, LETTER_TRANSFORM, TAIL_WIDTH, CAP_WIDTH, F_TEXT_CLIP, F_MARK_CLIP,
        SCAN_MOVE, SCAN_FADE, S_SWEEP, S_TEXT_OPACITY, S_MARK_OPACITY, S_MARK_TRANSFORM,
        B_TEXT_OPACITY, B_TEXT_FILTER, B_MARK_OPACITY, B_TRACE, B_FILL, B_STROKE_FADE,
    )

    private val LETTERS = setOf(LETTER_OPACITY, LETTER_FILTER, LETTER_TRANSFORM)

    /** How long the fold runs, to the end of its last part: the B's outline fading at 522 + 138 ms. */
    val FOLD_MS: Long = TRACKS.maxOf { track ->
        val stagger = if (track in LETTERS) STAGGER_MS * (WORDS.maxOf { it.tail.length } - 1) else 0L
        track.delayMs + track.durationMs + stagger
    }

    private val SCAN_KEYS = Keyframes(SCAN_OFFSETS.toFloatArray(), SCAN_VALUES.toFloatArray(), CubicBezier(0f, 0f, 1f, 1f))

    /**
     * Everything the painter needs for one moment of the splash. Shares are 0 to 1. [tail] is the tails' open width
     * (1 shows the name), [cap] runs from the initials' widths to the mark's, and [sScale] may pass 1: the overshoot.
     */
    class Frame(private val foldMs: Float, private val reduced: Boolean, val layer: Float, val name: Float) {
        val tail = 1f - TAIL_WIDTH.at(foldMs, reduced)
        val cap = CAP_WIDTH.at(foldMs, reduced)

        /** F: how much of the bold F the scan has wiped from the top, and how much of the thin F it has shown. */
        val fText = F_TEXT_CLIP.at(foldMs, reduced)
        val fMark = F_MARK_CLIP.at(foldMs, reduced)
        val scan = SCAN_MOVE.at(foldMs, reduced)
        val scanAlpha = SCAN_KEYS.at(SCAN_FADE.progress(foldMs, reduced))

        /** S: the ink sweeping in from the right, the text S fading, and the heavy S arriving and settling. */
        val sweep = S_SWEEP.at(foldMs, reduced)
        val sText = 1f - S_TEXT_OPACITY.at(foldMs, reduced)
        val sMark = S_MARK_OPACITY.at(foldMs, reduced)
        val sScale = CssMotion.lerp(S_FROM_SCALE, 1f, S_MARK_TRANSFORM.at(foldMs, reduced))

        /** B: the text B dissolving, and the drawn B traced, filled, and its outline let go. */
        val bText = 1f - B_TEXT_OPACITY.at(foldMs, reduced)
        val bBlur = B_TEXT_FILTER.at(foldMs, reduced)
        val bMark = B_MARK_OPACITY.at(foldMs, reduced)
        val bTrace = B_TRACE.at(foldMs, reduced)
        val bFill = B_FILL.at(foldMs, reduced)
        val bStroke = 1f - B_STROKE_FADE.at(foldMs, reduced)

        /** Tail letter [j] of any word: its opacity, its blur (a share of [BLUR_EM]), and how far it has moved. */
        fun letterAlpha(j: Int) = 1f - LETTER_OPACITY.at(foldMs, reduced, j * STAGGER_MS.toFloat())
        fun letterBlur(j: Int) = LETTER_FILTER.at(foldMs, reduced, j * STAGGER_MS.toFloat())
        fun letterMove(j: Int) = LETTER_TRANSFORM.at(foldMs, reduced, j * STAGGER_MS.toFloat())
    }

    /** The splash [elapsedMs] after its first frame. [fadeFromMs] is when a tap started the fade out, if one did. */
    fun frame(elapsedMs: Long, reduced: Boolean, fadeFromMs: Long? = null): Frame {
        val name = if (reduced) 1f else EASE.at(elapsedMs.toFloat() / FADE_IN_MS)
        return Frame((elapsedMs - FOLD_AT_MS).toFloat(), reduced, layerAlpha(elapsedMs, reduced, fadeFromMs), name)
    }

    /**
     * A touch on the splash [elapsedMs] in, returning when the fade out starts. Only the first touch while an agent is
     * bound counts: the owner can reach Pause and Stop at once. Any other touch is swallowed and changes nothing.
     */
    fun tap(bound: Boolean, elapsedMs: Long, fadeFromMs: Long?): Long? =
        if (bound && fadeFromMs == null) elapsedMs else fadeFromMs

    /** A pointer event on the splash: only a press is a tap. A move or a lift changes nothing. */
    fun onPointer(press: Boolean, bound: Boolean, elapsedMs: Long, fadeFromMs: Long?): Long? =
        if (press) tap(bound, elapsedMs, fadeFromMs) else fadeFromMs

    /** Animations off (the animator duration scale at 0) is the site's `prefers-reduced-motion: reduce`. */
    fun reducedMotion(animatorsEnabled: Boolean): Boolean = !animatorsEnabled

    /**
     * The whole splash's opacity: it fades out over [FADE_OUT_MS] from 2250 ms, or from a tap if that came first. The
     * lower of the two wins, so a late tap never brings the splash back. Reduced motion cuts instead of fading.
     */
    fun layerAlpha(elapsedMs: Long, reduced: Boolean, fadeFromMs: Long? = null): Float {
        if (reduced) return if (elapsedMs < endsAt(true, fadeFromMs)) 1f else 0f
        val end = fade(elapsedMs - FADE_OUT_AT_MS)
        val tap = if (fadeFromMs == null) 1f else fade(elapsedMs - fadeFromMs)
        return minOf(end, tap)
    }

    private fun fade(sinceMs: Long): Float = 1f - EASE.at(sinceMs.toFloat() / FADE_OUT_MS)

    /** When the splash is gone: at 2.5 s, or a fade's length after a tap, or at once on a tap under reduced motion. */
    fun endsAt(reduced: Boolean, fadeFromMs: Long?): Long = when {
        fadeFromMs == null -> TOTAL_MS
        reduced -> minOf(TOTAL_MS, fadeFromMs)
        else -> minOf(TOTAL_MS, fadeFromMs + FADE_OUT_MS)
    }

    /**
     * What the painter measures from the typefaces, in em: the name's initials and tail letters, the thin F and the
     * heavy S of the mark (without the row's tracking), and the ascent and descent that set each line box. On the site
     * the mark's line box comes from its first available font, system-ui: the wordmark faces cover only F and S, not
     * the space, and Poppins is not loaded. So the painter passes the name's metrics for the mark too.
     */
    class Metrics(
        val initials: FloatArray,
        val tails: List<FloatArray>,
        val markF: Float,
        val markS: Float,
        nameAscent: Float,
        nameDescent: Float,
        markAscent: Float,
        markDescent: Float,
    ) {
        /** How far above the baseline each face's `line-height: 1` box starts. */
        val nameTop = boxTop(nameAscent, nameDescent)
        val markTop = boxTop(markAscent, markDescent)

        /** The cap cell's top: its two items sit on one baseline, and the taller box sets the top. */
        val capTop = maxOf(nameTop, markTop)

        /** The whole name's width at rest. */
        val nameWidth = initials.sum() + tails.sumOf { it.sum().toDouble() }.toFloat()

        /** Each mark part's width: the row's tracking comes after each letter; the B has its margin. */
        val marks = floatArrayOf(markF + ROW_TRACKING_EM, markS + ROW_TRACKING_EM, B_MARGIN_EM + B_HEIGHT_EM * B_VIEW_W / B_VIEW_H)
    }

    /** CSS half-leading: a 1em line box puts half of (1em − ascent − descent) above the ascent. */
    fun boxTop(ascent: Float, descent: Float): Float = (1f + ascent - descent) / 2f

    /** Where each part sits at one frame, in em, x from the line's centre. A tail's letters start at [contentLeft]. */
    class Layout(
        val width: Float,
        val capLeft: FloatArray,
        val capWidth: FloatArray,
        val tailLeft: FloatArray,
        val tailWidth: FloatArray,
        val contentLeft: FloatArray,
    )

    /**
     * Lays the line out: each initial's cell eases from the initial's width to its mark part's, each tail closes from its
     * letters' width to 0 with its letters right-aligned, and the whole line stays centred on its width at that moment.
     */
    fun layout(m: Metrics, f: Frame): Layout {
        val caps = FloatArray(3) { CssMotion.lerp(m.initials[it], m.marks[it], f.cap) }
        val natural = FloatArray(3) { m.tails[it].sum() }
        val tails = FloatArray(3) { natural[it] * f.tail }
        val width = caps.sum() + tails.sum()
        val capLeft = FloatArray(3)
        val tailLeft = FloatArray(3)
        val contentLeft = FloatArray(3)
        var x = -width / 2f
        for (i in 0 until 3) {
            capLeft[i] = x
            x += caps[i]
            tailLeft[i] = x
            contentLeft[i] = x + tails[i] - natural[i]
            x += tails[i]
        }
        return Layout(width, capLeft, caps, tailLeft, tails, contentLeft)
    }

    /** "Self": the S and "elf" share one gradient as wide as all four (`--gw`); each starts this far into it (`--gx`). */
    fun gradientOffsets(m: Metrics): FloatArray {
        val word = WORDS[1]
        val offsets = FloatArray(word.gradient + 1)
        var x = m.initials[1]
        for (j in 0 until word.gradient) {
            offsets[j + 1] = x
            x += m.tails[1][j]
        }
        return offsets
    }

    fun gradientWidth(m: Metrics): Float = m.initials[1] + (0 until WORDS[1].gradient).sumOf { m.tails[1][it].toDouble() }.toFloat()

    /**
     * The gradient line of `linear-gradient([deg]deg, ...)` across a [w] by [h] box, from its top left: x0, y0, x1, y1.
     * As CSS draws it: through the centre, at the angle clockwise from up, long enough that the far corners get the
     * end colours.
     */
    fun gradientLine(w: Float, h: Float, deg: Float = GRADIENT_DEG): FloatArray {
        val rad = Math.toRadians(deg.toDouble())
        val dx = sin(rad).toFloat()
        val dy = -cos(rad).toFloat()
        val half = (abs(w * dx) + abs(h * dy)) / 2f
        return floatArrayOf(w / 2f - dx * half, h / 2f - dy * half, w / 2f + dx * half, h / 2f + dy * half)
    }

    /** The splash's type size in px, for a [widthPx] by [heightPx] screen, when the name is [nameEm] wide. */
    fun fontPx(widthPx: Float, heightPx: Float, density: Float, nameEm: Float): Float =
        minOf(NAME_SHARE * widthPx / nameEm, MAX_TYPE_DP * density, HEIGHT_SHARE * heightPx)

    /**
     * The splash plays only on a fresh launch from the home screen: MAIN with LAUNCHER, no saved state, and the screen
     * at the root of its task. A restored screen, the notification's "Open controls" (no action), and TalkBack's touch
     * exploration all skip it. So does a launcher tap on a live task that was opened some other way, for example from
     * the notification: the root's intent does not match the launcher's, so Android stacks a new screen on top, not
     * at the root.
     */
    fun playsSplash(
        action: String?, categories: Set<String>?, restored: Boolean, touchExploration: Boolean, taskRoot: Boolean,
    ): Boolean = taskRoot && !restored && !touchExploration &&
        action == ACTION_MAIN && categories?.contains(CATEGORY_LAUNCHER) == true

    /** `Intent.ACTION_MAIN` and `Intent.CATEGORY_LAUNCHER`, as literals so this file stays free of Android. */
    private const val ACTION_MAIN = "android.intent.action.MAIN"
    private const val CATEGORY_LAUNCHER = "android.intent.category.LAUNCHER"
}
