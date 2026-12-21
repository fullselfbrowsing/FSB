package com.fullselfbrowsing.phone.act

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class RecentsKeyTest {
    @Test
    fun recentsKeyPressReachesTheSinkAndSucceeds() {
        val keys = mutableListOf<String>()
        val harness = harness(keys)
        val result = harness.executor.execute(frame("""{"key":"recents"}"""))
        assertTrue(result.success)
        assertEquals("recents", result.status)
        assertEquals(listOf("recents"), keys)
        // The key is the whole action: no tap, text, scroll, or Back went with it.
        assertEquals(0, harness.sink.total())
    }

    @Test
    fun recentsWithAModifierIsDroppedBeforeTheSink() {
        val keys = mutableListOf<String>()
        val harness = harness(keys)
        val result = harness.executor.execute(frame("""{"key":"recents","ctrlKey":true}"""))
        assertFalse(result.success)
        assertEquals("dropped_modifier", result.errorCode)
        assertEquals(emptyList<String>(), keys)
    }

    @Test
    fun platformSinkTakesRecentsBehindTheProtectedSurfaceGuard() {
        val sink = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/act/PlatformGestureSink.kt").readText()
        assertTrue(sink.contains("\"recents\""))
        assertTrue(sink.contains("\"keycode_app_switch\""))
        val action = sink.lines().filter { it.contains("GLOBAL_ACTION_RECENTS") }
        assertEquals(1, action.size)
        // Nothing is performed over the app's own protected screens. Home alone may leave a quiet control panel (261221-5vr).
        assertTrue(action.single().contains("!surfaceProtected() &&"))
        val home = sink.lines().single { it.contains("GLOBAL_ACTION_HOME") }
        assertEquals(home.replace("GLOBAL_ACTION_HOME", "GLOBAL_ACTION_RECENTS").replace("leaveProtected", "surfaceProtected"), action.single())
    }

    @Test
    fun platformSinkMapsEachKeyNameToItsOwnGlobalAction() {
        val asked = mutableListOf<Int>()
        val sink = PlatformGestureSink(QuietService())
        sink.globalAction = { action ->
            asked += action
            true
        }
        for (name in listOf("recents", "RECENTS", "keycode_app_switch", "KEYCODE_APP_SWITCH")) {
            asked.clear()
            assertTrue(name, sink.key(name))
            assertEquals(name, listOf(AccessibilityService.GLOBAL_ACTION_RECENTS), asked)
        }
        asked.clear()
        assertTrue(sink.key("home"))
        assertTrue(sink.key("back"))
        assertEquals(listOf(AccessibilityService.GLOBAL_ACTION_HOME, AccessibilityService.GLOBAL_ACTION_BACK), asked)
        // The values the platform defines, so a swapped constant is caught as well as a swapped branch.
        assertEquals(3, AccessibilityService.GLOBAL_ACTION_RECENTS)
        assertEquals(2, AccessibilityService.GLOBAL_ACTION_HOME)
        assertEquals(1, AccessibilityService.GLOBAL_ACTION_BACK)

        // Over the app's own protected screens nothing is asked of the platform.
        asked.clear()
        sink.surfaceProtected = { true }
        assertFalse(sink.key("recents"))
        assertFalse(sink.key("keycode_app_switch"))
        assertFalse("without its own check, home is refused with the rest", sink.key("home"))
        assertEquals(emptyList<Int>(), asked)
        sink.leaveProtected = { false }
        assertTrue(sink.key("home"))
        assertFalse(sink.key("back"))
        assertFalse(sink.key("recents"))
        assertEquals(listOf(AccessibilityService.GLOBAL_ACTION_HOME), asked)
    }

    /** A service that is never bound. The platform's own calls are not reached: the sink's seam answers them. */
    private class QuietService : AccessibilityService() {
        override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit
        override fun onInterrupt() = Unit
    }

    @Test
    fun sinkInterfaceIsUnchangedByRecents() {
        val contract = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/act/GestureSink.kt").readText()
        assertFalse(contract.contains("recents"))
        assertTrue(contract.contains("fun key(name: String): Boolean"))
    }

    private fun frame(params: String): String {
        return """{"id":"1","type":"mcp:execute-action","payload":{"tool":"keyPress","params":$params}}"""
    }

    /** The shared harness, with the executor's sink also noting each key name it is given. */
    private fun harness(keys: MutableList<String>): Harness {
        val sink = RecordingSink()
        val noting = object : GestureSink by sink {
            override fun key(name: String): Boolean {
                keys += name
                return sink.key(name)
            }
        }
        val refs = RefTable()
        val badge = OverlayBadge()
        val supervisor = SafetySupervisor()
        val holder = Harness(sink, refs, badge, supervisor, 33)
        holder.executor = ActionExecutor(
            supervisor = supervisor,
            sink = noting,
            refs = refs,
            badge = badge,
            sdk = 33,
            tree = { holder.tree },
        )
        return holder
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
