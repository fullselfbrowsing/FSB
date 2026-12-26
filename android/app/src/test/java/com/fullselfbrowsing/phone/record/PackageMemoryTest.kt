package com.fullselfbrowsing.phone.record

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class PackageMemoryTest {
    @get:Rule val tmp = TemporaryFolder()

    @Test fun restoresRankedPackageScopedOutcomes() {
        val file = File(tmp.root, "memory")
        var time = 100L
        val memory = PackageMemory(file) { time++ }
        memory.observed("com.example.clock", "click")
        memory.observed("com.example.clock", "private message body")
        memory.observed("com.example.list", "type")
        memory.finish("com.example.clock", "completed")
        memory.observed("com.example.clock", "click")
        memory.finish("com.example.clock", "partial")
        val restored = PackageMemory(file) { time }
        val results = restored.search("com.example.clock", "tapped", 5)
        assertEquals(2, results.size)
        assertTrue(results.first()["text"].toString().contains("partial"))
        assertTrue(results.first()["text"].toString().startsWith("<<untrusted-content>>"))
        assertEquals(emptyList<Any>(), restored.search("com.example.list", "tapped", 5))
        assertFalse(file.readText().contains("private message body"))
        assertEquals(2, restored.stats("com.example.clock")["totalCount"])
    }

    @Test fun withNoAppNamedEveryAppIsSearchedTheOneInFrontFirst() {
        var time = 1_000L
        val memory = PackageMemory(File(tmp.root, "memory")) { time }
        memory.observed("com.example.notes", "type")
        memory.finish(null, "completed")
        memory.observed("com.example.mail", "type")
        memory.finish(null, "completed")
        val everywhere = memory.search(null, "entered text", 5)
        assertEquals(2, everywhere.size)
        val preferred = memory.search(null, "entered text", 5, prefer = "com.example.notes")
        assertEquals("com.example.notes", preferred.first()["package"])
        // Being in front never makes an entry match a query it does not.
        assertTrue(memory.search(null, "scrolled", 5, prefer = "com.example.notes").isEmpty())
        assertEquals(2, memory.stats(null)["totalCount"])
        assertEquals(1, memory.stats("com.example.mail")["totalCount"])
    }

    @Test fun theToolsThePhoneRunsAreRemembered() {
        val memory = PackageMemory(File(tmp.root, "memory"))
        for (tool in listOf("switch_tab", "open_tab", "keyPress", "cdpScrollAt", "scrollToBottom", "toggleCheckbox")) {
            memory.observed("com.example.app", tool)
        }
        memory.finish(null, "partial")
        val text = memory.search("com.example.app", "partial", 1).single()["text"].toString()
        for (words in listOf("switched app", "opened app", "pressed a key", "scrolled", "toggled control")) {
            assertTrue(words, text.contains(words))
        }
    }

    @Test fun disconnectClosesOnlyObservedPackages() {
        val memory = PackageMemory(File(tmp.root, "memory"))
        memory.observed("com.example.clock", "click")
        memory.finish(null, "partial")
        memory.finish(null, "partial")
        memory.finish("com.example.notes", "completed")
        assertEquals(2, memory.stats(null)["totalCount"])
        assertEquals(1, memory.search("com.example.clock", "partial", 5).size)
        assertTrue(memory.search("com.example.clock", "completed", 5).isEmpty())
    }

    @Test fun clearForgetsEveryAppAndDeletesTheFile() {
        val file = File(tmp.root, PackageMemory.FILE)
        val temp = File(tmp.root, "${PackageMemory.FILE}.new").apply { writeText("left by a write that failed") }
        val memory = PackageMemory(file) { 1_000L }
        memory.observed("com.example.notes", "type")
        memory.finish(null, "completed")
        memory.observed("com.example.mail", "click")
        assertTrue(file.isFile)
        assertEquals(1, memory.search(null, "", 5).size)

        memory.clear()

        assertTrue(memory.search(null, "", 5).isEmpty())
        assertEquals(0, memory.stats(null)["totalCount"])
        assertFalse(file.exists())
        assertFalse(temp.exists())
        assertTrue(PackageMemory(file).search(null, "", 5).isEmpty())
        // What the session in progress visited before the clear is not written when it ends.
        memory.finish(null, "partial")
        assertFalse(file.exists())
        assertTrue(memory.search(null, "", 5).isEmpty())
        // A later session is remembered as before.
        memory.observed("com.example.clock", "scroll")
        memory.finish(null, "completed")
        val after = memory.search(null, "", 5)
        assertEquals(listOf<Any?>("com.example.clock"), after.map { it["package"] })
    }

    @Test fun evictsOldestAndProvidesTwelveUniqueGuides() {
        val file = File(tmp.root, "memory")
        val memory = PackageMemory(file)
        memory.finish("com.example.evicted", "completed")
        repeat(PackageMemory.MAX_ENTRIES) { memory.finish("com.example.list", "completed") }
        assertEquals(PackageMemory.MAX_ENTRIES, memory.stats(null)["totalCount"])
        assertEquals(0, memory.stats("com.example.evicted")["totalCount"])
        assertTrue(file.length() <= PackageMemory.MAX_BYTES)
        assertEquals(12, PackageGuides.text.size)
    }

    @Test fun noGuideTellsTheAgentAnAppIsNotItsToUse() {
        // Every app is open to the agent out of the box since 261216-pn4, so a guide says how to use an app, and the
        // Safeguard's rules say whether it may (261223-pzw).
        for ((app, guide) in PackageGuides.text) {
            assertFalse(app, guide.contains("policy", ignoreCase = true))
            assertFalse(app, guide.contains("hands this app", ignoreCase = true))
        }
        val messages = PackageGuides.text.getValue("com.google.android.apps.messaging")
        assertTrue(messages, messages.contains("before tapping Send"))
        assertTrue(messages, messages.contains("name or number"))
    }
}
