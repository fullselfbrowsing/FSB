package com.fullselfbrowsing.phone.update

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Which of GitHub's releases is the app's newest, and how the list is asked for (quick task 261223-uld). */
class ReleaseFeedTest {
    /** GitHub's answer for the old repository's 0.1.0 on 2026-12-23, under the address the app is released at now. */
    private val published = checkNotNull(javaClass.getResource("/update/releases.json")).readText()

    /** The newest of FSB's other releases on 2026-12-24, as GitHub lists them, without their texts and authors. */
    private val others = checkNotNull(javaClass.getResource("/update/fsb-releases.json")).readText()

    /** One release as GitHub lists it, changed by [edit]. */
    private fun entry(version: String, edit: JSONObject.() -> Unit = {}): JSONObject =
        JSONObject(JSONArray(published).getJSONObject(0).toString().replace("0.1.0", version)).apply(edit)

    private fun list(vararg entries: JSONObject) = JSONArray(entries.toList()).toString()
    private fun JSONObject.apk(): JSONObject = getJSONArray("assets").getJSONObject(0)

    @Test
    fun theFirstReleaseReadsAsGithubPublishedIt() {
        assertEquals(
            Release(
                "0.1.0", 1000L,
                "https://github.com/fullselfbrowsing/FSB/releases/download/android-v0.1.0/fsb-for-android-v0.1.0.apk",
                108_234_624L, "b6287a764a57044038d9d0c8a40b5cafc60d302c6f460b9d74c6997ac56729a6",
            ),
            ReleaseFeed.newest(published),
        )
    }

    @Test
    fun theHighestVersionWinsWhateverTheOrder() {
        // By number, not by letter: 0.10.0 is after 0.9.0. The code is the one build.gradle.kts gives that version.
        val versions = listOf("0.9.0", "0.10.0", "0.2.12", "0.10.1", "0.1.0")
        for (order in listOf(versions, versions.reversed(), versions.sorted())) {
            val newest = ReleaseFeed.newest(list(*order.map { entry(it) }.toTypedArray()))
            assertEquals("0.10.1" to 10_001L, newest?.version to newest?.code)
        }
        assertEquals(1_002_003L, ReleaseFeed.newest(list(entry("1.2.3")))?.code)
        val gradle = updateSource("android/app/build.gradle.kts")
        assertTrue(gradle.contains("major * 1_000_000 + minor * 1_000 + patch"))
    }

    @Test
    fun onlyAPublishedReleaseOfTheAppCounts() {
        val old = entry("0.1.0")
        val refused = mapOf<String, JSONObject>(
            "a draft" to entry("9.0.0") { put("draft", true) },
            "a prerelease" to entry("9.0.0") { put("prerelease", true) },
            "the extension's tag" to entry("9.0.0") { put("tag_name", "v9.0.0") },
            "the server's tag" to entry("9.0.0") { put("tag_name", "mcp-v9.0.0") },
            "a suffix" to entry("9.0.0") { put("tag_name", "android-v9.0.0-rc1") },
            "a tag that only holds the app's" to entry("9.0.0") { put("tag_name", "not-android-v9.0.0") },
            "no assets" to entry("9.0.0") { put("assets", JSONArray()) },
            "assets of another kind" to entry("9.0.0") { put("assets", "none") },
            "another version's APK" to entry("9.0.0") { apk().put("name", "fsb-for-android-v0.1.0.apk") },
            "an upload under way" to entry("9.0.0") { apk().put("state", "starter") },
            "another host" to entry("9.0.0") { apk().put("browser_download_url", "https://github.com.example.org/fsb.apk") },
            "no TLS" to entry("9.0.0") { apk().put("browser_download_url", "http://github.com/fsb.apk") },
            "no size" to entry("9.0.0") { apk().remove("size") },
            "a size no FSB has" to entry("9.0.0") { apk().put("size", 600L * 1024 * 1024) },
        )
        for ((why, one) in refused) {
            assertEquals(why, "0.1.0", ReleaseFeed.newest(list(one, old))?.version)
            assertNull(why, ReleaseFeed.newest(list(one)))
        }
        assertEquals("9.0.0", ReleaseFeed.newest(list(entry("9.0.0"), old))?.version)
    }

    @Test
    fun theExtensionsAndTheServersReleasesAreNeverTheApps() {
        val list = JSONArray(others)
        val products = (0 until list.length()).map { list.getJSONObject(it).getString("tag_name").substringBefore("-v") }.toSet()
        assertEquals(setOf("extension", "mcp"), products)
        assertNull(ReleaseFeed.newest(others))
        // The app's own is found behind them, wherever it stands.
        list.put(entry("0.2.0"))
        assertEquals("0.2.0", ReleaseFeed.newest(list.toString())?.version)
    }

    @Test
    fun aHashGithubDoesNotGiveIsNone() {
        for (digest in listOf("", "sha512:ab", "sha256:xyz")) {
            val release = ReleaseFeed.newest(list(entry("0.3.0") { apk().put("digest", digest) }))
            assertNotNull(digest, release)
            assertNull(digest, release!!.sha256)
        }
        assertNull(ReleaseFeed.newest(list(entry("0.3.0") { apk().put("digest", JSONObject.NULL) }))!!.sha256)
    }

    @Test
    fun anAnswerThatIsNoListNamesNothing() {
        for (text in listOf("", "{}", "[]", "[1, null, \"a\"]", "<html>", """{"message":"API rate limit exceeded"}""")) {
            assertNull(text, ReleaseFeed.newest(text))
        }
    }

    @Test
    fun aReleaseIsKeptAsItWas() {
        val release = ReleaseFeed.newest(published)!!
        assertEquals(release, Release.of(release.toJson()))
        assertEquals(release.copy(sha256 = null), Release.of(release.copy(sha256 = null).toJson()))
        for (text in listOf(null, "", "{}", """{"version":"0.1.0"}""")) assertNull(Release.of(text))
    }

    @Test
    fun itAsksWithNothingAboutThePhone() {
        UpdateServer { UpdateServer.answer("200 OK", published.toByteArray(), "Set-Cookie: id=1") }.use { server ->
            val feed = ReleaseFeed(url = server.url)
            repeat(2) { assertEquals(published, feed.read()) }
            repeat(2) {
                val request = server.next()
                assertTrue(request.startsWith("GET /"))
                val headers = request.lines().drop(1).filter { it.isNotEmpty() }.associate { it.substringBefore(": ").lowercase() to it.substringAfter(": ") }
                // The cookie of the first answer is not sent back.
                assertEquals(setOf("accept", "host", "connection", "accept-encoding", "user-agent"), headers.keys)
                assertEquals("application/vnd.github+json", headers["accept"])
                assertTrue(headers.getValue("user-agent").startsWith("okhttp/"))
            }
        }
    }

    @Test
    fun anAnswerThatIsNoAnswerReadsAsNone() {
        for (status in listOf("403 Forbidden", "404 Not Found", "500 Oops")) {
            UpdateServer { UpdateServer.answer(status, published.toByteArray()) }.use { assertNull(status, ReleaseFeed(url = it.url).read()) }
        }
        // It hung up, and a list that does not end.
        UpdateServer { null }.use { assertNull(ReleaseFeed(url = it.url).read()) }
        UpdateServer { UpdateServer.answer("200 OK", ByteArray(2 * 1024 * 1024 + 1) { ' '.code.toByte() }) }
            .use { assertNull(ReleaseFeed(url = it.url).read()) }
        UpdateServer { UpdateServer.answer("200 OK", published.toByteArray()) }.use { server ->
            assertNull("stopped before it asked", ReleaseFeed(url = server.url).read { true })
            assertEquals(0, server.heard.size)
        }
    }

    @Test
    fun itAsksGithubForThisAppAndStaysOnTls() {
        assertEquals("https://api.github.com/repos/fullselfbrowsing/FSB/releases?per_page=100", ReleaseFeed.URL)
        val client = ReleaseFeed.client()
        assertFalse("a download is never sent from https to http", client.followSslRedirects)
        assertNull(client.cache)
    }
}
