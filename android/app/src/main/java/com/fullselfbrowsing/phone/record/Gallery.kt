package com.fullselfbrowsing.phone.record

import android.content.ContentResolver
import android.content.ContentValues
import android.net.Uri
import android.os.Environment
import android.os.StatFs
import android.provider.MediaStore
import java.io.FileDescriptor
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** There is not enough free space on the phone for the video. */
internal class NoSpaceException : IOException("not enough space")

/**
 * The phone's gallery, where a session the person chose to save goes, in `Movies/FSB`. An app needs no permission to add
 * its own video. The file is pending while it is written, so no other app sees a half of it, and it is removed when the
 * writing fails or is stopped.
 */
internal class Gallery(private val resolver: ContentResolver) {
    /** Saves a video called [name] that [write] makes, about [bytes] long, and returns where it is. */
    fun save(name: String, bytes: Long, write: (FileDescriptor) -> Unit): Uri {
        if (free() < bytes + SPARE_BYTES) throw NoSpaceException()
        val uri = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), ContentValues().apply {
            put(MediaStore.Video.Media.DISPLAY_NAME, name)
            put(MediaStore.Video.Media.MIME_TYPE, MIME)
            put(MediaStore.Video.Media.RELATIVE_PATH, FOLDER)
            put(MediaStore.Video.Media.IS_PENDING, 1)
        }) ?: throw IOException("the gallery took no new video")
        try {
            val file = resolver.openFileDescriptor(uri, "rw") ?: throw IOException("the video could not be opened")
            file.use { write(it.fileDescriptor) }
            val shown = resolver.update(uri, ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }, null, null)
            if (shown != 1) throw IOException("the video could not be shown")
            return uri
        } catch (failure: Throwable) {
            runCatching { resolver.delete(uri, null, null) }
            // The writer's own error does not say the disk is full.
            if (failure is IOException && free() < SPARE_BYTES) throw NoSpaceException()
            throw failure
        }
    }

    private fun free(): Long = runCatching { StatFs(Environment.getExternalStorageDirectory().path).availableBytes }.getOrDefault(Long.MAX_VALUE)

    companion object {
        const val MIME = "video/mp4"
        val FOLDER = "${Environment.DIRECTORY_MOVIES ?: "Movies"}/FSB"
        /** Left free after the video, so saving one does not fill the phone. */
        private const val SPARE_BYTES = 32L * 1024 * 1024

        /** "FSB Clock 2026-12-21 01.02.mp4": the app, and when the session started. */
        fun nameFor(app: String, startedAt: Long, zone: ZoneId = ZoneId.systemDefault()): String {
            val time = DateTimeFormatter.ofPattern("yyyy-MM-dd HH.mm", Locale.ROOT).format(Instant.ofEpochMilli(startedAt).atZone(zone))
            // What a file name cannot hold, and a dot that would hide it or read as another ending.
            val safe = app.replace(Regex("[\\p{Cntrl}\\\\/:*?\"<>|.]+"), " ").replace(Regex("\\s+"), " ").trim().take(40).trim()
            return listOf("FSB", safe, time).filter { it.isNotEmpty() }.joinToString(" ") + ".mp4"
        }
    }
}
