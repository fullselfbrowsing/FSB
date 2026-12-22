package com.fullselfbrowsing.phone.shell

import android.Manifest
import android.app.NotificationManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.indicator.AgentNotifier
import com.fullselfbrowsing.phone.record.DebugLog
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.telemetry.InstallIdentity
import com.fullselfbrowsing.phone.telemetry.TelemetryGate
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.ZoneId

/**
 * Every choice the Settings tab offers, as one draft for the control panel's Save bar: the appearance, the phone's
 * own settings, the "Price as" model, and the language's tag. Data class equality drives the bar, so a draft equal to what is stored
 * shows no bar.
 *
 * [priceAsRead] is false until the stored "Price as" has been read off the main thread. Until then the draft does
 * not know it, so Save leaves it as it is stored and the Price as row waits (review B-WR-02).
 */
internal data class SettingsDraft(val look: PhoneAppearance, val phone: PhoneSettings, val priceAs: String?,
    val priceAsRead: Boolean = true, val language: String = Languages.PHONE) {
    /**
     * The language is not saved here: [Languages.choose] makes the screen again, so the panel calls it last.
     *
     * Each store fires its listeners only for values that changed, so saving the same values is quiet.
     *
     * A flipped reporting switch clears what was counted before it here, and Debug mode turned off deletes its log, as
     * the service's listener does, because the service may be off (quick task 261221-8yq).
     */
    fun save(context: Context) {
        look.save(context)
        phone.save(context)
        runCatching { TelemetryGate.of(context).check() }
        runCatching { DebugLog.of(context).follow(phone.debugMode) }
        if (priceAsRead) UsageMeter.savePriceAs(context, priceAs)
    }
}

/** What is stored now, re-read whenever a store changes or a language is chosen, so the panel's draft follows a save. */
@Composable
internal fun savedSettings(): SettingsDraft {
    val look = appearance()
    val phone = phoneSettings()
    val (priceAsRead, priceAs) = savedPriceAs()
    val context = LocalContext.current
    val choices by Languages.choices.collectAsState()
    val language = remember(LocalConfiguration.current, choices) { Languages.chosen(context) }
    return remember(look, phone, priceAs, priceAsRead, language) { SettingsDraft(look, phone, priceAs, priceAsRead, language) }
}

/**
 * Whether the stored "Price as" model has been read, and the model, or null for each agent's default. The file also
 * holds every usage bucket, so it is opened and read off the main thread, as the meter's own install is; a meter
 * already installed holds the value, and gives it at once. The meter writes the same file on every agent call, so
 * the listener takes only this key, and a clear, which reports no key (Pitfall 5).
 */
@Composable
private fun savedPriceAs(): Pair<Boolean, String?> {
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
 * The control panel's Settings tab, in seven groups: Appearance, Connection, Session replay, Agent and safety,
 * Privacy and developer, App and data, and Help and legal, with the version line last. Every choice goes through
 * [change], so the panel's Save bar saves it. The four actions, Unpair, Delete all recordings, Reset usage metrics and
 * Clear app memory, ask once, run at once and say what came of them. [help] opens the Help screen.
 *
 * [binding] is the panel's stored expiry and whether a secret exists, and [now] is the panel's one clock.
 */
@Composable
internal fun SettingsTab(draft: SettingsDraft, binding: Pair<Long?, Boolean>?, now: Long, help: () -> Unit,
    change: (SettingsDraft) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    // The application's context, so an outcome shown after the tab or the activity has gone still shows.
    fun toast(text: String) = Toast.makeText(context.applicationContext, text, Toast.LENGTH_SHORT).show()
    fun setPhone(update: PhoneSettings) = change(draft.copy(phone = update))
    fun setLook(update: PhoneAppearance) = change(draft.copy(look = update))
    // The dial and the device id, read again on every pairing and every Unpair. Nothing else of the binding is read.
    val bindingVersion by HandsetState.bindingVersion.collectAsState()
    val stored by produceState<Pair<String?, String?>?>(null, bindingVersion, binding) {
        value = withContext(Dispatchers.IO) { TokenStore(context.filesDir).let { it.readDial() to it.readDeviceId() } }
    }
    // Whether the agent notification, and its Kill, can show. The volume hint and the Notifications switch follow it.
    val notificationShows = agentNotificationShows()

    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Group(SettingsCopy.APPEARANCE) {
            Text(SettingsCopy.THEME)
            Choice(listOf("System", "Dark", "Light"), draft.look.theme, name = ShellCopy::theme) { setLook(draft.look.copy(theme = it)) }
            LanguageRow(draft.language) { change(draft.copy(language = it)) }
            Spacer(Modifier.height(8.dp))
            PillPositionPicker(draft.look.pillPosition) { setLook(draft.look.copy(pillPosition = it)) }
            Toggle(SettingsCopy.HIGHLIGHTS, draft.look.highlights) { setLook(draft.look.copy(highlights = it)) }
            Toggle(SettingsCopy.RIPPLES, draft.look.ripples) { setLook(draft.look.copy(ripples = it)) }
        }

        Group(SettingsCopy.CONNECTION) {
            val paired = binding?.second == true
            val name = stored?.let { SettingsCopy.terminalName(it.second) }
            // What Unpair will do: with FSB off in Accessibility there is no connection to close (review B-WR-03).
            val serviceOn = PhoneAccessibilityService.activeState.collectAsState().value != null
            val bound by HandsetState.bound.collectAsState()
            if (paired) {
                stored?.let { (dial, id) ->
                    ConnectionRow(SettingsCopy.LISTED_AS, SettingsCopy.terminalName(id), monospace = true)
                    ConnectionRow(SettingsCopy.PAIRED_OVER, SettingsCopy.transport(dial), monospace = false)
                    ConnectionRow(SettingsCopy.ADDRESS, SettingsCopy.address(dial), monospace = true)
                    ConnectionRow(SettingsCopy.BINDING_EXPIRES,
                        SettingsCopy.bindingExpires(binding?.first, true, now, ZoneId.systemDefault()), monospace = false)
                }
            } else if (binding != null) {
                Text(SettingsCopy.NO_PAIRING, color = colors.onSurfaceVariant)
            }
            Toggle(SettingsCopy.RECONNECT, draft.phone.reconnect) { setPhone(draft.phone.copy(reconnect = it)) }
            Hint(SettingsCopy.RECONNECT_HINT)
            // Offered once the binding's record is read, so the confirm always names the terminal's forget command.
            if (paired && name != null) {
                DangerAction(SettingsCopy.UNPAIR, SettingsCopy.UNPAIR_TITLE, SettingsCopy.unpairBody(name, serviceOn, bound),
                    SettingsCopy.UNPAIR_CONFIRM) {
                    // On the main thread. The panel then returns to Overview through HandsetState.unpairs (D-02).
                    SettingsActions.unpair(context)
                    toast(SettingsCopy.UNPAIRED)
                }
            }
        }

        Group(SettingsCopy.SESSIONS) {
            Toggle(SettingsCopy.RECORD, draft.look.recording) { setLook(draft.look.copy(recording = it)) }
            Pick(SettingsCopy.DETAIL, SettingsCopy.DETAIL_HINT, PhoneSettings.REPLAY_CHOICES, draft.phone.replayPx,
                SettingsCopy::detailLabel) { setPhone(draft.phone.copy(replayPx = it)) }
            Pick(SettingsCopy.KEEP, SettingsCopy.KEEP_HINT, PhoneSettings.RETENTION_CHOICES, draft.phone.retentionDays,
                SettingsCopy::retentionLabel) { setPhone(draft.phone.copy(retentionDays = it)) }
            Pick(SettingsCopy.STORAGE, SettingsCopy.STORAGE_HINT, PhoneSettings.STORAGE_CHOICES, draft.phone.storageMb,
                SettingsCopy::storageLabel) { setPhone(draft.phone.copy(storageMb = it)) }
            DangerAction(SettingsCopy.DELETE_ALL, SettingsCopy.DELETE_ALL_TITLE, SettingsCopy.DELETE_ALL_BODY,
                SettingsCopy.DELETE_ALL_CONFIRM) {
                // Not cancelled when the tab leaves the screen, so the outcome is always shown (review B-IN-01).
                scope.launch {
                    withContext(NonCancellable) {
                        val removed = withContext(Dispatchers.IO) { SettingsActions.deleteAllRecordings(context) }
                        toast(SettingsCopy.deletedRecordings(removed))
                    }
                }
            }
        }

        Group(SettingsCopy.AGENT) {
            Toggle(SettingsCopy.VOLUME, draft.phone.volumeKill) { setPhone(draft.phone.copy(volumeKill = it)) }
            // With the chord off and no notification, Kill on Overview is the only kill left: said in warning.
            Hint(SettingsCopy.volumeHint(notificationShows), warn = !draft.phone.volumeKill && notificationShows == false)
            Pick(SettingsCopy.APPROVAL, SettingsCopy.APPROVAL_HINT, PhoneSettings.APPROVAL_CHOICES,
                draft.phone.approvalSeconds, SettingsCopy::approvalLabel) { setPhone(draft.phone.copy(approvalSeconds = it)) }
            Toggle(SettingsCopy.WAKE, draft.phone.wakeForAgent) { setPhone(draft.phone.copy(wakeForAgent = it)) }
            Hint(SettingsCopy.WAKE_HINT)
            Toggle(SettingsCopy.CHANGES, draft.phone.changeReports) { setPhone(draft.phone.copy(changeReports = it)) }
            Hint(SettingsCopy.CHANGES_HINT)
            Pick(SettingsCopy.SCREENSHOT, SettingsCopy.SCREENSHOT_HINT, PhoneSettings.SCREENSHOT_CHOICES,
                draft.phone.screenshotPx, SettingsCopy::detailLabel) { setPhone(draft.phone.copy(screenshotPx = it)) }
            PriceAsRow(draft.priceAs, draft.priceAsRead) { change(draft.copy(priceAs = it)) }
        }

        Group(SettingsCopy.PRIVACY) {
            val usage = draft.phone.usageReports
            Toggle(SettingsCopy.USAGE_REPORTS, usage) { setPhone(draft.phone.copy(usageReports = it)) }
            Hint(SettingsCopy.USAGE_REPORTS_HINT)
            // Off with usage, and back as it was when usage is turned on again: the owner's own choice is kept.
            Toggle(SettingsCopy.FAILURE_REPORTS, usage && draft.phone.failureReports, enabled = usage) {
                setPhone(draft.phone.copy(failureReports = it))
            }
            Hint(if (usage) SettingsCopy.FAILURE_REPORTS_HINT else SettingsCopy.FAILURE_REPORTS_OFF)
            InstallIdRow()
            Toggle(SettingsCopy.DEBUG, draft.phone.debugMode) { setPhone(draft.phone.copy(debugMode = it)) }
            Hint(if (draft.phone.debugMode) SettingsCopy.DEBUG_HINT_ON else SettingsCopy.DEBUG_HINT)
            // The log exists once the switch is saved.
            if (draft.phone.debugMode && phoneSettings().debugMode) ExportLogs()
        }

        Group(SettingsCopy.DATA) {
            NotificationsRow(notificationShows)
            Secondary(SettingsCopy.ACCESSIBILITY) {
                openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            DangerAction(SettingsCopy.RESET_USAGE, SettingsCopy.RESET_TITLE, SettingsCopy.RESET_BODY,
                SettingsCopy.RESET_CONFIRM) {
                scope.launch {
                    withContext(NonCancellable) {
                        withContext(Dispatchers.IO) { SettingsActions.resetUsage(context) }
                        toast(SettingsCopy.USAGE_RESET)
                    }
                }
            }
            DangerAction(SettingsCopy.CLEAR_MEMORY, SettingsCopy.CLEAR_MEMORY_TITLE, SettingsCopy.CLEAR_MEMORY_BODY,
                SettingsCopy.CLEAR_MEMORY_CONFIRM) {
                scope.launch {
                    withContext(NonCancellable) {
                        withContext(Dispatchers.IO) { SettingsActions.clearAppMemory(context) }
                        toast(SettingsCopy.MEMORY_CLEARED)
                    }
                }
            }
        }

        Group(SettingsCopy.HELP) {
            Column {
                LinkRow(R.drawable.ic_help, HelpCopy.TITLE, SettingsCopy.HELP_CAPTION, onClick = help)
                LinkRow(R.drawable.ic_scale, SettingsCopy.LEGAL, SettingsCopy.LEGAL_CAPTION, outside = true) {
                    openLink(context, HelpLinks.LEGAL)
                }
                LinkRow(R.drawable.ic_shield_half, HelpCopy.PRIVACY, HelpCopy.PRIVACY_CAPTION, outside = true) {
                    openLink(context, HelpLinks.PRIVACY)
                }
                LicencesRow()
            }
            VersionLine(Modifier.align(Alignment.CenterHorizontally).padding(top = 4.dp))
        }
    }
}

/** Debug mode's log, saved as a text file wherever the owner picks. */
@Composable
private fun ExportLogs() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val export = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null) scope.launch {
            withContext(NonCancellable) {
                val ok = withContext(Dispatchers.IO) {
                    runCatching {
                        checkNotNull(context.contentResolver.openOutputStream(uri, "wt")).use(DebugLog.of(context)::export)
                    }.getOrDefault(false)
                }
                Toast.makeText(context.applicationContext,
                    if (ok) SettingsCopy.LOGS_EXPORTED else SettingsCopy.LOGS_EXPORT_FAILED, Toast.LENGTH_SHORT).show()
            }
        }
    }
    Secondary(SettingsCopy.EXPORT_LOGS) {
        // A phone without a file picker says so, rather than taking the app down.
        runCatching { export.launch(DebugLog.fileName(System.currentTimeMillis())) }.onFailure {
            Toast.makeText(context.applicationContext, SettingsCopy.LOGS_EXPORT_FAILED, Toast.LENGTH_SHORT).show()
        }
    }
}

/**
 * The random id the usage reports carry, which FSB's erasure steps ask for, so it shows with reporting off too. It is
 * only read here: with nothing reported yet there is none, and no row. A tap copies it, which Android 13 and later
 * show themselves.
 */
@Composable
private fun InstallIdRow() {
    val context = LocalContext.current
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    val stored by produceState<String?>(null, resumes) {
        value = withContext(Dispatchers.IO) { InstallIdentity(TelemetryGate.storeOf(context)).stored() }
    }
    val id = stored ?: return
    Column(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) {
        context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(SettingsCopy.INSTALL_ID, id))
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            Toast.makeText(context.applicationContext, SettingsCopy.INSTALL_ID_COPIED, Toast.LENGTH_SHORT).show()
        }
    }, verticalArrangement = Arrangement.Center) {
        Text(SettingsCopy.INSTALL_ID)
        Text(id, fontFamily = mono, fontSize = 12.sp, color = colors.onSurfaceVariant, style = valueStyle())
    }
    Hint(SettingsCopy.INSTALL_ID_HINT)
}

/** One group: a panel with its title. */
@Composable
private fun Group(title: String, content: @Composable ColumnScope.() -> Unit) {
    Panel {
        Text(title, fontWeight = FontWeight.SemiBold)
        content()
    }
}

@Composable
internal fun Hint(text: String, warn: Boolean = false) {
    Text(text, fontSize = 12.sp, lineHeight = 16.sp, color = if (warn) warningHue() else colors.onSurfaceVariant)
}

/** A Connection fact: the label on the left, the value on the right, in monospace for a name or an address. */
@Composable
private fun ConnectionRow(label: String, value: String, monospace: Boolean) {
    Ends(start = { Text(label, color = colors.onSurfaceVariant) },
        end = { Text(value, fontFamily = if (monospace) mono else null, textAlign = TextAlign.End) })
}

/** A choice among [choices], shown by [name], with its hint under it. */
@Composable
private fun Pick(label: String, hint: String, choices: List<Int>, selected: Int, name: (Int) -> String, select: (Int) -> Unit) {
    Text(label)
    Choice(choices.map(name), name(selected)) { chosen -> choices.firstOrNull { name(it) == chosen }?.let(select) }
    Hint(hint)
}

/**
 * An action that deletes or cuts something: a danger-coloured button that asks once, in a dialog that says what
 * goes and what stays, then runs [run] at once.
 */
@Composable
private fun DangerAction(label: String, title: String, body: String, confirm: String, run: () -> Unit) {
    var asking by rememberSaveable { mutableStateOf(false) }
    val danger = dangerHue()
    TextButton({ asking = true }, Modifier.heightIn(min = 48.dp)) { Text(label, color = danger) }
    if (asking) {
        AlertDialog(
            onDismissRequest = { asking = false },
            title = { Text(title) },
            text = { Text(body) },
            confirmButton = {
                TextButton({
                    asking = false
                    run()
                }) { Text(confirm, color = danger) }
            },
            dismissButton = { TextButton({ asking = false }) { Text(SettingsCopy.CANCEL) } },
        )
    }
}

/** The app's language: the phone's own, or one of the app's, each under its own name. */
@Composable
private fun LanguageRow(selected: String, choose: (String) -> Unit) {
    var choosing by rememberSaveable { mutableStateOf(false) }
    Ends(Modifier.heightIn(min = 48.dp).clickable(role = Role.Button) { choosing = true },
        start = { Text(SettingsCopy.LANGUAGE) }, end = { Text(Languages.nameOf(selected), textAlign = TextAlign.End) })
    if (choosing) AlertDialog(
        onDismissRequest = { choosing = false },
        title = { Text(SettingsCopy.LANGUAGE) },
        text = {
            Options(458.dp, listOf(Languages.PHONE) + Languages.all.map { it.tag }, selected, {
                choose(it)
                choosing = false
            }) { Text(Languages.nameOf(it), color = colors.onSurface, style = MaterialTheme.typography.bodyLarge) }
        },
        confirmButton = { TextButton({ choosing = false }) { Text(SettingsCopy.CANCEL) } },
    )
}

/** A dialog's list, where picking one is the answer. It scrolls past [height]. */
@Composable
private fun <T> Options(height: Dp, options: List<T>, selected: T, choose: (T) -> Unit, option: @Composable (T) -> Unit) {
    Column(Modifier.heightIn(max = height).verticalScroll(rememberScrollState()).selectableGroup()) {
        options.forEach {
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(it == selected, role = Role.RadioButton) { choose(it) },
                verticalAlignment = Alignment.CenterVertically) {
                RadioButton(it == selected, null)
                Column(Modifier.padding(start = 8.dp)) { option(it) }
            }
        }
    }
}

/**
 * "Price as": each agent's default model, or one priced model for every call from now on. Until the stored model has
 * been [read], the row says it is loading and does not open.
 */
@Composable
private fun PriceAsRow(selected: String?, read: Boolean, choose: (String?) -> Unit) {
    var choosing by rememberSaveable { mutableStateOf(false) }
    Ends(Modifier.heightIn(min = 48.dp).clickable(enabled = read, role = Role.Button) { choosing = true },
        start = { Text(SettingsCopy.PRICE_AS) }, end = { Column(horizontalAlignment = Alignment.End) {
            when {
                !read -> Text(SettingsCopy.LOADING_PRICE_AS, textAlign = TextAlign.End, color = colors.onSurfaceVariant)
                selected == null -> Text(SettingsCopy.EACH_AGENT_DEFAULT, textAlign = TextAlign.End)
                else -> {
                    Text(OverviewCopy.modelName(selected), textAlign = TextAlign.End)
                    Text(selected, fontFamily = mono, fontSize = 12.sp, color = colors.onSurfaceVariant)
                }
            }
        } })
    Hint(SettingsCopy.PRICE_AS_HINT)
    if (choosing && read) {
        PriceAsDialog(selected, close = { choosing = false }) {
            choose(it)
            choosing = false
        }
    }
}

/**
 * Each agent's default first, then every priced model. A stored model the table does not price is listed by its id,
 * so it can still be seen and changed.
 */
@Composable
private fun PriceAsDialog(selected: String?, close: () -> Unit, choose: (String?) -> Unit) {
    val context = LocalContext.current
    // The meter reads its prefs and prunes when it installs, so that happens off the main thread.
    val meter = produceState(UsageMeter.current) { value = withContext(Dispatchers.IO) { UsageMeter.install(context) } }.value
    AlertDialog(
        onDismissRequest = close,
        title = { Text(SettingsCopy.PRICE_AS) },
        text = {
            if (meter == null) {
                Text(SettingsCopy.LOADING_MODELS, color = colors.onSurfaceVariant)
            } else {
                val models = remember(meter) { meter.pricing.models() }
                val entries = listOf<String?>(null) + listOfNotNull(selected?.takeIf { it !in models }) + models
                Options(400.dp, entries, selected, choose) { id ->
                    when {
                        id == null -> Text(SettingsCopy.EACH_AGENT_DEFAULT)
                        id in models -> {
                            Text(OverviewCopy.modelName(id))
                            Text(id, fontFamily = mono, fontSize = 12.sp, color = colors.onSurfaceVariant)
                        }
                        else -> Text(id, fontFamily = mono)
                    }
                }
            }
        },
        confirmButton = { TextButton(close) { Text(SettingsCopy.CANCEL) } },
    )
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
 * Notifications, on only while the agent notification can show ([agentNotificationShows]). The switch acts at once
 * and is not part of the draft: [notificationsTapped].
 */
@Composable
private fun NotificationsRow(shows: Boolean?) {
    val context = LocalContext.current
    val activity = LocalActivity.current as? ConsentActivity
    Toggle(SettingsCopy.NOTIFICATIONS, shows == true) { notificationsTapped(context, activity) }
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
