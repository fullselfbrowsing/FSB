package com.fullselfbrowsing.phone.indicator

import com.fullselfbrowsing.phone.indicator.VoicePillShape.Zone
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VoicePillShapeTest {
    private val phone = PillGeometry.area(384f, 832f, 0f, 24f, 0f, 24f)
    private val widest = VoicePillShape.widest(phone)
    private val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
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

    // ---- "Listen to everyone" (issue 250) ----

    @Test
    fun listenToEveryoneLiesInTheRoomThePillGains() {
        val h = VoicePillShape.height(fit(120f)) + VoicePillShape.EVERYONE_H
        // At the top the pill grows down, and at the bottom up: the second tap of two stays on what was there.
        fun zone(y: Float, top: Boolean, ready: Boolean = true) = VoicePillShape.zone(y, h, VoicePillShape.EVERYONE_H, top, ready)
        for (y in listOf(1f, 29f, 57f)) assertEquals(Zone.REST, zone(y, top = true))
        for (y in listOf(58f, 82f, 105f)) assertEquals(Zone.EVERYONE, zone(y, top = true))
        for (y in listOf(1f, 24f, 47f)) assertEquals(Zone.EVERYONE, zone(y, top = false))
        for (y in listOf(48f, 77f, 105f)) assertEquals(Zone.REST, zone(y, top = false))
        for (top in listOf(true, false)) for (y in listOf(0f, 29f, 58f)) assertEquals(Zone.REST, VoicePillShape.zone(y, 58f, 0f, top, ready = true))
        assertEquals("it stops nothing either", Zone.NOT_YET, zone(24f, top = false, ready = false))
        assertTrue("not before the pill has grown", VoicePillShape.EVERYONE_MS >= 520L)
    }

    @Test
    fun aPressOnStopStaysOneWhileThePillGrowsUnderIt() {
        // At the bottom the pill grows upward: the finger comes down 20 dp into what was there, with 14 dp of the row above.
        val down = VoicePillShape.zone(14f + 20f, 58f + 14f, 14f, top = false, ready = false)
        assertEquals(Zone.REST, down)
        // What the painter asks as the finger comes up is that zone, not the place: by then the row is 38 dp high.
        val painter = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/indicator/VoicePillPainter.kt").readText()
        assertEquals("asked once, in grab()", 1, Regex("VoicePillShape\\.zone\\(").findAll(painter).count())
        assertTrue(painter.substringAfter("fun grab(").substringBefore("\n    }").contains("VoicePillShape.zone("))
        assertTrue(painter.contains("VoicePillShape.zone(y - box.top, high(now), row.value(now), position.top, ready = open && now >= rowFrom)"))
        assertTrue(painter.contains("private fun high(now: Long) = shapeH.value(now) + row.value(now)"))
        val stops = Regex("VoicePillShape\\.stops\\(")
        assertEquals("nor is Stop's place asked again, while the pill widens", stops.findAll(painter).count(), stops.findAll(painter.substringAfter("fun grab(").substringBefore("\n    }")).count())
        assertTrue(painter.contains("stop = VoicePillShape.stops(x - box.left, shapeW.value(now), open)"))
        val tap = painter.substringAfter("private fun tap(").substringBefore("\n    }")
        assertTrue("the row's right end is not Stop", tap.indexOf("d.zone != VoicePillShape.Zone.REST") in 0 until tap.indexOf("if (d.stop && open) return Tap.STOP"))
        assertTrue("a pill that changes its height moves the row", painter.contains("if (row.target == 0f || h != shapeH.target) rowFrom = now + VoicePillShape.EVERYONE_MS"))
    }

    /** The step of a task got shorter while a finger was on its way to Stop: 300 dp wide, and soon 177. */
    @Test
    fun aPillThatGetsSmallerTakesTouchesWhereItWasForAMoment() {
        val room = PillRoom()
        assertFalse(room.holds(0L))
        assertEquals(177f to 58f, room.width(177f, 0L) to room.height(58f, 0L))
        room.keep(300f, 106f, 1_000L)
        assertEquals(300f to 106f, room.width(177f, 1_300L) to room.height(58f, 1_300L))
        assertEquals("one that grows meanwhile has all of its own", 320f, room.width(320f, 1_300L))
        // It gets smaller still before it is there: what was first is drawn last.
        room.keep(200f, 58f, 1_300L)
        assertEquals(300f to 106f, room.width(100f, 1_600L) to room.height(58f, 1_600L))
        val end = 1_300L + VoicePillShape.EVERYONE_MS
        assertEquals(end, room.until)
        assertEquals("and gives it back", 100f to 58f, room.width(100f, end) to room.height(58f, end))
        room.keep(150f, 58f, end)
        assertEquals("nothing is left of the first", 150f, room.width(100f, end + 1))
    }

    /** Off a phone no text has a width, so the painter cannot run here, and its lines are checked instead. */
    @Test
    fun thePillTakesTouchesWhereItIsDrawnAndAMomentWhereItWas() {
        val painter = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/indicator/VoicePillPainter.kt").readText()
        fun of(from: String) = painter.substringAfter(from).substringBefore("\n    }")
        val rest = of("private fun room(now: Long)")
        assertTrue(of("private fun resting(now: Long)").contains("val at = room(now)"))
        assertTrue(rest.contains("kept.width(shapeW.target, now)"))
        assertTrue(rest.contains("kept.height(shapeH.target + row.target, now)"))
        assertTrue("and gives the room back", of("fun step(").contains("if (!leaving) report(resting(now))"))
        assertTrue("also when nothing moves", of("fun nextAt(").contains("if (kept.holds(now)) minOf(kept.until, next ?: kept.until) else next"))
        val style = of("private fun style(")
        val smaller = "if (stopAlpha.target > 0f && (w < shapeW.target || h + more < shapeH.target + row.target)) kept.keep(shapeW.value(now), high(now), now)"
        assertTrue("as it is drawn before it gets smaller", style.indexOf(smaller) in 0 until style.indexOf("go(shapeW, w,"))
        assertTrue("beside it only Stop's old place counts", of("fun grab(").contains(
            "if (kept.holds(now) && beside && !VoicePillShape.stops(x - was.left, was.width, open)) VoicePillShape.Zone.NOT_YET"))
        assertTrue("a longer answer is not drawn over the row", of("private fun drawText(").contains("canvas.clipRect(0f, 0f, px(right) + px(1f), px(bottom))"))
        assertTrue(painter.contains("drawText(canvas, shown.face, now, right, h - more)"))
    }

    @Test
    fun thePillIsAsWideAsListenToEveryoneNeeds() {
        assertEquals("a wider pill stays as it is", 252f, VoicePillShape.widthWith(100f, 252f, 352f), 0f)
        assertEquals(152f + 6f + 26f, VoicePillShape.widthWith(152f, 143f, 352f), 0f)
        assertEquals("never past the screen", 352f, VoicePillShape.widthWith(900f, 143f, 352f), 0f)
        assertTrue("as large as a finger", VoicePillShape.EVERYONE_H >= 48f)
    }
}
