package com.fullselfbrowsing.phone.shell

import android.content.Intent
import android.provider.Settings
import android.widget.Toast
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/*
 * Two Settings pages (D-20, D-22): Agent and safety (`SettingsAgent.html`, 1128 high, so it scrolls) and Session replay
 * (`SettingsReplay.html`). Each choice saves when it is tapped, through `settingsWrite` and `SettingsWrites` (D-28), and
 * each page reads the stores back through their listeners, so a write by the agent's `settings` tool shows at once. The
 * design's two left-out rows stay out (D-03): neither page adds a row the HTML does not draw, except Screenshot detail
 * (D-02) and Bypass permissions, which the owner asked for on 2026-12-27 (quick task 261228-03e).
 */

/**
 * Agent and safety, in the order D-20 and the HTML give, after API and Voice mode ([VoiceSettings], Phase 14):
 * 1. Kill: Volume down x3 and its note, which names the notification's Kill only while it can show, and is in the
 *    warning colour when nothing but Overview's Kill is left (`SettingsAgentMuted.html`);
 * 2. Approvals: Bypass permissions, whose note names what it leaves blocked, then the Approval timeout menu, which waits
 *    for it to be off, and the timeout's note. Turning it on asks first, every time, and while it is on the note says in
 *    the warning colour what runs unasked;
 * 3. Locked phone: Allow agent to wake phone, the Privacy screen under it, which waits for it, and the waking note
 *    (`SettingsAgentLocked.html` draws both on). Waking is drawn on only while FSB can also unlock the phone, with why
 *    not under it, and turning it on asks for the lock screen PIN, which [addPin] opens the Vault tab for (quick task
 *    261223-30e);
 * 4. Calls: Action change reports and its note;
 * 5. Screenshot detail (D-02, UD-4), with no heading of its own: drawn as Session replay's Detail menu, its items saying
 *    only how wide the picture is, since a sharper screenshot costs tokens, not storage; then the screenshot hint;
 * 6. Price as: the chosen model's name, or each agent's default, opening [priceAs] once the stored model is read;
 * 7. Open accessibility settings: an accent row, as the HTML draws it (D-05 over D-20's "secondary button").
 */
@Composable
internal fun AgentPage(status: String, scroll: ScrollState, back: () -> Unit, addPin: () -> Unit, open: (SettingsRoute) -> Unit, priceAs: () -> Unit) {
    val context = LocalContext.current
    // Writes hold the application's context, so nothing of the page is held while one runs.
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val phone = phoneSettings()
    // Whether the agent notification, and its Kill, can show; null until the system has been asked.
    val notificationShows = agentNotificationShows()
    val (read, model) = savedPriceAs()
    // Whether FSB would wake the phone, not only what is stored, and whether its question is open.
    val waking = wakeState(phone)
    var asking by rememberSaveable { mutableStateOf(false) }
    var askingBypass by rememberSaveable { mutableStateOf(false) }

    SettingsPage(status, SettingsCopy.AGENT, back, scroll) {
        VoiceSettings(open)
        SettingsSection {
            GroupHeading(SettingsCopy.KILL)
            SettingsCard {
                SwitchRow(SettingsCopy.VOLUME, phone.volumeKill) { on ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(volumeKill = on) } }
                }
            }
            // With the chord off and no notification, Kill on Overview is the only kill left: said in warning.
            CardNote(SettingsCopy.volumeHint(notificationShows),
                if (!phone.volumeKill && notificationShows == false) killWarning() else colors.onSurfaceVariant)
        }
        SettingsSection {
            GroupHeading(SettingsCopy.APPROVALS)
            SettingsCard {
                // Off at once. On only from the question below.
                SwitchRow(SettingsCopy.BYPASS, phone.bypassPermissions, note = SettingsCopy.BYPASS_NOTE) { on ->
                    if (on) askingBypass = true
                    else scope.settingsWrite { SettingsWrites.phone(app) { it.copy(bypassPermissions = false) } }
                }
                CardDivider()
                // With nothing to approve there is nothing to time.
                MenuRow(SettingsCopy.APPROVAL, phone.approvalSeconds, PhoneSettings.APPROVAL_CHOICES, SettingsCopy::approvalLabel,
                    note = { null }, enabled = !phone.bypassPermissions, waits = true) { seconds ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(approvalSeconds = seconds) } }
                }
            }
            if (phone.bypassPermissions) CardNote(SettingsCopy.BYPASS_HINT, killWarning()) else CardNote(SettingsCopy.APPROVAL_HINT)
        }
        SettingsSection {
            GroupHeading(SettingsCopy.LOCKED_PHONE)
            SettingsCard {
                SwitchRow(SettingsCopy.WAKE, waking.on, note = waking.note) { on ->
                    when {
                        !on -> WakeSwitch.turnOff(app)
                        // It stays off until FSB has the PIN that opens this phone.
                        WakeSwitch.needsPin(app) -> asking = true
                        else -> scope.settingsWrite { SettingsWrites.phone(app) { it.copy(wakeForAgent = true) } }
                    }
                }
                CardDivider()
                // Off with waking, and back as it was when waking is turned on again: the owner's own choice is kept.
                SwitchRow(SettingsCopy.COVER, waking.on && phone.privacyScreen, enabled = waking.on, note = SettingsCopy.COVER_NOTE, waits = true) { on ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(privacyScreen = on) } }
                }
            }
            CardNote(SettingsCopy.WAKE_HINT)
        }
        SettingsSection {
            GroupHeading(SettingsCopy.CALLS)
            SettingsCard {
                SwitchRow(SettingsCopy.CHANGES, phone.changeReports) { on ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(changeReports = on) } }
                }
            }
            CardNote(SettingsCopy.CHANGES_HINT)
        }
        SettingsSection {
            SettingsCard {
                MenuRow(SettingsCopy.SCREENSHOT, phone.screenshotPx, PhoneSettings.SCREENSHOT_CHOICES, SettingsCopy::detailLabel,
                    note = { SettingsCopy.pxWide(it) }) { px ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(screenshotPx = px) } }
                }
            }
            CardNote(SettingsCopy.SCREENSHOT_HINT)
        }
        SettingsSection {
            SettingsCard {
                // Nothing until the stored model is read, so the row never names a model that is not the chosen one.
                val value = when {
                    !read -> ""
                    model == null -> SettingsCopy.EACH_AGENT_DEFAULT
                    else -> OverviewCopy.modelName(model)
                }
                // Not pressable, and not dimmed, until the stored model is read (review B-WR-02).
                ValueRow(SettingsCopy.PRICE_AS, value, onClick = if (read) priceAs else null)
            }
            CardNote(SettingsCopy.PRICE_AS_HINT)
        }
        SettingsSection {
            SettingsCard {
                AccentRow(SettingsCopy.OPEN_ACCESSIBILITY) {
                    openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
            }
        }
    }

    if (asking) {
        ConfirmPanel(SettingsCopy.WAKE_ASK_TITLE, waking.question, waking.action, tone = colors.primary,
            refusal = SettingsCopy.WAKE_NOT_NOW, cancel = { asking = false }) {
            asking = false
            addPin()
        }
    }

    if (askingBypass) {
        ConfirmPanel(SettingsCopy.BYPASS_ASK, SettingsCopy.BYPASS_HINT, SettingsCopy.BYPASS_ON, cancel = { askingBypass = false }) {
            askingBypass = false
            scope.settingsWrite { SettingsWrites.phone(app) { it.copy(bypassPermissions = true) } }
        }
    }
}

/**
 * The muted Kill note's colour (`SettingsAgentMuted.html` and its light twin): [warningHue] in dark, and in light the
 * HTML's own `#a14f04`, not the warning hue's `#d97706`. What Bypass permissions lets through is said in it too, here and
 * on the Safeguard tab.
 */
@Composable
internal fun killWarning(): Color = if (settingsPalette() === SettingsPalette.Dark) warningHue() else SettingsPalette.KILL_WARN_LIGHT

/**
 * Session replay (D-22, `SettingsReplay.html`):
 * 1. Record sessions;
 * 2. Recordings: the Detail, Keep recordings for and Storage limit menus, then one note from the keep and storage hints;
 * 3. Delete all recordings, a danger row that asks first in the design's confirm. The delete then runs as it always
 *    has: started before the tap's frame ends, finished on IO whatever happens to the page, and followed by its toast
 *    on the application's context (review B-IN-01).
 */
@Composable
internal fun ReplayPage(status: String, scroll: ScrollState, back: () -> Unit) {
    val context = LocalContext.current
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val phone = phoneSettings()
    val look = appearance()
    var asking by rememberSaveable { mutableStateOf(false) }
    // The application's context, so an outcome shown after the page or the activity has gone still shows.
    fun toast(text: String) = Toast.makeText(app, text, Toast.LENGTH_SHORT).show()

    SettingsPage(status, SettingsCopy.SESSIONS, back, scroll) {
        SettingsSection {
            SettingsCard {
                SwitchRow(SettingsCopy.RECORD, look.recording) { on ->
                    scope.settingsWrite { SettingsWrites.look(app) { it.copy(recording = on) } }
                }
            }
        }
        SettingsSection {
            GroupHeading(SettingsCopy.RECORDINGS)
            SettingsCard {
                // The sharper replay costs storage, and its item says so (`SettingsDetail.html`).
                MenuRow(SettingsCopy.DETAIL, phone.replayPx, PhoneSettings.REPLAY_CHOICES, SettingsCopy::detailLabel,
                    note = { SettingsCopy.pxWide(it, more = it > PhoneSettings.REPLAY_CHOICES.first()) }) { px ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(replayPx = px) } }
                }
                CardDivider()
                MenuRow(SettingsCopy.KEEP, phone.retentionDays, PhoneSettings.RETENTION_CHOICES, SettingsCopy::retentionLabel) { days ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(retentionDays = days) } }
                }
                CardDivider()
                MenuRow(SettingsCopy.STORAGE, phone.storageMb, PhoneSettings.STORAGE_CHOICES, SettingsCopy::storageLabel) { mb ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(storageMb = mb) } }
                }
            }
            CardNote(sentences(SettingsCopy.KEEP_HINT, SettingsCopy.STORAGE_HINT))
        }
        SettingsSection {
            SettingsCard {
                DangerRow(SettingsCopy.DELETE_ALL) { asking = true }
            }
        }
    }

    if (asking) {
        ConfirmPanel(SettingsCopy.DELETE_ALL_TITLE, SettingsCopy.DELETE_ALL_BODY, SettingsCopy.DELETE_ALL_CONFIRM,
            cancel = { asking = false }) {
            asking = false
            // Started before this frame ends and not cancelled when the page leaves, so the outcome is always shown.
            scope.launch(start = CoroutineStart.UNDISPATCHED) {
                withContext(NonCancellable) {
                    val removed = withContext(Dispatchers.IO) { SettingsActions.deleteAllRecordings(app) }
                    toast(SettingsCopy.deletedRecordings(removed))
                }
            }
        }
    }
}
