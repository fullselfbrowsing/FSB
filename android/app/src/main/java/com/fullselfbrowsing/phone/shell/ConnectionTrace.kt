package com.fullselfbrowsing.phone.shell

import android.os.SystemClock
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.CacheDrawScope
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.roundToInt

/**
 * What the connection card's trace draws (D-16, and the owner's choice of 2026-12-23, quick task 261223-ryv):
 * - [Bound]: connected. Each answered ping's beats on the baseline, calm for a quick answer and racing for a slow one;
 * - [Lost]: paired and not connected, whatever the reason. The baseline only, in red: a flat line;
 * - [Still]: not paired. The grid only, and it never ticks (D-38).
 */
internal enum class TraceState { Bound, Lost, Still }

/** The y of each dot in one column of the trace, by layer, in the design's 322 x 96 box (dp from the box's top). */
internal data class TraceColumn(val main: List<Float>, val mid: List<Float>, val faint: List<Float>)

/** One beat on the trace: the step at which the pen starts it, and its columns from there. */
internal class TraceBeat(val start: Long, val columns: List<TraceColumn>)

/**
 * The trace as a pure function of the step, the answers and the state, so the JVM can hold every dot to the design.
 * The numbers are the design's (`android/design/settings/html/Settings.html` lines 51-58, and its Disconnected twin), in dp
 * inside the trace box. 13-RESEARCH.md "The trace" has the tables. How a beat follows its ping is the owner's choice of
 * 2026-12-23: the design draws one beat, and that one is the middle of the scale here, dot for dot ([beat]).
 *
 * - The grid and the dots stand on columns `x = 1.75 + 3.5 c` and rows `y = 6 + 3.5 k`.
 * - Each dot of the design is `M x y h0` with a round cap: a circle whose diameter is the stroke width.
 * - The pen moves one column every [SettingsMotion.TRACE_STEP_MS] (`pen 4s steps(92)`, line 54). On a box of another
 *   width it keeps that speed, 3.5 dp a step, so a 2 s ping is still [GAP] columns.
 */
internal object TraceModel {
    /** The distance between two columns, and between two rows: the grid pattern's `width="3.5" height="3.5"` (line 53). */
    const val PITCH = 3.5f
    /** The first column's x: the pattern circle's `cx="1.75"` (line 53). */
    const val FIRST_X = 1.75f
    /** The first row's y: the pattern's `y="4.25"` plus its circle's `cy="1.75"` (line 53). */
    const val FIRST_Y = 6f
    /** The grid's rows: the rect's `height="87.5"` over [PITCH] (line 53). */
    const val ROWS = 25
    /** The baseline, row 15: every beat starts and ends on it. */
    const val BASELINE = 58.5f
    /** The trace box's height: `height: 96px` (line 51). */
    const val HEIGHT = 96f
    /** The design's box width: the svg's `width="322"` (line 53), 92 columns. */
    const val DESIGN_WIDTH = 322f

    /** The grid's dot radius: `r="0.9"` (line 53). Its colour, opacity included, is `SettingsPalette.traceGrid`. */
    const val GRID_R = .9f
    /** The grid's vertical fade (`grid1f`, line 53): alpha [GRID_EDGE] at the top and bottom, 1 from 35 % to 65 %. */
    const val GRID_EDGE = .2f
    const val GRID_FULL_FROM = .35f
    const val GRID_FULL_TO = .65f

    /** The main layer: `stroke-width="2.9" stroke-opacity="1"` (line 55). */
    const val MAIN_D = 2.9f
    const val MAIN_ALPHA = 1f
    /** The mid layer: `stroke-width="2.6" stroke-opacity="0.6"`. */
    const val MID_D = 2.6f
    const val MID_ALPHA = .6f
    /** The faint layer: `stroke-width="2.2" stroke-opacity="0.24"`. */
    const val FAINT_D = 2.2f
    const val FAINT_ALPHA = .24f

    /** A column with no beat: the main dot on the baseline, a faint dot above and below it. */
    val BASELINE_COLUMN = TraceColumn(main = listOf(BASELINE), mid = emptyList(), faint = listOf(55f, 62f))

    /** A ping of up to this many ms draws the calmest beat. */
    const val CALM_MS = 40.0
    /** A ping of this many ms or more draws the tallest beat. */
    const val RACING_MS = 400.0
    /** The steps from the calmest beat to the tallest, so that a small change of the ping changes the beat a little. */
    const val LEVELS = 24
    /** The level of the design's own beat, halfway: a ping of about 125 ms. */
    const val DESIGN_LEVEL = LEVELS / 2
    /** The last level at which an answer starts two beats, up to about 260 ms. The design's is the last with one. */
    const val TWO_BEATS_TO = 19

    /**
     * The design's beat (`Settings.html`) as one curve: x in columns from the beat's first, v in rows above the baseline.
     * As [columnOf] draws it, it gives the design's 16 columns, every dot in its own layer.
     */
    private val CURVE_X = floatArrayOf(-.7f, .5f, 1.5f, 2f, 2.5f, 3.5f, 4f, 4.5f, 5.5f, 5.75f, 6.5f,
        7.1f, 7.5f, 8.5f, 9.5f, 10.5f, 11.5f, 12f, 12.5f, 13.5f, 14.5f, 15.7f)
    private val CURVE_V = floatArrayOf(0f, .8f, 1.5f, 1.75f, 1.5f, .25f, -.4f, 3.85f, 9.2f, 9.85f, 3.83f,
        -2.2f, -1.2f, .2f, 1f, 2f, 2.6f, 2.8f, 2.5f, 1.85f, .85f, 0f)

    /** The calmest beat, against the design's: this much wider, this much of its height, smoothed over this many columns. */
    private const val CALM_WIDTH = 1.7f
    private const val CALM_HEIGHT = .95f
    private const val CALM_SMOOTHING = 2.2f
    /** The tallest beat, against the design's: this much of its width, which fits three into [GAP], and this much taller. */
    private const val RACING_WIDTH = .86f
    private const val RACING_HEIGHT = 1.45f

    /** The smoothing is a Gaussian: how far it reaches, in sigmas, and the points it takes on each side. */
    private const val REACH = 2.2f
    private const val REACH_POINTS = 8

    /** The points at which [columnOf] reads the curve across one column. */
    private const val SAMPLES = 16
    /** How far a dot may be, in rows, from the rows the curve runs through in its column, for each layer. */
    private const val MAIN_WITHIN = .5f
    private const val MID_WITHIN = .7f
    private const val FAINT_WITHIN = 1.1f
    /** The baseline's row, counted from the top: [BASELINE] is `y(15)`. */
    private const val BASELINE_ROW = 15

    /** The columns where the design's static frame starts its two beats: 11 and 57, [GAP] apart. */
    val STATIC_BEATS: List<Int> = listOf(11, 57)
    /** The masks' position when nothing moves: `mask-position: 262px 0` (lines 54 and 57). */
    const val STATIC_MASK = 262f
    /** Two seconds of columns, the design's distance between two beats and the fast ping's interval. */
    const val GAP = 46

    /** The side mask (line 52): clear up to 6 dp from an edge, full from 18 dp in. */
    const val SIDE_CLEAR = 6f
    const val SIDE_FULL = 18f
    /** The trail mask (line 54): clear for the 20 dp just ahead of the pen, then .26 at 21 dp. */
    const val TRAIL_CLEAR = 20f
    const val TRAIL_FIRST_AT = 21f
    const val TRAIL_FIRST = .26f
    /** The trail mask's later stops: .34 at 40 %, .6 at 75 %, 1 at 100 % of the sweep. */
    const val TRAIL_MID_AT = .4f
    const val TRAIL_MID = .34f
    const val TRAIL_LATE_AT = .75f
    const val TRAIL_LATE = .6f
    /** The head mask (line 57): clear to 90 % of the sweep, .9 at 99 %, 1 at 100 %. */
    const val HEAD_CLEAR_AT = .9f
    const val HEAD_NEAR_AT = .99f
    const val HEAD_NEAR = .9f

    /** How many columns a box [width] dp wide holds. */
    fun columns(width: Float): Int = floor(width / PITCH).toInt()

    /** Column [c]'s x, in dp from the box's left edge. Left to right in every language (UD-19). */
    fun x(c: Int): Float = FIRST_X + PITCH * c

    /** Row [k]'s y, in dp from the box's top. */
    fun y(k: Int): Float = FIRST_Y + PITCH * k

    /** The width of one sweep over [n] columns: the masks repeat at it, as the design's repeat every 322 (`mask-size`). */
    fun span(n: Int): Float = PITCH * n

    /** The pen's step at [nowMs] on `SystemClock.elapsedRealtime()`: one each [SettingsMotion.TRACE_STEP_MS]. */
    fun step(nowMs: Long): Long = floor(nowMs / SettingsMotion.TRACE_STEP_MS).toLong()

    /** The step at which the beat of an answer that arrived at [answeredAt] starts: the step after the answer's. */
    fun beatStart(answeredAt: Long): Long = step(answeredAt) + 1

    /** Where the masks stand at [step] in a box of [n] columns. At that step the pen writes column `step mod n`. */
    fun penX(step: Long, n: Int): Float = PITCH * Math.floorMod(step, n.toLong())

    /** Where the masks stand when nothing moves: the design's [STATIC_MASK], scaled to a sweep of [n] columns. */
    fun stillPenX(n: Int): Float = STATIC_MASK * span(n) / DESIGN_WIDTH

    /** The step at which the pen last wrote column [c], as of [step]. */
    fun written(c: Int, step: Long, n: Int): Long = step - Math.floorMod(step - c, n.toLong())

    /** Where a ping of [ms] stands from calm, 0, to racing, [LEVELS]. By ratio: 40 to 80 ms is as far as 200 to 400. */
    fun level(ms: Long): Int =
        (LEVELS * ln(ms.coerceAtLeast(1) / CALM_MS) / ln(RACING_MS / CALM_MS)).roundToInt().coerceIn(0, LEVELS)

    /** How many beats an answer at [level] starts within [GAP]: the design's one, then two, then three. */
    fun count(level: Int): Int = if (level <= DESIGN_LEVEL) 1 else if (level <= TWO_BEATS_TO) 2 else 3

    /** The beats built so far, by level. Only the main thread asks for them. */
    private val built = arrayOfNulls<List<TraceColumn>>(LEVELS + 1)

    /**
     * The columns of one beat at [level]: the design's own at [DESIGN_LEVEL], wider, lower and smoother below it, taller
     * and quicker above it. Each is built once and kept.
     */
    fun beat(level: Int): List<TraceColumn> = built[level] ?: build(level).also { built[level] = it }

    private fun build(level: Int): List<TraceColumn> {
        val calm = (DESIGN_LEVEL - level).coerceAtLeast(0) / DESIGN_LEVEL.toFloat()
        val racing = (level - DESIGN_LEVEL).coerceAtLeast(0) / (LEVELS - DESIGN_LEVEL).toFloat()
        val width = 1f + (CALM_WIDTH - 1f) * calm + (RACING_WIDTH - 1f) * racing
        val height = 1f + (CALM_HEIGHT - 1f) * calm + (RACING_HEIGHT - 1f) * racing
        val smoothing = CALM_SMOOTHING * calm
        // The smoothing spreads the beat to both sides, so there is that much more of it to look at.
        val spread = ceil(REACH * smoothing).toInt()
        return (-spread..ceil(CURVE_X.last() * width).toInt() + spread)
            .map { c -> columnOf { x -> height * smoothed(c + x, width, smoothing) } }
            .dropWhile { it == BASELINE_COLUMN }.dropLastWhile { it == BASELINE_COLUMN }
    }

    /** [curve] at [x], drawn [width] times as wide and averaged over [smoothing] columns around it, or not when that is 0. */
    private fun smoothed(x: Float, width: Float, smoothing: Float): Float {
        if (smoothing == 0f) return curve(x / width)
        var sum = 0f
        var weights = 0f
        for (i in -REACH_POINTS..REACH_POINTS) {
            val sigmas = REACH * i / REACH_POINTS
            val weight = exp(-sigmas * sigmas / 2f)
            sum += weight * curve((x - sigmas * smoothing) / width)
            weights += weight
        }
        return sum / weights
    }

    /** The design's beat at column [x], in rows above the baseline; 0 before and after it. */
    private fun curve(x: Float): Float {
        if (x <= CURVE_X.first() || x >= CURVE_X.last()) return 0f
        var i = 1
        while (x > CURVE_X[i]) i++
        return ramp(x, CURVE_X[i - 1], CURVE_V[i - 1], CURVE_X[i], CURVE_V[i])
    }

    /**
     * One column's dots for a curve given by [rows] above the baseline, from -.5 to .5 across the column: the rows it runs
     * through in the main layer, and the ones just beside them in the mid and faint layers.
     */
    private fun columnOf(rows: (Float) -> Float): TraceColumn {
        val heights = List(SAMPLES) { rows((it + .5f) / SAMPLES - .5f) }
        val low = heights.min()
        val high = heights.max()
        // How far row k is from the ones between low and high.
        fun off(k: Int) = maxOf(low - (BASELINE_ROW - k), (BASELINE_ROW - k) - high, 0f)
        fun layer(over: Float, within: Float) = (0 until ROWS).filter { off(it) > over && off(it) <= within }.map(::y)
        return TraceColumn(layer(-1f, MAIN_WITHIN), layer(MAIN_WITHIN, MID_WITHIN), layer(MID_WITHIN, FAINT_WITHIN))
    }

    /**
     * The beats the pen draws for [answers], oldest first. Each answer starts [count] beats in the shape of its own ping,
     * the first at [beatStart] and the others spread evenly over the [GAP] to the next answer. The next answer drops the
     * ones that have not started, so what the pen has drawn never changes, and with no more answers the line goes flat.
     */
    fun beats(answers: List<Answer>): List<TraceBeat> = answers.flatMapIndexed { i, answer ->
        val next = if (i < answers.lastIndex) beatStart(answers[i + 1].at) else Long.MAX_VALUE
        beatsFrom(beatStart(answer.at), answer.ms).filter { it.start < next }
    }

    /**
     * The beats of the picture that stands still (D-11): the latest of [answers], where the design's frame has its two
     * beats, with the column in place of the step.
     */
    fun stillBeats(answers: List<Answer>): List<TraceBeat> =
        answers.takeLast(1).flatMap { answer -> STATIC_BEATS.flatMap { beatsFrom(it.toLong(), answer.ms) } }

    private fun beatsFrom(start: Long, ms: Long): List<TraceBeat> {
        val level = level(ms)
        val count = count(level)
        return List(count) { TraceBeat(start + it * GAP / count, beat(level)) }
    }

    /**
     * The dots of the column the pen wrote at step [at], or null when the trace draws none ([TraceState.Still]). While
     * [TraceState.Bound] it is the newest of [beats], which are oldest first, that has a column there, and otherwise the
     * baseline. [TraceState.Lost] is the baseline whatever [beats] still holds.
     */
    fun column(at: Long, state: TraceState, beats: List<TraceBeat>): TraceColumn? {
        if (state == TraceState.Still) return null
        if (state == TraceState.Bound) {
            for (i in beats.indices.reversed()) {
                val k = at - beats[i].start
                if (k >= 0 && k < beats[i].columns.size) return beats[i].columns[k.toInt()]
            }
        }
        return BASELINE_COLUMN
    }

    /** How far past the pen [x] is, along a sweep of [span]: `(x - pen) mod span`, in [0, span). */
    fun offset(x: Float, pen: Float, span: Float = DESIGN_WIDTH): Float {
        val o = (x - pen) % span
        return if (o < 0f) o + span else o
    }

    /** The side mask's alpha at [x] in a box [width] dp wide (line 52): 0 to 6, 1 from 18 to width - 18, 0 from width - 6. */
    fun side(x: Float, width: Float = DESIGN_WIDTH): Float = when {
        x <= SIDE_CLEAR || x >= width - SIDE_CLEAR -> 0f
        x < SIDE_FULL -> (x - SIDE_CLEAR) / (SIDE_FULL - SIDE_CLEAR)
        x > width - SIDE_FULL -> (width - SIDE_CLEAR - x) / (SIDE_FULL - SIDE_CLEAR)
        else -> 1f
    }

    /**
     * The trail mask's alpha over the base colour at [o] past the pen (line 54): 0 up to 20, then .26 at 21, .34 at 40 %,
     * .6 at 75 % and 1 at 100 % of [span], linear between. The px stops stay px and the percentages follow the sweep.
     */
    fun trail(o: Float, span: Float = DESIGN_WIDTH): Float = when {
        o <= TRAIL_CLEAR -> 0f
        o < TRAIL_FIRST_AT -> ramp(o, TRAIL_CLEAR, 0f, TRAIL_FIRST_AT, TRAIL_FIRST)
        o < TRAIL_MID_AT * span -> ramp(o, TRAIL_FIRST_AT, TRAIL_FIRST, TRAIL_MID_AT * span, TRAIL_MID)
        o < TRAIL_LATE_AT * span -> ramp(o, TRAIL_MID_AT * span, TRAIL_MID, TRAIL_LATE_AT * span, TRAIL_LATE)
        o < span -> ramp(o, TRAIL_LATE_AT * span, TRAIL_LATE, span, 1f)
        else -> 1f
    }

    /** The head mask's alpha over the head colour at [o] past the pen (line 57): 0 up to 90 %, .9 at 99 %, 1 at 100 %. */
    fun head(o: Float, span: Float = DESIGN_WIDTH): Float = when {
        o <= HEAD_CLEAR_AT * span -> 0f
        o < HEAD_NEAR_AT * span -> ramp(o, HEAD_CLEAR_AT * span, 0f, HEAD_NEAR_AT * span, HEAD_NEAR)
        o < span -> ramp(o, HEAD_NEAR_AT * span, HEAD_NEAR, span, 1f)
        else -> 1f
    }

    /** The grid's vertical fade at [y] in a box [height] dp high (line 53). */
    fun gridFade(y: Float, height: Float = HEIGHT): Float {
        val u = y / height
        return when {
            u <= 0f -> GRID_EDGE
            u < GRID_FULL_FROM -> ramp(u, 0f, GRID_EDGE, GRID_FULL_FROM, 1f)
            u <= GRID_FULL_TO -> 1f
            u < 1f -> ramp(u, GRID_FULL_TO, 1f, 1f, GRID_EDGE)
            else -> GRID_EDGE
        }
    }

    private fun ramp(at: Float, from: Float, fromValue: Float, to: Float, toValue: Float): Float =
        fromValue + (toValue - fromValue) * (at - from) / (to - from)
}

/** The trace box's corner: `border-radius: 7px` (`Settings.html` line 51). */
private val TRACE_CORNER = 7.dp

/** The trace box's inset ring: `box-shadow: inset 0 0 0 1px` (`Settings.html` line 51). */
private val TRACE_RING = 1.dp

/** The trace's two colours in [state], base then head, from [palette]; null for [TraceState.Still], which has no dots. */
internal fun traceInk(state: TraceState, palette: SettingsPalette): Pair<Color, Color>? = when (state) {
    TraceState.Bound -> palette.traceBoundBase to palette.traceBoundHead
    TraceState.Lost -> palette.traceLostBase to palette.traceLostHead
    TraceState.Still -> null
}

/**
 * The connection card's trace (D-16): the design's dot-matrix sweep, full width and 96 high, drawn from [answers], the
 * last answered pings (`HandsetState.answers`), each with its own beats ([TraceModel.beats]).
 * - The box: radius 7, `traceBox`, a 1 dp inset ring `traceRing`, everything clipped to it.
 * - The grid: drawn once per size and palette into an [ImageBitmap], then drawn as an image each frame.
 * - The dots: [TraceModel.column] for each column, each layer drawn twice, the base colour under the trail and side masks
 *   and the head colour under the head and side masks.
 * - The pen: a step held in a `mutableLongStateOf`, written by a frame loop only when it changes (about 23 times a
 *   second) and read only while drawing, so a step redraws the box and recomposes nothing (Pitfall 9).
 * - [calm] (reduced motion, D-11): the design's static frame for [state], with the latest answer's beats
 *   ([TraceModel.stillBeats]) and the masks at [TraceModel.STATIC_MASK], and no loop. [TraceState.Still] (not paired,
 *   D-38): the grid only, and no loop.
 * - Left to right in every language (UD-19): x is never mirrored.
 * - Hidden from TalkBack: the card's name carries the facts (D-30).
 */
@Composable
internal fun ConnectionTrace(state: TraceState, answers: List<Answer>, calm: Boolean, modifier: Modifier = Modifier) {
    val palette = settingsPalette()
    val beats = remember(answers, calm) { if (calm) TraceModel.stillBeats(answers) else TraceModel.beats(answers) }
    val step = remember { mutableLongStateOf(TraceModel.step(SystemClock.elapsedRealtime())) }
    LaunchedEffect(state, calm) {
        if (calm || state == TraceState.Still) return@LaunchedEffect
        while (true) withFrameMillis {
            // The bridge's clock, not the frame's, so the answers' times line up with the pen.
            val now = TraceModel.step(SystemClock.elapsedRealtime())
            if (now != step.longValue) step.longValue = now
        }
    }
    val grid = palette.traceGrid
    val ring = palette.traceRing
    Box(
        modifier.fillMaxWidth().height(TraceModel.HEIGHT.dp)
            .clearAndSetSemantics {}
            .clip(RoundedCornerShape(TRACE_CORNER))
            .background(palette.traceBox)
            .drawWithCache {
                val image = gridImage(grid)
                val band = TRACE_RING.toPx()
                val corner = CornerRadius(TRACE_CORNER.toPx() - band / 2f)
                val stroke = Stroke(band)
                onDrawBehind {
                    drawRoundRect(ring, Offset(band / 2f, band / 2f), Size(size.width - band, size.height - band), corner,
                        style = stroke)
                    if (image != null) drawImage(image)
                }
            }
            .drawBehind {
                val ink = traceInk(state, palette) ?: return@drawBehind
                drawTrace(state, if (calm) null else step.longValue, beats, ink.first, ink.second)
            },
    )
}

/** The grid (`Settings.html` line 53) as an image the box's size: 92 x 25 dots at 322 wide, under the fade and side masks. */
private fun CacheDrawScope.gridImage(color: Color): ImageBitmap? {
    val wide = ceil(size.width).toInt()
    val high = ceil(size.height).toInt()
    if (wide < 1 || high < 1) return null
    val image = ImageBitmap(wide, high)
    CanvasDrawScope().draw(this, layoutDirection, Canvas(image), size) {
        val unit = density
        val width = size.width / unit
        val height = size.height / unit
        val radius = TraceModel.GRID_R * unit
        for (c in 0 until TraceModel.columns(width)) {
            val x = TraceModel.x(c)
            val side = TraceModel.side(x, width)
            if (side <= 0f) continue
            for (k in 0 until TraceModel.ROWS) {
                val y = TraceModel.y(k)
                drawCircle(color, radius, Offset(x * unit, y * unit), alpha = side * TraceModel.gridFade(y, height))
            }
        }
    }
    return image
}

/**
 * The dots: live at [step], or the static frame when [step] is null. Each column is drawn in [base] under the trail and
 * side masks, then in [head] under the head and side masks, as the design's two masked copies (lines 54 and 57).
 */
private fun DrawScope.drawTrace(state: TraceState, step: Long?, beats: List<TraceBeat>, base: Color, head: Color) {
    val unit = density
    val width = size.width / unit
    val n = TraceModel.columns(width)
    if (n <= 0) return
    val span = TraceModel.span(n)
    val pen = if (step == null) TraceModel.stillPenX(n) else TraceModel.penX(step, n)
    for (c in 0 until n) {
        val x = TraceModel.x(c)
        val side = TraceModel.side(x, width)
        if (side <= 0f) continue
        val at = if (step == null) c.toLong() else TraceModel.written(c, step, n)
        val column = TraceModel.column(at, state, beats) ?: continue
        val o = TraceModel.offset(x, pen, span)
        val trail = TraceModel.trail(o, span) * side
        val glow = TraceModel.head(o, span) * side
        if (trail > 0f) drawColumn(column, x * unit, unit, base, trail)
        if (glow > 0f) drawColumn(column, x * unit, unit, head, glow)
    }
}

/** One column's dots at [x] px, each layer at its diameter and opacity, times [mask]. */
private fun DrawScope.drawColumn(column: TraceColumn, x: Float, unit: Float, color: Color, mask: Float) {
    dots(column.main, x, unit, TraceModel.MAIN_D, TraceModel.MAIN_ALPHA * mask, color)
    dots(column.mid, x, unit, TraceModel.MID_D, TraceModel.MID_ALPHA * mask, color)
    dots(column.faint, x, unit, TraceModel.FAINT_D, TraceModel.FAINT_ALPHA * mask, color)
}

private fun DrawScope.dots(ys: List<Float>, x: Float, unit: Float, diameter: Float, alpha: Float, color: Color) {
    val radius = diameter / 2f * unit
    for (i in ys.indices) drawCircle(color, radius, Offset(x, ys[i] * unit), alpha = alpha)
}
