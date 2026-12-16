package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.record.Pricing
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.record.UsageRange
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The control panel Overview's words: the status sentences, the usage labels, the binding and the Kill Switch. */
internal object OverviewCopy {
    /** The owner's own name for the control (item 7), so it keeps its capitals. */
    const val KILL_SWITCH = "Kill Switch"

    const val KILL_SWITCH_CAPTION =
        "Stops the agent, ends the pairing and turns FSB off in Accessibility. Volume down ×3 does the same."

    /** The caption with Volume down x3 turned off in Settings: the chord is not held, so it is not named. */
    const val KILL_SWITCH_CAPTION_NO_CHORD = "Stops the agent, ends the pairing and turns FSB off in Accessibility."

    /** Opens the vault's settings screen until the Vault tab replaces it. */
    const val SAVED_LOGINS = "Saved logins and cards"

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

    const val BOUND = "Bound. The agent can drive other apps. A touch on the screen pauses it."

    /** The binding dropped while Reconnect automatically is off: nothing retries until the owner taps [RECONNECT]. */
    const val DISCONNECTED = "Disconnected. Reconnect automatically is off."

    /** Dials the stored binding once. */
    const val RECONNECT = "Reconnect"

    /** The range chips, in order, with what each one counts. */
    val ranges: List<Pair<String, UsageRange>> =
        listOf("Today" to UsageRange.Today, "7 days" to UsageRange.Week, "30 days" to UsageRange.Month)

    val defaultRange = UsageRange.Month

    fun tokensLabel(range: UsageRange): String = "Tokens" + rangeSuffix(range)

    fun costLabel(range: UsageRange): String = "Cost" + rangeSuffix(range)

    private fun rangeSuffix(range: UsageRange): String = when (range) {
        UsageRange.Today -> " today"
        UsageRange.Week -> " (7 days)"
        UsageRange.Month -> " (30 days)"
    }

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
        else "until " + DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH).format(Instant.ofEpochMilli(expiresAt).atZone(zone))

    fun images(n: Long): String = if (n == 1L) "1 image" else UsageMeter.formatTokens(n) + " images"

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

    /** "2026-05-14" as "14 May 2026". A date that does not parse is shown as it is. */
    fun priceDate(iso: String): String =
        runCatching { DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH).format(LocalDate.parse(iso)) }.getOrElse { iso }

    private const val ESTIMATED = "Estimated on this phone: 4 characters per token for text; screenshots by 28 px patches. "

    /** Calls from an agent the phone could not map to a model: counted, and priced at nothing. */
    const val UNNAMED = "Calls from an agent this phone cannot name are counted but not priced."

    /**
     * How the numbers are estimated and priced. Only the priced models make the price claim: one is named, several
     * read as each agent's default model, as of the oldest price date among them, and with nothing counted yet the
     * table's own date. Calls the phone could not price are said to be unpriced, never covered by a list price
     * (review WR-04): those from an agent it cannot name, and any at a model the table has no price for.
     */
    fun footnote(models: Set<String>, pricing: Pricing): String {
        val priced = models.filter { pricing.rate(it) != null }
        val unpriced = models - priced.toSet()
        val sentences = mutableListOf<String>()
        val only = priced.singleOrNull()
        when {
            only != null -> sentences += "Priced at ${modelName(only)} list price" + asOf(pricing.rate(only)?.sourceDate.orEmpty())
            priced.isNotEmpty() -> sentences += EACH_AGENT + asOf(priced.mapNotNull { pricing.rate(it)?.sourceDate }.min())
            unpriced.isEmpty() -> sentences += EACH_AGENT + asOf(pricing.sourceDate)
        }
        if (UsageMeter.UNKNOWN in unpriced) sentences += UNNAMED
        val named = (unpriced - UsageMeter.UNKNOWN).sorted()
        if (named.isNotEmpty()) sentences += "Calls at ${named.joinToString(", ", transform = ::modelName)} are counted but not priced."
        return ESTIMATED + sentences.joinToString(" ")
    }

    private const val EACH_AGENT = "Priced at each agent’s default model list price"

    private fun asOf(iso: String): String = if (iso.isBlank()) "." else " as of ${priceDate(iso)}."
}
