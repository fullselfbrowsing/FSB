package com.fullselfbrowsing.phone.shell

import android.content.ClipData
import android.content.ClipboardManager
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.record.DebugLog
import com.fullselfbrowsing.phone.telemetry.InstallIdentity
import com.fullselfbrowsing.phone.telemetry.TelemetryGate
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/*
 * Three Settings pages: Privacy and data (D-23, `SettingsPrivacy.html`), Developer (D-24, `SettingsDeveloper.html` and
 * `SettingsDebug.html`) and Legal (D-26, `SettingsLegal.html`). Each switch saves when it is tapped, through
 * `settingsWrite` and `SettingsWrites` (D-28), and each page reads the store back through its listener, so a write by
 * the agent's `settings` tool shows at once. The two actions on this phone ask first, in the design's confirm (D-30).
 * The design's two rows the owner left out stay out (D-03): Developer has only its one card, and Legal has three rows.
 */

/**
 * Privacy and data, in the order D-23 and the HTML give:
 * 1. Sharing: Send anonymous usage data, then its note;
 * 2. Share failure diagnostics in a card of its own, then its note. While usage is off the row shows off, is drawn at .5
 *    and is announced disabled (D-38); its note then says why, at full muted (UD-6). The owner's stored choice is kept
 *    under it and comes back with usage;
 * 3. the Install ID card, once an id exists (D-39, D-02, UD-5);
 * 4. On this phone: Reset usage metrics and Clear app memory, each behind its confirm. The action then runs as it always
 *    has: started before the tap's frame ends, finished on IO whatever happens to the page, and followed by its toast
 *    on the application's context.
 */
@Composable
internal fun PrivacyPage(status: String, scroll: ScrollState, back: () -> Unit) {
    val context = LocalContext.current
    // Writes and actions hold the application's context, so nothing of the page is held while one runs.
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val phone = phoneSettings()
    val usage = phone.usageReports
    var resetting by rememberSaveable { mutableStateOf(false) }
    var clearing by rememberSaveable { mutableStateOf(false) }
    // The application's context, so an outcome shown after the page or the activity has gone still shows.
    fun toast(text: String) = Toast.makeText(app, text, Toast.LENGTH_SHORT).show()

    SettingsPage(status, SettingsCopy.PRIVACY_DATA, back, scroll) {
        SettingsSection {
            GroupHeading(SettingsCopy.SHARING)
            SettingsCard {
                SwitchRow(SettingsCopy.USAGE_REPORTS, usage) { on ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(usageReports = on) } }
                }
            }
            CardNote(SettingsCopy.USAGE_REPORTS_HINT)
        }
        SettingsSection {
            SettingsCard {
                // Off with usage, and back as it was when usage is turned on again: the owner's own choice is kept.
                SwitchRow(SettingsCopy.FAILURE_REPORTS, usage && phone.failureReports, enabled = usage) { on ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(failureReports = on) } }
                }
            }
            CardNote(if (usage) SettingsCopy.FAILURE_REPORTS_HINT else SettingsCopy.FAILURE_REPORTS_OFF)
        }
        InstallIdCard()
        SettingsSection {
            GroupHeading(SettingsCopy.ON_THIS_PHONE)
            SettingsCard {
                DangerRow(SettingsCopy.RESET_USAGE) { resetting = true }
                CardDivider()
                DangerRow(SettingsCopy.CLEAR_MEMORY) { clearing = true }
            }
        }
    }

    if (resetting) {
        ConfirmPanel(SettingsCopy.RESET_TITLE, SettingsCopy.RESET_BODY, SettingsCopy.RESET_CONFIRM,
            cancel = { resetting = false }) {
            resetting = false
            // Started before this frame ends and not cancelled when the page leaves, so the outcome is always shown.
            scope.launch(start = CoroutineStart.UNDISPATCHED) {
                withContext(NonCancellable) {
                    withContext(Dispatchers.IO) { SettingsActions.resetUsage(app) }
                    toast(SettingsCopy.USAGE_RESET)
                }
            }
        }
    }
    if (clearing) {
        ConfirmPanel(SettingsCopy.CLEAR_MEMORY_TITLE, SettingsCopy.CLEAR_MEMORY_BODY, SettingsCopy.CLEAR_MEMORY_CONFIRM,
            cancel = { clearing = false }) {
            clearing = false
            scope.launch(start = CoroutineStart.UNDISPATCHED) {
                withContext(NonCancellable) {
                    withContext(Dispatchers.IO) { SettingsActions.clearAppMemory(app) }
                    toast(SettingsCopy.MEMORY_CLEARED)
                }
            }
        }
    }
}

/**
 * The random id the usage reports carry, which FSB's erasure steps ask for, so it shows with reporting off too (D-02,
 * D-39): Sharing's third control, a card of its own with its hint as the note (UD-5). It is only read here, off the main
 * thread and again on every resume: with nothing reported yet there is none, and no card. A tap copies it, which
 * Android 13 and later show themselves; below that a toast says so. The id is never given to an agent's settings tool.
 */
@Composable
private fun InstallIdCard() {
    val context = LocalContext.current
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    val stored by produceState<String?>(null, resumes) {
        value = withContext(Dispatchers.IO) { InstallIdentity(TelemetryGate.storeOf(context)).stored() }
    }
    val id = stored ?: return
    SettingsSection {
        SettingsCard {
            // The id is the row's note, in mono and kept left to right in every language.
            SettingsRow(SettingsCopy.INSTALL_ID, note = id, noteMono = true, role = Role.Button, onClick = {
                context.getSystemService(ClipboardManager::class.java)
                    .setPrimaryClip(ClipData.newPlainText(SettingsCopy.INSTALL_ID, id))
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                    Toast.makeText(context.applicationContext, SettingsCopy.INSTALL_ID_COPIED, Toast.LENGTH_SHORT).show()
                }
            })
        }
        CardNote(SettingsCopy.INSTALL_ID_HINT)
    }
}

/**
 * Developer (D-24, D-37): one card with the Debug mode switch and, while debug mode is stored on, a divider and Export
 * logs; then the design's one note, in both states. The switch shows the stored value, so Export logs shows only once
 * the log exists. Turning it off deletes the log at once, with no confirm, through `SettingsWrites.phone`'s follower,
 * as the Save bar did.
 */
@Composable
internal fun DeveloperPage(status: String, scroll: ScrollState, back: () -> Unit) {
    val context = LocalContext.current
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val debug = phoneSettings().debugMode

    SettingsPage(status, SettingsCopy.DEVELOPER, back, scroll) {
        SettingsSection {
            SettingsCard {
                SwitchRow(SettingsCopy.DEBUG, debug) { on ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(debugMode = on) } }
                }
                if (debug) {
                    CardDivider()
                    ExportLogsRow()
                }
            }
            CardNote(SettingsCopy.DEBUG_HINT)
        }
    }
}

/**
 * Export logs: Debug mode's log, saved as a text file wherever the owner picks, as an accent row. The copy starts before
 * the picker's result frame ends and finishes on IO whatever happens to the page, then says how it went. A phone with no
 * file picker says so, rather than taking the app down.
 */
@Composable
private fun ExportLogsRow() {
    val context = LocalContext.current
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    fun toast(text: String) = Toast.makeText(app, text, Toast.LENGTH_SHORT).show()
    val export = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null) scope.launch(start = CoroutineStart.UNDISPATCHED) {
            withContext(NonCancellable) {
                val ok = withContext(Dispatchers.IO) {
                    runCatching {
                        // The application's context: the copy outlives the page, and holds no Activity (review IN-06).
                        checkNotNull(app.contentResolver.openOutputStream(uri, "wt")).use(DebugLog.of(app)::export)
                    }.getOrDefault(false)
                }
                toast(if (ok) SettingsCopy.LOGS_EXPORTED else SettingsCopy.LOGS_EXPORT_FAILED)
            }
        }
    }
    AccentRow(SettingsCopy.EXPORT_LOGS) {
        runCatching { export.launch(DebugLog.fileName(System.currentTimeMillis())) }.onFailure {
            toast(SettingsCopy.LOGS_EXPORT_FAILED)
        }
    }
}

/**
 * Legal (D-26): one card with no icons, divided 16 to 16. Legal posture and Privacy policy open FSB's pages in the
 * browser through the guarded [openLink]; Open-source licences is a page link with no chevron, to [licences].
 */
@Composable
internal fun LegalPage(status: String, scroll: ScrollState, back: () -> Unit, licences: () -> Unit) {
    val context = LocalContext.current

    SettingsPage(status, SettingsCopy.LEGAL_TITLE, back, scroll) {
        SettingsSection {
            SettingsCard {
                OutsideRow(SettingsCopy.LEGAL, note = SettingsCopy.LEGAL_CAPTION) { openLink(context, HelpLinks.LEGAL) }
                CardDivider()
                OutsideRow(HelpCopy.PRIVACY, note = HelpCopy.PRIVACY_CAPTION) { openLink(context, HelpLinks.PRIVACY) }
                CardDivider()
                SettingsRow(OpenSourceLicences.TITLE, note = OpenSourceLicences.CAPTION, onClick = licences)
            }
        }
    }
}
