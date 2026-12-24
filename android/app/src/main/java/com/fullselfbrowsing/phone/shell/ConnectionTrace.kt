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
import kotlin.math.floor

/**
 * What the connection card's trace draws (D-16, D-38):
 * - [Bound]: a 16-column beat for each answered ping, on the baseline;
 * - [Reconnecting]: weak 5-column beats every 2 s, since no pong arrives;
 * - [Disconnected]: the baseline only;
 * - [Still]: not paired, or FSB off with a stored binding. The grid only, and it never ticks.
 */
internal enum class TraceState { Bound, Reconnecting, Disconnected, Still }

/** The y of each dot in one column of the trace, by layer, in the design's 322 x 96 box (dp from the box's top). */
internal data class TraceColumn(val main: List<Float>, val mid: List<Float>, val faint: List<Float>)

/**
 * The trace as a pure function of the step, the answers and the state, so the JVM can hold every dot to the design.
 * All numbers are the design's (`design/fsb/settings/html/Settings.html` lines 51-58, and its Reconnecting and
 * Disconnected twins), in dp inside the trace box. 13-RESEARCH.md "The trace" has the tables.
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

    /** One answered ping (`Settings.html`): 16 columns, by offset from the beat's first column. */
    val BOUND_BEAT: List<TraceColumn> = listOf(
        TraceColumn(main = listOf(55f, 58.5f), mid = emptyList(), faint = emptyList()),
        TraceColumn(main = listOf(55f), mid = listOf(51.5f), faint = listOf(58.5f)),
        TraceColumn(main = listOf(51.5f), mid = listOf(55f), faint = emptyList()),
        TraceColumn(main = listOf(55f, 58.5f), mid = listOf(51.5f), faint = emptyList()),
        TraceColumn(main = listOf(44.5f, 48f, 51.5f, 55f, 58.5f), mid = listOf(62f), faint = emptyList()),
        TraceColumn(main = listOf(27f, 30.5f, 34f, 37.5f, 41f, 44.5f), mid = emptyList(), faint = listOf(23.5f, 48f)),
        TraceColumn(main = listOf(23.5f, 27f, 30.5f, 34f, 37.5f, 41f, 44.5f), mid = emptyList(), faint = listOf(48f)),
        TraceColumn(main = listOf(44.5f, 48f, 51.5f, 55f, 58.5f, 62f, 65.5f), mid = emptyList(), faint = listOf(69f)),
        TraceColumn(main = listOf(58.5f, 62f), mid = emptyList(), faint = listOf(55f, 65.5f)),
        TraceColumn(main = listOf(55f, 58.5f), mid = emptyList(), faint = listOf(51.5f)),
        TraceColumn(main = listOf(51.5f, 55f), mid = emptyList(), faint = listOf(48f, 58.5f)),
        TraceColumn(main = listOf(48f, 51.5f), mid = emptyList(), faint = listOf(55f)),
        TraceColumn(main = listOf(48f), mid = listOf(51.5f), faint = emptyList()),
        TraceColumn(main = listOf(51.5f), mid = listOf(48f), faint = listOf(55f)),
        TraceColumn(main = listOf(51.5f, 55f), mid = emptyList(), faint = listOf(58.5f)),
        TraceColumn(main = listOf(55f, 58.5f), mid = emptyList(), faint = emptyList()),
    )

    /** The weak beat while reconnecting (`SettingsReconnecting.html`): 5 columns, by offset. */
    val WEAK_BEAT: List<TraceColumn> = listOf(
        TraceColumn(main = listOf(55f, 58.5f), mid = emptyList(), faint = emptyList()),
        TraceColumn(main = listOf(55f), mid = listOf(51.5f), faint = listOf(58.5f)),
        TraceColumn(main = listOf(51.5f), mid = listOf(55f), faint = emptyList()),
        TraceColumn(main = listOf(55f), mid = listOf(51.5f), faint = listOf(58.5f)),
        TraceColumn(main = listOf(55f, 58.5f), mid = emptyList(), faint = emptyList()),
    )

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

    /**
     * Column [c]'s dots at [step] in a box of [n] columns, or null when the trace draws no dots ([TraceState.Still]).
     * The column shows what the pen wrote into it at [written]:
     * - [TraceState.Bound]: offset k of [BOUND_BEAT] when that step is k after one of [beatStarts], the newest beat
     *   winning, otherwise the baseline;
     * - [TraceState.Reconnecting]: offset k of [WEAK_BEAT] when that step minus k falls on the design's first beat
     *   column within every [GAP] steps, so a weak beat every 2 s with no answer needed;
     * - [TraceState.Disconnected]: the baseline.
     */
    fun live(c: Int, step: Long, n: Int, state: TraceState, beatStarts: List<Long>): TraceColumn? {
        if (n <= 0) return null
        val at = written(c, step, n)
        return when (state) {
            TraceState.Bound -> {
                var shape = BASELINE_COLUMN
                var newest = Long.MIN_VALUE
                for (start in beatStarts) {
                    val k = at - start
                    if (k >= 0 && k < BOUND_BEAT.size && start > newest) {
                        newest = start
                        shape = BOUND_BEAT[k.toInt()]
                    }
                }
                shape
            }
            TraceState.Reconnecting -> {
                for (k in WEAK_BEAT.indices) {
                    if (Math.floorMod(at - k, GAP.toLong()) == STATIC_BEATS[0].toLong()) return WEAK_BEAT[k]
                }
                BASELINE_COLUMN
            }
            TraceState.Disconnected -> BASELINE_COLUMN
            TraceState.Still -> null
        }
    }

    /**
     * Column [c]'s dots in the design's static frame (D-11): beats starting at [STATIC_BEATS], bound or weak by [state],
     * the baseline elsewhere, and null for [TraceState.Still].
     */
    fun still(c: Int, state: TraceState): TraceColumn? {
        val beat = when (state) {
            TraceState.Bound -> BOUND_BEAT
            TraceState.Reconnecting -> WEAK_BEAT
            TraceState.Disconnected -> return BASELINE_COLUMN
            TraceState.Still -> return null
        }
        for (start in STATIC_BEATS) {
            val k = c - start
            if (k >= 0 && k < beat.size) return beat[k]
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
    TraceState.Reconnecting -> palette.traceWaitingBase to palette.traceWaitingHead
    TraceState.Disconnected -> palette.traceLostBase to palette.traceLostHead
    TraceState.Still -> null
}

/**
 * The connection card's trace (D-16): the design's dot-matrix sweep, full width and 96 high, drawn from [answers], the
 * last answer times on `SystemClock.elapsedRealtime()` (`HandsetState.answers`), one beat for each.
 * - The box: radius 7, `traceBox`, a 1 dp inset ring `traceRing`, everything clipped to it.
 * - The grid: drawn once per size and palette into an [ImageBitmap], then drawn as an image each frame.
 * - The dots: [TraceModel.live] for each column, each layer drawn twice, the base colour under the trail and side masks
 *   and the head colour under the head and side masks.
 * - The pen: a step held in a `mutableLongStateOf`, written by a frame loop only when it changes (about 23 times a
 *   second) and read only while drawing, so a step redraws the box and recomposes nothing (Pitfall 9).
 * - [calm] (reduced motion, D-11): the design's static frame for [state] ([TraceModel.still], masks at
 *   [TraceModel.STATIC_MASK]), and no loop. [TraceState.Still] (not paired, FSB off; D-38): the grid only, and no loop.
 * - Left to right in every language (UD-19): x is never mirrored.
 * - Hidden from TalkBack: the card's name carries the facts (D-30).
 */
@Composable
internal fun ConnectionTrace(state: TraceState, answers: List<Long>, calm: Boolean, modifier: Modifier = Modifier) {
    val palette = settingsPalette()
    val beats = remember(answers) { answers.map(TraceModel::beatStart) }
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
private fun DrawScope.drawTrace(state: TraceState, step: Long?, beats: List<Long>, base: Color, head: Color) {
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
        val column = (if (step == null) TraceModel.still(c, state) else TraceModel.live(c, step, n, state, beats)) ?: continue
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
