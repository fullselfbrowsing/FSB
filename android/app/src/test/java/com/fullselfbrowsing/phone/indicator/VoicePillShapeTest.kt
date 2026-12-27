package com.fullselfbrowsing.phone.indicator

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VoicePillShapeTest {
    private val phone = PillGeometry.area(384f, 832f, 0f, 24f, 0f, 24f)
    private val widest = VoicePillShape.widest(phone)
    private val answer = VoicePillShape.widestAnswer(384f, 832f, phone)

    private fun fit(textW: Float, linesAt: ((Float) -> Int)? = null, head: Float = 95f) =
        VoicePillShape.fit(head, textW, widest, answer, linesAt)

    @Test
    fun oneLineIsTheDesignsPill() {
        val fit = fit(120f)
        assertEquals(1, fit.lines)
        assertEquals(58f, VoicePillShape.height(fit), 0f)
        assertEquals(152f, VoicePillShape.width(fit, open = false), 0f)
        // Stop takes 48 dp more, and the line keeps its room.
        assertEquals(200f, VoicePillShape.width(fit, open = true), 0f)
    }

    @Test
    fun aShortLineIsAsWideAsTheRowAboveIt() {
        val head = VoicePillShape.head(mic = true, timeW = 25.2f, tick = true)
        assertEquals(12f + 27f + 24f + 18f + 8f + 26f + 20f + 14f, head, 0f)
        assertEquals(head, VoicePillShape.width(fit(20f, head = head), open = false), 0f)
        assertEquals(12f + 27f + 24f + 14f, VoicePillShape.head(mic = false, timeW = 0f, tick = false), 0f)
    }

    @Test
    fun aLongLineIsCutAtTheDesignsWidthAndAnAnswerIsNot() {
        assertEquals(252f, VoicePillShape.width(fit(900f), open = false), 0f)
        assertEquals(1, fit(900f).lines)
        var asked = 0f
        val answer = fit(700f, { asked = it; 3 })
        // 80% of the screen, less what keeps the Stop button on it.
        assertEquals(352f - 48f - 26f, asked, .01f)
        assertEquals(3, answer.lines)
        assertEquals(36f + 5f + 3 * 17f, VoicePillShape.height(answer), 0f)
        assertEquals(VoicePillShape.MOST_LINES, fit(9000f, { 40 }).lines)
        // One that fits a line is the pill of every other line.
        assertEquals(fit(100f), fit(100f, { error("not laid out") }))
    }

    @Test
    fun theOpenPillStaysOnANarrowScreen() {
        val narrow = PillGeometry.area(280f, 600f, 0f, 0f, 0f, 0f)
        for (widest in listOf(VoicePillShape.widest(narrow), VoicePillShape.widestAnswer(280f, 600f, narrow))) {
            val fit = VoicePillShape.fit(95f, 900f, VoicePillShape.widest(narrow), widest, { 2 })
            assertTrue(VoicePillShape.width(fit, open = true) <= narrow.width)
        }
    }

    @Test
    fun onlyTheEndOfAnOpenPillStops() {
        assertFalse(VoicePillShape.stops(190f, 200f, open = false))
        assertTrue(VoicePillShape.stops(190f, 200f, open = true))
        assertTrue(VoicePillShape.stops(200f - 7f - 44f, 200f, open = true))
        assertFalse(VoicePillShape.stops(100f, 200f, open = true))
    }

    @Test
    fun theTimeCountsMinutesOn() {
        assertEquals("0:00", VoicePillShape.time(-5))
        assertEquals("0:09", VoicePillShape.time(9_999))
        assertEquals("12:05", VoicePillShape.time(725_000))
    }
}
