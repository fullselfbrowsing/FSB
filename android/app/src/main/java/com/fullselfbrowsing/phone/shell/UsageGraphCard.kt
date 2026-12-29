package com.fullselfbrowsing.phone.shell

import android.animation.ValueAnimator
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.*
import com.fullselfbrowsing.phone.record.UsagePoint
import com.fullselfbrowsing.phone.record.UsageRange
import java.time.LocalDate
import kotlin.math.roundToInt

/**
 * The usage graph under the figures: tokens, cost or success rate over the range. A tap or a sideways drag picks a day,
 * or an hour of today, and the header then reads that one. A null [series] is still loading. An up or down drag is left
 * to the page, and TalkBack gets the graph as a slider.
 */
@Composable
internal fun UsageGraphCard(series: List<UsagePoint>?, range: UsageRange, today: LocalDate, hour24: Boolean) {
    var kindName by rememberSaveable { mutableStateOf(GraphKind.Tokens.name) }
    val kind = GraphKind.entries.firstOrNull { it.name == kindName } ?: GraphKind.Tokens
    // A language or a clock change redraws the words: both restart the activity.
    val graph = remember(kind, range, series, today, hour24) {
        UsageGraph.of(kind, range, series ?: blankSeries(range, today), today, hour24)
    }
    var picked by remember(kind, range) { mutableStateOf<Int?>(null) }
    val at = picked?.takeIf { it in graph.points.indices && graph.empty == null }
    Surface(Modifier.fillMaxWidth().grows(), shape = shape, border = BorderStroke(1.dp, colors.outlineVariant), color = colors.surface) {
        Squeeze(Spacing()) {
            GraphTabs(kind) { kindName = it.name }
            Squeeze(Spacing(top = 8.dp..12.dp, gap = 3.dp..6.dp, bottom = 7.dp..11.dp),
                Modifier.grows().sheen(series == null, if (colors.background.luminance() < .5f) .09f else .75f).padding(horizontal = 15.dp)) {
                val small = LocalTextStyle.current.copy(fontSize = 13.sp, lineHeight = 20.sp, letterSpacing = .2.sp)
                Ends(Modifier.heightIn(min = 20.dp), start = {
                    Text(at?.let { graph.points[it].name } ?: graph.title, style = small, color = colors.onSurfaceVariant)
                }, end = {
                    if (series == null) Box(Modifier.size(92.dp, 10.dp).background(colors.onSurface.copy(alpha = .13f), RoundedCornerShape(5.dp)))
                    else Text(at?.let { graph.points[it].said } ?: graph.summary, style = small, fontWeight = FontWeight.Medium, textAlign = TextAlign.End)
                })
                Graph(graph, at, loading = series == null, Modifier.grows()) { picked = it }
            }
        }
    }
}

/** Days, or hours, with nothing in them: the axis of a graph whose figures are still loading. */
private fun blankSeries(range: UsageRange, today: LocalDate): List<UsagePoint> =
    if (range == UsageRange.Today) (0..23).map { UsagePoint(today.atTime(it, 0), 0, 0.0, 0, 0) }
    else (range.days - 1 downTo 0).map { UsagePoint(today.minusDays(it.toLong()).atStartOfDay(), 0, 0.0, 0, 0) }

@Composable
private fun GraphTabs(selected: GraphKind, select: (GraphKind) -> Unit) {
    val line = colors.outlineVariant
    val accent = colors.primary
    Squeeze(Spacing(), Modifier.selectableGroup().drawBehind {
        drawRect(line, Offset(0f, size.height), Size(size.width, 1.dp.toPx()))
    }.padding(bottom = 1.dp), rows = { tabs, width -> listOf(abreast(tabs.map { it.minIntrinsicWidth(Constraints.Infinity) }, width, gap = 0)) }) {
        OverviewCopy.graphs.forEach { (kind, name) ->
            val on = kind == selected
            Box(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(on, role = Role.Tab) { select(kind) }.drawBehind {
                if (on) drawRect(accent, Offset(0f, size.height - 2.dp.toPx()), Size(size.width, 2.dp.toPx()))
            }.padding(horizontal = 4.dp), contentAlignment = Alignment.Center) {
                Text(name, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center,
                    color = if (on) colors.onSurface else colors.onSurfaceVariant)
            }
        }
    }
}

/** The curve a graph shows while it loads: the design's own, on its plot from 18 down to 134 dp. */
private val loadingCurve = listOf(99.2f, 83f, 94.6f, 64.4f, 80.6f, 48.2f, 76f, 62.1f, 87.6f, 69f, 79.5f)

/** The graph alone, in whatever height it is given: 156 dp in the design, and no less than 84. */
@Composable
private fun Graph(graph: UsageGraph, picked: Int?, loading: Boolean, modifier: Modifier, pick: (Int) -> Unit) {
    val measurer = rememberTextMeasurer()
    val small = LocalTextStyle.current.copy(fontSize = 11.sp, lineHeight = 13.sp, letterSpacing = 0.sp, color = colors.onSurfaceVariant)
    val figure = small.copy(fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurface)
    val message = LocalTextStyle.current.copy(fontSize = 13.sp, lineHeight = 20.sp, letterSpacing = .2.sp, color = colors.onSurfaceVariant)
    val ink = colors.onSurface
    val muted = colors.onSurfaceVariant
    val hairline = colors.outlineVariant
    val ground = colors.surface
    val density = LocalDensity.current
    val ticks = remember(graph, small) { graph.ticks.map { it to measurer.measure(it.text, small, softWrap = false) } }
    val labels = remember(graph, small) { graph.labels.map { it to measurer.measure(it.text, small, softWrap = false) } }
    val gutter = with(density) { maxOf(36f, (ticks.maxOfOrNull { it.second.size.width } ?: 0).toDp().value + 8f) }
    // A large font needs more room over the peak and under the axis.
    val head = remember(figure, density) { with(density) { maxOf(18f, measurer.measure("0", figure).firstBaseline.toDp().value + 7f) } }
    val foot = with(density) { maxOf(22f, (labels.maxOfOrNull { it.second.size.height } ?: 0).toDp().value + 9f) }
    fun Density.plot(size: Size) = GraphPlot(graph, size.width.toDp().value, gutter, size.height.toDp().value, head, foot)
    val live = !loading && graph.empty == null
    val spoken = picked?.let { "${graph.points[it].name}: ${graph.points[it].said}" }
        ?: listOf(graph.title, graph.summary, graph.empty.takeIf { !loading }.orEmpty()).filter { it.isNotEmpty() }.joinToString(". ")
    val currentPick by rememberUpdatedState(pick)
    val touch = if (!live) Modifier else Modifier
        .pointerInput(graph, gutter) { detectTapGestures { at -> plot(size.toSize()).nearest(at.x.toDp().value)?.let { currentPick(it) } } }
        .pointerInput(graph, gutter) {
            detectHorizontalDragGestures(onDragStart = { at -> plot(size.toSize()).nearest(at.x.toDp().value)?.let { currentPick(it) } }) { change, _ ->
                change.consume()
                plot(size.toSize()).nearest(change.position.x.toDp().value)?.let { currentPick(it) }
            }
        }
    val last = graph.points.lastIndex
    val slider = if (!live) Modifier.clearAndSetSemantics { if (!loading) contentDescription = spoken } else Modifier.semantics {
        contentDescription = OverviewCopy.graphStep(graph.slots == 24)
        stateDescription = spoken
        progressBarRangeInfo = ProgressBarRangeInfo((picked ?: last).toFloat(), 0f..maxOf(1, last).toFloat(), maxOf(0, last - 1))
        setProgress { to -> currentPick(to.roundToInt().coerceIn(0, last)); true }
    }
    Canvas(modifier.fillMaxWidth().between((head + 44 + foot).dp, (head + 116 + foot).dp).then(touch).then(slider)) {
        val plot = plot(size)
        fun line(y: Float) = drawLine(hairline, Offset(plot.left.dp.toPx(), y.dp.toPx()), Offset(plot.right.dp.toPx(), y.dp.toPx()), 1.dp.toPx())
        val grid = listOf(plot.top, plot.middle, plot.bottom)
        if (graph.ticks.isEmpty()) (if (loading) grid else listOf(plot.bottom)).forEach(::line)
        for ((tick, text) in ticks) {
            val y = plot.y(tick.value)
            line(y)
            drawText(text, topLeft = Offset((plot.left - 8).dp.toPx() - text.size.width, y.dp.toPx() - text.size.height / 2f))
        }
        axisLabels(plot, labels)
        when {
            loading -> {
                for (y in grid) drawRoundRect(ink.copy(alpha = .13f), Offset((plot.left - 30).dp.toPx(), (y - 4).dp.toPx()),
                    Size(22.dp.toPx(), 8.dp.toPx()), CornerRadius(4.dp.toPx()))
                val step = (plot.right - plot.left) / (loadingCurve.size - 1)
                val tall = (plot.bottom - plot.top) / (134f - 18f)
                area(plot, loadingCurve.mapIndexed { i, y -> plot.left + step * i to plot.top + (y - 18f) * tall }, ink.copy(alpha = .2f),
                    ink.copy(alpha = .12f), ink.copy(alpha = .01f), closeAt = plot.bottom)
            }
            graph.empty != null -> {
                val text = measurer.measure(graph.empty, message)
                drawText(text, topLeft = Offset(((plot.left + plot.right) / 2).dp.toPx() - text.size.width / 2f, plot.middle.dp.toPx() - text.size.height / 2f))
            }
            graph.kind == GraphKind.Cost -> bars(graph, plot, picked)
            else -> lines(graph, plot, picked, ground, muted)
        }
        if (live && picked == null && graph.mark != null) {
            val text = measurer.measure(graph.markText, figure, softWrap = false)
            val value = graph.points[graph.mark].value ?: return@Canvas
            val x = (plot.x(graph.mark).dp.toPx() - text.size.width / 2f).coerceIn(plot.left.dp.toPx(), maxOf(plot.left.dp.toPx(), size.width - text.size.width))
            drawText(text, topLeft = Offset(x, plot.figureTop(value, text.size.height.toDp().value, text.firstBaseline.toDp().value).dp.toPx()))
        }
    }
}

/** The words under the axis. The first and the last always show; one between them that would touch another does not. */
private fun DrawScope.axisLabels(plot: GraphPlot, labels: List<Pair<UsageGraph.Label, TextLayoutResult>>) {
    val drawn = ArrayList<ClosedFloatingPointRange<Float>>()
    val order = if (labels.size < 3) labels else listOf(labels.first(), labels.last()) + labels.subList(1, labels.lastIndex)
    for ((label, text) in order) {
        val x = when (label.side) {
            UsageGraph.Side.Start -> plot.left.dp.toPx()
            UsageGraph.Side.End -> plot.right.dp.toPx() - text.size.width
            UsageGraph.Side.Middle -> plot.x(label.slot).dp.toPx() - text.size.width / 2f
        }
        val span = (x - 3.dp.toPx())..(x + text.size.width + 3.dp.toPx())
        if (drawn.any { it.start < span.endInclusive && span.start < it.endInclusive }) continue
        drawn += span
        // In a large font, no higher than just under the axis.
        drawText(text, topLeft = Offset(x, maxOf((plot.bottom + 18).dp.toPx() - text.firstBaseline, (plot.bottom + 4).dp.toPx())))
    }
}

private fun DrawScope.bars(graph: UsageGraph, plot: GraphPlot, picked: Int?) {
    graph.points.forEachIndexed { i, point ->
        val value = point.value ?: return@forEachIndexed
        if (value <= 0.0) return@forEachIndexed
        // A day that cost anything at all shows.
        val top = minOf(plot.y(value), plot.bottom - 1f)
        val x = plot.x(i) - plot.barWidth / 2
        val round = CornerRadius(minOf(3f, plot.bottom - top, plot.barWidth / 2).dp.toPx())
        val bar = Path().apply {
            addRoundRect(RoundRect(Rect(x.dp.toPx(), top.dp.toPx(), (x + plot.barWidth).dp.toPx(), plot.bottom.dp.toPx()), round, round))
        }
        drawPath(bar, orange.copy(alpha = if (picked != null && picked != i) .35f else 1f))
    }
}

private fun DrawScope.lines(graph: UsageGraph, plot: GraphPlot, picked: Int?, ground: Color, muted: Color) {
    val rate = graph.kind == GraphKind.Success
    // The rate hangs from 100%, so its wash deepens as it drops. The tokens stand on zero.
    val (above, below) = if (rate) .12f to .42f else .38f to .03f
    var run = ArrayList<Pair<Float, Float>>()
    fun flush() {
        area(plot, run, orange, orange.copy(alpha = above), orange.copy(alpha = below), closeAt = if (rate) plot.top else plot.bottom)
        if (run.size == 1) drawCircle(orange, 1.5.dp.toPx(), run[0].let { Offset(it.first.dp.toPx(), it.second.dp.toPx()) })
        run = ArrayList()
    }
    graph.points.forEachIndexed { i, point -> if (point.value == null) flush() else run.add(plot.x(i) to plot.y(point.value)) }
    flush()
    fun dot(i: Int, radius: Float, halo: Float) {
        val at = graph.points[i].value?.let { Offset(plot.x(i).dp.toPx(), plot.y(it).dp.toPx()) } ?: return
        drawCircle(ground, halo.dp.toPx(), at)
        drawCircle(orange, radius.dp.toPx(), at)
    }
    if (picked != null) drawLine(muted, Offset(plot.x(picked).dp.toPx(), plot.top.dp.toPx()), Offset(plot.x(picked).dp.toPx(), plot.bottom.dp.toPx()), 1.dp.toPx())
    if (graph.dots) graph.points.indices.forEach { dot(it, 2.5f, 4f) }
    dot(graph.points.lastIndex, 4f, 6f)
    if (picked != null) dot(picked, 5f, 7f)
}

/** One smooth stretch of a line, with its wash down, or up, to [closeAt]. */
private fun DrawScope.area(plot: GraphPlot, points: List<Pair<Float, Float>>, stroke: Color, above: Color, below: Color, closeAt: Float) {
    if (points.size < 2) return
    fun p(v: Float) = v.dp.toPx()
    val line = Path().apply {
        moveTo(p(points[0].first), p(points[0].second))
        for (c in monotoneCurve(points).withIndex()) {
            val end = points[c.index + 1]
            cubicTo(p(c.value[0]), p(c.value[1]), p(c.value[2]), p(c.value[3]), p(end.first), p(end.second))
        }
    }
    val wash = Path().apply {
        addPath(line)
        lineTo(p(points.last().first), p(closeAt))
        lineTo(p(points.first().first), p(closeAt))
        close()
    }
    drawPath(wash, Brush.verticalGradient(listOf(above, below), p(plot.top), p(plot.bottom)))
    drawPath(line, stroke, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
}

/** A light that passes over a card while it loads, every 1.7 s. Nothing moves with animations off. */
@Composable
internal fun Modifier.sheen(loading: Boolean, strength: Float): Modifier {
    if (!loading || !ValueAnimator.areAnimatorsEnabled()) return this
    val pass by rememberInfiniteTransition(label = "sheen").animateFloat(-1f, 1f, infiniteRepeatable(keyframes {
        durationMillis = 1_700
        -1f at 0 using EaseInOut
        1f at 1_190
    }), label = "sheen")
    val light = remember(strength) {
        val clear = Color.White.copy(alpha = 0f)
        cssAngleBrush(100f, listOf(clear, clear, Color.White.copy(alpha = strength), clear, clear))
    }
    return clip(shape).drawWithContent {
        drawContent()
        translate(left = size.width * pass) { drawRect(light) }
    }
}
