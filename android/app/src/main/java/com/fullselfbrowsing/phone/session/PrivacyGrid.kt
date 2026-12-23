package com.fullselfbrowsing.phone.session

import com.fullselfbrowsing.phone.indicator.CssMotion
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * Where the privacy screen's pixels go on a screen of [width] by [height], in any one unit. The owner's design is one
 * screen, 25 pixels across and 55 down, with the letter from row 9. Every other screen keeps the 25 across and the
 * letter as far down, for its height, as the design's. A screen too short for that, as a phone on its side is, takes
 * smaller pixels until the whole letter fits over the tab, and more of them across with the letter in the middle.
 */
internal class PrivacyGrid(width: Float, height: Float) {
    /** From one pixel to the next. */
    val pitch: Float = minOf(width / PrivacyPixels.COLUMNS, height / ROWS_AT_LEAST)

    /** Always an odd number, so one column is the middle of the screen. */
    val columns: Int = ceil(width / pitch - SLACK).toInt().coerceAtLeast(PrivacyPixels.COLUMNS).let { if (it % 2 == 0) it + 1 else it }
    val rows: Int = ceil(height / pitch - SLACK).toInt()

    /** A pixel's side, and how far into its place it starts: the design's 12.76 and 1.3 of 15.36. */
    val side: Float = pitch * SIDE
    private val inset = pitch * GAP
    private val start = (width - columns * pitch) / 2

    /** How many columns and rows right and down of the design's the letter is. */
    val right: Int = (columns - PrivacyPixels.COLUMNS) / 2
    val down: Int = ((rows - LETTER_ROWS) * LETTER_AT).roundToInt() - LETTER_ROW

    /** The left or top edge of the pixel in [column] or [row]. */
    fun x(column: Int): Float = start + column * pitch + inset
    fun y(row: Int): Float = row * pitch + inset

    /** The middle of the letter, which the light behind it is centred on. */
    val letterX: Float = width / 2
    val letterY: Float = (LETTER_ROW + down + LETTER_ROWS / 2f) * pitch

    /** The pixel a point is in. */
    fun columnAt(x: Float): Int = floor((x - start) / pitch).toInt()
    fun rowAt(y: Float): Int = floor(y / pitch).toInt()

    /** The top left corners, x and y in turn, of [cells] moved by [right] and [down]: those on this screen. */
    fun place(cells: String, right: Int, down: Int): FloatArray {
        val found = ArrayList<Float>(cells.length)
        PrivacyPixels.each(cells) { column, row -> add(found, column + right, row + down) }
        return found.toFloatArray()
    }

    /** The same for pixels of the ground, which go on in every direction: the design's screen, again and again. */
    fun spread(cells: String): FloatArray {
        val lit = Array(PrivacyPixels.COLUMNS) { BooleanArray(PrivacyPixels.ROWS) }
        PrivacyPixels.each(cells) { column, row -> lit[column][row] = true }
        val found = ArrayList<Float>(cells.length)
        for (row in 0 until rows) for (column in 0 until columns) {
            val from = Math.floorMod(column - right, PrivacyPixels.COLUMNS)
            if (lit[from][Math.floorMod(row - down, PrivacyPixels.ROWS)]) add(found, column, row)
        }
        return found.toFloatArray()
    }

    private fun add(to: ArrayList<Float>, column: Int, row: Int) {
        if (column !in 0 until columns || row !in 0 until rows) return
        to.add(x(column))
        to.add(y(row))
    }

    companion object {
        /** Rows a screen has at least: the letter's 25, room over it, and room for the tab under it. */
        const val ROWS_AT_LEAST = 37
        const val LETTER_ROWS = 25
        const val LETTER_ROW = 9

        /** The letter's place: this much of the rows it leaves free are over it. */
        const val LETTER_AT = .3f
        private const val SIDE = 12.76f / 15.36f
        private const val GAP = 1.3f / 15.36f

        /** A screen a hair wider than whole pixels needs no further column. */
        private const val SLACK = .001f
    }
}

/**
 * The privacy screen's animations at any time, read from [PrivacyPixels.frames] as CSS reads its keyframes: evenly from
 * one stop to the next, or in steps that hold until the next. Times are in milliseconds from when the cover went up.
 */
internal class PrivacyMotion(private val move: PrivacyPixels.Move) {
    private val steps = move.frames in PrivacyPixels.steps
    private val stops = PrivacyPixels.frames.getValue(move.frames).map { it.split(' ') }
    private val at = FloatArray(stops.size) { stops[it][0].toFloat() / 100f }
    private val amount = FloatArray(stops.size) { stops[it][1].toFloat() }
    private val fill = IntArray(stops.size) { stops[it].getOrNull(2)?.let { hex -> (0xff000000 or hex.toLong(16)).toInt() } ?: 0 }

    /** The opacity it sets at [ms]. */
    fun amount(ms: Long): Float = read(ms) { from, to, part -> CssMotion.lerp(amount[from], amount[to], part) }

    /** The fill it sets at [ms], or 0 when it sets none. */
    fun fill(ms: Long): Int = read(ms) { from, to, part -> if (fill[from] == 0) 0 else CssMotion.mix(fill[from], fill[to], part) }

    private inline fun <T> read(ms: Long, mix: (Int, Int, Float) -> T): T {
        val now = Math.floorMod(ms + move.aheadMs, move.periodMs.toLong()).toFloat() / move.periodMs
        var next = 1
        while (next < at.size - 1 && now >= at[next]) next += 1
        val from = next - 1
        val part = if (steps) 0f else ((now - at[from]) / (at[next] - at[from])).coerceIn(0f, 1f)
        return mix(from, next, part)
    }
}

/** One group's look at a time: its colour with everything that dims it taken in. */
internal class PrivacyGroup(private val of: PrivacyPixels.Group) {
    /** `fk`, `fkb` and `fb` set the opacity and the fill; `ft`, `fg` and `fw` set the fill's own opacity. */
    private val opacity = of.moves.firstOrNull { !strengthOf(it) }?.let(::PrivacyMotion)
    private val strength = of.moves.firstOrNull(::strengthOf)?.let(::PrivacyMotion)

    fun color(ms: Long): Int {
        val fill = opacity?.fill(ms)?.takeIf { it != 0 } ?: of.fill
        val shown = opacity?.amount(ms) ?: if (of.shown) 1f else 0f
        return CssMotion.fade(fill, of.within * shown * (strength?.amount(ms) ?: of.strength))
    }

    /** With animations removed nothing moves, and each group is as it is written: a still F, and no specks. */
    val still: Int = CssMotion.fade(of.fill, if (of.shown) of.within * of.strength else 0f)

    private fun strengthOf(move: PrivacyPixels.Move) = move.frames in PrivacyPixels.steps
}
