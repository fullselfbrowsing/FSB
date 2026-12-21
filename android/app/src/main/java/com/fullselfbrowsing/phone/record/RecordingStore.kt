package com.fullselfbrowsing.phone.record

import com.fullselfbrowsing.phone.act.ScreenshotPolicy
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.security.MessageDigest
import java.util.Locale

/** What crosses the bridge about a recording: whether it can be watched and how big it is. Never its content. */
internal data class RecordingStats(val available: Boolean, val stills: Int, val bytes: Long) {
    fun wire(): Map<String, Any?> = mapOf("available" to available, "stills" to stills, "bytes" to bytes)
}

/**
 * Session recordings on disk: one directory per session id, holding stills and timeline.json.
 * The directory is app-private. Stills are pictures of the person's screen, so they are bounded in
 * size, count and age, and nothing here is ever handed to the bridge.
 *
 * [maxTotalBytes] and [maxAgeMs] are read at the start of every sweep, so a limit changed in Settings holds
 * from the next sweep on. [maxRecordingBytes] is read once for each recording, as it starts.
 */
internal class RecordingStore(
    private val root: File,
    private val now: () -> Long = System::currentTimeMillis,
    private val maxRecordingBytes: () -> Long = { MAX_RECORDING_BYTES },
    private val maxTotalBytes: () -> Long = { MAX_TOTAL_BYTES },
    private val maxRecordings: Int = MAX_RECORDINGS,
    private val maxAgeMs: () -> Long = { MAX_AGE_MS },
) {
    /** Starts a recording, replacing anything already stored under that id. Null unless the id is a UUID. */
    @Synchronized
    fun writer(sessionId: String): Writer? {
        val dir = dir(sessionId) ?: return null
        dir.deleteRecursively()
        return if (dir.mkdirs()) Writer(dir) else null
    }

    @Synchronized
    fun stats(sessionId: String): RecordingStats {
        val dir = dir(sessionId) ?: return RecordingStats(false, 0, 0)
        val stills = stills(dir)
        return RecordingStats(File(dir, TIMELINE).isFile, stills.size, files(dir).sumOf { it.length() })
    }

    /** What every recording takes together, those still being made included. */
    @Synchronized
    fun totalBytes(): Long = root.listFiles().orEmpty()
        .filter { it.isDirectory && SESSION_ID.matches(it.name) }.sumOf { dir -> files(dir).sumOf(File::length) }

    fun timeline(sessionId: String): RecordingTimeline? {
        val file = File(dir(sessionId) ?: return null, TIMELINE)
        if (!file.isFile || file.length() > MAX_TIMELINE_BYTES) return null
        return runCatching { RecordingTimeline.parse(file.readText()) }.getOrNull()?.takeIf { it.sessionId == sessionId }
    }

    fun still(sessionId: String, name: String): File? {
        if (!RecordingTimeline.STILL_NAME.matches(name)) return null
        return File(dir(sessionId) ?: return null, name).takeIf { it.isFile }
    }

    /** The first picture a recording kept, for its row in the list. Null when it kept none. */
    fun cover(sessionId: String): File? = dir(sessionId)?.let(::stills)?.minByOrNull { it.name }

    @Synchronized
    fun delete(sessionId: String): Boolean = dir(sessionId)?.deleteRecursively() ?: false

    /**
     * Removes recordings with no journal row, unfinished ones, and ones past the age limit, then the
     * oldest until the size and count limits hold. Recordings in [protect] are still being made and are
     * never removed, though they count towards the limits.
     */
    @Synchronized
    fun sweep(keep: Set<String>, protect: Set<String> = emptySet()) {
        val time = now()
        val maxAge = maxAgeMs()
        val maxTotal = maxTotalBytes()
        val kept = ArrayList<File>()
        var protectedBytes = 0L
        var protectedCount = 0
        for (dir in root.listFiles().orEmpty()) {
            if (!dir.isDirectory || !SESSION_ID.matches(dir.name)) continue
            if (dir.name in protect) {
                protectedBytes += files(dir).sumOf(File::length)
                protectedCount += 1
                continue
            }
            val timeline = File(dir, TIMELINE)
            if (dir.name !in keep || !timeline.isFile || time - timeline.lastModified() > maxAge) dir.deleteRecursively()
            else kept.add(dir)
        }
        kept.sortBy { File(it, TIMELINE).lastModified() }
        var total = protectedBytes + kept.sumOf { files(it).sumOf(File::length) }
        var count = protectedCount + kept.size
        for (dir in kept) {
            if (total <= maxTotal && count <= maxRecordings) break
            total -= files(dir).sumOf(File::length)
            count -= 1
            dir.deleteRecursively()
        }
    }

    /**
     * Removes every recording but those in [protect], which are still being made, and returns how many went.
     * Anything in the directory that is not a recording is left alone.
     */
    @Synchronized
    fun deleteAll(protect: Set<String>): Int {
        var deleted = 0
        for (dir in root.listFiles().orEmpty()) {
            if (!dir.isDirectory || !SESSION_ID.matches(dir.name) || dir.name in protect) continue
            if (dir.deleteRecursively()) deleted += 1
        }
        return deleted
    }

    private fun dir(sessionId: String): File? = if (SESSION_ID.matches(sessionId)) File(root, sessionId) else null
    private fun files(dir: File): List<File> = dir.listFiles().orEmpty().filter { it.isFile }
    private fun stills(dir: File): List<File> = files(dir).filter { RecordingTimeline.STILL_NAME.matches(it.name) }

    inner class Writer internal constructor(private val dir: File) {
        private var count = 0
        private var bytes = 0L
        private var lastHash: ByteArray? = null
        private var lastName: String? = null
        private val limit = maxRecordingBytes()

        /**
         * Stores a still and returns its file name. A still identical to the last one is stored once.
         * Null when the recording has reached its size limit or the phone cannot store it.
         */
        fun add(still: ByteArray): String? {
            val hash = MessageDigest.getInstance("SHA-256").digest(still)
            lastName?.let { if (hash.contentEquals(lastHash)) return it }
            if (bytes + still.size > limit || count >= MAX_STILLS) return null
            val name = String.format(Locale.ROOT, "%04d.webp", count + 1)
            val file = File(dir, name)
            try {
                file.writeBytes(still)
            } catch (_: IOException) {
                file.delete()
                return null
            }
            count += 1
            bytes += still.size
            lastHash = hash
            lastName = name
            return name
        }

        fun save(timeline: RecordingTimeline): Boolean {
            val temporary = File(dir, "$TIMELINE.new")
            return try {
                temporary.writeText(timeline.toJson())
                Files.move(temporary.toPath(), File(dir, TIMELINE).toPath(), ATOMIC_MOVE, REPLACE_EXISTING)
                true
            } catch (_: IOException) {
                temporary.delete()
                false
            }
        }

        fun discard() {
            dir.deleteRecursively()
        }
    }

    companion object {
        /** What one recording may take: a picture's size grows with its area, so the limit does too. */
        fun limitFor(wide: Int): Long =
            MAX_RECORDING_BYTES * wide * wide / (ScreenshotPolicy.WIDTH * ScreenshotPolicy.WIDTH)

        /** Under the app's private files directory. */
        const val DIRECTORY = "recordings"
        /** For pictures [ScreenshotPolicy.WIDTH] across. [limitFor] gives a sharper recording as many pictures. */
        const val MAX_RECORDING_BYTES = 16L * 1024 * 1024
        const val MAX_TOTAL_BYTES = 256L * 1024 * 1024
        const val MAX_RECORDINGS = 30
        const val MAX_ACTIONS = 200
        const val MAX_AGE_MS = 30L * 24 * 60 * 60 * 1000
        private const val MAX_STILLS = 9_999
        private const val MAX_TIMELINE_BYTES = 2_000_000L
        private const val TIMELINE = "timeline.json"
        /** A session id becomes a directory name, so it must be exactly what the journal mints. */
        private val SESSION_ID = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
    }
}
