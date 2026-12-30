package com.fullselfbrowsing.phone.act

import android.graphics.Rect
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.project.ControlText
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quick task 261228-prh: however the agent names what it presses, the owner is asked about what the press reaches. */
class PressedControlTest {
    private val sink = RecordingSink()
    private val refs = RefTable()
    private val supervisor = SafetySupervisor()
    private val elements = HashMap<String, MaskNode>()

    /** What stands at a point, and every point that was looked at. */
    private var at: (Int, Int) -> MaskNode? = { _, _ -> null }
    private val looks = ArrayList<Pair<Int, Int>>()
    private var screen = 0
    /** Runs when the screen is read, which it is before anything is looked at. */
    private var onRead: () -> Unit = {}
    /** Runs between the two looks at what is pressed, which stand a moment apart. */
    private var between: () -> Unit = {}
    private val clock = object : SettleClock() {
        private var at = 0L
        override fun now(): Long = at
        override fun sleep(ms: Long) { at += ms; between() }
    }
    private var phone = ActionEnvironment()
    /** Whether the window at the point still cannot be read once it was waited for. */
    private var opening = false
    /** What the wait for the window in front, and the one for the window at a point, let the phone see. */
    private var frontSettles: () -> Unit = {}
    private var pointSettles: () -> Unit = {}
    private var place: () -> Rect? = { Rect().apply { left = 100; top = 200; right = 500; bottom = 300 } }
    private val executor = ActionExecutor(
        supervisor = supervisor, sink = sink, refs = refs, badge = OverlayBadge(), sdk = 33,
        tree = { onRead(); "screen ${screen++}" },
        nodeLookup = { ref -> elements[ref] },
        nodeAt = { x, y -> looks.add(x to y); at(x, y) },
        clock = clock,
        environment = { frontSettles(); phone },
        unreadableAt = { _, _, wait -> if (wait) pointSettles(); opening },
        targetLookup = { place()?.let { OverlayBadge.Target(it, editable = false) } },
    )

    private fun element(node: MaskNode): String =
        refs.assign(UiNode(windowId = 1, resourceId = "n${elements.size}", className = "android.view.View")).also { elements[it] = node }

    private fun words(title: String) = ControlText(names = listOf(title))

    /** What a call may still do when it goes out, as the service answers that. */
    private var link: (() -> ActionResult) -> ActionResult? = { it() }

    /** As the service runs a call. Only one the owner approved is given a time to wait. */
    private fun run(tool: String, params: String, backWaitMs: Long? = null): ActionResult = executor.execute(
        """{"id":"1","type":"mcp:execute-action","payload":{"tool":"$tool","params":$params}}""", backWaitMs = backWaitMs, whileConnected = { link(it) },
    )

    /** The owner says yes to the call that asked, and the service runs it. */
    private fun allowed(tool: String, params: String, backWaitMs: Long = HeldStart.BACK_WAIT_MS): ActionResult {
        supervisor.gate.resolve(true)
        return run(tool, params, backWaitMs)
    }

    private val point = """{"x":320,"y":260}"""
    private fun asks(tool: String = "cdpClickAt", params: String = point) = assertEquals("confirmation_pending", run(tool, params).errorCode)

    /** What stands at every point from now on. */
    private fun shows(title: String, vararg more: String) {
        at = { _, _ -> MaskNode("", control = ControlText(names = listOf(title), more = more.toList())) }
    }

    private fun press(tool: String, ref: String): Effect? {
        val code = run(tool, """{"ref":"$ref"}""").errorCode
        val asked = supervisor.gate.pendingEffect
        assertEquals("$tool on $ref", if (asked == null) null else "confirmation_pending", code)
        supervisor.gate.cancel()
        return asked
    }

    @Test
    fun aRefIsJudgedByTheWordsOnItsControl() {
        val row = element(MaskNode("", control = words("Delete"), takesClick = true, takesHold = true))
        for (tool in listOf("click", "toggleCheckbox", "rightClick")) assertEquals(tool, Effect.Delete, press(tool, row))
        assertEquals(0, sink.clicks + sink.longClicks)
        assertTrue("the element itself is pressed, so nothing else was looked at", looks.isEmpty())
        assertNull(press("click", element(MaskNode("", control = words("Open"), takesClick = true))))
        assertEquals(1, sink.clicks)
        // A focus presses nothing.
        assertNull(press("focus", row))
    }

    @Test
    fun anElementThatIsGoneWhenItIsLookedAtIsNotPressed() {
        // Its ref was good a moment ago, and it may be back by the time of the press, which nobody would then have judged.
        val gone = refs.assign(UiNode(windowId = 1, resourceId = "gone", className = "android.view.View"))
        for (tool in listOf("click", "toggleCheckbox", "rightClick", "doubleClick", "selectOption")) {
            assertEquals(tool, "refStale", run(tool, """{"ref":"$gone","value":"English"}""").errorCode)
        }
        assertEquals(0, sink.clicks + sink.longClicks + sink.doubleTaps)
        // A focus presses nothing, and a point names no element.
        assertTrue(run("focus", """{"ref":"$gone"}""").success)
        assertTrue(run("cdpClickAt", """{"x":320,"y":260}""").success)
        assertEquals(1, sink.strokes.size)
        // Of a phone that is locked or no longer paired nothing can be found, and that is what the agent is told.
        for ((state, code) in listOf(ActionEnvironment(locked = true) to "locked", ActionEnvironment(pairingLost = true) to "pairing_lost")) {
            phone = state
            assertEquals(code, run("click", """{"ref":"$gone"}""").errorCode)
        }
        assertTrue(supervisor.selfDisabled)
    }

    @Test
    fun aRefThatTakesNoPressIsJudgedByWhatStandsAtItsMiddle() {
        at = { _, _ -> MaskNode(text = "Total", control = words("Pay")) }
        // The line says nothing that asks, and it stands on a button that does.
        val line = element(MaskNode(text = "Total"))
        for (tool in listOf("click", "toggleCheckbox", "rightClick", "doubleClick")) assertEquals(tool, Effect.Purchase, press(tool, line))
        assertEquals(setOf(300 to 250), looks.toSet())
        // Its own words count as they always did.
        at = { _, _ -> null }
        assertEquals(Effect.Send, press("click", element(MaskNode(text = "Send"))))
        assertNull(press("click", line))
        // With no control there, what stands there does.
        at = { _, _ -> MaskNode("", contentDescription = "Buy") }
        assertEquals(Effect.Purchase, press("click", element(MaskNode(""))))
        at = { _, _ -> MaskNode(text = "Cart", contentDescription = "Buy") }
        assertNull(press("click", element(MaskNode(""))))
    }

    @Test
    fun aTextIsJudgedByTheControlItIsInToo() {
        // A web page hands a press on a text to the card around it. Once that is off the screen, something else stands at the
        // place the text has left.
        val total = element(MaskNode(text = "Invoice 123", control = words("Pay now")))
        for (there in listOf(null, MaskNode("", control = words("Open")), MaskNode("", control = words("Delete")))) {
            at = { _, _ -> there }
            for (tool in listOf("click", "toggleCheckbox", "rightClick", "doubleClick")) assertEquals(tool, Effect.Purchase, press(tool, total))
        }
        // That is what the bridge asked about, so what is at the middle does not turn the owner's yes down.
        asks("click", """{"ref":"$total"}""")
        at = { _, _ -> MaskNode("", control = words("Open")) }
        assertTrue(allowed("click", """{"ref":"$total"}""").success)
        assertEquals(1, sink.clicks)
        // Around it nothing asks, and in the middle something does, on top or not.
        val plain = element(MaskNode(text = "Invoice 123", control = words("Open")))
        at = { _, _ -> MaskNode("", control = words("Open").copy(others = listOf(words("Delete")))) }
        assertEquals(Effect.Delete, press("click", plain))
    }

    @Test
    fun anElementWhosePlaceCannotBeReadIsNotTapped() {
        at = { _, _ -> MaskNode("", control = words("Open")) }
        val line = element(MaskNode(text = "Total"))
        val row = element(MaskNode("", control = words("Open"), takesClick = true))
        val gone = listOf<() -> Rect?>({ null }, { error("the node went away") })
        for (unread in gone) {
            place = unread
            // Nobody knows what stands at its middle, and by the time of the tap its place may be read again.
            for ((tool, ref) in listOf("click" to line, "toggleCheckbox" to line, "rightClick" to row, "doubleClick" to row)) {
                assertEquals(tool, "refStale", run(tool, """{"ref":"$ref"}""").errorCode)
            }
        }
        assertEquals(0, sink.clicks + sink.longClicks + sink.doubleTaps)
        // Its own words still ask first, and an element that takes the press itself needs no place.
        assertEquals(Effect.Send, press("click", element(MaskNode(text = "Send"))))
        assertNull(press("click", row))
        assertEquals(1, sink.clicks)
    }

    @Test
    fun aPressTheElementDoesNotTakeItselfLandsInItsMiddle() {
        at = { _, _ -> MaskNode("", control = words("Pay")) }
        // A bubble in a chat may take only a long press, and a card only a click. The other one goes through to what is on it.
        val bubble = element(MaskNode("", control = words("Sam"), takesHold = true))
        assertNull(press("rightClick", bubble))
        assertEquals(Effect.Purchase, press("click", bubble))
        val card = element(MaskNode("", control = words("Sam"), takesClick = true))
        assertNull(press("click", card))
        assertEquals(Effect.Purchase, press("rightClick", card))
        // Two quick taps always go to the middle.
        assertEquals(Effect.Purchase, press("doubleClick", element(MaskNode("", control = words("Sam"), takesClick = true, takesHold = true))))
    }

    @Test
    fun aPointIsJudgedByTheControlUnderIt() {
        at = { _, _ -> MaskNode("", control = words("Delete")) }
        for (tool in listOf("cdpClickAt", "cdpDoubleClickAt", "cdpClickAndHold")) {
            assertEquals(tool, "confirmation_pending", run(tool, """{"x":320,"y":260}""").errorCode)
            assertEquals(tool, Effect.Delete, supervisor.gate.pendingEffect)
            supervisor.gate.cancel()
        }
        assertEquals(listOf(320 to 260), looks.distinct())
        // A drag and a scroll start there and press nothing.
        assertTrue(run("cdpDrag", """{"startX":320,"startY":900,"endX":320,"endY":1500}""").success)
        assertTrue(run("cdpScrollAt", """{"x":320,"y":900,"deltaY":300}""").success)
        assertFalse(supervisor.gate.isPending)
    }

    @Test
    fun whatIsPressedIsLookedAtOnceItsWindowCanBeRead() {
        // Right after a sheet closes the phone lists it with nothing in it, and the app under it not yet. Measured on
        // Android 15: a tap at that moment found nothing that asks, and landed on a switch a tenth of a second later.
        val row = element(MaskNode("", control = words("Delete"), takesClick = true))
        val there = elements.remove(row)!!
        val shows = { at = { _, _ -> MaskNode("", control = words("Delete")) }; elements[row] = there }
        val hidden = { at = { _, _ -> null }; elements.remove(row); Unit }
        hidden()
        frontSettles = shows
        assertEquals(Effect.Delete, press("click", row))
        for (wait in listOf("the window in front", "the window at the point")) {
            hidden()
            if (wait == "the window in front") frontSettles = shows else { frontSettles = {}; pointSettles = shows }
            assertEquals(wait, "confirmation_pending", run("cdpClickAt", """{"x":320,"y":260}""").errorCode)
            assertEquals(wait, Effect.Delete, supervisor.gate.pendingEffect)
            supervisor.gate.cancel()
        }
        assertTrue(sink.strokes.isEmpty())
        assertEquals(0, sink.clicks)
        // A locked phone has nothing to wait for or to read, and reading it would take the agent's refs away. Neither has
        // one that is no longer paired.
        pointSettles = { error("waited") }
        onRead = { error("read") }
        for ((state, code) in listOf(ActionEnvironment(locked = true) to "locked", ActionEnvironment(pairingLost = true) to "pairing_lost")) {
            phone = state
            assertEquals(code, run("cdpClickAt", """{"x":320,"y":260}""").errorCode)
        }
    }

    @Test
    fun whatIsPressedIsLookedAtAfterTheScreenWasRead() {
        // The reading takes seconds on a long page, and by its end something else can stand there.
        val button = element(MaskNode(""))
        fun become(title: String) { elements[button] = MaskNode("", control = words(title), takesClick = true) }
        at = { _, _ -> elements[button] }
        for ((tool, params) in listOf("cdpClickAt" to """{"x":320,"y":260}""", "click" to """{"ref":"$button"}""")) {
            become("Open")
            onRead = { clock.sleep(4_000); become("Pay now") }
            assertEquals(tool, "confirmation_pending", run(tool, params).errorCode)
            assertEquals(tool, Effect.Purchase, supervisor.gate.pendingEffect)
            supervisor.gate.cancel()
            // What the owner allowed is looked at only then as well.
            onRead = { become("Delete") }
            assertEquals(tool, "confirmation_pending", run(tool, params).errorCode)
            onRead = { become("Pay now") }
            assertEquals(tool, "confirmation_target_changed", allowed(tool, params).errorCode)
        }
        assertTrue(sink.strokes.isEmpty())
        assertEquals(0, sink.clicks)
    }

    @Test
    fun aDialogThatOpensBeforeThePressIsNotPressed() {
        // It cannot be read yet, so nobody has looked at what a tap would press on it.
        val point = """{"x":320,"y":260}"""
        val opens = { opening = true }
        for (moment in listOf("while the screen is read", "between the looks")) {
            opening = false
            if (moment == "between the looks") { onRead = {}; between = opens } else onRead = opens
            assertEquals(moment, "system_screen_not_in_front", run("cdpClickAt", point).errorCode)
        }
        assertTrue(sink.strokes.isEmpty())
        // A lock that closes there is seen as well.
        opening = false
        between = { phone = ActionEnvironment(locked = true) }
        assertEquals("locked", run("cdpClickAt", point).errorCode)
    }

    @Test
    fun whatLetAPressThroughIsLookedAtAgainRightBeforeIt() {
        // For a moment the app lists the switch without its title. Seen in Settings, right after a sheet over it closed.
        val bare = MaskNode("", control = ControlText(), takesClick = true)
        val whole = MaskNode("", control = words("Allow from this source"), takesClick = true)
        val switch = element(bare)
        at = { _, _ -> elements[switch] }
        onRead = { screen = 0 }
        between = { elements[switch] = whole }
        for ((tool, params) in listOf("cdpClickAt" to """{"x":320,"y":260}""", "click" to """{"ref":"$switch"}""")) {
            // However often: a press that waits for the owner is no attempt, so it never counts as stuck.
            repeat(12) {
                elements[switch] = bare
                assertEquals("$tool $it", "confirmation_pending", run(tool, params).errorCode)
                assertEquals(Effect.Unsure, supervisor.gate.pendingEffect)
                supervisor.gate.cancel()
            }
        }
        assertTrue(sink.strokes.isEmpty())
        // One that is gone by then is not pressed either.
        elements[switch] = bare
        between = { elements.remove(switch) }
        assertEquals("refStale", run("click", """{"ref":"$switch"}""").errorCode)
        assertEquals(0, sink.clicks)
        // What the owner allowed is not asked about again, and what presses nothing is looked at once.
        between = {}
        elements[switch] = whole
        asks()
        looks.clear()
        assertTrue(allowed("cdpClickAt", point).success)
        assertEquals(1, looks.size)
        assertTrue(run("cdpScrollAt", """{"x":320,"y":900,"deltaY":300}""").success)
        assertEquals(2, looks.size)
    }

    @Test
    fun theTwoLooksAreAMomentApart() {
        // Two frames or so: an app that has not listed all its elements yet would answer two looks in a row the same.
        for ((look, wait) in listOf(0L to 35L, 20L to 35L, 50L to 50L)) {
            val from = ArrayList<Long>()
            at = { _, _ -> from.add(clock.now()); clock.sleep(look); MaskNode("", control = words("Open")) }
            assertTrue(run("cdpClickAt", """{"x":320,"y":260}""").success)
            assertEquals("a look of $look ms", listOf(wait), from.zipWithNext { one, next -> next - one })
        }
    }

    @Test
    fun aPageThatTakesSecondsToReadIsLookedAtOnce() {
        // The server waits 30 s for the whole call, and the screen is read after the tap as well.
        for ((look, read, times) in listOf(Triple(1_500L, 1_500L, 2), Triple(3_001L, 0L, 1), Triple(0L, 3_001L, 1))) {
            at = { _, _ -> clock.sleep(look); MaskNode("", control = words("Row 12")) }
            onRead = { clock.sleep(read) }
            looks.clear()
            assertTrue(run("cdpClickAt", """{"x":320,"y":260}""").success)
            assertEquals("a look of $look ms and a reading of $read ms", times, looks.size)
        }
        assertEquals(3, sink.strokes.size)
    }

    @Test
    fun anApprovedPressWaitsForWhatTheOwnerApproved() {
        // The keyboard leaves while the sheet is up. For a moment after it, a tap where Send stood would press the message
        // under it, and an app that has not listed all its elements yet has no Send at all.
        val send = MaskNode("", control = words("Send"), takesClick = true)
        val button = element(send)
        val ref = """{"ref":"$button"}"""
        fun stands(node: MaskNode?) { if (node == null) elements.remove(button) else elements[button] = node; at = { _, _ -> node } }
        for ((tool, params) in listOf("cdpClickAt" to point, "click" to ref)) {
            for (other in listOf(null, MaskNode("", control = words("Open"), takesClick = true))) {
                stands(send)
                asks(tool, params)
                stands(other)
                val from = clock.now()
                val sent = sink.strokes.size + sink.clicks
                between = { if (clock.now() - from >= 400) stands(send) else assertEquals(sent, sink.strokes.size + sink.clicks) }
                var reads = 0
                onRead = { reads++ }
                assertTrue(tool, allowed(tool, params).success)
                between = {}
                assertEquals(tool, sent + 1, sink.strokes.size + sink.clicks)
                assertFalse(tool, supervisor.gate.isPending)
                // What the press changed is seen against the screen it was sent on, so that is read again each time.
                assertTrue("$tool read the screen $reads times", reads >= 5)
                // That yes is used up.
                asks(tool, params)
                supervisor.gate.cancel()
            }
        }
        onRead = {}
        // It waits no longer than it may, and then the yes is gone.
        for (wait in listOf(0L, 700L, HeldStart.BACK_WAIT_MS)) {
            stands(send)
            asks("click", ref)
            stands(MaskNode("", control = words("Delete"), takesClick = true))
            val from = clock.now()
            assertEquals("confirmation_target_changed", allowed("click", ref, wait).errorCode)
            assertEquals(wait, clock.now() - from)
        }
        // A page that takes long to read or to look at is not looked at once more than there is time for.
        for ((read, look, over) in listOf(Triple(80L, 30L, 1_580L), Triple(300L, 200L, 1_700L), Triple(1_000L, 1_000L, 2_000L))) {
            stands(send)
            asks()
            onRead = { clock.sleep(read) }
            at = { _, _ -> clock.sleep(look); null }
            val from = clock.now()
            assertEquals("confirmation_target_changed", allowed("cdpClickAt", point).errorCode)
            assertEquals("reading $read ms, looking $look ms", over, clock.now() - from)
            onRead = {}
        }
        // Neither is a phone that is locked meanwhile.
        stands(send)
        asks("click", ref)
        stands(null)
        between = { phone = ActionEnvironment(locked = true) }
        val from = clock.now()
        assertEquals("locked", allowed("click", ref).errorCode)
        assertEquals(100L, clock.now() - from)
    }

    @Test
    fun anApprovedPressIsForTheWordsTheOwnerWasAskedAbout() {
        // While the app makes room for the keyboard again, a message passes the place of the button. It is not pressed for
        // it, although it would have asked about the same kind of thing.
        for ((asked, passes) in listOf("Send" to "Can you send me the signed form?", "Submit" to "Allow all cookies", "Delete" to "Delete contact")) {
            shows(asked)
            asks()
            shows(passes)
            val from = clock.now()
            val sent = sink.strokes.size
            between = { if (clock.now() - from >= 300) shows(asked) else assertEquals(passes, sent, sink.strokes.size) }
            assertTrue(asked, allowed("cdpClickAt", point).success)
            between = {}
            assertEquals(asked, sent + 1, sink.strokes.size)
            // Should the button stay away, nothing is pressed.
            shows(asked)
            asks()
            shows(passes)
            for (wait in listOf(HeldStart.BACK_WAIT_MS, 0L)) assertEquals(passes, "confirmation_target_changed", allowed("cdpClickAt", point, wait).errorCode)
            assertEquals(passes, sent + 1, sink.strokes.size)
        }
        // A price, a count or a clock on it goes on, and so does what stands beside the words that ask.
        shows("Pay \u20ac24.50 (0:59)", "2 items")
        asks()
        shows("Pay \u20ac24.50 (0:31)", "Almost gone")
        looks.clear()
        assertTrue(allowed("cdpClickAt", point).success)
        assertEquals("pressed at the first look", 1, looks.size)
    }

    @Test
    fun anApprovedPressStaysInTheAppItWasApprovedFor() {
        // A call comes in, or the owner goes Home, while FSB waits for the keyboard. At the point stands another app then.
        val chat = ActionEnvironment(packageName = "com.example.chat")
        fun ask() { phone = chat; shows("Send"); asks() }
        for ((app, title) in listOf("com.example.phone" to "Answer", "com.example.files" to "Delete", "com.example.mail" to "Send", null to "Open")) {
            for (wait in listOf(HeldStart.BACK_WAIT_MS, 0L)) {
                ask()
                shows("See you at eight")
                val leaves = { phone = ActionEnvironment(packageName = app); shows(title) }
                if (wait == 0L) leaves() else between = leaves
                assertEquals("$app, $wait ms", "confirmation_target_changed", allowed("cdpClickAt", point, wait).errorCode)
                between = {}
                assertTrue("$app", sink.strokes.isEmpty())
                // The owner is not asked about that one instead, since this run shows no sheet, and the yes is gone.
                assertFalse("$app", supervisor.gate.isPending)
                ask()
                supervisor.gate.cancel()
            }
        }
        // It is pressed once the app is back in front.
        ask()
        phone = ActionEnvironment(packageName = "com.example.phone")
        shows("Answer")
        between = { phone = chat; shows("Send") }
        assertTrue(allowed("cdpClickAt", point).success)
        assertEquals(1, sink.strokes.size)
        between = {}
        // So it is with what presses nothing, which does not wait.
        val field = element(MaskNode(text = "Send it by noon"))
        val typed = """{"ref":"$field"}"""
        for ((there, code) in listOf(phone to null, ActionEnvironment(packageName = "com.example.phone") to "confirmation_target_changed")) {
            phone = chat
            asks("pressEnter", typed)
            phone = there
            val from = clock.now()
            val result = allowed("pressEnter", typed)
            assertEquals(code, result.errorCode)
            if (code != null) assertEquals(from, clock.now())
            assertFalse(supervisor.gate.isPending)
        }
        assertEquals(1, sink.editorActions + sink.enterKeys)
    }

    @Test
    fun aYesThatIsTakenBackEndsTheWait() {
        // The service answers so once the owner has stopped the spoken task that asked, and clears the gate.
        val stopped = ActionResult(false, "confirmation_denied", "cdpClickAt")
        var calls = 0
        fun stopsAfter(count: Int) {
            calls = 0
            link = { if (++calls > count) stopped.also { supervisor.gate.clearApproval() } else it() }
        }
        for (looked in listOf(1, 3)) {
            shows("Send")
            asks()
            shows("See you at eight")
            stopsAfter(looked)
            assertEquals(stopped, allowed("cdpClickAt", point))
            assertEquals("after $looked looks", looked + 1, calls)
            link = { it() }
        }
        // Also when it comes between the last look and the press.
        shows("Send")
        asks()
        stopsAfter(1)
        assertEquals(stopped, allowed("cdpClickAt", point))
        assertEquals(2, calls)
        assertTrue(sink.strokes.isEmpty())
    }

    @Test
    fun anApprovedPressIsNotSentOnceItWouldPressSomethingElse() {
        shows("Delete")
        asks()
        shows("Open")
        assertEquals("confirmation_target_changed", allowed("cdpClickAt", point).errorCode)
        assertTrue((ResultWords.fields("confirmation_target_changed")["error"] as String).contains("what it would press"))
        assertTrue(sink.strokes.isEmpty())
        shows("Delete")
        asks()
        assertTrue(allowed("cdpClickAt", point).success)
        assertEquals(1, sink.strokes.size)
        // A button of a web page can say something else and still be the same element.
        val button = element(MaskNode("", control = words("Delete"), takesClick = true))
        asks("click", """{"ref":"$button"}""")
        elements[button] = MaskNode("", control = words("Pay now"), takesClick = true)
        assertEquals("confirmation_target_changed", allowed("click", """{"ref":"$button"}""").errorCode)
        assertEquals(0, sink.clicks)
    }
}
