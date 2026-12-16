package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Quick task 261216-600: the agent's actions against the owner's Off and Ask, through a real store. The agent can
 * leave an Off or Ask app, and every app it opens, by package or by web address, is checked.
 */
class AppAccessActionsTest {
    private var now = 1_000_000_000L
    private val store = AppAccessStore(MemoryPrefs()) { now }
    private val asked = mutableListOf<String>()
    private var front: String? = "com.example.mail"
    private var handlers: List<String> = emptyList()
    private val sink = AccessSink()
    private val refs = RefTable()
    private val supervisor = SafetySupervisor()
    private val executor = ActionExecutor(
        supervisor = supervisor,
        sink = sink,
        refs = refs,
        badge = OverlayBadge(),
        sdk = 33,
        tree = { "tree" },
        packageLookup = { front },
        environment = { ActionEnvironment(packageName = front) },
        windowPackage = { id ->
            when (id) {
                21 -> "com.example.off"
                22 -> "com.example.ask"
                else -> null
            }
        },
        urlHandlers = { handlers },
    )

    @Before
    fun install() {
        store.setMode("com.example.off", AppAccess.Mode.Off)
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        store.onAsked = { asked += it }
        AppAccess.use(store)
    }

    @After
    fun reset() {
        AppAccess.use(null)
    }

    @Test
    fun openingAnOffOrAskAppIsRefusedWithItsCode() {
        assertEquals("app_off", run("open_tab", """{"url":"app://com.example.off"}""").errorCode)
        assertEquals("app_ask", run("open_tab", """{"url":"app://com.example.ask"}""").errorCode)
        assertEquals(0, sink.launches)
        assertFalse(supervisor.selfDisabled)
    }

    @Test
    fun aRepeatedAskQueuesOneRequest() {
        assertEquals("app_ask", run("navigate", """{"url":"app://com.example.ask"}""").errorCode)
        assertEquals("app_ask", run("navigate", """{"url":"app://com.example.ask"}""").errorCode)
        assertEquals(listOf("com.example.ask"), store.pending().map { it.pkg })
        assertEquals(listOf("com.example.ask"), asked)
        assertEquals(0, sink.launches)
    }

    @Test
    fun switchingToAnOffOrAskWindowIsRefused() {
        assertEquals("app_off", run("switch_tab", """{"tabId":21}""").errorCode)
        assertEquals("app_ask", run("switch_tab", """{"tabId":22}""").errorCode)
        assertEquals(0, sink.launches)
        assertEquals(listOf("com.example.ask"), asked)
    }

    @Test
    fun theAgentCanLeaveAnOffAppButNotTouchIt() {
        front = "com.example.off"
        refs.assign(UiNode(windowId = 1, resourceId = "a", className = "android.widget.Button", text = "A"))
        assertEquals("app_off", run("back", """{"ref":"e1"}""").errorCode)
        assertEquals(0, sink.backs)
        assertTrue(run("back", "{}").success)
        assertTrue(run("go_back", "{}").success)
        assertEquals(2, sink.backs)
        assertTrue(run("close_tab", "{}").success)
        assertEquals(1, sink.homes)
        val opened = run("open_tab", """{"url":"app://com.example.mail"}""")
        assertTrue(opened.errorCode, opened.success)
        assertEquals("com.example.mail", sink.launchedPackage)
        assertFalse(supervisor.selfDisabled)
    }

    @Test
    fun aWebAddressIsCheckedAgainstTheAppsThatWouldOpenIt() {
        handlers = listOf("com.example.ask")
        assertEquals("app_ask", run("open_tab", """{"url":"https://example.com/a"}""").errorCode)
        // No default: the system would ask, and any candidate could open it.
        handlers = listOf("com.example.browser", "com.example.off")
        assertEquals("app_off", run("open_tab", """{"url":"https://example.com/b"}""").errorCode)
        assertEquals(0, sink.urls)
        handlers = listOf("com.example.browser")
        val opened = run("open_tab", """{"url":"https://example.com/c"}""")
        assertTrue(opened.errorCode, opened.success)
        assertEquals(1, sink.urls)
        assertEquals(listOf("com.example.ask"), asked)
    }

    @Test
    fun anAppInstalledSinceTheLastRefreshIsUnderTheDefault() {
        store.setDefault(AppAccess.Mode.Off)
        store.setLaunchable(listOf("com.example.mail"))
        assertEquals("app_off", run("navigate", """{"url":"app://com.example.newapp"}""").errorCode)
        assertEquals(0, sink.launches)
    }

    @Test
    fun theDefaultHandlerAloneOpensAnAddressUnlessTheSystemWouldAsk() {
        val a = "com.example.browser"
        val b = "com.example.other"
        assertEquals(listOf(a), UrlHandlers.pick(a, listOf(a, b)))
        assertEquals(listOf(a, b), UrlHandlers.pick("android", listOf(a, b)))
        assertEquals(listOf(a, b), UrlHandlers.pick(null, listOf(a, b)))
        assertEquals(emptyList<String>(), UrlHandlers.pick("x", emptyList()))
    }

    private fun run(tool: String, params: String): ActionResult =
        executor.execute("""{"id":"1","type":"mcp:execute-action","payload":{"tool":"$tool","params":$params}}""")
}

class AccessSink : GestureSink {
    var launches = 0
    var launchedPackage = ""
    var urls = 0
    var homes = 0
    var backs = 0

    override fun click() = Unit
    override fun longClick() = Unit
    override fun tapCentre() = Unit
    override fun setText(text: String) = true
    override fun imeCommit(text: String) = Unit
    override fun editorAction() = Unit
    override fun enterKey() = Unit
    override fun focus() = Unit
    override fun setSelection(start: Int, end: Int) = Unit
    override fun scroll(forward: Boolean) = Unit
    override fun cancelInFlight() = Unit

    override fun globalBack() {
        backs += 1
    }

    override fun home() {
        homes += 1
    }

    override fun launch(packageName: String) {
        launchedPackage = packageName
        launches += 1
    }

    override fun openUrl(url: String) {
        urls += 1
    }
}
