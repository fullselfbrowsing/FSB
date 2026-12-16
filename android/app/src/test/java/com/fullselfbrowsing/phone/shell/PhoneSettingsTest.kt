package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.act.SettledWait
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertEquals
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
        )
        chosen.save(context)
        assertEquals(chosen, PhoneSettings.read(context))
        assertEquals(
            setOf(
                PhoneSettings.RECONNECT, PhoneSettings.RETENTION_DAYS, PhoneSettings.STORAGE_MB,
                PhoneSettings.VOLUME_KILL, PhoneSettings.APPROVAL_SECONDS, PhoneSettings.SCREENSHOT_PX,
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
            .putBoolean(PhoneSettings.RECONNECT, false)
            .apply()
        assertEquals(PhoneSettings(reconnect = false), PhoneSettings.read(context))
    }

    @Test fun everyDefaultIsOneOfItsChoices() {
        val d = PhoneSettings()
        assertTrue(d.retentionDays in PhoneSettings.RETENTION_CHOICES)
        assertTrue(d.storageMb in PhoneSettings.STORAGE_CHOICES)
        assertTrue(d.approvalSeconds in PhoneSettings.APPROVAL_CHOICES)
        assertTrue(d.screenshotPx in PhoneSettings.SCREENSHOT_CHOICES)
        assertEquals(listOf(7, 30, 90), PhoneSettings.RETENTION_CHOICES)
        assertEquals(listOf(128, 256, 512), PhoneSettings.STORAGE_CHOICES)
        assertEquals(listOf(10, 15, 20), PhoneSettings.APPROVAL_CHOICES)
        assertEquals(listOf(720, 1080), PhoneSettings.SCREENSHOT_CHOICES)
    }

    @Test fun everyApprovalChoiceEndsBeforeTheServerStopsWaiting() {
        // The server waits 30 s for a held phone action (vendor/fsb/mcp/src/tools/manual.ts). After the owner
        // approves, the action still needs up to 1 s for the prompt to open, 1.5 s of foreground wait and the
        // settle wait, all inside that 30 s.
        val manual = repoFile("vendor/fsb/mcp/src/tools/manual.ts").readText()
        val match = Regex("""\? 150_000 : ([0-9_]+)""").find(manual)
        val serverWaitMs = match?.groupValues?.get(1)?.replace("_", "")?.toLong()
        assertEquals("the server's default wait in tools/manual.ts", 30_000L, serverWaitMs)
        val margin = 1_000L + 1_500L + SettledWait.MAX_MS
        assertEquals(5_500L, margin)
        for (seconds in PhoneSettings.APPROVAL_CHOICES) {
            assertTrue("$seconds s", seconds * 1000L + margin <= serverWaitMs!!)
        }
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
