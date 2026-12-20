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
import com.fullselfbrowsing.phone.vault.LockState
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultOps
import kotlinx.coroutines.delay

/**
 * The Vault tab's Lock screen PIN section (quick task 261216-tr0, plan 2, revision R1), drawn above the saved logins
 * and cards in a debug build only. The PIN is one vault entry, hidden from agents and marked as the phone's own, that
 * FSB enters on the phone's real lock screen when a protected session wakes it. ids are the live marked entries the
 * index lists (VaultIndex.devicePins): ids only, never a value.
 *
 * - No entry: Add lock screen PIN.
 * - More than one: a warning that FSB uses none until the extras are deleted.
 * - Each entry: Saved, Hidden from agents, then Show PIN, Change lock screen PIN and Delete.
 *
 * Show reads the PIN through the tab's operations and displays it for 10 s, as the saved entries show a password: in
 * monospace, never selectable or copied, its only semantics the label, and dropped on leaving the tab, on a lock, when
 * the lock's generation moves, and when its entry leaves ids. Change opens the form blank and reads nothing. Delete
 * asks first. The tab's window keeps every capture out while this shows, so the section adds no block of its own, and
 * it logs nothing. The copy the lock screen uses is kept by the vault store, never by this screen.
 */
@Composable
internal fun DevicePinSection(
    ids: List<String>,
    ops: VaultScreenOps,
    say: (String) -> Unit,
    reload: () -> Unit,
    onAdd: () -> Unit,
    onChange: (String) -> Unit,
) {
    var cooling by remember { mutableStateOf(false) }
    var doomed by remember { mutableStateOf<String?>(null) }
    var shown by remember { mutableStateOf<Pair<String, String>?>(null) }
    LaunchedEffect(shown) {
        if (shown != null) {
            delay(10_000)
            shown = null
        }
    }
    val lock by VaultLock.state.collectAsState()
    LaunchedEffect(lock) { if (lock != LockState.Unlocked) shown = null }
    DisposableEffect(Unit) { onDispose { shown = null } }
    // A shown PIN leaves with its entry: a delete, an import or a reload that no longer lists it drops it.
    LaunchedEffect(ids, shown) { if (shown?.first?.let { it !in ids } == true) shown = null }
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
                else -> shown = id to value
            }
            // A read can rebuild a stale index, so the section follows the file.
            reload()
        }
    }

    Panel {
        Text(VaultCopy.DEVICE_PIN_TITLE, fontWeight = FontWeight.SemiBold)
        Text(VaultCopy.DEVICE_PIN_INTRO, fontSize = 13.sp, color = colors.onSurfaceVariant)
        if (ids.isEmpty()) Secondary(VaultCopy.ADD_DEVICE_PIN) { if (!ops.busy && !cooling) onAdd() }
        if (ids.size > 1) Text(VaultCopy.DEVICE_PIN_MANY, color = warningHue())
        ids.forEachIndexed { index, id ->
            if (index > 0) HorizontalDivider(color = colors.outlineVariant)
            val value = shown?.takeIf { it.first == id }?.second
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    // Plain text: no selection, no copy. Its semantics are only the label, so the digits reach no
                    // accessibility service and no uiautomator dump.
                    if (value != null) {
                        Text(value, Modifier.clearAndSetSemantics { contentDescription = VaultCopy.DEVICE_PIN_SHOWN }, fontFamily = mono, fontSize = 16.sp)
                    } else {
                        Text(VaultCopy.DEVICE_PIN_SAVED_LINE, fontFamily = mono, fontSize = 13.sp, color = colors.onSurfaceVariant)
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
                    if (shown?.first == id) shown = null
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
