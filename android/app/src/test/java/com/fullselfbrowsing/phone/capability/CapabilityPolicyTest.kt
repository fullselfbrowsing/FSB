package com.fullselfbrowsing.phone.capability

import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.PhoneAction
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CapabilityPolicyTest {
    @Test fun descriptorAndParametersStayPackageScoped() {
        val capability = Capability("android.maps.search", "com.google.android.apps.maps", "Find a place", Backing.DeepLink, "query")
        val descriptor = capability.descriptor()
        assertEquals("com.google.android.apps.maps", descriptor["service"])
        assertEquals("deep-link", descriptor["backing"])
        assertEquals("<<untrusted-content>>Find a place<</untrusted-content>>", descriptor["description"])
        assertEquals("Park & Ride", capability.parseParameter(JSONObject().put("query", "Park & Ride")))
        assertNull(capability.parseParameter(JSONObject().put("query", "Park").put("package", "com.example.other")))
        assertNull(capability.parseParameter(JSONObject().put("query", true)))
        assertNull(capability.parseParameter(JSONObject().put("query", "\u202eHidden")))
    }

    @Test fun sendingRequiresExactSingleUseOnDeviceApproval() {
        val supervisor = SafetySupervisor()
        val details = "App: com.example.chat\nConversation: Family\nMessage: On my way"
        val action = PhoneAction(
            "invoke_capability", packageName = "com.example.chat", ref = "reply-1", effect = Effect.Send,
            confirmationDetails = details, params = mapOf("confirmed" to true),
        )
        var sends = 0
        assertEquals("confirmation_pending", supervisor.decide(action) { sends++ }.code)
        assertEquals(details, supervisor.gate.pendingDetails)
        assertEquals(0, sends)
        supervisor.gate.resolve(true)
        assertFalse(supervisor.gate.matches(action.tool, action.packageName))
        assertFalse(supervisor.gate.matches(action.tool, action.packageName, "reply-2"))
        assertTrue(supervisor.decide(action) { sends++ }.success)
        assertEquals(1, sends)
        assertEquals("confirmation_pending", supervisor.decide(action) { sends++ }.code)
        assertEquals(1, sends)
    }

    @Test fun aChangedSafetyStatePreventsAnApprovedSend() {
        val supervisor = SafetySupervisor()
        val action = PhoneAction("invoke_capability", packageName = "com.example.chat", ref = "reply-1", effect = Effect.Send)
        supervisor.decide(action)
        supervisor.gate.resolve(true)
        val locked = PhoneAction(
            action.tool, packageName = action.packageName, ref = action.ref, effect = Effect.Send,
            params = mapOf("locked" to true),
        )
        assertEquals("locked", supervisor.decide(locked) { error("send must be refused") }.code)
        assertFalse(supervisor.gate.matches(action.tool, action.packageName, action.ref))
    }
}
