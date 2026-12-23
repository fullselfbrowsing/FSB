package com.fullselfbrowsing.phone.session

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The privacy screen's pixels against the owner's page (quick task 261222-me6), read here on its own and not through the
 * script that wrote them, and what they show at every moment of the loop.
 */
class PrivacyPixelsTest {
    private val page = File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"),
        "design/fsb/locked/html/PrivacyScreen.html").readText()
    private val svg = page.substringAfter("<svg aria-hidden=\"true\" width=\"384\" height=\"832\"").substringBefore("</svg>")

    private class Drawn(val tag: String, val within: Float) {
        fun value(name: String): String? = Regex("[ <]$name=\"([^\"]*)\"").find(tag)?.groupValues?.get(1)
    }

    /** Every path of the page in its order, with the opacity of the group that holds it. */
    private val drawn: List<Drawn> = buildList {
        var within = 1f
        for (tag in Regex("<[^>]+>").findAll(svg.substringAfter(">")).map { it.value }) when {
            tag.startsWith("<g ") -> within = Regex("opacity=\"([^\"]+)\"").find(tag)!!.groupValues[1].toFloat()
            tag == "</g>" -> within = 1f
            tag.startsWith("<path") -> add(Drawn(tag, within))
        }
    }
    private val still = drawn.filter { it.value("class") == null }
    private val moving = drawn.filter { it.value("class") == "px" }

    private fun colour(fill: Int) = "#" + Integer.toHexString(fill and 0xffffff).padStart(6, '0')

    private fun cells(text: String): List<Pair<Int, Int>> = buildList { PrivacyPixels.each(text) { column, row -> add(column to row) } }

    /** Where the design's grid puts a pixel must be where the page draws it, to the page's one decimal. */
    private fun assertPlaces(path: String, text: String) {
        val grid = PrivacyGrid(384f, 832f)
        val places = Regex("M([\\d.]+) ([\\d.]+)h12\\.76v12\\.76h-12\\.76z").findAll(path).map { it.groupValues[1].toFloat() to it.groupValues[2].toFloat() }.toList()
        val mine = cells(text)
        assertEquals(places.size, mine.size)
        assertEquals("nothing but pixels", path.count { it == 'M' }, places.size)
        for ((at, cell) in places.zip(mine)) {
            assertTrue("$at is $cell", abs(grid.x(cell.first) - at.first) < .06f && abs(grid.y(cell.second) - at.second) < .06f)
        }
        assertEquals(12.76f, grid.side, .001f)
    }

    @Test
    fun everyPixelIsThePagesOwn() {
        assertEquals(3, still.size)
        assertEquals(still.size, PrivacyPixels.off.size)
        for ((theirs, mine) in still.zip(PrivacyPixels.off)) {
            assertEquals(theirs.value("fill"), colour(mine.fill))
            assertEquals(theirs.value("fill-opacity")!!.toFloat(), mine.strength)
            assertPlaces(theirs.value("d")!!, mine.cells)
        }
        assertEquals("the unlit grid is whole", PrivacyPixels.COLUMNS * PrivacyPixels.ROWS, PrivacyPixels.off.flatMap { cells(it.cells) }.distinct().size)
        assertEquals(150, moving.size)
        assertEquals(moving.size, PrivacyPixels.groups.size)
        for ((theirs, mine) in moving.zip(PrivacyPixels.groups)) {
            assertEquals(theirs.value("fill"), colour(mine.fill))
            assertEquals(theirs.value("fill-opacity")?.toFloat() ?: 1f, mine.strength)
            assertEquals(theirs.value("opacity") != "0", mine.shown)
            assertEquals(theirs.within, mine.within)
            assertPlaces(theirs.value("d")!!, mine.cells)
            val moves = theirs.value("style")!!.removePrefix("animation:").split(",").map { one ->
                val (name, period, way, ahead) = Regex("(\\w+) ([\\d.]+)s (linear|step-end) -([\\d.]+)s infinite").matchEntire(one)!!.destructured
                assertEquals(name, way == "step-end", name in PrivacyPixels.steps)
                Triple(name, (period.toDouble() * 1000).roundToInt(), (ahead.toDouble() * 1000).roundToInt())
            }
            assertEquals(moves, mine.moves.map { Triple(it.frames, it.periodMs, it.aheadMs) })
        }
    }

    @Test
    fun everyAnimationIsThePagesOwn() {
        val names = PrivacyPixels.groups.flatMap { group -> group.moves.map { it.frames } }.toSet()
        assertEquals(names, PrivacyPixels.frames.keys)
        for ((name, stops) in PrivacyPixels.frames) {
            val body = Regex("@keyframes $name\\{((?:[^{}]+\\{[^{}]*\\})+)\\}").find(page)!!.groupValues[1]
            val theirs = Regex("([^{}]+)\\{(?:fill-)?opacity:([^;}]+)(?:;fill:#([0-9a-f]{6}))?\\}").findAll(body).flatMap { stop ->
                val (at, amount, fill) = stop.destructured
                at.split(",").map { listOf(it.removeSuffix("%").toFloat(), amount.toFloat(), fill) }
            }.toList()
            assertEquals(name, theirs, stops.map { stop -> stop.split(" ").let { listOf(it[0].toFloat(), it[1].toFloat(), it.getOrElse(2) { "" }) } })
        }
    }

    /** The pixels at full strength belong to the letters; the rest are their edges, sparks, specks and the tap. */
    private val letters = PrivacyPixels.groups.filter { it.moves.size == 2 }.map { PrivacyGroup(it) to cells(it.cells) }

    private fun lit(ms: Long): Set<Pair<Int, Int>> = letters.filter { it.first.color(ms) ushr 24 > 0x80 }.flatMap { it.second }.toSet()

    /** A letter of the design: three strokes across and five down, each 5 pixels, from column 5 and row 9. */
    private fun letter(vararg strokes: String): Set<Pair<Int, Int>> = buildSet {
        for (row in 0 until 25) for (column in 0 until 15) if (strokes[row / 5][column / 5] == '#') add(5 + column to 9 + row)
    }

    @Test
    fun theLoopSpellsFsbAndHoldsEachLetter() {
        // The design's own words for it: each letter held 428 ms and each change 700 ms, 3.384 s in all.
        assertTrue(PrivacyPixels.groups.filter { group -> group.moves.any { it.frames.startsWith("f") && it.frames !in PrivacyPixels.steps } }
            .all { group -> group.moves.first { it.frames !in PrivacyPixels.steps }.periodMs == LOOP })
        val held = (0 until LOOP step 4).map { lit(it.toLong()) }.groupingBy { it }.eachCount().filter { it.value * 4 >= 400 }
        assertEquals("three letters and no more are held", 3, held.size)
        val (f, s, b) = listOf(0L, LOOP / 3L, 2L * LOOP / 3).map(::lit)
        assertEquals(setOf(f, s, b), held.keys)
        assertEquals(letter("###", "#..", "###", "#..", "#.."), f)
        assertEquals(letter("###", "#..", "###", "..#", "###"), s)
        assertEquals(letter("###", "#.#", "###", "#.#", "###"), b)
        assertEquals("the loop closes", f, lit(LOOP.toLong()))
    }

    @Test
    fun withAnimationsRemovedTheFStandsStill() {
        val shown = letters.filter { it.first.still ushr 24 > 0x80 }.flatMap { it.second }.toSet()
        assertEquals(lit(0), shown)
        // No speck and no spark is left standing.
        for (group in PrivacyPixels.groups) {
            val dark = group.moves.any { it.frames.startsWith("fg") || it.frames == "fb" }
            if (dark) assertEquals(0, PrivacyGroup(group).still ushr 24)
        }
        assertTrue(page.contains("@media (prefers-reduced-motion:reduce){.px{animation:none!important}}"))
    }

    @Test
    fun aPixelTurnsOnPaleAndSettlesToTheFill() {
        // fk1 turns on at the start: pale at its first full stop, and the plain fill 5.91% in.
        val on = PrivacyMotion(PrivacyPixels.Move("fk1", 100_000, 0))
        assertEquals(0f, on.amount(0))
        assertEquals(.5f, on.amount(739), .001f)
        assertEquals(1f, on.amount(1_478), .001f)
        assertEquals(0xffffd9ae.toInt(), on.fill(1_000))
        assertEquals(0xffff7a1a.toInt(), on.fill(6_000))
        assertEquals(1f, on.amount(33_333), .001f)
        assertEquals(0f, on.amount(35_106), .001f)
        assertEquals("round again", .5f, on.amount(100_739), .001f)
        // Steps hold until the next stop.
        val steps = PrivacyMotion(PrivacyPixels.Move("ft0", 1_000, 0))
        assertEquals(1f, steps.amount(299))
        assertEquals(.84f, steps.amount(301))
        assertEquals(.9f, steps.amount(999))
    }

    private companion object {
        const val LOOP = 3_384
    }
}
