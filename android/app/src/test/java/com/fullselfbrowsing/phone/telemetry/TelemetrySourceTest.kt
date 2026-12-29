package com.fullselfbrowsing.phone.telemetry

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** What the telemetry may read and where it is wired, read from the source (quick task 261221-8yq). */
class TelemetrySourceTest {
    private val main = "android/app/src/main/java/com/fullselfbrowsing/phone"
    private val files = repoFile("$main/telemetry").listFiles()!!.sortedBy { it.name }
    private val service = repoFile("$main/PhoneAccessibilityService.kt").readText()

    /** The code without its comments, whose words are free. */
    private fun code(file: File): String = file.readText().replace(Regex("(?s)/\\*.*?\\*/"), "").replace(Regex("(?m)(?<!:)//.*$"), "")

    @Test
    fun everyFileNamesWhatItPorts() {
        assertEquals(
            listOf("FailureClassifier.kt", "FailureReporter.kt", "FailureSchema.kt", "InstallIdentity.kt", "TaskReporter.kt", "Telemetry.kt",
                "TelemetryBeat.kt", "TelemetryGate.kt", "TelemetryPost.kt", "TelemetryStore.kt", "UsageReporter.kt"),
            files.map { it.name },
        )
        for (file in files) {
            assertTrue(file.name, file.readText().contains("83c8ca67"))
            assertTrue(file.name, Regex("extension/[a-z/-]+\\.js").containsMatchIn(file.readText()))
        }
    }

    @Test
    fun nothingHereReadsTheScreenAnArgumentOrAnErrorsWords() {
        for (file in files) {
            val code = code(file)
            for (needle in listOf(
                "packageName", "nodeLabel", "contentDescription", "AccessibilityNodeInfo", "EnvelopeCodec", "ResultWords", "ActionContext",
                "\"image\"", "\"url\"", "\"error\"", "\"title\"", "\"package\"", "ANDROID_ID", "Build.MODEL",
                "Build.MANUFACTURER", "DEVICE_NAME", "DeviceName", "deviceName", "deviceId", "accountManager", "println",
            )) assertFalse("${file.name} names $needle", code.contains(needle))
            // From the rest of the app: a result, the switches and the build. Nothing that knows the screen.
            val own = Regex("(?m)^import com\\.fullselfbrowsing\\.phone\\.(.*)$").findAll(code).map { it.groupValues[1] }.toSet()
            assertTrue("${file.name}: $own", setOf("BuildConfig", "bridge.HandleResult", "shell.PhoneSettings").containsAll(own))
        }
        // One field of a result is read, to tell a failed task from a refused call. The rest is its code and success.
        val classifier = code(files.single { it.name == "FailureClassifier.kt" })
        assertEquals(listOf("result.payload[\"status\"]"), Regex("result\\.payload[^ )]*").findAll(classifier).map { it.value }.toList())
        assertEquals(1, files.sumOf { Regex("\\.payload\\b").findAll(code(it)).count() })
    }

    @Test
    fun onlyTheThreeAddressesAreEverPostedTo() {
        val urls = files.flatMap { Regex("https?://[^\"]+").findAll(code(it)).map { url -> url.value } }
        assertEquals(
            listOf("events", "failures/v1", "tasks/v1").map { "https://full-selfbrowsing.com/api/telemetry/$it" },
            urls,
        )
        val post = code(files.single { it.name == "TelemetryPost.kt" })
        for (call in listOf(".followRedirects(false)", ".followSslRedirects(false)", ".callTimeout(TIMEOUT_S, TimeUnit.SECONDS)", "isOneShot() = true")) {
            assertTrue(call, post.contains(call))
        }
        for (never in listOf("header(", "cookieJar", "cache(", "addInterceptor")) assertFalse(never, post.contains(never))
        for (file in files) if (file.name != "TelemetryPost.kt") assertFalse(file.name, code(file).contains("okhttp"))
    }

    @Test
    fun theLogIsADebugBuildsAndHoldsCountsAndStatusesOnly() {
        for (file in files) {
            val code = code(file)
            assertEquals(file.name, if (file.name == "Telemetry.kt") 1 else 0, Regex("\\bLog\\.").findAll(code).count())
        }
        assertTrue(files.single { it.name == "Telemetry.kt" }.readText().contains("{ if (BuildConfig.DEBUG) Log.d(TAG, it) }"))
        val logged = files.flatMap { Regex("(?m)^\\s+log\\((.*)\\)$").findAll(code(it)).map { line -> line.groupValues[1] } }
        assertEquals(
            listOf("\"failures: \${batch.getJSONArray(\"failures\").length()}, \$outcome\"", "\"tasks: \$sent of \${batch.size}, \$outcome\"",
                "\"events: \${batch.events.size}, \$outcome\""),
            logged,
        )
    }

    @Test
    fun thereIsNoEmojiAnywhereInIt() {
        val sources = files + repoFile("android/app/src/test/java/com/fullselfbrowsing/phone/telemetry").listFiles()!! +
            repoFile("android/app/src/test/resources/telemetry").listFiles()!!
        for (file in sources) {
            assertTrue(file.name, file.readText().codePoints().allMatch { it < 0x2190 })
        }
    }

    @Test
    fun itNeverWakesThePhoneAndAsksForNothingNew() {
        for (file in files) {
            for (never in listOf("AlarmManager", "WorkManager", "WakeLock", "JobScheduler", "ConnectivityManager", "startForeground")) {
                assertFalse("${file.name} $never", code(file).contains(never))
            }
        }
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        // ACCESS_NETWORK_STATE is the updater's: its daily job names a network (quick task 261223-uld). The beats read none.
        for (never in listOf("WAKE_LOCK", "SCHEDULE_EXACT_ALARM")) assertFalse(never, manifest.contains(never))
    }

    @Test
    fun theServiceFeedsItAndStopsIt() {
        val lazy = service.substringAfter("val bridge: BridgeClient by lazy {").substringBefore("\n    val executor: ActionExecutor by lazy {")
        val opened = lazy.substringAfter("client.onAuthSocketOpened = {").substringBefore("\n            }\n")
        assertTrue(opened.contains("telemetry.connected()"))
        val dropped = lazy.substringAfter("client.onDisconnected = {").substringBefore("\n            }\n")
        assertTrue(dropped.contains("telemetry.disconnected()"))
        assertEquals("only the binding's own socket starts it", 1, service.split("telemetry.connected()").size - 1)
        val answered = lazy.substringAfter("client.onAnswered = { type, tool, argKeys, result, tookMs ->").substringBefore("\n            }\n")
        assertTrue(answered.contains("telemetry.answered(type, tool, argKeys, result)"))
        assertTrue(service.contains("override fun taskUsed(tokens: Long, cached: Long, whole: Boolean) = telemetry.taskEnded(tokens, cached, whole)"))
        assertTrue(service.contains("if (bridge.lease.heldByTerminal(SystemClock.elapsedRealtime()) > 0) 1 else 0"))

        val connected = service.substringAfter("override fun onServiceConnected() {").substringBefore("\n    }\n")
        val posted = connected.substringAfter("UsageMeter.install(this).onCounted = telemetry.counted").substringBefore("}")
        assertTrue(posted.contains("telemetry.started()"))
        val changed = service.substringAfter("private fun settingChanged(key: String?) {").substringBefore("\n    }\n")
        assertTrue(changed.contains("PhoneSettings.USAGE_REPORTS, PhoneSettings.FAILURE_REPORTS -> telemetry.switched()"))

        // An instance started only for a Grant or Deny never made it, and must not make it to close it.
        val destroy = service.substringAfter("override fun onDestroy() {").substringBefore("\n    }\n")
        val close = destroy.substringAfter("if (telemetryLazy.isInitialized()) {").substringBefore("\n        }\n")
        assertTrue(close.contains("if (it.onCounted === telemetry.counted) it.onCounted = null"))
        assertTrue(close.contains("telemetry.close()"))
        assertTrue(destroy.indexOf("bridge.shutDown()") < destroy.indexOf("telemetry.close()"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
