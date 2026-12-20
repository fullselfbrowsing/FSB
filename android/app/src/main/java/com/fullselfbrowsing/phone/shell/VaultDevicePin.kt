package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.vault.DevicePinHeld
import com.fullselfbrowsing.phone.vault.DevicePinStatus
import com.fullselfbrowsing.phone.vault.DevicePinUse
import com.fullselfbrowsing.phone.vault.LockState
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultOps

/**
 * The Vault tab's Lock screen PIN section (quick task 261216-tr0, plan 2, revision R1), drawn above the saved logins
 * and cards in a debug build only. The PIN is one vault entry, hidden from agents and marked as the phone's own, that
 * FSB enters on the phone's real lock screen when a protected session wakes it. ids are the live marked entries the
 * index lists (VaultIndex.devicePins): ids only, never a value.
 *
 * - No entry: Add lock screen PIN.
 * - One entry: why there is no Add, since FSB keeps one PIN and a different one is a change.
 * - Then each reason FSB will not type the PIN at the next wake (DevicePinStatus.blocks over held, from the index, and
 *   use, the copy's side): a failed unlock, the switch off in Settings, more than one entry, an entry that is not 4 to
 *   16 digits, or a saved PIN not in use yet. Settings' row words the first of the same reasons, so the two agree
 *   (review 2B WR-05, 2A IN-05).
 * - Each entry: Saved only when it is the one PIN FSB would type, else Not used; Hidden from agents; then Show PIN,
 *   Change lock screen PIN and Delete.
 *
 * Show reads the PIN through the tab's operations (VaultOps.revealDevicePin) and displays it for SHOW_MS, 10 s, as the
 * saved entries show a password: in monospace, never selectable or copied, its only semantics the label. A value
 * whose read finished after the tab locked, or locked and opened again, is never drawn. Once drawn it is dropped when
 * the time is up, when the section leaves the screen (leaving the tab or the app, or opening the form), and, checked
 * each time the lock state, ids or the value moves, on a lock, on a lock generation other than the one it was read in,
 * and when its entry leaves ids (ShowRules, review 2B IN-08, IN-09). Change opens the form blank and reads nothing.
 * Delete asks first. The tab's window keeps every capture out while this shows, so the section adds no block of its own, and
 * it logs nothing. The copy the lock screen uses is kept by the vault store, never by this screen.
 */
@Composable
internal fun DevicePinSection(
    ids: List<String>,
    held: DevicePinHeld,
    use: DevicePinUse,
    ops: VaultScreenOps,
    say: (String) -> Unit,
    reload: () -> Unit,
    onAdd: () -> Unit,
    onChange: (String) -> Unit,
) {
    var cooling by remember { mutableStateOf(false) }
    var doomed by remember { mutableStateOf<String?>(null) }
    var shown by remember { mutableStateOf<Shown?>(null) }
    // Restarted by each new value, and cancelled with the section, so each Show gets its own full time.
    LaunchedEffect(shown) { if (shown != null) ShowRules.hideAfter { shown = null } }
    val lock by VaultLock.state.collectAsState()
    // A lock, a lock and an unlock, or the entry leaving ids (a delete, an import, a reload that no longer lists it)
    // drops a shown PIN.
    LaunchedEffect(lock, ids, shown) { if (shown != null && !ShowRules.stays(shown, lock, VaultLock.generation, ids)) shown = null }
    DisposableEffect(Unit) { onDispose { shown = null } }
    val idle = !ops.busy && !cooling

    // After an operation, the next waits for its prompt to close (PromptGap).
    fun settle() {
        cooling = true
        ops.afterPromptCloses { cooling = false }
    }

    // Read live in the handler: two taps that land in one frame see the first one's busy.
    fun reveal(id: String) {
        if (ops.busy || cooling) return
        say("")
        shown = null
        val generation = VaultLock.generation
        ops.operate(VaultCopy.SHOW_DEVICE_PIN, VaultCopy.DEVICE_PIN_TITLE, "shown", write = false, op = VaultOps.revealDevicePin(id)) { found, stop ->
            settle()
            val value = found?.value
            when {
                stop != null -> say(stop)
                value == null -> say(VaultCopy.GONE)
                // The tab locked, or locked and opened again, while the PIN was read: it is dropped unseen.
                ops.closed || VaultLock.generation != generation || VaultLock.state.value != LockState.Unlocked -> Unit
                else -> shown = Shown(id, value, generation)
            }
            // A read can rebuild a stale index, so the section follows the file.
            reload()
        }
    }

    Panel {
        Text(VaultCopy.DEVICE_PIN_TITLE, fontWeight = FontWeight.SemiBold)
        Text(VaultCopy.DEVICE_PIN_INTRO, fontSize = 13.sp, color = colors.onSurfaceVariant)
        if (ids.isEmpty()) {
            Secondary(VaultCopy.ADD_DEVICE_PIN) { if (!ops.busy && !cooling) onAdd() }
        } else if (held != DevicePinHeld.Many) {
            Text(VaultCopy.DEVICE_PIN_ONE, fontSize = 13.sp, color = colors.onSurfaceVariant)
        }
        for (block in DevicePinStatus.blocks(held, use)) {
            VaultCopy.devicePinLine(block)?.let { (text, warn) -> Text(text, color = if (warn) warningHue() else colors.onSurfaceVariant) }
        }
        val usedLine = if (DevicePinStatus.saved(held, use.copy)) VaultCopy.DEVICE_PIN_SAVED_LINE else VaultCopy.DEVICE_PIN_NOT_USED
        ids.forEachIndexed { index, id ->
            if (index > 0) HorizontalDivider(color = colors.outlineVariant)
            val value = shown?.takeIf { it.id == id }?.value
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    // Plain text: no selection, no copy. Its semantics are only the label, so the digits reach no
                    // accessibility service and no uiautomator dump.
                    if (value != null) {
                        Text(value, Modifier.clearAndSetSemantics { contentDescription = VaultCopy.DEVICE_PIN_SHOWN }, fontFamily = mono, fontSize = 16.sp)
                    } else {
                        Text(usedLine, fontFamily = mono, fontSize = 13.sp, color = colors.onSurfaceVariant)
                    }
                    StatusBadge(VaultCopy.HIDDEN_FROM_AGENTS, warningHue())
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton({ if (value != null) shown = null else reveal(id) }, enabled = idle || value != null) {
                        Text(if (value != null) VaultCopy.HIDE_DEVICE_PIN else VaultCopy.SHOW_DEVICE_PIN)
                    }
                    TextButton({ if (!ops.busy && !cooling) { shown = null; say(""); onChange(id) } }, enabled = idle) {
                        Text(VaultCopy.CHANGE_DEVICE_PIN)
                    }
                    TextButton({ say(""); doomed = id }, enabled = idle) { Text(VaultCopy.REMOVE, color = dangerHue()) }
                }
            }
        }
    }

    val id = doomed
    if (id != null) {
        AlertDialog(
            onDismissRequest = { doomed = null },
            text = { Text(VaultCopy.DEVICE_PIN_DELETE_BODY) },
            confirmButton = {
                TextButton({
                    doomed = null
                    if (shown?.id == id) shown = null
                    ops.operate(VaultCopy.DELETE_PROMPT, VaultCopy.DEVICE_PIN_TITLE, "deleted", write = true, op = VaultOps.delete(id)) { gone, stop ->
                        settle()
                        say(stop ?: if (gone == true) VaultCopy.DEVICE_PIN_DELETED else VaultCopy.GONE)
                        reload()
                    }
                }, enabled = idle) { Text(VaultCopy.REMOVE, color = dangerHue()) }
            },
            dismissButton = { TextButton({ doomed = null }) { Text(VaultCopy.CANCEL) } },
        )
    }
}
