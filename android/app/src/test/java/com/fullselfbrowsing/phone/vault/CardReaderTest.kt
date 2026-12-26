package com.fullselfbrowsing.phone.vault

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.YearMonth
import kotlin.math.cos
import kotlin.math.sin

/** Phase 11, step 9: what the card scanner makes of a frame's text, and when it believes it. */
class CardReaderTest {
    private val today = YearMonth.of(2026, 12)

    /** A line at x, y with 40 px letters, 24 px apart, turned by [tilt] degrees around the card's corner. */
    private fun line(text: String, x: Float, y: Float, tilt: Double = 0.0): SeenLine {
        val turn = Math.toRadians(tilt)
        fun at(px: Float, py: Float) = Spot((px * cos(turn) - py * sin(turn)).toFloat() + 900f, (px * sin(turn) + py * cos(turn)).toFloat() + 900f)
        var from = x
        return SeenLine(text.split(' ').map { word ->
            val to = from + word.length * 24f
            SeenWord(word, listOf(at(from, y), at(to, y), at(to, y + 40f), at(from, y + 40f))).also { from = to + 24f }
        })
    }

    private fun card(tilt: Double = 0.0, number: String = "4242 4242 4242 4242", expiry: String = "VALID THRU 08/29", name: String = "ALEX MORGAN") =
        listOf(line("credit", 640f, 60f, tilt), line(number, 60f, 300f, tilt), line(expiry, 300f, 370f, tilt), line(name, 60f, 460f, tilt))

    private fun read(lines: List<SeenLine>) = CardReader.read(lines, today).mapValues { it.value.value }

    private val whole = mapOf(CardPart.Number to "4242424242424242", CardPart.Expiry to "08/29", CardPart.Name to "Alex Morgan")

    @Test fun aCardIsReadWhateverItsAngle() {
        for (tilt in listOf(0.0, 4.0, -7.0, 20.0, 90.0, -90.0, 180.0)) assertEquals("$tilt degrees", whole, read(card(tilt)))
        // The reader's lines come in any order.
        assertEquals(whole, read(card().reversed()))
    }

    @Test fun aNumberSplitAtItsGapsOrStackedInFoursIsStillOne() {
        val split = listOf(line("4242 4242", 60f, 300f), line("4242 4242", 560f, 306f), line("08/29", 400f, 370f), line("ALEX MORGAN", 60f, 460f))
        assertEquals(whole, read(split))
        val stacked = listOf(line("4242", 60f, 200f), line("4242", 60f, 260f), line("4242", 62f, 320f), line("4242", 58f, 380f), line("ALEX MORGAN", 60f, 460f))
        assertEquals("4242424242424242", read(stacked)[CardPart.Number])
        assertEquals("Alex Morgan", read(stacked)[CardPart.Name])
        // Fours far apart are not one number.
        val apart = listOf(line("4242", 60f, 0f), line("4242", 60f, 400f), line("4242", 60f, 800f), line("4242", 60f, 1200f))
        assertNull(read(apart)[CardPart.Number])
    }

    @Test fun lettersThatLookLikeDigitsAreDigitsInANumber() {
        assertEquals("4000000000000002", read(card(number = "4OO0 0000 OO00 0002"))[CardPart.Number])
        assertEquals("378282246310005", read(card(number = "3782 B22463 1OO05"))[CardPart.Number])
        assertEquals("08/29", read(card(expiry = "O8/29"))[CardPart.Expiry])
        // Only in a word that is mostly digits already.
        assertNull(read(card(number = "OOOO IIII SSSS BBBB"))[CardPart.Number])
    }

    @Test fun aNumberMustPassItsChecksumAndHaveALengthItsBrandUses() {
        assertNull(read(card(number = "4242 4242 4242 4243"))[CardPart.Number])
        // 14 digits that pass the checksum, but no Visa has 14.
        val short = "4242424242424".let { start -> (0..9).map { start + it }.first(VaultModel::luhnValid) }
        assertEquals(14, short.length)
        assertNull(read(card(number = short))[CardPart.Number])
        for (number in listOf("5555 5555 5555 4444", "3782 822463 10005", "6011 1111 1111 1117", "3056 930902 5904", "3530 1113 3330 0000", "6200 0000 0000 0005")) {
            assertEquals(number.replace(" ", ""), read(card(number = number))[CardPart.Number])
        }
        // A phone number on the back is not a card number, checksum or not.
        val phone = "18005550123".let { start -> (0..99).map { "$start%02d".format(it) }.first(VaultModel::luhnValid) }
        assertNull(read(card(number = phone))[CardPart.Number])
        // More digits in the row than the number's are left out, the security code's too.
        val beside = CardReader.read(listOf(line("4242 4242 4242 4242 123", 60f, 300f)), today)
        assertEquals("4242424242424242", beside.getValue(CardPart.Number).value)
        assertEquals(60f + 900f, beside.getValue(CardPart.Number).corners[0].x, .1f)
        assertEquals(60f + 19 * 24f + 900f, beside.getValue(CardPart.Number).corners[1].x, .1f)
    }

    @Test fun theExpiryIsTheLatestMonthThatHasNotPassed() {
        assertEquals("08/29", read(card(expiry = "FROM 08/24 THRU 08/29"))[CardPart.Expiry])
        assertEquals("08/29", read(card(expiry = "08/2029"))[CardPart.Expiry])
        assertEquals("08/29", read(card(expiry = "08-29"))[CardPart.Expiry])
        assertEquals("12/26", read(card(expiry = "12/26"))[CardPart.Expiry])
        for (not in listOf("11/26", "13/29", "00/29", "08/24", "12/08/29", "08/29/11", "08/47", "MEMBER SINCE 14")) {
            assertNull(not, read(card(expiry = not))[CardPart.Expiry])
        }
        // Its frame is around the date, not the words before it.
        val place = CardReader.read(card(), today).getValue(CardPart.Expiry).corners
        assertEquals(300f + 11 * 24f + 900f, place[0].x, .1f)
    }

    @Test fun theNameIsAPersonsLineUnderTheNumber() {
        assertEquals("J. R. O’Neil-Smith", read(card(name = "J. R. O’NEIL-SMITH"))[CardPart.Name])
        assertEquals("Zoë Çelik", read(card(name = "ZOË ÇELIK"))[CardPart.Name])
        assertEquals("Ada de Vries", read(card(name = "ADA DE VRIES"))[CardPart.Name]?.replace("De", "de"))
        assertEquals("Alex Morgan", read(card(expiry = "GOOD THRU", name = "ALEX MORGAN 08/29"))[CardPart.Name])
        for (not in listOf("PLATINUM DEBIT", "VISA", "VALID THRU", "AUTHORIZED SIGNATURE", "TARJETA DE CRÉDITO", "MORGAN", "issued by the bank", "A B")) {
            assertNull(not, read(card(name = not))[CardPart.Name])
        }
        // A line above the number is the bank's, and without a number no line is taken for a name.
        assertNull(read(listOf(line("NORTH HARBOR", 60f, 60f), line("4242 4242 4242 4242", 60f, 300f)))[CardPart.Name])
        assertNull(read(listOf(line("ALEX MORGAN", 60f, 460f)))[CardPart.Name])
        // The person comes before the company printed under them.
        assertEquals("Alex Morgan", read(card() + line("ACME WIDGETS LLC", 60f, 520f))[CardPart.Name])
    }

    @Test fun nothingInAFrameIsNothing() {
        assertTrue(CardReader.read(emptyList(), today).isEmpty())
        assertTrue(CardReader.read(listOf(SeenLine(emptyList())), today).isEmpty())
        assertTrue(read(listOf(line("Notes for Tuesday", 0f, 0f), line("call 555 0123", 0f, 60f))).isEmpty())
    }

    @Test fun aPartCountsOnlyWhenTwoFramesAgree() {
        val scan = CardScan(0L)
        scan.add(CardReader.read(card(), today), 100L)
        for (part in CardPart.entries) assertNull(scan.value(part))
        assertEquals(ScanHint.Steady, scan.hint(100L))
        // A misread that also passes the checksum does not count with it.
        scan.add(CardReader.read(card(number = "4000 0000 0000 0002", expiry = "08/28", name = "ALEX MORGAIN"), today), 200L)
        for (part in CardPart.entries) assertNull(scan.value(part))
        assertNull(scan.answer(200L))
        scan.add(CardReader.read(card(), today), 300L)
        assertEquals(whole, CardPart.entries.associateWith { scan.value(it) })
        assertEquals(ScannedCard("4242424242424242", "08", "2029", "Alex Morgan"), scan.answer(300L))
        assertEquals(ScanHint.Done, scan.hint(300L))
        // What was agreed stays.
        repeat(3) { scan.add(CardReader.read(card(number = "4000 0000 0000 0002"), today), 400L) }
        assertEquals("4242424242424242", scan.value(CardPart.Number))
    }

    @Test fun theRestIsWaitedForAndThenLeftEmpty() {
        val noName = CardScan(0L)
        repeat(2) { noName.add(CardReader.read(card(name = ""), today), 1_000L) }
        assertNull(noName.answer(2_999L))
        assertEquals(ScanHint.Steady, noName.hint(2_999L))
        assertEquals(ScannedCard("4242424242424242", "08", "2029", ""), noName.answer(3_000L))
        val numberOnly = CardScan(0L)
        repeat(2) { numberOnly.add(CardReader.read(listOf(line("4242 4242 4242 4242", 60f, 300f)), today), 1_000L) }
        assertNull(numberOnly.answer(5_999L))
        assertEquals(ScannedCard("4242424242424242", "", "", ""), numberOnly.answer(6_000L))
        // Without a number there is never an answer.
        val dateOnly = CardScan(0L)
        repeat(2) { dateOnly.add(CardReader.read(listOf(line("08/29", 60f, 300f)), today), 1_000L) }
        assertNull(dateOnly.answer(1_000_000L))
    }

    @Test fun theHintSaysToTryMoreLightOnlyAfterAWhile() {
        val scan = CardScan(1_000L)
        assertEquals(ScanHint.Looking, scan.hint(1_000L))
        assertEquals(ScanHint.Looking, scan.hint(8_999L))
        assertEquals(ScanHint.Hard, scan.hint(9_000L))
        // One look at the number starts the time again.
        scan.add(CardReader.read(card(), today), 9_500L)
        assertEquals(ScanHint.Steady, scan.hint(9_500L))
        assertEquals(ScanHint.Looking, scan.hint(11_000L))
        assertEquals(ScanHint.Hard, scan.hint(17_500L))
    }

    @Test fun aFramesPlaceIsTheSameOnTheScreen() {
        // A 1080 x 1920 frame, of which the view shows the middle.
        val middle = FrameWindow(100, 160, 980, 1760)
        assertEquals(Spot(0f, 0f), middle.inView(Spot(100f, 160f)))
        assertEquals(Spot(1f, 1f), middle.inView(Spot(980f, 1760f)))
        assertEquals(Spot(.5f, .5f), middle.inView(Spot(540f, 960f)))
        // An empty crop does not divide by nothing.
        assertFalse(FrameWindow(0, 0, 0, 0).inView(Spot(1f, 1f)).x.isNaN())
    }
}
