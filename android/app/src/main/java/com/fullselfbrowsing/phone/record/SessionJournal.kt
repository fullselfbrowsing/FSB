package com.fullselfbrowsing.phone.record

import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.Effect
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.util.UUID

internal data class SessionStep(
    val packageName: String,
    val kind: String,
    val summary: String,
) {
    fun document(): JSONObject = JSONObject()
        .put("package", packageName)
        .put("kind", kind)
        .put("summary", DataMark.wrap(summary))
}

internal data class RecordedSessionSummary(
    val id: String, val recordedAt: Long, val status: String?, val packageName: String, val actionCount: Int?,
)

/** What the agent did, as sanitized summaries. Nothing here can be executed again. */
internal class SessionJournal(
    private val file: File,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private var records = read()
    private val active = ArrayList<SessionStep>()
    private var openId: String? = null
    private var openedAt = 0L

    /** The id of the session in progress. The journal row and the recording directory share it. */
    @Synchronized
    fun session(): String = openId ?: UUID.randomUUID().toString().also {
        openId = it
        openedAt = now()
    }

    /** The session in progress, when it has recorded a step. It is listed as running until it ends. */
    @Synchronized
    fun running(): RecordedSessionSummary? {
        val id = openId ?: return null
        if (active.isEmpty()) return null
        return RecordedSessionSummary(id, openedAt, RUNNING, active.first().packageName, active.size)
    }

    /** Returns the sanitized step, also when the journal is full and no longer lists it. */
    @Synchronized
    fun record(pkg: String, tool: String, effect: Effect, launchPackage: String?): SessionStep? {
        if (!PackageMemory.packagePattern.matches(pkg)) return null
        val step = describe(pkg, tool, effect, launchPackage)
        if (active.size == MAX_STEPS - 1) active.add(SessionStep(pkg, "manual", "More actions followed"))
        else if (active.size < MAX_STEPS) active.add(step)
        return step
    }

    /**
     * Ends the session and returns the id of the row it saved, or null when nothing was saved. Any end
     * retires the id, so a recording made under it can never be confused with the next session's.
     */
    @Synchronized
    fun finish(status: String): String? {
        if (status !in setOf("completed", "partial", "failed")) return null
        val id = session()
        openId = null
        if (active.isEmpty()) return null
        val manifest = manifest(id, now(), status)
        val next = (records + JSONObject().put("manifest", manifest)).takeLast(MAX_SESSIONS)
        val saved = persist(next)
        if (saved) records = next
        active.clear()
        return id.takeIf { saved }
    }

    @Synchronized
    fun ids(): Set<String> = records.mapNotNull { it.optJSONObject("manifest")?.optString("sessionId") }.toSet()

    @Synchronized
    fun delete(id: String): Boolean {
        val next = records.filter { it.optJSONObject("manifest")?.optString("sessionId") != id }
        if (next.size == records.size || !persist(next)) return false
        records = next
        return true
    }

    /**
     * Removes every saved row and returns how many there were: 0 when there were none, and -1 when the file could
     * not be written, so every row stays. The session in progress goes on and saves its row when it ends.
     */
    @Synchronized
    fun deleteAll(): Int {
        val count = records.size
        if (count == 0) return 0
        if (!persist(emptyList())) return -1
        records = emptyList()
        return count
    }

    @Synchronized
    fun summaries(limit: Int = MAX_SESSIONS): List<RecordedSessionSummary> =
        records.asReversed().take(limit.coerceIn(0, MAX_SESSIONS)).mapNotNull {
            val manifest = it.optJSONObject("manifest") ?: return@mapNotNull null
            val steps = manifest.optJSONArray("steps")
            RecordedSessionSummary(manifest.optString("sessionId"), manifest.optLong("recordedAt"),
                manifest.optJSONObject("outcome")?.optString("status"),
                steps?.optJSONObject(0)?.optString("package").orEmpty(), steps?.length())
        }

    /**
     * The saved sessions, newest first, after the one in progress when there is one. A running session's
     * recordedAt is when it started; a saved one's is when it ended.
     */
    @Synchronized
    fun list(limit: Int): List<Map<String, Any?>> {
        val wanted = limit.coerceIn(0, MAX_SESSIONS)
        return (listOfNotNull(running()) + summaries(wanted)).take(wanted).map {
            mapOf("sessionId" to it.id, "recordedAt" to it.recordedAt, "status" to it.status, "actionCount" to it.actionCount)
        }
    }

    /** Rows written before playback replaced the action replay carry replay fields. They are not sent on. */
    @Synchronized
    fun detail(id: String): Map<String, Any?>? {
        val manifest = (find(id) ?: open(id))?.optJSONObject("manifest")?.toWireMap() ?: return null
        val steps = (manifest["steps"] as? List<*>)?.map { step ->
            (step as? Map<*, *>)?.filterKeys { it != "replay" && it != "resourceId" } ?: step
        }
        return manifest + ("steps" to steps)
    }

    @Synchronized
    fun logs(id: String?, limit: Int): List<Map<String, Any?>>? {
        val selected = if (id == null) records + listOfNotNull(openId?.let(::open)) else listOf(find(id) ?: open(id) ?: return null)
        return selected.flatMap { record ->
            val manifest = record.optJSONObject("manifest") ?: return@flatMap emptyList()
            manifest.optJSONArray("steps").objects().map { step ->
                mapOf(
                    "sessionId" to manifest.optString("sessionId"),
                    "package" to step.optString("package"),
                    "text" to step.optString("summary"),
                )
            }
        }.takeLast(limit.coerceIn(0, 200))
    }

    private fun find(id: String): JSONObject? =
        records.firstOrNull { it.optJSONObject("manifest")?.optString("sessionId") == id }

    /** The session in progress, in a saved row's shape, with the status running. */
    private fun open(id: String): JSONObject? {
        if (id.isEmpty() || id != openId || active.isEmpty()) return null
        return JSONObject().put("manifest", manifest(id, openedAt, RUNNING))
    }

    private fun manifest(id: String, recordedAt: Long, status: String): JSONObject = JSONObject()
        .put("kind", KIND)
        .put("version", 1)
        .put("provenance", "capture")
        .put("sessionId", id)
        .put("recordedAt", recordedAt)
        .put("source", JSONObject().put("mode", "mcp-agent").put("device", "android"))
        .put("outcome", JSONObject().put("status", status))
        .put("steps", JSONArray(active.map { it.document() }))

    private fun read(): List<JSONObject> {
        if (!file.isFile || file.length() > MAX_BYTES) return emptyList()
        return runCatching { JSONArray(file.readText()).objects().takeLast(MAX_SESSIONS) }.getOrDefault(emptyList())
    }

    private fun persist(next: List<JSONObject>): Boolean {
        val text = JSONArray(next).toString()
        if (text.toByteArray().size > MAX_BYTES) return false
        val temporary = File(file.parentFile, "${file.name}.new")
        return try {
            file.parentFile?.mkdirs()
            temporary.writeText(text)
            Files.move(temporary.toPath(), file.toPath(), ATOMIC_MOVE, REPLACE_EXISTING)
            true
        } catch (_: IOException) {
            temporary.delete()
            false
        }
    }

    companion object {
        /** Under the app's private files directory. */
        const val FILE = "phone-sessions.json"
        const val KIND = "fsb-phone-session/v1"
        const val RUNNING = "running"
        private const val MAX_SESSIONS = 30
        private const val MAX_STEPS = 40
        private const val MAX_BYTES = 3_000_000L
        private val textTools = setOf("type", "type_text", "cdpInsertText", "clearInput", "insert_text")
        private val chatPackages = setOf("com.whatsapp", "org.telegram.messenger", "org.thoughtcrime.securesms", "com.slack", "com.discord")

        private fun messaging(pkg: String): Boolean =
            pkg.lowercase() in chatPackages || pkg.contains("messaging") || pkg.endsWith(".mms")

        /** The wording never includes what was typed or the label of what was tapped. */
        fun describe(pkg: String, tool: String, effect: Effect, launchPackage: String?): SessionStep = when {
            tool == "fill_credential" -> SessionStep(pkg, "manual", "Filled saved login")
            tool == "use_payment_method" -> SessionStep(pkg, "manual", "Filled saved payment method")
            tool == "invoke_capability" -> SessionStep(pkg, "manual", "Invoked approved app capability")
            effect == Effect.Send -> SessionStep(pkg, "manual", "Tapped Send")
            messaging(pkg) -> SessionStep(pkg, "manual",
                if (tool == "click") "Opened or changed a chat view" else "Interacted with a chat")
            effect != Effect.Ordinary -> SessionStep(pkg, "manual", "Performed an action requiring approval")
            tool in textTools -> SessionStep(pkg, "manual", "Entered text")
            (tool == "navigate" || tool == "open_tab") && launchPackage != null && PackageMemory.packagePattern.matches(launchPackage) ->
                SessionStep(launchPackage, "launch", "Opened app")
            tool == "click" -> SessionStep(pkg, "tap", "Tapped control")
            tool == "back" || tool == "go_back" -> SessionStep(pkg, "back", "Went back")
            else -> SessionStep(pkg, "manual", "Interacted with the app")
        }
    }
}

private fun JSONArray?.objects(): List<JSONObject> =
    if (this == null) emptyList() else (0 until length()).mapNotNull(::optJSONObject)

private fun JSONObject.toWireMap(): Map<String, Any?> =
    keys().asSequence().associateWith { key -> toWireValue(opt(key)) }

private fun toWireValue(value: Any?): Any? = when (value) {
    null, JSONObject.NULL -> null
    is JSONObject -> value.toWireMap()
    is JSONArray -> (0 until value.length()).map { toWireValue(value.opt(it)) }
    else -> value
}
