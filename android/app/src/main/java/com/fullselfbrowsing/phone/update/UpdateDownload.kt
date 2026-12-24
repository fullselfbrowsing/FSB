package com.fullselfbrowsing.phone.update

import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest

/** What became of a download. */
internal sealed interface Brought {
    /** The whole APK is on the phone, with the release's size and hash. */
    data class Whole(val apk: File) : Brought

    /** Android or the owner stopped it. What arrived stays for the next try. */
    data object Stopped : Brought

    /** GitHub could not be reached, or it hung up. What arrived stays for the next try. */
    data object Offline : Brought

    data object NoRoom : Brought

    /** What arrived is not the file the release names. It is deleted. */
    data object Wrong : Brought
}

/**
 * Brings one release's APK into a folder of its own, `<code>.apk`, and goes on where an earlier try stopped, from
 * `<code>.part`. Any other version's file there is deleted first, so at most one is kept.
 */
internal class UpdateDownload(private val dir: File, private val client: OkHttpClient = ReleaseFeed.client(),
    private val room: () -> Long = { dir.usableSpace }) {
    @Volatile private var active: Call? = null

    /** The release's whole APK, if it is already here, by its length alone. */
    fun kept(release: Release): File? = File(dir, "${release.code}.apk").takeIf { it.length() == release.size }

    /** The same file, read through. One that went bad while it waited is deleted, and reads as none. */
    fun sound(release: Release): File? {
        val apk = kept(release) ?: return null
        if (release.sha256 == null || sha256(apk) == release.sha256) return apk
        apk.delete()
        return null
    }

    fun cancel() {
        active?.cancel()
    }

    /** Deletes every file it keeps, or all but [release]'s. */
    fun clear(release: Release? = null) {
        for (file in dir.listFiles().orEmpty()) if (release == null || file.nameWithoutExtension != release.code.toString()) file.delete()
    }

    /** [stopped] is asked once the call can be cancelled, and again at each piece. [progress] is told the bytes so far. */
    fun bring(release: Release, stopped: () -> Boolean = { false }, progress: (Long) -> Unit = {}): Brought {
        clear(release)
        sound(release)?.let { return Brought.Whole(it) }
        if (!dir.isDirectory && !dir.mkdirs()) return Brought.NoRoom
        val part = File(dir, "${release.code}.part")
        if (part.length() > release.size) part.delete()
        if (part.length() < release.size) {
            // Installing copies the file once more.
            if (room() < release.size - part.length() + release.size + SPARE) return Brought.NoRoom
            fetch(release, part, stopped, progress)?.let { return it }
        }
        if (release.sha256 != null && sha256(part) != release.sha256) {
            part.delete()
            return Brought.Wrong
        }
        val whole = File(dir, "${release.code}.apk")
        return if (part.renameTo(whole)) Brought.Whole(whole) else Brought.NoRoom
    }

    /** Null once [part] is as long as the release says. */
    private fun fetch(release: Release, part: File, stopped: () -> Boolean, progress: (Long) -> Unit): Brought? {
        val have = part.length()
        val request = Request.Builder().url(release.url)
        if (have > 0) request.header("Range", "bytes=$have-")
        val call = client.newCall(request.build())
        active = call
        try {
            if (stopped()) return Brought.Stopped
            call.execute().use { answer ->
                val goesOn = answer.code == 206 && answer.header("Content-Range").orEmpty().startsWith("bytes $have-")
                if (!goesOn && answer.code != 200) {
                    // A piece GitHub cannot go on from is let go, so the next try starts again.
                    if (answer.code == 416) part.delete()
                    return Brought.Offline
                }
                var got = if (goesOn) have else 0L
                FileOutputStream(part, goesOn).use { out ->
                    val piece = ByteArray(64 * 1024)
                    val from = answer.body.byteStream()
                    while (true) {
                        if (stopped()) return Brought.Stopped
                        val n = from.read(piece)
                        if (n < 0) break
                        got += n
                        if (got > release.size) {
                            out.close()
                            part.delete()
                            return Brought.Wrong
                        }
                        out.write(piece, 0, n)
                        progress(got)
                    }
                }
                return if (got == release.size) null else Brought.Offline
            }
        } catch (_: IOException) {
            return when {
                stopped() -> Brought.Stopped
                room() < SPARE -> Brought.NoRoom
                else -> Brought.Offline
            }
        } finally {
            active = null
        }
    }

    companion object {
        /** Left free beside the download and Android's own copy of it. */
        const val SPARE = 64L * 1024 * 1024

        fun sha256(file: File): String {
            val digest = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { from ->
                val piece = ByteArray(64 * 1024)
                while (true) {
                    val n = from.read(piece)
                    if (n < 0) break
                    digest.update(piece, 0, n)
                }
            }
            return hex(digest.digest())
        }

        fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }
    }
}
