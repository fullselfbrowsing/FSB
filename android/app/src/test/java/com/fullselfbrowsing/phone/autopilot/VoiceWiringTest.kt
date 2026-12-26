package com.fullselfbrowsing.phone.autopilot

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Phase 14: how the voice autopilot is joined to the service, where only the source can be asked. */
class VoiceWiringTest {
    private val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
    private val service = source("PhoneAccessibilityService.kt")

    private fun source(path: String) = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/$path").readText()

    private fun String.of(from: String, to: String): String {
        assertTrue(from, contains(from))
        return substringAfter(from).substringBefore(to)
    }

    @Test
    fun aLockedPhoneEndsTheVoiceAndGetsNoMicrophone() {
        assertTrue(service.of("internal fun screenWentOff() {", "\n    }").contains("voice.cut()"))
        val start = source("voice/VoiceService.kt").of("override fun onStartCommand", "\n    }")
        val asks = start.indexOf("!phone.voiceMayStart() ->")
        assertTrue(asks > 0)
        assertTrue("the unlock comes before the microphone", asks < start.indexOf("hold(phone) ->"))
        // Nothing starts the microphone again by itself.
        assertTrue(start.trimEnd().endsWith("return START_NOT_STICKY"))
    }

    @Test
    fun aSpokenTaskLooksAtTheScreenOnlyOnceTheNotificationsAreClosed() {
        val begins = service.of("override fun taskBegins() {", "\n        }")
        assertTrue(begins.trimEnd().endsWith("uncover()"))
        val waits = service.of("private fun uncover() {", "\n    }")
        assertTrue(waits.contains("if (!shadeOpen()) return"))
        assertTrue("it does not wait for good", waits.contains("SystemClock.elapsedRealtime() < until"))
    }

    @Test
    fun aQuestionThatWasLeftStillRunsOut() {
        // The sheet's own timer goes with its window, and the call would wait for an answer nobody can give any more.
        val shows = service.of("private fun showGate() {", "\n    }")
        assertTrue(shows.contains("if (supervisor.gate.promptId == asked) supervisor.gate.refresh()"))
        assertTrue(shows.contains("supervisor.gate.remainingMs() + GATE_SLACK_MS"))
        // Until then the voice pill is back, with its Stop.
        assertTrue(shows.contains("ConfirmationActivity.left = false"))
        assertTrue(service.of("private fun approvalShowing(): Boolean =", "\n\n").contains("!ConfirmationActivity.left"))
        val sheet = source("shell/ConfirmationActivity.kt")
        assertTrue(sheet.of("override fun onStop() {", "\n    }").contains("left = true"))
    }

    @Test
    fun whatIsSaidIsNotWrittenDown() {
        // The log gets fixed lines and counts. The words, the tasks and the answers are the pill's and OpenRouter's.
        val files = listOf("autopilot", "voice").flatMap { File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/$it").listFiles()!!.toList() }
        val lines = files.flatMap { it.readLines() }.filter { Regex("""\blog\(""").containsMatchIn(it) && !it.contains("fun log(") }
        assertTrue(lines.isNotEmpty())
        val spoken = Regex("""\$\{?(text|words|said|task|transcript|message|summary|key|told\.summary|error\.message)\b(?!\.(count|ms|peak|rough|room|n)\b| != null)""")
        for (line in lines) assertFalse(line.trim(), spoken.containsMatchIn(line))
        for (file in files) assertFalse(file.name, Regex("""android\.util\.Log|println\(|getExternal|FileOutputStream""").containsMatchIn(file.readText()))
    }

    @Test
    fun aTalkHasOneRandomIdForAllItSendsToOpenRouter() {
        // With it OpenRouter keeps a talk with one provider, whose cache is warm from the first call on.
        val talk = source("autopilot/VoiceAutopilot.kt").of("private inner class Talk(", "private val microphone")
        assertTrue(talk.contains("private val id = UUID.randomUUID().toString()"))
        assertEquals("the model, the sorting and the transcripts", 3, Regex("""\bsession = id\b""").findAll(talk).count())
    }

    @Test
    fun whatTheVoiceUsesIsCounted() {
        val talk = source("autopilot/VoiceAutopilot.kt").of("private inner class Talk(", "\n    companion object {")
        // Every way to OpenRouter tells what it took: the model, the sorting and the transcripts.
        assertEquals(2, Regex("""= counted\(OpenRouterChat\(""").findAll(talk).count())
        assertEquals(2, Regex("""\bOpenRouterChat\(""").findAll(talk).count())
        assertTrue(talk.of("Transcription(OpenRouterApi.client", "\n").contains("used = phone::used"))
        assertTrue(talk.of("AutopilotLoop(chat", "\n").contains("used = phone::taskUsed"))
        assertTrue(talk.of("BridgeHands(", "\n            )").contains("acted = phone::acted"))
        // The Overview gets the numbers of the meter, the anonymous report the total of a task.
        val phone = service.of("private inner class ForVoice : VoicePhone {", "\n    }\n")
        assertTrue(phone.of("override fun used(what: Used) {", "\n        }").contains("UsageMeter.current?.voiceReply(what.input.toLong(), what.output.toLong(), what.usd)"))
        assertTrue(phone.of("override fun acted(ok: Boolean) {", "\n        }").contains("UsageMeter.current?.voiceCall(ok)"))
    }

    @Test
    fun theMicrophoneAndTheSessionAskTheSameWhetherThePhonePlaysSound() {
        val talk = source("autopilot/VoiceAutopilot.kt")
        assertEquals(2, Regex("""\bplaying = ::sounds,""").findAll(talk).count())
        assertTrue(talk.contains("private fun sounds() = phone.context.getSystemService(AudioManager::class.java)?.isMusicActive == true"))
    }

    @Test
    fun theTerminalsAutopilotToolsStayRefused() {
        val table = File(root, "mcp/src/phone/tool-surface.ts").readText()
        for (tool in listOf("run_task", "stop_task", "get_task_status")) {
            assertTrue(tool, table.contains(tool))
        }
        val mine = File(root, "android/app/src/main/assets/${AutopilotTools.ASSET}").readText()
        for (tool in listOf("run_task", "stop_task", "get_task_status")) assertEquals(tool, false, mine.contains("\"$tool\""))
    }
}
