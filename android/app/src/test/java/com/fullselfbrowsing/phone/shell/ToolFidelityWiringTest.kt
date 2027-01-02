package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Quick task 261221-6gm: what the service and the gesture sink join together, which no JVM test can run. */
class ToolFidelityWiringTest {
    private val main = "android/app/src/main/java/com/fullselfbrowsing/phone"
    private val service = read("$main/PhoneAccessibilityService.kt")
    private val sink = read("$main/act/PlatformGestureSink.kt")

    private fun read(path: String) =
        File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"), path).readText()

    private fun String.body(start: String): String {
        assertTrue(start, contains(start))
        return substringAfter(start).substringBefore("\n    }\n")
    }

    private fun assertInOrder(text: String, vararg parts: String) {
        var at = -1
        for (part in parts) {
            val next = text.indexOf(part, at + 1)
            assertTrue("$part, in order", next > at)
            at = next
        }
    }

    @Test
    fun theServiceGivesEachPartItsReaders() {
        for (pin in listOf(
            "client.targetResolver = ::clickTarget",
            "elements = ::shownElements,",
            "platformSink.scrollChainOf = { target, forward -> liveTree.scrollChain(target, forward) }",
            "perception.screenBounds = ::screenBounds",
            "perception.boundsOf = { ref -> liveTree.bounds(ref)?.let { Bounds(it.left, it.top, it.right, it.bottom) } }",
            "perception.captureSink = { overlays, part ->",
        )) assertTrue(pin, service.contains(pin))
        // What one call found goes in after the code's own words, or the words would replace it.
        assertTrue(service.contains(") + ResultWords.fields(errorCode) + detail,"))
        assertTrue(service.contains(") + StaleRef.fields(errorCode) + detail,"))
    }

    @Test
    fun aScreenThatMayNotBeReadGivesNoLinesToChooseFrom() {
        val lines = service.body("private fun shownElements(): List<Element> {")
        assertInOrder(
            lines,
            "if (info.rootless || AppAccess.answer(info.packageName) != null) return emptyList()",
            "if (screenRefusal(fixture.nodes) != null) return emptyList()",
            "projector.collect(",
        )
        // A click by text leaves every other refusal to the call's own check, and reads the screen only after them.
        val click = service.body("private fun clickTarget(raw: String): ClickTarget {")
        assertInOrder(
            click,
            "!= \"click\" || named || text.isNullOrBlank()) return ClickTarget(raw)",
            "if (supervisor.selfDisabled || lockedOut() != null || bridge.linkLost || pauseLatch.paused || supervisor.gate.isPending) return ClickTarget(raw)",
            "AppAccess.answer(info.packageName) != null) return ClickTarget(raw)",
            "TextTarget.resolve(raw, text, shownElements())",
        )
    }

    @Test
    fun everyDragChecksTheSystemsEdges() {
        assertTrue(sink.body("override fun drag(startX: Int").contains("didPerform = clearOfEdges("))
        assertTrue(sink.body("override fun continueStroke(steps: Int) {").contains("didPerform = clearOfEdges(path, safeArea()) && dragPath("))
        val refs = sink.body("override fun dragRefs(source: String, target: String) {")
        assertInOrder(refs, "ScrollPaths.grip(Area(from.left", "if (start == null) {", "dragPath(DragPath(start.first, start.second")
        // The range is the last drag's own.
        assertTrue(sink.body("override fun arm(ref: String?, x: Int, y: Int) {").contains("safeRange = null"))
    }

    @Test
    fun aLongPressOutlastsThePhonesOwnTouchAndHoldDelay() {
        assertTrue(sink.contains("(ViewConfiguration.getLongPressTimeout() + LONG_PRESS_EXTRA_MS).coerceIn(MIN_LONG_PRESS_MS, MAX_LONG_PRESS_MS)"))
        assertEquals(3, sink.split("longPressMs()").size - 1)
        assertFalse(sink.contains(", 400)"))
    }

    @Test
    fun aScrollToAnEdgeStopsOnTimeAndSaysWhereItGot() {
        val edge = sink.body("override fun scrollToEdge(forward: Boolean) {")
        for (pin in listOf(
            "val until = SystemClock.uptimeMillis() + EDGE_MAX_MS",
            "timeLeft = { SystemClock.uptimeMillis() < until }",
            "look = { scrollChainOf(target, forward) }",
            "if (run.moves == 0) edge = true else shortNote = \"at the \$end\"",
            "EdgeLoop.End.CUT -> shortNote = \"not at the \$end yet",
            "EdgeLoop.End.STILL -> shortNote = \"the list stopped moving but says there is more",
            "EdgeLoop.End.STUCK, EdgeLoop.End.GONE -> shortNote = \"not at the \$end:",
        )) assertTrue(pin, edge.contains(pin))
    }

    @Test
    fun aListIsLookedForWhenItIsNoLongerWhereItWas() {
        val tree = read("$main/project/LiveTree.kt")
        assertTrue(tree.contains("Scrollers.chain(WindowMapper.tree(root, windowId, windowType), base, forward, windowId)"))
        assertInOrder(
            tree.body("fun scrollWith(target: ScrollChoice.Target"),
            "onList(root, windowId, windowType, target.path, target.node, action)",
            "Scrollers.follow(WindowMapper.tree(root, windowId, windowType), target)",
        )
    }

    @Test
    fun theAddressCarriesItsTabAndAPictureIsCutAfterItIsPainted() {
        assertTrue(sink.contains("service.startActivity(UrlHandlers.viewIntent(parsed, tab))"))
        assertTrue(read("$main/act/UrlHandlers.kt").contains("if (tab != null) putExtra(Browser.EXTRA_APPLICATION_ID, tab)"))
        val grab = read("$main/act/ScreenshotGrab.kt")
        assertInOrder(grab, "val painted = masked(shot, before, mask()) ?: return null", "cut(painted, part, shortEdge) ?: return null", "bitmap.compress(")
    }

    /** Quick task 261228-prh. The words a press is judged by are read off the live screen here, and nowhere else. */
    @Test
    fun aPressIsGivenTheWordsOnTheControlItReaches() {
        val tree = read("$main/project/LiveTree.kt")
        // At a point the window that takes the touch comes first: a keyboard's is as tall as the screen.
        assertInOrder(
            tree.body("fun maskAt("),
            "Rect().also(window::getBoundsInScreen)",
            "ShownWindows.mayTake(window.type, Bounds(area.left, area.top, area.right, area.bottom), x, y)",
            "?: maskAt(x, y) { true }",
            "withRoots(among) {",
            "WindowMapper.tree(root, windowId, windowType, POINT_NODES)",
            "ControlText.deepest(tree, x, y)",
            "val control = ControlText.at(tree, x, y)",
            // Another app's overlay counts where it has a control. One that only dims the screen lets the touch through.
            "if (windowType == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY && control == null) return@withRoots false",
            "found = MaskNode(node.text, node.hint, node.contentDescription, node.password, control = control)",
        )
        assertTrue(tree.contains("private const val POINT_NODES = 4 * MAX_SCREEN_NODES"))
        assertInOrder(tree.body("private fun withRoots("), "for (window in windows) {", "if (!among(window)) continue", "visit(root, window.id, window.type)")
        assertInOrder(
            tree.body("fun mask("),
            "if (Projector.clickable(identity)) words(root, node, windowId, windowType, key) ?: return@withRoots false",
            "else around(node, windowId, windowType)",
            "control = words,",
            "takesClick = identity.clickable,",
            "takesHold = identity.longClickable,",
        )
        assertInOrder(
            tree.body("private fun words("),
            "WindowMapper.tree(node, windowId, windowType, CONTROL_NODES)",
            "val own = ControlText.of(here)",
            "if (!ControlText.bare(here)) return own",
            "return refs.pathTo(tree, key)?.let { ControlText.on(tree, it) }?.plus(own)",
        )
        assertInOrder(
            tree.body("private fun around("),
            "var at = node.parent",
            "if (ControlText.takes(WindowMapper.identity(here, windowId, windowType))) {",
            "return ControlText.of(WindowMapper.tree(here, windowId, windowType, CONTROL_NODES))",
            "at = here.parent",
        )
        // A row that moved to where another one stood is not taken for it.
        assertInOrder(
            tree.body("private fun find("),
            "if (same(quick, windowId, windowType, place.node) &&",
            "ControlText.sameWords(place.node) { WindowMapper.tree(quick, windowId, windowType, CONTROL_NODES) }",
            ") return quick",
            "refs.pathTo(tree, key)",
        )
        // Which of two views at one point is on top, and so gets the touch.
        assertTrue(read("$main/project/WindowMapper.kt").contains("drawingOrder = node.drawingOrder,"))
        for (reader in listOf("nodeLookup = { ref -> liveTree.mask(ref) }", "nodeAt = { x, y -> liveTree.maskAt(x, y) }")) {
            assertTrue(reader, service.contains(reader))
        }
        // A recording's step says what the same judge saw in it.
        assertTrue(service.contains("journal.record(pkg, dispatched.tool, EffectClassifier.of(label, node?.control, dispatched.tool), launchPackage)"))
    }
}
