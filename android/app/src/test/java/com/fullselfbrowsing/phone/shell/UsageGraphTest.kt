package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.record.UsagePoint
import com.fullselfbrowsing.phone.record.UsageRange
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** Phase 11: what the Overview's graphs say about the numbers, against the figures the owner's design was drawn with. */
class UsageGraphTest {
    private val today: LocalDate = LocalDate.of(2026, 12, 21)
    private val tokens = longArrayOf(0, 12_523, 18_667, 10_007, 3_141, 0, 6_105, 4_559, 14_538, 22_665, 17_556, 27_725, 19_536, 5_762,
        2_719, 15_985, 24_875, 38_862, 29_099, 13_833, 7_837, 3_467, 18_060, 26_556, 31_437, 21_618, 24_796, 9_301, 11_082, 20_311)

    private fun days(count: Int, point: (Int) -> UsagePoint) = (0 until count).map(point)

    private fun month(ok: (Int) -> Long = { 25 }) = days(30) { i ->
        val calls = if (tokens[i] == 0L) 0L else 25L
        UsagePoint(today.minusDays(29L - i).atStartOfDay(), tokens[i], tokens[i] * 5.9e-6, calls, minOf(calls, ok(i)))
    }

    private fun graph(kind: GraphKind, range: UsageRange, points: List<UsagePoint>, hour24: Boolean = false) =
        UsageGraph.of(kind, range, points, today, hour24)

    private fun UsageGraph.words() = labels.map { it.text }
    private fun UsageGraph.scale() = ticks.map { it.text }

    @Test
    fun aMonthOfTokensReadsAsTheDesignDrawsIt() {
        val graph = graph(GraphKind.Tokens, UsageRange.Month, month())
        assertEquals("Tokens per day", graph.title)
        assertEquals("Average 15,421", graph.summary)
        assertEquals(listOf("0", "20K", "40K"), graph.scale())
        assertEquals(listOf("22 Nov", "1 Dec", "11 Dec", "Today"), graph.words())
        assertEquals(17, graph.mark)
        assertEquals("39K", graph.markText)
        assertEquals("Wed, 16 Dec", graph.points[24].name)
        assertEquals("31,437 tokens", graph.points[24].said)
        // The design's own places, on its 304 dp plot.
        val plot = GraphPlot(graph, 304f, 36f)
        assertEquals(36f, plot.x(0), .05f)
        assertEquals(189.6f, plot.x(17), .05f)
        assertEquals(298f, plot.x(29), .05f)
        assertEquals(21.3f, plot.y(38_862.0), .05f)
        assertEquals(134f, plot.y(0.0), 0f)
        assertEquals(17, plot.nearest(191f))
        assertEquals(29, plot.nearest(900f))
        assertEquals(0, plot.nearest(-5f))
    }

    @Test
    fun aGraphFillsTheHeightItIsGiven() {
        // Quick task 261221-i94: shorter where the page is, and taller on a tall phone, with the words under it as they were.
        val graph = graph(GraphKind.Tokens, UsageRange.Month, month())
        val design = GraphPlot(graph, 304f, 36f)
        for (height in listOf(84f, 120f, 156f, 240f)) {
            val plot = GraphPlot(graph, 304f, 36f, height)
            assertEquals(18f, plot.top, 0f)
            assertEquals(height - 22f, plot.bottom, 0f)
            assertEquals(plot.bottom, plot.y(0.0), 0f)
            assertEquals(plot.middle, plot.y(20_000.0), .01f)
            assertEquals(plot.top, plot.y(40_000.0), .01f)
            for (day in 0..29) assertEquals(design.x(day), plot.x(day), 0f)
        }
        // A large font takes its room, over the peak and under the axis, from the graph between them.
        val large = GraphPlot(graph, 304f, 36f, 156f, head = 28f, foot = 35f)
        assertEquals(listOf(28f, 121f), listOf(large.top, large.bottom))
    }

    @Test
    fun theFigureOnTheGraphStaysOutOfTheWordsUnderIt() {
        // Quick task 261221-i94. A figure is 13 dp high and stands 10.5 down in that.
        fun rate(lowest: Int) = graph(GraphKind.Success, UsageRange.Month,
            days(30) { i -> UsagePoint(today.minusDays(29L - i).atStartOfDay(), 100, 0.0, 100, if (i == 11) lowest.toLong() else 100) })
        // In the design it is under the dip. On a short graph the axis is too near one for that, so it goes over the line.
        assertEquals(GraphPlot(rate(92), 304f, 36f).y(92.0) + 5f, GraphPlot(rate(92), 304f, 36f).figureTop(92.0, 13f, 10.5f), 0f)
        assertEquals(0f, GraphPlot(rate(92), 304f, 36f, 84f).figureTop(92.0, 13f, 10.5f), 0f)
        for (lowest in 0..99) for (height in 84..240 step 3) {
            val plot = GraphPlot(rate(lowest), 304f, 36f, height.toFloat())
            val top = plot.figureTop(lowest.toDouble(), 13f, 10.5f)
            assertTrue("$lowest $height", top >= 0f && top + 13f <= plot.bottom)
        }
        // Over a peak, wherever the peak is.
        val tokens = GraphPlot(graph(GraphKind.Tokens, UsageRange.Month, month()), 304f, 36f, 84f)
        assertEquals(tokens.y(30_000.0) - 18.5f, tokens.figureTop(30_000.0, 13f, 10.5f), .01f)
        assertEquals(0f, tokens.figureTop(40_000.0, 13f, 10.5f), 0f)
    }

    @Test
    fun aWeekNamesItsDaysAndDotsThem() {
        val graph = graph(GraphKind.Tokens, UsageRange.Week, month().takeLast(7))
        assertEquals(listOf("Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Today"), graph.words())
        assertEquals("Average 20,729", graph.summary)
        assertEquals(listOf("0", "20K", "40K"), graph.scale())
        assertTrue(graph.dots)
        val plot = GraphPlot(graph, 304f, 36f)
        assertEquals(45f, plot.x(0), .05f)
        assertEquals(284f, plot.x(6), .05f)
    }

    @Test
    fun todayHasTheWholeDayAheadOfIt() {
        val byHour = longArrayOf(0, 937, 0, 0, 0, 0, 0, 469, 1_719, 2_969, 1_250, 2_187, 625, 1_406, 3_437, 2_656, 1_875, 781)
        val points = byHour.mapIndexed { h, n -> UsagePoint(today.atTime(h, 0), n, n * 6e-6, if (n == 0L) 0 else 3, if (n == 0L) 0 else 3) }
        val graph = graph(GraphKind.Tokens, UsageRange.Today, points)
        assertEquals("Tokens per hour", graph.title)
        assertEquals("Most at 2 PM", graph.summary)
        assertEquals(listOf("0", "2K", "4K"), graph.scale())
        assertEquals(listOf("12 AM", "6 AM", "12 PM", "6 PM"), graph.words())
        assertEquals("3.4K", graph.markText)
        assertEquals(24, graph.slots)
        assertEquals(229.7f, GraphPlot(graph, 304f, 36f).x(17), .05f)
        // A phone on a 24-hour clock.
        val clock = graph(GraphKind.Cost, UsageRange.Today, points, hour24 = true)
        assertEquals(listOf("00:00", "06:00", "12:00", "18:00"), clock.words())
        assertEquals("Most at 14:00", clock.summary)
        assertEquals("Cost per hour", clock.title)
        val rate = graph(GraphKind.Success, UsageRange.Today, points)
        assertEquals("None failed", rate.summary)
        assertNull(rate.mark)
        assertEquals("No calls", rate.points[0].said)
        assertEquals("100.0%", rate.points[1].said)
    }

    @Test
    fun costIsBarsWithTheMoneyWrittenOut() {
        val graph = graph(GraphKind.Cost, UsageRange.Month, month())
        assertEquals(listOf("$0", "$0.10", "$0.20"), graph.scale())
        assertEquals("$0.23", graph.markText)
        assertEquals("Average $0.0910", graph.summary)
        assertEquals("$0.2293", graph.points[17].said)
        val plot = GraphPlot(graph, 304f, 36f)
        assertEquals(40.4f, plot.x(0), .05f)
        assertEquals(6f, plot.barWidth, .05f)
        // A week's bars stop at 24 dp.
        assertEquals(24f, GraphPlot(graph(GraphKind.Cost, UsageRange.Week, month().takeLast(7)), 304f, 36f).barWidth, 0f)
    }

    @Test
    fun aFractionOfACentStillHasAScale() {
        fun cost(most: Double) = graph(GraphKind.Cost, UsageRange.Week, days(7) { i ->
            UsagePoint(today.minusDays(6L - i).atStartOfDay(), 1, if (i == 3) most else 0.0, 1, 1) })
        assertEquals(listOf("$0", "$0.002", "$0.004"), cost(.0041).scale())
        assertEquals("$0.004", cost(.0041).markText)
        assertEquals(listOf("$0", "$5.00", "$10.00"), cost(9.0).scale())
        // Calls that could not be priced: a flat line of nothing, and no figure on it.
        assertEquals(listOf("$0", "$0.01", "$0.02"), cost(0.0).scale())
        assertNull(cost(0.0).mark)
        // The highest bar never touches the edge, and never leaves the plot.
        for (most in listOf(.0041, .0205, .1872, .2291, 1.0, 9.0, 123.4)) {
            val graph = cost(most)
            assertTrue("$most", GraphPlot(graph, 304f, 36f).y(most) in 18.5f..75f)
            assertTrue("$most", graph.ticks.last().value >= most * .84)
        }
    }

    @Test
    fun theSuccessRateHangsFromAHundredAndSkipsDaysWithoutCalls() {
        val graph = graph(GraphKind.Success, UsageRange.Month, month { i -> if (i == 11) 23 else if (i == 2) 24 else 25 })
        assertEquals("Success rate per day", graph.title)
        assertEquals("3 calls failed", graph.summary)
        assertEquals(listOf("90%", "95%", "100%"), graph.scale())
        assertEquals(11, graph.mark)
        assertEquals("92%", graph.markText)
        assertNull(graph.points[0].value)
        assertEquals("No calls", graph.points[0].said)
        assertEquals("92.0%", graph.points[11].said)
        // Lower days widen the scale rather than fall off it.
        assertEquals(listOf("80%", "90%", "100%"), graph(GraphKind.Success, UsageRange.Month, month { if (it == 3) 21 else 25 }).scale())
        assertEquals(listOf("50%", "75%", "100%"), graph(GraphKind.Success, UsageRange.Month, month { if (it == 3) 15 else 25 }).scale())
        assertEquals(listOf("0%", "50%", "100%"), graph(GraphKind.Success, UsageRange.Month, month { if (it == 3) 1 else 25 }).scale())
        // A failed call never rounds up to a hundred.
        val one = days(7) { UsagePoint(today.minusDays(6L - it).atStartOfDay(), 1, 0.0, 1_000, if (it == 2) 999 else 1_000) }
        assertEquals("99%", graph(GraphKind.Success, UsageRange.Week, one).markText)
        assertEquals("1 call failed", graph(GraphKind.Success, UsageRange.Week, one).summary)
    }

    @Test
    fun withNoCallsTheGraphSaysSo() {
        val quiet = days(8) { UsagePoint(today.atTime(it, 0), 0, 0.0, 0, 0) }
        for (kind in GraphKind.entries) {
            val graph = graph(kind, UsageRange.Today, quiet)
            assertEquals("No calls yet today", graph.empty)
            assertEquals("", graph.summary)
            assertEquals(emptyList<String>(), graph.scale())
            assertNull(graph.mark)
            // The axis keeps its hours, as the design draws it.
            assertEquals(4, graph.labels.size)
        }
        assertEquals("No calls in 7 days", graph(GraphKind.Cost, UsageRange.Week, quiet.take(7)).empty)
    }

    @Test
    fun largeCountsStayShort() {
        fun short(v: Double) = UsageGraph.short(GraphKind.Tokens, v)
        assertEquals(listOf("0", "937", "1K", "3.4K", "4K", "9.9K", "10K", "39K", "999K", "1M", "1.2M", "15M", "2.5B"),
            listOf(0.0, 937.0, 999.6, 3_437.0, 4_000.0, 9_949.0, 9_951.0, 38_862.0, 999_400.0, 999_600.0, 1_240_000.0, 15_000_000.0, 2_500_000_000.0).map(::short))
    }

    @Test
    fun aCurveNeverPassesItsPoints() {
        val points = listOf(36f to 134f, 45f to 97.7f, 54.1f to 79.9f, 63.1f to 105f, 72.1f to 124.9f, 81.2f to 134f, 90.2f to 116.3f)
        val curve = monotoneCurve(points)
        assertEquals(points.size - 1, curve.size)
        curve.forEachIndexed { i, c ->
            val low = minOf(points[i].second, points[i + 1].second) - .01f
            val high = maxOf(points[i].second, points[i + 1].second) + .01f
            assertTrue("$i", c[1] in low..high && c[3] in low..high)
        }
        // The design's own control points, from its first stretch.
        val design = monotoneCurve(listOf(45f to 57f, 84.8f to 42.8f, 124.7f to 71.3f))
        assertEquals(42.8f, design[0][3], .05f)
        assertEquals(emptyList<FloatArray>(), monotoneCurve(listOf(1f to 1f)))
    }
}
