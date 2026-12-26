package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ProjectorTest {
    @Test fun captureBudgetLimitsBothBroadAndDeepTrees() {
        val broad = WindowMapper.CaptureBudget()
        assertTrue(broad.includeRoot("com.example.notes", 1))
        repeat(MAX_SCREEN_NODES - 1) { broad.visit(1) }
        // A refused app's window is left out without spending the budget: since 261216-pn4 that is an app set to Off.
        AppAccess.use(AppAccessStore(MemoryPrefs()).apply { setMode("com.example.off", AppAccess.Mode.Off) })
        try {
            assertFalse(broad.includeRoot("com.example.off", 1))
        } finally {
            AppAccess.use(null)
        }
        assertFalse(broad.includeRoot("com.example.overlay", android.view.accessibility.AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY))
        org.junit.Assert.assertThrows(WindowMapper.CaptureLimit::class.java) { broad.visit(1) }
        org.junit.Assert.assertThrows(WindowMapper.CaptureLimit::class.java) { WindowMapper.CaptureBudget().visit(129) }
    }

    @Test
    fun viewsFixtureMatchesGrammarAndMasksSecrets() {
        val fixture = FixtureLoader.load(repoFile("android/spike/fixtures/views.json"))
        val otp = fixture.nodes.first().copy(
            text = "482913",
            hint = "one-time code",
            password = false,
            contentDescription = "verification code",
        )
        val tree = fixture.copy(nodes = fixture.nodes + otp)
        val projector = Projector()
        val result = projector.project(tree)
        assertTrue(result.snapshot.contains("<<untrusted-content>>"))
        assertTrue(result.snapshot.contains("<</untrusted-content>>"))
        assertFalse(result.snapshot.contains("&lt;&lt;untrusted-content"))
        val inner = result.snapshot
            .removePrefix("<<untrusted-content>>")
            .removeSuffix("<</untrusted-content>>")
        // The sections come in the extension's order. One with no line is not printed, and the keyboard is in the
        // header (quick task 261225-rqs).
        val regions = listOf("Dialog", "Navigation", "Header", "Main Content", "Sidebar", "Footer")
        val printed = inner.lines().filter { it.startsWith("## ") }.map { it.removePrefix("## ") }
        assertTrue(printed.toString(), printed.contains("Main Content"))
        assertEquals(regions.filter { it in printed }, printed)
        assertFalse(inner, inner.contains("(none)"))
        assertEquals(1, Regex("Keyboard").findAll(inner).count())
        assertTrue(Regex("`e\\d+: ").containsMatchIn(inner))
        assertTrue(inner.contains("Views"))
        assertFalse(result.snapshot.contains("s3cret-views"))
        assertFalse(result.snapshot.contains("482913"))
        assertTrue(inner.contains("[password]"))
        assertFalse(projector.logSink.contains("s3cret-views"))
        assertFalse(projector.logSink.contains("see you at 7"))
        assertEquals("app://com.example.views/.Main", result.url)
        assertEquals("get_page_snapshot", result.tool)
    }

    @Test
    fun boundsChangeKeepsTheSameRefAndAMissIsStale() {
        val before = FixtureLoader.load(repoFile("android/spike/fixtures/recyclerview-before.json"))
        val after = FixtureLoader.load(repoFile("android/spike/fixtures/recyclerview-after.json"))
        val shifted = shiftBounds(after)
        val refs = RefTable()
        val first = Projector(refs).project(before)
        val second = Projector(refs).project(shifted)
        val beforeRef = Regex("`(e\\d+): ").find(first.snapshot)!!.groupValues[1]
        assertTrue(second.snapshot.contains("`$beforeRef: "))
        val sink = IntArray(1)
        val miss = refs.resolve("e999") { sink[0] += 1 }
        assertEquals("refStale", miss)
        assertEquals(0, sink[0])
    }

    @Test
    fun ownPackageAndOverlayWindowsAreExcluded() {
        val own = UiNode(
            windowId = 1,
            className = "android.widget.Button",
            resourceId = "confirm",
            text = "Confirm",
            contentDescription = "Allow",
            packageName = "com.fullselfbrowsing.phone",
            windowType = 2032,
        )
        val result = Projector().project(Fixture(nodes = listOf(own), packageName = own.packageName, appLabel = "Phone", activity = ".Home"))
        assertFalse(result.snapshot.contains("Confirm"))
        assertFalse(result.snapshot.contains("Allow"))
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        assertTrue(service.contains("getWindows"))
        assertTrue(service.contains("recycle"))
        assertFalse(service.contains("SpyWindow"))
        assertFalse(service.contains("FakeWindowSource"))
    }

    private fun shiftBounds(fixture: Fixture): Fixture {
        return fixture.copy(
            nodes = fixture.nodes.map { node ->
                node.copy(bounds = node.bounds.copy(top = node.bounds.top + 40, bottom = node.bounds.bottom + 40))
            },
        )
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
