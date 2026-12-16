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

/** Quick task 261216-9nc, D-02: the Overview's usage labels, binding, model names, footnote and Kill Switch copy. */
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
    fun theScreenshotCountReadsAsImages() {
        assertEquals("0 images", OverviewCopy.images(0))
        assertEquals("1 image", OverviewCopy.images(1))
        assertEquals("2 images", OverviewCopy.images(2))
        assertEquals("1,200 images", OverviewCopy.images(1200))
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
    fun thePriceDateReadsDayMonthYear() {
        assertEquals("14 May 2026", OverviewCopy.priceDate("2026-05-14"))
        assertEquals("16 Dec 2026", OverviewCopy.priceDate("2026-12-16"))
        assertEquals("not a date", OverviewCopy.priceDate("not a date"))
    }

    @Test
    fun theFootnoteNamesOnePricedModelOrEachAgentsDefault() {
        val pricing = Pricing.parse(repoFile(ASSET_PATH).readText())
        val estimated = "Estimated on this phone: 4 characters per token for text; screenshots by 28 px patches. "
        val each = "Priced at each agent’s default model list price as of 14 May 2026."
        assertEquals(estimated + "Priced at Claude Opus 4.7 list price as of 14 May 2026.",
            OverviewCopy.footnote(setOf("claude-opus-4-7"), pricing))
        assertEquals(estimated + "Priced at Claude Opus 5.5 list price as of 16 Dec 2026.",
            OverviewCopy.footnote(setOf("claude-opus-5-5"), pricing))
        assertEquals(estimated + each, OverviewCopy.footnote(setOf("claude-opus-4-7", "gpt-5.5"), pricing))
        // Nothing counted yet: the method, as of the table's own date.
        assertEquals(estimated + each, OverviewCopy.footnote(emptySet(), pricing))
        // The oldest price date among the priced models: the asset's, not the supplement's.
        assertEquals(estimated + each, OverviewCopy.footnote(setOf("claude-opus-5-5", "claude-opus-4-7"), pricing))
        for (models in listOf(emptySet(), setOf("claude-opus-4-7"), setOf("a", "b"), setOf(UsageMeter.UNKNOWN))) {
            assertTrue(OverviewCopy.footnote(models, pricing).startsWith(estimated))
        }
    }

    @Test
    fun theFootnoteNeverClaimsAListPriceForCallsItCouldNotPrice() {
        // Review WR-04: calls from an agent the phone cannot name cost $0, and the footnote says so.
        val pricing = Pricing.parse(repoFile(ASSET_PATH).readText())
        val estimated = "Estimated on this phone: 4 characters per token for text; screenshots by 28 px patches. "
        val unnamed = "Calls from an agent this phone cannot name are counted but not priced."
        assertEquals(unnamed, OverviewCopy.UNNAMED)
        // Only unnamed calls: no list price is claimed at all.
        assertEquals(estimated + unnamed, OverviewCopy.footnote(setOf(UsageMeter.UNKNOWN), pricing))
        // One priced model beside them: that model is named, and the unpriced share is said to be unpriced.
        assertEquals(estimated + "Priced at Claude Opus 5.5 list price as of 16 Dec 2026. " + unnamed,
            OverviewCopy.footnote(setOf("claude-opus-5-5", UsageMeter.UNKNOWN), pricing))
        assertEquals(estimated + "Priced at each agent’s default model list price as of 14 May 2026. " + unnamed,
            OverviewCopy.footnote(setOf("claude-opus-4-7", "gpt-5.5", UsageMeter.UNKNOWN), pricing))
        // A model the table has no price for is named as unpriced, not called an agent the phone cannot name.
        assertEquals(estimated + "Priced at Claude Opus 4.7 list price as of 14 May 2026. Calls at Claude Opus 9 are counted but not priced.",
            OverviewCopy.footnote(setOf("claude-opus-4-7", "claude-opus-9"), pricing))
        // A pricing asset that did not load prices nothing, and the line says only that.
        val empty = Pricing.parse("{}")
        assertEquals(estimated + unnamed, OverviewCopy.footnote(setOf(UsageMeter.UNKNOWN), empty))
        for (models in listOf(setOf(UsageMeter.UNKNOWN), setOf("claude-opus-5-5", UsageMeter.UNKNOWN))) {
            assertTrue(OverviewCopy.footnote(models, pricing).endsWith(unnamed))
        }
        assertFalse(OverviewCopy.footnote(setOf(UsageMeter.UNKNOWN), pricing).contains("Priced at"))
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
    fun theKillSwitchKeepsTheOwnersNameAndSaysWhatItDoes() {
        assertEquals("Kill Switch", OverviewCopy.KILL_SWITCH)
        assertEquals("Stops the agent, ends the pairing and turns FSB off in Accessibility. Volume down ×3 does the same.",
            OverviewCopy.KILL_SWITCH_CAPTION)
        assertEquals("Saved logins and cards", OverviewCopy.SAVED_LOGINS)
        assertEquals("Not paired. Scan the pairing QR your terminal prints to bind this phone.", OverviewCopy.NOT_PAIRED)
        assertEquals("The agent is paused. Resume when you’re ready for it to act again.", OverviewCopy.PAUSED)
        assertEquals("Bound. The agent can drive other apps. A touch on the screen pauses it.", OverviewCopy.BOUND)
    }

    @Test
    fun withReconnectOffTheOverviewSaysDisconnectedAndTheCaptionFollowsTheVolumeSwitch() {
        // Quick task 261216-hhy, answer 8: nothing retries, so the Overview says why and offers Reconnect.
        assertEquals("Disconnected. Reconnect automatically is off.", OverviewCopy.DISCONNECTED)
        assertEquals("Reconnect", OverviewCopy.RECONNECT)
        // With Volume down x3 off the chord is not held, so the caption does not name it.
        assertFalse(OverviewCopy.KILL_SWITCH_CAPTION_NO_CHORD.contains("Volume"))
        assertTrue(OverviewCopy.KILL_SWITCH_CAPTION.startsWith(OverviewCopy.KILL_SWITCH_CAPTION_NO_CHORD))
        assertEquals("Stops the agent, ends the pairing and turns FSB off in Accessibility.", OverviewCopy.KILL_SWITCH_CAPTION_NO_CHORD)
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }

    private companion object {
        const val ASSET_PATH = "android/app/src/main/assets/mcp-pricing-data.json"
    }
}
