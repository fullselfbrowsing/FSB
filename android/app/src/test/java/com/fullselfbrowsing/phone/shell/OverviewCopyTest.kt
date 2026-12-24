package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.record.Pricing
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.record.UsageRange
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/** Quick task 261216-9nc, D-02: the Overview's usage labels, binding, model names, footnote and state cards. */
class OverviewCopyTest {
    private val hour = 3_600_000L
    private val day = 24 * hour
    private val now = 1_800_000_000_000L

    @Test
    fun theBindingTileCountsWholeDaysThenWholeHours() {
        assertEquals("—", OverviewCopy.bindingValue(null, hasSecret = true, now = now))
        assertEquals("—", OverviewCopy.bindingValue(now + 10 * day, hasSecret = false, now = now))
        assertEquals("—", OverviewCopy.bindingValue(null, hasSecret = false, now = now))
        assertEquals("Expired", OverviewCopy.bindingValue(now, hasSecret = true, now = now))
        assertEquals("Expired", OverviewCopy.bindingValue(now - 1, hasSecret = true, now = now))
        // A fresh 60-day binding is a few milliseconds under 60 days by the time the panel reads it.
        assertEquals("59 d", OverviewCopy.bindingValue(now + 60 * day - 5, hasSecret = true, now = now))
        assertEquals("1 d", OverviewCopy.bindingValue(now + day, hasSecret = true, now = now))
        assertEquals("23 h", OverviewCopy.bindingValue(now + 23 * hour + hour / 2, hasSecret = true, now = now))
        assertEquals("1 h", OverviewCopy.bindingValue(now + hour / 2, hasSecret = true, now = now))
        assertEquals("1 h", OverviewCopy.bindingValue(now + 1, hasSecret = true, now = now))
    }

    @Test
    fun theBindingCaptionNamesTheDayItEnds() {
        val utc: ZoneId = ZoneOffset.UTC
        val feb14 = LocalDate.of(2027, 2, 14).atTime(9, 30).toInstant(ZoneOffset.UTC).toEpochMilli()
        val before = feb14 - 30 * day
        assertEquals("until 14 Feb", OverviewCopy.bindingCaption(feb14, hasSecret = true, now = before, zone = utc))
        assertEquals("", OverviewCopy.bindingCaption(feb14, hasSecret = false, now = before, zone = utc))
        assertEquals("", OverviewCopy.bindingCaption(null, hasSecret = true, now = before, zone = utc))
        assertEquals("", OverviewCopy.bindingCaption(feb14, hasSecret = true, now = feb14, zone = utc))
    }

    @Test
    fun theLabelsFollowTheRangeAndThirtyDaysIsTheDefault() {
        assertEquals("Tokens today", OverviewCopy.tokensLabel(UsageRange.Today))
        assertEquals("Cost today", OverviewCopy.costLabel(UsageRange.Today))
        assertEquals("Tokens (7 days)", OverviewCopy.tokensLabel(UsageRange.Week))
        assertEquals("Cost (7 days)", OverviewCopy.costLabel(UsageRange.Week))
        assertEquals("Tokens (30 days)", OverviewCopy.tokensLabel(UsageRange.Month))
        assertEquals("Cost (30 days)", OverviewCopy.costLabel(UsageRange.Month))
        assertEquals(listOf("Today", "7 days", "30 days"), OverviewCopy.ranges.map { it.first })
        assertEquals(listOf(UsageRange.Today, UsageRange.Week, UsageRange.Month), OverviewCopy.ranges.map { it.second })
        assertEquals(UsageRange.Month, OverviewCopy.defaultRange)
    }

    @Test
    fun theRecordingsReadInMegabytesOfTheLimit() {
        val mb = 1024L * 1024
        assertEquals("0 MB", OverviewCopy.storage(0))
        // Anything kept at all shows.
        assertEquals("0.1 MB", OverviewCopy.storage(1))
        assertEquals("1.4 MB", OverviewCopy.storage((1.4 * mb).toLong()))
        assertEquals("2 MB", OverviewCopy.storage(2 * mb))
        assertEquals("99.9 MB", OverviewCopy.storage((99.9 * mb).toLong()))
        assertEquals("255 MB", OverviewCopy.storage(256 * mb - 1))
        assertEquals("256 MB", OverviewCopy.storage(256 * mb))
        assertEquals("of 512 MB", OverviewCopy.storageLimit(512))
    }

    @Test
    fun modelIdsReadAsPeopleWriteThem() {
        assertEquals("Claude Opus 4.7", OverviewCopy.modelName("claude-opus-4-7"))
        assertEquals("Claude Opus 5", OverviewCopy.modelName("claude-opus-5"))
        assertEquals("Claude Opus 5.5", OverviewCopy.modelName("claude-opus-5-5"))
        assertEquals("Claude Haiku 4.5", OverviewCopy.modelName("claude-haiku-4-5-20251001"))
        assertEquals("GPT-5.5", OverviewCopy.modelName("gpt-5.5"))
        assertEquals("Gemini 3.1 Pro", OverviewCopy.modelName("gemini-3.1-pro"))
        assertEquals("Grok 4.3", OverviewCopy.modelName("grok-4.3"))
    }

    @Test
    fun theFootnoteSaysWhenACallCouldNotBePriced() {
        val pricing = Pricing.parse(repoFile(ASSET_PATH).readText())
        assertEquals("Tokens and pricing are approximate.", OverviewCopy.footnote(emptySet(), pricing))
        assertEquals(OverviewCopy.APPROXIMATE, OverviewCopy.footnote(setOf("claude-opus-4-7", "gpt-5.5"), pricing))
        // Review WR-04: calls the phone could not price cost $0, and the line says so, alone or beside priced ones.
        val unpriced = "Approximate. Unnamed agents aren’t priced."
        assertEquals(unpriced, OverviewCopy.footnote(setOf(UsageMeter.UNKNOWN), pricing))
        assertEquals(unpriced, OverviewCopy.footnote(setOf("claude-opus-5-5", UsageMeter.UNKNOWN), pricing))
        // A model the table has no price for, and a table that did not load.
        assertEquals(unpriced, OverviewCopy.footnote(setOf("claude-opus-9"), pricing))
        assertEquals(unpriced, OverviewCopy.footnote(setOf("claude-opus-4-7"), Pricing.parse("{}")))
    }

    @Test
    fun aStoredBindingWithTimeLeftWhileFsbIsOffIsPairedNotUnpaired() {
        // Review IN-01: the service reconnects with such a binding once FSB is on, as its own check allows.
        assertEquals("Paired, but FSB is off in Accessibility. Turn it on to reconnect.", OverviewCopy.PAIRED_BUT_OFF)
        assertTrue(OverviewCopy.pairedButOff(bound = false, serviceOn = false, expiresAt = now + day, hasSecret = true, now = now))
        assertTrue(OverviewCopy.pairedButOff(bound = false, serviceOn = false, expiresAt = null, hasSecret = true, now = now))
        // No secret, as after a Kill, which keeps the expiry; or a binding that has run out.
        assertFalse(OverviewCopy.pairedButOff(bound = false, serviceOn = false, expiresAt = now + day, hasSecret = false, now = now))
        assertFalse(OverviewCopy.pairedButOff(bound = false, serviceOn = false, expiresAt = now, hasSecret = true, now = now))
        assertFalse(OverviewCopy.pairedButOff(bound = false, serviceOn = false, expiresAt = now - 1, hasSecret = true, now = now))
        // Bound, or the service on and about to reconnect: not off.
        assertFalse(OverviewCopy.pairedButOff(bound = true, serviceOn = false, expiresAt = now + day, hasSecret = true, now = now))
        assertFalse(OverviewCopy.pairedButOff(bound = false, serviceOn = true, expiresAt = now + day, hasSecret = true, now = now))
        assertFalse(OverviewCopy.pairedButOff(bound = true, serviceOn = true, expiresAt = now + day, hasSecret = true, now = now))
    }

    @Test
    fun killSaysWhatItDoesAndEveryStateHasItsSentence() {
        assertEquals("Kill stops the agent, ends the pairing and turns FSB off in Accessibility.", OverviewCopy.KILL_CAPTION)
        assertEquals("Not paired. Scan the pairing QR your terminal prints to bind this phone.", OverviewCopy.NOT_PAIRED)
        assertEquals("The agent is paused. Resume when you’re ready for it to act again.", OverviewCopy.PAUSED)
        // Quick task 261216-hhy, answer 8: nothing retries, so the Overview says why and offers Reconnect.
        assertEquals("Disconnected. Reconnect automatically is off.", OverviewCopy.DISCONNECTED)
        assertEquals("Reconnect", OverviewCopy.RECONNECT)
    }

    @Test
    fun oneCardShowsAndOnlyWhenTheBindingNeedsTheOwner() {
        fun card(bound: Boolean = true, interrupted: Boolean = false, reconnecting: Boolean = false, waiting: Boolean = false,
            unreachable: Boolean = false, paused: Boolean = false, pairFailed: Boolean = false) =
            overviewCard(bound, interrupted, reconnecting, waiting, unreachable, paused, pairFailed)
        assertEquals(OverviewCard.None, card())
        // It retries by itself, so there is nothing to ask.
        assertEquals(OverviewCard.None, card(reconnecting = true))
        assertEquals(OverviewCard.Disconnected, card(reconnecting = true, waiting = true, paused = true))
        assertEquals(OverviewCard.Unreachable, card(reconnecting = true, unreachable = true, pairFailed = true))
        assertEquals(OverviewCard.Paused, card(paused = true, pairFailed = true))
        assertEquals(OverviewCard.LastTryFailed, card(pairFailed = true))
        // The phone was locked under the agent: only that Resume brings it back.
        assertEquals(OverviewCard.Interrupted, card(interrupted = true, paused = true, reconnecting = true, waiting = true))
        assertEquals(OverviewCard.Unpaired, card(bound = false, pairFailed = true))
        // A wait or an address that answers again leaves no card behind.
        assertEquals(OverviewCard.None, card(waiting = true, unreachable = true))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }

    private companion object {
        const val ASSET_PATH = "android/app/src/main/assets/mcp-pricing-data.json"
    }
}
