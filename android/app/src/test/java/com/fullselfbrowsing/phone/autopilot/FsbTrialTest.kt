package com.fullselfbrowsing.phone.autopilot

import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.voice.Transcription
import java.io.File
import java.io.IOException
import java.time.Instant
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The FSB free trial on the phone: its id, what the server says of it, and the contract the two share. D-17. */
class FsbTrialTest {
    private val prefs = MemoryPrefs()
    private var now = Instant.parse("2026-12-26T12:00:00Z").toEpochMilli()
    private val sent = mutableListOf<Request>()
    private var answer: () -> Pair<Int, String> = { throw IOException("offline") }
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        sent += chain.request()
        val (status, body) = answer()
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("m").body(body.toResponseBody()).build()
    }.build()
    private val made = "0f8fad5b-d9cb-469f-a165-70867728950e"
    private val trial = trial()

    private fun trial(prefs: SharedPreferences = this.prefs, mint: () -> String = { made }) = FsbTrial(prefs, http, { now }, mint)

    /** [endsAt]: the server names no last day. A date here is one an older server would have given. */
    private fun status(state: String, used: Double = 0.0, limit: Double = 1.0, endsAt: String? = null, pausedUntil: String? = null): Pair<Int, String> {
        fun text(value: String?) = value?.let { "\"$it\"" } ?: "null"
        return 200 to """{"ok":true,"state":"$state","usedUsd":$used,"limitUsd":$limit,"days":30,"startedAt":null,"endsAt":${text(endsAt)},"pausedUntil":${text(pausedUntil)},"chatModel":"a/b","speechModel":"c/d"}"""
    }

    private fun refusal(reason: String) = 402 to """{"ok":false,"reason":"$reason","httpStatus":402,"resetsAt":null,"retryAfterMs":null,"error":{"message":"fsb_trial:$reason x","type":"fsb_trial","code":"$reason"}}"""

    // ---- the id ----
    @Test
    fun theIdIsMadeOnceAndOnlyWhenATalkNeedsOne() {
        assertNull(trial.known())
        answer = { status("new") }
        assertTrue(trial.refresh())
        assertNull("asking how a trial would be begins none", trial.known())
        assertNull("and names nobody", sent.single().header("Authorization"))
        assertEquals(made, trial.id())
        assertEquals(made, trial { error("a second id") }.id())
        trial.refresh()
        assertEquals("Bearer $made", sent.last().header("Authorization"))
        assertEquals(setOf("Authorization"), sent.last().headers.names())
        assertFalse("an id is in no address", made in sent.last().url.toString())
    }

    @Test
    fun anIdThatIsNoneOrDoesNotReachTheDiskIsNotUsed() {
        assertNull(trial { "me" }.id())
        prefs.edit().putString("trialId", "somebody").apply()
        assertNull(trial.known())
        assertEquals(made, trial { made.uppercase() }.id())
        val full = object : SharedPreferences by MemoryPrefs() {
            override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor by MemoryPrefs().edit() {
                override fun putString(key: String?, value: String?) = this
                override fun commit() = false
            }
        }
        assertNull(trial(full).id())
    }

    // ---- how it stands ----
    @Test
    fun aTrialNobodyAskedAboutHasWhatEveryoneGets() =
        assertEquals(FsbTrial.View(FsbTrial.Phase.NEW, null, 1.0, 1.0), trial.view())

    @Test
    fun theServersFiguresAreShown() {
        answer = { status("active", used = 0.5, limit = 2.0) }
        assertTrue(trial.refresh())
        assertEquals(FsbTrial.View(FsbTrial.Phase.ACTIVE, null, 1.5, 2.0), trial.view())
    }

    /** Decision 0086: what is left stays, however long ago the trial began. */
    @Test
    fun noTimeEndsATrial() {
        answer = { status("active", used = 0.5, endsAt = "2027-01-02T13:00:00.000Z") }
        assertTrue(trial.refresh())
        val before = trial.view()
        for (days in listOf(31L, 399L)) {
            now = Instant.parse("2026-12-26T12:00:00Z").plusSeconds(days * 86_400).toEpochMilli()
            assertEquals("$days days on", before, trial.view())
        }
        assertEquals(50, before.leftPercent)
    }

    /** Version 0.1.0 kept a last day, and could have kept a trial as expired. Neither ends what is left. */
    @Test
    fun whatAnOlderVersionKeptOfALastDayEndsNothing() {
        for (state in listOf("active", "expired")) {
            prefs.edit().putString("trialState",
                """{"state":"$state","usedUsd":0.32,"limitUsd":1.0,"days":30,"endsAt":1000,"blocked":"","blockedUntil":0}""").apply()
            assertNull(state, trial.view().reason)
            assertEquals(state, 68, trial.view().leftPercent)
        }
    }

    @Test
    fun aTrialEndsWhenItIsUsedUp() {
        answer = { status("spent", used = 1.02) }
        trial.refresh()
        assertEquals(FsbTrial.Phase.OVER to FsbTrial.SPENT, trial.view().let { it.phase to it.reason })
        assertEquals("never less than nothing", 0.0, trial.view().leftUsd, 0.0)
        now += 399L * 86_400_000
        assertEquals("and does not come back", FsbTrial.SPENT, trial.view().reason)
        trial(MemoryPrefs()).let { fresh ->
            fresh.refused("trial_spent")
            assertEquals("a refused request says it as well", FsbTrial.SPENT, fresh.view().reason)
        }
    }

    @Test
    fun aPauseAFullDayAndAServerThatIsOffPassByThemselves() {
        answer = { status("paused", used = 0.25, pausedUntil = "2027-01-01T00:00:00Z") }
        trial.refresh()
        assertEquals(FsbTrial.Phase.PAUSED to FsbTrial.PAUSED, trial.view().let { it.phase to it.reason })
        assertEquals("what is left stays in view", 75, trial.view().leftPercent)
        now = Instant.parse("2027-01-01T00:00:00Z").toEpochMilli()
        assertNull(trial.view().reason)

        trial.refused("new_id_limit")
        assertEquals(FsbTrial.Phase.LIMIT to FsbTrial.NEW_LIMIT, trial.view().let { it.phase to it.reason })
        answer = { status("new") }
        trial.refresh()
        assertEquals("the status does not know of the network's day", FsbTrial.Phase.LIMIT, trial.view().phase)
        answer = { status("active", used = 0.01) }
        trial.refresh()
        assertEquals("another network took it", FsbTrial.Phase.ACTIVE, trial.view().phase)
        trial.refused("new_id_limit")
        now = Instant.parse("2027-01-02T00:00:00Z").toEpochMilli()
        assertNull(trial.view().reason)

        for (reason in listOf("disabled", "not_configured", "upstream_auth", "upstream_billing", "unavailable_model")) {
            answer = { refusal(reason) }
            trial.refresh()
            assertEquals(reason, FsbTrial.Phase.UNAVAILABLE to FsbTrial.UNAVAILABLE, trial.view().let { it.phase to it.reason })
            answer = { status("active") }
            trial.refresh()
            assertNull("the server is back", trial.view().reason)
        }
    }

    @Test
    fun whatIsNoAnswerOfThisServerIsTakenForNoTrialAndNoAnswerForNothing() {
        answer = { status("active", used = 0.4) }
        trial.refresh()
        val before = trial.view()
        answer = { throw IOException("offline") }
        assertFalse(trial.refresh())
        for (passing in listOf("rate_limited", "timeout", "server_error", "upstream_rejected")) trial.refused(passing)
        assertEquals("what passes changes nothing", before, trial.view())
        for (page in listOf(200 to "<html>Sign in to this Wi-Fi", 404 to "{}", 200 to """{"ok":true,"state":"rich"}""")) {
            answer = { page }
            assertTrue(trial.refresh())
            assertEquals(FsbTrial.Phase.UNAVAILABLE, trial.view().phase)
            now += 3_600_000
            assertEquals("for an hour", before, trial.view())
        }
        prefs.edit().putString("trialState", "{\"state\":").apply()
        assertEquals("a file that cannot be read is a new trial", FsbTrial.Phase.NEW, trial.view().phase)
    }

    // ---- what a refusal means ----
    @Test
    fun aRefusalGoesByTheServersWordBeforeItsNumber() {
        assertEquals(FsbTrial.SPENT, FsbTrial.word("trial_spent", 402))
        assertEquals("not a key that was refused", FsbTrial.NEW_LIMIT, FsbTrial.word("new_id_limit", 403))
        assertEquals(FsbTrial.UNAVAILABLE, FsbTrial.word("disabled", 503))
        assertEquals(FsbTrial.BUSY, FsbTrial.word("rate_limited", 429))
        assertEquals(FsbTrial.NO_ANSWER, FsbTrial.word("timeout", 504))
        assertEquals(Ending.INTERNAL, FsbTrial.word("payload_too_large", 413))
        val byStatus = mapOf(0 to FsbTrial.NO_ANSWER, 404 to FsbTrial.UNAVAILABLE, 429 to FsbTrial.BUSY, 400 to Ending.INTERNAL, 408 to FsbTrial.NO_ANSWER, 502 to FsbTrial.NO_ANSWER)
        for ((status, word) in byStatus) assertEquals("$status", word, FsbTrial.word("", status))
        for (word in FsbTrial.WORDS) assertEquals("a word stays one", word, FsbTrial.word(word, 500))
        assertEquals(setOf(FsbTrial.BUSY, FsbTrial.NO_ANSWER), FsbTrial.WORDS.filter(FsbTrial::passes).toSet())
        assertEquals("another task would end the same way", FsbTrial.WORDS, FsbTrial.WORDS intersect Ending.PROVIDERS)
    }

    // ---- the contract ----
    private val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
    private val server = File(root, "showcase/server/src/trial")

    /** The server's own file is asked, so that a change there fails here. */
    @Test
    fun thePhoneAndTheServerSpeakTheSameContract() {
        val contract = File(server, "contract.js").readText()
        fun value(name: String) = Regex("\\b$name: '([^']*)'").find(contract)?.groupValues?.get(1) ?: error(name)
        val base = "https://full-selfbrowsing.com" + value("BASE_PATH")
        assertEquals(listOf(base + value("chat"), base + value("speech"), base + value("status")), listOf(FsbTrial.CHAT_URL, FsbTrial.SPEECH_URL, FsbTrial.STATUS_URL))
        assertEquals(value("CHAT_MODEL") to value("SPEECH_MODEL"), FsbTrial.CHAT.id to FsbTrial.VOICE.id)
        assertEquals("Authorization" to "Bearer", value("ID_HEADER") to value("ID_SCHEME"))
        assertEquals(value("FORMAT_HEADER"), FsbTrial.FORMAT)
        assertTrue(contract.contains("FORMATS: ['json', 'verbose_json']"))
        assertTrue(contract.contains("DEFAULT_LIMIT_USD: ${FsbTrial.LIMIT_USD.toInt()},"))
        fun listed(from: String, to: String) = Regex("'([a-z_]+)'").findAll(contract.substringAfter(from).substringBefore(to)).map { it.groupValues[1] }.toSet()
        assertEquals(FsbTrial.STATES, listed("\n  STATES: [", "]"))
        val gone = listed("const CLIENT_ONLY_REASONS = [", "]")
        assertEquals("each refusal means something", listed("const REASONS = [", "\n];") - gone, FsbTrial.REASONS)
    }

    @Test
    fun whatTheServerAllowsIsWhatThePhoneSends() {
        val config = File(server, "config.js").readText().substringAfter("const DEFAULTS = Object.freeze({").substringBefore("\n});")
        fun number(name: String) = Regex("\\b$name: (\\d+)").find(config)?.groupValues?.get(1)?.toInt() ?: error(name)
        assertEquals(number("maxOutputTokens"), FsbTrial.OUTPUT_TOKENS)
        assertEquals(number("maxContextTokens"), FsbTrial.CHAT.window)
        assertFalse("no picture of the screen goes to the trial", FsbTrial.CHAT.images)
        assertNotEquals("the owner's own first model stays", RouterModel.CHAT.id, FsbTrial.CHAT.id)
        // 26 seconds is where a sentence is cut (VoiceLimits.CUT_MS), 40 what the server takes.
        assertEquals(40, config.substringAfter("maxAudioBytes: ").substringBefore(" *").toInt())
        assertTrue(Transcription.wav(FloatArray(16_000 * com.fullselfbrowsing.phone.voice.VoiceLimits.CUT_MS / 1000)).size < 40 * 32_000 + 44)
    }
}
