package com.fullselfbrowsing.phone.record

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.time.ZoneOffset
import java.util.concurrent.Executor

/** Debug mode's log: what it holds, what it can never hold, how large it gets and how it goes. */
class DebugLogTest {
    @get:Rule val folder = TemporaryFolder()
    private val directory by lazy { File(folder.root, "debug-log") }
    private var time = 1_797_861_600_000L

    private fun log(max: Long = DebugLog.MAX_BYTES, writer: Executor = Executor { it.run() }) =
        DebugLog(directory, writer, "app 0.1.0 android 35", max, { ZoneOffset.UTC }) { time }

    private fun DebugLog.text(): String = ByteArrayOutputStream().also { export(it) }.toString("UTF-8")

    @Test
    fun aCallIsItsNameItsResultAndItsTime() {
        val log = log()
        log.follow(true)
        time += 250
        log.event("connected", "over Wi-Fi")
        log.asked("mcp:execute-action", "click")
        log.answered("mcp:execute-action", "click", success = true, code = null, tookMs = 412)
        log.asked("mcp:get-tabs", null)
        log.answered("mcp:get-tabs", null, success = false, code = "app_off", tookMs = 3)
        assertEquals(
            """
            2026-12-21T14:00:00.000Z debug mode on app 0.1.0 android 35
            2026-12-21T14:00:00.250Z connected over Wi-Fi
            2026-12-21T14:00:00.250Z asked click
            2026-12-21T14:00:00.250Z answered click ok 412 ms
            2026-12-21T14:00:00.250Z asked get-tabs
            2026-12-21T14:00:00.250Z answered get-tabs app_off 3 ms
            """.trimIndent() + "\n",
            log.text(),
        )
    }

    @Test
    fun anActionSaysWhereItsTimeWent() {
        // Quick task 261225-j9n: the picture the recorder waits for, the reading before, the touch, and the wait after.
        val log = log()
        log.follow(true)
        log.acted("go_back", pictureMs = 200, readMs = 18, sendMs = 3, settleMs = 412)
        log.acted("pay 40 to Ana", pictureMs = 0, readMs = 1, sendMs = 2, settleMs = 3)
        log.acted(null, pictureMs = 0, readMs = 1, sendMs = 2, settleMs = 3)
        assertEquals(
            listOf(
                "2026-12-21T14:00:00.000Z acted go_back picture=200 read=18 send=3 settle=412",
                "2026-12-21T14:00:00.000Z acted other picture=0 read=1 send=2 settle=3",
                "2026-12-21T14:00:00.000Z acted other picture=0 read=1 send=2 settle=3",
            ),
            log.text().lines().drop(1).filter(String::isNotEmpty),
        )
    }

    @Test
    fun wordsThatAreNoNameOfFsbsOwnNeverReachIt() {
        val log = log()
        log.follow(true)
        for (text in listOf("pay 40 to Ana", "click\nforged line", "a".repeat(49), "", "4111111111111111", "p@ssw0rd", "é")) {
            log.asked("mcp:execute-action", text)
            log.answered("mcp:execute-action", text, success = false, code = text, tookMs = 1)
            log.asked(text, null)
        }
        val lines = log.text().lines().drop(1).filter(String::isNotEmpty)
        assertEquals(21, lines.size)
        for (line in lines) assertTrue(line, Regex("\\S+ (asked other|answered other other 1 ms)").matches(line))
    }

    @Test
    fun nothingIsKeptWhileItIsOffAndTurningItOffDeletesIt() {
        val log = log()
        log.asked("mcp:get-tabs", null)
        assertFalse(directory.exists())
        assertFalse(log.export(ByteArrayOutputStream()))
        log.follow(true)
        log.event("connected")
        assertTrue(directory.exists())
        log.follow(false)
        assertFalse(directory.exists())
        log.event("disconnected")
        assertFalse(directory.exists())
        // A file an earlier process left goes too, when this one starts with the switch off.
        directory.mkdirs()
        File(directory, "log.txt").writeText("left")
        log().follow(false)
        assertFalse(directory.exists())
    }

    @Test
    fun aLineStillWaitingDoesNotBringTheFilesBack() {
        val waiting = ArrayDeque<Runnable>()
        val log = log(writer = { waiting += it })
        log.follow(true)
        log.event("connected")
        log.follow(false)
        while (waiting.isNotEmpty()) waiting.removeFirst().run()
        assertFalse(directory.exists())
    }

    @Test
    fun turningItOnTwiceStartsItOnce() {
        val log = log()
        log.follow(true)
        log.follow(true)
        assertEquals(1, log.text().lines().count { it.contains("debug mode on") })
    }

    @Test
    fun itStaysUnderItsSizeAndKeepsTheNewestLinesInOrder() {
        val log = log(max = 4_000)
        log.follow(true)
        repeat(500) { log.event("event", "$it") }
        val text = log.text()
        assertTrue("${text.length}", text.length in 2_000..4_100)
        val numbers = text.lines().filter(String::isNotEmpty).map { it.substringAfterLast(' ').toInt() }
        assertEquals((numbers.first()..499).toList(), numbers)
        assertTrue(directory.listFiles().orEmpty().size <= 2)
    }

    @Test
    fun theFileIsNamedForTheDay() {
        assertEquals("fsb-debug-log-2026-12-21.txt", DebugLog.fileName(time, ZoneOffset.UTC))
    }

    /** The service hands it only fixed words, a tool's name and a result's code: never a frame, a package or a label. */
    @Test
    fun theServiceGivesItNoTextFromACallOrTheScreen() {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val service = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        val calls = Regex("""debugLog\.(\w+)\((.*)\)""").findAll(service).map { it.groupValues[1] to it.groupValues[2] }.toList()
        assertTrue("${calls.size}", calls.size >= 12)
        for ((name, arguments) in calls) when (name) {
            "asked" -> assertEquals("type, tool", arguments)
            "answered" -> assertEquals("type, tool, result.success, result.errorCode, tookMs", arguments)
            // Where an action's time went: the tool's name and four counts of milliseconds.
            "acted" -> assertEquals("tool, pictureMs, readMs, sendMs, settleMs", arguments)
            "follow" -> assertEquals("PhoneSettings.read(this).debugMode", arguments)
            // The voice autopilot's lines: numbers and fixed words (the next test).
            "event" if arguments == "\"voice\", line" -> Unit
            else -> assertTrue(arguments, Regex("\"[A-Za-z :]+\"(, (reason|if \\(.*\\) \"over Wi-Fi\" else \"over USB\"))?").matches(arguments))
        }
        // Every reason the agent is stopped for is one of the app's own sentences.
        for (call in Regex("""stopAgent\(([^)]*)""").findAll(service).map { it.groupValues[1] }) {
            assertTrue(call, call.isEmpty() || call.startsWith("KillSwitch.") || call in setOf("explanation", "reason", "if (code == \"advanced_protection\"") || call.contains("reason: String"))
        }
    }

    @Test
    fun theVoiceAutopilotLogsNoWordThatWasSpokenOrShown() {
        val root = File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"), "android/app/src/main/java/com/fullselfbrowsing/phone")
        val lines = listOf("autopilot", "voice").flatMap { File(root, it).walk().filter { file -> file.extension == "kt" } }
            .flatMap { it.readLines() }.filter { Regex("""\blog\("""").containsMatchIn(it) || it.trim().startsWith("\"language=") }
        assertTrue("${lines.size}", lines.size >= 7)
        for (line in lines) for (word in listOf(".text", "words", "said", "task", "history", ".summary}", "\$note", "\$key")) {
            assertFalse(line, line.contains(word))
        }
    }
}
