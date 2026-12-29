package com.fullselfbrowsing.phone.record

import org.json.JSONArray
import org.json.JSONObject

/** A rectangle on the recorded screen, in that screen's pixels. */
internal data class Box(val left: Int, val top: Int, val right: Int, val bottom: Int)

/**
 * What the screen showed from [at] onward: a still file, or the reason there is none.
 * [width] and [height] are the size of the screen the still was taken from.
 */
internal data class RecordedFrame(
    val at: Long,
    val still: String? = null,
    val slate: String? = null,
    val width: Int = 0,
    val height: Int = 0,
)

/**
 * The overlay's status pill at one moment: the client's name as the pill shows it, the agent's own line with quoted
 * text and secrets cleared (PasswordMask.redactStatus), and how long the pill's timer had run.
 */
internal data class RecordedPill(val title: String, val status: String, val elapsedMs: Long)

/**
 * One agent action. [summary] is the journal's sanitized sentence: it never holds typed text or the
 * label of what was tapped. [marked] says whether the live overlay drew a highlight for it. [pill] is the
 * status pill while it ran, null when no session was up or the recording is older than the field.
 */
internal data class RecordedAction(
    val at: Long,
    val tool: String,
    val summary: String,
    val packageName: String,
    val bounds: Box? = null,
    val x: Int = 0,
    val y: Int = 0,
    val tapped: Boolean = false,
    val marked: Boolean = false,
    val pill: RecordedPill? = null,
)

/**
 * A recorded session: frames and actions on one clock that starts at zero. It never leaves the phone.
 * [pill] is the status pill as the session closed, null when it had already gone.
 */
internal data class RecordingTimeline(
    val sessionId: String,
    val startedAt: Long,
    val width: Int,
    val height: Int,
    val density: Float,
    val frames: List<RecordedFrame>,
    val actions: List<RecordedAction>,
    val truncated: Boolean = false,
    val status: String? = null,
    val pill: RecordedPill? = null,
) {
    fun toJson(): String = JSONObject()
        .put("v", VERSION)
        .put("sessionId", sessionId)
        .put("startedAt", startedAt)
        .put("width", width)
        .put("height", height)
        .put("density", density.toDouble())
        .put("truncated", truncated)
        .apply { status?.let { put("status", it) } }
        .apply { pill?.let { put("pill", json(it)) } }
        .put("frames", JSONArray(frames.map { frame ->
            JSONObject().put("at", frame.at).apply {
                if (frame.still != null) put("still", frame.still).put("w", frame.width).put("h", frame.height)
                else put("slate", frame.slate)
            }
        }))
        .put("actions", JSONArray(actions.map { action ->
            JSONObject().put("at", action.at).put("tool", action.tool).put("summary", action.summary)
                .put("package", action.packageName).apply {
                    if (action.marked) {
                        put("x", action.x).put("y", action.y).put("tapped", action.tapped)
                        action.bounds?.let { put("bounds", JSONArray(listOf(it.left, it.top, it.right, it.bottom))) }
                    }
                    action.pill?.let { put("pill", json(it)) }
                }
        }))
        .toString()

    companion object {
        const val VERSION = 1
        const val SECRET = "secret"
        const val FSB = "fsb"
        const val LOCKED = "locked"
        const val BLOCKED_APP = "blocked_app"
        const val PAUSED = "paused"
        const val LIMIT = "limit"
        const val UNAVAILABLE = "unavailable"
        val SLATES = setOf(SECRET, FSB, LOCKED, BLOCKED_APP, PAUSED, LIMIT, UNAVAILABLE)
        val STILL_NAME = Regex("[0-9]{4}\\.webp")
        private const val MAX_FRAMES = 1_000

        private fun json(pill: RecordedPill) =
            JSONObject().put("title", pill.title).put("status", pill.status).put("elapsed", pill.elapsedMs)

        private fun pill(json: JSONObject?): RecordedPill? =
            json?.let { RecordedPill(it.optString("title"), it.optString("status"), it.optLong("elapsed")) }

        /** Null when the text is not a timeline this version wrote. A frame it cannot trust becomes a slate. */
        fun parse(text: String): RecordingTimeline? = runCatching {
            val json = JSONObject(text)
            if (json.optInt("v") != VERSION) return null
            val frames = json.getJSONArray("frames")
            val actions = json.getJSONArray("actions")
            RecordingTimeline(
                sessionId = json.getString("sessionId"),
                startedAt = json.optLong("startedAt"),
                width = json.optInt("width"),
                height = json.optInt("height"),
                density = json.optDouble("density", 1.0).toFloat().takeIf { it > 0f && it.isFinite() } ?: 1f,
                frames = (0 until minOf(frames.length(), MAX_FRAMES)).map { index ->
                    val frame = frames.getJSONObject(index)
                    val still = frame.optString("still").takeIf { STILL_NAME.matches(it) }
                    val width = frame.optInt("w")
                    val height = frame.optInt("h")
                    if (still != null && width > 0 && height > 0) RecordedFrame(frame.optLong("at"), still, null, width, height)
                    else RecordedFrame(frame.optLong("at"), slate = frame.optString("slate").takeIf { it in SLATES } ?: UNAVAILABLE)
                },
                actions = (0 until minOf(actions.length(), RecordingStore.MAX_ACTIONS)).map { index ->
                    val action = actions.getJSONObject(index)
                    val bounds = action.optJSONArray("bounds")?.takeIf { it.length() == 4 }
                        ?.let { Box(it.getInt(0), it.getInt(1), it.getInt(2), it.getInt(3)) }
                    RecordedAction(
                        at = action.optLong("at"), tool = action.optString("tool"), summary = action.optString("summary"),
                        packageName = action.optString("package"), bounds = bounds, x = action.optInt("x"), y = action.optInt("y"),
                        tapped = action.optBoolean("tapped"), marked = action.has("x") && action.has("y"),
                        pill = pill(action.optJSONObject("pill")),
                    )
                },
                truncated = json.optBoolean("truncated"),
                status = json.optString("status").ifEmpty { null },
                pill = pill(json.optJSONObject("pill")),
            )
        }.getOrNull()
    }
}
