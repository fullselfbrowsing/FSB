package com.fullselfbrowsing.phone.shell

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.AgentNotifier
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.update.Updates
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/*
 * The Settings tab is a home and its pages (D-14, D-29). This file draws the home; SettingsHost routes the pages, and
 * each page lives in its own file. Every choice is written as it is tapped, through SettingsWrites, and the pages read
 * the stores back through their listeners, so there is no Save bar and no draft (D-28).
 *
 * It also keeps the helpers other screens share: savedPriceAs (Agent and safety, Price as), and agentNotificationShows,
 * notificationsTapped, openPage and openLink, which the onboarding uses too, so their names and signatures stay (D-01).
 */

/**
 * Whether the stored "Price as" model has been read, and the model, or null for each agent's default. The file also
 * holds every usage bucket, so it is opened and read off the main thread, as the meter's own install is; a meter
 * already installed holds the value, and gives it at once. The meter writes the same file on every agent call, so
 * the listener takes only this key, and a clear, which reports no key (Pitfall 5).
 */
@Composable
internal fun savedPriceAs(): Pair<Boolean, String?> {
    val context = LocalContext.current
    var read by remember { mutableStateOf(UsageMeter.current?.let { true to it.priceAs() } ?: (false to null)) }
    val prefs by produceState<SharedPreferences?>(null, context) {
        value = withContext(Dispatchers.IO) {
            context.getSharedPreferences(UsageMeter.PREFS, Context.MODE_PRIVATE).also { storedPriceAs(it) }
        }
    }
    DisposableEffect(prefs) {
        val file = prefs ?: return@DisposableEffect onDispose { }
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { changed, key ->
            if (key == UsageMeter.PRICE_AS || key == null) read = true to storedPriceAs(changed)
        }
        file.registerOnSharedPreferenceChangeListener(listener)
        // The file finished loading on IO above, so this does not wait on it. It also takes in a change made between
        // that read and the listener.
        read = true to storedPriceAs(file)
        onDispose { file.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return read
}

/** Trimmed, with a blank value read as none, as the meter reads it. */
private fun storedPriceAs(prefs: SharedPreferences): String? =
    prefs.getString(UsageMeter.PRICE_AS, null)?.trim()?.takeIf { it.isNotEmpty() }

/**
 * The Settings home (`Settings.html`; D-12, D-13, D-14): the header with the wordmark and [status], the connection
 * card, then two cards of rows, then the version line.
 *
 * - **The card** shows [card] with the stored [dial], once [dialRead] says the host has read it, the latest [roundTrip]
 *   and its [answers]. A tap opens Nearby terminal; Reconnect does what Overview's does, and Pair is the panel's [scan],
 *   as Overview's Pair is (D-13).
 * - **Card one:** Appearance, Language, Agent and safety, Session replay, then Notifications. The switch is on only
 *   while the agent notification can show; a tap asks for the permission or opens the system page, and the switch
 *   then shows what the system has. It does not flip on its own.
 * - **Card two:** Privacy and data, Updates in a copy that updates itself, with a newer version's number, Help, Legal,
 *   Developer, which reads "On" while debug mode is on.
 *
 * Each row calls [open] with its page; the host pushes it. Nothing here is saved: the home only opens pages.
 */
@Composable
internal fun SettingsTab(status: String, scroll: ScrollState, card: CardState, dial: String?, dialRead: Boolean,
    roundTrip: Long?, answers: List<Answer>, open: (SettingsRoute) -> Unit, scan: () -> Unit) {
    val context = LocalContext.current
    val activity = LocalActivity.current as? ConsentActivity
    // Whether the agent notification, and its Kill, can show. The Notifications switch follows it.
    val shows = agentNotificationShows()
    val debug = phoneSettings().debugMode
    // Only a copy signed with the release key can take a release (quick task 261223-uld).
    val updates by Updates.offered.collectAsState()
    val update by Updates.status.collectAsState()
    val iconStart = SettingsSizes.DIVIDER_ICON_START

    SettingsPage(status, null, null, scroll) {
        ConnectionCard(card, dial, dialRead, roundTrip, answers, open = { open(SettingsRoute.Terminal) },
            reconnect = { PhoneAccessibilityService.active?.reconnectNow() }, pair = scan)
        SettingsSection {
            SettingsCard {
                SettingsRow(SettingsCopy.APPEARANCE, icon = R.drawable.ic_st_palette, onClick = { open(SettingsRoute.Appearance) })
                CardDivider(iconStart)
                SettingsRow(SettingsCopy.LANGUAGE, icon = R.drawable.ic_st_globe, onClick = { open(SettingsRoute.Language) })
                CardDivider(iconStart)
                SettingsRow(SettingsCopy.AGENT, icon = R.drawable.ic_st_terminal, iconSize = DpSize(20.3.dp, 18.dp),
                    onClick = { open(SettingsRoute.Agent) })
                CardDivider(iconStart)
                SettingsRow(SettingsCopy.SESSIONS, icon = R.drawable.ic_st_circle_play, onClick = { open(SettingsRoute.Replay) })
                CardDivider(iconStart)
                SwitchRow(SettingsCopy.NOTIFICATIONS, shows == true, R.drawable.ic_ob_bell, DpSize(15.8.dp, 18.dp)) { notificationsTapped(context, activity) }
            }
        }
        SettingsSection {
            SettingsCard {
                SettingsRow(SettingsCopy.PRIVACY_DATA, icon = R.drawable.ic_st_user_shield, iconSize = DpSize(22.5.dp, 18.dp),
                    onClick = { open(SettingsRoute.Privacy) })
                CardDivider(iconStart)
                if (updates) {
                    // A newer version shows its number, as Developer shows "On".
                    val newer = update.release?.version
                    SettingsRow(UpdatesCopy.TITLE, icon = R.drawable.ic_download, iconSize = DpSize(22.dp, 22.dp),
                        stateText = newer?.let(UpdatesCopy::available), onClick = { open(SettingsRoute.Updates) }) {
                        if (newer != null) RowBadge(newer)
                    }
                    CardDivider(iconStart)
                }
                SettingsRow(HelpCopy.TITLE, icon = R.drawable.ic_help, onClick = { open(SettingsRoute.Help) })
                CardDivider(iconStart)
                SettingsRow(SettingsCopy.LEGAL_TITLE, icon = R.drawable.ic_scale, iconSize = DpSize(22.5.dp, 18.dp),
                    onClick = { open(SettingsRoute.Legal) })
                CardDivider(iconStart)
                SettingsRow(SettingsCopy.DEVELOPER, icon = R.drawable.ic_st_screwdriver_wrench,
                    stateText = if (debug) SettingsCopy.ON else null, onClick = { open(SettingsRoute.Developer) }) {
                    if (debug) OnBadge()
                }
            }
        }
        VersionLine(Modifier.align(Alignment.CenterHorizontally))
    }
}

/**
 * Whether the agent notification can show, and with it its Kill action: FSB may post notifications, which on
 * Android 13 and later also needs the permission, and the Agent channel is not blocked. A channel not made yet is
 * made at the default importance when FSB starts, so it does not count as blocked.
 */
internal fun agentNotificationAllowed(notificationsEnabled: Boolean, channelImportance: Int?): Boolean =
    notificationsEnabled && channelImportance != NotificationManager.IMPORTANCE_NONE

/**
 * [agentNotificationAllowed] as the system has it, read off the main thread when the tab opens and again whenever
 * the app comes back. Null until the first read. The onboarding's Access step reads it too (UD-19).
 */
@Composable
internal fun agentNotificationShows(): Boolean? {
    val context = LocalContext.current
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    val shows by produceState<Boolean?>(null, resumes) {
        value = withContext(Dispatchers.IO) {
            val manager = context.getSystemService(NotificationManager::class.java)
            agentNotificationAllowed(manager.areNotificationsEnabled(),
                manager.getNotificationChannel(AgentNotifier.CHANNEL)?.importance)
        }
    }
    return shows
}


/**
 * A tap on a Notifications switch, the Settings tab's or the onboarding's Access step's (R-6): on Android 13 and later,
 * if the permission was never asked, it asks under the open-ask exemption; otherwise it opens the app's notification
 * settings, where the Agent channel is too.
 */
internal fun notificationsTapped(context: Context, activity: ConsentActivity?) {
    val granted = context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    val askedBefore = context.getSharedPreferences(NotificationAsk.PREFS, Context.MODE_PRIVATE)
        .getBoolean(NotificationAsk.ASKED_KEY, false)
    if (activity != null && NotificationAsk.askFromSettings(Build.VERSION.SDK_INT, granted, askedBefore)) {
        activity.askForNotificationsFromSettings()
    } else {
        openPage(context, Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
    }
}

/**
 * Opens one of Android's settings pages, or a web page in the browser. A build without that page says so in a toast,
 * rather than throwing out of the click and taking the app's process, and the accessibility service in it, down
 * (review B-IN-05).
 */
internal fun openPage(context: Context, intent: Intent, missing: String = SettingsCopy.NO_SETTINGS_PAGE) {
    runCatching { context.startActivity(intent) }.onFailure {
        Toast.makeText(context.applicationContext, missing, Toast.LENGTH_SHORT).show()
    }
}

/** [url], one of [HelpLinks], in the browser. */
internal fun openLink(context: Context, url: String) =
    openPage(context, Intent(Intent.ACTION_VIEW, Uri.parse(url)), SettingsCopy.NO_BROWSER)
