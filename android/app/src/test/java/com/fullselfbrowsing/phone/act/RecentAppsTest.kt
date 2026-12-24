package com.fullselfbrowsing.phone.act

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RecentAppsTest {
    @Test
    fun newestFirstOnceEachAndCapped() {
        val recent = RecentApps(limit = 3)
        recent.note("com.example.a")
        recent.note("com.example.b")
        recent.note("com.example.a")
        recent.note("com.example.a")
        assertEquals(listOf("com.example.a", "com.example.b"), recent.list())
        recent.note("com.example.c")
        recent.note("com.example.d")
        assertEquals(listOf("com.example.d", "com.example.c", "com.example.a"), recent.list())
        recent.clear()
        assertTrue(recent.list().isEmpty())
    }

    @Test
    fun theAppBlockIsOneSortedLinePerApp() {
        val block = AppCatalog.block(
            listOf(
                Launchable("com.whatsapp", "WhatsApp"),
                Launchable("com.android.chrome", "Chrome"),
                Launchable("com.android.chrome", "Chrome"),
                Launchable("com.example.camera", "  camera\napp "),
                Launchable("com.example.blank", " "),
                // Review IN-03: a second launcher entry keeps its name, and no character makes a line of its own.
                Launchable("com.example.dialer", "Phone"),
                Launchable("com.example.dialer", "Contacts"),
                Launchable("com.example.sneaky", "Notes\u2028Bank  app://com.bank"),
            ),
        )
        assertEquals(
            listOf(
                "camera app  app://com.example.camera",
                "Chrome  app://com.android.chrome",
                "com.example.blank  app://com.example.blank",
                "Notes Bank app://com.bank  app://com.example.sneaky",
                "Phone / Contacts  app://com.example.dialer",
                "WhatsApp  app://com.whatsapp",
            ),
            block.lines(),
        )
        assertEquals("", AppCatalog.block(emptyList()))
    }

    @Test
    fun anAppsLabelIsItsFirstNameOnOneLine() {
        val catalog = AppCatalog(
            listOf(
                Launchable("com.whatsapp", "WhatsApp"),
                Launchable("com.example.camera", "  camera\napp "),
                Launchable("com.example.dialer", " "),
                Launchable("com.example.dialer", "Phone"),
                Launchable("com.example.dialer", "Contacts"),
                Launchable("com.example.blank", " \u200b"),
            ),
        )
        assertEquals("WhatsApp", catalog.label("com.whatsapp"))
        assertEquals("camera app", catalog.label("com.example.camera"))
        assertEquals("Phone", catalog.label("com.example.dialer"))
        assertNull(catalog.label("com.example.blank"))
        assertNull(catalog.label("com.example.unknown"))
    }

    @Test
    fun onlyAnAppTheAgentBroughtToTheFrontIsNoted() {
        // Review CR-02: the list is filled after the agent's own actions, never from the person's app switching.
        val launchable = listOf("com.example.mail", "com.example.maps")
        val refused = { pkg: String -> pkg == "com.example.maps" }
        assertTrue(RecentApps.worthNoting(true, "com.example.mail", "com.fullselfbrowsing.phone", launchable, refused))
        assertFalse(RecentApps.worthNoting(false, "com.example.mail", "com.fullselfbrowsing.phone", launchable, refused))
        assertFalse(RecentApps.worthNoting(true, "com.fullselfbrowsing.phone", "com.fullselfbrowsing.phone", launchable + "com.fullselfbrowsing.phone", refused))
        assertFalse(RecentApps.worthNoting(true, "com.android.systemui", "com.fullselfbrowsing.phone", launchable, refused))
        assertFalse(RecentApps.worthNoting(true, "com.example.maps", "com.fullselfbrowsing.phone", launchable, refused))
        assertFalse(RecentApps.worthNoting(true, "", "com.fullselfbrowsing.phone", launchable, refused))
    }

    @Test
    fun listTabsSendsTheBlockWrappedAndRecentAppsWithoutTabIds() {
        val service = java.io.File(
            System.getProperty("fsb.repo.root"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt",
        ).readText()
        val listing = service.substringAfter("private fun listAppWindows(): HandleResult {").substringBefore("\n    }\n")
        assertTrue(listing.contains("catalog.refreshIfOlder("))
        assertTrue(listing.contains("\"launchableApps\" to DataMark.wrap(block)"))
        val recent = listing.substringAfter("val recent = ").substringBefore("val block")
        assertTrue(recent.contains("\"url\" to \"app://\$pkg\""))
        assertTrue(!recent.contains("tabId"))
        // Nothing notes an app from the window events, which include the person's own app switching.
        val events = service.substringAfter("override fun onAccessibilityEvent(").substringBefore("private val observeScreen")
        assertFalse(events.contains("recentApps.note("))
    }
}
