package com.fullselfbrowsing.phone.shell

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.update.UpdateInstaller
import com.fullselfbrowsing.phone.update.UpdateStatus
import com.fullselfbrowsing.phone.update.Updates

/**
 * Updates (quick task 261223-uld), only in a copy that can take a release. The owner's design has no such page, so it is
 * drawn from the design's own parts:
 * 1. Update automatically, then its note;
 * 2. this version with where an update stands, then Check now, or Install once a newer version is known, with its size
 *    until it is on the phone, then Release notes, on GitHub. Its note says what Android will ask, while it still has to.
 *
 * Install goes through Android's one-time "Install unknown apps" page when FSB may not install yet, and goes on by itself
 * when the owner comes back with it on. That page may end FSB's process, so the wish is saved with the screen.
 */
@Composable
internal fun UpdatesPage(status: String, scroll: ScrollState, back: () -> Unit) {
    val context = LocalContext.current
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val auto = phoneSettings().autoUpdate
    val now by Updates.status.collectAsState()
    val version = remember { context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty() }
    var allowed by remember { mutableStateOf(UpdateInstaller.allowed(context)) }
    var asked by rememberSaveable { mutableStateOf(false) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        allowed = UpdateInstaller.allowed(context)
        if (asked) {
            asked = false
            if (allowed) Updates.install(app)
        }
    }

    SettingsPage(status, UpdatesCopy.TITLE, back, scroll) {
        SettingsSection {
            SettingsCard {
                SwitchRow(UpdatesCopy.AUTO, auto) { on ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(autoUpdate = on) } }
                }
            }
            CardNote(UpdatesCopy.AUTO_HINT)
        }
        SettingsSection {
            val release = now.release
            val still = now.step == UpdateStatus.Step.None
            SettingsCard {
                SettingsRow(UpdatesCopy.version(version), note = UpdatesCopy.line(now), onClick = null)
                CardDivider()
                if (release == null) AccentRow(UpdatesCopy.CHECK, enabled = still) { Updates.check(app) }
                else AccentRow(UpdatesCopy.install(release.version), enabled = still, value = if (now.ready) null else UpdatesCopy.size(release)) {
                    if (allowed) Updates.install(app) else {
                        asked = true
                        openPage(context, Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
                    }
                }
                CardDivider()
                OutsideRow(HelpCopy.RELEASES) { openLink(context, HelpLinks.UPDATES) }
            }
            if (release != null && !allowed) CardNote(UpdatesCopy.PERMISSION)
        }
    }
}
