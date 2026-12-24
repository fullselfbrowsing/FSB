package com.fullselfbrowsing.phone.vault

import java.text.Normalizer
import java.time.YearMonth
import java.util.EnumMap
import java.util.Locale
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

/** A point in a camera frame turned upright, in pixels. */
internal data class Spot(val x: Float, val y: Float)

/** One word the text reader found: its text, and its corners clockwise from its own top left. */
internal class SeenWord(val text: String, val corners: List<Spot>)

/** One line of words, in reading order. */
internal class SeenLine(val words: List<SeenWord>)

internal enum class CardPart { Number, Expiry, Name }

/** A part read in one frame, and where: the corners of the words it came from. */
internal class SeenPart(val value: String, val corners: List<Spot>)

/** What was read off a card. [number] is digits only, [month] and [year] fit the form's fields, and either may be empty. */
internal data class ScannedCard(val number: String, val month: String, val year: String, val name: String)

/**
 * Finds a card's number, expiry and name in one frame's text. It never looks for the security code. A number must pass
 * its checksum and have a length its brand uses. An expiry must be this month or later. A name must be under the
 * number, two words or more, and none of them a word cards print themselves.
 */
internal object CardReader {
    fun read(lines: List<SeenLine>, today: YearMonth): Map<CardPart, SeenPart> {
        val placed = place(lines)
        val rows = rows(placed)
        val found = EnumMap<CardPart, SeenPart>(CardPart::class.java)
        val number = rows.firstNotNullOfOrNull(::number) ?: stacked(rows)
        if (number != null) found[CardPart.Number] = number.found
        rows.mapNotNull { expiry(it, today) }.maxByOrNull { it.first }?.let { found[CardPart.Expiry] = it.second }
        if (number != null) placed.filter { it.middle > number.bottom }.sortedBy { it.middle }
            .firstNotNullOfOrNull { name(it.words) }?.let { found[CardPart.Name] = it }
        return found
    }

    /** A line with its place once the card's tilt is taken out: how far along, and how far down. */
    private class Placed(val words: List<SeenWord>, val left: Float, val middle: Float, val height: Float) {
        val bottom get() = middle + height / 2
    }

    private class Read(val found: SeenPart, val bottom: Float)

    /** The longest line gives the tilt, so a card held at an angle, or on its side, still reads in rows. */
    private fun place(lines: List<SeenLine>): List<Placed> {
        val whole = lines.filter { line -> line.words.isNotEmpty() && line.words.all { it.corners.size == 4 } }
        val longest = whole.maxByOrNull { line ->
            hypot(line.words.last().corners[1].x - line.words.first().corners[0].x, line.words.last().corners[1].y - line.words.first().corners[0].y)
        } ?: return emptyList()
        val from = longest.words.first().corners[0]
        val to = longest.words.last().corners[1]
        val tilt = atan2(to.y - from.y, to.x - from.x)
        val along = cos(tilt)
        val across = sin(tilt)
        return whole.map { line ->
            val corners = line.words.first().corners.let { listOf(it[0], it[3]) } + line.words.last().corners.let { listOf(it[1], it[2]) }
            val downs = corners.map { it.y * along - it.x * across }
            Placed(line.words, corners.minOf { it.x * along + it.y * across }, downs.average().toFloat(),
                ((downs[1] - downs[0]) + (downs[3] - downs[2])) / 2)
        }.filter { it.height > 0f }
    }

    /** Lines side by side are one row: the reader splits a number at its wide gaps. */
    private fun rows(lines: List<Placed>): List<Placed> {
        val rows = mutableListOf<MutableList<Placed>>()
        for (line in lines.sortedBy { it.middle }) {
            val row = rows.lastOrNull()?.takeIf { abs(it.last().middle - line.middle) < minOf(it.last().height, line.height) / 2 }
            if (row != null) row += line else rows += mutableListOf(line)
        }
        return rows.map { row ->
            val across = row.sortedBy { it.left }
            Placed(across.flatMap { it.words }, across.first().left, row.map { it.middle }.average().toFloat(), row.maxOf { it.height })
        }
    }

    private fun number(row: Placed): Read? {
        val digits = row.words.map { digitsOf(it.text) }
        for (from in digits.indices) {
            for (to in digits.indices.reversed()) {
                if (to < from) break
                if ((from..to).any { digits[it] == null }) continue
                val number = (from..to).joinToString("") { digits[it].orEmpty() }
                if (printed(number)) return Read(SeenPart(number, around(row.words[from], row.words[to])), row.bottom)
            }
        }
        return null
    }

    /** Some cards print the number as four short rows of four digits. */
    private fun stacked(rows: List<Placed>): Read? {
        for (four in rows.windowed(4)) {
            val digits = four.map { row -> row.words.map { digitsOf(it.text) ?: return@map "?" }.joinToString("") }
            if (digits.any { it.length != 4 || '?' in it }) continue
            val height = four.maxOf { it.height }
            if (four.any { abs(it.left - four.first().left) > height } ||
                four.zipWithNext().any { (above, below) -> below.middle - above.middle > height * 3 }) continue
            val number = digits.joinToString("")
            if (!printed(number)) continue
            val top = around(four.first().words.first(), four.first().words.last())
            val foot = around(four.last().words.first(), four.last().words.last())
            return Read(SeenPart(number, listOf(top[0], top[1], foot[2], foot[3])), four.last().bottom)
        }
        return null
    }

    /** A brand FSB knows must have one of that brand's lengths. Any other must not start like a phone number. */
    private fun printed(digits: String): Boolean {
        if (digits.length !in 13..CARD_DIGITS || !VaultModel.luhnValid(digits)) return false
        return if (brandAsTyped(digits) == "unknown") digits[0] !in "01" else VaultModel.detectBrand(digits) != "unknown"
    }

    /** A word as digits, or null when it is not a number. A letter that looks like a digit counts as one in a mostly digit word. */
    private fun digitsOf(word: String): String? {
        val marks = word.filter { it != '-' }
        if (marks.isEmpty() || marks.count { it in '0'..'9' } * 2 < marks.length) return null
        val digits = alike(marks)
        return digits.takeIf { text -> text.all { it in '0'..'9' } }
    }

    private fun alike(text: String): String = text.map {
        when (it) {
            'O', 'o', 'D', 'Q' -> '0'
            'I', 'l', 'i', '|' -> '1'
            'Z', 'z' -> '2'
            'S', 's' -> '5'
            'G' -> '6'
            'B' -> '8'
            else -> it
        }
    }.joinToString("")

    /** The latest month a row names, from this one to 20 years on, so Valid from is never taken for Valid thru. */
    private fun expiry(row: Placed, today: YearMonth): Pair<YearMonth, SeenPart>? {
        val ends = mutableListOf<Int>()
        val text = buildString {
            for (word in row.words) {
                if (isNotEmpty()) append(' ')
                append(word.text)
                ends += length
            }
        }
        return EXPIRY.findAll(text).mapNotNull { match ->
            val month = alike(match.groupValues[1]).toIntOrNull()?.takeIf { it in 1..12 } ?: return@mapNotNull null
            val year = alike(match.groupValues[2]).toIntOrNull()?.let { if (it < 100) 2000 + it else it } ?: return@mapNotNull null
            val at = YearMonth.of(year, month)
            if (at < today || at > today.plusYears(EXPIRY_YEARS)) return@mapNotNull null
            val first = ends.indexOfFirst { it > match.range.first }
            val last = ends.indexOfFirst { it > match.range.last }
            at to SeenPart("%02d/%02d".format(Locale.ROOT, month, year % 100), around(row.words[first], row.words[last]))
        }.maxByOrNull { it.first }
    }

    /** The line's longest run of name words, as a person writes them: ALEX MORGAN is Alex Morgan. */
    private fun name(words: List<SeenWord>): SeenPart? {
        val runs = mutableListOf(mutableListOf<SeenWord>())
        for (word in words) if (NAME.matches(word.text)) runs.last() += word else runs += mutableListOf<SeenWord>()
        val run = runs.maxByOrNull { it.size } ?: return null
        val letters = run.map { word -> word.text.count { it.isLetter() } }
        if (run.size !in 2..5 || letters.sum() < 5 || letters.max() < 3) return null
        if (run.any { plain(it.text) in PRINTED }) return null
        val text = run.joinToString(" ") { it.text }
        // Capitals only, as a card has them; a line of small print is not a name.
        if (run.any { !it.text.first { letter -> letter.isLetter() }.isUpperCase() }) return null
        return SeenPart(if (text.none { it.isLowerCase() }) inName(text) else text, around(run.first(), run.last()))
    }

    private fun plain(word: String): String =
        Normalizer.normalize(word, Normalizer.Form.NFD).filter { it in 'A'..'Z' || it in 'a'..'z' }.uppercase(Locale.ROOT)

    private fun inName(text: String): String = buildString {
        var start = true
        for (letter in text) {
            append(if (start) letter else letter.lowercaseChar())
            start = !letter.isLetter()
        }
    }

    private fun around(first: SeenWord, last: SeenWord) = listOf(first.corners[0], last.corners[1], last.corners[2], first.corners[3])

    private const val EXPIRY_YEARS = 20L
    private val EXPIRY = Regex("""(?<![0-9/\-])([0-9OoDQIli|]{2})\s?[/\-]\s?((?:20)?[0-9OoDQIli|SsBZzG]{2})(?![0-9/\-])""")
    private val NAME = Regex("""\p{L}[\p{L}.'’\-]*""")

    /** Words a card prints for itself, without their accents. A line with one of them is not a person's name. */
    private val PRINTED = ("VALID GOOD THRU THROUGH FROM UNTIL EXPIRES EXPIRY EXPIRATION EXP END DATE MONTH YEAR MEMBER SINCE NOT UNLESS " +
        "SIGNED AUTHORIZED AUTHORISED SIGNATURE SECURITY CODE CUSTOMER SERVICE CALL TOLL FREE ELECTRONIC USE ONLY DEBIT CREDIT CARD " +
        "CARDHOLDER HOLDER NAME NUMBER ACCOUNT BUSINESS CORPORATE COMMERCIAL WORLD ELITE PLATINUM GOLD TITANIUM CLASSIC STANDARD " +
        "REWARDS PREFERRED INFINITE CASHBACK CONTACTLESS PREPAID GIFT TRAVEL VISA MASTERCARD MAESTRO CIRRUS PLUS DISCOVER AMERICAN " +
        "EXPRESS DINERS CLUB JCB UNIONPAY RUPAY INTERLINK PULSE STAR BANK INTERNATIONAL UNION FEDERAL VALIDA VALIDO VALIDADE HASTA " +
        "VENCE VENCIMIENTO DESDE ATE TARJETA CARTAO CARTE DEBITO CREDITO BANCO BANQUE EXPIRE FIN GULTIG BIS KARTE KREDITKARTE")
        .split(' ').toSet()
}

/** What the scanner tells the person holding the card. */
internal enum class ScanHint { Looking, Steady, Hard, Done }

/**
 * One scan, from the camera's start to the answer. Two frames must give the same value before a part counts, so one bad
 * frame fills in nothing. The number is needed. The expiry and the name are waited for a little longer, since some
 * cards do not print them beside it. Times are elapsed realtime. Nothing here outlives the scan's screen.
 */
internal class CardScan(private val started: Long) {
    private val votes = EnumMap<CardPart, MutableMap<String, Int>>(CardPart::class.java)
    private val agreed = EnumMap<CardPart, String>(CardPart::class.java)
    private var numberAt = 0L
    private var seenAt: Long? = null

    fun add(frame: Map<CardPart, SeenPart>, now: Long) {
        if (CardPart.Number in frame) seenAt = now
        for ((part, found) in frame) {
            if (part in agreed) continue
            val seen = votes.getOrPut(part) { mutableMapOf() }
            val count = (seen[found.value] ?: 0) + 1
            seen[found.value] = count
            if (count < AGREE) continue
            agreed[part] = found.value
            if (part == CardPart.Number) numberAt = now
        }
    }

    fun value(part: CardPart): String? = agreed[part]

    fun hint(now: Long): ScanHint {
        val seen = seenAt
        return when {
            answer(now) != null -> ScanHint.Done
            CardPart.Number in agreed || seen != null && now - seen < STEADY_MS -> ScanHint.Steady
            now - (seen ?: started) >= HARD_MS -> ScanHint.Hard
            else -> ScanHint.Looking
        }
    }

    /** The card, once every part agreed, or the number did and the rest had its time. */
    fun answer(now: Long): ScannedCard? {
        val number = agreed[CardPart.Number] ?: return null
        val expiry = agreed[CardPart.Expiry]
        val name = agreed[CardPart.Name]
        val wait = if (expiry == null) EXPIRY_WAIT_MS else if (name == null) NAME_WAIT_MS else 0L
        if (now - numberAt < wait) return null
        return ScannedCard(number, expiry?.substringBefore('/').orEmpty(), expiry?.let { "20" + it.substringAfter('/') }.orEmpty(), name.orEmpty())
    }

    companion object {
        private const val AGREE = 2
        private const val STEADY_MS = 1_500L
        private const val HARD_MS = 8_000L
        private const val NAME_WAIT_MS = 2_000L
        private const val EXPIRY_WAIT_MS = 5_000L
    }
}

/** The part of an upright frame the camera view shows. */
internal class FrameWindow(private val left: Int, private val top: Int, right: Int, bottom: Int) {
    private val across = (right - left).coerceAtLeast(1).toFloat()
    private val down = (bottom - top).coerceAtLeast(1).toFloat()

    /** A frame's point in the view, where the view is 1 wide and 1 high. */
    fun inView(spot: Spot): Spot = Spot((spot.x - left) / across, (spot.y - top) / down)
}
