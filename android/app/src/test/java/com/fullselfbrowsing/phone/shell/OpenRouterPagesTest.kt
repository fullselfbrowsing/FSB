package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.autopilot.FsbTrial
import com.fullselfbrowsing.phone.autopilot.OpenRouterAccount
import com.fullselfbrowsing.phone.autopilot.RouterModel
import com.fullselfbrowsing.phone.voice.ListenTo
import com.fullselfbrowsing.phone.voice.SavedVoice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class OpenRouterPagesTest {
    private val source = File(StringsFile.res.parentFile, "java/com/fullselfbrowsing/phone")
    private val pages = File(source, "shell/OpenRouterPages.kt").readText()
    private val design = generateSequence(StringsFile.res.absoluteFile) { it.parentFile }.map { File(it, "design/voice/app") }.first { it.exists() }

    private val a = RouterModel("maker/alpha-1", "Alpha 1", 1_000)
    private val b = RouterModel("maker/beta-2", "Beta 2", 1_000)
    private val best = RouterModel.CHAT

    @Test fun `the recommended model stands above the list and not in it`() {
        assertEquals(listOf(a, b), routerRows(listOf(a, best, b), best, best, ""))
    }

    @Test fun `a chosen model that OpenRouter no longer lists stays in sight`() {
        val gone = RouterModel("maker/gone", "Gone", 1_000)
        assertEquals(listOf(gone, a, b), routerRows(listOf(a, b), best, gone, ""))
        assertEquals(listOf(a, b), routerRows(listOf(a, b), best, b, ""))
    }

    @Test fun `the search goes over the name and the id, in any case and with spaces around it`() {
        assertEquals(listOf(b), routerRows(listOf(a, b), best, a, " BETA "))
        assertEquals(listOf(a), routerRows(listOf(a, b), best, a, "alpha-1"))
        assertEquals(emptyList<RouterModel>(), routerRows(listOf(a, b), best, a, "gamma"))
        assertTrue(matches(best, "nvidia"))
    }

    @Test fun `the switch counts for what it was turned on for`() {
        assertFalse(OpenRouterAccount.State(voiceOn = true).voice)
        assertTrue(OpenRouterAccount.State(by = OpenRouterAccount.By.KEY, voiceOn = true).voice)
        assertTrue(OpenRouterAccount.State(trialOn = true).voice)
        assertFalse(OpenRouterAccount.State(by = OpenRouterAccount.By.KEY, trialOn = true).voice)
    }

    // ---- the free trial (D-17) ----
    private val trialPage = File(source, "shell/TrialPage.kt").readText()

    @Test fun `the trial's row says what is left, or why there is nothing`() {
        fun value(phase: FsbTrial.Phase, reason: String? = null, left: Double = 0.93) = trialValue(FsbTrial.View(phase, reason, left), used = true)
        assertEquals("100% left", trialValue(FsbTrial.View(), used = true))
        assertEquals("93% left", value(FsbTrial.Phase.ACTIVE))
        assertEquals("never more than there is", "92% left", value(FsbTrial.Phase.ACTIVE, left = 0.9299))
        assertEquals("57% left", value(FsbTrial.Phase.ACTIVE, left = 1.0 - 0.43))
        assertEquals("not 0 while it still runs", "1% left", value(FsbTrial.Phase.ACTIVE, left = 0.004))
        assertEquals("Ended", value(FsbTrial.Phase.OVER, FsbTrial.SPENT, 0.0))
        assertEquals("a pause passes", "Temporarily paused", value(FsbTrial.Phase.PAUSED, FsbTrial.PAUSED))
        for ((phase, reason) in listOf(FsbTrial.Phase.LIMIT to FsbTrial.NEW_LIMIT, FsbTrial.Phase.UNAVAILABLE to FsbTrial.UNAVAILABLE))
            assertEquals("Not available", value(phase, reason))
        assertEquals("with a key", "Not in use", trialValue(FsbTrial.View(FsbTrial.Phase.OVER, FsbTrial.SPENT, 0.0), used = false))
    }

    /** Decision 0086: a trial has no last day, and a pause names no date. */
    @Test fun `the trial's page says what is left, and more only when it cannot be used`() {
        assertNull(trialLine(FsbTrial.View()))
        assertNull(trialLine(FsbTrial.View(FsbTrial.Phase.ACTIVE)))
        assertEquals("Complimentary Credits are temporarily paused. Connect OpenRouter in FSB", trialLine(FsbTrial.View(FsbTrial.Phase.PAUSED, FsbTrial.PAUSED)))
        assertEquals("Your Complimentary Credits are used up. Connect OpenRouter in FSB", trialLine(FsbTrial.View(FsbTrial.Phase.OVER, FsbTrial.SPENT)))
        assertEquals("Complimentary Credits have limited usage. Once they are used up, connect your own OpenRouter account to keep going.", SettingsCopy.TRIAL_TERMS)
        assertTrue("no empty line under the bar", trialPage.contains("if (line != null) Text(line,"))
        assertFalse("no page names an amount of money", trialPage.contains("Usd") || trialPage.contains("Figures.cost"))
        // No text types an amount or a number of days, and only what is left has a figure.
        for (file in StringsFile.res.listFiles().orEmpty().map { File(it, "strings.xml") }.filter { it.exists() })
            for (line in file.readLines().filter { "\"settings_trial" in it }) {
                val words = line.replace(Regex("%\\d\\\$[sd]"), "")
                assertFalse("${file.parentFile.name} $line", Regex("\\$|\\b30\\b").containsMatchIn(words))
                assertEquals("${file.parentFile.name} $line", "settings_trial_left" in line, words != line)
            }
        for (part in listOf("SettingsCopy.TRIAL_WHAT", "SettingsCopy.TRIAL_TERMS", "SettingsCopy.TRIAL_DATA", "HelpLinks.PRIVACY")) assertTrue(part, trialPage.contains(part))
    }

    /** Whoever has a key of their own has nothing to do with FSB's server, and it hears nothing from them. */
    @Test fun `FSB's server is asked about the trial only where voice runs on it`() {
        val asks = source.walk().filter { it.extension == "kt" }
            .flatMap { file -> Regex("trial\\??\\.refresh\\(\\)").findAll(file.readText()).map { file.name } }.toList().sorted()
        assertEquals(listOf("TrialPage.kt", "VoiceAutopilot.kt", "VoiceAutopilot.kt"), asks)
    }

    /**
     * D-03: turning voice on asks, by its switch in Settings or its button in the onboarding. So does recording one's own
     * voice (issue 250), which is a tap on a button that says so. Nothing else in the app does.
     */
    @Test fun `only turning voice on, or recording one's own, asks for the microphone`() {
        val asks = source.walk().filter { it.extension == "kt" && Regex("launch\\(Manifest.permission.RECORD_AUDIO\\)|requestPermissions\\([^)]*RECORD_AUDIO")
            .containsMatchIn(it.readText()) }.map { it.name }.toList()
        assertEquals(listOf("OpenRouterPages.kt", "YourVoicePage.kt"), asks.sorted())
        val turn = pages.substringAfter("internal fun voiceTurn(").substringBefore("\n}\n")
        assertTrue(turn.contains("!on -> turn(false)\n            hears -> turn(true)\n            else -> ask.launch(Manifest.permission.RECORD_AUDIO)"))
        assertTrue("a refusal leaves it off", turn.substringAfter("if (given) {").substringBefore("} else {").contains("turn(true)"))
        assertFalse(turn.substringAfter("} else {").substringBefore("return VoiceTurn(").contains("turn(true)"))
        // A permission taken away in Android's settings shows as off too.
        assertTrue(turn.contains("on = state?.voice == true && hears"))
        assertEquals("the switch and the onboarding's step", listOf("OnboardingVoice.kt", "OpenRouterPages.kt"),
            source.walk().filter { it.extension == "kt" && Regex("(?<!fun )voiceTurn\\(").containsMatchIn(it.readText()) }.map { it.name }.sorted().toList())
    }

    /** D-16: what voice sends away is said under its switch, whatever the switch, the microphone or the account is. */
    @Test fun `where the words go is said under the switch, always`() {
        val switch = pages.substringAfter("private fun VoiceSwitch(").substringBefore("// ---- the connection ----")
        val after = switch.substringAfter("SwitchRow(SettingsCopy.VOICE_ENABLE").substringAfter("\n")
        assertTrue(after, after.startsWith("        CardNote(voice.where)\n"))
        fun where(state: OpenRouterAccount.State?) = VoiceTurn(state, on = false, refused = false) {}.where
        assertEquals(SettingsCopy.VOICE_WHERE_TRIAL, where(OpenRouterAccount.State()))
        assertEquals(SettingsCopy.VOICE_WHERE, where(OpenRouterAccount.State(by = OpenRouterAccount.By.KEY)))
        assertEquals("until the account is read", SettingsCopy.VOICE_WHERE, where(null))
        assertEquals("While voice is on, what you say and the content of the screens FSB works on go to OpenRouter.", SettingsCopy.VOICE_WHERE)
        assertNotEquals(SettingsCopy.VOICE_WHERE, SettingsCopy.VOICE_WHERE_TRIAL)
        for (file in StringsFile.res.listFiles().orEmpty().map { File(it, "strings.xml") }.filter { it.exists() }) {
            fun line(name: String) = Regex("<string name=\"$name\">([^<]+)</string>").find(file.readText())?.groupValues?.get(1) ?: error("${file.path} $name")
            for (name in listOf("settings_voice_where", "settings_voice_where_trial"))
                assertTrue("${file.path} $name", line(name).contains("OpenRouter") && line(name).contains("FSB"))
        }
    }

    /** D-09: the typed key is in no saved state, no log and no words, and nothing reads the kept one back to a page. */
    @Test fun `the key stays out of everything Android writes down`() {
        assertTrue(pages.contains("var typed by remember { mutableStateOf(\"\") }"))
        assertFalse(Regex("typed by rememberSaveable").containsMatchIn(pages))
        assertFalse(Regex("\\bLog\\.|println|\\.key\\(\\)").containsMatchIn(pages))
        assertTrue(pages.contains("GOOD -> null.also { typed = \"\" }"))
        assertEquals(4, OpenRouterAccount.TAIL_CHARS)
    }

    @Test fun `the pages say what the design says`() {
        val said = mapOf(
            "SettingsAgent" to listOf(SettingsCopy.API, SettingsCopy.CONNECT, SettingsCopy.MODEL, SettingsCopy.VOICE_MODEL, SettingsCopy.SPEECH_TO_TEXT,
                SettingsCopy.VOICE_MODE, SettingsCopy.VOICE_ENABLE),
            "SettingsAgentApi" to listOf(SettingsCopy.CONNECTED),
            "SettingsApi" to listOf(SettingsCopy.SIGN_IN, SettingsCopy.OR_KEY, SettingsCopy.API_KEY, SettingsCopy.CONNECT),
            "SettingsApiOn" to listOf(SettingsCopy.CONNECTED_WITH, SettingsCopy.KEY, SettingsCopy.DISCONNECT),
            "SettingsApiModels" to listOf(SettingsCopy.SEARCH_MODELS, SettingsCopy.RECOMMENDED, SettingsCopy.ALL_MODELS, SettingsCopy.DISCOVERING),
            "SettingsApiModelsFailed" to listOf(SettingsCopy.MODELS_FAILED),
            "SettingsApiVoice" to listOf(SettingsCopy.SEARCH_VOICE_MODELS),
        )
        for ((page, words) in said) {
            val html = File(design, "$page.dc.html").readText().replace("&#39;", "'").replace("&rsquo;", "’")
            for (text in words) assertTrue("$page: $text", html.contains(text))
        }
    }

    @Test fun `the icons are the design's`() {
        val drawn = mapOf("ic_openrouter" to "SettingsApi", "ic_refresh" to "SettingsApiModels", "ic_waveform" to "NoticeVoice")
        val provenance = File(design.parentFile.parentFile, "PROVENANCE.md").readText()
        for ((icon, page) in drawn) {
            val path = Regex("pathData=\"([^\"]+)\"").find(File(StringsFile.res, "drawable/$icon.xml").readText())!!.groupValues[1]
            assertTrue(icon, File(design, "$page.dc.html").readText().contains(path))
            assertTrue(icon, provenance.contains("`$icon`"))
        }
    }

    // ---- the voice lock (issue 250) ----

    @Test fun `whom voice listens to is chosen under its switch, where this build can tell voices apart`() {
        assertTrue(pages.contains("    VoiceSwitch(voiceTurn(state))\n    VoiceLockChoice(open)\n}"))
        val choice = pages.substringAfter("private fun VoiceLockChoice(open: (SettingsRoute) -> Unit) {").substringBefore("\n}\n")
        assertTrue("and where a saved voice shuts everybody out without the model, or is still to be deleted", choice.contains("if (!tells && choice != ListenTo.ME && !store.kept) return"))
        assertTrue(choice.contains("if (tells || store.kept) {\n                CardDivider()\n                ValueRow(SettingsCopy.YOUR_VOICE, savedValue(saved)) { open(SettingsRoute.YourVoice) }"))
        assertTrue("there it is not told to record one", choice.contains("!tells -> CardNote(SettingsCopy.LISTEN_ME_NO_MODEL, dangerHue())"))
        assertTrue(SettingsCopy.listenTo(ListenTo.EVERYONE) in SettingsCopy.LISTEN_ME_NO_MODEL)
        assertTrue(choice.contains("val tells = remember { SpeakerModel.isIn(app) }"))
        assertEquals(listOf("Only me", "Whoever starts", "Everyone"), ListenTo.entries.map(SettingsCopy::listenTo))
        // It is a filter and no proof, and what it lets through is said where it is chosen.
        assertTrue(choice.contains("ListenTo.STARTER -> CardNote(SettingsCopy.LISTEN_STARTER_NOTE)"))
        assertTrue(choice.contains("saved == null || saved == SavedVoice.READY -> CardNote(SettingsCopy.LISTEN_ME_NOTE)"))
        assertTrue("what is shown is what is kept", choice.contains("mutableStateOf(store.listenTo)") && choice.contains("store.listenTo = to\n        choice = to\n"))
        assertEquals("it is kept in one place", 1, Regex("store\\.listenTo = ").findAll(choice).count())
        for (part in listOf("on this phone", "until voice ends", "Once it knows that voice", "where it can tell them apart", "While the phone plays sound, FSB listens to everyone", "Anyone can still stop")) assertTrue(part, part in SettingsCopy.LISTEN_STARTER_NOTE)
        for (part in listOf("only to the voice you saved", "also while the phone plays sound", "now and then you", "now and then somebody else gets through", "a recording of your voice can pass", "Anyone can still stop")) assertTrue(part, part in SettingsCopy.LISTEN_ME_NOTE)
    }

    @Test fun `only its owner lets others in again, or changes the saved voice`() {
        val choice = pages.substringAfter("private fun VoiceLockChoice(").substringBefore("\n}\n").substringAfter("{ to ->").substringBefore("if (tells) {")
        // What is kept decides it: this page may show what was so before another one changed it.
        assertTrue(choice.contains("when {\n                    store.loosens(to) -> scope.launch { if (confirmOwner(activity)) set(to) }\n" +
            "                    to == ListenTo.ME && to != store.listenTo && saved != SavedVoice.READY -> open(SettingsRoute.YourVoice)\n                    else -> set(to)"))
        assertFalse(choice.contains("choice =="))
        assertTrue(pages.substringAfter("private fun VoiceLockChoice(").contains("LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {\n        choice = store.listenTo\n        seen += 1\n    }"))
        val page = File(source, "shell/YourVoicePage.kt").readText()
        val changes = Regex("store\\.(save|delete)\\(|VoiceRecording\\(app\\)|ask\\.launch\\(").findAll(page).map { it.value }.toList()
        assertEquals(listOf("VoiceRecording(app)", "store.save(", "ask.launch(", "store.delete("), changes)
        // Recording and deleting each begin with the prompt, and what is saved comes from a recording.
        assertEquals(2, Regex("scope\\.launch \\{\\s+if \\(!confirmOwner\\(activity\\)\\) return@launch\\n").findAll(page).count())
        for (after in listOf("ask.launch(", "store.delete(", "PERMISSION_GRANTED) begin()")) {
            val before = page.substring(0, page.indexOf(after))
            assertTrue(after, before.substringAfterLast("scope.launch {").contains("if (!confirmOwner(activity)) return@launch"))
        }
        val asks = page.substringAfter("internal suspend fun confirmOwner(").substringBefore("\n}\n")
        assertEquals("a phone without a screen lock asks nothing, and no other", listOf("if (!hasScreenLock(activity)) return true"),
            asks.lines().map(String::trim).filter { "return true" in it })
        assertTrue("no agent acts behind it, nor until FSB is in front again",
            asks.contains("val shown = VaultSurface.promptOpened()\n    return try {\n        prompted(activity) && inFront(activity)\n    } finally {\n        shown()\n    }"))
        assertTrue(page.contains("withTimeoutOrNull(FRONT_MS) { lifecycle.withResumed { true } } == true"))
        assertTrue("the SIM's lock is none", page.contains("fun hasScreenLock(activity: Activity): Boolean = activity.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true"))
        assertTrue(page.contains("var locks by remember { mutableStateOf(hasScreenLock(activity)) }"))
        assertTrue(page.contains("LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { locks = hasScreenLock(activity) }"))
        // The page asks for an unlock where the voice cannot be read, so it has to look again after one.
        assertTrue(page.contains("LaunchedEffect(seen) { saved = withContext(Dispatchers.IO) { store.saved() } }"))
        assertTrue(page.contains("LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { seen += 1 }"))
        assertTrue("a read that began before the voice was deleted does not bring it back", page.contains("saved = SavedVoice.NONE\n                        seen += 1"))
        val prompt = page.substringAfter("private suspend fun prompted(").substringBefore("\n}\n")
        assertTrue(prompt.contains(".setAllowedAuthenticators(BIOMETRIC_STRONG or DEVICE_CREDENTIAL)"))
        assertEquals("only success is a yes", 1, Regex("answer\\(true\\)").findAll(prompt).count())
        assertTrue(prompt.contains("override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = answer(true)"))
        // Without a screen lock whoever finds the phone could save their own.
        assertTrue(page.contains("enabled = locks && saved != null"))
    }

    @Test fun `a talk ends before a voice is recorded or deleted, and reading ends with the page`() {
        val page = File(source, "shell/YourVoicePage.kt").readText()
        val begin = page.substringAfter("    fun begin() {").substringBefore("\n    }\n")
        assertTrue(begin.indexOf("voice?.stop()") in 0 until begin.indexOf("VoiceRecording(app)"))
        assertTrue("behind another app it does not begin", begin.contains("if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return"))
        assertTrue(page.indexOf("voice?.stop()", page.indexOf("DangerRow(SettingsCopy.VOICE_DELETE)")) in 0 until page.indexOf("store.delete()"))
        assertTrue(page.contains("LifecycleEventEffect(Lifecycle.Event.ON_STOP) { end() }"))
        assertTrue(page.contains("DisposableEffect(Unit) { onDispose { end() } }"))
    }

    @Test fun `what is kept of a voice can always be deleted, and who is heard then is said`() {
        val page = File(source, "shell/YourVoicePage.kt").readText()
        assertTrue("one that cannot be read too", page.contains("if (saved?.kept == true) SettingsSection {"))
        assertEquals(listOf("", SettingsCopy.VOICE_NOT_SAVED, SettingsCopy.VOICE_SAVED, SettingsCopy.VOICE_SAVED), (listOf(null) + SavedVoice.entries).map(::savedValue))
        assertTrue(page.contains("CardNote(SettingsCopy.VOICE_UNREADABLE, dangerHue())"))
        val alone = page.indexOf("val alone = store.listenTo == ListenTo.ME")
        assertTrue("asked before it is gone", alone in 0 until page.indexOf("store.delete()"))
        assertTrue(page.contains("if (alone) told = SettingsCopy.VOICE_DELETED to true"))
        assertTrue(page.contains("if (tells) Primary("))
    }

    @Test fun `the bar stays in view, and the page says what is wrong`() {
        val page = File(source, "shell/YourVoicePage.kt").readText()
        // Under the page and not on it: the sentences are longer than many a screen.
        assertTrue(page.contains("SettingsPage(status, SettingsCopy.YOUR_VOICE, back, scroll) { Reading(state, cancel = ::end) }\n            }\n            Learned(state)"))
        assertTrue(page.contains("LaunchedEffect(recording, told) { scroll.scrollTo(0) }"))
        assertTrue(page.contains("silenced == true) Told(VoiceCopy.of(VoiceFace.Line.Silenced), good = false)"))
        assertTrue(page.contains("VoiceRecording.State.Deaf -> told = VoiceCopy.why(VoiceAutopilot.NO_MICROPHONE) to false"))
        assertTrue(page.contains("VoiceRecording.State.Broken -> told = VoiceCopy.why(\"speaker_model\") to false"))
        // Refused for good, Android asks nothing, and only its settings help.
        assertTrue(page.contains("if (refused) microphoneSettings(activity)"))
        assertTrue(pages.contains("if (refused) activity?.let(::microphoneSettings)"))
    }

    @Test fun `there are eight sentences to read in every language`() {
        for (file in StringsFile.res.listFiles().orEmpty().map { File(it, "strings.xml") }.filter { it.exists() }) {
            val text = Regex("<string name=\"settings_voice_sentences\">([^<]+)</string>").find(file.readText())?.groupValues?.get(1) ?: error(file.path)
            val sentences = text.split("\\n")
            assertEquals(file.parentFile.name, 8, sentences.size)
            assertTrue(file.parentFile.name, sentences.all { it.isNotBlank() && it == it.trim() })
        }
        assertEquals(8, SettingsCopy.VOICE_SENTENCES.lines().size)
    }

    @Test fun `what the pill says of the lock fits its one line in every language`() {
        for (file in StringsFile.res.listFiles().orEmpty().map { File(it, "strings.xml") }.filter { it.exists() })
            for (name in listOf("voice_unlocked", "voice_everyone")) {
                val text = Regex("<string name=\"$name\">([^<]+)</string>").find(file.readText())?.groupValues?.get(1) ?: error("${file.path} $name")
                assertTrue("${file.parentFile.name} $text", text.length <= 33)
            }
    }
}
