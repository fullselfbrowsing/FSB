package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.project.ControlText
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.AuditLog
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.toHandle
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
    /** Bypass permissions, as the owner's switch. */
    private var bypass = false
    private val store = AppAccessStore(MemoryPrefs(), bypass = { bypass }) { now }
    private val asked = mutableListOf<String>()
    private var front: String? = "com.example.mail"
    /** The window in front could not be read even after the wait; the service then passes no package for it. */
    private var frontUnreadable = false
    /** The points the executor waited for, so a drag's end is seen to be read once (round 3, IN-02). */
    private val waits = mutableListOf<Pair<Int, Int>>()
    /** The app a ref's node belongs to, when it is not the app in front (split screen or a pop-up window). */
    private var refPackage: String? = null
    private var handlers: List<String> = emptyList()
    /** What stands at a point. */
    private var under: MaskNode? = null
    private val missing = mutableSetOf<String>()
    private val sink = AccessSink()
    private val refs = RefTable()
    private val supervisor = SafetySupervisor(bypass = { bypass })
    private val executor = ActionExecutor(
        supervisor = supervisor,
        sink = sink,
        refs = refs,
        badge = OverlayBadge(),
        sdk = 33,
        tree = { "tree" },
        packageLookup = { ref -> refPackage?.takeIf { !ref.isNullOrBlank() } ?: front },
        environment = { ActionEnvironment(packageName = front, unreadable = frontUnreadable) },
        windowPackage = { id ->
            when (id) {
                21 -> "com.example.off"
                22 -> "com.example.ask"
                23 -> "com.fullselfbrowsing.phone"
                else -> null
            }
        },
        urlHandlers = { handlers },
        // Split screen: the Auto app on top, an Off app below a divider at 1200, and an Ask app's
        // picture-in-picture window at the bottom right.
        windowPackageAt = { x, y ->
            when {
                // A permission dialog's window in the bottom left, not the app in front (quick task 261216-pn4).
                x < 100 && y >= 2000 -> "com.google.android.permissioncontroller"
                // A dialog that has just opened, whose tree cannot be read yet (re-review CR-01).
                x in 300 until 400 && y >= 2000 -> null
                // A permission dialog that becomes readable while the executor waits for it (round 3, IN-01).
                x in 500 until 600 && y >= 2000 -> if (waits.any { (wx, _) -> wx in 500 until 600 }) {
                    "com.google.android.permissioncontroller"
                } else {
                    null
                }
                x >= 700 && y >= 2000 -> "com.example.ask"
                y < 1180 -> "com.example.mail"
                y >= 1200 -> "com.example.off"
                else -> null
            }
        },
        installed = { it !in missing },
        nodeAt = { _, _ -> under },
        unreadableAt = { x, y, wait ->
            waits += if (wait) listOf(x to y) else emptyList()
            x in 300 until 400 && y >= 2000
        },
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
        AuditLog.use(null)
    }

    @Test
    fun openingAnOffOrAskAppIsRefusedWithItsCode() {
        assertEquals("app_off", run("open_tab", """{"url":"app://com.example.off"}""").errorCode)
        assertEquals("app_ask", run("open_tab", """{"url":"app://com.example.ask"}""").errorCode)
        assertEquals(0, sink.launches)
        assertFalse(supervisor.selfDisabled)
    }

    @Test
    fun fsbsOwnAppIsLeftButNeverOpened() {
        // Quick task 261221-5vr. The settings tool is the agent's way to FSB's settings.
        for (url in listOf("app://com.fullselfbrowsing.phone", "app://com.fullselfbrowsing.phone/", "com.fullselfbrowsing.phone")) {
            assertEquals(url, "own_app", run("open_tab", """{"url":"$url"}""").errorCode)
            assertEquals(url, "own_app", run("navigate", """{"url":"$url"}""").errorCode)
        }
        assertEquals("own_app", run("switch_tab", """{"tabId":23}""").errorCode)
        assertEquals(0, sink.launches)
        assertTrue(asked.isEmpty())
        assertTrue((ResultWords.fields("own_app")["recoveryHint"] as String).contains("settings tool"))
        // From FSB's own app, home, close_tab and another app work, and a run of them is never stuck.
        front = "com.fullselfbrowsing.phone"
        repeat(8) {
            assertTrue(run("open_tab", """{"url":"app://com.example.mail"}""").success)
            assertTrue(run("close_tab", "{}").success)
            assertTrue(run("keyPress", """{"key":"home"}""").success)
        }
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
    fun aPackageThatIsNotInstalledIsNotReadyAndLeavesNoRequestOrRow() {
        // Review WR-02: made-up package names neither queue requests nor fill the audit ring.
        val log = AuditLog(java.nio.file.Files.createTempDirectory("fsb-audit").toFile(), { it.run() }) { now }
        AuditLog.use(log)
        store.setDefault(AppAccess.Mode.Ask)
        repeat(3) { index ->
            val made = "com.example.madeup$index"
            missing += made
            now += AuditLog.REPEAT_MS
            assertEquals("not-ready", run("open_tab", """{"url":"app://$made"}""").errorCode)
        }
        assertTrue(store.pending().isEmpty())
        assertTrue(asked.isEmpty())
        assertTrue(log.entries().isEmpty())
        assertEquals(0, sink.launches)
        // An installed app at Ask is still refused, queued and written.
        assertEquals("app_ask", run("open_tab", """{"url":"app://com.example.ask"}""").errorCode)
        assertEquals(listOf("com.example.ask"), asked)
        assertEquals(listOf("com.example.ask"), log.entries().map { it.pkg })
    }

    @Test
    fun aRunOfBackOutOfAnOffOrAskAppIsNeverStuck() {
        // Review WR-01: the screen of an app that is not Auto reads the same each time, and an app's own back stack
        // can be deep.
        for (app in listOf("com.example.off", "com.example.ask")) {
            front = app
            repeat(6) { assertTrue(app, run("back", "{}").success) }
        }
        assertEquals(12, sink.backs)
        assertTrue(asked.isEmpty())
        // In an Auto app the stuck watch still counts a repeated Back on an unchanged screen.
        front = "com.example.mail"
        assertTrue(run("back", "{}").success)
        assertTrue(run("back", "{}").success)
        assertEquals("stuck", run("back", "{}").errorCode)
    }

    @Test
    fun onlyTheAgentsOwnSnapshotNotesARefusal() {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val service = java.io.File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        assertTrue(service.contains("client.snapshotProvider = { projectSnapshot() }"))
        val text = "return projectSnapshot(note = false, settle = settle).payload[\"snapshot\"]?.toString() ?: \"\""
        assertTrue(service.contains(text))
        assertTrue(service.contains("tree = { snapshotText() }"))
        // Round 3 IN-02: the reads before a gesture do not wait again for the window in front.
        assertTrue(service.contains("treeNow = { snapshotText(settle = false) },"))
        assertTrue(service.contains("val info = if (settle) settledForeground() else foregroundInfo()"))
        assertTrue(service.contains("if (note) AppAccess.noteRefusal(info.packageName, \"get_page_snapshot\", code, \"read\")"))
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
    fun aTouchInAWindowThatIsNotAutoIsRefusedWithItsCode() {
        // Review CR-01: the app in front is Auto, and the point is in another app's window.
        assertEquals("app_off", run("cdpClickAt", """{"x":500,"y":1500}""").errorCode)
        assertEquals("app_off", run("cdpDoubleClickAt", """{"x":500,"y":1500}""").errorCode)
        assertEquals("app_off", run("cdpClickAndHold", """{"x":500,"y":1500}""").errorCode)
        assertEquals("app_off", run("cdpScrollAt", """{"x":500,"y":1500,"deltaY":300}""").errorCode)
        assertEquals("app_ask", run("cdpClickAt", """{"x":800,"y":2100}""").errorCode)
        assertEquals(0, sink.strokes)
        assertEquals(listOf("com.example.ask"), asked)
        assertFalse(supervisor.selfDisabled)
        // In the app in front, and in the gap at the divider, the touch goes ahead.
        assertTrue(run("cdpClickAt", """{"x":500,"y":600}""").success)
        assertTrue(run("cdpClickAt", """{"x":500,"y":1190}""").success)
        assertEquals(2, sink.strokes)
    }

    @Test
    fun aRefusedTouchIsLoggedAsWhatItWouldHaveDone() {
        val log = AuditLog(java.nio.file.Files.createTempDirectory("fsb-audit").toFile(), { it.run() }) { now }
        AuditLog.use(log)
        // With the switch on nobody is asked first, and the app that is Off still refuses.
        bypass = true
        // A menu entry, whose words are in it and not its own (quick task 261228-prh).
        under = MaskNode(text = "", control = ControlText("", listOf("Delete")))
        assertEquals("app_off", run("cdpClickAt", """{"x":500,"y":1500}""").errorCode)
        assertEquals(listOf("delete"), log.entries().map { it.effect })
    }

    @Test
    fun aDragIsCheckedAtItsStartAndItsEnd() {
        assertEquals("app_off", run("cdpDrag", """{"startX":500,"startY":600,"endX":500,"endY":1500}""").errorCode)
        assertEquals("app_ask", run("cdpDragVariableSpeed", """{"startX":800,"startY":2100,"endX":500,"endY":600,"steps":5}""").errorCode)
        assertEquals(0, sink.drags)
        assertTrue(run("cdpDrag", """{"startX":500,"startY":600,"endX":500,"endY":900}""").success)
        assertEquals(1, sink.drags)
    }

    @Test
    fun aTouchOnASystemScreenThatIsNotInFrontIsRefused() {
        // Quick task 261216-pn4: a sheet for a window that is not in front could never run, so the point is refused
        // before decide. The app in front is mail; the permission dialog's window is at the bottom left.
        assertEquals("system_screen_not_in_front", run("cdpClickAt", """{"x":50,"y":2100}""").errorCode)
        assertEquals("system_screen_not_in_front", run("cdpDoubleClickAt", """{"x":50,"y":2100}""").errorCode)
        assertEquals("system_screen_not_in_front", run("cdpClickAndHold", """{"x":50,"y":2100}""").errorCode)
        // Review CR-01: a coordinate scroll starts its stroke at its point, so it is checked like a tap.
        assertEquals("system_screen_not_in_front", run("cdpScrollAt", """{"x":50,"y":2100,"deltaX":80}""").errorCode)
        assertEquals(
            "system_screen_not_in_front",
            run("cdpDrag", """{"startX":500,"startY":600,"endX":50,"endY":2100}""").errorCode,
        )
        assertEquals(
            "system_screen_not_in_front",
            run("cdpDragVariableSpeed", """{"startX":50,"startY":2100,"endX":500,"endY":600,"steps":5}""").errorCode,
        )
        assertEquals(0, sink.strokes)
        assertEquals(0, sink.drags)
        assertFalse(supervisor.gate.isPending)
        assertFalse(supervisor.selfDisabled)
    }

    @Test
    fun aTouchOnAWindowThePhoneCannotReadIsRefused() {
        // Re-review CR-01: the window may be the permission screen right after it opens. The point is refused before
        // decide, and nothing is touched or asked.
        assertEquals("system_screen_not_in_front", run("cdpClickAt", """{"x":350,"y":2100}""").errorCode)
        assertEquals("system_screen_not_in_front", run("cdpScrollAt", """{"x":350,"y":2100,"deltaX":80}""").errorCode)
        assertEquals(
            "system_screen_not_in_front",
            run("cdpDrag", """{"startX":500,"startY":600,"endX":350,"endY":2100}""").errorCode,
        )
        // Round 3 IN-02: only a stroke's start is waited for; the drag's end was read once, and refused.
        assertEquals(listOf(350 to 2100, 350 to 2100, 500 to 600), waits)
        assertEquals(0, sink.strokes)
        assertEquals(0, sink.drags)
        assertFalse(supervisor.gate.isPending)
        // The readable Auto app beside it is still touched.
        assertTrue(run("cdpClickAt", """{"x":500,"y":600}""").success)
        assertEquals(1, sink.strokes)
        assertFalse(supervisor.selfDisabled)
    }

    @Test
    fun aDialogThatBecomesReadableInTheWaitIsReadAsTheScreenItIs() {
        // Round 3 IN-01: the executor waits for the point before it checks for a system screen, so a permission dialog
        // whose tree arrives in that wait is refused before decide with its own words, never passed to the sink.
        assertEquals("system_screen_not_in_front", run("cdpClickAt", """{"x":550,"y":2100}""").errorCode)
        assertEquals(listOf(550 to 2100), waits)
        assertEquals(0, sink.strokes)
        assertFalse(supervisor.gate.isPending)
    }

    @Test
    fun anUnreadableAppInFrontIsNeverPassedAsFsbsOwn() {
        // Re-review CR-01: with no package for the window in front, a touch decided for it is refused, while leaving,
        // a ref in a readable app and a point on a readable window go ahead.
        front = null
        frontUnreadable = true
        assertEquals("system_screen_not_in_front", run("keyPress", """{"key":"enter"}""").errorCode)
        assertEquals("system_screen_not_in_front", run("cdpInsertText", """{"text":"x"}""").errorCode)
        assertEquals("system_screen_not_in_front", run("pressEnter", "{}").errorCode)
        assertFalse(supervisor.gate.isPending)
        assertTrue(run("keyPress", """{"key":"back"}""").success)
        assertTrue(run("back", "{}").success)
        assertTrue(run("cdpClickAt", """{"x":500,"y":600}""").success)
        refPackage = "com.example.mail"
        refs.assign(UiNode(windowId = 1, resourceId = "a", className = "android.widget.Button", text = "A"))
        assertTrue(run("click", """{"ref":"e1"}""").success)
        // A point on the readable permission dialog is not the app in front either.
        assertEquals("system_screen_not_in_front", run("cdpClickAt", """{"x":50,"y":2100}""").errorCode)
        assertFalse(supervisor.selfDisabled)
        // Readable again, the same key goes ahead in an Auto app.
        front = "com.example.mail"
        frontUnreadable = false
        assertTrue(run("keyPress", """{"key":"enter"}""").success)
    }

    @Test
    fun aRefOnASystemScreenThatIsNotInFrontIsRefused() {
        // Review WR-01: the held run would need the screen in front, so no sheet opens for a ref in it.
        refPackage = "com.google.android.permissioncontroller"
        refs.assign(UiNode(windowId = 1, resourceId = "a", className = "android.widget.Button", text = "Allow"))
        assertEquals("system_screen_not_in_front", run("click", """{"ref":"e1"}""").errorCode)
        assertEquals("system_screen_not_in_front", run("type", """{"ref":"e1","text":"x"}""").errorCode)
        assertFalse(supervisor.gate.isPending)
        assertFalse(supervisor.selfDisabled)
        // Leaving with a ref there touches nothing, so it is not refused.
        assertTrue(run("back", """{"ref":"e1"}""").success)
        // With that screen in front, the tap asks the owner.
        front = "com.google.android.permissioncontroller"
        assertEquals("confirmation_pending", run("click", """{"ref":"e1"}""").errorCode)
        assertEquals(Effect.PermissionGrant, supervisor.gate.pendingEffect)
    }

    @Test
    fun aTouchOnASystemScreenInFrontAsksTheOwner() {
        // Quick task 261216-pn4: the permission dialog is the app in front. Before this task the same call answered
        // no_go; now the screen is reachable only through the owner's sheet.
        front = "com.google.android.permissioncontroller"
        assertEquals("confirmation_pending", run("cdpClickAt", """{"x":50,"y":2100}""").errorCode)
        assertEquals(Effect.PermissionGrant, supervisor.gate.pendingEffect)
        assertEquals(0, sink.strokes)
        assertFalse(supervisor.selfDisabled)
        // Review CR-01: a short sideways cdpScrollAt on "While using the app" would press it, so it asks too.
        supervisor.gate.resolve(false)
        assertEquals("confirmation_pending", run("cdpScrollAt", """{"x":50,"y":2100,"deltaX":80}""").errorCode)
        assertEquals(Effect.PermissionGrant, supervisor.gate.pendingEffect)
        assertEquals(0, sink.strokes)
    }

    @Test
    fun backHomeAndOpeningTheInstallerAreNotHeldButEnterIs() {
        // Review IN-04: the executor hands the key to the supervisor, and opening a system screen opens no sheet that
        // could never run. On a phone that navigate answers not-ready, since the installer has no launcher entry to
        // open; this fake sink records any launch (re-review IN-02).
        front = "com.google.android.permissioncontroller"
        assertTrue(run("keyPress", """{"key":"back"}""").success)
        assertTrue(run("keyPress", """{"key":"home"}""").success)
        assertFalse(supervisor.gate.isPending)
        assertEquals("confirmation_pending", run("keyPress", """{"key":"enter"}""").errorCode)
        assertEquals(Effect.PermissionGrant, supervisor.gate.pendingEffect)
        supervisor.gate.resolve(false)
        front = "com.example.mail"
        val opened = run("navigate", """{"url":"app://com.google.android.packageinstaller"}""")
        assertTrue(opened.errorCode, opened.success)
        assertEquals("com.google.android.packageinstaller", sink.launchedPackage)
        assertFalse(supervisor.gate.isPending)
    }

    @Test
    fun onlyTheApprovedDispatchMayTouchItsSystemScreen() {
        // Review CR-02: the sink's backstop lets a touch onto a system screen only while the executor dispatches the
        // action the owner approved there, and the screen is cleared once that dispatch is over.
        front = "com.google.android.permissioncontroller"
        assertEquals("confirmation_pending", run("cdpClickAt", """{"x":50,"y":2100}""").errorCode)
        assertTrue(allowed("cdpClickAt", """{"x":50,"y":2100}""").success)
        assertEquals(listOf<String?>("com.google.android.permissioncontroller"), sink.screens)
        assertEquals(null, sink.approvedScreen)
        // An ordinary touch in an Auto app is not approved for any screen.
        front = "com.example.mail"
        assertTrue(run("cdpClickAt", """{"x":500,"y":600}""").success)
        assertEquals(listOf("com.google.android.permissioncontroller", null), sink.screens)
        assertEquals(null, sink.approvedScreen)
    }

    /** Quick task 261228-03e: a tap that runs unasked must reach the screen, so the sink sees it approved for that one. */
    @Test
    fun withBypassPermissionsATouchReachesTheSystemScreenInFrontAndNoOther() {
        bypass = true
        val permissions = "com.google.android.permissioncontroller"
        front = permissions
        val tapped = run("cdpClickAt", """{"x":50,"y":2100}""")
        assertTrue(tapped.errorCode, tapped.success)
        assertEquals(listOf<String?>(permissions), sink.screens)
        assertEquals(null, sink.approvedScreen)
        assertFalse(supervisor.gate.isPending)
        // What it was goes to the audit log, and not to the agent.
        assertEquals(Bypassed(permissions, Effect.PermissionGrant), tapped.bypassed)
        val told = tapped.toHandle(changes = true).payload.toString()
        assertFalse(told, told.contains("bypass", ignoreCase = true))
        // The same window with another app in front is still not touched.
        front = "com.example.mail"
        val behind = run("cdpClickAt", """{"x":50,"y":2100}""")
        assertEquals("system_screen_not_in_front", behind.errorCode)
        assertEquals(1, sink.strokes)
        // Refused before it was decided, so it must not carry the bypass of the call before into the audit log.
        assertEquals(null, behind.bypassed)
        // The next ordinary touch is approved for no screen, and nothing of the call before stays on it.
        val plain = run("cdpClickAt", """{"x":500,"y":600}""")
        assertTrue(plain.success)
        assertEquals(null, plain.bypassed)
        assertEquals(listOf(permissions, null), sink.screens)
    }

    @Test
    fun withBypassPermissionsAnAddressOpensUnlessItsAppIsOff() {
        val checkout = """{"url":"https://shop.example.com/checkout"}"""
        handlers = listOf("com.example.browser")
        assertEquals("confirmation_pending", run("navigate", checkout).errorCode)
        assertEquals(0, sink.urls)
        supervisor.gate.resolve(false)
        bypass = true
        val opened = run("navigate", checkout)
        assertTrue(opened.errorCode, opened.success)
        assertEquals(1, sink.urls)
        assertFalse(supervisor.gate.isPending)
        // A web address names no app. An app address does.
        assertEquals(Bypassed(null, Effect.Purchase), opened.bypassed)
        assertEquals(Bypassed("com.example.pay", Effect.Purchase), run("open_tab", """{"url":"app://com.example.pay"}""").bypassed)
        assertEquals("com.example.pay", sink.launchedPackage)
        // An app set to Ask opens, by its package or by an address, and nothing waits for a Grant.
        assertTrue(run("open_tab", """{"url":"app://com.example.ask"}""").success)
        handlers = listOf("com.example.ask")
        assertTrue(run("navigate", checkout).success)
        assertTrue(store.pending().isEmpty())
        assertTrue(asked.isEmpty())
        // One set to Off does not.
        assertEquals("app_off", run("open_tab", """{"url":"app://com.example.off"}""").errorCode)
        handlers = listOf("com.example.off")
        val off = run("navigate", checkout)
        assertEquals("app_off", off.errorCode)
        assertEquals(null, off.bypassed)
        assertEquals(2, sink.urls)
        front = "com.example.off"
        assertEquals("app_off", run("cdpClickAt", """{"x":500,"y":600}""").errorCode)
        assertEquals(0, sink.strokes)
    }

    /** Quick task 261228-prh: the approved run used to ask again, so such an address never opened. */
    @Test
    fun anApprovedAddressOpensOnceAndOnlyThatOne() {
        val pay = """{"url":"https://shop.example.com/pay?card=4111"}"""
        handlers = listOf("com.example.browser")
        assertEquals("confirmation_pending", run("open_tab", pay).errorCode)
        assertEquals(Effect.Purchase, supervisor.gate.pendingEffect)
        // The sheet says where it leads, and nothing a query may hold.
        assertEquals("shop.example.com/pay", supervisor.gate.pendingDetails)
        supervisor.gate.resolve(true)
        // Another address, and the other tool, are not what was approved.
        assertEquals("confirmation_pending", run("open_tab", """{"url":"https://shop.example.com/pay?card=5500"}""").errorCode)
        assertEquals(0, sink.urls)
        supervisor.gate.resolve(true)
        assertEquals("confirmation_pending", run("navigate", pay).errorCode)
        supervisor.gate.resolve(false)
        // A no opens nothing.
        assertEquals(0, sink.urls)
        assertEquals("confirmation_pending", run("open_tab", pay).errorCode)
        val opened = allowed("open_tab", pay)
        assertTrue(opened.errorCode, opened.success)
        assertEquals(null, opened.bypassed)
        assertEquals(1, sink.urls)
        // One yes is one time.
        assertEquals("confirmation_pending", run("open_tab", pay).errorCode)
        assertEquals(1, sink.urls)
    }

    @Test
    fun anApprovedAppAddressOpensUnlessTheAppWasSetToOffMeanwhile() {
        val app = """{"url":"app://com.example.pay"}"""
        assertEquals("confirmation_pending", run("open_tab", app).errorCode)
        assertEquals("com.example.pay", supervisor.gate.pendingPackage)
        // The sheet names the app itself.
        assertEquals(null, supervisor.gate.pendingDetails)
        assertTrue(allowed("open_tab", app).success)
        assertEquals("com.example.pay", sink.launchedPackage)
        assertEquals(1, sink.launches)
        assertEquals("confirmation_pending", run("navigate", app).errorCode)
        store.setMode("com.example.pay", AppAccess.Mode.Off)
        assertEquals("app_off", allowed("navigate", app).errorCode)
        assertEquals(1, sink.launches)
    }

    @Test
    fun anAddressThatWaitsForTheOwnerIsNeverARepeat() {
        // The screen reads the same each time, as it does after a no. A tap the owner declined can be asked for again too.
        val pay = """{"url":"https://shop.example.com/pay"}"""
        handlers = listOf("com.example.browser")
        repeat(6) {
            assertEquals("confirmation_pending", run("open_tab", pay).errorCode)
            supervisor.gate.resolve(false)
        }
        repeat(6) {
            assertEquals("confirmation_pending", run("open_tab", pay).errorCode)
            val opened = allowed("open_tab", pay)
            assertTrue(opened.errorCode, opened.success)
        }
        assertEquals(6, sink.urls)
        // An address nobody is asked about still ends an agent that opens it over and over.
        fun third(url: String): String? = List(3) { run("open_tab", """{"url":"$url"}""").errorCode }.last()
        assertEquals("stuck", third("https://news.example.com/today"))
        assertEquals("stuck", third("app://com.google.android.packageinstaller"))
        bypass = true
        assertEquals("stuck", third("https://shop.example.com/pay/now"))
    }

    @Test
    fun theSheetNamesTheSiteAnAddressReallyOpens() {
        for ((url, shown) in listOf(
            "https://shop.example.com/pay?card=4111#top" to "shop.example.com/pay",
            "https://shop.example.com/pay#card=4111" to "shop.example.com/pay",
            "https://shop.example.com" to "shop.example.com",
            // What stands before an @ is not the site, and a browser reads a backslash as a slash.
            "https://bank.example@evil.example/pay" to "evil.example/pay",
            "https://evil.example\\@bank.example/pay" to "evil.example/@bank.example/pay",
            "https:///shop.example.com/pay" to "shop.example.com/pay",
            // A mark that turns the reading direction around could show the end of an address first.
            "https://shop.example.com/\u202Epay\n" to "shop.example.com/pay",
            "https://${"a".repeat(70)}.evil.example/pay" to "\u2026${"a".repeat(47)}.evil.example/pay",
            "https://shop.example.com/pay/${"b".repeat(200)}" to "shop.example.com/pay/${"b".repeat(79)}\u2026",
        )) {
            assertEquals(url, shown, ActionExecutor.shownAddress(url))
        }
    }

    @Test
    fun anApprovalInAnOrdinaryAppOpensNoSystemScreen() {
        // A held action approved for an Auto app (here a Send) dispatches with no system screen approved. The point is
        // pressed only while a Send still stands there (quick task 261228-prh).
        under = MaskNode(text = "Send")
        assertEquals("confirmation_pending", run("cdpClickAt", """{"x":500,"y":600}""").errorCode)
        assertEquals(Effect.Send, supervisor.gate.pendingEffect)
        assertTrue(allowed("cdpClickAt", """{"x":500,"y":600}""").success)
        assertEquals(listOf<String?>(null), sink.screens)
        assertFalse(supervisor.gate.isPending)
    }

    @Test
    fun aRefTapIsNotHitTestedByTheExecutor() {
        // A ref names a node in the filtered tree; the sink's own backstop checks where its fallback tap lands.
        refs.assign(UiNode(windowId = 1, resourceId = "a", className = "android.widget.Button", text = "A"))
        assertTrue(run("click", """{"ref":"e1","x":500,"y":1500}""").success)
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

    private fun run(tool: String, params: String, backWaitMs: Long? = null): ActionResult =
        executor.execute("""{"id":"1","type":"mcp:execute-action","payload":{"tool":"$tool","params":$params}}""", backWaitMs = backWaitMs)

    /** The owner says yes to the call that asked, and the service runs it. */
    private fun allowed(tool: String, params: String): ActionResult {
        supervisor.gate.resolve(true)
        return run(tool, params, HeldStart.BACK_WAIT_MS)
    }
}

class AccessSink : GestureSink {
    override var approvedScreen: String? = null
    /** The approved screen as each coordinate stroke saw it. */
    val screens = mutableListOf<String?>()
    var launches = 0
    var launchedPackage = ""
    var urls = 0
    var homes = 0
    var backs = 0
    var strokes = 0
    var drags = 0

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

    override fun stroke(x: Int, y: Int, durationMs: Long) {
        strokes += 1
        screens += approvedScreen
    }

    override fun doubleTapAt(x: Int, y: Int) {
        strokes += 1
    }

    override fun scrollAt(x: Int, y: Int, deltaX: Int, deltaY: Int) {
        strokes += 1
    }

    override fun drag(startX: Int, startY: Int, endX: Int, endY: Int) {
        drags += 1
    }

    override fun continueStroke(steps: Int) {
        drags += 1
    }

    override fun home() {
        homes += 1
    }

    override fun launch(packageName: String) {
        launchedPackage = packageName
        launches += 1
    }

    override fun openUrl(url: String, tab: String) {
        urls += 1
    }
}
