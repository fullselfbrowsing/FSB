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

    /** D-17: one service for a whole talk. A key that fails is said so, and the trial never steps in for it. */
    @Test
    fun aTalkRunsOnTheOwnersAccountOrOnTheTrialAndNeverOnBoth() {
        val file = source("autopilot/VoiceAutopilot.kt")
        assertEquals("the choice is made once", 1, Regex("""FsbTrial\.of\(""").findAll(file).count())
        assertTrue(file.contains("val trial = if (state.connected) null else FsbTrial.of(phone.context)"))
        val talk = file.substring(file.indexOf("private inner class Talk("))
        assertTrue(talk.contains("private val chatUrl = if (onTrial) FsbTrial.CHAT_URL else OpenRouterChat.URL"))
        assertTrue(talk.contains("private val speechUrl = if (onTrial) FsbTrial.SPEECH_URL else Transcription.URL"))
        assertEquals("the model and the sorting", 2, Regex("""OpenRouterChat\(.*chatUrl.*trial = onTrial""").findAll(talk).count())
        assertEquals(1, Regex("""Transcription\(.*speechUrl.*trial = onTrial""").findAll(talk).count())
    }

    /** The trial's id buys something, and says which phone it is to whoever has it. */
    @Test
    fun theTrialsIdIsInNoReportAndNoLog() {
        for (folder in listOf("telemetry", "record", "bridge", "act")) for (file in File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/$folder").listFiles()!!)
            assertFalse(file.name, Regex("FsbTrial|trialId").containsMatchIn(file.readText()))
        assertFalse(Regex("""\bLog\.|\blog\(""").containsMatchIn(source("autopilot/FsbTrial.kt")))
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

    // ---- the voice lock (issue 250) ----

    @Test
    fun aVoiceIsForgottenWithItsTalk() {
        val talk = source("autopilot/VoiceAutopilot.kt")
        val deaf = talk.of("private fun deaf(why: String?) {", "\n        }")
        // The host wipes the lock, and the model is let go of after the piece at hand.
        assertTrue(deaf.contains("host.close()\n            speaker.close()"))
        assertTrue(source("voice/VoiceHost.kt").of("fun close() {", "\n    }").contains("locked?.close()"))
        // Only the choice is kept, in a file the settings an agent can read know nothing of.
        val kept = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone").walk().filter { it.extension == "kt" && it.readText().contains("VoiceLockStore") }.map { it.name }.sorted().toList()
        assertEquals(listOf("LockedEar.kt", "OpenRouterPages.kt", "VoiceAutopilot.kt", "VoiceLockStore.kt", "YourVoicePage.kt"), kept)
        for (file in listOf("VoiceLock.kt", "LockedEar.kt", "SpeakerModel.kt", "LogMel.kt", "VoiceLearner.kt", "VoiceRecording.kt"))
            assertFalse(file, Regex("SharedPreferences|openFileOutput|writeBytes|okhttp|java\\.net").containsMatchIn(source("voice/$file")))
    }

    /** Without one of these the choice in Settings and the words on the pill stand, and nothing is locked. */
    @Test
    fun theLockIsWiredToTheTalkAndToThePill() {
        val talk = source("autopilot/VoiceAutopilot.kt")
        for (line in listOf(
            "whom = { choice.listenTo.takeIf { it == ListenTo.ME || tells } ?: ListenTo.EVERYONE },",
            "saved = ::saved,",
            "private val choice = VoiceLockStore.of(phone.context)",
            "private fun saved(): Known? = voice ?: choice.voice()?.also { voice = it }", // one that could not be read is asked for again
            "private val tells by lazy { SpeakerModel.isIn(phone.context) }",
            "settled = { sentence, ignored -> locked.sorted(sentence.n, ignored) },",
            "working = { tasks.now().running || session.sortingNow },",
            "locked = locked,\n            tell = session::heard,",
            "override fun unknown(on: Boolean) { faces.unknown(on); draw() }",
            "override fun failed() { faces.unlocked(); draw() }",
            "faces.locked(listening && locked.opens)",
            "fun everyone() = post { talk?.everyone() }",
            "SpeakerThread(open = { SpeakerModel.open(phone.context) }, post = { again(it) })",
            "if (locked.on) speaker.warm()",
        )) assertTrue(line, talk.contains(line))
        assertTrue(source("PhoneAccessibilityService.kt").contains("override fun everyone() = voice.everyone()"))
        assertTrue(talk.of("fun everyone() {", "\n        }").contains("host.open()"))
        assertTrue(source("voice/LockedEar.kt").of("fun close() {", "\n    }").contains("lock.wipe()"))
        assertTrue("a signature has length one", source("voice/SpeakerModel.kt").contains("return unit(told[0])"))
        val pill = source("indicator/VoicePill.kt")
        assertTrue(pill.contains("VoicePillPainter.Tap.EVERYONE -> touches.everyone()"))
        assertTrue("for a screen reader too", pill.of("R.id.voice_pill_everyone -> {", "}").contains("touches.everyone()"))
        assertTrue(pill.contains("if (face?.locked == true) info.addAction(AccessibilityNodeInfo.AccessibilityAction(R.id.voice_pill_everyone"))
    }

    /** What the owner reads to save their voice is no command, and no agent takes the page from under them. */
    @Test
    fun whileTheOwnersVoiceIsRecordedNothingElseListensAndNoAgentLeaves() {
        assertTrue(source("autopilot/VoiceAutopilot.kt").contains("!hears || VoiceRecording.on -> NO_MICROPHONE"))
        assertTrue(service.of("private fun ownScreen(sent: Boolean = false): OwnScreen {", "\n    }\n").contains("protectedSession.ownScreenShowing || VoiceRecording.on\n"))
        // The phone's own page for its PIN covers FSB's, which then does not show any more.
        assertTrue(service.of("private fun deviceUiVisible(): Boolean =", "\n\n").contains("VaultSurface.prompting || VoiceRecording.on"))
        val recording = source("voice/VoiceRecording.kt")
        assertTrue("from the first moment", recording.of("fun start() {", "handler.post").contains("now = this"))
        assertTrue(recording.contains("val on: Boolean get() = now != null"))
        assertTrue(recording.of("private fun end(last: State?) {", "\n    }").contains("microphone.close()\n        learner.close()\n        speaker.close()"))
        assertTrue("one that ends late does not count out the next", recording.contains("if (now === this) now = null"))
        assertTrue("both ways the phone hears are learnt", recording.contains("playing = { learner.second },"))
        // Another app may have the microphone, and the page says so.
        assertTrue(recording.contains("onSilenced = { away -> handler.post { silenced = away; tell() } },"))
        assertTrue(recording.of("private fun tell() {", "\n    }").contains("shown.value = State.Reading(learnt, silenced)"))
        assertTrue("one without the model is told apart from a noisy room", recording.contains("override fun broken() = end(State.Broken)"))
        assertTrue("and so is one whose microphone another app kept", recording.contains("if (print != null) State.Learnt(print) else if (silenced) State.Deaf else State.Failed"))
    }

    /** Whoever cannot see the sentences has them read out, and that voice is not to be saved for theirs. */
    @Test
    fun aScreenReaderIsNotTakenForTheOwner() {
        val recording = source("voice/VoiceRecording.kt")
        assertTrue(recording.contains("if (!readOut && SystemClock.uptimeMillis() >= againAt) learner.frame(frame)"))
        val heed = recording.of("private fun heed(", "\n    }")
        assertTrue(heed.contains("it.audioAttributes.usage == AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY"))
        assertTrue(heed.contains("if (speaks) learner.gap() else againAt = SystemClock.uptimeMillis() + ECHO_MS"))
        assertTrue("one that speaks already too", recording.contains("audio?.activePlaybackConfigurations?.let(::heed)"))
        assertTrue(recording.contains("audio?.registerAudioPlaybackCallback(players, handler)") && recording.contains("audio?.unregisterAudioPlaybackCallback(players)"))
    }

    /** A key is deleted with what it sealed. Under one name the voice would take OpenRouter's key with it. */
    @Test
    fun theVoiceAndTheOpenRouterKeyAreSealedWithKeysOfTheirOwn() {
        assertTrue(source("voice/VoiceLockStore.kt").contains("""KeystoreSeal(it, "fsb.phone.voice.key", "fsb.phone.voice\nv1")"""))
        val account = source("autopilot/OpenRouterAccount.kt")
        assertTrue("whoever is connected stays connected", account.contains("\"fsb.phone.openrouter.key\"") && account.contains("""fsb.phone.openrouter\nv1"""))
    }

    /** What the test build says over USB is read by whoever holds the cable. */
    @Test
    fun theLogOverUsbIsTheTestBuildsAndHasNoWords() {
        val service = source("PhoneAccessibilityService.kt")
        assertEquals(listOf("if (BuildConfig.VOICE_TEST) Log.i(\"fsb-voice\", line)"),
            service.lines().map(String::trim).filter { Regex("""\bLog\.[a-z]+\(""").containsMatchIn(it) })
        assertTrue(service.contains("val now = \"pill \" + (face?.run { \"look=\$look line=\${line.javaClass.simpleName} moves=\$heard locked=\$locked\" } ?: \"gone\")"))
    }

    @Test
    fun whileThePhonePlaysSoundOrListensAsForACallNobodyIsIgnored() {
        val talk = source("autopilot/VoiceAutopilot.kt")
        assertTrue(talk.contains("aside = { onCall || sounds() },"))
        assertTrue(talk.of("onOpen = { call, canceller ->", "},").contains("again { onCall = call }"))
    }
}
