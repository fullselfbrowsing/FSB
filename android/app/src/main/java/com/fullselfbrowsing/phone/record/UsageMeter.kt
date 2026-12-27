package com.fullselfbrowsing.phone.record

import android.content.Context
import java.util.Locale
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * What one image costs a Claude model, by Anthropic's reference rule ("How Claude resizes and pads images",
 * platform.claude.com/docs/en/build-with-claude/vision-coordinates). The image is shrunk to the largest
 * aspect-preserving size within the tier's edge and token limits, and then costs ceil(w/28) x ceil(h/28).
 *
 * The Vision docs table prints 1269x952 for a 2000x1500 image on the standard tier. The reference code, ported
 * here, gives 1270x952: rint(1270 / 1.3333) is rint(952.5), which rounds half to even. Both cost 1,564 tokens.
 */
internal object VisionTokens {
    data class Tier(val maxEdge: Int, val maxTokens: Int)

    val STANDARD = Tier(1568, 1568)
    val HIGH_RESOLUTION = Tier(2576, 4784)
    private val CLAUDE = Regex("^claude-[a-z]+-(\\d+)(?:-(\\d{1,2}))?(?:-\\d{8})?$")

    fun count(w: Int, h: Int): Int = ((w + 27) / 28) * ((h + 27) / 28)

    private fun fits(w: Int, h: Int, t: Tier): Boolean =
        (w + 27) / 28 * 28 <= t.maxEdge && (h + 27) / 28 * 28 <= t.maxEdge && count(w, h) <= t.maxTokens

    fun resized(w: Int, h: Int, tier: Tier): Pair<Int, Int> {
        if (fits(w, h, tier)) return w to h
        if (h > w) {
            val (rh, rw) = resized(h, w, tier)
            return rw to rh
        }
        val aspect = w.toDouble() / h
        // The short edge rounds half to even (Math.rint), as the live API does at exact .5 ties.
        fun short(long: Int) = maxOf(Math.rint(long / aspect).toInt(), 1)
        var lo = 1
        var hi = w
        while (lo + 1 < hi) {
            val mid = (lo + hi) / 2
            if (fits(mid, short(mid), tier)) lo = mid else hi = mid
        }
        return lo to short(lo)
    }

    /** "Claude 4.7 and later" by model id: claude-<family>-<major>[-<minor>][-<yyyymmdd>]. Anything else is standard. */
    fun tierFor(model: String): Tier {
        val match = CLAUDE.find(model) ?: return STANDARD
        val major = match.groupValues[1].toIntOrNull() ?: return STANDARD
        val minor = match.groupValues[2].toIntOrNull() ?: 0
        return if (major > 4 || (major == 4 && minor >= 7)) HIGH_RESOLUTION else STANDARD
    }
}

private val SOF = setOf(0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF)
private const val BOUNDS_PREFIX = 16_384

/**
 * Width to height from the first frame marker of base64 JPEG data, or null when it is not a JPEG. A prefix is
 * decoded first. The whole string is decoded once more only when the prefix ran out before the frame marker, never
 * when the prefix already shows it is not a JPEG (review IN-05).
 */
internal fun jpegBounds(base64: String): Pair<Int, Int>? {
    val prefix = minOf(base64.length, BOUNDS_PREFIX) / 4 * 4
    return when (val head = sofBounds(decodeBase64(base64.substring(0, prefix)) ?: return null)) {
        is FrameScan.Found -> head.w to head.h
        FrameScan.NotJpeg -> null
        FrameScan.NeedMore ->
            if (prefix < base64.length) (decodeBase64(base64)?.let(::sofBounds) as? FrameScan.Found)?.let { it.w to it.h }
            else null
    }
}

private fun decodeBase64(text: String): ByteArray? =
    try {
        java.util.Base64.getDecoder().decode(text)
    } catch (_: IllegalArgumentException) {
        null
    }

/** What reading JPEG bytes up to the frame header found. */
internal sealed interface FrameScan {
    data class Found(val w: Int, val h: Int) : FrameScan

    /** The bytes ran out first: more of the image may still hold the frame header. */
    data object NeedMore : FrameScan

    /** Not a JPEG, or a scan or the end of the image came before any frame header: more bytes cannot help. */
    data object NotJpeg : FrameScan
}

internal fun sofBounds(b: ByteArray): FrameScan {
    fun u(i: Int) = b[i].toInt() and 0xFF
    if ((b.isNotEmpty() && u(0) != 0xFF) || (b.size > 1 && u(1) != 0xD8)) return FrameScan.NotJpeg
    if (b.size < 4) return FrameScan.NeedMore
    var i = 2
    while (i + 3 < b.size) {
        if (u(i) != 0xFF) return FrameScan.NotJpeg
        while (i < b.size && u(i) == 0xFF) i++
        if (i >= b.size) return FrameScan.NeedMore
        val marker = u(i++)
        if (marker == 0x01 || marker in 0xD0..0xD7) continue
        // The scan or the end of the image: no frame header came first.
        if (marker == 0xD9 || marker == 0xDA) return FrameScan.NotJpeg
        if (i + 1 >= b.size) return FrameScan.NeedMore
        val length = (u(i) shl 8) or u(i + 1)
        if (length < 2) return FrameScan.NotJpeg
        if (marker in SOF) {
            if (i + 6 >= b.size) return FrameScan.NeedMore
            return FrameScan.Found((u(i + 5) shl 8) or u(i + 6), (u(i + 3) shl 8) or u(i + 4))
        }
        i += length
    }
    return FrameScan.NeedMore
}

/**
 * List prices per million tokens: FSB's own table (`mcp-pricing-data.json`, vendored as an asset) and a phone-side
 * supplement of current Claude models. [modelFor] maps an MCP client's label to its default model, as FSB does.
 */
class Pricing internal constructor(
    val sourceDate: String,
    private val rows: Map<String, Rate>,
    private val clients: Map<String, String>,
) {
    data class Rate(val inputPerMTok: Double, val outputPerMTok: Double, val sourceDate: String)

    /** The asset's row, else the supplement's, else null. */
    fun rate(model: String): Rate? = rows[model] ?: SUPPLEMENT[model]

    /**
     * The client's default model from `client_default_model`, or null. An exact key first, then the key and the
     * label compared by their ASCII letters and digits only, so "OpenClaw" followed by any symbol is still OpenClaw.
     */
    fun modelFor(client: String?): String? {
        if (client.isNullOrBlank()) return null
        clients[client]?.let { return it }
        val wanted = letters(client)
        if (wanted.isEmpty()) return null
        return clients.entries.firstOrNull { letters(it.key) == wanted }?.value
    }

    /** What [input] and [output] tokens cost at [model]'s list price, or 0.0 for a model with no price. */
    fun cost(model: String, input: Long, output: Long): Double {
        val rate = rate(model) ?: return 0.0
        return input / 1e6 * rate.inputPerMTok + output / 1e6 * rate.outputPerMTok
    }

    /** Every model with a price, the asset's and the supplement's, for a later "Price as" choice. */
    fun models(): List<String> = (rows.keys + SUPPLEMENT.keys).toSortedSet().toList()

    companion object {
        const val SUPPLEMENT_DATE = "2026-12-16"

        /**
         * Current Claude models the vendored table predates, checked against
         * platform.claude.com/docs/en/about-claude/pricing on [SUPPLEMENT_DATE]. Haiku 5.5 costs more for a prompt
         * over 100,000 tokens ($0.50 / $2.50); the meter uses its base rate, and the footnote says list price.
         */
        private val SUPPLEMENT: Map<String, Rate> = linkedMapOf(
            "claude-opus-5-5" to Rate(4.0, 20.0, SUPPLEMENT_DATE),
            "claude-opus-5" to Rate(5.0, 25.0, SUPPLEMENT_DATE),
            "claude-opus-4-8" to Rate(5.0, 25.0, SUPPLEMENT_DATE),
            "claude-sonnet-5-5" to Rate(2.0, 10.0, SUPPLEMENT_DATE),
            "claude-sonnet-5" to Rate(2.0, 10.0, SUPPLEMENT_DATE),
            "claude-haiku-5-5" to Rate(0.10, 0.50, SUPPLEMENT_DATE),
            "claude-fable-5-2" to Rate(8.0, 40.0, SUPPLEMENT_DATE),
        )

        private fun letters(text: String): String =
            text.lowercase(Locale.ROOT).filter { it in 'a'..'z' || it in '0'..'9' }

        fun parse(json: String): Pricing {
            val root = JSONObject(json)
            val date = root.optString("pricing_source_date", "")
            val rows = LinkedHashMap<String, Rate>()
            root.optJSONObject("model_pricing")?.let { table ->
                for (id in table.keys()) {
                    val row = table.optJSONObject(id) ?: continue
                    val input = row.optDouble("input_per_mtok")
                    val output = row.optDouble("output_per_mtok")
                    if (input.isNaN() || output.isNaN()) continue
                    rows[id] = Rate(input, output, row.optString("source_date", date))
                }
            }
            val clients = LinkedHashMap<String, String>()
            root.optJSONObject("client_default_model")?.let { table ->
                for (label in table.keys()) {
                    val model = table.optJSONObject(label)?.optString("model", "").orEmpty()
                    if (model.isNotEmpty()) clients[label] = model
                }
            }
            return Pricing(date, rows, clients)
        }
    }
}

enum class UsageRange(val days: Int) { Today(1), Week(7), Month(30) }

/**
 * Usage over a range, named from the model's side. [textIn] is the To agent text: the results this phone sent,
 * which the model reads. [textOut] is the From agent text: the requests this phone received, which the model wrote.
 * The voice autopilot's share is all its model read and wrote. [models] are those priced by a table, so not the voice's.
 */
data class UsageTotals(
    val textIn: Long,
    val textOut: Long,
    val imageTokens: Long,
    val screenshots: Long,
    val requests: Long,
    val ok: Long,
    val costUsd: Double,
    val models: Set<String>,
) {
    val tokens: Long get() = textIn + textOut + imageTokens
}

/** One day's usage, or one hour's of today, for the Overview's graph. [start] is when the day or the hour begins. */
data class UsagePoint(val start: LocalDateTime, val tokens: Long, val costUsd: Double, val requests: Long, val ok: Long)

/**
 * Tokens and cost of the agent's calls, counted on this phone at the bridge and kept per local day and model.
 *
 * The bridge reports each request frame ([inbound]) and each result it sent ([resultSent]). Text costs one token
 * per 4 characters. A screenshot costs what [VisionTokens] says for the model in effect. Cost is the model's
 * input, the To agent text and screenshot tokens, at the input rate, plus its output, the From agent text, at
 * the output rate.
 *
 * The voice autopilot has no terminal and no frames on the socket. It has a bucket of its own, [VOICE], with nothing in it
 * that is guessed: the tokens and the price OpenRouter named with each reply ([voiceReply]), and the actions of its
 * tasks ([voiceCall]).
 *
 * The store is read once, here, and pruned; after that the meter only writes, until the owner resets it. Bucket
 * keys hold a model id from the pricing tables, [UNKNOWN] or [VOICE], never a label an agent sent. Nothing a request or
 * a result says is kept.
 */
class UsageMeter(
    private val store: UsageStore,
    val pricing: Pricing,
    private val clock: () -> Long = System::currentTimeMillis,
    private val zone: () -> ZoneId = { ZoneId.systemDefault() },
) {
    private class Bucket(
        var textIn: Long = 0,
        var textOut: Long = 0,
        var imageTokens: Long = 0,
        var screenshots: Long = 0,
        var requests: Long = 0,
        var ok: Long = 0,
        /** What was billed, in the voice's bucket. The others are priced from their tokens. */
        var usd: Double = 0.0,
    ) {
        fun json(): String =
            "{\"textIn\":$textIn,\"textOut\":$textOut,\"imageTokens\":$imageTokens," +
                "\"screenshots\":$screenshots,\"requests\":$requests,\"ok\":$ok" + (if (usd > 0) ",\"usd\":$usd}" else "}")

        companion object {
            /** An unreadable value, or field, counts as zero. */
            fun parse(text: String): Bucket {
                val o = runCatching { JSONObject(text) }.getOrNull() ?: return Bucket()
                fun n(name: String) = maxOf(0L, o.optLong(name, 0L))
                val usd = o.optDouble("usd", 0.0).takeIf { it.isFinite() && it > 0 } ?: 0.0
                return Bucket(n("textIn"), n("textOut"), n("imageTokens"), n("screenshots"), n("requests"), n("ok"), usd)
            }
        }
    }

    private data class Slot(val day: LocalDate, val model: String) {
        val key: String get() = "d/$day/$model"
    }

    /** One hour of one day. Only today's are kept: a day's own bucket already holds what its hours add up to. */
    private data class HourSlot(val day: LocalDate, val hour: Int, val model: String) {
        val key: String get() = "h/$day/${hour.toString().padStart(2, '0')}/$model"
    }

    private val buckets = HashMap<Slot, Bucket>()
    private val hours = HashMap<HourSlot, Bucket>()
    private var priceAsModel: String? = null
    private var lastModel: String? = null
    private var prunedDay: LocalDate? = null

    private class Asked(val client: String?, val model: String)

    /** Request id to who asked and the model it was priced at, so its result counts as the same. The oldest goes past 256. */
    private val pending = object : LinkedHashMap<String, Asked>() {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Asked>?): Boolean = size > MAX_PENDING
    }

    /**
     * Told of every request and result as it is counted, with its client's label or null, that client's own default
     * model or [UNKNOWN], and the tokens the model read and wrote. For the anonymous usage beats (quick task
     * 261221-8yq). "Price as" is the owner's choice for this phone's own costs, so it is never the model told here.
     * The meter's own days, and Reset usage metrics, know nothing of it.
     */
    @Volatile
    var onCounted: ((client: String?, model: String, modelInput: Long, modelOutput: Long) -> Unit)? = null

    private val changes = MutableStateFlow(0L)

    /** Moves on after every write, for the Overview to recompute its totals. */
    val version: StateFlow<Long> = changes.asStateFlow()

    init {
        for ((key, value) in store.read()) {
            if (key == PRICE_AS) {
                priceAsModel = value.trim().takeIf { it.isNotEmpty() }
                continue
            }
            val hour = hourSlotOf(key)
            if (hour != null) {
                hours[hour] = Bucket.parse(value)
                continue
            }
            val slot = slotOf(key) ?: continue
            buckets[slot] = Bucket.parse(value)
        }
        prune(today())
    }

    /** A request frame the phone received: the From agent text. Pings, pongs and the pairing are not agent calls. */
    @Synchronized
    fun inbound(id: String?, type: String, chars: Int, client: String?) {
        if (type == "mcp:ping" || type == "mcp:pong" || type == "device:paired") return
        val model = modelInEffect(client)
        val text = textTokens(chars)
        add(model) { textOut += text }
        if (id != null) pending[id] = Asked(client, model)
        runCatching { onCounted?.invoke(client, reportedModel(client), 0, text) }
    }

    /**
     * A result the phone sent: the To agent text, less the screenshot's base64, plus the screenshot at its model's
     * tier when [image] is a JPEG. One request, and one success when [success].
     */
    @Synchronized
    fun resultSent(id: String, success: Boolean, json: String, image: String?) {
        val asked = pending.remove(id)
        val model = asked?.model ?: knownPriceAs() ?: lastModel ?: UNKNOWN
        val text = textTokens(maxOf(0, json.length - (image?.length ?: 0)))
        val shot = image?.let(::jpegBounds)?.let { (w, h) ->
            val (rw, rh) = VisionTokens.resized(w, h, VisionTokens.tierFor(model))
            VisionTokens.count(rw, rh).toLong()
        }
        add(model) {
            textIn += text
            if (shot != null) {
                screenshots += 1
                imageTokens += shot
            }
            requests += 1
            if (success) ok += 1
        }
        runCatching { onCounted?.invoke(asked?.client, reportedModel(asked?.client), text + (shot ?: 0), 0) }
    }

    /**
     * One reply of OpenRouter to the voice autopilot: a step of a task, the sorting of what was heard, or a sentence
     * written down. [input] and [output] are the provider's own count, and [usd] is what it billed, so "Price as" has no
     * say in it. [onCounted] is not told: the anonymous beats are of connected agents, and a voice task has a report of
     * its own.
     */
    @Synchronized
    fun voiceReply(input: Long, output: Long, usd: Double) {
        if (input <= 0 && output <= 0 && !(usd > 0)) return
        add(VOICE) {
            textIn += maxOf(0, input)
            textOut += maxOf(0, output)
            if (usd > 0 && usd.isFinite()) this.usd += usd
        }
    }

    /** One action of a voice task that the phone answered: one request, and one success when [success]. */
    @Synchronized
    fun voiceCall(success: Boolean) = add(VOICE) {
        requests += 1
        if (success) ok += 1
    }

    /** The buckets of the last [range] local days, today included, priced per model. */
    @Synchronized
    fun totals(range: UsageRange): UsageTotals {
        val today = today()
        val first = today.minusDays(range.days - 1L)
        var textIn = 0L
        var textOut = 0L
        var imageTokens = 0L
        var screenshots = 0L
        var requests = 0L
        var ok = 0L
        var cost = 0.0
        val models = LinkedHashSet<String>()
        for ((slot, b) in buckets) {
            if (slot.day.isBefore(first) || slot.day.isAfter(today)) continue
            textIn += b.textIn
            textOut += b.textOut
            imageTokens += b.imageTokens
            screenshots += b.screenshots
            requests += b.requests
            ok += b.ok
            cost += cost(slot.model, b)
            if (slot.model != VOICE) models += slot.model
        }
        return UsageTotals(textIn, textOut, imageTokens, screenshots, requests, ok, cost, models)
    }

    /**
     * The same days as [totals], oldest first and one point each, a day with no calls included. For
     * [UsageRange.Today] it is today's hours up to the present one. Calls counted before the hours were kept are in
     * today's total and in no hour.
     */
    @Synchronized
    fun series(range: UsageRange): List<UsagePoint> {
        val now = Instant.ofEpochMilli(clock()).atZone(zone()).toLocalDateTime()
        val today = now.toLocalDate()
        if (range == UsageRange.Today) {
            val todays = hours.filterKeys { it.day == today }
            // A phone that has just moved west holds hours that have not come yet here.
            val last = maxOf(now.hour, todays.keys.maxOfOrNull { it.hour } ?: 0)
            return (0..last).map { hour ->
                point(today.atTime(hour, 0), todays.filterKeys { it.hour == hour }.map { it.key.model to it.value })
            }
        }
        return (range.days - 1 downTo 0).map { back ->
            val day = today.minusDays(back.toLong())
            point(day.atStartOfDay(), buckets.filterKeys { it.day == day }.map { it.key.model to it.value })
        }
    }

    private fun point(start: LocalDateTime, parts: List<Pair<String, Bucket>>) = UsagePoint(start,
        tokens = parts.sumOf { (_, b) -> b.textIn + b.textOut + b.imageTokens },
        costUsd = parts.sumOf { (model, b) -> cost(model, b) },
        requests = parts.sumOf { (_, b) -> b.requests },
        ok = parts.sumOf { (_, b) -> b.ok })

    private fun cost(model: String, b: Bucket): Double =
        if (model == VOICE) b.usd else pricing.cost(model, b.textIn + b.imageTokens, b.textOut)

    /** The model the owner chose to price every call at, or null for each client's default. */
    @Synchronized
    fun priceAs(): String? = priceAsModel

    /** Sets or, with null or blank, clears the "Price as" model. A model with no price is kept and not used. */
    @Synchronized
    fun setPriceAs(model: String?) {
        val chosen = model?.trim()?.takeIf { it.isNotEmpty() }
        priceAsModel = chosen
        if (chosen == null) store.remove(listOf(PRICE_AS)) else store.write(PRICE_AS, chosen)
        changes.value = changes.value + 1
    }

    /**
     * Forgets every day's usage. The store is read again for this, so a day bucket the meter could not parse goes
     * too. The "Price as" model stays, as do the requests still waiting for their result, which then count from zero.
     */
    @Synchronized
    fun reset() {
        buckets.clear()
        hours.clear()
        store.remove(store.read().keys.filter { KEY.matches(it) || HOUR_KEY.matches(it) })
        changes.value = changes.value + 1
    }

    /** The client's default model when it has a price, as FSB's `estimateMcpCost` resolves a call that names no model. */
    private fun reportedModel(client: String?): String =
        pricing.modelFor(client)?.takeIf { pricing.rate(it) != null && MODEL.matches(it) } ?: UNKNOWN

    private fun knownPriceAs(): String? = priceAsModel?.takeIf { pricing.rate(it) != null && MODEL.matches(it) }

    /** The stored "Price as" model when it has a price; else the client's default; else the last one; else unknown. */
    private fun modelInEffect(client: String?): String {
        knownPriceAs()?.let { return it }
        pricing.modelFor(client)?.takeIf { MODEL.matches(it) }?.let {
            lastModel = it
            return it
        }
        return lastModel ?: UNKNOWN
    }

    private inline fun add(model: String, change: Bucket.() -> Unit) {
        val now = Instant.ofEpochMilli(clock()).atZone(zone())
        val day = now.toLocalDate()
        if (day != prunedDay) prune(day)
        val slot = Slot(day, model)
        val bucket = buckets.getOrPut(slot) { Bucket() }
        bucket.change()
        store.write(slot.key, bucket.json())
        val hour = HourSlot(day, now.hour, model)
        val inHour = hours.getOrPut(hour) { Bucket() }
        inHour.change()
        store.write(hour.key, inHour.json())
        changes.value = changes.value + 1
    }

    /** Takes away every day before the 30 that end today, and the hours of every day but today. */
    private fun prune(today: LocalDate) {
        prunedDay = today
        val oldest = today.minusDays(KEEP_DAYS - 1L)
        val stale = buckets.keys.filter { it.day.isBefore(oldest) }
        val staleHours = hours.keys.filter { it.day != today }
        if (stale.isEmpty() && staleHours.isEmpty()) return
        stale.forEach { buckets.remove(it) }
        staleHours.forEach { hours.remove(it) }
        store.remove(stale.map { it.key } + staleHours.map { it.key })
    }

    private fun today(): LocalDate = Instant.ofEpochMilli(clock()).atZone(zone()).toLocalDate()

    companion object {
        const val PREFS = "phone-usage"
        const val PRICE_AS = "priceAs"
        const val UNKNOWN = "unknown"

        /** The voice autopilot's bucket. No model has this name. */
        const val VOICE = "voice"
        const val ASSET = "mcp-pricing-data.json"
        private const val KEEP_DAYS = 30
        private const val MAX_PENDING = 256
        private val MODEL = Regex("^[a-z0-9.-]+$")
        private val KEY = Regex("^d/(\\d{4}-\\d{2}-\\d{2})/([a-z0-9.-]+)$")
        private val HOUR_KEY = Regex("^h/(\\d{4}-\\d{2}-\\d{2})/(\\d{2})/([a-z0-9.-]+)$")

        @Volatile
        var current: UsageMeter? = null
            private set

        private fun slotOf(key: String): Slot? {
            val match = KEY.matchEntire(key) ?: return null
            val day = runCatching { LocalDate.parse(match.groupValues[1]) }.getOrNull() ?: return null
            return Slot(day, match.groupValues[2])
        }

        private fun hourSlotOf(key: String): HourSlot? {
            val match = HOUR_KEY.matchEntire(key) ?: return null
            val day = runCatching { LocalDate.parse(match.groupValues[1]) }.getOrNull() ?: return null
            val hour = match.groupValues[2].toInt().takeIf { it in 0..23 } ?: return null
            return HourSlot(day, hour, match.groupValues[3])
        }

        /**
         * The process's one meter, over the `phone-usage` prefs and the vendored pricing asset. It reads the store
         * and prunes before it returns, so call it off the main thread, never from composition. A pricing asset
         * that cannot be read prices nothing.
         */
        @Synchronized
        fun install(context: Context): UsageMeter {
            current?.let { return it }
            val app = context.applicationContext ?: context
            val pricing = runCatching {
                Pricing.parse(app.assets.open(ASSET).use { it.readBytes().toString(Charsets.UTF_8) })
            }.getOrElse { Pricing.parse("{}") }
            val meter = UsageMeter(PrefsUsageStore(app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)), pricing)
            current = meter
            return meter
        }

        /**
         * Saves the "Price as" model from Settings: null or blank is each agent's default. It applies to calls from
         * now on. With a meter installed it goes through [setPriceAs]; before that it is written to the store, which
         * the meter reads when it is installed. An unchanged value writes nothing.
         *
         * Call it off the main thread, as [install]: with no meter installed it reads the `phone-usage` prefs, and
         * it waits on the companion's lock, which [install] holds while it reads the pricing asset and the store.
         */
        @Synchronized
        fun savePriceAs(context: Context, model: String?) {
            val chosen = model?.trim()?.takeIf { it.isNotEmpty() }
            val meter = current
            if (meter != null) {
                if (chosen != meter.priceAs()) meter.setPriceAs(chosen)
                return
            }
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val stored = prefs.getString(PRICE_AS, null)?.trim()?.takeIf { it.isNotEmpty() }
            if (chosen == stored) return
            if (chosen == null) prefs.edit().remove(PRICE_AS).apply() else prefs.edit().putString(PRICE_AS, chosen).apply()
        }

        /** Tests only: puts a meter in place, or takes it away with null. */
        @Synchronized
        internal fun use(meter: UsageMeter?) {
            current = meter
        }

        /** One token per 4 characters, rounded up. */
        fun textTokens(chars: Int): Long = if (chars <= 0) 0L else (chars.toLong() + 3) / 4
    }
}
