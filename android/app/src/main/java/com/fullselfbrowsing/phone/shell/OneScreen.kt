package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.*
import kotlin.math.roundToInt

/**
 * The height each part gets in [space]: its [full] one while there is room for that, and otherwise every part gives up
 * the same share of what it can, down to its [least].
 */
internal fun shareHeight(least: List<Int>, full: List<Int>, space: Int): List<Int> {
    val low = least.sum()
    val high = full.sum()
    return when {
        space >= high -> full
        space <= low -> least
        else -> least.zip(full) { from, to -> from + ((to - from).toLong() * (space - low) / (high - low)).toInt() }
    }
}

/**
 * The size, 1 or less, to draw a page at so that it fits in [space], or null when it does not at [smallest] either.
 * [least] is the least height it takes when laid out that wide. A page drawn smaller is laid out wider, so its words
 * wrap less, and it is never taller for that.
 */
internal fun fitSize(space: Int, width: Int, smallest: Float, least: (width: Int) -> Int): Float? {
    fun tall(size: Float) = least((width / size).toInt())
    val tallest = tall(1f)
    if (tallest <= space) return 1f
    var fits = maxOf(space.toFloat() / tallest, smallest)
    val wrapped = tall(fits)
    var over = minOf(space.toFloat() / wrapped, 1f)
    if (over < smallest) return null
    // As large as this if the words wrap no more here than they did at the size that is sure to fit.
    if (tall(over) <= wrapped) return over
    repeat(5) {
        val size = (fits + over) / 2
        if (tall(size) * size <= space) fits = size else over = size
    }
    return fits
}

/** The space over, between and under the parts of a [Squeeze], each from its least height to the design's. None if not given. */
internal data class Spacing(val top: ClosedRange<Dp> = 0.dp..0.dp, val gap: ClosedRange<Dp> = 0.dp..0.dp, val bottom: ClosedRange<Dp> = top)

/** Where one part of a [Squeeze] goes in its row. */
internal data class Place(val part: Int, val x: Int, val width: Int)

/** The rows of a [Squeeze] of some width, from its parts. */
internal typealias Rows = Density.(parts: List<IntrinsicMeasurable>, width: Int) -> List<List<Place>>

private val oneToARow: Rows = { parts, width -> List(parts.size) { listOf(Place(it, 0, width)) } }

/**
 * One row that fills [width], its parts [gap] apart and as wide as each other. One whose longest word, of [words], needs
 * more takes it while the others can spare it.
 */
internal fun abreast(words: List<Int>, width: Int, gap: Int): List<Place> {
    val room = width - gap * (words.size - 1)
    val fit = words.sum() <= room
    var even = room / words.size
    if (fit) repeat(words.size) {
        val (long, short) = words.partition { it > even }
        even = (room - long.sum()) / short.size
    }
    var x = 0
    return words.mapIndexed { i, word ->
        // What rounding leaves goes to the last.
        val wide = if (i == words.lastIndex) width - x else if (fit) maxOf(word, even) else even
        Place(i, x, wide).also { x += wide + gap }
    }
}

/** Parts [asks] wide and [gap] apart, on as many rows of [width] as that takes. */
internal fun wrapped(asks: List<Int>, width: Int, gap: Int): List<List<Place>> {
    val rows = mutableListOf(mutableListOf<Place>())
    var x = 0
    asks.forEachIndexed { i, ask ->
        val wide = minOf(ask, width)
        if (x > 0 && x + wide > width) {
            rows += mutableListOf<Place>()
            x = 0
        }
        rows.last() += Place(i, x, wide)
        x += wide + gap
    }
    return rows
}

/**
 * A column that fits the height it is given. Its [spacing] and its parts go from the design's heights down to their least
 * ones, and all give up the same share. Room to spare goes to the part marked [grows]. A part that has one height only,
 * as words do, keeps it. [rows] puts more than one part side by side, as high as the highest of them.
 *
 * It asks its parts how high they would be before it measures them, so a part has to give the height it then takes. A Row
 * with weights can be a pixel off, and a FlowRow takes a chip to be as narrow as its longest word. [rows] does for both.
 */
@Composable
internal fun Squeeze(spacing: Spacing, modifier: Modifier = Modifier, rows: Rows = oneToARow, content: @Composable () -> Unit) =
    Layout(content, modifier, remember(spacing, rows) { SqueezePolicy(spacing, rows) })

/** Its least and full heights are its smallest and largest intrinsic ones, so one [Squeeze] can be a part of another. */
private class SqueezePolicy(private val spacing: Spacing, private val rows: Rows) : MeasurePolicy {
    /** From top to bottom: an edge, a row, a gap, a row, and so on to the other edge. */
    private inline fun Density.heights(rows: List<List<Place>>, end: (ClosedRange<Dp>) -> Dp, part: (Place) -> Int): List<Int> = buildList {
        rows.forEachIndexed { i, row ->
            add(end(if (i == 0) spacing.top else spacing.gap).roundToPx())
            add(row.maxOf(part))
        }
        add(end(spacing.bottom).roundToPx())
    }

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int) =
        heights(rows(measurables, width), { it.start }) { measurables[it.part].minIntrinsicHeight(it.width) }.sum()

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int) =
        heights(rows(measurables, width), { it.endInclusive }) { measurables[it.part].maxIntrinsicHeight(it.width) }.sum()

    override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult {
        val places = rows(measurables, constraints.maxWidth)
        val least = heights(places, { it.start }) { measurables[it.part].minIntrinsicHeight(it.width) }
        val full = heights(places, { it.endInclusive }) { measurables[it.part].maxIntrinsicHeight(it.width) }
        val heights = shareHeight(least, full, constraints.maxHeight)
        val spare = if (constraints.hasBoundedHeight) (constraints.maxHeight - heights.sum()).coerceIn(0, growth.roundToPx()) else 0
        val placed = ArrayList<Triple<Placeable, Int, Int>>(measurables.size)
        var y = 0
        places.forEachIndexed { i, row ->
            y += heights[2 * i]
            val top = y
            val (low, high, now) = Triple(least[2 * i + 1], full[2 * i + 1], heights[2 * i + 1])
            for (place in row) {
                val part = measurables[place.part]
                val from = part.minIntrinsicHeight(place.width)
                val to = part.maxIntrinsicHeight(place.width)
                val more = if (part.layoutId == Grows) spare else 0
                // No limit on one that keeps its height: a figure that sizes itself to its box would shrink in one a pixel short.
                val it = part.measure(if (from == to && more == 0) Constraints(maxWidth = place.width, minHeight = now) else {
                    val height = (if (high == low) to else from + (to - from) * (now - low) / (high - low)) + more
                    Constraints(maxWidth = place.width, minHeight = height, maxHeight = height)
                })
                placed += Triple(it, place.x, top)
                y = maxOf(y, top + it.height)
            }
        }
        return layout(constraints.maxWidth, constraints.constrainHeight(y + heights.last())) {
            for ((part, x, top) in placed) part.placeRelative(x, top)
        }
    }
}

private object Grows

/** The most a part that [grows] gets over the design's height. */
private val growth = 84.dp

/** Takes the room the rest of a [Squeeze] leaves. */
internal fun Modifier.grows() = layoutId(Grows)

/** A part of a [Squeeze] that is [full] high, and down to [least] where there is less room. */
internal fun Modifier.between(least: Dp, full: Dp) = this then Between(least, full)

private data class Between(val least: Dp, val full: Dp) : LayoutModifier {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val height = if (constraints.hasBoundedHeight) constraints.maxHeight else full.roundToPx()
        val it = measurable.measure(constraints.copy(minHeight = height, maxHeight = height))
        return layout(it.width, height) { it.place(0, 0) }
    }

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) = least.roundToPx()

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) = full.roundToPx()
}

/** A part of a [Squeeze] that has [blank] height it can do without, half of it above what it shows and half below. */
internal fun Modifier.trim(blank: Dp) = this then Trim(blank)

private data class Trim(val blank: Dp) : LayoutModifier {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val whole = measurable.measure(constraints.copy(minHeight = 0, maxHeight = Constraints.Infinity))
        val height = constraints.constrainHeight(whole.height)
        return layout(whole.width, height) { whole.place(0, (height - whole.height) / 2) }
    }

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) =
        (measurable.minIntrinsicHeight(width) - blank.roundToPx()).coerceAtLeast(0)

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) = measurable.maxIntrinsicHeight(width)
}

/**
 * A tab that shows whole on any phone, and so does not scroll. The [header] stays as it is on every other tab. Under it,
 * the graph takes the room a tall phone leaves. On a short one the spacing and the graph give way first, and then all of
 * the [parts] are drawn smaller together. Only a screen too small to read that on, such as half of a split one, scrolls:
 * at full size, so that nothing, Kill above all, is out of reach. [place] is where that one is scrolled to.
 */
@Composable
internal fun OneScreen(place: ScrollState, header: @Composable () -> Unit, parts: @Composable () -> Unit) {
    // Text the person set larger can be drawn smaller, down to half, and still be read.
    val smallest = (.6f / LocalDensity.current.fontScale).coerceIn(.5f, .6f)
    Layout({
        Box { header() }
        Squeeze(pageSpacing, content = parts)
    }, Modifier.fillMaxSize().verticalScroll(place), remember(smallest) { OneScreenPolicy(smallest) })
}

private val pageSpacing = Spacing(top = 6.dp..14.dp, gap = 8.dp..14.dp, bottom = 10.dp..24.dp)

private class OneScreenPolicy(private val smallest: Float) : MeasurePolicy {
    override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult {
        val (header, parts) = measurables
        val edge = 24.dp.roundToPx()
        // A window can have next to no width for a moment, as it opens or folds. The parts always have some to share.
        val width = (constraints.maxWidth - 2 * edge).coerceAtLeast(160.dp.roundToPx())
        val top = header.measure(Constraints(maxWidth = width))
        val from = edge + top.height
        // Inside a scrolling column the least height is the height in view.
        val view = constraints.minHeight
        val size = fitSize(view - from, width, smallest) { parts.minIntrinsicHeight(it) }
        val body = parts.measure(if (size == null) Constraints(maxWidth = width)
            else Constraints(maxWidth = (width / size).toInt(), maxHeight = ((view - from) / size).roundToInt()))
        return layout(constraints.maxWidth, if (size == null) from + body.height else view) {
            top.placeRelative(edge, edge)
            // From the left in every language: drawn at its size, it is as wide as the page.
            if (size == null || size == 1f) body.place(edge, from)
            else body.placeWithLayer(edge, from) {
                scaleX = size
                scaleY = size
                transformOrigin = TransformOrigin(0f, 0f)
            }
        }
    }
}
