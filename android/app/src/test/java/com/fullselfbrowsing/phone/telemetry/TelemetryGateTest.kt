package com.fullselfbrowsing.phone.telemetry

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.shell.PhoneAppearance
import com.fullselfbrowsing.phone.shell.PhoneSettings
import com.fullselfbrowsing.phone.shell.SettingsDraft
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TelemetryGateTest {
    private val store = MemoryTelemetryStore()
    private val switches = Switches(store)
    private val gate = switches.gate
    private val counts = listOf(TelemetryStore.USAGE_QUEUE, TelemetryStore.USAGE_PENDING, TelemetryStore.FAILURE_COUNTS)

    private fun fill() = counts.forEach { store.map[it] = "[]" }
    private fun left() = counts.filter { it in store.map }

    @Test
    fun aFlipOfUsageEitherWayClearsEverythingAndStartsAWindow() {
        val first = gate.check()
        assertTrue(first.usage && first.failures)
        for (on in listOf(false, true)) {
            fill()
            val before = gate.check()
            assertEquals("no flip, no clear", counts, left())
            switches.usage = on
            val after = gate.check()
            assertEquals(on, after.usage)
            assertNotEquals(before.window, after.window)
            assertEquals(emptyList<String>(), left())
        }
    }

    @Test
    fun aFlipOfDiagnosticsClearsOnlyTheFailureCounts() {
        gate.check()
        for (on in listOf(false, true)) {
            fill()
            val before = gate.check()
            switches.failures = on
            val after = gate.check()
            assertEquals(on, after.failures)
            assertTrue(after.usage)
            assertNotEquals(before.window, after.window)
            assertEquals(listOf(TelemetryStore.USAGE_QUEUE, TelemetryStore.USAGE_PENDING), left())
        }
    }

    @Test
    fun diagnosticsAreOffWheneverUsageIs() {
        switches.usage = false
        assertFalse(gate.check().failures)
        switches.failures = false
        assertFalse(gate.check().failures)
        switches.usage = true
        assertFalse("the owner's own choice is kept", gate.check().failures)
        switches.failures = true
        assertTrue(gate.check().failures)
    }

    @Test
    fun aFlipThatCannotBeAppliedReportsNothingUntilItIs() {
        gate.check()
        switches.usage = false
        gate.check()
        fill()
        switches.usage = true
        store.works = false
        assertFalse(gate.check().usage)
        store.works = true
        assertTrue(gate.check().usage)
        assertEquals("cleared before anything can be sent", emptyList<String>(), left())
    }

    @Test
    fun switchesThatCannotBeReadAllowNothing() {
        val broken = TelemetryGate(store) { error("no prefs") }.check()
        assertFalse(broken.usage || broken.failures)
    }

    @Test
    fun aFlipMadeWhileTheServiceIsOffIsAppliedAtTheNextQuestionOrByTheSaveItself() {
        val files = HashMap<String?, MemoryPrefs>()
        val context = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = files.getOrPut(name) { MemoryPrefs() }
        }
        fun save(phone: PhoneSettings) = SettingsDraft(PhoneAppearance(), phone, null, priceAsRead = false).save(context) { _, _ -> }
        val telemetry = TelemetryGate.storeOf(context)
        val before = TelemetryGate.of(context).check()
        assertTrue("both are on until the owner says otherwise", before.usage && before.failures)

        // The prefs alone changed, as an older build or a restore leaves them: the next question sees it.
        telemetry.put(mapOf(TelemetryStore.USAGE_QUEUE to "[]"))
        PhoneSettings.prefs(context).edit().putBoolean(PhoneSettings.USAGE_REPORTS, false).apply()
        assertFalse(TelemetryGate.of(context).check().usage)
        assertNull(telemetry.get(TelemetryStore.USAGE_QUEUE))

        // Off and on again, with nobody asking in between, looks like no change at all. The save asks.
        save(PhoneSettings())
        telemetry.put(mapOf(TelemetryStore.USAGE_QUEUE to "[]"))
        save(PhoneSettings(usageReports = false))
        save(PhoneSettings())
        assertNull(telemetry.get(TelemetryStore.USAGE_QUEUE))
        assertTrue(TelemetryGate.of(context).check().usage)

        // Another setting saved clears nothing.
        telemetry.put(mapOf(TelemetryStore.USAGE_QUEUE to "[]"))
        save(PhoneSettings(reconnect = false))
        assertEquals("[]", telemetry.get(TelemetryStore.USAGE_QUEUE))
    }

    @Test
    fun theStoreIsItsOwnFile() {
        assertEquals("phone-telemetry", TelemetryStore.PREFS)
        val prefs = MemoryPrefs()
        val kept = PrefsTelemetryStore(prefs)
        assertTrue(kept.put(mapOf("a" to "1", "b" to "2")))
        assertTrue(kept.put(mapOf("a" to null, "c" to "3"), durable = true))
        assertEquals(mapOf("b" to "2", "c" to "3"), prefs.all)
        assertNull(kept.get("a"))
        assertEquals("3", kept.get("c"))
        // Android's prefs throw for a value of another type, and an editor can fail to write.
        val broken = object : SharedPreferences by prefs {
            override fun getString(key: String?, defValue: String?): String? = throw ClassCastException()
            override fun edit(): SharedPreferences.Editor = throw IllegalStateException()
        }
        assertNull(PrefsTelemetryStore(broken).get("c"))
        assertFalse(PrefsTelemetryStore(broken).put(mapOf("a" to "1")))
    }
}
