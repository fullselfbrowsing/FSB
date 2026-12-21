package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.record.UsagePoint
import com.fullselfbrowsing.phone.record.UsageRange
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/** The three graphs behind the Overview's tabs. */
internal enum class GraphKind { Tokens, Cost, Success }

/**
 * One graph, ready to draw: what its header says, a value per day or hour, the scale and the words on both axes. It
 * holds no drawing, so what a graph says about the numbers is tested without a screen.
 */
internal class UsageGraph private constructor(
    val kind: GraphKind,
    val points: List<Point>,
    /** Places along the axis. Today has all 24 hours, and points only up to the present one. */
    val slots: Int,
    /** Above the graph while no day is picked: what it counts, and one figure about the whole of it. */
    val title: String,
    val summary: String,
    val ticks: List<Tick>,
    val low: Double,
    val high: Double,
    val labels: List<Label>,
    /** The point the graph writes a figure beside: the highest, or for the success rate the lowest. */
    val mark: Int?,
    val markText: String,
    /** A dot on every point, which a week has room for. */
    val dots: Boolean,
    /** In place of the graph when there is nothing to draw. */
    val empty: String?,
) {
    /** [value] is null where there were no calls to take a rate of. */
    class Point(val name: String, val value: Double?, val said: String)
    class Tick(val value: Double, val text: String)
    class Label(val slot: Int, val text: String, val side: Side)
    enum class Side { Start, Middle, End }

    companion object {
        /** The graph of [kind] for [points], a [UsageMeter.series] of [range]. */
        fun of(kind: GraphKind, range: UsageRange, points: List<UsagePoint>, today: LocalDate, hour24: Boolean): UsageGraph {
            val hours = range == UsageRange.Today
            val values = points.map { p ->
                when (kind) {
                    GraphKind.Tokens -> p.tokens.toDouble()
                    GraphKind.Cost -> p.costUsd
                    GraphKind.Success -> if (p.requests == 0L) null else p.ok.coerceAtMost(p.requests) * 100.0 / p.requests
                }
            }
            val names = points.map { if (hours) Dates.hour(it.start.hour, hour24) else Dates.weekdayAndDay(it.start.toLocalDate()) }
            val calls = points.any { it.requests > 0 || it.tokens > 0 }
            val scale = if (kind == GraphKind.Success) rateScale(values.filterNotNull().minOrNull() ?: 100.0)
                else amountScale(kind, values.filterNotNull().maxOrNull() ?: 0.0)
            val mark = when {
                !calls -> null
                kind == GraphKind.Success -> values.withIndex().filter { (it.value ?: 100.0) < 100.0 }.minByOrNull { it.value!! }?.index
                else -> values.withIndex().filter { (it.value ?: 0.0) > 0.0 }.maxByOrNull { it.value!! }?.index
            }
            return UsageGraph(
                kind = kind,
                points = points.indices.map { i -> Point(names[i], values[i], said(kind, points[i])) },
                slots = if (hours) 24 else points.size,
                title = OverviewCopy.graphTitle(kind, hours),
                summary = if (!calls) "" else summary(kind, hours, points, names, mark),
                ticks = if (calls) scale.ticks else emptyList(),
                low = scale.low,
                high = scale.high,
                labels = labels(range, points, today, hour24),
                mark = mark,
                markText = mark?.let { i -> values[i]!!.let { v -> if (kind == GraphKind.Cost) scale.text(v) else short(kind, v) } }.orEmpty(),
                dots = range == UsageRange.Week,
                empty = if (calls) null else OverviewCopy.noCalls(range),
            )
        }

        private fun said(kind: GraphKind, p: UsagePoint): String = when (kind) {
            GraphKind.Tokens -> OverviewCopy.tokensSaid(p.tokens)
            GraphKind.Cost -> Figures.cost(p.costUsd)
            GraphKind.Success -> if (p.requests == 0L) OverviewCopy.NO_CALLS else Figures.rate(p.ok, p.requests)
        }

        private fun summary(kind: GraphKind, hours: Boolean, points: List<UsagePoint>, names: List<String>, mark: Int?): String = when {
            kind == GraphKind.Success -> OverviewCopy.callsFailed(points.sumOf { it.requests - it.ok.coerceAtMost(it.requests) })
            hours -> mark?.let { OverviewCopy.mostAt(names[it]) }.orEmpty()
            kind == GraphKind.Tokens ->
                OverviewCopy.average(Figures.grouped((points.sumOf { it.tokens }.toDouble() / points.size).roundToLong()))
            else -> OverviewCopy.average(Figures.cost(points.sumOf { it.costUsd } / points.size))
        }

        private fun labels(range: UsageRange, points: List<UsagePoint>, today: LocalDate, hour24: Boolean): List<Label> = when (range) {
            UsageRange.Today -> listOf(0, 6, 12, 18).map { Label(it, Dates.hour(it, hour24), if (it == 0) Side.Start else Side.Middle) }
            UsageRange.Week -> points.mapIndexed { i, p ->
                val day = p.start.toLocalDate()
                Label(i, if (day == today) OverviewCopy.TODAY else Dates.weekday(day), Side.Middle)
            }
            UsageRange.Month -> {
                val last = points.lastIndex
                listOf(0, last - 20, last - 10, last).filter { it in 0..last }.distinct().map { i ->
                    val day = points[i].start.toLocalDate()
                    Label(i, if (day == today) OverviewCopy.TODAY else Dates.day(day),
                        if (i == 0) Side.Start else if (i == last) Side.End else Side.Middle)
                }
            }
        }

        private class Scale(val low: Double, val high: Double, val ticks: List<Tick>, val text: (Double) -> String)

        /** From zero, with two round steps above it, the second at or near the highest value. */
        private fun amountScale(kind: GraphKind, highest: Double): Scale {
            val least = if (kind == GraphKind.Cost) 0.01 else 10.0
            val step = if (highest <= 0.0) least else {
                val wanted = highest * .85 / 2
                val unit = 10.0.pow(floor(log10(wanted)))
                // Nudged, so a value that is a round step already is not pushed to the next one by the division.
                listOf(1.0, 2.0, 5.0, 10.0).map { it * unit }.first { it >= wanted * (1 - 1e-9) }
            }.let { if (kind == GraphKind.Tokens) maxOf(1.0, it) else it }
            val decimals = maxOf(2, ceil(-log10(step) - 1e-9).toInt())
            val text: (Double) -> String = { v -> if (kind == GraphKind.Cost) money(v, decimals) else short(kind, v) }
            // A bar's round top needs a little air under the edge. A line's peak may touch it.
            val air = if (kind == GraphKind.Cost) 1.025 else 1.0
            return Scale(0.0, maxOf(step * 2, highest) * air, listOf(0.0, step, step * 2).map { Tick(it, text(it)) }, text)
        }

        /** The success rate from just under its lowest day to 100%, so one failed call in fifty still shows. */
        private fun rateScale(lowest: Double): Scale {
            val floor = when {
                lowest >= 90 -> 90.0
                lowest >= 80 -> 80.0
                lowest >= 50 -> 50.0
                else -> 0.0
            }
            return Scale(floor, 100.0, listOf(floor, (floor + 100) / 2, 100.0).map { Tick(it, percent(it)) }, ::percent)
        }

        private fun percent(v: Double): String = Figures.percent(Figures.upTo(v, 1))

        private fun money(v: Double, decimals: Int): String = Figures.cost(v, if (v == 0.0) 0 else decimals)

        /** "937", "3.4K", "39K", "1.2M"; a rate as "92%", rounded down, so a failed call never reads as 100%. */
        internal fun short(kind: GraphKind, v: Double): String = when {
            kind == GraphKind.Success -> Figures.percent(floor(v).toInt().toString())
            v < 999.5 -> v.roundToInt().toString()
            v < 999_500 -> Figures.upTo(v / 1_000, if (v < 9_950) 1 else 0) + "K"
            v < 999_500_000 -> Figures.upTo(v / 1_000_000, if (v < 9_950_000) 1 else 0) + "M"
            else -> Figures.upTo(v / 1_000_000_000, 1) + "B"
        }
    }
}

/**
 * Where a graph's points and words go, in dp within a plot [width] wide and [height] high, with [head] of that over the
 * graph for the figure on its peak and [foot] under the axis for its words: the design's own places on its 304 by 156 dp,
 * or on what the page has room for.
 */
internal class GraphPlot(private val graph: UsageGraph, val width: Float, val left: Float, height: Float = 156f, head: Float = 18f, foot: Float = 22f) {
    val right = width - 6f
    val top = head
    val bottom = height - foot
    val middle = (top + bottom) / 2

    /** Bars sit in the middle of their share of the axis. A line runs from edge to edge, a week's a little inside them. */
    private val bars = graph.kind == GraphKind.Cost
    private val inset = if (graph.dots && !bars) 9f to 14f else 0f to 0f
    private val share = (right - left) / graph.slots
    val barWidth = min(24f, share * .685f)

    fun x(slot: Int): Float {
        if (bars) return left + share * (slot + .5f)
        val from = left + inset.first
        return if (graph.slots < 2) from else from + (right - inset.second - from) * slot / (graph.slots - 1)
    }

    fun y(value: Double): Float =
        (bottom - (bottom - top) * ((value - graph.low) / (graph.high - graph.low)).coerceIn(0.0, 1.0)).toFloat()

    /**
     * Where the figure beside the marked point starts, for one [high] whose letters stand on [baseline]: over a peak, and
     * under a dip. Where the axis is too near a dip for that, it goes over the line instead of into the words below.
     */
    fun figureTop(value: Double, high: Float, baseline: Float): Float {
        val dip = graph.kind == GraphKind.Success
        val under = y(value) + 5f
        return if (dip && under + high <= bottom) under else maxOf(0f, (if (dip) top else y(value)) - 8f - baseline)
    }

    /** The point nearest a touch at [px], or null for a graph with none. */
    fun nearest(px: Float): Int? = graph.points.indices.minByOrNull { abs(x(it) - px) }
}

/**
 * A smooth line through [points] that never rises above or falls below them, as d3's `curveMonotoneX`: for each stretch,
 * the two control points between its ends.
 */
internal fun monotoneCurve(points: List<Pair<Float, Float>>): List<FloatArray> {
    if (points.size < 2) return emptyList()
    val dx = FloatArray(points.size - 1) { points[it + 1].first - points[it].first }
    val slope = FloatArray(points.size - 1) { (points[it + 1].second - points[it].second) / dx[it] }
    val tangent = FloatArray(points.size)
    for (i in 1 until points.lastIndex) {
        val (s0, s1) = slope[i - 1] to slope[i]
        val p = (s0 * dx[i] + s1 * dx[i - 1]) / (dx[i - 1] + dx[i])
        tangent[i] = (kotlin.math.sign(s0) + kotlin.math.sign(s1)) * minOf(abs(s0), abs(s1), .5f * abs(p))
    }
    tangent[0] = if (points.size > 2) (3 * slope[0] - tangent[1]) / 2 else slope[0]
    tangent[points.lastIndex] =
        if (points.size > 2) (3 * slope.last() - tangent[points.lastIndex - 1]) / 2 else slope.last()
    return dx.indices.map { i ->
        val third = dx[i] / 3
        floatArrayOf(points[i].first + third, points[i].second + third * tangent[i],
            points[i + 1].first - third, points[i + 1].second - third * tangent[i + 1])
    }
}
