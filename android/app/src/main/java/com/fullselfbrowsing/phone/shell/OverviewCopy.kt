package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.record.Pricing
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.record.UsageRange
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/** The Overview's words: the status sentences, the usage labels, the graph, the binding and the controls. */
internal object OverviewCopy {
    val PAIR: String get() = words(R.string.overview_pair)

    /** What Pair does, for TalkBack: the button has room for one word. */
    val PAIR_SAID: String get() = words(R.string.overview_pair_said)
    val PAUSE: String get() = words(R.string.overview_pause)
    val RESUME: String get() = words(R.string.overview_resume)
    val KILL: String get() = words(R.string.overview_kill)

    val KILL_CAPTION: String get() = words(R.string.overview_kill_caption)

    val NOT_PAIRED: String get() = words(R.string.overview_not_paired)

    /** A stored binding with time left while FSB is off in Accessibility (review IN-01). */
    val PAIRED_BUT_OFF: String get() = words(R.string.overview_paired_but_off)

    /**
     * Whether the phone holds a binding the service would reconnect with, but FSB is off in Accessibility: not bound,
     * no service, a secret, and an expiry still ahead. As the service's own reconnect check does, a binding with no
     * expiry counts.
     */
    fun pairedButOff(bound: Boolean, serviceOn: Boolean, expiresAt: Long?, hasSecret: Boolean, now: Long): Boolean =
        !bound && !serviceOn && hasSecret && (expiresAt == null || expiresAt > now)

    val PAUSED: String get() = words(R.string.overview_paused)

    /** A protected session was interrupted and FSB locked the phone (quick task 261216-j18). */
    val INTERRUPTED: String get() = words(R.string.overview_interrupted)

    /** The binding dropped while Reconnect automatically is off: nothing retries until the owner taps [RECONNECT]. */
    val DISCONNECTED: String get() = words(R.string.overview_disconnected)

    /** Dials the stored binding once. */
    val RECONNECT: String get() = words(R.string.overview_reconnect)

    val TODAY: String get() = words(R.string.overview_today)

    /** The range chips, in order, with what each one counts. */
    val ranges: List<Pair<String, UsageRange>>
        get() = listOf(TODAY to UsageRange.Today, words(R.string.overview_range_week) to UsageRange.Week,
            words(R.string.overview_range_month) to UsageRange.Month)

    val defaultRange = UsageRange.Month

    fun tokensLabel(range: UsageRange): String = words(when (range) {
        UsageRange.Today -> R.string.overview_tokens_today
        UsageRange.Week -> R.string.overview_tokens_week
        UsageRange.Month -> R.string.overview_tokens_month
    })

    fun costLabel(range: UsageRange): String = words(when (range) {
        UsageRange.Today -> R.string.overview_cost_today
        UsageRange.Week -> R.string.overview_cost_week
        UsageRange.Month -> R.string.overview_cost_month
    })

    val SUCCESS_RATE: String get() = words(R.string.overview_success_rate)
    val BINDING: String get() = words(R.string.overview_binding)
    val SESSION_REPLAY: String get() = words(R.string.common_session_replay)
    val LOADING: String get() = words(R.string.overview_loading)

    /** The graph's tabs, in order. */
    val graphs: List<Pair<GraphKind, String>>
        get() = listOf(GraphKind.Tokens to words(R.string.overview_tokens), GraphKind.Cost to words(R.string.overview_cost),
            GraphKind.Success to SUCCESS_RATE)

    fun graphTitle(kind: GraphKind, hours: Boolean): String = words(when (kind) {
        GraphKind.Tokens -> if (hours) R.string.overview_tokens_per_hour else R.string.overview_tokens_per_day
        GraphKind.Cost -> if (hours) R.string.overview_cost_per_hour else R.string.overview_cost_per_day
        GraphKind.Success -> if (hours) R.string.overview_success_per_hour else R.string.overview_success_per_day
    })

    fun average(figure: String): String = words(R.string.overview_average, figure)

    fun mostAt(hour: String): String = words(R.string.overview_most_at, hour)

    fun callsFailed(n: Long): String =
        if (n == 0L) words(R.string.overview_none_failed) else wordsFor(R.plurals.overview_calls_failed, n, Figures.grouped(n))

    fun tokensSaid(n: Long): String = wordsFor(R.plurals.overview_tokens_said, n, Figures.grouped(n))

    val NO_CALLS: String get() = words(R.string.overview_no_calls)

    fun noCalls(range: UsageRange): String = words(when (range) {
        UsageRange.Today -> R.string.overview_no_calls_today
        UsageRange.Week -> R.string.overview_no_calls_week
        UsageRange.Month -> R.string.overview_no_calls_month
    })

    /** What the graph's slider moves over, for TalkBack. */
    fun graphStep(hours: Boolean): String = words(if (hours) R.string.overview_hour else R.string.overview_day)

    private const val MB = 1024.0 * 1024

    /** What the recordings take: "0 MB", "1.4 MB", "128 MB". Anything at all is at least 0.1 MB. */
    fun storage(bytes: Long): String {
        val mb = if (bytes <= 0) 0.0 else maxOf(.1, bytes / MB)
        return words(R.string.size_mb, if (mb < 99.95) Figures.upTo(mb, 1) else mb.toInt().toString())
    }

    fun storageLimit(mb: Int): String = words(R.string.overview_storage_of, words(R.string.size_mb, mb.toString()))

    private const val HOUR_MS = 3_600_000L
    private const val DAY_MS = 24 * HOUR_MS

    /**
     * The binding's time left: whole days, rounded down, so a fresh 60-day binding reads "59 d". Under a day it
     * reads whole hours, and never "0 h". A kill removes the secret and keeps the expiry, so no secret reads as none.
     */
    fun bindingValue(expiresAt: Long?, hasSecret: Boolean, now: Long): String = when {
        !hasSecret || expiresAt == null -> "—"
        expiresAt <= now -> words(R.string.overview_expired)
        expiresAt - now >= DAY_MS -> words(R.string.overview_days_short, (expiresAt - now) / DAY_MS)
        else -> words(R.string.overview_hours_short, maxOf(1L, (expiresAt - now) / HOUR_MS))
    }

    /** "until 14 Feb" for a binding with time left, otherwise nothing. */
    fun bindingCaption(expiresAt: Long?, hasSecret: Boolean, now: Long, zone: ZoneId): String =
        if (!hasSecret || expiresAt == null || expiresAt <= now) ""
        else words(R.string.overview_until, Dates.day(Instant.ofEpochMilli(expiresAt).atZone(zone).toLocalDate()))

    private val DATE_SUFFIX = Regex("^\\d{8}$")
    private val NUMBER = Regex("^\\d+$")

    /**
     * A model id as people write it. Claude ids join their version numbers with dots and drop a date suffix, so
     * claude-haiku-4-5-20251001 is Claude Haiku 4.5. GPT ids keep their dashes after "GPT-". Others capitalise
     * each word and keep their numbers, so gemini-3.1-pro is Gemini 3.1 Pro.
     */
    fun modelName(id: String): String {
        if (id.startsWith("claude-")) {
            val parts = id.removePrefix("claude-").split("-").filter { it.isNotEmpty() && !DATE_SUFFIX.matches(it) }
            val words = parts.filterNot { NUMBER.matches(it) }.map(::capitalised)
            val version = parts.filter { NUMBER.matches(it) }.joinToString(".")
            return (listOf("Claude") + words + listOfNotNull(version.takeIf { it.isNotEmpty() })).joinToString(" ")
        }
        if (id.startsWith("gpt-")) return "GPT-" + id.removePrefix("gpt-")
        return id.split("-").filter { it.isNotEmpty() }
            .joinToString(" ") { if (it.first().isLetter()) capitalised(it) else it }
    }

    private fun capitalised(word: String): String = word.replaceFirstChar { it.titlecase(Locale.ENGLISH) }

    val APPROXIMATE: String get() = words(R.string.overview_approximate)

    /** Calls the phone counts and cannot price: from an agent it cannot name, or at a model its table has no price for. */
    val APPROXIMATE_UNPRICED: String get() = words(R.string.overview_approximate_unpriced)

    fun footnote(models: Set<String>, pricing: Pricing): String =
        if (models.any { pricing.rate(it) == null }) APPROXIMATE_UNPRICED else APPROXIMATE
}
