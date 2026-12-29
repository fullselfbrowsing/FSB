package com.fullselfbrowsing.phone.autopilot

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.math.floor
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

/**
 * The FSB free trial (decision 0071; owner, 2026-12-26): voice on a phone with no key of its owner's, on FSB's account at
 * OpenRouter. FSB's server passes each request on, keeps nothing of it, and meters what it cost.
 *
 * The phone's credential is a random id, made with the first talk on the trial and kept beside the OpenRouter account, in
 * the file that no backup takes. It is not the id of the anonymous reports, and it is never logged. How much a trial is
 * and how long it lasts are the server's to say; [LIMIT_USD] and [DAYS] are shown until it has.
 *
 * It is the part of `extension/utils/fsb-trial.js` that a phone needs, and speaks the contract of
 * `showcase/server/src/trial/contract.js`, which `FsbTrialTest` reads.
 */
internal class FsbTrial(
    private val prefs: SharedPreferences,
    private val http: OkHttpClient = OpenRouterApi.client,
    private val clock: () -> Long = System::currentTimeMillis,
    private val mint: () -> String = { UUID.randomUUID().toString() },
) {
    /** [LIMIT]: this network has begun as many trials today as it may. */
    enum class Phase { NEW, ACTIVE, OVER, PAUSED, LIMIT, UNAVAILABLE }

    /** How the trial stands. [reason] is the pill's word for a [phase] in which it cannot be used, else null. */
    data class View(
        val phase: Phase = Phase.NEW,
        val reason: String? = null,
        val leftUsd: Double = LIMIT_USD,
        val limitUsd: Double = LIMIT_USD,
        val days: Int = DAYS,
        /** Whole days left, counted up, or null before the first request. */
        val daysLeft: Int? = null,
    ) {
        /**
         * The whole percent of the trial that is left, and the only figure of its use that is shown (owner, 2026-12-26): no
         * amount of money. Cut, never rounded up, and not 0 while the trial can still be used. The sliver added before the
         * cut undoes the rounding of binary fractions.
         */
        val leftPercent: Int get() = if (phase == Phase.OVER) 0 else floor(leftUsd / limitUsd * 100 + 1e-6).toInt().coerceIn(1, 100)
    }

    /** What the server last said, and a refusal that holds until [blockedUntil]. */
    private data class Kept(
        val state: String = "",
        val usedUsd: Double = 0.0,
        val limitUsd: Double = LIMIT_USD,
        val days: Int = DAYS,
        val endsAt: Long = 0,
        val blocked: String = "",
        val blockedUntil: Long = 0,
    )

    /** The id, made on the first call. Null when it did not reach the disk: one lost with the process would begin a second trial. */
    fun id(): String? = synchronized(LOCK) {
        known()?.let { return it }
        val made = mint().lowercase()
        if (UUID_V4.matches(made) && prefs.edit().putString(ID, made).commit()) made else null
    }

    /** The id as it is kept, or null when no talk has needed one yet. */
    fun known(): String? = runCatching { prefs.getString(ID, null) }.getOrNull()?.takeIf(UUID_V4::matches)

    fun view(): View {
        val kept = read()
        val now = clock()
        val view = View(
            phase = if (kept.state == "active") Phase.ACTIVE else Phase.NEW,
            leftUsd = (kept.limitUsd - kept.usedUsd).coerceAtLeast(0.0),
            limitUsd = kept.limitUsd,
            days = kept.days,
            daysLeft = if (kept.endsAt <= 0) null else ((kept.endsAt - now + DAY_MS - 1) / DAY_MS).coerceAtLeast(0).toInt(),
        )
        return when {
            kept.state == "expired" || (kept.endsAt in 1..now) -> view.copy(phase = Phase.OVER, reason = EXPIRED)
            kept.state == "spent" || (kept.state.isNotEmpty() && kept.usedUsd >= kept.limitUsd) -> view.copy(phase = Phase.OVER, reason = SPENT)
            kept.blockedUntil <= now -> view
            kept.blocked == PAUSED -> view.copy(phase = Phase.PAUSED, reason = PAUSED)
            kept.blocked == NEW_LIMIT -> view.copy(phase = Phase.LIMIT, reason = NEW_LIMIT)
            else -> view.copy(phase = Phase.UNAVAILABLE, reason = UNAVAILABLE)
        }
    }

    /**
     * Asks the server how the trial stands and keeps the answer. It costs nothing and begins nothing. False when no answer
     * came, which changes nothing that is kept. It blocks.
     */
    fun refresh(): Boolean {
        val request = Request.Builder().url(STATUS_URL).apply { known()?.let { header("Authorization", "Bearer $it") } }.build()
        val (status, text) = try {
            http.newBuilder().callTimeout(STATUS_MS, TimeUnit.MILLISECONDS).build().newCall(request).execute().use { it.code to it.body.string() }
        } catch (_: IOException) {
            return false
        }
        val body = runCatching { JSONObject(text) }.getOrNull()
        when {
            status == 200 && body?.optBoolean("ok") == true && body.text("state") in STATES -> told(body)
            body?.opt("ok") == false && body.text("reason") in REASONS -> refused(body.text("reason"))
            // Not an answer of this server: a captive network's page, or a server without a trial.
            else -> refused("not_found")
        }
        return true
    }

    private fun told(body: JSONObject) = change { kept ->
        val limit = body.optDouble("limitUsd").takeIf { it.isFinite() && it > 0 } ?: kept.limitUsd
        val paused = body.text("state") == "paused"
        // The server is there, and knows best whether trials are paused. What a network began today it does not say.
        val stays = kept.blocked == NEW_LIMIT && body.text("state") == "new"
        kept.copy(
            state = body.text("state"),
            usedUsd = body.optDouble("usedUsd").takeIf { it.isFinite() && it >= 0 } ?: kept.usedUsd,
            limitUsd = limit,
            days = body.optInt("days").takeIf { it > 0 } ?: kept.days,
            endsAt = time(body.text("endsAt")) ?: 0,
            blocked = if (paused) PAUSED else if (stays) NEW_LIMIT else "",
            blockedUntil = if (paused) time(body.text("pausedUntil")) ?: nextMonth() else if (stays) kept.blockedUntil else 0,
        )
    }

    /** The server refused a request, or a talk ended with [code]. One that says nothing of the trial itself changes nothing. */
    fun refused(code: String) {
        when (word(code)) {
            SPENT -> change { it.copy(state = "spent") }
            EXPIRED -> change { it.copy(state = "expired") }
            PAUSED -> change { it.copy(blocked = PAUSED, blockedUntil = nextMonth()) }
            NEW_LIMIT -> change { it.copy(blocked = NEW_LIMIT, blockedUntil = nextDay()) }
            UNAVAILABLE -> change { it.copy(blocked = UNAVAILABLE, blockedUntil = clock() + COOLDOWN_MS) }
        }
    }

    private fun today(): LocalDate = Instant.ofEpochMilli(clock()).atZone(ZoneOffset.UTC).toLocalDate()
    private fun LocalDate.begins() = atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    private fun nextDay() = today().plusDays(1).begins()
    private fun nextMonth() = today().withDayOfMonth(1).plusMonths(1).begins()

    private fun change(with: (Kept) -> Kept) = synchronized(LOCK) {
        val before = read()
        val after = with(before)
        if (after != before) prefs.edit { putString(STATE, write(after)) }
    }

    private fun write(kept: Kept) = JSONObject().put("state", kept.state).put("usedUsd", kept.usedUsd).put("limitUsd", kept.limitUsd)
        .put("days", kept.days).put("endsAt", kept.endsAt).put("blocked", kept.blocked).put("blockedUntil", kept.blockedUntil).toString()

    private fun read(): Kept = runCatching {
        val json = JSONObject(prefs.getString(STATE, null).orEmpty())
        Kept(json.getString("state"), json.getDouble("usedUsd"), json.getDouble("limitUsd"), json.getInt("days"), json.getLong("endsAt"),
            json.getString("blocked"), json.getLong("blockedUntil"))
    }.getOrDefault(Kept())

    companion object {
        private const val SERVER = "https://full-selfbrowsing.com/api/trial"
        const val CHAT_URL = "$SERVER/v1/chat/completions"
        const val SPEECH_URL = "$SERVER/v1/audio/transcriptions"
        const val STATUS_URL = "$SERVER/status"
        /** Whether a transcript is to come with the numbers Whisper has for it. */
        const val FORMAT = "X-FSB-Response-Format"

        /**
         * What the trial runs on, whatever a request names. The model could read pictures, but on the trial no picture of
         * the screen leaves the phone.
         */
        val CHAT = RouterModel("deepseek/deepseek-v4.1-flash-1214", "DeepSeek V4.1 Flash", 262_144)
        val VOICE = RouterModel("openai/whisper-large-v3-turbo", "Whisper Large V3 Turbo")
        /** The server lets a reply be no longer, whatever is asked for. */
        const val OUTPUT_TOKENS = 8192

        const val LIMIT_USD = 1.0
        const val DAYS = 30

        // Words for the pill, beside those of [Ending]. The first four are the server's own.
        const val SPENT = "trial_spent"
        const val EXPIRED = "trial_expired"
        const val PAUSED = "trial_paused"
        const val NEW_LIMIT = "new_id_limit"
        const val UNAVAILABLE = "trial_unavailable"
        const val BUSY = "trial_busy"
        const val NO_ANSWER = "trial_no_answer"
        val WORDS = setOf(SPENT, EXPIRED, PAUSED, NEW_LIMIT, UNAVAILABLE, BUSY, NO_ANSWER)

        /** Each reason the server can give for a refusal, and what it means to whoever waits. */
        private val MEANS = mapOf(
            SPENT to listOf(SPENT),
            EXPIRED to listOf(EXPIRED),
            PAUSED to listOf(PAUSED),
            NEW_LIMIT to listOf(NEW_LIMIT),
            UNAVAILABLE to listOf("disabled", "not_configured", "not_found", "upstream_auth", "upstream_billing", "unavailable_model"),
            BUSY to listOf("rate_limited", "busy", "upstream_rate_limited"),
            NO_ANSWER to listOf("timeout", "upstream_unavailable", "upstream_error", "invalid_response", "server_error"),
            // This one request was not acceptable, and the next may be.
            Ending.INTERNAL to listOf("invalid_request", "unsupported_media_type", "payload_too_large", "upstream_rejected"),
        )
        val REASONS = MEANS.values.flatten().toSet()
        val STATES = setOf("new", "active", "spent", "expired", "paused")

        /**
         * What a failure means: one of [WORDS], or [Ending.INTERNAL]. [code] is the server's own reason or already a word. One
         * without it is judged by its HTTP [status], as an error that a stream brought from OpenRouter is, or a page of
         * somebody else's; 0 is no answer at all.
         */
        fun word(code: String, status: Int = 0): String = when {
            code in WORDS -> code
            code in REASONS -> MEANS.entries.first { code in it.value }.key
            status == 404 -> UNAVAILABLE
            status == 429 -> BUSY
            status in 400..499 && status != 408 -> Ending.INTERNAL
            else -> NO_ANSWER
        }

        /** Another try can help with these. */
        fun passes(word: String) = word == BUSY || word == NO_ANSWER

        private const val ID = "trialId"
        private const val STATE = "trialState"
        private const val DAY_MS = 86_400_000L
        private const val COOLDOWN_MS = 3_600_000L
        private const val STATUS_MS = 10_000L
        private val LOCK = Any()
        private val UUID_V4 = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")

        private fun time(text: String): Long? = runCatching { Instant.parse(text).toEpochMilli() }.getOrNull()

        fun of(context: Context) = FsbTrial(OpenRouterAccount.prefs(context))
    }
}
