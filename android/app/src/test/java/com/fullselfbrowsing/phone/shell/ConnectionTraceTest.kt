package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.math.BigDecimal

/**
 * Holds the connection card's trace to the owner's design (D-16, D-11, D-38): every dot of the static frame against the
 * `M x y h0` dot paths of `Settings.html`, `SettingsReconnecting.html` and `SettingsDisconnected.html` and their Light
 * twins, the masks' values against the check values 13-RESEARCH.md read off the PNG, and the live rule that turns
 * answers into beats at the design's speed.
 */
class ConnectionTraceTest {
    private val html = "design/fsb/settings/html"

    /** A dot path of the trace: only `M x y h0` moves, then its stroke, stroke width and opacity. */
    private val dotPath =
        Regex("""<path d="((?:M[0-9.]+ [0-9.]+h0)+)" stroke="(#[0-9a-f]{6})" stroke-width="([0-9.]+)" stroke-opacity="([0-9.]+)"""")
    private val dot = Regex("""M([0-9.]+) ([0-9.]+)h0""")

    private class Layer(val stroke: String, val width: Float, val opacity: Float, val dots: List<Pair<Float, Float>>)

    private val layerAlphas = listOf(
        TraceModel.MAIN_D to TraceModel.MAIN_ALPHA,
        TraceModel.MID_D to TraceModel.MID_ALPHA,
        TraceModel.FAINT_D to TraceModel.FAINT_ALPHA,
    )

    private fun page(name: String): String = repoFile("$html/$name").readText()

    private fun layers(name: String): List<Layer> = dotPath.findAll(page(name)).map { m ->
        val dots = dot.findAll(m.groupValues[1]).map { it.groupValues[1].toFloat() to it.groupValues[2].toFloat() }.toList()
        Layer(m.groupValues[2], m.groupValues[3].toFloat(), m.groupValues[4].toFloat(), dots)
    }.toList()

    /** The model's static frame over the design's 92 columns, as (x, y) sets keyed by the layer's stroke width. */
    private fun model(state: TraceState): Map<Float, Set<Pair<Float, Float>>> {
        val main = mutableSetOf<Pair<Float, Float>>()
        val mid = mutableSetOf<Pair<Float, Float>>()
        val faint = mutableSetOf<Pair<Float, Float>>()
        val n = TraceModel.columns(TraceModel.DESIGN_WIDTH)
        assertEquals(92, n)
        for (c in 0 until n) {
            val column = TraceModel.still(c, state) ?: continue
            val x = TraceModel.x(c)
            column.main.forEach { main += x to it }
            column.mid.forEach { mid += x to it }
            column.faint.forEach { faint += x to it }
        }
        return mapOf(TraceModel.MAIN_D to main, TraceModel.MID_D to mid, TraceModel.FAINT_D to faint)
    }

    /** The page's dot layers are the model's frame, held twice (a base and a head copy), with the given totals. */
    private fun sameFrame(name: String, state: TraceState, main: Int, mid: Int, faint: Int) {
        val found = layers(name)
        val expected = model(state)
        assertEquals(main, expected.getValue(TraceModel.MAIN_D).size)
        assertEquals(mid, expected.getValue(TraceModel.MID_D).size)
        assertEquals(faint, expected.getValue(TraceModel.FAINT_D).size)
        for ((width, alpha) in layerAlphas) {
            val copies = found.filter { it.width == width }
            val want = expected.getValue(width)
            if (want.isEmpty()) {
                assertTrue("$name draws no layer of width $width", copies.isEmpty())
                continue
            }
            assertEquals("$name holds the $width layer twice, base and head", 2, copies.size)
            assertNotEquals("$name's two copies are in two colours", copies[0].stroke, copies[1].stroke)
            for (copy in copies) {
                assertEquals("$name's $width layer opacity", alpha, copy.opacity, 0f)
                assertEquals("$name's $width layer repeats no dot", copy.dots.size, copy.dots.toSet().size)
                assertEquals("$name's $width layer is the model's", want, copy.dots.toSet())
            }
        }
        assertTrue("$name has only the three layer widths", found.all { layer -> layerAlphas.any { it.first == layer.width } })
        val everyDot = dot.findAll(page(name)).count()
        assertEquals("every h0 dot in $name is in a trace layer", 2 * (main + mid + faint), everyDot)
    }

    private fun dotsByLayer(name: String): Map<Float, List<Set<Pair<Float, Float>>>> =
        layers(name).groupBy({ it.width }, { it.dots.toSet() })

    @Test fun theBoundFrameIsTheDesigns() {
        sameFrame("Settings.html", TraceState.Bound, main = 150, mid = 12, faint = 146)
        assertEquals(616, dot.findAll(page("Settings.html")).count())
    }

    @Test fun theReconnectingFrameIsTheDesigns() {
        sameFrame("SettingsReconnecting.html", TraceState.Reconnecting, main = 96, mid = 6, faint = 168)
    }

    @Test fun theDisconnectedFrameIsTheBaseline() {
        sameFrame("SettingsDisconnected.html", TraceState.Disconnected, main = 92, mid = 0, faint = 184)
        for (c in 0 until 92) assertSame(TraceModel.BASELINE_COLUMN, TraceModel.still(c, TraceState.Disconnected))
    }

    @Test fun theLightPagesUseTheSameDots() {
        for (name in listOf("Settings", "SettingsReconnecting", "SettingsDisconnected", "SettingsUsb")) {
            val dark = dotsByLayer("$name.html")
            val light = dotsByLayer("${name}Light.html")
            assertTrue("$name.html has a trace", dark.isNotEmpty())
            assertEquals("${name}Light.html draws the same dots", dark, light)
        }
        // The USB page's card draws the Wi-Fi page's trace.
        assertEquals(dotsByLayer("Settings.html"), dotsByLayer("SettingsUsb.html"))
    }

    @Test fun theMasksMatchTheCheckValues() {
        val pen = TraceModel.STATIC_MASK
        fun o(c: Int) = TraceModel.offset(TraceModel.x(c), pen)
        assertEquals(320.75f, o(74), 1e-4f)
        assertEquals(.994f, TraceModel.trail(o(74)), .001f)
        assertEquals(.961f, TraceModel.head(o(74)), .001f)
        for (c in 75..80) assertEquals("column $c is erased", 0f, TraceModel.trail(o(c)), 0f)
        assertEquals(.262f, TraceModel.trail(o(81)), .001f)
        assertEquals(0f, TraceModel.head(o(81)), 0f)
        assertEquals(0f, TraceModel.side(1.75f, 322f), 0f)
        assertEquals(1f, TraceModel.side(161f, 322f), 0f)
        assertEquals(.5f, TraceModel.side(12f, 322f), 1e-6f)
        assertEquals(.5f, TraceModel.side(310f, 322f), 1e-6f)
        assertEquals(0f, TraceModel.side(320.25f, 322f), 0f)
        // The stops, as the design's CSS writes them.
        val w = TraceModel.DESIGN_WIDTH
        val lines = page("Settings.html").lines()
        val side = "linear-gradient(90deg, transparent ${css(TraceModel.SIDE_CLEAR)}px, #000 ${css(TraceModel.SIDE_FULL)}px, " +
            "#000 ${css(w - TraceModel.SIDE_FULL)}px, transparent ${css(w - TraceModel.SIDE_CLEAR)}px)"
        assertTrue(lines[51].contains("mask-image: $side"))
        val trail = "linear-gradient(90deg, transparent ${css(TraceModel.TRAIL_CLEAR)}px, " +
            "rgba(0,0,0,${css(TraceModel.TRAIL_FIRST)}) ${css(TraceModel.TRAIL_FIRST_AT)}px, " +
            "rgba(0,0,0,${css(TraceModel.TRAIL_MID)}) ${percent(TraceModel.TRAIL_MID_AT)}%, " +
            "rgba(0,0,0,${css(TraceModel.TRAIL_LATE)}) ${percent(TraceModel.TRAIL_LATE_AT)}%, #000 100%)"
        assertTrue(lines[53].contains("mask-image: $trail"))
        val head = "linear-gradient(90deg, transparent ${percent(TraceModel.HEAD_CLEAR_AT)}%, " +
            "rgba(0,0,0,${css(TraceModel.HEAD_NEAR)}) ${percent(TraceModel.HEAD_NEAR_AT)}%, #000 100%)"
        assertTrue(lines[56].contains("mask-image: $head"))
        for (line in listOf(lines[53], lines[56])) {
            assertTrue(line.contains("mask-size: ${css(w)}px 100%"))
            assertTrue(line.contains("mask-position: ${css(TraceModel.STATIC_MASK)}px 0"))
        }
        assertEquals(TraceModel.STATIC_MASK, TraceModel.stillPenX(92), 0f)
    }

    @Test fun theGridIsTheDesigns() {
        val line = page("Settings.html").lines()[52]
        val first = TraceModel.FIRST_Y - TraceModel.FIRST_X
        assertTrue(line.contains("<pattern id=\"grid1\" width=\"${css(TraceModel.PITCH)}\" height=\"${css(TraceModel.PITCH)}\" y=\"${css(first)}\""))
        assertTrue(line.contains("<circle cx=\"${css(TraceModel.FIRST_X)}\" cy=\"${css(TraceModel.FIRST_X)}\" r=\"${css(TraceModel.GRID_R)}\""))
        assertTrue(line.contains("<rect y=\"${css(first)}\" width=\"${css(TraceModel.DESIGN_WIDTH)}\" height=\"${css(TraceModel.ROWS * TraceModel.PITCH)}\""))
        assertTrue(line.contains("<stop offset=\"0\" stop-color=\"#fff\" stop-opacity=\"${css(TraceModel.GRID_EDGE).removePrefix("0")}\"/>"))
        assertTrue(line.contains("<stop offset=\"${css(TraceModel.GRID_FULL_FROM).removePrefix("0")}\" stop-color=\"#fff\"/>"))
        assertTrue(line.contains("<stop offset=\"${css(TraceModel.GRID_FULL_TO).removePrefix("0")}\" stop-color=\"#fff\"/>"))
        assertEquals(90f, TraceModel.y(TraceModel.ROWS - 1), 0f)
        assertEquals(TraceModel.BASELINE, TraceModel.y(15), 0f)
        assertEquals(.2f, TraceModel.gridFade(0f), 1e-6f)
        assertEquals(1f, TraceModel.gridFade(33.6f), 1e-5f)
        assertEquals(1f, TraceModel.gridFade(48f), 0f)
        assertEquals(1f, TraceModel.gridFade(62.4f), 1e-5f)
        assertEquals(.2f, TraceModel.gridFade(96f), 1e-6f)
        assertEquals(2300, TraceModel.columns(TraceModel.DESIGN_WIDTH) * TraceModel.ROWS)
    }

    @Test fun aBeatStartsTheStepAfterItsAnswerAndLastsSixteenColumns() {
        val n = 92
        val answeredAt = (1000 * SettingsMotion.TRACE_STEP_MS).toLong() + 1
        assertEquals(1000L, TraceModel.step(answeredAt))
        val start = TraceModel.beatStart(answeredAt)
        assertEquals(1001L, start)
        val now = start + 15
        fun columnWrittenAt(step: Long) = Math.floorMod(step, n.toLong()).toInt()
        for (k in 0..15) {
            val c = columnWrittenAt(start + k)
            assertEquals(start + k, TraceModel.written(c, now, n))
            assertSame("offset $k", TraceModel.BOUND_BEAT[k], TraceModel.live(c, now, n, TraceState.Bound, listOf(start)))
        }
        assertSame(TraceModel.BASELINE_COLUMN, TraceModel.live(columnWrittenAt(start - 1), now, n, TraceState.Bound, listOf(start)))
        // One step on, the pen writes the column after the beat: the baseline.
        val after = columnWrittenAt(start + 16)
        assertEquals(start + 16, TraceModel.written(after, start + 16, n))
        assertSame(TraceModel.BASELINE_COLUMN, TraceModel.live(after, start + 16, n, TraceState.Bound, listOf(start)))
        // The answer's own step still shows nothing: the beat is not drawn before it.
        assertSame(TraceModel.BASELINE_COLUMN, TraceModel.live(columnWrittenAt(start), start - 1, n, TraceState.Bound, listOf(start)))
        // A newer beat over an older one's tail wins.
        val newer = start + 8
        assertSame(TraceModel.BOUND_BEAT[1], TraceModel.live(columnWrittenAt(newer + 1), now, n, TraceState.Bound, listOf(start, newer)))
        // A sweep later the pen has written over the beat.
        assertSame(TraceModel.BASELINE_COLUMN, TraceModel.live(columnWrittenAt(start + 3), start + 3 + n, n, TraceState.Bound, listOf(start)))
    }

    @Test fun reconnectingBeatsWeaklyEveryTwoSecondsWithoutAnAnswer() {
        val n = 92
        val beat = 46L * 300 + TraceModel.STATIC_BEATS[0]
        val now = beat + 4
        fun at(step: Long) = Math.floorMod(step, n.toLong()).toInt()
        for (k in 0..4) assertSame(TraceModel.WEAK_BEAT[k], TraceModel.live(at(beat + k), now, n, TraceState.Reconnecting, emptyList()))
        assertSame(TraceModel.BASELINE_COLUMN, TraceModel.live(at(beat - 1), now, n, TraceState.Reconnecting, emptyList()))
        assertSame(TraceModel.WEAK_BEAT[0], TraceModel.live(at(beat - TraceModel.GAP), now, n, TraceState.Reconnecting, emptyList()))
        for (c in 0 until n) assertSame(TraceModel.BASELINE_COLUMN, TraceModel.live(c, now, n, TraceState.Disconnected, listOf(beat)))
    }

    @Test fun stillDrawsNothing() {
        val beats = listOf(1001L, 1047L)
        for (n in listOf(92, 95)) for (s in listOf(0L, 1016L, 99_999L)) for (c in 0 until n) {
            assertNull(TraceModel.live(c, s, n, TraceState.Still, beats))
        }
        for (c in 0 until 92) assertNull(TraceModel.still(c, TraceState.Still))
    }

    @Test fun thePenIsTheDesignsSpeed() {
        assertEquals(92L, TraceModel.step(4000) - TraceModel.step(0))
        for (t in listOf(1L, 43L, 44L, 999L, 123_456_789L, 9_876_543_210L)) assertEquals(92L, TraceModel.step(t + 4000) - TraceModel.step(t))
        assertEquals(10.5f, TraceModel.penX(92L + 3, 92), 0f)
        assertEquals(0f, TraceModel.penX(92L * 7, 92), 0f)
        // The floating step is the whole-number one: floor(t x 92 / 4000), at every millisecond tried.
        for (t in 0L..200_000L) assertEquals(Math.floorDiv(t * 92, 4000L), TraceModel.step(t))
        for (k in 0L..100_000L) {
            val t = k * 1_000_003L
            assertEquals(Math.floorDiv(t * 92, 4000L), TraceModel.step(t))
        }
        val text = page("Settings.html")
        assertTrue(text.contains("@keyframes pen{from{-webkit-mask-position:0 0;mask-position:0 0}to{-webkit-mask-position:322px 0;mask-position:322px 0}}"))
        assertTrue(text.contains("animation: pen 4s steps(92)"))
        assertEquals(4000.0 / 92, SettingsMotion.TRACE_STEP_MS, 0.0)
        // Other widths keep the speed: a 2 s ping is GAP columns whatever the box.
        assertEquals(TraceModel.GAP.toLong(), TraceModel.step(2000 + 1) - TraceModel.step(1))
        assertEquals(95, TraceModel.columns(334f))
        assertEquals(TraceModel.STATIC_MASK * 332.5f / 322f, TraceModel.stillPenX(95), 1e-4f)
    }

    @Test fun theTraceRedrawsWithoutRecomposing() {
        val source = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionTrace.kt").readText()
        for (needle in listOf("drawWithCache", "withFrameMillis", "mutableLongStateOf", "SystemClock.elapsedRealtime()",
                "clearAndSetSemantics {}")) {
            assertTrue("ConnectionTrace.kt holds $needle", source.contains(needle))
        }
        val lines = source.lines()
        val effects = lines.withIndex().filter { it.value.trim().startsWith("LaunchedEffect(") }
        assertEquals("one frame loop", 1, effects.size)
        // The loop's first line leaves it at once when calm (D-11) or Still (D-38): no frame is asked for.
        val guard = lines[effects.single().index + 1]
        assertTrue(guard, guard.contains("calm") && guard.contains("TraceState.Still") && guard.contains("return@LaunchedEffect"))
        // The step is written only when it changes, and read in composition nowhere but the draw lambda (Pitfall 9).
        val composable = source.substringAfter("internal fun ConnectionTrace(")
        assertTrue(composable.contains("if (now != step.longValue) step.longValue = now"))
        assertEquals(3, Regex("""step\.longValue""").findAll(composable).count())
        assertTrue(composable.substringAfter(".drawBehind {").substringBefore("},").contains("step.longValue"))
        // The grid's cache never reads the step, so a step does not draw its 2300 dots again.
        val cache = composable.substringAfter(".drawWithCache {").substringBefore(".drawBehind {")
        assertTrue(cache.contains("gridImage("))
        assertFalse(cache.contains("step"))
        // Left to right in every language (UD-19).
        assertFalse(source.contains("LayoutDirection.Rtl"))
    }

    @Test fun theColoursFollowTheState() {
        for (palette in listOf(SettingsPalette.Dark, SettingsPalette.Light)) {
            assertEquals(palette.traceBoundBase to palette.traceBoundHead, traceInk(TraceState.Bound, palette))
            assertEquals(palette.traceWaitingBase to palette.traceWaitingHead, traceInk(TraceState.Reconnecting, palette))
            assertEquals(palette.traceLostBase to palette.traceLostHead, traceInk(TraceState.Disconnected, palette))
            assertNull(traceInk(TraceState.Still, palette))
        }
    }

    private fun css(value: Float): String = BigDecimal(value.toString()).stripTrailingZeros().toPlainString()

    private fun percent(value: Float): String = BigDecimal(value.toString()).movePointRight(2).stripTrailingZeros().toPlainString()

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
