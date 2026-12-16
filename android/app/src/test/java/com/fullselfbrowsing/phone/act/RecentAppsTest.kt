package com.fullselfbrowsing.phone.act

import org.junit.Assert.assertEquals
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
            ),
        )
        assertEquals(
            listOf(
                "camera app  app://com.example.camera",
                "Chrome  app://com.android.chrome",
                "com.example.blank  app://com.example.blank",
                "WhatsApp  app://com.whatsapp",
            ),
            block.lines(),
        )
        assertEquals("", AppCatalog.block(emptyList()))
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
        // Noted only while an agent is connected, and forgotten when it is stopped.
        assertTrue(service.contains("if (!bridge.dropped && pkg != packageName && catalog.list().any { it.packageName == pkg }) recentApps.note(pkg)"))
        val stop = service.substringAfter("internal fun stopAgent(").substringBefore("\n    }\n")
        assertTrue(stop.contains("recentApps.clear()"))
    }
}
