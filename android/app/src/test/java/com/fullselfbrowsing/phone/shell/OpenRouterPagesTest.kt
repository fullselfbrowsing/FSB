package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.autopilot.FsbTrial
import com.fullselfbrowsing.phone.autopilot.OpenRouterAccount
import com.fullselfbrowsing.phone.autopilot.RouterModel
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

    /** D-03: turning voice on asks, by its switch in Settings or its button in the onboarding, and nothing else in the app does. */
    @Test fun `only turning voice on asks for the microphone`() {
        val asks = source.walk().filter { it.extension == "kt" && Regex("launch\\(Manifest.permission.RECORD_AUDIO\\)|requestPermissions\\([^)]*RECORD_AUDIO")
            .containsMatchIn(it.readText()) }.map { it.name }.toList()
        assertEquals(listOf("OpenRouterPages.kt"), asks)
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
}
