package com.fullselfbrowsing.phone.shell

import android.content.Context
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.vault.EditResult
import com.fullselfbrowsing.phone.vault.EntryDraft
import com.fullselfbrowsing.phone.vault.IndexEntry
import com.fullselfbrowsing.phone.vault.IndexGroup
import com.fullselfbrowsing.phone.vault.LockState
import com.fullselfbrowsing.phone.vault.PhoneVault
import com.fullselfbrowsing.phone.vault.PinResult
import com.fullselfbrowsing.phone.vault.VaultIndex
import com.fullselfbrowsing.phone.vault.VaultKind
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultModel
import com.fullselfbrowsing.phone.vault.VaultOps
import com.fullselfbrowsing.phone.vault.VaultRecovery
import com.fullselfbrowsing.phone.vault.VaultStore
import com.fullselfbrowsing.phone.vault.VaultSwitches
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date

/** What the tab shows, read off the main thread. Names, counts and switches only: never a secret. */
internal data class VaultStatus(
    val entries: List<IndexEntry>,
    val total: Int,
    val legacy: Int,
    val recovery: VaultRecovery.Step,
    val legacyLost: Boolean,
    val switches: VaultSwitches,
    val denied: Set<String>,
    val backupAt: Long,
    val pinLength: Int,
    /** The file's group tree from the same index; empty for an index from before it was kept. */
    val groups: List<IndexGroup> = emptyList(),
)

/**
 * Reads the tab's status from the plaintext index and the prefs. Not on the main thread. total counts every entry
 * in the file, the Recycle Bin's included, or the listed entries for an index written before it was kept.
 */
internal fun loadVaultStatus(context: Context): VaultStatus {
    val entries = VaultStore.index(context).ownerEntries()
    val index = VaultStore.index(context)
    return VaultStatus(
        entries = entries,
        total = maxOf(index.total, entries.size),
        legacy = PhoneVault(context).entries().size,
        recovery = VaultStore.recoveryStep(context),
        legacyLost = VaultStore.legacyLost(context),
        switches = VaultStore.switches(context),
        denied = VaultStore.denied(context),
        backupAt = runCatching { VaultStore.prefs(context).getLong(VaultIndex.BACKUP_AT, 0L) }.getOrDefault(0L),
        pinLength = VaultLock.pinLength(context),
        groups = index.groups,
    )
}

/** What the Unlocked tab shows below its settings: the list, a form, or the groups screen. */
private sealed interface EntryMode {
    data object List : EntryMode
    data object AddLogin : EntryMode
    data object AddCard : EntryMode
    data class Edit(val draft: EntryDraft) : EntryMode
    data object Groups : EntryMode
}

/**
 * The control panel's Vault tab (D-02, D-04). While it is shown, its activity's window stays out of every capture,
 * and it counts in VaultSurface while that activity is started, so the agent is refused while it shows. A PIN locks
 * it (VaultLock); every value in the vault still needs a biometric, one per operation, through VaultScreenOps.
 * Dialogs stay inside this composition, so they close before the window's capture block is lifted.
 */
@Composable
internal fun VaultTab() {
    val activity = LocalActivity.current as? ComponentActivity ?: return
    val context = LocalContext.current
    DisposableEffect(activity) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    }
    DisposableEffect(activity) {
        var counted = false
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_START && !counted) {
                VaultSurface.enter()
                counted = true
            }
            if (event == Lifecycle.Event.ON_STOP && counted) {
                VaultSurface.leave()
                counted = false
            }
        }
        // Replays ON_START when the activity is already started.
        activity.lifecycle.addObserver(observer)
        onDispose {
            activity.lifecycle.removeObserver(observer)
            if (counted) VaultSurface.leave()
        }
    }
    LaunchedEffect(Unit) { withContext(Dispatchers.IO) { VaultLock.install(context) } }
    val lock by VaultLock.state.collectAsState()
    val unlocked = lock == LockState.Unlocked
    // A new set of operations each time the tab unlocks. Locking closes the old one: its prompt is cancelled and
    // no move or save it started asks again.
    val ops = remember(activity, unlocked) { VaultScreenOps(activity) }
    DisposableEffect(ops) { onDispose { ops.close() } }
    var version by remember { mutableIntStateOf(0) }
    val status by produceState<VaultStatus?>(null, version, lock) {
        value = withContext(Dispatchers.IO) { loadVaultStatus(context) }
    }
    var message by remember { mutableStateOf("") }
    val reload: () -> Unit = { version++ }
    val say = { text: String -> message = text }

    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(VaultCopy.TITLE, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
        Badge(VaultCopy.BETA)
    }
    Text(VaultCopy.INTRO, color = colors.onSurfaceVariant)
    StatusCard(lock)
    if (message.isNotEmpty()) Text(message)
    val current = status
    when (lock) {
        LockState.Checking -> Unit
        LockState.NotSetUp -> SetupState(current, say, reload)
        LockState.Locked -> if (current != null) LockedState(current, say, reload)
        LockState.Unlocked -> if (current != null) UnlockedState(current, ops, say, reload)
    }
}

/** FSB's status card: the vault glyph in a 32 dp orange box, "FSB vault", the status line and its pill. */
@Composable
private fun StatusCard(lock: LockState) {
    Panel {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(32.dp).background(orange, RoundedCornerShape(8.dp)), contentAlignment = Alignment.Center) {
                Icon(painterResource(R.drawable.ic_vault), null, Modifier.size(width = 18.dp, height = 16.dp), tint = Color.White)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(VaultCopy.CARD_TITLE, fontWeight = FontWeight.SemiBold)
                Text(
                    when (lock) {
                        LockState.Checking -> VaultCopy.CHECKING
                        LockState.NotSetUp -> VaultCopy.NO_VAULT
                        LockState.Locked -> VaultCopy.LOCKED
                        LockState.Unlocked -> VaultCopy.UNLOCKED
                    },
                    fontSize = 13.sp,
                    color = colors.onSurfaceVariant,
                )
            }
            when (lock) {
                LockState.Checking -> Unit
                LockState.NotSetUp -> StatusBadge(VaultCopy.PILL_NOT_SET_UP, dangerHue())
                LockState.Locked -> StatusBadge(VaultCopy.PILL_LOCKED, warningHue())
                LockState.Unlocked -> StatusBadge(VaultCopy.PILL_UNLOCKED, successHue())
            }
        }
    }
}

/** Whole seconds left until [until], in elapsed realtime, counting down once a second. */
@Composable
private fun secondsLeft(until: Long): Long {
    val now by produceState(SystemClock.elapsedRealtime(), until) {
        value = SystemClock.elapsedRealtime()
        while (value < until) {
            delay(1_000L)
            value = SystemClock.elapsedRealtime()
        }
    }
    return ((until - now).coerceAtLeast(0L) + 999L) / 1_000L
}

/** A PIN row's label, then its boxes. */
@Composable
private fun PinRow(label: String, length: Int, value: String, enabled: Boolean, onFull: (String) -> Unit = {}, change: (String) -> Unit) {
    Text(label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
    PinBoxes(label, length, value, change, enabled, onFull)
}

/** The 6 or 8 digit choice. */
@Composable
private fun LengthChoice(length: Int, enabled: Boolean, select: (Int) -> Unit) {
    Text(VaultCopy.CHOOSE_LENGTH, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
    Choice(listOf(VaultCopy.SIX_DIGITS, VaultCopy.EIGHT_DIGITS), if (length == 8) VaultCopy.EIGHT_DIGITS else VaultCopy.SIX_DIGITS, enabled) {
        select(if (it == VaultCopy.EIGHT_DIGITS) 8 else 6)
    }
}

/**
 * Setup: the length, Enter PIN and Confirm PIN, then Set Up Vault. Nothing is sent before the button is pressed,
 * and a full Confirm row does not submit. FSB's order: a short Enter row, then a short Confirm row (its digits
 * kept), then a mismatch, which clears Confirm.
 */
@Composable
private fun SetupState(status: VaultStatus?, say: (String) -> Unit, reload: () -> Unit) {
    val context = LocalContext.current
    var length by remember { mutableIntStateOf(6) }
    var pin by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }
    LengthChoice(length, !working) {
        length = it
        pin = ""
        confirm = ""
        error = ""
    }
    PinRow(VaultCopy.ENTER_PIN, length, pin, !working) { pin = it; error = "" }
    PinRow(VaultCopy.CONFIRM_PIN, length, confirm, !working) { confirm = it; error = "" }
    if (error.isNotEmpty()) Text(error, color = dangerHue())
    Text(VaultCopy.SETUP_HELPER, color = colors.onSurfaceVariant)
    Text(VaultCopy.SETUP_RECOVER, color = colors.onSurfaceVariant)
    if (status != null && status.total + status.legacy > 0) Text(VaultCopy.SETUP_EXISTING, color = colors.onSurfaceVariant)
    Primary(if (working) VaultCopy.CREATING else VaultCopy.SET_UP, enabled = !working) {
        say("")
        when {
            pin.length < length -> error = VaultCopy.allDigits(length)
            confirm.length < length -> error = VaultCopy.allDigits(length)
            pin != confirm -> {
                confirm = ""
                error = VaultCopy.PINS_DIFFER
            }
            else -> {
                val chars = pin.toCharArray()
                pin = ""
                confirm = ""
                working = true
                VaultLock.setUp(context, chars) { ok ->
                    working = false
                    say(if (ok) VaultCopy.VAULT_CREATED else VaultCopy.FAILED)
                    reload()
                }
            }
        }
    }
}

/**
 * Locked: the boxes submit on the last digit, and Unlock Vault submits a PIN typed before the tab was ready. A wrong
 * PIN says how many tries are left; with none left, the wait counts down. Forgot PIN deletes the vault.
 */
@Composable
private fun LockedState(status: VaultStatus, say: (String) -> Unit, reload: () -> Unit) {
    val context = LocalContext.current
    val length = status.pinLength.takeIf { it in VaultLock.LENGTHS } ?: VaultLock.LENGTHS.first()
    var pin by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }
    var waitUntil by remember { mutableLongStateOf(0L) }
    var confirmReset by remember { mutableStateOf(false) }
    val waiting = secondsLeft(waitUntil)

    fun submit(typed: String) {
        if (working || waiting > 0) return
        say("")
        if (typed.length < length) {
            error = VaultCopy.allDigits(length)
            return
        }
        val chars = typed.toCharArray()
        pin = ""
        working = true
        VaultLock.unlock(context, chars) { result ->
            working = false
            error = ""
            when (result) {
                PinResult.Ok -> if (VaultLock.state.value == LockState.Unlocked) say(VaultCopy.VAULT_UNLOCKED)
                is PinResult.Wrong ->
                    if (result.attemptsLeft > 0) error = VaultCopy.wrongPin(result.attemptsLeft)
                    else waitUntil = SystemClock.elapsedRealtime() + result.retryAfterMs
                is PinResult.Wait -> waitUntil = SystemClock.elapsedRealtime() + result.retryAfterMs
                PinResult.BadLength -> error = VaultCopy.allDigits(length)
                PinResult.NotSetUp -> reload()
                PinResult.Failed -> error = VaultCopy.FAILED
            }
        }
    }

    PinRow(VaultCopy.UNLOCK_LABEL, length, pin, !working && waiting == 0L, onFull = ::submit) { pin = it; error = "" }
    if (waiting > 0) Text(VaultCopy.wait(waiting), color = dangerHue())
    else if (error.isNotEmpty()) Text(error, color = dangerHue())
    Text(VaultCopy.LOCKED_HELPER, color = colors.onSurfaceVariant)
    Primary(if (working) VaultCopy.UNLOCKING else VaultCopy.UNLOCK, enabled = !working && waiting == 0L) { submit(pin) }
    TextButton({ confirmReset = true }, enabled = !working) { Text(VaultCopy.FORGOT) }
    if (confirmReset) {
        AlertDialog(
            onDismissRequest = { confirmReset = false },
            title = { Text(VaultCopy.RESET_TITLE) },
            text = { Text(VaultCopy.resetBody(status.total + status.legacy)) },
            confirmButton = {
                TextButton({
                    confirmReset = false
                    working = true
                    say("")
                    wipeVault(context, VaultCopy.VAULT_RESET) { sentence ->
                        working = false
                        say(sentence)
                        reload()
                    }
                }) { Text(VaultCopy.RESET_CONFIRM, color = dangerHue()) }
            },
            dismissButton = { TextButton({ confirmReset = false }) { Text(VaultCopy.CANCEL) } },
        )
    }
}

/**
 * Forgot PIN and Delete vault: deletes the vault file, its wrapped key, index, groups, switches, backup record and
 * the earlier vault's entries, then forgets the PIN. No biometric: the owner may always delete their own vault.
 */
private fun wipeVault(context: Context, success: String, done: (String) -> Unit) {
    VaultStore.resetVault(context) { wiped ->
        if (!wiped) return@resetVault done(VaultCopy.FAILED)
        VaultLock.forget(context) { forgot -> done(if (forgot) success else VaultCopy.FAILED) }
    }
}

/**
 * Unlocked, in FSB's order: the helper, Groups agents can use, Lock Vault, Change PIN, Delete vault, what agents
 * see, the two switches, the backup line, then the new-enrollment panel, the earlier vault's move and the saved
 * entries, or the form or groups screen in their place.
 */
@Composable
private fun UnlockedState(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit) {
    val context = LocalContext.current
    var changing by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    var mode by remember { mutableStateOf<EntryMode>(EntryMode.List) }
    Text(VaultCopy.UNLOCKED_HELPER, color = colors.onSurfaceVariant)
    Secondary(VaultCopy.GROUPS) {
        if (!ops.busy) {
            say("")
            mode = EntryMode.Groups
        }
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Secondary(VaultCopy.LOCK, Modifier.weight(1f)) {
            VaultLock.lock()
            say(VaultCopy.VAULT_LOCKED)
        }
        Secondary(VaultCopy.CHANGE_PIN, Modifier.weight(1f)) {
            say("")
            changing = !changing
        }
    }
    if (changing) ChangePinPanel(status.pinLength, say, close = { changing = false }, reload = reload)
    if (status.recovery != VaultRecovery.Step.OfferNewVault) {
        TextButton({ say(""); confirmDelete = true }, enabled = !deleting && !ops.busy) {
            Text(VaultCopy.DELETE_VAULT, color = dangerHue())
        }
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(VaultCopy.DELETE_VAULT) },
            text = { Text(VaultCopy.deleteVaultBody(status.total + status.legacy)) },
            confirmButton = {
                TextButton({
                    confirmDelete = false
                    deleting = true
                    wipeVault(context, VaultCopy.VAULT_DELETED) { sentence ->
                        deleting = false
                        say(sentence)
                        reload()
                    }
                }) { Text(VaultCopy.DELETE_VAULT, color = dangerHue()) }
            },
            dismissButton = { TextButton({ confirmDelete = false }) { Text(VaultCopy.CANCEL) } },
        )
    }
    Panel {
        Text(VaultCopy.AGENTS_TITLE, fontWeight = FontWeight.SemiBold)
        Text(VaultCopy.AGENTS_SUBTITLE, fontSize = 13.sp, color = colors.onSurfaceVariant)
        Text(VaultCopy.AGENTS_SEE)
        Text(VaultCopy.AGENTS_NEVER)
    }
    AgentSwitches(status.switches, say)
    BackupLine(status.backupAt)
    RecoveryPanel(status, ops, say, reload)
    LegacyMoveRow(status, ops, reload)
    EntrySection(status, ops, mode, { mode = it }, say, reload)
}

/**
 * Change PIN: the current PIN, a counted try, then the new length, New PIN and Confirm PIN. FSB's checks run in
 * order before anything is sent.
 */
@Composable
private fun ChangePinPanel(currentLength: Int, say: (String) -> Unit, close: () -> Unit, reload: () -> Unit) {
    val context = LocalContext.current
    val oldLength = currentLength.takeIf { it in VaultLock.LENGTHS } ?: VaultLock.LENGTHS.first()
    var current by remember { mutableStateOf("") }
    var length by remember { mutableIntStateOf(oldLength) }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }
    var waitUntil by remember { mutableLongStateOf(0L) }
    val waiting = secondsLeft(waitUntil)
    val open = !working && waiting == 0L
    Panel {
        Text(VaultCopy.CHANGE_PIN, fontWeight = FontWeight.SemiBold)
        PinRow(VaultCopy.CURRENT_PIN, oldLength, current, open) { current = it; error = "" }
        LengthChoice(length, open) {
            length = it
            next = ""
            confirm = ""
            error = ""
        }
        PinRow(VaultCopy.NEW_PIN, length, next, open) { next = it; error = "" }
        PinRow(VaultCopy.CONFIRM_PIN, length, confirm, open) { confirm = it; error = "" }
        if (waiting > 0) Text(VaultCopy.wait(waiting), color = dangerHue())
        else if (error.isNotEmpty()) Text(error, color = dangerHue())
        Primary(VaultCopy.CHANGE_PIN, enabled = open) {
            when {
                current.length < oldLength -> error = VaultCopy.allDigits(oldLength)
                next.length < length -> error = VaultCopy.allDigits(length)
                confirm.length < length -> error = VaultCopy.allDigits(length)
                next != confirm -> {
                    confirm = ""
                    error = VaultCopy.PINS_DIFFER
                }
                else -> {
                    val old = current.toCharArray()
                    val fresh = next.toCharArray()
                    current = ""
                    next = ""
                    confirm = ""
                    working = true
                    VaultLock.change(context, old, fresh) { result ->
                        working = false
                        error = ""
                        when (result) {
                            PinResult.Ok -> {
                                say(VaultCopy.PIN_CHANGED)
                                close()
                                reload()
                            }
                            is PinResult.Wrong ->
                                if (result.attemptsLeft > 0) error = VaultCopy.wrongPin(result.attemptsLeft)
                                else waitUntil = SystemClock.elapsedRealtime() + result.retryAfterMs
                            is PinResult.Wait -> waitUntil = SystemClock.elapsedRealtime() + result.retryAfterMs
                            PinResult.BadLength -> error = VaultCopy.allDigits(length)
                            PinResult.NotSetUp -> reload()
                            PinResult.Failed -> error = VaultCopy.FAILED
                        }
                    }
                }
            }
        }
        TextButton({ close() }, enabled = !working) { Text(VaultCopy.CANCEL) }
    }
}

/** The owner's two switches from 4ct, stored on the vault thread. */
@Composable
private fun AgentSwitches(saved: VaultSwitches, say: (String) -> Unit) {
    val context = LocalContext.current
    var switches by remember(saved) { mutableStateOf(saved) }
    var saving by remember { mutableStateOf(false) }
    fun store(next: VaultSwitches) {
        val before = switches
        switches = next
        saving = true
        say("")
        VaultStore.setSwitches(context, next) { ok ->
            saving = false
            if (!ok) {
                switches = before
                say(VaultCopy.NOT_SAVED)
            }
        }
    }
    Panel {
        SwitchRow(VaultCopy.SWITCH_LOGINS, switches.agentLogins, !saving) { store(switches.copy(agentLogins = it)) }
        HorizontalDivider(color = colors.outlineVariant)
        SwitchRow(VaultCopy.SWITCH_CARDS, switches.agentCards, !saving) { store(switches.copy(agentCards = it)) }
    }
}

@Composable
private fun SwitchRow(label: String, checked: Boolean, enabled: Boolean, change: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp)
            .toggleable(value = checked, enabled = enabled, role = Role.Switch, onValueChange = change),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, Modifier.weight(1f))
        Switch(checked, null, enabled = enabled)
    }
}

/** The last export's date, or that there is none. Read only here; the export writes it. */
@Composable
private fun BackupLine(backupAt: Long) {
    val text = if (backupAt <= 0L) VaultCopy.NO_BACKUP
        else VaultCopy.lastBackup(DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(backupAt)))
    Text(text, fontSize = 13.sp, color = colors.onSurfaceVariant)
}

/**
 * After a new fingerprint enrollment locked the vault file (4ct WR-04): Start a new vault, behind a confirm that
 * says the locked entries are deleted.
 */
@Composable
private fun RecoveryPanel(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit) {
    if (status.recovery != VaultRecovery.Step.OfferNewVault) return
    val context = LocalContext.current
    var confirmNewVault by remember { mutableStateOf(false) }
    var starting by remember { mutableStateOf(false) }
    Panel {
        Text(VaultCopy.Recovery.PANEL_TITLE)
        Text(VaultCopy.Recovery.PANEL_BODY, color = colors.onSurfaceVariant)
        Primary(VaultCopy.Recovery.START, enabled = !starting && !ops.busy) { confirmNewVault = true }
    }
    if (confirmNewVault) {
        AlertDialog(
            onDismissRequest = { confirmNewVault = false },
            title = { Text(VaultCopy.Recovery.NEW_VAULT_TITLE) },
            text = { Text(VaultCopy.Recovery.NEW_VAULT_BODY) },
            confirmButton = {
                TextButton({
                    confirmNewVault = false
                    starting = true
                    say("")
                    VaultStore.startNewVault(context) { started ->
                        starting = false
                        say(if (started) VaultCopy.Recovery.STARTED else VaultCopy.Recovery.START_FAILED)
                        reload()
                    }
                }) { Text(VaultCopy.Recovery.NEW_VAULT_CONFIRM) }
            },
            dismissButton = { TextButton({ confirmNewVault = false }) { Text(VaultCopy.CANCEL) } },
        )
    }
}

/** The earlier vault's entries, while any are left: moved one prompt each, or said to be lost for good. */
@Composable
private fun LegacyMoveRow(status: VaultStatus, ops: VaultScreenOps, reload: () -> Unit) {
    var moveStatus by remember { mutableStateOf("") }
    val legacy = status.legacy
    if (legacy == 0 && moveStatus.isEmpty()) return
    Panel {
        if (legacy > 0 && status.legacyLost) {
            Text(VaultCopy.legacyLost(legacy))
            Text(VaultCopy.LEGACY_LOST_BODY, color = colors.onSurfaceVariant)
        } else if (legacy > 0) {
            Text(VaultCopy.moveTitle(legacy))
            Text(VaultCopy.MOVE_BODY, color = colors.onSurfaceVariant)
            Primary(VaultCopy.moveButton(legacy), enabled = !ops.busy) {
                moveStatus = ""
                ops.moveLegacy { sentence ->
                    moveStatus = sentence
                    reload()
                }
            }
        }
        if (moveStatus.isNotEmpty()) Text(moveStatus)
    }
}

/**
 * The saved logins and cards (EntryList), a login or card form in their place, or Groups agents can use. Every
 * finished operation reloads the status. A save takes one biometric; an edit took one to read the entry and takes
 * one more to save it. A save that did not happen keeps the form open with its sentence; a conflict or a gone entry
 * closes it with FSB's copy.
 */
@Composable
private fun EntrySection(
    status: VaultStatus,
    ops: VaultScreenOps,
    mode: EntryMode,
    setMode: (EntryMode) -> Unit,
    say: (String) -> Unit,
    reload: () -> Unit,
) {
    var kind by remember { mutableStateOf(VaultKind.Login) }
    var formError by remember(mode) { mutableStateOf("") }
    val back = { setMode(EntryMode.List) }
    fun done(sentence: String, savedKind: VaultKind) {
        say(sentence)
        kind = savedKind
        setMode(EntryMode.List)
    }
    fun edited(result: EditResult?, stop: String?, updated: String, savedKind: VaultKind) {
        when {
            stop != null -> formError = stop
            result == EditResult.Updated -> done(updated, savedKind)
            result == EditResult.Conflict -> done(VaultCopy.CONFLICT, savedKind)
            else -> done(VaultCopy.GONE, savedKind)
        }
        reload()
    }
    when (val current = mode) {
        EntryMode.List -> EntryList(status, ops, kind, { kind = it }, say, reload,
            onAdd = { setMode(if (it == VaultKind.Login) EntryMode.AddLogin else EntryMode.AddCard) },
            onEdit = { setMode(EntryMode.Edit(it)) })
        EntryMode.AddLogin -> LoginForm(null, status.groups, ops.busy, formError, onSave = { ok, groupId ->
            formError = ""
            val input = ok.value
            ops.operate(VaultCopy.SAVE_PROMPT, input.title ?: input.app.orEmpty(), "saved", write = true,
                op = VaultOps.addLogin(input, groupId)) { _, stop ->
                if (stop != null) formError = stop else done(VaultCopy.LOGIN_SAVED, VaultKind.Login)
                reload()
            }
        }, onCancel = back)
        EntryMode.AddCard -> CardForm(null, status.groups, ops.busy, formError, onSave = { ok, groupId ->
            formError = ""
            val input = ok.value
            ops.operate(VaultCopy.SAVE_PROMPT, input.nickname ?: VaultCopy.CARD, "saved", write = true,
                op = VaultOps.addCard(input, groupId)) { _, stop ->
                if (stop != null) formError = stop else done(VaultCopy.CARD_SAVED, VaultKind.Card)
                reload()
            }
        }, onCancel = back)
        is EntryMode.Edit -> {
            val draft = current.draft
            if (draft.kind == VaultKind.Login) {
                LoginForm(draft, status.groups, ops.busy, formError, onSave = { ok, groupId ->
                    formError = ""
                    ops.operate(VaultCopy.SAVE_PROMPT, draft.title, "updated", write = true,
                        op = VaultOps.edit(draft.id, ok.value, null, groupId, draft.modified)) { result, stop ->
                        edited(result, stop, VaultCopy.LOGIN_UPDATED, VaultKind.Login)
                    }
                }, onCancel = back)
            } else {
                CardForm(draft, status.groups, ops.busy, formError, onSave = { ok, groupId ->
                    formError = ""
                    ops.operate(VaultCopy.SAVE_PROMPT, draft.nickname.ifEmpty { VaultCopy.CARD }, "updated", write = true,
                        op = VaultOps.edit(draft.id, null, ok.value, groupId, draft.modified)) { result, stop ->
                        edited(result, stop, VaultCopy.CARD_UPDATED, VaultKind.Card)
                    }
                }, onCancel = back)
            }
        }
        EntryMode.Groups -> GroupsScreen(status.groups, status.denied, status.total > 0 || status.entries.isNotEmpty(), ops, say,
            reload, onDone = back)
    }
}
