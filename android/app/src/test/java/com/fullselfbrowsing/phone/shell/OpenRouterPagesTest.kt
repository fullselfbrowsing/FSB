package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.autopilot.OpenRouterAccount
import com.fullselfbrowsing.phone.autopilot.RouterModel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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

    @Test fun `voice counts only while OpenRouter is connected`() {
        assertFalse(OpenRouterAccount.State(voiceOn = true).voice)
        assertTrue(OpenRouterAccount.State(by = OpenRouterAccount.By.KEY, voiceOn = true).voice)
    }

    /** D-03: the switch asks, and nothing else in the app does. */
    @Test fun `only the switch in Settings asks for the microphone`() {
        val asks = source.walk().filter { it.extension == "kt" && Regex("launch\\(Manifest.permission.RECORD_AUDIO\\)|requestPermissions\\([^)]*RECORD_AUDIO")
            .containsMatchIn(it.readText()) }.map { it.name }.toList()
        assertEquals(listOf("OpenRouterPages.kt"), asks)
        val switch = pages.substringAfter("private fun VoiceSwitch(").substringBefore("\n}\n")
        assertTrue(switch.contains("!on -> turn(false)\n                    hears -> turn(true)\n                    else -> ask.launch(Manifest.permission.RECORD_AUDIO)"))
        assertTrue("a refusal leaves it off", switch.substringAfter("if (given) {").substringBefore("} else {").contains("turn(true)"))
        assertFalse(switch.substringAfter("} else {").substringBefore("SettingsSection {").contains("turn(true)"))
        // A permission taken away in Android's settings shows as off too.
        assertTrue(switch.contains("state.voice && hears"))
    }

    /** D-16: what voice sends away is said under its switch, whatever the switch, the microphone or the account is. */
    @Test fun `where the words go is said under the switch, always`() {
        val switch = pages.substringAfter("private fun VoiceSwitch(").substringBefore("// ---- the connection ----")
        val after = switch.substringAfter("SwitchRow(SettingsCopy.VOICE_ENABLE").substringAfter("\n        }\n")
        assertTrue(after, after.startsWith("        CardNote(SettingsCopy.VOICE_WHERE)\n"))
        assertEquals("While voice is on, what you say and the content of the screens FSB works on go to OpenRouter.", SettingsCopy.VOICE_WHERE)
        for (file in StringsFile.res.listFiles().orEmpty().map { File(it, "strings.xml") }.filter { it.exists() }) {
            val line = Regex("<string name=\"settings_voice_where\">([^<]+)</string>").find(file.readText())
            assertTrue(file.path, line != null && line.groupValues[1].contains("OpenRouter") && line.groupValues[1].contains("FSB"))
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
