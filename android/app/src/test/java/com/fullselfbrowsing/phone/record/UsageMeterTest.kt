package com.fullselfbrowsing.phone.record

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.shell.Figures
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.Base64

class UsageMeterTest {
    private class MapStore(initial: Map<String, String> = emptyMap()) : UsageStore {
        val map = LinkedHashMap(initial)
        var reads = 0

        override fun read(): Map<String, String> {
            reads += 1
            return LinkedHashMap(map)
        }

        override fun write(key: String, value: String) {
            map[key] = value
        }

        override fun remove(keys: Collection<String>) {
            keys.forEach { map.remove(it) }
        }
    }

    /** The day buckets alone. The hours of today lie beside them. */
    private val MapStore.days: Set<String> get() = map.keys.filter { it.startsWith("d/") }.toSet()

    private val utc = ZoneId.of("UTC")
    private val day0: LocalDate = LocalDate.of(2026, 12, 1)
    private var now = noon(day0)
    private val pricing by lazy { Pricing.parse(repoFile(ASSET_PATH).readText()) }

    private fun noon(day: LocalDate): Long = day.atTime(12, 0).toInstant(ZoneOffset.UTC).toEpochMilli()

    private fun meter(store: UsageStore = MapStore()): UsageMeter = UsageMeter(store, pricing, { now }, { utc })

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }

    private fun bucket(store: MapStore, day: LocalDate, model: String): JSONObject =
        JSONObject(store.map["d/$day/$model"] ?: error("no bucket for $day $model in ${store.map.keys}"))

    /** SOI, an APP0 segment [app] bytes long (its two length bytes included), SOF0 with these bounds, and EOI. */
    private fun jpeg(w: Int, h: Int, app: Int = 16): ByteArray {
        val out = ByteArrayOutputStream()
        fun put(vararg bytes: Int) = bytes.forEach { out.write(it) }
        put(0xFF, 0xD8)
        put(0xFF, 0xE0, app shr 8, app and 0xFF)
        repeat(app - 2) { out.write(0) }
        put(0xFF, 0xC0, 0x00, 0x11, 0x08, h shr 8, h and 0xFF, w shr 8, w and 0xFF, 0x03)
        put(0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01)
        put(0xFF, 0xD9)
        return out.toByteArray()
    }

    private fun b64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)

    @Test
    fun textIsOneTokenPerFourCharactersRoundedUp() {
        assertEquals(0L, UsageMeter.textTokens(0))
        assertEquals(1L, UsageMeter.textTokens(1))
        assertEquals(1L, UsageMeter.textTokens(4))
        assertEquals(2L, UsageMeter.textTokens(5))
        assertEquals(2L, UsageMeter.textTokens(8))
        assertEquals(0L, UsageMeter.textTokens(-3))
    }

    @Test
    fun everyVisionRowOnBothTiers() {
        // w, h, standard size and tokens, high-resolution size and tokens.
        val rows = listOf(
            listOf(200, 200, 200, 200, 64, 200, 200, 64),
            listOf(1000, 1000, 1000, 1000, 1296, 1000, 1000, 1296),
            listOf(1092, 1092, 1092, 1092, 1521, 1092, 1092, 1521),
            listOf(1920, 1080, 1456, 819, 1560, 1920, 1080, 2691),
            // The docs table prints 1269x952 here; the reference code gives 1270x952. Both cost 1,564.
            listOf(2000, 1500, 1270, 952, 1564, 2000, 1500, 3888),
            listOf(3840, 2160, 1456, 819, 1560, 2576, 1449, 4784),
            listOf(720, 1600, 706, 1568, 1456, 720, 1600, 1508),
            listOf(1080, 2400, 706, 1568, 1456, 1080, 2400, 3354),
            // The docs' own A4 example.
            listOf(1075, 1520, 924, 1307, 1551, 1075, 1520, 2145),
            // The S24 Ultra's screen at the 720 px the phone sends.
            listOf(720, 1560, 720, 1560, 1456, 720, 1560, 1456),
        )
        for (r in rows) {
            val name = "${r[0]}x${r[1]}"
            val standard = VisionTokens.resized(r[0], r[1], VisionTokens.STANDARD)
            assertEquals("$name standard size", r[2] to r[3], standard)
            assertEquals("$name standard tokens", r[4], VisionTokens.count(standard.first, standard.second))
            val high = VisionTokens.resized(r[0], r[1], VisionTokens.HIGH_RESOLUTION)
            assertEquals("$name high-resolution size", r[5] to r[6], high)
            assertEquals("$name high-resolution tokens", r[7], VisionTokens.count(high.first, high.second))
        }
    }

    @Test
    fun claudeFourPointSevenAndLaterReadImagesAtHighResolution() {
        val high = listOf(
            "claude-opus-4-7", "claude-opus-4-8", "claude-opus-5", "claude-opus-5-5", "claude-sonnet-5",
            "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2",
        )
        val standard = listOf(
            "claude-haiku-4-5", "claude-haiku-4-5-20251001", "claude-sonnet-4-6", "claude-opus-4-6", "claude-opus-4-5",
            "claude-opus-4-1", "gpt-5.5", "gemini-3.1-pro", UsageMeter.UNKNOWN,
        )
        for (model in high) assertEquals(model, VisionTokens.HIGH_RESOLUTION, VisionTokens.tierFor(model))
        for (model in standard) assertEquals(model, VisionTokens.STANDARD, VisionTokens.tierFor(model))
    }

    @Test
    fun jpegBoundsReadTheFrameHeaderAndRefuseAnythingElse() {
        assertEquals(720 to 1600, jpegBounds(b64(jpeg(720, 1600))))
        assertEquals(200 to 200, jpegBounds(b64(jpeg(200, 200))))
        assertEquals(1440 to 3120, jpegBounds(b64(jpeg(1440, 3120))))
        // The service's placeholder when no capture was possible.
        assertNull(jpegBounds("jpeg"))
        assertNull(jpegBounds(""))
        assertNull(jpegBounds("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="))
        assertNull(jpegBounds("not base64 at all!"))
        // A header cut off inside the frame marker, and inside a segment's length.
        val whole = jpeg(720, 1600)
        assertNull(jpegBounds(b64(whole.copyOf(2 + 18 + 6))))
        assertNull(jpegBounds(b64(whole.copyOf(5))))
        // A segment length under 2 would never move on.
        assertNull(jpegBounds(b64(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 0, 1, 0, 0))))
        assertNull(jpegBounds(b64(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 0, 0, 0, 0))))
        // A scan before any frame header.
        assertNull(jpegBounds(b64(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xDA.toByte(), 0, 4, 0, 0))))
    }

    @Test
    fun theFrameScanTellsBytesThatRanOutFromBytesThatAreNotAJpeg() {
        // Review IN-05: only bytes that ran out are worth decoding again in full.
        fun bytes(vararg b: Int) = ByteArray(b.size) { b[it].toByte() }
        assertEquals(FrameScan.Found(720, 1600), sofBounds(jpeg(720, 1600)))
        val whole = jpeg(720, 1600)
        for (cut in listOf(0, 1, 2, 3, 5, 2 + 18, 2 + 18 + 6)) {
            assertEquals("cut at $cut", FrameScan.NeedMore, sofBounds(whole.copyOf(cut)))
        }
        // A segment longer than the bytes read so far.
        assertEquals(FrameScan.NeedMore, sofBounds(jpeg(720, 1560, app = 20_000).copyOf(12_288)))
        // Not a JPEG at all: a PNG's signature, or a first byte that is not FF, or FF then not D8.
        assertEquals(FrameScan.NotJpeg, sofBounds(bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)))
        assertEquals(FrameScan.NotJpeg, sofBounds(bytes(0x00)))
        assertEquals(FrameScan.NotJpeg, sofBounds(bytes(0xFF, 0x00)))
        // A JPEG that can never reach a frame header: a scan or the end first, a short segment, or a bad marker.
        assertEquals(FrameScan.NotJpeg, sofBounds(bytes(0xFF, 0xD8, 0xFF, 0xDA, 0, 4, 0, 0)))
        assertEquals(FrameScan.NotJpeg, sofBounds(bytes(0xFF, 0xD8, 0xFF, 0xD9, 0, 0, 0, 0)))
        assertEquals(FrameScan.NotJpeg, sofBounds(bytes(0xFF, 0xD8, 0xFF, 0xE0, 0, 1, 0, 0)))
        assertEquals(FrameScan.NotJpeg, sofBounds(bytes(0xFF, 0xD8, 0x00, 0xE0, 0, 4, 0, 0)))
        // A long string that is not a JPEG still reads as none.
        val png = b64(bytes(0x89, 0x50, 0x4E, 0x47) + ByteArray(30_000))
        assertTrue(png.length > 16_384)
        assertNull(jpegBounds(png))
    }

    @Test
    fun aLargeSegmentBeforeTheFrameHeaderIsReadThroughTheFullDecode() {
        val text = b64(jpeg(720, 1560, app = 20_000))
        assertTrue("the frame header lies past the prefix", text.length > 16_384)
        assertEquals(720 to 1560, jpegBounds(text))
    }

    @Test
    fun aClaudeCallIsBucketedByDayAndModel() {
        val store = MapStore()
        val usage = meter(store)
        val frame = 4_001
        usage.inbound("r1", "mcp:capture-screenshot", frame, "Claude")
        val image = b64(jpeg(720, 1600))
        val json = """{"id":"r1","type":"mcp:result","payload":{"success":true,"image":"$image","mimeType":"image/jpeg"}}"""
        usage.resultSent("r1", true, json, image)

        val b = bucket(store, day0, "claude-opus-4-7")
        assertEquals(1_001L, b.getLong("textOut"))
        assertEquals((json.length - image.length + 3L) / 4, b.getLong("textIn"))
        assertEquals(1L, b.getLong("screenshots"))
        assertEquals(1_508L, b.getLong("imageTokens"))
        assertEquals(1L, b.getLong("requests"))
        assertEquals(1L, b.getLong("ok"))
        assertEquals(setOf("textIn", "textOut", "imageTokens", "screenshots", "requests", "ok"), b.keys().asSequence().toSet())

        usage.inbound("r2", "mcp:execute-action", 40, "Claude")
        usage.resultSent("r2", false, """{"id":"r2","type":"mcp:result","payload":{"success":false}}""", null)
        val after = bucket(store, day0, "claude-opus-4-7")
        assertEquals(2L, after.getLong("requests"))
        assertEquals(1L, after.getLong("ok"))
        assertEquals(1L, after.getLong("screenshots"))

        usage.inbound("r3", "mcp:read-page", 40, "Codex")
        usage.resultSent("r3", true, "{}", null)
        assertEquals(
            setOf("d/$day0/claude-opus-4-7", "d/$day0/gpt-5.5"),
            store.days,
        )
    }

    @Test
    fun theStoreIsReadOnceWhenTheMeterIsBuilt() {
        val store = MapStore()
        val usage = meter(store)
        assertEquals(1, store.reads)
        usage.inbound("r1", "mcp:read-page", 100, "Claude")
        usage.resultSent("r1", true, "{}", null)
        usage.totals(UsageRange.Month)
        usage.totals(UsageRange.Today)
        assertEquals(1, store.reads)

        // A second meter over the same entries carries them on.
        val again = meter(MapStore(store.map))
        assertEquals(1L, again.totals(UsageRange.Today).requests)
    }

    @Test
    fun daysOlderThanThirtyArePruned() {
        val store = MapStore()
        val usage = meter(store)
        usage.inbound("a", "mcp:read-page", 4, "Claude")
        now = noon(day0.plusDays(1))
        usage.inbound("b", "mcp:read-page", 4, "Claude")
        assertEquals(2, store.days.size)

        now = noon(day0.plusDays(30))
        usage.inbound("c", "mcp:read-page", 4, "Claude")
        assertFalse(store.map.containsKey("d/$day0/claude-opus-4-7"))
        assertTrue("29 days back stays", store.map.containsKey("d/${day0.plusDays(1)}/claude-opus-4-7"))
        assertTrue(store.map.containsKey("d/${day0.plusDays(30)}/claude-opus-4-7"))

        // A meter built later prunes what it reads, before anything is written.
        val old = MapStore(mapOf("d/${day0.minusDays(40)}/gpt-5.5" to "{\"requests\":3}", "d/$day0/gpt-5.5" to "{}"))
        now = noon(day0)
        meter(old)
        assertEquals(setOf("d/$day0/gpt-5.5"), old.map.keys)
    }

    @Test
    fun aRequestBeforeMidnightAndItsResultAfterCountOnTheDayEachHappened() {
        // Review IN-06: the request's text on the day it came, its result and the request on the day it went.
        val store = MapStore()
        val usage = meter(store)
        val next = day0.plusDays(1)
        now = day0.atTime(23, 59, 30).toInstant(ZoneOffset.UTC).toEpochMilli()
        usage.inbound("r1", "mcp:read-page", 40, "Claude")
        now = next.atTime(0, 0, 30).toInstant(ZoneOffset.UTC).toEpochMilli()
        usage.resultSent("r1", true, "x".repeat(80), null)

        val before = bucket(store, day0, "claude-opus-4-7")
        assertEquals(10L, before.getLong("textOut"))
        assertEquals(0L, before.getLong("textIn"))
        assertEquals(0L, before.getLong("requests"))
        // The result is priced at the model its request was, past midnight too.
        val after = bucket(store, next, "claude-opus-4-7")
        assertEquals(0L, after.getLong("textOut"))
        assertEquals(20L, after.getLong("textIn"))
        assertEquals(1L, after.getLong("requests"))
        assertEquals(1L, after.getLong("ok"))
        assertEquals(setOf("d/$day0/claude-opus-4-7", "d/$next/claude-opus-4-7"), store.days)

        val today = usage.totals(UsageRange.Today)
        assertEquals(0L, today.textOut)
        assertEquals(20L, today.textIn)
        assertEquals(1L, today.requests)
        val week = usage.totals(UsageRange.Week)
        assertEquals(10L, week.textOut)
        assertEquals(20L, week.textIn)
        assertEquals(1L, week.requests)
        assertEquals(setOf("claude-opus-4-7"), week.models)
        assertEquals((20 * 5.0 + 10 * 25.0) / 1e6, week.costUsd, 1e-12)
    }

    @Test
    fun daysAreLocalToTheZoneInForceWhenEachCallIsCounted() {
        // Review IN-06: a zone change moves "today", and no bucket is lost to it.
        var zone: ZoneId = ZoneOffset.UTC
        val store = MapStore()
        val usage = UsageMeter(store, pricing, { now }, { zone })
        val next = day0.plusDays(1)
        // 23:00 UTC on day0: still day0 in UTC, already the next day at UTC+14.
        now = day0.atTime(23, 0).toInstant(ZoneOffset.UTC).toEpochMilli()
        usage.inbound("r1", "mcp:read-page", 4, "Claude")
        assertTrue(store.map.containsKey("d/$day0/claude-opus-4-7"))
        zone = ZoneOffset.ofHours(14)
        usage.inbound("r2", "mcp:read-page", 8, "Claude")
        assertTrue(store.map.containsKey("d/$next/claude-opus-4-7"))
        assertEquals(2L, usage.totals(UsageRange.Today).textOut)
        assertEquals(3L, usage.totals(UsageRange.Week).textOut)

        // Back west, at UTC-12 the same instant is 11:00 on day0. The next day's bucket lies ahead: it is left out of
        // every range until its day comes, and it is not pruned.
        zone = ZoneOffset.ofHours(-12)
        assertEquals(1L, usage.totals(UsageRange.Today).textOut)
        assertEquals(1L, usage.totals(UsageRange.Month).textOut)
        usage.inbound("r3", "mcp:read-page", 4, "Claude")
        assertEquals(2L, usage.totals(UsageRange.Today).textOut)
        assertEquals(setOf("d/$day0/claude-opus-4-7", "d/$next/claude-opus-4-7"), store.days)
        now = noon(next)
        assertEquals(2L, usage.totals(UsageRange.Today).textOut)
        assertEquals(4L, usage.totals(UsageRange.Week).textOut)
    }

    @Test
    fun rangesCoverOneSevenAndThirtyLocalDays() {
        val usage = meter()
        val today = day0.plusDays(40)
        // textOut 8, 4, 2 and 1 tokens on days 29, 7, 6 and 0 back.
        for ((back, chars) in listOf(29L to 32, 7L to 16, 6L to 8, 0L to 4)) {
            now = noon(today.minusDays(back))
            usage.inbound("r$back", "mcp:read-page", chars, "Claude")
        }
        assertEquals(1L, usage.totals(UsageRange.Today).textOut)
        assertEquals(3L, usage.totals(UsageRange.Week).textOut)
        assertEquals(15L, usage.totals(UsageRange.Month).textOut)
        assertEquals(listOf(1, 7, 30), UsageRange.entries.map { it.days })
    }

    @Test
    fun theSeriesHasAPointForEveryDayAndAddsUpToTheTotals() {
        val usage = meter()
        for ((back, chars) in listOf(29L to 400, 7L to 40, 6L to 80, 0L to 120)) {
            now = noon(day0.minusDays(back))
            usage.inbound("r$back", "mcp:read-page", chars, "Claude")
            usage.resultSent("r$back", back != 6L, "x".repeat(chars), null)
        }
        for (range in listOf(UsageRange.Week, UsageRange.Month)) {
            val points = usage.series(range)
            val totals = usage.totals(range)
            assertEquals(range.days, points.size)
            assertEquals(day0.minusDays(range.days - 1L).atStartOfDay(), points.first().start)
            assertEquals(day0.atStartOfDay(), points.last().start)
            assertEquals(totals.tokens, points.sumOf { it.tokens })
            assertEquals(totals.costUsd, points.sumOf { it.costUsd }, 1e-12)
            assertEquals(totals.requests, points.sumOf { it.requests })
            assertEquals(totals.ok, points.sumOf { it.ok })
        }
        val week = usage.series(UsageRange.Week)
        assertEquals(listOf(40L, 0L, 0L, 0L, 0L, 0L, 60L), week.map { it.tokens })
        assertEquals(listOf(1L, 0L, 0L, 0L, 0L, 0L, 1L), week.map { it.requests })
        assertEquals(0L, week.first().ok)
    }

    @Test
    fun todaysHoursAreCountedAndGoWhenTheDayDoes() {
        val store = MapStore()
        val usage = meter(store)
        fun at(day: LocalDate, hour: Int) = day.atTime(hour, 20).toInstant(ZoneOffset.UTC).toEpochMilli()
        now = at(day0, 9)
        usage.inbound("a", "mcp:read-page", 40, "Claude")
        now = at(day0, 11)
        usage.inbound("b", "mcp:read-page", 80, "Codex")
        now = at(day0, 13)
        var hours = usage.series(UsageRange.Today)
        // Up to the present hour, a quiet hour included.
        assertEquals((0..13).map { day0.atTime(it, 0) }, hours.map { it.start })
        assertEquals(mapOf(9 to 10L, 11 to 20L), hours.filter { it.tokens > 0 }.associate { it.start.hour to it.tokens })
        assertEquals(usage.totals(UsageRange.Today).costUsd, hours.sumOf { it.costUsd }, 1e-12)
        assertEquals(setOf("h/$day0/09/claude-opus-4-7", "h/$day0/11/gpt-5.5"), store.map.keys.filter { it.startsWith("h/") }.toSet())
        // A meter built again reads them back.
        assertEquals(hours.map { it.tokens }, meter(store).series(UsageRange.Today).map { it.tokens })

        // The next day's first call takes yesterday's hours away and leaves its day.
        now = at(day0.plusDays(1), 0)
        assertEquals(listOf(0L), usage.series(UsageRange.Today).map { it.tokens })
        usage.inbound("c", "mcp:read-page", 4, "Claude")
        assertEquals(setOf("h/${day0.plusDays(1)}/00/claude-opus-4-7"), store.map.keys.filter { it.startsWith("h/") }.toSet())
        assertTrue(store.map.containsKey("d/$day0/claude-opus-4-7"))
        hours = usage.series(UsageRange.Today)
        assertEquals(listOf(1L), hours.map { it.tokens })

        // Reset forgets the hours with the days, and one the meter could not read.
        store.map["h/${day0.plusDays(1)}/77/gpt-5.5"] = "{}"
        usage.reset()
        assertEquals(emptySet<String>(), store.map.keys)
        assertEquals(listOf(0L), usage.series(UsageRange.Today).map { it.tokens })
    }

    @Test
    fun aVoiceTaskCountsWithTheProvidersOwnNumbers() {
        val store = MapStore()
        val usage = meter(store)
        var told = 0
        usage.onCounted = { _, _, _, _ -> told += 1 }
        val version = usage.version.value
        // What was said, sorted; two steps of the task; and the words written down, which Whisper bills by the second.
        usage.voiceReply(200, 10, 0.0001)
        usage.voiceReply(9_000, 40, 0.0275)
        usage.voiceReply(9_400, 60, 0.0290)
        usage.voiceReply(0, 0, 0.000022)
        usage.voiceCall(true)
        usage.voiceCall(false)
        var t = usage.totals(UsageRange.Today)
        assertEquals(18_600L, t.textIn)
        assertEquals(110L, t.textOut)
        assertEquals(18_710L, t.tokens)
        assertEquals("the price that was billed, not one from a table", 0.056622, t.costUsd, 1e-12)
        assertEquals(2L, t.requests)
        assertEquals(1L, t.ok)
        assertEquals("no model of the tables priced it", emptySet<String>(), t.models)
        assertEquals("the anonymous beats are the connected agents'", 0, told)
        assertTrue("the Overview draws again", usage.version.value > version)
        assertEquals(setOf("d/$day0/voice", "h/$day0/12/voice"), store.map.keys)
        for (range in UsageRange.entries) {
            val points = usage.series(range)
            assertEquals(range.name, 18_710L, points.sumOf { it.tokens })
            assertEquals(range.name, 0.056622, points.sumOf { it.costUsd }, 1e-12)
            assertEquals(range.name, 2L, points.sumOf { it.requests })
        }

        // Beside an agent's calls each keeps its own price, and "Price as" is the agents' alone.
        usage.setPriceAs("claude-opus-5-5")
        usage.inbound("a", "mcp:read-page", 0, "Claude")
        usage.resultSent("a", true, "x".repeat(4_000_000), null)
        t = usage.totals(UsageRange.Week)
        assertEquals(setOf("claude-opus-5-5"), t.models)
        assertEquals(pricing.cost("claude-opus-5-5", 1_000_000, 0) + 0.056622, t.costUsd, 1e-9)
        assertEquals(3L, t.requests)

        // A meter built again reads the price back, and Reset forgets it.
        assertEquals(t, meter(store).totals(UsageRange.Week))
        usage.reset()
        assertEquals(0L, usage.totals(UsageRange.Month).tokens)
        assertEquals(setOf(UsageMeter.PRICE_AS), store.map.keys)
    }

    @Test
    fun aVoiceReplyWithoutNumbersAddsNothingAndAnOddPriceIsNone() {
        val store = MapStore()
        val usage = meter(store)
        usage.voiceReply(0, 0, 0.0)
        usage.voiceReply(-5, -1, Double.NaN)
        assertEquals(emptySet<String>(), store.map.keys)
        usage.voiceReply(100, -1, Double.POSITIVE_INFINITY)
        usage.voiceReply(-1, 20, -0.5)
        val t = usage.totals(UsageRange.Today)
        assertEquals(100L to 20L, t.textIn to t.textOut)
        assertEquals(0.0, t.costUsd, 0.0)
        assertFalse("a bucket without a price is written as before", bucket(store, day0, UsageMeter.VOICE).has("usd"))
        for (odd in listOf("-1", "\"x\"", "null", "{}")) {
            val read = meter(MapStore(mapOf("d/$day0/voice" to "{\"textIn\":7,\"usd\":$odd}"))).totals(UsageRange.Today)
            assertEquals(odd, 7L, read.tokens)
            assertEquals(odd, 0.0, read.costUsd, 0.0)
        }
    }

    @Test
    fun callsFromBeforeTheHoursWereKeptAreInTheDayAlone() {
        // An update in the middle of a day: the day's bucket is there and its hours are not.
        val store = MapStore(mapOf("d/$day0/gpt-5.5" to "{\"textIn\":50,\"requests\":2,\"ok\":2}"))
        val usage = meter(store)
        assertEquals(50L, usage.totals(UsageRange.Today).tokens)
        assertEquals(0L, usage.series(UsageRange.Today).sumOf { it.tokens })
        assertEquals(50L, usage.series(UsageRange.Week).last().tokens)
    }

    @Test
    fun theModelsInputIsTheToAgentTextAtTheInputRate() {
        val usage = meter()
        usage.inbound("a", "mcp:read-page", 0, "Claude")
        usage.resultSent("a", true, "x".repeat(4_000_000), null)
        val t = usage.totals(UsageRange.Month)
        assertEquals(1_000_000L, t.textIn)
        assertEquals(0L, t.textOut)
        assertEquals(5.0, t.costUsd, 1e-9)
    }

    @Test
    fun theModelsOutputIsTheFromAgentTextAtTheOutputRate() {
        val usage = meter()
        usage.inbound("b", "mcp:read-page", 4_000_000, "Claude")
        val t = usage.totals(UsageRange.Month)
        assertEquals(1_000_000L, t.textOut)
        assertEquals(0L, t.textIn)
        assertEquals(0L, t.requests)
        assertEquals(25.0, t.costUsd, 1e-9)
    }

    @Test
    fun aScreenshotIsInputAtItsModelsTier() {
        val usage = meter()
        val image = b64(jpeg(720, 1600))
        usage.inbound("c", "mcp:capture-screenshot", 0, "Claude")
        usage.resultSent("c", true, image, image)
        val t = usage.totals(UsageRange.Month)
        assertEquals(0L, t.textIn)
        assertEquals(1L, t.screenshots)
        assertEquals(1_508L, t.imageTokens)
        assertEquals(1508 / 1e6 * 5, t.costUsd, 1e-9)
        assertEquals(1_508L, t.tokens)

        // The placeholder the service sends when it could not capture is not a screenshot.
        usage.inbound("d", "mcp:capture-screenshot", 0, "Claude")
        usage.resultSent("d", true, "jpeg", "jpeg")
        assertEquals(1L, usage.totals(UsageRange.Month).screenshots)
    }

    /** Quick task 261221-8yq: the usage beats are told what the meter counts, by who asked. */
    @Test
    fun everyCallIsToldWithItsClientAndTheModelsSideOfIt() {
        val store = MapStore()
        val meter = meter(store)
        val told = mutableListOf<List<Any?>>()
        meter.onCounted = { client, model, read, wrote -> told += listOf(client, model, read, wrote) }
        meter.inbound("r1", "mcp:execute-action", 400, "Claude")
        meter.inbound("r2", "mcp:get-page-snapshot", 41, "Codex")
        meter.inbound("p", "mcp:ping", 40, "Claude")
        val claude = pricing.modelFor("Claude")!!
        val codex = pricing.modelFor("Codex")!!
        assertEquals(listOf(listOf("Claude", claude, 0L, 100L), listOf("Codex", codex, 0L, 11L)), told)
        told.clear()
        // Answered in the other order: each result goes to who asked for it, a failed one too.
        val image = b64(jpeg(1000, 1000))
        meter.resultSent("r2", true, "x".repeat(40) + image, image)
        meter.resultSent("r1", false, "x".repeat(8), null)
        assertEquals(listOf(listOf("Codex", codex, 10L + 1296L, 0L), listOf("Claude", claude, 2L, 0L)), told)
        // A result nobody asked for has no client, and so no model.
        told.clear()
        meter.resultSent("r1", true, "x".repeat(4), null)
        assertEquals(listOf(null, UsageMeter.UNKNOWN, 1L, 0L), told.single())
        // Together they are the meter's own count, and a listener that throws costs it nothing.
        val before = meter.totals(UsageRange.Today)
        meter.onCounted = { _, _, _, _ -> error("no") }
        meter.inbound("r3", "mcp:execute-action", 4, "Claude")
        meter.resultSent("r3", true, "x".repeat(4), null)
        val after = meter.totals(UsageRange.Today)
        assertEquals(before.tokens + 2, after.tokens)
        assertEquals(before.requests + 1, after.requests)
        meter.onCounted = null
        meter.resultSent("r4", true, "{}", null)
    }

    @Test
    fun priceAsIsNeverTheModelThatIsTold() {
        val meter = meter(MapStore())
        val told = mutableListOf<List<Any?>>()
        meter.onCounted = { client, model, _, _ -> told += listOf(client, model) }
        meter.setPriceAs("claude-opus-5-5")
        meter.inbound("r1", "mcp:read-page", 4, "Codex")
        meter.resultSent("r1", true, "{}", null)
        // An agent FSB has no default model for is unknown, not the last agent's model.
        meter.inbound("r2", "mcp:read-page", 4, "Some agent")
        meter.resultSent("r2", true, "{}", null)
        val codex = listOf("Codex", pricing.modelFor("Codex"))
        val other = listOf("Some agent", UsageMeter.UNKNOWN)
        assertEquals(listOf(codex, codex, other, other), told)
        assertEquals(setOf("claude-opus-5-5"), meter.totals(UsageRange.Today).models)
    }

    @Test
    fun aStoredPriceAsModelReplacesTheClientDefault() {
        val store = MapStore()
        val usage = meter(store)
        usage.setPriceAs("claude-opus-5-5")
        assertEquals("claude-opus-5-5", usage.priceAs())
        usage.inbound("a", "mcp:read-page", 0, "Claude")
        usage.resultSent("a", true, "x".repeat(4_000_000), null)
        assertEquals(4.0, usage.totals(UsageRange.Month).costUsd, 1e-9)
        assertEquals(setOf("claude-opus-5-5"), usage.totals(UsageRange.Month).models)
        assertEquals("claude-opus-5-5", store.map[UsageMeter.PRICE_AS])
        // It survives a restart.
        assertEquals("claude-opus-5-5", meter(MapStore(store.map)).priceAs())

        usage.setPriceAs(null)
        assertNull(usage.priceAs())
        assertFalse(store.map.containsKey(UsageMeter.PRICE_AS))
    }

    @Test
    fun resetForgetsEveryDayAndKeepsPriceAs() {
        val store = MapStore()
        val usage = meter(store)
        usage.setPriceAs("claude-opus-5-5")
        usage.inbound("a", "mcp:read-page", 400, "Claude")
        usage.resultSent("a", true, "{}", null)
        now = noon(day0.plusDays(3))
        usage.inbound("b", "mcp:read-page", 400, "Codex")
        usage.resultSent("b", false, "{}", null)
        // A day bucket the meter could not parse is a usage key all the same.
        store.map["d/2026-13-45/gpt-5.5"] = "{}"
        assertEquals(2L, usage.totals(UsageRange.Month).requests)
        val version = usage.version.value

        usage.reset()

        for (range in UsageRange.entries) {
            assertEquals(range.name, UsageTotals(0, 0, 0, 0, 0, 0, 0.0, emptySet()), usage.totals(range))
        }
        assertEquals(setOf(UsageMeter.PRICE_AS), store.map.keys)
        assertEquals("claude-opus-5-5", usage.priceAs())
        assertTrue(usage.version.value > version)
        // Counting starts again from nothing.
        usage.inbound("c", "mcp:read-page", 4, "Claude")
        usage.resultSent("c", true, "{}", null)
        assertEquals(1L, usage.totals(UsageRange.Today).requests)
        assertEquals(setOf("claude-opus-5-5"), usage.totals(UsageRange.Today).models)
    }

    @Test
    fun savingPriceAsReachesTheInstalledMeter() {
        val before = UsageMeter.current
        val store = MapStore()
        val usage = meter(store)
        val context = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = error("the meter is installed")
        }
        try {
            UsageMeter.use(usage)
            UsageMeter.savePriceAs(context, "  claude-opus-5-5 ")
            assertEquals("claude-opus-5-5", usage.priceAs())
            assertEquals("claude-opus-5-5", store.map[UsageMeter.PRICE_AS])
            // The next call is priced at it.
            usage.inbound("a", "mcp:read-page", 0, "Claude")
            usage.resultSent("a", true, "x".repeat(4_000_000), null)
            assertEquals(setOf("claude-opus-5-5"), usage.totals(UsageRange.Month).models)
            // An unchanged value writes nothing.
            val version = usage.version.value
            UsageMeter.savePriceAs(context, "claude-opus-5-5")
            assertEquals(version, usage.version.value)
            // Blank is each agent's default.
            UsageMeter.savePriceAs(context, " ")
            assertNull(usage.priceAs())
            assertFalse(store.map.containsKey(UsageMeter.PRICE_AS))
            val cleared = usage.version.value
            UsageMeter.savePriceAs(context, null)
            assertEquals(cleared, usage.version.value)
        } finally {
            UsageMeter.use(before)
        }
    }

    @Test
    fun withNoMeterInstalledPriceAsIsWrittenToTheUsagePrefs() {
        val before = UsageMeter.current
        val prefs = MemoryPrefs()
        val names = ArrayList<String?>()
        var edits = 0
        val counted = object : SharedPreferences by prefs {
            override fun edit(): SharedPreferences.Editor {
                edits += 1
                return prefs.edit()
            }
        }
        val context = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences {
                names.add(name)
                return counted
            }
        }
        try {
            UsageMeter.use(null)
            UsageMeter.savePriceAs(context, "claude-opus-5-5")
            assertEquals("claude-opus-5-5", prefs.getString(UsageMeter.PRICE_AS, null))
            assertEquals(1, edits)
            // An unchanged value writes nothing.
            UsageMeter.savePriceAs(context, " claude-opus-5-5 ")
            assertEquals(1, edits)
            // The meter installed later reads it.
            assertEquals("claude-opus-5-5", meter(PrefsUsageStore(prefs)).priceAs())
            UsageMeter.savePriceAs(context, null)
            assertFalse(prefs.contains(UsageMeter.PRICE_AS))
            assertEquals(2, edits)
            UsageMeter.savePriceAs(context, "")
            assertEquals(2, edits)
            assertEquals(listOf<String?>(UsageMeter.PREFS), names.distinct())
        } finally {
            UsageMeter.use(before)
        }
    }

    @Test
    fun aPriceAsModelWithNoPriceIsIgnored() {
        val usage = meter()
        usage.setPriceAs("claude-nonesuch-9")
        usage.inbound("a", "mcp:read-page", 0, "Claude")
        usage.resultSent("a", true, "x".repeat(4_000_000), null)
        val t = usage.totals(UsageRange.Month)
        assertEquals(setOf("claude-opus-4-7"), t.models)
        assertEquals(5.0, t.costUsd, 1e-9)
    }

    @Test
    fun anUnknownClientWithNoEarlierModelIsStoredAsUnknownAndCostsNothing() {
        val store = MapStore()
        val usage = meter(store)
        usage.inbound("u", "mcp:read-page", 4_000, "Weird")
        usage.resultSent("u", true, "x".repeat(4_000), null)
        val t = usage.totals(UsageRange.Month)
        assertEquals(setOf(UsageMeter.UNKNOWN), t.models)
        assertEquals(2_000L, t.tokens)
        assertEquals(0.0, t.costUsd, 0.0)
        assertEquals(setOf("d/$day0/unknown", "h/$day0/12/unknown"), store.map.keys)

        // A known client sets the last model, which a later unnamed frame is priced at.
        usage.inbound("k", "mcp:read-page", 4, "Codex")
        usage.inbound("n", "mcp:get-diagnostics", 4, null)
        assertEquals(2L, bucket(store, day0, "gpt-5.5").getLong("textOut"))
    }

    @Test
    fun keysHoldOnlyModelIdsNeverAnAgentsLabel() {
        val store = MapStore()
        val usage = meter(store)
        val crab = String(Character.toChars(0x1F980))
        for ((i, label) in listOf("Weird", "OpenClaw $crab", "open claw", "Claude", null, "x/../../y", "Codex").withIndex()) {
            usage.inbound("r$i", "mcp:read-page", 10, label)
            usage.resultSent("r$i", i % 2 == 0, "{}", null)
        }
        usage.setPriceAs("claude-opus-5")
        usage.inbound("p", "mcp:read-page", 10, "Weird")
        val shape = Regex("^(d/\\d{4}-\\d{2}-\\d{2}|h/\\d{4}-\\d{2}-\\d{2}/\\d{2})/[a-z0-9.-]+$")
        for (key in store.map.keys) assertTrue(key, key == UsageMeter.PRICE_AS || shape.matches(key))
        val everything = store.map.entries.joinToString { it.key + "=" + it.value }
        for (label in listOf("Weird", "OpenClaw", "open claw", "Claude", "Codex", crab, "..")) {
            assertFalse(label, everything.contains(label))
        }
    }

    @Test
    fun inboundAloneIsNoRequestAndThePendingIdsStopAt256() {
        val store = MapStore()
        val usage = meter(store)
        usage.inbound("first", "mcp:read-page", 4, "Claude")
        assertEquals(0L, usage.totals(UsageRange.Month).requests)
        // 255 later requests: the first is still remembered as Claude's.
        for (i in 1..255) usage.inbound("codex-$i", "mcp:read-page", 4, "Codex")
        usage.resultSent("first", true, "{}", null)
        assertEquals(1L, bucket(store, day0, "claude-opus-4-7").getLong("requests"))

        // 256 later requests: the oldest is forgotten, and its result goes to the last model.
        usage.inbound("second", "mcp:read-page", 4, "Claude")
        for (i in 256..511) usage.inbound("codex-$i", "mcp:read-page", 4, "Codex")
        usage.resultSent("second", true, "{}", null)
        assertEquals(1L, bucket(store, day0, "claude-opus-4-7").getLong("requests"))
        assertEquals(1L, bucket(store, day0, "gpt-5.5").getLong("requests"))
    }

    @Test
    fun pingsPongsAndThePairingAreNotCounted() {
        val store = MapStore()
        val usage = meter(store)
        for (type in listOf("mcp:ping", "mcp:pong", "device:paired")) usage.inbound("x", type, 400, "Claude")
        assertTrue(store.map.isEmpty())
        assertEquals(0L, usage.version.value)
        usage.inbound("y", "mcp:read-page", 4, "Claude")
        assertEquals(1L, usage.version.value)
    }

    @Test
    fun formatters() {
        assertEquals("1,234,567", Figures.grouped(1_234_567))
        assertEquals("$0.0000", Figures.cost(0.0))
        assertEquals("$1.2346", Figures.cost(1.23456))
        assertEquals("100.0%", Figures.rate(0, 0))
        // Floored to one decimal, not rounded (review IN-02).
        assertEquals("66.6%", Figures.rate(2, 3))
        assertEquals("100.0%", Figures.rate(5, 5))
        assertEquals("0.0%", Figures.rate(0, 7))
        assertEquals("50.0%", Figures.rate(1, 2))
        assertEquals("99.5%", Figures.rate(199, 200))
        // One failure in 2,000 or more, or in a million, still reads under 100.
        assertEquals("99.9%", Figures.rate(1_999, 2_000))
        assertEquals("99.9%", Figures.rate(19_999, 20_000))
        assertEquals("99.9%", Figures.rate(999_999, 1_000_000))
        for (requests in listOf(1L, 2L, 3L, 7L, 1_000L, 2_000L, 123_457L, 10_000_000L)) {
            assertTrue(requests.toString(), Figures.rate(requests - 1, requests) != "100.0%")
            assertEquals("100.0%", Figures.rate(requests, requests))
        }
        assertEquals("100.0%", meter().totals(UsageRange.Month).let { Figures.rate(it.ok, it.requests) })
    }

    @Test
    fun clientsMapToFsbsDefaultModels() {
        assertEquals("claude-opus-4-7", pricing.modelFor("Claude"))
        assertEquals("gpt-5.5", pricing.modelFor("Codex"))
        assertEquals("claude-sonnet-4-6", pricing.modelFor("open claw"))
        assertEquals("claude-sonnet-4-6", pricing.modelFor("OpenClaw " + String(Character.toChars(0x1F980))))
        assertNull(pricing.modelFor("Weird"))
        assertNull(pricing.modelFor(null))
        assertNull(pricing.modelFor("  "))
        assertEquals("2026-05-14", pricing.sourceDate)
        assertEquals(Pricing.Rate(5.0, 25.0, "2026-05-14"), pricing.rate("claude-opus-4-7"))
        assertEquals(Pricing.Rate(4.0, 20.0, Pricing.SUPPLEMENT_DATE), pricing.rate("claude-opus-5-5"))
        assertEquals(Pricing.Rate(0.10, 0.50, Pricing.SUPPLEMENT_DATE), pricing.rate("claude-haiku-5-5"))
        assertNull(pricing.rate(UsageMeter.UNKNOWN))
        assertEquals(0.0, pricing.cost(UsageMeter.UNKNOWN, 1_000_000, 1_000_000), 0.0)
        val models = pricing.models()
        assertTrue(models.containsAll(listOf("claude-opus-4-7", "gpt-5.5", "claude-opus-5-5", "claude-fable-5-2")))
        assertEquals(models.distinct(), models)
        // An asset that cannot be read prices no client.
        assertNull(Pricing.parse("{}").modelFor("Claude"))
    }

    @Test
    fun theAssetIsUpstreamsTableLessItsOneEmojiKey() {
        val upstream = repoFile("mcp/data/mcp-pricing-data.json").readText()
        val asset = repoFile(ASSET_PATH).readText()
        val lines = upstream.split("\n")
        val marked = lines.indices.filter { i ->
            lines[i].trim().startsWith("\"OpenClaw ") && lines[i].codePoints().anyMatch { it >= 0x1F000 }
        }
        assertEquals(1, marked.size)
        val at = marked.single()
        assertEquals("    },", lines[at + 4])
        val expected = (lines.subList(0, at) + lines.subList(at + 5, lines.size)).joinToString("\n")
        assertEquals(expected, asset)
        assertFalse(asset.codePoints().anyMatch { it in 0x1F000..0x1FAFF || it in 0x2600..0x27BF })
    }

    private companion object {
        const val ASSET_PATH = "android/app/src/main/assets/mcp-pricing-data.json"
    }
}
