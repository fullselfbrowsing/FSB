package com.fullselfbrowsing.phone.trigger

import com.fullselfbrowsing.phone.PendingContentChanges
import com.fullselfbrowsing.phone.project.RefTable
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.safety.TypedSecrets
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class LiveTriggersTest {
    @Test fun watchesMatchedForegroundResourceAndKeepsValuesLocal() {
        val refTable = RefTable()
        val initial = node("queued")
        val ref = refTable.assign(initial)
        val secrets = TypedSecrets().apply { rememberVaultValue("ready-only-for-the-device") }
        val watches = LiveTriggers(refTable, secrets)
        val arm = request("order", ref, """{"kind":"contains","value":"ready"}""")
        assertTrue(watches.arm(PKG, listOf(initial), arm).success)
        watches.onContentChanged("com.another.app", listOf(node("ready")))
        watches.onContentChanged(PKG, listOf(node("ready", password = true)))
        watches.onContentChanged(PKG, listOf(node("Note: ready-only-for-the-device")))
        assertEquals("armed", watches.status("order").payload["status"])
        watches.onContentChanged(PKG, listOf(node("ready")))
        val result = watches.status("order").payload
        assertEquals("fired", result["status"])
        assertEquals(1, result["fire_count"])
        assertFalse(result.toString().contains("queued"))
        assertFalse(result.toString().contains("ready"))
    }

    @Test fun expiresAndStopsWithoutPolling() {
        var time = 1_000L
        val watches = LiveTriggers(RefTable(), TypedSecrets()) { time }
        val arm = request("order", ID, """{"kind":"changed"}""").put("timeout_ms", 10)
        assertTrue(watches.arm(PKG, listOf(node("queued")), arm).success)
        time += 10
        assertEquals("timed_out", watches.status("order").payload["status"])
        assertEquals(emptyList<Any>(), watches.list(JSONObject()).payload["triggers"])
        assertTrue(watches.arm(PKG, listOf(node("queued")), arm.put("trigger_id", "new")).success)
        assertEquals("stopped", watches.stop("new").payload["status"])
    }

    @Test fun validatesModeAndEvaluatesCompoundAndNumericRules() {
        val watches = LiveTriggers(RefTable(), TypedSecrets())
        val arm = request("order", ID, """{"kind":"changed"}""").put("watch", "refresh-poll")
        assertEquals("watch_not_supported", watches.arm(PKG, listOf(node("queued")), arm).errorCode)
        val condition = TriggerCondition.parse(JSONObject("""{
            "combinator":"AND",
            "conditions":[
              {"kind":"delta_percent","percent":10},
              {"kind":"threshold","operator":">=","target":"111,50","locale":"de-DE"}
            ]
        }"""))!!
        assertEquals(true, condition.evaluate("100,00", "112,50"))
        assertEquals(false, condition.evaluate("100,00", "110,00"))
        assertNull(condition.evaluate("0", "112,50"))
        assertNull(TriggerCondition.parse(JSONObject().put("kind", "regex").put("pattern", "(a)\\1")))
    }

    @Test fun changedWatchRearmsOnSuccessiveUpdatesAndRejectsOtpNumbers() {
        val watches = LiveTriggers(RefTable(), TypedSecrets())
        val request = request("count", ID, """{"kind":"changed"}""").put("rearm_on_fire", true)
        assertTrue(watches.arm(PKG, listOf(node("999")), request).success)
        for (value in listOf("1000", "1001", "1001")) watches.onContentChanged(PKG, listOf(node(value)))
        assertEquals(2, watches.status("count").payload["fire_count"])
        watches.onContentChanged(PKG, listOf(node("1002"), node("Verification code").copy(resourceId = "label")))
        assertEquals(2, watches.status("count").payload["fire_count"])
    }

    /** Quick task 261224-2y0: what is off screen is not watched, and what shows in a box that is off screen is. */
    @Test fun aWatchFindsWhatShowsInABoxThatIsOffScreen() {
        fun page(text: String, visible: Boolean = true) = listOf(
            node("").copy(resourceId = "box", visible = false, children = listOf(node(text).copy(visible = visible))),
        )
        val watches = LiveTriggers(RefTable(), TypedSecrets())
        val arm = request("order", ID, """{"kind":"contains","value":"ready"}""")
        assertFalse(watches.arm(PKG, page("queued", visible = false), arm).success)
        assertTrue(watches.arm(PKG, page("queued"), arm).success)
        watches.onContentChanged(PKG, page("ready", visible = false))
        assertEquals("armed", watches.status("order").payload["status"])
        watches.onContentChanged(PKG, page("ready"))
        assertEquals("fired", watches.status("order").payload["status"])
    }

    @Test fun contentEventsKeepTheirPackageAndSessionWhenCoalesced() {
        val changes = PendingContentChanges()
        changes.add("com.android.systemui", 1)
        assertFalse(PKG in changes.drain(1))
        changes.add(PKG, 1)
        changes.add("com.android.systemui", 1)
        changes.add(PKG, 2)
        assertEquals(setOf("com.android.systemui"), changes.drain(1))
        assertEquals(setOf(PKG), changes.drain(2))
        assertTrue(changes.drain(2).isEmpty())
    }

    @Test fun ambiguousNumericInputsCannotArmOrFire() {
        val watches = LiveTriggers(RefTable(), TypedSecrets())
        val field = node("123456").copy(editable = true, hint = "Vérification")
        val arm = request("field", ID, """{"kind":"changed"}""")
        assertEquals("locator_unavailable", watches.arm(PKG, listOf(field), arm).errorCode)
        assertTrue(watches.arm(PKG, listOf(field.copy(text = "")), arm).success)
        watches.onContentChanged(PKG, listOf(field))
        watches.onContentChanged(PKG, listOf(field.copy(text = "", contentDescription = " 123456 ")))
        assertEquals(0, watches.status("field").payload["fire_count"])

        val otp = node("123456").copy(resourceId = "$PKG:id/otp_input")
        assertEquals("locator_unavailable", watches.arm(PKG, listOf(otp),
            request("otp", otp.resourceId, """{"kind":"changed"}""")).errorCode)
    }

    @Test fun aWatchOnAnAppSetToOffOrAskSinceItWasArmedStopsAndNeverFires() {
        // Review WR-02 of quick task 261216-pn4: every app is Auto out of the box, so a watch armed then must not keep
        // reading an app the owner sets to Off or Ask afterwards.
        val codes = mutableMapOf<String, String>()
        val watches = LiveTriggers(RefTable(), TypedSecrets(), access = { codes[it] })
        for (id in listOf("off", "second", "kept")) {
            assertTrue(watches.arm(PKG, listOf(node("queued")), request(id, ID, """{"kind":"contains","value":"ready"}""")).success)
        }
        assertEquals("stopped", watches.stop("kept").payload["status"])
        codes[PKG] = "app_off"
        assertFalse(watches.hasActive(PKG))
        watches.onContentChanged(PKG, listOf(node("ready")))
        val off = watches.status("off").payload
        assertEquals("stopped", off["status"])
        assertEquals(0, off["fire_count"])
        assertNull(off["last_event"])
        assertEquals("app_off", off["stopped_reason"])
        assertEquals(LiveTriggers.STOPPED_FOR_ACCESS, off["note"])
        // Back to Auto, the stopped watch stays stopped; the agent arms a new one.
        codes.remove(PKG)
        watches.onContentChanged(PKG, listOf(node("ready")))
        assertEquals(0, watches.status("second").payload["fire_count"])
        assertEquals("stopped", watches.status("second").payload["status"])
        // A watch the agent stopped itself names no access reason.
        assertFalse("stopped_reason" in watches.status("kept").payload)
        // An Ask app stops a new watch the same way.
        assertTrue(watches.arm(PKG, listOf(node("queued")), request("later", ID, """{"kind":"changed"}""")).success)
        codes[PKG] = "app_ask"
        assertEquals("app_ask", watches.status("later").payload["stopped_reason"])
        assertEquals(emptyList<Any>(), watches.list(JSONObject()).payload["triggers"])
    }

    @Test fun decisiveBranchWinsOverAnUnknownNumericComparison() {
        fun condition(group: String) = TriggerCondition.parse(JSONObject("""{
            "combinator":"$group","conditions":[{"kind":"equals","value":"ready"},{"kind":"threshold","operator":">","target":0}]
        }"""))!!
        assertEquals(true, condition("OR").evaluate("", "ready"))
        assertNull(condition("OR").evaluate("", "waiting"))
        assertEquals(false, condition("AND").evaluate("", "waiting"))
        assertNull(condition("AND").evaluate("", "ready"))
    }

    private fun request(id: String, selector: String, condition: String) =
        JSONObject().put("trigger_id", id).put("selector", selector).put("condition", JSONObject(condition))

    private fun node(text: String, password: Boolean = false) = UiNode(
        packageName = PKG, resourceId = ID, className = "TextView", text = text, password = password,
    )

    companion object {
        private const val PKG = "com.example.shop"
        private const val ID = "$PKG:id/order"
    }
}
