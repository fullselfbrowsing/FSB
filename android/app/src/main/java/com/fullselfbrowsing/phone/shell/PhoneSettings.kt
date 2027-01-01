package com.fullselfbrowsing.phone.shell

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.fullselfbrowsing.phone.BuildConfig

/**
 * The choices the phone makes for the agent, set in the control panel's Settings tab. They are plain choices,
 * kept in their own `phone-settings` prefs file beside the unchanged `phone-appearance` one, and saved through the
 * same draft and Save bar. The file names this phone's own choices, so it is excluded from cloud backup and from
 * phone-to-phone transfer: a new phone starts from the defaults.
 *
 * A stored value outside the offered choices, a value of another type, or a missing key, reads as the default. The two
 * reporting switches and [autoUpdate] differ in one way: a value of another type reads as off, so nothing is sent, and
 * nothing installed, on a guess.
 */
internal data class PhoneSettings(
    /** After a drop, dial the binding again with backoff. The first connect when the service starts always happens. */
    val reconnect: Boolean = true,
    /** How long a session recording is kept. 30 days is [com.fullselfbrowsing.phone.record.RecordingStore.MAX_AGE_MS]. */
    val retentionDays: Int = 30,
    /** The size every recording together may take. 256 MB is the store's MAX_TOTAL_BYTES. */
    val storageMb: Int = 256,
    /** Volume down three times stops the agent. Off, the service holds no media session. */
    val volumeKill: Boolean = true,
    /** How long an approval prompt waits for the owner. Never longer than the server waits for a held action. */
    val approvalSeconds: Int = 20,
    /** The short edge of the agent's screenshot, in pixels. A smaller screen is never scaled up. */
    val screenshotPx: Int = 720,
    /**
     * Allow agent to wake phone, as stored: a call that needs the screen wakes an asleep or locked phone into a protected
     * session instead of being refused (quick task 261216-j18). Whether FSB does it is
     * [com.fullselfbrowsing.phone.session.WakeReady]'s to say, since it wakes only a phone it can unlock.
     */
    val wakeForAgent: Boolean = false,
    /**
     * Privacy screen: a cover hides the app while the agent works on a phone FSB woke (quick task 261222-me6). It does
     * nothing while [wakeForAgent] is off; [coversApp] is what the session asks.
     */
    val privacyScreen: Boolean = false,
    /** Send anonymous usage data (quick task 261221-8yq). On until the owner turns it off, as in FSB's extension. A test build sends none. */
    val usageReports: Boolean = !BuildConfig.VOICE_TEST,
    /** Share failure diagnostics. Nothing is shared while [usageReports] is off, whatever this says. */
    val failureReports: Boolean = true,
    /** How wide a session recording's pictures are, in pixels. */
    val replayPx: Int = 720,
    /** Every action's result carries `change_report`, what the action changed on the screen. */
    val changeReports: Boolean = true,
    /** Debug mode: the phone keeps [com.fullselfbrowsing.phone.record.DebugLog]. */
    val debugMode: Boolean = false,
    /** FSB brings and installs its own new versions (quick task 261223-uld). A build that takes no release ignores it. */
    val autoUpdate: Boolean = true,
    /**
     * Bypass permissions (quick task 261228-03e): the agent acts without the owner's approval, and an app set to Ask works
     * as one set to Auto. Off still keeps the agent out, and so does every refusal that comes before an approval, such as
     * a lock or a pause. Only the owner turns it on, on the Agent and safety page.
     */
    val bypassPermissions: Boolean = false,
) {
    /** [retentionDays] in milliseconds. */
    val retentionMs: Long get() = retentionDays * DAY_MS

    /** [storageMb] in bytes, a MB here being 1024 x 1024 bytes as in the store's limits. */
    val storageBytes: Long get() = storageMb * 1024L * 1024L

    /** [approvalSeconds] in milliseconds. */
    val approvalMs: Long get() = approvalSeconds * 1000L

    /** Whether a protected session goes behind the privacy screen. Asked by one under way, so waking is on. */
    val coversApp: Boolean get() = wakeForAgent && privacyScreen

    fun save(context: Context) {
        prefs(context).edit()
            .putBoolean(RECONNECT, reconnect)
            .putInt(RETENTION_DAYS, retentionDays)
            .putInt(STORAGE_MB, storageMb)
            .putBoolean(VOLUME_KILL, volumeKill)
            .putInt(APPROVAL_SECONDS, approvalSeconds)
            .putInt(SCREENSHOT_PX, screenshotPx)
            .putBoolean(WAKE_FOR_AGENT, wakeForAgent)
            .putBoolean(PRIVACY_SCREEN, privacyScreen)
            .putBoolean(USAGE_REPORTS, usageReports)
            .putBoolean(FAILURE_REPORTS, failureReports)
            .putInt(REPLAY_PX, replayPx)
            .putBoolean(CHANGE_REPORTS, changeReports)
            .putBoolean(DEBUG_MODE, debugMode)
            .putBoolean(AUTO_UPDATE, autoUpdate)
            .putBoolean(BYPASS_PERMISSIONS, bypassPermissions)
            .apply()
    }

    companion object {
        const val PREFS = "phone-settings"
        const val RECONNECT = "reconnect"
        const val RETENTION_DAYS = "retentionDays"
        const val STORAGE_MB = "storageMb"
        const val VOLUME_KILL = "volumeKill"
        const val APPROVAL_SECONDS = "approvalSeconds"
        const val SCREENSHOT_PX = "screenshotPx"
        const val WAKE_FOR_AGENT = "wakeForAgent"
        const val PRIVACY_SCREEN = "privacyScreen"
        const val AUTO_UNLOCK = "autoUnlock"
        const val USAGE_REPORTS = "usageReports"
        const val FAILURE_REPORTS = "failureReports"
        const val REPLAY_PX = "replayPx"
        const val CHANGE_REPORTS = "changeReports"
        const val DEBUG_MODE = "debugMode"
        const val AUTO_UPDATE = "autoUpdate"
        const val BYPASS_PERMISSIONS = "bypassPermissions"

        val RETENTION_CHOICES = listOf(7, 30, 90)
        val STORAGE_CHOICES = listOf(128, 256, 512)
        val APPROVAL_CHOICES = listOf(10, 15, 20)
        val SCREENSHOT_CHOICES = listOf(720, 1080)
        val REPLAY_CHOICES = listOf(720, 1080)

        private const val DAY_MS = 24L * 60 * 60 * 1000

        fun prefs(context: Context): SharedPreferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

        /**
         * The stored choices. A value outside its choices, a hand edit or an older build's, reads as the default, and
         * so does a value stored as another type: Android's prefs throw ClassCastException for one, and the service
         * reads these on its start path and in the socket's close callback (review A-WR-03).
         */
        fun read(context: Context): PhoneSettings = with(prefs(context)) {
            val d = PhoneSettings()
            PhoneSettings(
                reconnect = orDefault(d.reconnect) { getBoolean(RECONNECT, d.reconnect) },
                retentionDays = orDefault(d.retentionDays) { getInt(RETENTION_DAYS, d.retentionDays) }
                    .takeIf { it in RETENTION_CHOICES } ?: d.retentionDays,
                storageMb = orDefault(d.storageMb) { getInt(STORAGE_MB, d.storageMb) }
                    .takeIf { it in STORAGE_CHOICES } ?: d.storageMb,
                volumeKill = orDefault(d.volumeKill) { getBoolean(VOLUME_KILL, d.volumeKill) },
                approvalSeconds = orDefault(d.approvalSeconds) { getInt(APPROVAL_SECONDS, d.approvalSeconds) }
                    .takeIf { it in APPROVAL_CHOICES } ?: d.approvalSeconds,
                screenshotPx = orDefault(d.screenshotPx) { getInt(SCREENSHOT_PX, d.screenshotPx) }
                    .takeIf { it in SCREENSHOT_CHOICES } ?: d.screenshotPx,
                wakeForAgent = orDefault(d.wakeForAgent) { getBoolean(WAKE_FOR_AGENT, d.wakeForAgent) },
                privacyScreen = orDefault(d.privacyScreen) { getBoolean(PRIVACY_SCREEN, d.privacyScreen) },
                usageReports = orDefault(false) { getBoolean(USAGE_REPORTS, d.usageReports) },
                failureReports = orDefault(false) { getBoolean(FAILURE_REPORTS, d.failureReports) },
                replayPx = orDefault(d.replayPx) { getInt(REPLAY_PX, d.replayPx) }
                    .takeIf { it in REPLAY_CHOICES } ?: d.replayPx,
                changeReports = orDefault(d.changeReports) { getBoolean(CHANGE_REPORTS, d.changeReports) },
                debugMode = orDefault(d.debugMode) { getBoolean(DEBUG_MODE, d.debugMode) },
                autoUpdate = orDefault(false) { getBoolean(AUTO_UPDATE, d.autoUpdate) },
                bypassPermissions = orDefault(d.bypassPermissions) { getBoolean(BYPASS_PERMISSIONS, d.bypassPermissions) },
            )
        }

        /** [bypassPermissions] alone: every approval and every app set to Ask reads it at the moment it would stop the agent. */
        fun bypass(context: Context): Boolean = orDefault(false) { prefs(context).getBoolean(BYPASS_PERMISSIONS, false) }

        /**
         * Let the agent unlock this phone: FSB enters the phone's own PIN on the lock screen when it wakes a
         * securely-locked phone (quick task 261216-tr0). Off until the owner turns it on, and off whenever
         * [PhoneSettings.wakeForAgent] is: the two are one choice (quick task 261223-30e), so one left on alone by an
         * earlier build reads as off. It is kept beside these choices and out of [save], so a Settings write can never put
         * an older value back.
         */
        fun autoUnlock(context: Context): Boolean =
            orDefault(false) { prefs(context).getBoolean(AUTO_UNLOCK, false) } &&
                orDefault(false) { prefs(context).getBoolean(WAKE_FOR_AGENT, false) }

        /**
         * Stores [autoUnlock] and Allow agent to wake phone together, in one commit, before it returns; false when it
         * could not be. Under [SettingsWrites.lock], so a Settings write under way cannot put the old waking back.
         */
        fun saveAutoUnlock(context: Context, on: Boolean): Boolean = synchronized(SettingsWrites.lock) {
            prefs(context).edit().putBoolean(AUTO_UNLOCK, on).putBoolean(WAKE_FOR_AGENT, on).commit()
        }

        /** One typed read, or [fallback] when it throws, as a value of another type makes it. */
        private inline fun <T> orDefault(fallback: T, read: () -> T): T =
            try {
                read()
            } catch (_: RuntimeException) {
                fallback
            }
    }
}

@Composable
internal fun phoneSettings(): PhoneSettings {
    val context = LocalContext.current
    var value by remember { mutableStateOf(PhoneSettings.read(context)) }
    DisposableEffect(context) {
        val prefs = PhoneSettings.prefs(context)
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> value = PhoneSettings.read(context) }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return value
}
