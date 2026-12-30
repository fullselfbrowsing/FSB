package com.fullselfbrowsing.phone.shell

import androidx.compose.runtime.saveable.SaverScope
import com.fullselfbrowsing.phone.shell.SettingsRoute.Agent
import com.fullselfbrowsing.phone.shell.SettingsRoute.Appearance
import com.fullselfbrowsing.phone.shell.SettingsRoute.Developer
import com.fullselfbrowsing.phone.shell.SettingsRoute.Help
import com.fullselfbrowsing.phone.shell.SettingsRoute.Home
import com.fullselfbrowsing.phone.shell.SettingsRoute.Language
import com.fullselfbrowsing.phone.shell.SettingsRoute.Legal
import com.fullselfbrowsing.phone.shell.SettingsRoute.LicenceText
import com.fullselfbrowsing.phone.shell.SettingsRoute.Licences
import com.fullselfbrowsing.phone.shell.SettingsRoute.OpenRouter
import com.fullselfbrowsing.phone.shell.SettingsRoute.ChatModel
import com.fullselfbrowsing.phone.shell.SettingsRoute.VoiceModel
import com.fullselfbrowsing.phone.shell.SettingsRoute.PriceAs
import com.fullselfbrowsing.phone.shell.SettingsRoute.Privacy
import com.fullselfbrowsing.phone.shell.SettingsRoute.Replay
import com.fullselfbrowsing.phone.shell.SettingsRoute.Terminal
import com.fullselfbrowsing.phone.shell.SettingsRoute.Trial
import com.fullselfbrowsing.phone.shell.SettingsRoute.Updates
import com.fullselfbrowsing.phone.shell.SettingsRoute.YourVoice
import com.fullselfbrowsing.phone.shell.SettingsStack.dropped
import com.fullselfbrowsing.phone.shell.SettingsStack.home
import com.fullselfbrowsing.phone.shell.SettingsStack.pop
import com.fullselfbrowsing.phone.shell.SettingsStack.push
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The Settings page stack (D-29): its keys, its push and pop rules, and its saver. */
class SettingsStackTest {
    private val pages = listOf(Home, Terminal, Appearance, Language, Agent, Trial, OpenRouter, ChatModel, VoiceModel, YourVoice, PriceAs, Replay,
        Privacy, Updates, Developer, Help, Legal, Licences)

    @Test fun everyRouteKeyComesBack() {
        assertEquals(18, pages.size)
        assertEquals("of() knows every page", pages, SettingsRoute.PAGES)
        for (route in pages) {
            assertEquals("each page's key is its own name", route.toString(), route.key)
            assertEquals(route, SettingsRoute.of(route.key))
        }
        val text = LicenceText("Apache License 2.0")
        assertEquals("LicenceText:Apache License 2.0", text.key)
        assertEquals(text, SettingsRoute.of(text.key))
        assertEquals(LicenceText("a:b"), SettingsRoute.of("LicenceText:a:b"))
        assertEquals((pages + text).size, (pages + text).map { it.key }.toSet().size)

        assertNull(SettingsRoute.of("Nope"))
        assertNull(SettingsRoute.of("LicenceText:"))
        assertNull(SettingsRoute.of(""))
        assertNull(SettingsRoute.of("home"))
    }

    @Test fun pushAndPopFollowTheRules() {
        assertEquals(listOf(Home), home())
        val terminal = push(home(), Terminal)
        assertEquals(listOf(Home, Terminal), terminal)
        assertEquals("a double tap opens it once", listOf(Home, Terminal), push(terminal, Terminal))
        assertEquals("Home is reached by going back", listOf(Home, Terminal), push(terminal, Home))
        assertEquals(listOf(Home), pop(home()))
        assertEquals("never below the home", listOf(Home), pop(pop(pop(terminal))))

        val agent = push(home(), Agent)
        val priceAs = push(agent, PriceAs)
        assertEquals(listOf(Home, Agent, PriceAs), priceAs)
        assertEquals(listOf(Home, Agent), pop(priceAs))

        // A page lower in the stack is gone back to, so each route is in the stack once.
        val text = listOf(Home, Legal, Licences, LicenceText("MIT"))
        assertEquals(listOf(Home, Legal), push(text, Legal))
        assertEquals(listOf(Home, Legal, Licences, LicenceText("MIT"), LicenceText("ISC")), push(text, LicenceText("ISC")))
    }

    @Test fun droppedNamesWhatLeft() {
        assertEquals(listOf(Agent, PriceAs), dropped(listOf(Home, Agent, PriceAs), listOf(Home)))
        assertEquals(listOf(PriceAs), dropped(listOf(Home, Agent, PriceAs), listOf(Home, Agent)))
        assertEquals(emptyList<SettingsRoute>(), dropped(listOf(Home, Agent), listOf(Home, Agent, PriceAs)))
        assertEquals(listOf(LicenceText("MIT")),
            dropped(listOf(Home, Legal, Licences, LicenceText("MIT")), listOf(Home, Legal, Licences, LicenceText("ISC"))))
    }

    @Test fun theSaverRestoresTheStack() {
        val stack = listOf(Home, Legal, Licences, LicenceText("MIT"))
        val saved = with(SettingsStack.Saver) { SaverScope { true }.save(stack) }
        assertEquals("kept as plain strings", listOf("Home", "Legal", "Licences", "LicenceText:MIT"), saved)
        assertEquals(stack, SettingsStack.Saver.restore(saved!!))

        assertEquals(listOf(Home, Terminal), SettingsStack.Saver.restore(listOf("Terminal")))
        assertEquals(listOf(Home), SettingsStack.Saver.restore(listOf("Nope")))
        assertEquals(listOf(Home), SettingsStack.Saver.restore(emptyList<Any>()))
        // Keys that come back out of order, twice, or not as strings still give a stack with Home at its bottom.
        assertEquals(listOf(Home, Terminal), SettingsStack.Saver.restore(listOf("Terminal", "Home", "Terminal", 7, "LicenceText:")))
        assertEquals(listOf(Home, Privacy), SettingsStack.Saver.restore(listOf("Home", "Privacy")))
    }
}
