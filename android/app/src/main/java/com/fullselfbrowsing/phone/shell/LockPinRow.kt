package com.fullselfbrowsing.phone.shell

import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.fullselfbrowsing.phone.vault.LockPinVault
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The real device PIN in Settings (quick task 261216-tr0), so the owner can store the PIN FSB enters on the system
 * lock screen when a protected session wakes a locked phone. Debug-only, mirror of [TestPinRow] but for INPUT.
 *
 * The PIN is stored ONLY by this row's own Save button, through [LockPinVault.store] off the main thread; it never
 * flows through [SettingsDraft] or the Settings Save bar, so a draft save never carries it. The field is drawn under
 * FLAG_SECURE for the whole life of the row, like [TestPinRow], so the digits are in no screenshot, recording or
 * recents card, the owner's or the agent's. The row surfaces the circuit breaker: when a submitted PIN failed to
 * unlock, auto-unlock is off and saving a corrected PIN turns it back on ([LockPinVault.store] resets the breaker).
 */
@Composable
internal fun LockPinRow() {
    val context = LocalContext.current
    val activity = LocalActivity.current ?: return
    val scope = rememberCoroutineScope()
    val danger = dangerHue()

    // The stored state, read off the main thread; a bump re-reads it after a save or a clear.
    var reads by remember { mutableIntStateOf(0) }
    val state by produceState<LockPinState?>(null, reads) {
        value = withContext(Dispatchers.IO) {
            LockPinState(saved = LockPinVault.has(context), breakerTripped = LockPinVault.breakerTripped(context))
        }
    }
    val status = state ?: return

    var entry by remember { mutableStateOf("") }

    // A real PIN is typed here, so the window is FLAG_SECURE while the row is on screen, cleared when it leaves.
    DisposableEffect(activity) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    }

    Spacer(Modifier.height(8.dp))
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(SettingsCopy.LOCK_PIN, Modifier.weight(1f), color = colors.onSurfaceVariant)
        Text(if (status.saved) SettingsCopy.LOCK_PIN_SAVED else SettingsCopy.LOCK_PIN_NOT_SET, fontFamily = mono)
    }
    OutlinedTextField(
        value = entry,
        onValueChange = { typed -> entry = typed.filter { it in '0'..'9' }.take(LockPinVault.MAX_PIN) },
        label = { Text(SettingsCopy.LOCK_PIN_FIELD) },
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
        modifier = Modifier.fillMaxWidth(),
    )
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        TextButton(
            onClick = {
                // WR-02-B / IN-02-A: carry the PIN as a CharArray and zero it right after the store, so the vault layer
                // holds no long-lived immutable String copy. The Compose field is cleared immediately. Residual
                // limitation: Compose's OutlinedTextField keeps the entered String (and a String per keystroke) in
                // non-zeroable heap state until GC — unavoidable with a String-backed text field; this only removes the
                // extra copy the vault layer would otherwise keep.
                val typed = entry
                entry = ""
                scope.launch {
                    // Not cancelled when the tab leaves the screen, so the store always lands (as the danger actions do).
                    withContext(NonCancellable) {
                        withContext(Dispatchers.IO) {
                            val pin = typed.toCharArray()
                            try {
                                LockPinVault.store(context, pin)
                            } finally {
                                pin.fill('\u0000')
                            }
                        }
                        reads += 1
                    }
                }
            },
            enabled = entry.length in LockPinVault.MIN_PIN..LockPinVault.MAX_PIN,
        ) { Text(SettingsCopy.LOCK_PIN_SAVE) }
        if (status.saved) {
            TextButton(onClick = {
                entry = ""
                scope.launch {
                    withContext(NonCancellable) {
                        withContext(Dispatchers.IO) { LockPinVault.clear(context) }
                        reads += 1
                    }
                }
            }) { Text(SettingsCopy.LOCK_PIN_CLEAR, color = danger) }
        }
    }
    if (status.breakerTripped) Hint(SettingsCopy.LOCK_PIN_DISABLED, warn = true)
    Hint(SettingsCopy.LOCK_PIN_HINT)
}

private data class LockPinState(val saved: Boolean, val breakerTripped: Boolean)
