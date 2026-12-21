package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.record.Pricing
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.record.UsageRange
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/** The Overview's words: the status sentences, the usage labels, the graph, the binding and the controls. */
internal object OverviewCopy {
    const val PAIR = "Pair"

    /** What Pair does, for TalkBack: the button has room for one word. */
    const val PAIR_SAID = "Pair a new terminal"
    const val PAUSE = "Pause"
    const val RESUME = "Resume agent"
    const val KILL = "Kill"

    const val KILL_CAPTION = "Kill stops the agent, ends the pairing and turns FSB off in Accessibility."

    const val NOT_PAIRED = "Not paired. Scan the pairing QR your terminal prints to bind this phone."

    /** A stored binding with time left while FSB is off in Accessibility (review IN-01). */
    const val PAIRED_BUT_OFF = "Paired, but FSB is off in Accessibility. Turn it on to reconnect."

    /**
     * Whether the phone holds a binding the service would reconnect with, but FSB is off in Accessibility: not bound,
     * no service, a secret, and an expiry still ahead. As the service's own reconnect check does, a binding with no
     * expiry counts.
     */
    fun pairedButOff(bound: Boolean, serviceOn: Boolean, expiresAt: Long?, hasSecret: Boolean, now: Long): Boolean =
        !bound && !serviceOn && hasSecret && (expiresAt == null || expiresAt > now)

    const val PAUSED = "The agent is paused. Resume when you’re ready for it to act again."

    /** A protected session was interrupted and FSB locked the phone (quick task 261216-j18). */
    const val INTERRUPTED =
        "The agent’s session was stopped and the phone was locked. Unlock the phone, then tap Resume agent to let the agent use it again."

    /** The binding dropped while Reconnect automatically is off: nothing retries until the owner taps [RECONNECT]. */
    const val DISCONNECTED = "Disconnected. Reconnect automatically is off."

    /** Dials the stored binding once. */
    const val RECONNECT = "Reconnect"

    const val TODAY = "Today"

    /** The range chips, in order, with what each one counts. */
    val ranges: List<Pair<String, UsageRange>> =
        listOf(TODAY to UsageRange.Today, "7 days" to UsageRange.Week, "30 days" to UsageRange.Month)

    val defaultRange = UsageRange.Month

    fun tokensLabel(range: UsageRange): String = "Tokens" + rangeSuffix(range)

    fun costLabel(range: UsageRange): String = "Cost" + rangeSuffix(range)

    private fun rangeSuffix(range: UsageRange): String = when (range) {
        UsageRange.Today -> " today"
        UsageRange.Week -> " (7 days)"
        UsageRange.Month -> " (30 days)"
    }

    const val SUCCESS_RATE = "Success rate"
    const val BINDING = "Binding"
    const val SESSION_REPLAY = "Session replay"
    const val LOADING = "Loading usage"

    /** The graph's tabs, in order. */
    val graphs: List<Pair<GraphKind, String>> =
        listOf(GraphKind.Tokens to "Tokens", GraphKind.Cost to "Cost", GraphKind.Success to SUCCESS_RATE)

    fun graphTitle(kind: GraphKind, hours: Boolean): String = when (kind) {
        GraphKind.Tokens -> if (hours) "Tokens per hour" else "Tokens per day"
        GraphKind.Cost -> if (hours) "Cost per hour" else "Cost per day"
        GraphKind.Success -> if (hours) "Success rate per hour" else "Success rate per day"
    }

    fun average(figure: String): String = "Average $figure"

    fun mostAt(hour: String): String = "Most at $hour"

    fun callsFailed(n: Long): String = when (n) {
        0L -> "None failed"
        1L -> "1 call failed"
        else -> "${UsageMeter.formatTokens(n)} calls failed"
    }

    fun tokensSaid(n: Long): String = if (n == 1L) "1 token" else UsageMeter.formatTokens(n) + " tokens"

    const val NO_CALLS = "No calls"

    fun noCalls(range: UsageRange): String = when (range) {
        UsageRange.Today -> "No calls yet today"
        UsageRange.Week -> "No calls in 7 days"
        UsageRange.Month -> "No calls in 30 days"
    }

    /** What the graph's slider moves over, for TalkBack. */
    fun graphStep(hours: Boolean): String = if (hours) "Hour" else "Day"

    private const val MB = 1024.0 * 1024

    /** What the recordings take: "0 MB", "1.4 MB", "128 MB". Anything at all is at least 0.1 MB. */
    fun storage(bytes: Long): String {
        if (bytes <= 0) return "0 MB"
        val mb = maxOf(.1, bytes / MB)
        return if (mb < 99.95) String.format(Locale.US, "%.1f MB", mb).replace(".0 ", " ") else "${mb.toInt()} MB"
    }

    fun storageLimit(mb: Int): String = "of $mb MB"

    private const val HOUR_MS = 3_600_000L
    private const val DAY_MS = 24 * HOUR_MS

    /**
     * The binding's time left: whole days, rounded down, so a fresh 60-day binding reads "59 d". Under a day it
     * reads whole hours, and never "0 h". A kill removes the secret and keeps the expiry, so no secret reads as none.
     */
    fun bindingValue(expiresAt: Long?, hasSecret: Boolean, now: Long): String = when {
        !hasSecret || expiresAt == null -> "—"
        expiresAt <= now -> "Expired"
        expiresAt - now >= DAY_MS -> "${(expiresAt - now) / DAY_MS} d"
        else -> "${maxOf(1L, (expiresAt - now) / HOUR_MS)} h"
    }

    /** "until 14 Feb" for a binding with time left, otherwise nothing. */
    fun bindingCaption(expiresAt: Long?, hasSecret: Boolean, now: Long, zone: ZoneId): String =
        if (!hasSecret || expiresAt == null || expiresAt <= now) ""
        else "until " + Dates.day(Instant.ofEpochMilli(expiresAt).atZone(zone).toLocalDate())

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

    const val APPROXIMATE = "Tokens and pricing are approximate."

    /** Calls the phone counts and cannot price: from an agent it cannot name, or at a model its table has no price for. */
    const val APPROXIMATE_UNPRICED = "Approximate. Unnamed agents aren’t priced."

    fun footnote(models: Set<String>, pricing: Pricing): String =
        if (models.any { pricing.rate(it) == null }) APPROXIMATE_UNPRICED else APPROXIMATE
}
