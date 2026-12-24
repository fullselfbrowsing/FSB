package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.TypedSecrets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The phone writes the extension's lines: `eN: role "name" [flags] = "value"`, and only lines that matter. */
class ProjectorGrammarTest {
    private fun text(label: String, top: Int, window: Int = 1) = UiNode(
        windowId = window,
        className = "android.widget.TextView",
        text = label,
        bounds = Bounds(40, top, 900, top + 60),
    )

    private fun screen(vararg children: UiNode, window: Int = 1, type: Int = 1, pkg: String = "com.android.settings") = UiNode(
        windowId = window,
        windowType = type,
        className = "android.widget.FrameLayout",
        bounds = Bounds(0, 0, 1080, 2340),
        packageName = pkg,
        children = listOf(UiNode(windowId = window, windowType = type, className = "android.widget.LinearLayout", children = children.toList())),
    )

    private fun fixture(vararg roots: UiNode, window: Int = 1, viewport: String = "1080x2340") = Fixture(
        nodes = roots.toList(),
        packageName = "com.android.settings",
        appLabel = "Settings",
        activity = ".SubSettings",
        viewport = viewport,
        windowId = window,
    )

    private fun body(result: SnapshotResult): String =
        result.snapshot.removePrefix("<<untrusted-content>>").removeSuffix("<</untrusted-content>>")

    @Test
    fun aRowWithOnlyASwitchIsOneLineWithTheSwitchState() {
        val row = UiNode(
            windowId = 1,
            className = "android.widget.LinearLayout",
            clickable = true,
            bounds = Bounds(0, 400, 1080, 560),
            children = listOf(
                text("Adaptive color tone", 410),
                text("Adjust colors based on light", 470),
                UiNode(windowId = 1, className = "android.widget.Switch", checkable = true, checked = true, bounds = Bounds(900, 420, 1040, 520)),
            ),
        )
        val out = body(Projector().project(fixture(screen(row))))
        assertTrue(out, Regex("`e\\d+: switch \"Adaptive color tone, Adjust colors based on light\" \\[checked]`").containsMatchIn(out))
        assertEquals(1, Regex("Adaptive color tone").findAll(out).count())
        assertFalse(out.contains("\"text\""))
        assertFalse(out.contains("FrameLayout"))
        assertFalse(out.contains("`e1: text \""))
    }

    @Test
    fun aRowWhoseSwitchIsItsOwnTargetKeepsBothLines() {
        val row = UiNode(
            windowId = 1,
            className = "android.widget.LinearLayout",
            clickable = true,
            bounds = Bounds(0, 400, 1080, 560),
            children = listOf(
                text("Eye comfort shield", 410),
                UiNode(windowId = 1, className = "android.widget.Switch", clickable = true, checkable = true, bounds = Bounds(900, 420, 1040, 520)),
            ),
        )
        val out = body(Projector().project(fixture(screen(row))))
        assertTrue(out, out.contains("button \"Eye comfort shield\"`"))
        assertTrue(out, out.contains("switch \"Eye comfort shield\"`"))
        assertFalse(out.contains("switch \"switch\""))
    }

    @Test
    fun unlabeledRadiosGetTheirOwnRefsNamesAndCheckedState() {
        fun option(label: String, top: Int, checked: Boolean) = UiNode(
            windowId = 1,
            className = "android.widget.LinearLayout",
            bounds = Bounds(0, top, 540, top + 300),
            children = listOf(
                text(label, top + 200),
                UiNode(
                    windowId = 1,
                    className = "android.widget.RadioButton",
                    resourceId = "com.android.settings:id/radio",
                    checkable = true,
                    checked = checked,
                    clickable = true,
                    bounds = Bounds(200, top + 250, 300, top + 290),
                ),
            ),
        )
        val refs = RefTable()
        val out = body(Projector(refs).project(fixture(screen(option("Light", 300, false), option("Dark", 700, true)))))
        val light = Regex("`(e\\d+): radio \"Light\"`").find(out)
        val dark = Regex("`(e\\d+): radio \"Dark\" \\[checked]`").find(out)
        assertNotNull(out, light)
        assertNotNull(out, dark)
        assertNotEquals(light!!.groupValues[1], dark!!.groupValues[1])
        assertEquals(light.groupValues[1], refs.resolve(light.groupValues[1]))
        assertEquals(dark.groupValues[1], refs.resolve(dark.groupValues[1]))
    }

    @Test
    fun aSliderShowsItsPositionNotItsRawText() {
        val slider = UiNode(
            windowId = 1,
            className = "android.widget.SeekBar",
            text = "94371840",
            range = RangeValue(type = 0, min = 0f, max = 100f, current = 94f),
            bounds = Bounds(40, 600, 1040, 680),
        )
        val out = body(Projector().project(fixture(screen(text("Brightness", 520), slider))))
        assertTrue(out, out.contains("slider \"Brightness\" = \"94%\"`"))
        assertFalse(out.contains("94371840"))
        val described = slider.copy(stateDescription = "94 percent")
        assertTrue(body(Projector().project(fixture(screen(text("Brightness", 520), described)))).contains("= \"94 percent\""))
    }

    @Test
    fun theStatusBarIsLeftOutUnlessASystemWindowIsInFront() {
        val bar = screen(text("Battery 40 percent.", 10, window = 5), window = 5, type = 3, pkg = "com.android.systemui")
        val app = screen(UiNode(windowId = 1, className = "android.widget.Button", text = "Send", clickable = true, bounds = Bounds(0, 600, 300, 700)))
        val normal = body(Projector().project(fixture(bar, app, window = 1)))
        assertTrue(normal.contains("button \"Send\""))
        assertFalse(normal.contains("Battery"))
        val shade = body(Projector().project(fixture(bar, app, window = 5)))
        assertTrue(shade.contains("Battery 40 percent."))
        assertFalse(shade.contains("Send"))
        // Another app's floating window, such as a chat head, can cover the app, so it is shown with it.
        val head = screen(UiNode(windowId = 6, className = "android.widget.ImageView", contentDescription = "Chat with Rory", clickable = true), window = 6, type = 3, pkg = "com.facebook.orca")
        val covered = body(Projector().project(fixture(bar, app, head, window = 1)))
        assertTrue(covered.contains("button \"Chat with Rory\""))
        assertFalse(covered.contains("Battery"))
        val typing = body(Projector().project(fixture(app, screen(text("q", 2000, window = 7), window = 7, type = 2))))
        assertTrue(typing.contains("Keyboard: visible"))
        assertFalse(typing.contains("\"q\""))
    }

    @Test
    fun theHeaderCarriesTheScreenSizeTheFocusedRefAndScrollEdges() {
        val field = UiNode(
            windowId = 1,
            className = "android.widget.EditText",
            editable = true,
            focused = true,
            hint = "Search settings",
            text = "brightness",
            bounds = Bounds(40, 200, 1040, 300),
        )
        val list = UiNode(
            windowId = 1,
            className = "androidx.recyclerview.widget.RecyclerView",
            scrollable = true,
            canScrollForward = true,
            bounds = Bounds(0, 300, 1080, 2340),
            children = listOf(text("Display", 400)),
        )
        val out = body(Projector().project(fixture(screen(field, list))))
        val ref = Regex("`(e\\d+): textbox \"Search settings\" = \"brightness\"`").find(out)
        assertNotNull(out, ref)
        assertTrue(out, out.contains("| Viewport: 1080x2340 |"))
        assertTrue(out, out.contains("| Focus: ${ref!!.groupValues[1]}"))
        assertTrue(out, out.contains("| Scroll: scrollable | atTop |"))
        assertTrue(out, Regex("`e\\d+: list \\[scrollable]`").containsMatchIn(out))
    }

    @Test
    fun clickableCustomViewsAreButtonsAndWebLinksAreLinks() {
        val icon = UiNode(
            windowId = 1,
            className = "com.android.launcher3.BubbleTextView",
            text = "Chrome",
            clickable = true,
            bounds = Bounds(0, 0, 200, 200),
        )
        val link = UiNode(
            windowId = 1,
            className = "android.view.View",
            text = "More information...",
            clickable = true,
            webRole = "link",
            bounds = Bounds(0, 300, 400, 360),
        )
        val wrapped = UiNode(
            windowId = 1,
            className = "android.widget.FrameLayout",
            clickable = true,
            bounds = Bounds(300, 0, 500, 200),
            children = listOf(text("Calculator", 150)),
        )
        val out = body(Projector().project(fixture(screen(icon, link, wrapped))))
        assertTrue(out, out.contains("button \"Chrome\"`"))
        assertTrue(out, out.contains("link \"More information...\"`"))
        assertTrue(out, out.contains("button \"Calculator\"`"))
    }

    @Test
    fun aToolbarButtonLandsInTheHeader() {
        val toolbar = UiNode(
            windowId = 1,
            className = "androidx.appcompat.widget.Toolbar",
            bounds = Bounds(0, 100, 1080, 260),
            children = listOf(
                UiNode(windowId = 1, className = "android.widget.ImageButton", contentDescription = "Navigate up", clickable = true, bounds = Bounds(0, 100, 160, 260)),
            ),
        )
        val out = body(Projector().project(fixture(screen(toolbar))))
        val header = out.substringAfter("## Header").substringBefore("## Main Content")
        assertTrue(out, header.contains("button \"Navigate up\""))
    }

    @Test
    fun theElementCapSaysHowManyWereLeftOut() {
        val buttons = List(160) {
            UiNode(windowId = 1, className = "android.widget.Button", text = "Item $it", clickable = true, bounds = Bounds(0, it * 10, 100, it * 10 + 10))
        }
        val result = Projector().project(fixture(screen(*buttons.toTypedArray())))
        assertEquals(150, result.elementCount)
        assertTrue(body(result).contains("[10 more elements not shown]"))
    }

    @Test
    fun aLongScreenIsCutAtAWholeLine() {
        val texts = List(120) { text("A fairly long line of settings text number $it", 100 + it) }
        val result = Projector().project(fixture(screen(*texts.toTypedArray())), charCap = 2_000)
        val out = body(result)
        assertTrue(out.length <= 2_000)
        assertTrue(out.endsWith("[truncated]\n"))
        assertTrue(out.contains("## Main Content"))
        val last = out.removeSuffix("[truncated]\n").trimEnd('\n').substringAfterLast('\n')
        assertTrue(last, last.endsWith("`"))
    }

    @Test
    fun secretsStayMaskedInNamesAndValues() {
        val secrets = TypedSecrets()
        val password = UiNode(
            windowId = 1,
            className = "android.widget.EditText",
            editable = true,
            password = true,
            hint = "Password",
            text = "hunter22",
            bounds = Bounds(40, 200, 1040, 300),
        )
        val out = body(Projector(secrets = secrets).project(fixture(screen(password))))
        assertFalse(out.contains("hunter22"))
        assertTrue(out, out.contains("[password] = \"••••\""))
    }

    @Test
    fun theScrollHeaderReadsTheInnerListWhenAnAppBarOfTheSameSizeWrapsIt() {
        // Samsung's Display page: a collapsing app bar that can only scroll back, around the list that moves.
        val inner = UiNode(
            windowId = 1,
            className = "androidx.recyclerview.widget.RecyclerView",
            scrollable = true,
            canScrollForward = true,
            bounds = Bounds(0, 0, 1080, 2340),
            children = listOf(text("Light", 400)),
        )
        val outer = UiNode(
            windowId = 1,
            className = "androidx.coordinatorlayout.widget.CoordinatorLayout",
            scrollable = true,
            canScrollBackward = true,
            bounds = Bounds(0, 0, 1080, 2340),
            children = listOf(inner),
        )
        val out = body(Projector().project(fixture(screen(outer))))
        assertTrue(out, out.contains("| Scroll: scrollable | atTop |"))
    }

    @Test
    fun aSidewaysPagerIsNotTheListTheScrollHeaderDescribes() {
        val list = UiNode(
            windowId = 1,
            className = "androidx.recyclerview.widget.RecyclerView",
            scrollable = true,
            canScrollBackward = true,
            bounds = Bounds(0, 300, 1080, 2200),
            children = listOf(text("Chats", 400)),
        )
        val pager = UiNode(
            windowId = 1,
            className = "androidx.viewpager.widget.ViewPager",
            scrollable = true,
            canScrollForward = true,
            horizontalOnly = true,
            bounds = Bounds(0, 0, 1080, 2340),
            children = listOf(list),
        )
        val out = body(Projector().project(fixture(screen(pager))))
        assertTrue(out, out.contains("| Scroll: scrollable | atBottom |"))
    }

    @Test
    fun theScrollHeaderReadsSamsungsSettingsListNotTheCoordinatorAroundIt() {
        // The bounds from a uiautomator dump of Settings > Display on a Galaxy S24 Ultra, opened at the top.
        val list = UiNode(
            windowId = 1,
            className = "androidx.recyclerview.widget.RecyclerView",
            resourceId = "com.android.settings:id/recycler_view",
            scrollable = true,
            canScrollForward = true,
            bounds = Bounds(0, 801, 1080, 2340),
            children = listOf(text("Light", 900)),
        )
        val coordinator = UiNode(
            windowId = 1,
            className = "android.widget.ScrollView",
            resourceId = "com.android.settings:id/coordinator",
            scrollable = true,
            canScrollBackward = true,
            bounds = Bounds(0, 0, 1080, 2340),
            children = listOf(text("Display", 500), list),
        )
        val out = body(Projector().project(fixture(screen(coordinator))))
        assertTrue(out, out.contains("| Scroll: scrollable | atTop |"))
    }

    @Test
    fun aSmallListInsideThePageDoesNotSpeakForThePage() {
        val chips = UiNode(
            windowId = 1,
            className = "androidx.recyclerview.widget.RecyclerView",
            scrollable = true,
            canScrollBackward = true,
            bounds = Bounds(0, 400, 1080, 700),
            children = listOf(text("Recent", 450)),
        )
        val page = UiNode(
            windowId = 1,
            className = "androidx.core.widget.NestedScrollView",
            scrollable = true,
            canScrollForward = true,
            bounds = Bounds(0, 200, 1080, 2340),
            children = listOf(chips),
        )
        val out = body(Projector().project(fixture(screen(page))))
        assertTrue(out, out.contains("| Scroll: scrollable | atTop |"))
    }
}
