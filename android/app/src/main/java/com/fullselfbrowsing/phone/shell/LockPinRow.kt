package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.vault.DevicePinHeld
import com.fullselfbrowsing.phone.vault.DevicePinUse
import com.fullselfbrowsing.phone.vault.VaultStore

/**
 * The Lock screen PIN's status in Settings (quick task 261216-tr0, revision R3), under Let the agent unlock with the
 * saved PIN. Debug-only, like the rest of Protected sessions.
 *
 * The PIN lives in the Vault tab, as an entry hidden from agents, and is added, shown, changed and deleted there,
 * behind the tab's own PIN or fingerprint. This row only reads what the vault's index holds as that PIN (ids and one
 * Boolean), whether the one locked-usable copy is there, and whether auto-unlock was turned off after a failed unlock,
 * on the vault thread behind anything queued before it, and writes nothing. Its Saved or Not saved and its line come
 * from the same answer as the Vault tab's entry (DevicePinStatus), so the two agree (review 2B WR-05). It reads again
 * when the saved switch changes the copy and each time the app comes back, so a trip that happened while it was away
 * shows (review 2B IN-06). It draws no digits and takes none, so it needs no capture block of its own.
 */
@Composable
internal fun LockPinRow() {
    val context = LocalContext.current
    // The switch as saved, which is what keeps or drops the copy (D2), not the draft's.
    val on = phoneSettings().autoUnlock
    val moved by VaultStore.devicePinChanged.collectAsState()
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    var state by remember { mutableStateOf<LockPinState?>(null) }
    DisposableEffect(on, moved, resumes) {
        var live = true
        VaultStore.devicePinStatus(context) { held, use -> if (live) state = LockPinState(held, use) }
        onDispose { live = false }
    }
    val status = state ?: return

    Spacer(Modifier.height(8.dp))
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(SettingsCopy.LOCK_PIN, Modifier.weight(1f), color = colors.onSurfaceVariant)
        Text(if (SettingsCopy.lockPinSaved(status.held, status.use)) SettingsCopy.LOCK_PIN_SAVED else SettingsCopy.LOCK_PIN_NOT_SAVED,
            fontFamily = mono)
    }
    SettingsCopy.lockPinLine(status.held, status.use, on)?.let { (text, warn) -> Hint(text, warn = warn) }
    Hint(SettingsCopy.LOCK_PIN_HINT)
}

private data class LockPinState(val held: DevicePinHeld, val use: DevicePinUse)
