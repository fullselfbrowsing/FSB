package com.fullselfbrowsing.phone.capability

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CapabilityRankTest {
    private val all = CapabilityCatalog.staticCapabilities

    private fun slugs(query: String, foreground: String = "com.example.app") =
        CapabilityCatalog.rank(all, query, foreground).map { it.slug }

    @Test
    fun aTopicWordFindsItsPagesAndNothingElse() {
        assertEquals(setOf("android.settings.battery_saver", "android.settings.battery_usage"), slugs("battery").toSet())
        assertEquals(listOf("android.settings.display"), slugs("brightness"))
        assertEquals(listOf("android.settings.bluetooth"), slugs("pair my headphones"))
        assertEquals(listOf("android.settings.wifi"), slugs("Wi-Fi"))
        assertEquals(listOf("android.settings.sound"), slugs("ringtone volume").take(1))
    }

    @Test
    fun wordsThatNameNothingDoNotMatchEverything() {
        // "settings" is in every settings slug, and "open" in every description. Neither picks one.
        assertEquals(all.size, slugs("open settings").size)
        assertEquals(all.size, slugs("").size)
        assertEquals(listOf("android.settings.battery_saver", "android.settings.battery_usage"),
            slugs("open battery settings").sorted())
    }

    @Test
    fun wordsMatchWholeOrAsALongPrefix() {
        // "on" is a stop word and "ma" too short to be a prefix, so neither reaches "Maps" or "NFC" by accident.
        assertTrue(slugs("on").size == all.size)
        assertTrue(slugs("ma").isEmpty())
        assertEquals(listOf("android.settings.display"), slugs("bright"))
        assertTrue(slugs("xylophone").isEmpty())
    }

    @Test
    fun theAppInFrontBreaksTies() {
        val first = slugs("open", foreground = "com.google.android.apps.maps").first()
        assertEquals("android.maps.search", first)
        val placed = slugs("map", foreground = "com.android.settings")
        assertEquals(listOf("android.maps.search"), placed)
    }

    @Test
    fun aQueryThatNamesTheAppFindsItsShortcutsAndReplies() {
        // Review WR-04: shortcuts and replies have no keywords and do not name the app in their description.
        val shortcut = Capability("shortcut.com.spotify.music.1", "com.spotify.music", "Liked songs", Backing.Shortcut, shortcutId = "1")
        val reply = Capability("reply.com.whatsapp", "com.whatsapp", "Send a reply to the shared conversation", Backing.Reply)
        val items = all + shortcut + reply
        assertEquals(listOf(shortcut.slug), CapabilityCatalog.rank(items, "spotify", "com.example.app").map { it.slug })
        assertEquals(listOf(reply.slug), CapabilityCatalog.rank(items, "whatsapp", "com.example.app").map { it.slug })
        // The filler of package names still names nothing.
        assertEquals(items.size, CapabilityCatalog.rank(items, "com google android", "com.example.app").size)
    }

    @Test
    fun pluralsMatchAndAShortWordIsNotAPrefixOfAnother() {
        // Review IN-01.
        assertEquals(listOf("android.settings.bluetooth"), slugs("speakers"))
        assertEquals(listOf("android.settings.sound"), slugs("ringtones"))
        assertEquals(listOf("android.settings.date"), slugs("timezones"))
        assertEquals(listOf("android.settings.wifi"), slugs("wi fi"))
        val flight = slugs("flight mode")
        assertEquals("android.settings.airplane", flight.first())
        assertFalse(flight.toString(), "android.settings.about" in flight)
    }

    @Test
    fun noPageGrantsAnything() {
        // TS-NOGO: the catalog never opens a page that grants a permission, an account or control of the phone.
        val forbidden = listOf("accessibility", "security", "privacy", "permission", "account", "keyboard", "optimi", "admin", "install", "usage_access")
        for (capability in all) {
            for (word in forbidden) assertFalse(capability.slug, capability.slug.contains(word))
            for (word in forbidden) assertFalse(capability.description, capability.description.lowercase().contains(word))
        }
        assertEquals(all.size, all.map { it.slug }.toSet().size)
    }
}
