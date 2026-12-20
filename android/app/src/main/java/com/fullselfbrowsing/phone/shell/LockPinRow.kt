package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.fullselfbrowsing.phone.vault.LockPinVault
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The Lock screen PIN's status in Settings (quick task 261216-tr0, revision R3), under Let the agent unlock with the
 * saved PIN. Debug-only, like the rest of Protected sessions.
 *
 * The PIN lives in the Vault tab, as an entry hidden from agents, and is added, shown, changed and deleted there,
 * behind the tab's own PIN or fingerprint. This row only reads whether the one locked-usable copy is there and
 * whether auto-unlock was turned off after a failed unlock, off the main thread, and writes nothing. It draws no
 * digits and takes none, so it needs no capture block of its own.
 */
@Composable
internal fun LockPinRow() {
    val context = LocalContext.current
    val state by produceState<LockPinState?>(null) {
        value = withContext(Dispatchers.IO) {
            LockPinState(saved = LockPinVault.has(context), tripped = LockPinVault.breakerTripped(context))
        }
    }
    val status = state ?: return

    Spacer(Modifier.height(8.dp))
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(SettingsCopy.LOCK_PIN, Modifier.weight(1f), color = colors.onSurfaceVariant)
        Text(if (status.saved) SettingsCopy.LOCK_PIN_SAVED else SettingsCopy.LOCK_PIN_NOT_SAVED, fontFamily = mono)
    }
    SettingsCopy.lockPinLine(status.saved, status.tripped)?.let { (text, warn) -> Hint(text, warn = warn) }
    Hint(SettingsCopy.LOCK_PIN_HINT)
}

private data class LockPinState(val saved: Boolean, val tripped: Boolean)
