package com.fullselfbrowsing.phone.act

import android.graphics.Rect
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.ControlText
import com.fullselfbrowsing.phone.project.Element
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

/** Quick task 261221-6gm: select_option opens the list and chooses from it; it used to only open the list. */
class SelectOptionTest {
    /** A settings screen with a Language field, whose list shows [options] once the field is clicked. */
    private class Rig(
        val options: List<String>,
        val optionApp: String = "com.example.app",
        front: String = "com.example.app",
        bypass: Boolean = false,
    ) {
        val sink = RecordingSink()
        val refs = RefTable()
        val supervisor = SafetySupervisor(bypass = { bypass })
        var open = false
        var chosen: String? = null
        var readable = true
        /** What stands at the middle of an option in the open list, whose line then takes no press itself. */
        var under: MaskNode? = null
        /** The options are in the list the phone read last, and no longer there to be looked at. */
        var gone = false
        /** The words on the field, and what happens while the screen's lines are read. */
        var says: ControlText? = null
        var onList: () -> Unit = {}
        private val shown = LinkedHashMap<String, String>()
        private val field = ref("Language, English")
        private val other = ref("Region, United States")
        val executor = ActionExecutor(
            supervisor = supervisor, sink = sink, refs = refs, badge = OverlayBadge(), sdk = 33,
            tree = { "open=$open chosen=$chosen" },
            packageLookup = { ref -> if (ref == null || ref == field || ref == other) front else optionApp },
            environment = { ActionEnvironment(packageName = front) },
            elements = { onList(); if (readable) elements() else emptyList() },
            nodeLookup = { ref -> if (open && gone) null else MaskNode(if (open && under != null) shown[ref].orEmpty() else "", control = says.takeIf { ref == field }) },
            targetLookup = { OverlayBadge.Target(Rect(), editable = false) },
            nodeAt = { _, _ -> under?.takeIf { open } },
        )

        init {
            sink.onClick = {
                val on = sink.clicked.last()
                if (on == field) open = options.isNotEmpty() else if (open) {
                    chosen = shown[on]
                    open = false
                }
            }
        }

        private fun ref(name: String): String =
            refs.assign(UiNode(windowId = 1, resourceId = name, className = "android.widget.Button", text = name)).also { shown[it] = name }

        private fun line(ref: String) = Element(
            ref = ref, role = "button", name = shown.getValue(ref), flags = emptyList(), value = null, region = "",
            bounds = Bounds(0, 0, 10, 10), enabled = true, checked = false, interactive = true,
        )

        private var listed: List<String>? = null

        private fun elements(): List<Element> {
            val list = if (!open) emptyList() else listed ?: options.map(::ref).also { listed = it }
            return (listOf(field, other) + list).map(::line)
        }

        fun select(value: String, backWaitMs: Long? = null): ActionResult = executor.execute(
            """{"id":"1","type":"mcp:execute-action","payload":{"tool":"selectOption","params":{"ref":"$field","value":"$value"}}}""",
            backWaitMs = backWaitMs,
        )

        fun refOf(option: String): String = shown.entries.last { it.value == option }.key
    }

    @Test
    fun theOptionIsChosenAndNamed() {
        val rig = Rig(listOf("English", "Deutsch", "Fran\u00e7ais"))
        val result = rig.select("deutsch")
        assertTrue(result.errorCode, result.success)
        assertEquals("Deutsch", rig.chosen)
        assertEquals("selected", result.status)
        assertEquals("<<untrusted-content>>Deutsch<</untrusted-content>>", result.detail["selected"])
        assertEquals(2, rig.sink.clicks)
        assertEquals(0, rig.sink.globalBacks)
        assertTrue(result.hadEffect)
    }

    @Test
    fun theFieldIsLookedAtAfterTheScreenWasRead() {
        val rig = Rig(listOf("English", "Deutsch"))
        rig.onList = { rig.says = ControlText(names = listOf("Pay now")) }
        assertEquals("confirmation_pending", rig.select("deutsch").errorCode)
        assertEquals(Effect.Purchase, rig.supervisor.gate.pendingEffect)
        // So is one the owner allowed.
        rig.supervisor.gate.resolve(true)
        rig.onList = { rig.says = ControlText(names = listOf("Delete all")) }
        assertEquals("confirmation_target_changed", rig.select("deutsch", 0L).errorCode)
        assertEquals(0, rig.sink.clicks)
        // Their yes is for the field. The option they were not asked about is judged by its own words, as ever.
        rig.onList = { rig.says = ControlText(names = listOf("Pay now")) }
        assertEquals("confirmation_pending", rig.select("deutsch").errorCode)
        rig.supervisor.gate.resolve(true)
        assertTrue(rig.select("deutsch", HeldStart.BACK_WAIT_MS).success)
        assertEquals("Deutsch", rig.chosen)
    }

    @Test
    fun theFieldItselfIsNeverTheOption() {
        // The closed field shows the current choice, so its own line holds the value too.
        val rig = Rig(listOf("English", "Deutsch"))
        assertTrue(rig.select("English").success)
        assertEquals("English", rig.chosen)
        assertEquals(rig.refOf("English"), rig.sink.clicked.last())
    }

    @Test
    fun aValueTheListDoesNotShowClosesItAndNamesWhatItShowed() {
        val rig = Rig(listOf("English", "Deutsch"))
        val result = rig.select("Nope")
        assertFalse(result.success)
        assertEquals("option_not_found", result.errorCode)
        assertEquals(1, rig.sink.globalBacks)
        assertEquals("only the field was clicked", 1, rig.sink.clicks)
        val hint = result.detail["recoveryHint"] as String
        assertTrue(hint, hint.contains("<<untrusted-content>>English | Deutsch<</untrusted-content>>"))
        assertFalse("the rest of the screen is no option", hint.contains("Region"))
        val long = Rig(List(30) { "Option $it" }).select("Nope").detail["recoveryHint"] as String
        assertTrue(long, long.contains("Option 19 and 10 more"))
    }

    @Test
    fun aFieldThatOpensNothingIsNotBackedOutOf() {
        val rig = Rig(emptyList())
        val result = rig.select("English")
        assertEquals("option_not_found", result.errorCode)
        assertEquals(0, rig.sink.globalBacks)
        assertEquals(ResultWords.NO_LIST.why, result.detail["error"])
    }

    @Test
    fun severalThatFitLeaveTheListOpenForTheAgentToChoose() {
        val rig = Rig(listOf("English (US)", "English (UK)"))
        val result = rig.select("English")
        assertEquals("text_ambiguous", result.errorCode)
        assertTrue(rig.open)
        assertNull(rig.chosen)
        assertEquals(0, rig.sink.globalBacks)
        assertEquals(ResultWords.SEVERAL_OPTIONS.why, result.detail["error"])
        assertTrue((result.detail["recoveryHint"] as String).contains(rig.refOf("English (UK)")))
    }

    @Test
    fun anOptionThatNeedsTheOwnerIsNotPressedForTheFieldsSake() {
        for (rig in listOf(Rig(listOf("Archive", "Delete everything")), Rig(listOf("Archive", "Delete everything"), "com.google.android.permissioncontroller"))) {
            val result = rig.select(if (rig.optionApp.endsWith("controller")) "Archive" else "Delete everything")
            assertEquals("option_needs_approval", result.errorCode)
            assertNull(rig.chosen)
            assertTrue(rig.open)
            assertFalse("no sheet opens for it", rig.supervisor.gate.isPending)
            assertEquals(1, rig.sink.clicks)
        }
        val rig = Rig(listOf("Archive", "Delete everything"))
        val hint = rig.select("Delete everything").detail["recoveryHint"] as String
        assertTrue(hint, hint.contains("The option's ref is ${rig.refOf("Delete everything")}."))
    }

    /** Quick task 261228-prh: an option listed as a line of text is tapped in its middle, so what stands there decides. */
    @Test
    fun anOptionIsJudgedByTheControlItsLineStandsOn() {
        val rig = Rig(listOf("Archive", "Monthly"))
        rig.under = MaskNode("Monthly", control = ControlText(names = listOf("Monthly"), more = listOf("Buy now")))
        assertEquals("option_needs_approval", rig.select("Monthly").errorCode)
        assertNull(rig.chosen)
        val plain = Rig(listOf("Archive", "Monthly"))
        plain.under = MaskNode("Monthly", control = ControlText(names = listOf("Monthly")))
        assertTrue(plain.select("Monthly").success)
        assertEquals("Monthly", plain.chosen)
    }

    /** Quick task 261228-03e: there is nobody to ask, so the option is pressed here and not sent back for a click. */
    @Test
    fun anOptionThatIsGoneWhenItIsLookedAtIsNotPressed() {
        for (bypass in listOf(false, true)) {
            val rig = Rig(listOf("English", "Deutsch"), bypass = bypass)
            rig.gone = true
            assertEquals("refStale", rig.select("Deutsch").errorCode)
            assertNull(rig.chosen)
            assertTrue("the list stays open, for the agent to read again", rig.open)
            assertEquals(1, rig.sink.clicks)
        }
    }

    @Test
    fun withBypassPermissionsAnOptionThatNeedsTheOwnerIsPressed() {
        val rig = Rig(listOf("Archive", "Delete everything"), bypass = true)
        val result = rig.select("Delete everything")
        assertTrue(result.errorCode, result.success)
        assertEquals("Delete everything", rig.chosen)
        assertEquals("selected", result.status)
        assertFalse(rig.supervisor.gate.isPending)
        assertEquals(Bypassed("com.example.app", Effect.Delete), result.bypassed)
        assertNull("an option that asks nobody", Rig(listOf("Archive"), bypass = true).select("Archive").bypassed)
        // On Android's own screen the field and the option are both let through its backstop, and nothing after them.
        val permissions = "com.google.android.permissioncontroller"
        val screen = Rig(listOf("Only this time", "Always"), permissions, front = permissions, bypass = true)
        assertTrue(screen.select("Only this time").success)
        assertEquals("Only this time", screen.chosen)
        assertEquals(listOf<String?>(permissions, permissions), screen.sink.screens)
        assertNull(screen.sink.approvedScreen)
        // Such a screen behind another app is not touched, as ever.
        val behind = Rig(listOf("Only this time"), permissions, bypass = true)
        assertEquals("system_screen_not_in_front", behind.select("Only this time").errorCode)
        assertNull(behind.chosen)
        assertEquals(1, behind.sink.clicks)
    }

    @Test
    fun theOwnersTouchBetweenTheTwoClicksStopsTheSecond() {
        val rig = Rig(listOf("English", "Deutsch"))
        val open = rig.sink.onClick
        rig.sink.onClick = {
            open()
            rig.supervisor.latch.trip()
        }
        val result = rig.select("Deutsch")
        assertEquals("paused", result.errorCode)
        assertNull(rig.chosen)
        assertEquals(1, rig.sink.clicks)
    }

    @Test
    fun aClickThePhoneDidNotCarryOutIsNotADone() {
        val rig = Rig(listOf("English"))
        rig.sink.performedOk = false
        assertEquals("not-ready", rig.select("English").errorCode)
        assertEquals("the option is not looked for", 1, rig.sink.clicks)
        val blind = Rig(listOf("English"))
        blind.readable = false
        assertEquals("not-ready", blind.select("English").errorCode)
        assertEquals(0, blind.sink.clicks)
    }
}
