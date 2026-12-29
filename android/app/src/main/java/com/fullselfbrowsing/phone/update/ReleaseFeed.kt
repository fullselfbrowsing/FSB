package com.fullselfbrowsing.phone.update

import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * One published version of the app: its [version] and the [code] Android orders it by, and its APK's [url], [size] in
 * bytes and [sha256], or null where GitHub gave none.
 */
internal data class Release(val version: String, val code: Long, val url: String, val size: Long, val sha256: String?) {
    fun toJson(): String = JSONObject().put("version", version).put("code", code).put("url", url).put("size", size)
        .put("sha256", sha256 ?: JSONObject.NULL).toString()

    companion object {
        /** What [toJson] wrote, or null for anything else. */
        fun of(json: String?): Release? = try {
            json?.let(::JSONObject)?.run {
                Release(getString("version"), getLong("code"), getString("url"), getLong("size"),
                    if (isNull("sha256")) null else getString("sha256"))
            }
        } catch (_: JSONException) {
            null
        }
    }
}

/**
 * The app's releases on GitHub (quick task 261223-uld). FSB asks for the list with no account, no cookie and nothing
 * about the phone or its owner. What it answers is only a hint of what to download: whether the file may be installed is
 * [UpdateCheck]'s to say, and Android's.
 */
internal class ReleaseFeed(private val client: OkHttpClient = client(), private val url: String = URL) {
    @Volatile private var active: Call? = null

    /** The list as GitHub sent it, or null when it could not be read. [stopped] is asked once the call can be cancelled. */
    fun read(stopped: () -> Boolean = { false }): String? {
        val call = client.newCall(Request.Builder().url(url).header("Accept", "application/vnd.github+json").build())
        active = call
        return try {
            if (stopped()) return null
            call.execute().use { answer ->
                val source = answer.body.source()
                // The list is a few KB a release. One that does not end is not read to its end.
                if (!answer.isSuccessful || source.request(MAX_LIST + 1)) null else source.readUtf8()
            }
        } catch (_: IOException) {
            null
        } finally {
            active = null
        }
    }

    fun cancel() {
        active?.cancel()
    }

    companion object {
        /** FSB's own releases. The extension's and the server's are among them, so it asks for as many as GitHub gives at once. */
        const val URL = "https://api.github.com/repos/fullselfbrowsing/FSB/releases?per_page=100"
        private const val MAX_LIST = 2L * 1024 * 1024

        /** Larger than the app will ever be: a size above it is not the app's. */
        private const val MAX_APK = 512L * 1024 * 1024
        private val TAG = Regex("android-v(\\d{1,4})\\.(\\d{1,3})\\.(\\d{1,3})")
        private val DIGEST = Regex("sha256:([0-9a-f]{64})")

        /** A client of its own, never the bridge's pinned one. It keeps no cookies and no cache, and never leaves TLS. */
        fun client(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .followSslRedirects(false)
            .build()

        /**
         * The newest version in [list], or null when it names none. Only a published release counts, and only one whose tag
         * is the app's `android-v<version>` with the APK its workflow attaches, so another product's release in the same
         * repository is never taken for the app. The code follows the version as `build.gradle.kts` makes it.
         */
        fun newest(list: String): Release? = try {
            val all = JSONArray(list)
            (0 until all.length()).mapNotNull { all.optJSONObject(it)?.let(::release) }.maxByOrNull { it.code }
        } catch (_: JSONException) {
            null
        }

        private fun release(entry: JSONObject): Release? {
            if (entry.optBoolean("draft", true) || entry.optBoolean("prerelease", true)) return null
            val (major, minor, patch) = TAG.matchEntire(entry.optString("tag_name"))?.destructured ?: return null
            val version = "$major.$minor.$patch"
            val assets = entry.optJSONArray("assets") ?: return null
            val apk = (0 until assets.length()).mapNotNull(assets::optJSONObject)
                .firstOrNull { it.optString("name") == "fsb-for-android-v$version.apk" && it.optString("state") == "uploaded" } ?: return null
            val url = apk.optString("browser_download_url").takeIf { it.startsWith("https://github.com/") } ?: return null
            val size = apk.optLong("size").takeIf { it in 1..MAX_APK } ?: return null
            return Release(version, major.toLong() * 1_000_000 + minor.toLong() * 1_000 + patch.toLong(), url, size,
                DIGEST.matchEntire(apk.optString("digest"))?.groupValues?.get(1))
        }
    }
}
