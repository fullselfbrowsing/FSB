package com.fullselfbrowsing.phone.record

import android.content.Context
import android.os.Build
import com.fullselfbrowsing.phone.shell.PhoneSettings
import java.io.File
import java.io.OutputStream
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale
import java.util.concurrent.Executor
import java.util.concurrent.Executors

/**
 * Debug mode's log, kept only while its switch in Settings is on: which tool each call was, how it ended and how long
 * the phone took, where an action's time went, and what the connection did. Never what a call asked for, the screen, an
 * app's name, typed text or a secret: the calls below take none of those, and [word] turns anything that is not a plain
 * name into "other".
 * The voice autopilot adds its own lines through [event]: times, counts of tokens and the provider's name, and never
 * a spoken word.
 *
 * It stays on this phone, in two files of [maxBytes] together, the older dropped as the newer fills. The owner may
 * export it. Turning the switch off deletes it, and it is left out of every backup.
 *
 * Every line is written on [writer], in order, so no call waits for the disk.
 */
internal class DebugLog(
    private val directory: File,
    private val writer: Executor,
    private val about: String = "",
    private val maxBytes: Long = MAX_BYTES,
    private val zone: () -> ZoneId = ZoneId::systemDefault,
    private val now: () -> Long = System::currentTimeMillis,
) {
    @Volatile private var on = false
    private val current get() = File(directory, "log.txt")
    private val older get() = File(directory, "log-older.txt")

    /** The switch as it is stored. Off, whatever was kept is deleted, a file an earlier process left included. */
    fun follow(enabled: Boolean) {
        if (enabled && on) return
        on = enabled
        if (enabled) line("debug mode on", about) else writer.execute { directory.deleteRecursively() }
    }

    fun asked(type: String, tool: String?) = line("asked", name(type, tool))

    fun answered(type: String, tool: String?, success: Boolean, code: String?, tookMs: Long) =
        line("answered", name(type, tool), if (success) "ok" else word(code), "$tookMs ms")

    /**
     * Where the phone's time for one action went: the wait for the recorder's picture, the reading of the screen
     * before it, the touch itself, and the wait for the screen to change and come to rest. Numbers and the tool's name.
     */
    fun acted(tool: String?, pictureMs: Long, readMs: Long, sendMs: Long, settleMs: Long) =
        line("acted", word(tool), "picture=$pictureMs", "read=$readMs", "send=$sendMs", "settle=$settleMs")

    /** Something the connection or the service did. [event] and [detail] are the caller's own fixed words. */
    fun event(event: String, detail: String = "") = line(event, detail)

    /** The whole log, oldest first, written on the caller's thread. False when nothing is kept. */
    @Synchronized
    fun export(out: OutputStream): Boolean {
        val files = listOf(older, current).filter { it.isFile }
        files.forEach { file -> file.inputStream().use { it.copyTo(out) } }
        return files.isNotEmpty()
    }

    private fun line(vararg parts: String) {
        if (!on) return
        val at = now()
        writer.execute { runCatching { append(at, parts.filter(String::isNotEmpty).joinToString(" ")) } }
    }

    @Synchronized
    private fun append(at: Long, text: String) {
        // Turned off since: a line still waiting must not bring the files back.
        if (!on) return
        directory.mkdirs()
        if (current.length() >= maxBytes / 2) {
            older.delete()
            current.renameTo(older)
        }
        current.appendText("${TIME.format(Instant.ofEpochMilli(at).truncatedTo(ChronoUnit.MILLIS).atZone(zone()))} $text\n")
    }

    companion object {
        /** Under the app's private files directory. */
        const val DIRECTORY = "debug-log"
        const val MAX_BYTES = 1024L * 1024
        private val TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.ROOT)
        private val PLAIN = Regex("[A-Za-z][A-Za-z0-9_-]{0,47}")

        /** The call's name: its tool, or the frame's type for a call that names none. */
        internal fun name(type: String, tool: String?): String = word(tool ?: type.removePrefix("mcp:"))

        /** A name FSB's own code could have written, or "other": an agent's text never reaches the file. */
        internal fun word(text: String?): String = text?.takeIf(PLAIN::matches) ?: "other"

        fun fileName(at: Long, zone: ZoneId = ZoneId.systemDefault()): String =
            "fsb-debug-log-${DateTimeFormatter.ISO_LOCAL_DATE.format(Instant.ofEpochMilli(at).atZone(zone))}.txt"

        @Volatile private var process: DebugLog? = null

        /** The process's one log, which the service writes and Settings turns on, off and exports. */
        fun of(context: Context): DebugLog = process ?: synchronized(this) {
            process ?: DebugLog(
                File(context.filesDir, DIRECTORY),
                Executors.newSingleThreadExecutor { work -> Thread(work, "fsb-debug-log").apply { isDaemon = true } },
                about = "app " + runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull().orEmpty() +
                    " android " + Build.VERSION.SDK_INT + " " + word(Build.MANUFACTURER) + " " + Build.MODEL.orEmpty(),
            ).also {
                it.follow(PhoneSettings.read(context).debugMode)
                process = it
            }
        }
    }
}
