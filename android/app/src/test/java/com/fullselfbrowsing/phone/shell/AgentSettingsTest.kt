package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quick task 261221-5vr: the settings tool reads every setting of FSB's and changes only the safe ones. */
class AgentSettingsTest {
    private val files = HashMap<String?, MemoryPrefs>()
    private val context = object : ContextWrapper(null) {
        override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = files.getOrPut(name) { MemoryPrefs() }
    }
    private val rules = mapOf("default" to "AUTO", "apps" to mapOf("com.authy.authy" to "OFF"))
    private var waking = false
    private val settings = AgentSettings(context, { rules }, { waking })

    private fun read(key: Any? = null) = settings.handle(AgentSettings.READ, JSONObject().apply { if (key != null) put("key", key) })
    private fun write(key: Any?, value: Any? = null) =
        settings.handle(AgentSettings.WRITE, JSONObject().apply { put("key", key); if (value != null) put("value", value) })
    private fun json(result: HandleResult): JSONObject = JSONObject(BridgeClient.resultJson("r", result)).getJSONObject("payload")

    private val writable = listOf("theme", "pillPosition", "highlights", "ripples", "screenshotPx")
    private val owners = listOf(
        "recording", "reconnect", "retentionDays", "storageMb", "volumeKill", "approvalSeconds", "bypassPermissions",
        "wakeForAgent", "privacyScreen", "autoUnlock", "usageReports", "failureReports", "replayPx", "changeReports", "debugMode", "autoUpdate",
        "appRules",
    )

    @Test
    fun everySettingIsReadAndTheOwnersOnesAreNamed() {
        PhoneSettings(retentionDays = 7, wakeForAgent = true, privacyScreen = true).save(context)
        waking = true
        PhoneAppearance(theme = "Dark").save(context)
        val all = read()
        assertTrue(all.success)
        assertEquals(setOf("settings", "readOnly"), all.payload.keys)
        val values = all.payload["settings"] as Map<*, *>
        assertEquals((writable + owners).toSet(), values.keys)
        assertEquals(owners, all.payload["readOnly"])
        assertEquals("Dark", values["theme"])
        assertEquals(7, values["retentionDays"])
        assertEquals(true, values["wakeForAgent"])
        assertEquals(true, values["privacyScreen"])
        assertEquals(rules, values["appRules"])
        // As it goes on the wire.
        val wire = json(all).getJSONObject("settings")
        assertEquals("OFF", wire.getJSONObject("appRules").getJSONObject("apps").getString("com.authy.authy"))
        assertEquals(720, wire.getInt("screenshotPx"))
    }

    @Test
    fun wakingIsWhatFsbWouldDoNotWhatIsStored() {
        // Quick task 261223-30e: a switch that is on with no PIN behind it wakes nothing, and the agent is not told it does.
        PhoneSettings(wakeForAgent = true).save(context)
        assertEquals(false, read("wakeForAgent").payload["value"])
        waking = true
        assertEquals(true, read("wakeForAgent").payload["value"])
    }

    @Test
    fun everyStoredChoiceOfTheAppHasAKey() {
        // A setting added to the app must be readable here, and only its owner's until it is made writable on purpose.
        PhoneSettings().save(context)
        PhoneAppearance().save(context)
        val stored = files.values.flatMap { it.all.keys }.toSet()
        val keys = (read().payload["settings"] as Map<*, *>).keys
        for (key in stored) assertTrue("$key", key in keys)
        // autoUnlock is stored on its own, by the Vault tab's switch, never with the rest of Settings.
        assertEquals("what the tool adds", setOf("appRules", "autoUnlock"), keys - stored)
        assertTrue(PhoneSettings.saveAutoUnlock(context, true))
        assertEquals(true, read("autoUnlock").payload["value"])
    }

    @Test
    fun oneSettingSaysItsTypeAndWhatItTakes() {
        assertEquals(
            mapOf("key" to "theme", "value" to "System", "type" to "enum", "writable" to true, "values" to listOf("System", "Dark", "Light")),
            read("theme").payload,
        )
        assertEquals(mapOf("key" to "ripples", "value" to true, "type" to "boolean", "writable" to true), read("ripples").payload)
        assertEquals(listOf(720, 1080), read("screenshotPx").payload["values"])
        assertEquals(mapOf("key" to "wakeForAgent", "value" to false, "type" to "boolean", "writable" to false), read("wakeForAgent").payload)
        // Quick task 261221-8yq: unlike the browser's, an agent cannot turn the reports off here either.
        for (key in listOf("usageReports", "failureReports")) {
            assertEquals(mapOf("key" to key, "value" to true, "type" to "boolean", "writable" to false), read(key).payload)
        }
        for (key in owners) assertEquals(key, false, read(key).payload["writable"])
        for (key in writable) assertEquals(key, true, read(key).payload["writable"])
    }

    @Test
    fun aWriteIsSavedAsTheAppSavesItAndSaysWhatItWas() {
        assertEquals(
            mapOf("key" to "theme", "value" to "Dark", "previous" to "System", "changed" to listOf("theme")),
            write("theme", "Dark").payload,
        )
        assertEquals("Dark", PhoneAppearance.read(context).theme)
        // The server sends every value as a string.
        assertTrue(write("pillPosition", "bottom").success)
        assertEquals(false, write("highlights", "false").payload["value"])
        assertEquals(false, write("ripples", "false").payload["value"])
        assertEquals(1080, write("screenshotPx", "1080").payload["value"])
        assertEquals(
            PhoneAppearance(theme = "Dark", pillPosition = "bottom", highlights = false, ripples = false),
            PhoneAppearance.read(context),
        )
        assertEquals(PhoneSettings(screenshotPx = 1080), PhoneSettings.read(context))
        val again = write("theme", "Dark")
        assertTrue(again.success)
        assertEquals(emptyList<String>(), again.payload["changed"])
        assertEquals("Dark", again.payload["previous"])
    }

    @Test
    fun aWriteLeavesTheOwnersChoicesAsTheyAre() {
        val chosen = PhoneSettings(reconnect = false, retentionDays = 90, volumeKill = false, approvalSeconds = 10, wakeForAgent = true, privacyScreen = true)
        chosen.save(context)
        write("screenshotPx", "1080")
        assertEquals(chosen.copy(screenshotPx = 1080), PhoneSettings.read(context))
    }

    @Test
    fun anOwnersSettingIsNeverWritten() {
        for (key in owners) {
            for (value in listOf("true", "false", "7", null)) {
                val refused = write(key, value)
                assertFalse(key, refused.success)
                assertEquals(key, "SETTING_READ_ONLY", refused.errorCode)
                assertTrue((refused.payload["error"] as String).startsWith("$key can be changed only"))
            }
        }
        assertTrue((write("appRules").payload["recoveryHint"] as String).endsWith("under Safeguard."))
        assertTrue((write("wakeForAgent").payload["recoveryHint"] as String).endsWith("under Settings."))
        assertTrue((write("privacyScreen").payload["recoveryHint"] as String).endsWith("under Settings."))
        assertTrue((write("autoUnlock").payload["recoveryHint"] as String).endsWith("under Vault."))
        assertTrue("nothing was stored", files.values.all { it.all.isEmpty() })
    }

    @Test
    fun theAgentSeesBypassPermissionsAndCannotTurnItOnOrOff() {
        // Quick task 261228-03e: an agent that could turn it on would answer its own approvals.
        assertEquals(false, read("bypassPermissions").payload["value"])
        assertEquals("SETTING_READ_ONLY", write("bypassPermissions", "true").errorCode)
        assertFalse(PhoneSettings.bypass(context))
        PhoneSettings(bypassPermissions = true).save(context)
        assertEquals(true, read("bypassPermissions").payload["value"])
        assertEquals("SETTING_READ_ONLY", write("bypassPermissions", "false").errorCode)
        assertTrue(PhoneSettings.bypass(context))
    }

    @Test
    fun aValueThatDoesNotFitIsRefusedWithoutRepeatingIt() {
        val wrong = listOf(
            "theme" to "dark", "theme" to "sekret-value", "theme" to 1, "pillPosition" to "left", "highlights" to "TRUE",
            "highlights" to "1", "ripples" to "yes", "screenshotPx" to "721", "screenshotPx" to "720.0", "screenshotPx" to "",
            "theme" to null,
        )
        for ((key, value) in wrong) {
            val refused = write(key, value)
            assertEquals("$key $value", "SETTING_VALUE_INVALID", refused.errorCode)
            val error = refused.payload["error"] as String
            assertTrue(error, error.startsWith("That value does not fit $key. Allowed: "))
            assertFalse(error.contains("sekret-value"))
        }
        assertEquals("That value does not fit theme. Allowed: System, Dark, Light.", write("theme", "x").payload["error"])
        assertEquals("That value does not fit ripples. Allowed: true, false.", write("ripples", "x").payload["error"])
        assertTrue(files.values.all { it.all.isEmpty() })
    }

    @Test
    fun aKeyThatIsNoSettingIsRefusedAndNoSecretHasOne() {
        for (key in listOf<Any>("pin", "vaultPin", "deviceId", "secret", "auth", "modelName", "", 7, JSONObject.NULL, "THEME")) {
            assertEquals("$key", "SETTING_UNKNOWN_KEY", read(key).errorCode)
            val refused = write(key, "x")
            assertEquals("$key", "SETTING_UNKNOWN_KEY", refused.errorCode)
            assertNull(refused.payload["value"])
        }
        // The general words carry it.
        assertEquals(ResultWords.fields("SETTING_UNKNOWN_KEY")["error"], json(read("pin")).getString("error"))
    }

    @Test
    fun theVaultTabsUnlockSwitchReadsAsItIsStored() {
        fun values() = settings.handle(AgentSettings.READ, JSONObject()).payload["settings"] as Map<*, *>
        assertEquals(false, values()["autoUnlock"])
        PhoneSettings.saveAutoUnlock(context, true)
        assertEquals(true, values()["autoUnlock"])
    }
}
