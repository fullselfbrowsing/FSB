package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.act.ActionExecutor
import com.fullselfbrowsing.phone.act.HeldStart
import com.fullselfbrowsing.phone.act.SettledWait
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PhoneSettingsTest {
    private val prefs = MemoryPrefs()
    private val names = ArrayList<String?>()
    private val context = object : ContextWrapper(null) {
        override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences {
            names.add(name)
            return prefs
        }
    }

    @Test fun theDefaultsAreTheOnesTheOwnerApproved() {
        val defaults = PhoneSettings()
        assertEquals(PhoneSettings(true, 30, 256, true, 20, 720), defaults)
        assertEquals(20_000L, defaults.approvalMs)
        assertEquals("phone-settings", PhoneSettings.PREFS)
        // Quick task 261221-8yq: both reports are on until the owner turns them off, as in FSB's extension.
        assertTrue(defaults.usageReports && defaults.failureReports)
        // The redesign's three: standard recordings, change reports on, no debug log.
        assertEquals(720, defaults.replayPx)
        assertTrue(defaults.changeReports)
        assertFalse(defaults.debugMode)
        // Quick task 261223-uld: FSB updates itself until the owner turns it off.
        assertTrue(defaults.autoUpdate)
        assertEquals("usageReports", PhoneSettings.USAGE_REPORTS)
        assertEquals("failureReports", PhoneSettings.FAILURE_REPORTS)
    }

    @Test fun thirtyDaysAnd256MbAreTheRecordingStoresOwnLimits() {
        assertEquals(RecordingStore.MAX_AGE_MS, PhoneSettings().retentionMs)
        assertEquals(RecordingStore.MAX_TOTAL_BYTES, PhoneSettings().storageBytes)
        assertEquals(7L * 24 * 60 * 60 * 1000, PhoneSettings(retentionDays = 7).retentionMs)
        assertEquals(90L * 24 * 60 * 60 * 1000, PhoneSettings(retentionDays = 90).retentionMs)
        assertEquals(512L * 1024 * 1024, PhoneSettings(storageMb = 512).storageBytes)
        assertEquals(10_000L, PhoneSettings(approvalSeconds = 10).approvalMs)
    }

    @Test fun nothingStoredReadsAsTheDefaults() {
        assertEquals(PhoneSettings(), PhoneSettings.read(context))
        assertEquals(listOf<String?>(PhoneSettings.PREFS), names.distinct())
    }

    @Test fun aSavedChoiceReadsBack() {
        val chosen = PhoneSettings(
            reconnect = false, retentionDays = 7, storageMb = 512,
            volumeKill = false, approvalSeconds = 10, screenshotPx = 1080,
            wakeForAgent = true, privacyScreen = true,
            usageReports = false, failureReports = false,
            replayPx = 1080, changeReports = false, debugMode = true, autoUpdate = false, bypassPermissions = true,
        )
        chosen.save(context)
        assertEquals(chosen, PhoneSettings.read(context))
        // The Vault tab's own switch is not one of these choices, so a save in Settings never writes it.
        assertEquals(
            setOf(
                PhoneSettings.RECONNECT, PhoneSettings.RETENTION_DAYS, PhoneSettings.STORAGE_MB,
                PhoneSettings.VOLUME_KILL, PhoneSettings.APPROVAL_SECONDS, PhoneSettings.SCREENSHOT_PX,
                PhoneSettings.WAKE_FOR_AGENT, PhoneSettings.PRIVACY_SCREEN, PhoneSettings.USAGE_REPORTS, PhoneSettings.FAILURE_REPORTS,
                PhoneSettings.REPLAY_PX, PhoneSettings.CHANGE_REPORTS, PhoneSettings.DEBUG_MODE, PhoneSettings.AUTO_UPDATE,
                PhoneSettings.BYPASS_PERMISSIONS,
            ),
            prefs.all.keys,
        )
        PhoneSettings().save(context)
        assertEquals(PhoneSettings(), PhoneSettings.read(context))
        assertEquals(listOf<String?>(PhoneSettings.PREFS), names.distinct())
    }

    @Test fun aStoredValueOutsideItsChoicesReadsAsTheDefault() {
        prefs.edit()
            .putInt(PhoneSettings.APPROVAL_SECONDS, 600)
            .putInt(PhoneSettings.RETENTION_DAYS, 45)
            .putInt(PhoneSettings.STORAGE_MB, 1000)
            .putInt(PhoneSettings.SCREENSHOT_PX, 999)
            .putInt(PhoneSettings.REPLAY_PX, 4000)
            .putBoolean(PhoneSettings.RECONNECT, false)
            .apply()
        assertEquals(PhoneSettings(reconnect = false), PhoneSettings.read(context))
    }

    @Test fun aStoredValueOfAnotherTypeReadsAsTheDefaultForEveryKey() {
        // Review A-WR-03: Android's prefs cast the stored object, so a string where an int belongs throws. Each key
        // is checked on its own, with every other key holding a valid non-default choice that must survive.
        val strict = StrictPrefs()
        val strictContext = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = strict
        }
        val chosen = PhoneSettings(
            reconnect = false, retentionDays = 7, storageMb = 512,
            volumeKill = false, approvalSeconds = 10, screenshotPx = 1080,
            wakeForAgent = true, privacyScreen = true,
            replayPx = 1080, changeReports = false, debugMode = true, bypassPermissions = true,
        )
        val wrong = mapOf<String, (SharedPreferences.Editor) -> Unit>(
            PhoneSettings.RECONNECT to { it.putInt(PhoneSettings.RECONNECT, 1) },
            PhoneSettings.RETENTION_DAYS to { it.putString(PhoneSettings.RETENTION_DAYS, "7") },
            PhoneSettings.STORAGE_MB to { it.putBoolean(PhoneSettings.STORAGE_MB, true) },
            PhoneSettings.VOLUME_KILL to { it.putString(PhoneSettings.VOLUME_KILL, "false") },
            PhoneSettings.APPROVAL_SECONDS to { it.putString(PhoneSettings.APPROVAL_SECONDS, "20") },
            PhoneSettings.SCREENSHOT_PX to { it.putLong(PhoneSettings.SCREENSHOT_PX, 1080L) },
            PhoneSettings.WAKE_FOR_AGENT to { it.putInt(PhoneSettings.WAKE_FOR_AGENT, 1) },
            PhoneSettings.PRIVACY_SCREEN to { it.putString(PhoneSettings.PRIVACY_SCREEN, "true") },
            PhoneSettings.REPLAY_PX to { it.putString(PhoneSettings.REPLAY_PX, "1080") },
            PhoneSettings.CHANGE_REPORTS to { it.putString(PhoneSettings.CHANGE_REPORTS, "false") },
            PhoneSettings.DEBUG_MODE to { it.putInt(PhoneSettings.DEBUG_MODE, 1) },
            PhoneSettings.BYPASS_PERMISSIONS to { it.putString(PhoneSettings.BYPASS_PERMISSIONS, "true") },
        )
        assertEquals(
            setOf(
                PhoneSettings.RECONNECT, PhoneSettings.RETENTION_DAYS, PhoneSettings.STORAGE_MB,
                PhoneSettings.VOLUME_KILL, PhoneSettings.APPROVAL_SECONDS, PhoneSettings.SCREENSHOT_PX,
                PhoneSettings.WAKE_FOR_AGENT, PhoneSettings.PRIVACY_SCREEN, PhoneSettings.REPLAY_PX,
                PhoneSettings.CHANGE_REPORTS, PhoneSettings.DEBUG_MODE, PhoneSettings.BYPASS_PERMISSIONS,
            ),
            wrong.keys,
        )
        val d = PhoneSettings()
        for ((key, store) in wrong) {
            chosen.save(strictContext)
            val editor = strict.edit()
            store(editor)
            editor.apply()
            // The strict store does throw for this key's own typed read, so the value below is the fallback.
            val switch = key in setOf(PhoneSettings.RECONNECT, PhoneSettings.VOLUME_KILL, PhoneSettings.WAKE_FOR_AGENT,
                PhoneSettings.PRIVACY_SCREEN, PhoneSettings.CHANGE_REPORTS, PhoneSettings.DEBUG_MODE, PhoneSettings.BYPASS_PERMISSIONS)
            val thrown = runCatching { if (switch) strict.getBoolean(key, false) else strict.getInt(key, 0) }.exceptionOrNull()
            assertTrue(key, thrown is ClassCastException)
            val expected = when (key) {
                PhoneSettings.RECONNECT -> chosen.copy(reconnect = d.reconnect)
                PhoneSettings.RETENTION_DAYS -> chosen.copy(retentionDays = d.retentionDays)
                PhoneSettings.STORAGE_MB -> chosen.copy(storageMb = d.storageMb)
                PhoneSettings.VOLUME_KILL -> chosen.copy(volumeKill = d.volumeKill)
                PhoneSettings.APPROVAL_SECONDS -> chosen.copy(approvalSeconds = d.approvalSeconds)
                PhoneSettings.WAKE_FOR_AGENT -> chosen.copy(wakeForAgent = d.wakeForAgent)
                PhoneSettings.PRIVACY_SCREEN -> chosen.copy(privacyScreen = d.privacyScreen)
                PhoneSettings.REPLAY_PX -> chosen.copy(replayPx = d.replayPx)
                PhoneSettings.CHANGE_REPORTS -> chosen.copy(changeReports = d.changeReports)
                PhoneSettings.DEBUG_MODE -> chosen.copy(debugMode = d.debugMode)
                PhoneSettings.BYPASS_PERMISSIONS -> chosen.copy(bypassPermissions = false)
                else -> chosen.copy(screenshotPx = d.screenshotPx)
            }
            assertEquals(key, expected, PhoneSettings.read(strictContext))
        }
        // Every key wrong at once reads as the defaults.
        val all = strict.edit()
        wrong.values.forEach { it(all) }
        all.apply()
        assertEquals(PhoneSettings(), PhoneSettings.read(strictContext))
        strict.edit().putInt(PhoneSettings.AUTO_UNLOCK, 1).apply()
        assertFalse(PhoneSettings.autoUnlock(strictContext))
    }

    @Test fun aReportingOrUpdateSwitchOfAnotherTypeReadsAsOff() {
        // Quick task 261221-8yq: as upstream reads a malformed opt-out. Every other choice falls back to its default,
        // and for these two that would send on a guess, and for the updater install on one.
        val strict = StrictPrefs()
        val strictContext = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = strict
        }
        strict.edit().putString(PhoneSettings.USAGE_REPORTS, "true").apply()
        assertEquals(PhoneSettings(usageReports = false), PhoneSettings.read(strictContext))
        strict.edit().remove(PhoneSettings.USAGE_REPORTS).putInt(PhoneSettings.FAILURE_REPORTS, 1).apply()
        assertEquals(PhoneSettings(failureReports = false), PhoneSettings.read(strictContext))
        strict.edit().remove(PhoneSettings.FAILURE_REPORTS).putInt(PhoneSettings.AUTO_UPDATE, 1).apply()
        assertEquals(PhoneSettings(autoUpdate = false), PhoneSettings.read(strictContext))
    }

    @Test fun bypassPermissionsIsOffUntilTheOwnerTurnsItOnAndAMalformedValueIsOff() {
        // Quick task 261228-03e: read alone by every approval, so it is checked alone. Nothing but a stored true is on.
        assertEquals("bypassPermissions", PhoneSettings.BYPASS_PERMISSIONS)
        assertFalse(PhoneSettings().bypassPermissions)
        assertFalse(PhoneSettings.bypass(context))
        PhoneSettings(bypassPermissions = true).save(context)
        assertTrue(PhoneSettings.bypass(context))
        PhoneSettings().save(context)
        assertFalse(PhoneSettings.bypass(context))
        val strict = StrictPrefs()
        val strictContext = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = strict
        }
        strict.edit().putString(PhoneSettings.BYPASS_PERMISSIONS, "true").apply()
        assertFalse(PhoneSettings.bypass(strictContext))
        strict.edit().putInt(PhoneSettings.BYPASS_PERMISSIONS, 1).apply()
        assertFalse(PhoneSettings.bypass(strictContext))
    }

    @Test fun bothProtectedSessionSwitchesAreOffByDefault() {
        // Quick task 261216-j18, D-01, and 261216-tr0: wake the phone, and unlock it.
        assertFalse(PhoneSettings().wakeForAgent)
        assertFalse(PhoneSettings.autoUnlock(context))
        assertEquals("wakeForAgent", PhoneSettings.WAKE_FOR_AGENT)
        assertEquals("autoUnlock", PhoneSettings.AUTO_UNLOCK)
    }

    @Test fun thePrivacyScreenIsOffByDefaultAndCoversNothingWhileWakingIsOff() {
        // Quick task 261222-me6: a phone the agent may not wake has nothing to cover, whatever was chosen before.
        assertFalse(PhoneSettings().privacyScreen)
        assertEquals("privacyScreen", PhoneSettings.PRIVACY_SCREEN)
        assertFalse(PhoneSettings().coversApp)
        assertFalse(PhoneSettings(wakeForAgent = true).coversApp)
        assertFalse(PhoneSettings(privacyScreen = true).coversApp)
        assertTrue(PhoneSettings(wakeForAgent = true, privacyScreen = true).coversApp)
    }

    @Test fun wakingAndUnlockingAreOneChoice() {
        // Quick task 261223-30e: whichever switch the owner touches, both are stored, and nothing else is.
        PhoneSettings(reconnect = false, privacyScreen = true).save(context)
        assertTrue(PhoneSettings.saveAutoUnlock(context, true))
        assertTrue(PhoneSettings.autoUnlock(context))
        assertEquals(PhoneSettings(reconnect = false, privacyScreen = true, wakeForAgent = true), PhoneSettings.read(context))
        assertTrue(PhoneSettings.saveAutoUnlock(context, false))
        assertFalse(PhoneSettings.autoUnlock(context))
        assertEquals(PhoneSettings(reconnect = false, privacyScreen = true), PhoneSettings.read(context))
    }

    @Test fun aSaveInSettingsKeepsTheUnlockAndOneLeftOnAloneReadsOff() {
        // Phase 11, step 8: Settings never writes the unlock.
        PhoneSettings.saveAutoUnlock(context, true)
        PhoneSettings(reconnect = false, wakeForAgent = true).save(context)
        assertTrue(PhoneSettings.autoUnlock(context))
        // An earlier build could store the unlock on with waking off. FSB keeps no copy of the PIN for it (copyAllowed).
        PhoneSettings(wakeForAgent = false).save(context)
        assertFalse(PhoneSettings.autoUnlock(context))
    }

    @Test fun everyDefaultIsOneOfItsChoices() {
        val d = PhoneSettings()
        assertTrue(d.retentionDays in PhoneSettings.RETENTION_CHOICES)
        assertTrue(d.storageMb in PhoneSettings.STORAGE_CHOICES)
        assertTrue(d.approvalSeconds in PhoneSettings.APPROVAL_CHOICES)
        assertTrue(d.screenshotPx in PhoneSettings.SCREENSHOT_CHOICES)
        assertTrue(d.replayPx in PhoneSettings.REPLAY_CHOICES)
        assertEquals(listOf(7, 30, 90), PhoneSettings.RETENTION_CHOICES)
        assertEquals(listOf(128, 256, 512), PhoneSettings.STORAGE_CHOICES)
        assertEquals(listOf(10, 15, 20), PhoneSettings.APPROVAL_CHOICES)
        assertEquals(listOf(720, 1080), PhoneSettings.SCREENSHOT_CHOICES)
    }

    @Test fun everyApprovalChoiceEndsBeforeTheServerStopsWaiting() {
        // The server waits 30 s for a held phone action (mcp/src/tools/manual.ts). An ordinary action
        // approved at the last moment of any offered window still answers inside it: up to 1 s for the prompt to
        // open, the service's foreground wait, the action's own longest run and the settle wait (review A-WR-02).
        val manual = repoFile("mcp/src/tools/manual.ts").readText()
        val match = Regex("""\? 150_000 : ([0-9_]+)""").find(manual)
        val serverWaitMs = match?.groupValues?.get(1)?.replace("_", "")?.toLong()
        assertEquals("the server's default wait in tools/manual.ts", 30_000L, serverWaitMs)
        assertEquals(HeldStart.SERVER_WAIT_MS, serverWaitMs)
        val tap = """{"id":"a","type":"mcp:execute-action","payload":{"tool":"click","params":{"ref":"e4"}}}"""
        val run = ActionExecutor.longestRunMs(tap)
        assertTrue(run > 0)
        val margin = 1_000L + HeldStart.FOREGROUND_WAIT_MS + run + SettledWait.MAX_MS
        for (seconds in PhoneSettings.APPROVAL_CHOICES) {
            assertTrue("$seconds s", seconds * 1000L + margin <= serverWaitMs!!)
            // The phone's own check before it starts the action agrees.
            assertFalse("$seconds s", HeldStart.late(0L, 1_000L + seconds * 1000L, tap))
        }
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }

    /**
     * Reads as Android's SharedPreferencesImpl does, `(Integer) mMap.get(key)`: a stored value of another type throws
     * ClassCastException. MemoryPrefs casts leniently and would hide the bug.
     */
    private class StrictPrefs(private val inner: MemoryPrefs = MemoryPrefs()) : SharedPreferences by inner {
        override fun getInt(key: String?, defValue: Int): Int = (inner.all[key] as Int?) ?: defValue
        override fun getLong(key: String?, defValue: Long): Long = (inner.all[key] as Long?) ?: defValue
        override fun getBoolean(key: String?, defValue: Boolean): Boolean = (inner.all[key] as Boolean?) ?: defValue
        override fun getString(key: String?, defValue: String?): String? = (inner.all[key] as String?) ?: defValue
    }
}
