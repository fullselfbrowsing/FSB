package com.fullselfbrowsing.phone.shell

import android.content.Context
import android.os.CancellationSignal
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.activity.result.ActivityResultLauncher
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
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
import com.fullselfbrowsing.phone.BuildConfig
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.vault.BackupNudge
import com.fullselfbrowsing.phone.vault.DevicePinStatus
import com.fullselfbrowsing.phone.vault.DevicePinUse
import com.fullselfbrowsing.phone.vault.EditResult
import com.fullselfbrowsing.phone.vault.EntryDraft
import com.fullselfbrowsing.phone.vault.IndexEntry
import com.fullselfbrowsing.phone.vault.IndexGroup
import com.fullselfbrowsing.phone.vault.LockState
import com.fullselfbrowsing.phone.vault.PhoneVault
import com.fullselfbrowsing.phone.vault.PinArm
import com.fullselfbrowsing.phone.vault.PinResult
import com.fullselfbrowsing.phone.vault.PromptGap
import com.fullselfbrowsing.phone.vault.VaultFile
import com.fullselfbrowsing.phone.vault.VaultIndex
import com.fullselfbrowsing.phone.vault.VaultKind
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultModel
import com.fullselfbrowsing.phone.vault.VaultOps
import com.fullselfbrowsing.phone.vault.VaultRecovery
import com.fullselfbrowsing.phone.vault.VaultStore
import com.fullselfbrowsing.phone.vault.VaultSwitches
import com.fullselfbrowsing.phone.vault.VaultTabKey
import com.fullselfbrowsing.phone.vault.WrapKind
import com.fullselfbrowsing.phone.vault.authenticateVault
import com.fullselfbrowsing.phone.vault.needsBackup
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.File
import java.text.DateFormat
import java.util.Date
import javax.crypto.Cipher
import kotlin.coroutines.resume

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
    /** Whether the owner turned on fingerprint unlock of the tab (amendment 18). */
    val biometric: Boolean = false,
    /** Whether a strong biometric is enrolled and usable now, so the switch can be turned on. */
    val biometricAvailable: Boolean = false,
    /** Changes to the vault file since the last export (FSB's changesSinceExport), for the backup nudge. */
    val backupChanges: Int = 0,
    /** A reader failed, so part of this status is the last one's, or a default. The tab says so. */
    val unreadable: Boolean = false,
    /**
     * total cannot be trusted: the index is missing while the vault file is there (an index commit that failed after
     * a write, rebuilt only by the next operation), or it could not be read at all. The delete confirms then say
     * every saved entry rather than a count of 0.
     */
    val countUnknown: Boolean = false,
    /** Which Keystore key wraps the stored vault key: Biometric until the one-time update, Unlocked after it. */
    val wrapKind: WrapKind = WrapKind.None,
    /** Whether the phone has a secure screen lock, which the updated vault's key needs (A-03). */
    val screenLock: Boolean = true,
    /**
     * The live Lock screen PIN entries' ids, from the same index (VaultIndex.devicePins, quick task 261216-tr0): ids
     * only, never a value. Empty for an index from before they were kept, until the next open rebuilds it.
     */
    val devicePins: List<String> = emptyList(),
    /** The same index's one Boolean: whether FSB can use the one entry (VaultIndex.devicePinUsable), never its value. */
    val devicePinUsable: Boolean? = null,
    /** The locked-usable copy's side, debug builds only (VaultStore.devicePinUse): whether FSB would type it now. */
    val devicePinUse: DevicePinUse = DevicePinUse(),
)

/**
 * What the tab's status reads, one reader for each part, so a test can make any of them throw. Each may touch prefs,
 * files or the Keystore, so none runs on the main thread.
 */
internal interface StatusReaders {
    fun index(): VaultIndex
    fun legacy(): Int
    fun recovery(): VaultRecovery.Step
    fun legacyLost(): Boolean
    fun switches(): VaultSwitches
    fun denied(): Set<String>
    fun backupAt(): Long
    fun backupChanges(): Int
    fun pinLength(): Int
    fun biometric(): Boolean
    fun biometricAvailable(): Boolean
    fun hasFile(): Boolean
    fun wrapKind(): WrapKind
    fun screenLock(): Boolean

    /** The Lock screen PIN copy's side (quick task 261216-tr0, review 2B WR-05); nothing in a release build. */
    fun devicePinUse(): DevicePinUse = DevicePinUse()
}

/** The phone's readers: the plaintext index and the prefs, the earlier vault, and the two Keystore keys. */
internal fun statusReaders(context: Context): StatusReaders = object : StatusReaders {
    override fun index(): VaultIndex = VaultStore.index(context)
    override fun legacy(): Int = PhoneVault(context).entries().size
    override fun recovery(): VaultRecovery.Step = VaultStore.recoveryStep(context)
    override fun legacyLost(): Boolean = VaultStore.legacyLost(context)
    override fun switches(): VaultSwitches = VaultStore.switches(context)
    override fun denied(): Set<String> = VaultStore.denied(context)
    override fun backupAt(): Long = VaultStore.prefs(context).getLong(VaultIndex.BACKUP_AT, 0L)
    override fun backupChanges(): Int = VaultStore.prefs(context).getInt(VaultIndex.BACKUP_CHANGES, 0)
    override fun pinLength(): Int = VaultLock.pinLength(context)
    override fun biometric(): Boolean = VaultLock.biometricOn(context)
    override fun biometricAvailable(): Boolean = VaultTabKey.available(context)
    override fun hasFile(): Boolean = File(context.filesDir, VaultFile.NAME).exists()
    override fun wrapKind(): WrapKind = VaultStore.wrapKind(context)
    override fun screenLock(): Boolean = VaultStore.screenLock(context)
    override fun devicePinUse(): DevicePinUse = if (BuildConfig.DEBUG) VaultStore.devicePinUse(context) else DevicePinUse()
}

/**
 * Reads the tab's status: the plaintext index, read once, and the prefs. Not on the main thread. total counts every
 * entry in the file, the Recycle Bin's included, or the listed entries for an index written before it was kept.
 *
 * Never throws, since it runs inside the tab's produceState, where an exception would take the app down with it, on
 * every visit. A reader that fails gives what the last status said; with no last status, a default that keeps every
 * way out in reach (Forgot PIN while Locked, Delete vault while Unlocked), and unreadable says so.
 */
internal fun loadVaultStatus(readers: StatusReaders, last: VaultStatus?): VaultStatus {
    var failed = false
    fun <T> read(kept: T, reader: () -> T): T = try {
        reader()
    } catch (_: Exception) {
        failed = true
        kept
    }
    val index = read<VaultIndex?>(null) { readers.index() }
    val entries = index?.ownerEntries() ?: last?.entries.orEmpty()
    return VaultStatus(
        entries = entries,
        total = if (index != null) maxOf(index.total, entries.size) else last?.total ?: entries.size,
        legacy = read(last?.legacy ?: 0) { readers.legacy() },
        recovery = read(last?.recovery ?: VaultRecovery.Step.None) { readers.recovery() },
        legacyLost = read(last?.legacyLost ?: false) { readers.legacyLost() },
        switches = read(last?.switches ?: VaultSwitches(agentLogins = true, agentCards = true)) { readers.switches() },
        denied = read(last?.denied ?: emptySet()) { readers.denied() },
        backupAt = read(last?.backupAt ?: 0L) { readers.backupAt() },
        pinLength = read(last?.pinLength ?: 0) { readers.pinLength() },
        groups = index?.groups ?: last?.groups.orEmpty(),
        biometric = read(last?.biometric ?: false) { readers.biometric() },
        biometricAvailable = read(last?.biometricAvailable ?: false) { readers.biometricAvailable() },
        backupChanges = read(last?.backupChanges ?: 0) { readers.backupChanges() },
        // An index never written (EMPTY has no digest) beside a file that exists counts nothing, and neither does an
        // index that could not be read with no last status to go on.
        countUnknown = when {
            index == null -> last?.countUnknown ?: true
            index.digest.isNotEmpty() -> false
            else -> read(last?.countUnknown ?: true) { readers.hasFile() }
        },
        wrapKind = read(last?.wrapKind ?: WrapKind.None) { readers.wrapKind() },
        screenLock = read(last?.screenLock ?: true) { readers.screenLock() },
        devicePins = index?.devicePins ?: last?.devicePins.orEmpty(),
        devicePinUsable = if (index != null) index.devicePinUsable else last?.devicePinUsable,
        devicePinUse = read(last?.devicePinUse ?: DevicePinUse()) { readers.devicePinUse() },
        unreadable = failed,
    )
}

/** The import or export screen, open in place of the Unlocked tab's body. */
private enum class Transfer { Import, Export }

/** What the Unlocked tab shows below its settings: the list, a form, or the groups screen. */
private sealed interface EntryMode {
    data object List : EntryMode
    data object AddLogin : EntryMode
    data object AddCard : EntryMode
    data class Edit(val draft: EntryDraft) : EntryMode
    data object Groups : EntryMode

    /** The Lock screen PIN form, debug builds only: id is the entry it changes, null to add one. */
    data class DevicePin(val id: String?) : EntryMode
}

/**
 * The control panel's Vault tab (D-02, D-04). While it is shown, its activity's window stays out of every capture,
 * and it counts in VaultSurface while that activity is started, so the agent is refused while it shows. A PIN, or the
 * optional fingerprint unlock, locks it (VaultLock); that is the vault's one door. Once the vault is updated, its
 * operations through VaultScreenOps ask for nothing more; a vault not yet updated still asks for one biometric per
 * operation, and the update card offers the one-time update. Each visit sweeps the earlier key when nothing needs it.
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
    // fsb.phone.vault.aes goes once no version-1 key or readable earlier entry needs it (A-01), on the vault thread.
    LaunchedEffect(Unit) { VaultStore.sweepOldKey(context) }
    val lock by VaultLock.state.collectAsState()
    val unlocked = lock == LockState.Unlocked
    // A new set of operations each time the tab unlocks. Locking closes the old one: its prompt is cancelled and
    // no move or save it started asks again. It keeps the lock generation it opened in, since a lock in onStop moves
    // that at once while the close waits for the activity to start again (review 2 WR-03).
    val ops = remember(activity, unlocked) { VaultScreenOps(activity, VaultLock.generation) }
    DisposableEffect(ops) { onDispose { ops.close() } }
    var version by remember { mutableIntStateOf(0) }
    // The loader never throws; the catch is for anything around it, so nothing escapes this effect. A failed load
    // keeps the last status.
    val status by produceState<VaultStatus?>(null, version, lock) {
        val last = value
        value = try {
            withContext(Dispatchers.IO) { loadVaultStatus(statusReaders(context), last) }
        } catch (stop: CancellationException) {
            throw stop
        } catch (_: Exception) {
            last
        }
    }
    // Each line keeps the lock generation it was said in, and shows only while that generation holds: "Vault
    // unlocked" does not outlive the unlock it reported.
    var said by remember { mutableStateOf(Said("", VaultLock.generation)) }
    val reload: () -> Unit = { version++ }
    // Quick task 261216-tr0, plan 2 (P-09): each unlock of a debug build opens the vault file once, with no prompt and
    // no change, so the locked-usable copy of the Lock screen PIN follows the file and a stale index is rebuilt.
    LaunchedEffect(unlocked) { if (unlocked && BuildConfig.DEBUG) VaultStore.reconcileDevicePin(context) { reload() } }
    val say = { text: String -> said = Said(text, VaultLock.generation) }
    DisposableEffect(activity) {
        // A lock while already Locked (a leave) changes no state, so nothing recomposes: a return drops the old line.
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_START && said.generation != VaultLock.generation) said = Said("", VaultLock.generation)
        }
        activity.lifecycle.addObserver(observer)
        onDispose { activity.lifecycle.removeObserver(observer) }
    }
    // Above the lock states, so Setup's Import .kdbx survives the unlock that setting up causes. Any lock closes it.
    var transfer by remember { mutableStateOf<Transfer?>(null) }
    LaunchedEffect(lock) { if (lock != LockState.Unlocked) transfer = null }
    // The save picker lives here too, so an answer that comes back after a lock still deletes its document.
    val exportPicker = rememberExportPicker(say) {
        transfer = null
        reload()
    }

    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(VaultCopy.TITLE, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
        Badge(VaultCopy.BETA)
    }
    Text(VaultCopy.INTRO, color = colors.onSurfaceVariant)
    StatusCard(lock)
    val message = said.text.takeIf { said.generation == VaultLock.generation }.orEmpty()
    if (message.isNotEmpty()) Text(message)
    val current = status
    if (current?.unreadable == true) Text(VaultCopy.STATUS_UNREADABLE, color = colors.onSurfaceVariant)
    when (lock) {
        LockState.Checking -> Unit
        LockState.NotSetUp -> SetupState(current, say, reload) { transfer = Transfer.Import }
        LockState.Locked -> if (current != null) LockedState(current, say, reload)
        LockState.Unlocked -> if (current != null) {
            UnlockedState(current, ops, transfer, { transfer = it }, exportPicker, say, reload)
        }
    }
}

/** A line under the status card, and the lock generation it was said in. */
private class Said(val text: String, val generation: Int)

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

/** A PIN row's label, then its six boxes (amendment 17). */
@Composable
private fun PinRow(label: String, value: String, enabled: Boolean, onFull: (String) -> Unit = {}, change: (String) -> Unit) {
    Text(label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
    PinBoxes(label, VaultLock.LENGTH, value, change, enabled, onFull)
}

/**
 * Setup: Enter PIN and Confirm PIN, 6 digits each (amendment 17), then Set Up Vault. Nothing is sent before the
 * button is pressed, and a full Confirm row does not submit. FSB's order: a short Enter row, then a short Confirm
 * row (its digits kept), then a mismatch, which clears Confirm. "Import a KeePass database" sets the same PIN up
 * the same way, then opens the import screen in the vault it just unlocked. Both arm the backup nudge, as FSB's do.
 */
@Composable
private fun SetupState(status: VaultStatus?, say: (String) -> Unit, reload: () -> Unit, onImport: () -> Unit) {
    val context = LocalContext.current
    val length = VaultLock.LENGTH
    var pin by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }

    fun setUp(thenImport: Boolean) {
        if (working) return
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
                    if (ok) BackupNudge.armed = true
                    if (ok && thenImport && VaultLock.state.value == LockState.Unlocked) onImport()
                    reload()
                }
            }
        }
    }

    PinRow(VaultCopy.ENTER_PIN, pin, !working) { pin = it; error = "" }
    PinRow(VaultCopy.CONFIRM_PIN, confirm, !working) { confirm = it; error = "" }
    if (error.isNotEmpty()) Text(error, color = dangerHue())
    Text(VaultCopy.SETUP_HELPER, color = colors.onSurfaceVariant)
    Text(VaultCopy.SETUP_RECOVER, color = colors.onSurfaceVariant)
    if (status != null && status.total + status.legacy > 0) Text(VaultCopy.SETUP_EXISTING, color = colors.onSurfaceVariant)
    Primary(if (working) VaultCopy.CREATING else VaultCopy.SET_UP, enabled = !working) { setUp(thenImport = false) }
    Text(VaultCopy.IMPORT_HEADING, fontWeight = FontWeight.SemiBold)
    Secondary(VaultCopy.IMPORT_KDBX) { setUp(thenImport = true) }
}

/**
 * Locked: the boxes submit on the last digit, and Unlock Vault submits a PIN typed before the tab was ready. A wrong
 * PIN says how many tries are left; with none left, the wait counts down. With fingerprint unlock on, its prompt and
 * button sit beside the PIN, which stays usable throughout. Forgot PIN deletes the vault.
 */
@Composable
private fun LockedState(status: VaultStatus, say: (String) -> Unit, reload: () -> Unit) {
    val context = LocalContext.current
    val length = VaultLock.LENGTH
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

    PinRow(VaultCopy.UNLOCK_LABEL, pin, !working && waiting == 0L, onFull = ::submit) { pin = it; error = "" }
    if (waiting > 0) Text(VaultCopy.wait(waiting), color = dangerHue())
    else if (error.isNotEmpty()) Text(error, color = dangerHue())
    Text(VaultCopy.LOCKED_HELPER, color = colors.onSurfaceVariant)
    Primary(if (working) VaultCopy.UNLOCKING else VaultCopy.UNLOCK, enabled = !working && waiting == 0L) { submit(pin) }
    // A PIN wait does not stop the fingerprint.
    if (status.biometric) FingerprintUnlock(say, reload)
    TextButton({ confirmReset = true }, enabled = !working) { Text(VaultCopy.FORGOT) }
    if (confirmReset) {
        AlertDialog(
            onDismissRequest = { confirmReset = false },
            title = { Text(VaultCopy.RESET_TITLE) },
            text = { Text(VaultCopy.resetBody((status.total + status.legacy).takeUnless { status.countUnknown })) },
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
 * the earlier vault's entries, then forgets the PIN and the fingerprint unlock setting, and deletes the tab key. No
 * biometric: the owner may always delete their own vault.
 */
private fun wipeVault(context: Context, success: String, done: (String) -> Unit) {
    VaultStore.resetVault(context) { wiped ->
        if (!wiped) return@resetVault done(VaultCopy.FAILED)
        VaultLock.forget(context) { forgot ->
            VaultTabKey.deleteLater()
            done(if (forgot) success else VaultCopy.FAILED)
        }
    }
}

/**
 * The tab's own fingerprint prompts, for the whole process. settled is the lock generation that needs no prompt
 * opening by itself any more: one already opened for it, or the owner pressed Lock Vault. Every lock moves the
 * generation, so the next lock opens one again. When the last prompt closed, these or the operations', is
 * VaultScreenOps.promptClosedAt, which PromptGap reads.
 */
private object TabPrompt {
    @Volatile var settled = -1
}

/**
 * The update card's own prompt, for the whole process: settled is the lock generation whose update prompt needs no
 * opening by itself any more: one already opened for it, or one came back while it was current. So it opens once per
 * unlock, and after a cancel only from the card's button. A prompt that stopped the screen made a new lock, and its
 * return settles that one too, so the unlock after it shows the button, not the prompt again (review WR-03).
 */
private object UpdatePrompt {
    @Volatile var settled = -1
}

/** What one prompt over the tab key came to. Authorized holds the cipher the prompt released, for the proof. */
private sealed interface KeyPrompt {
    class Authorized(val cipher: Cipher) : KeyPrompt {
        override fun toString(): String = "Authorized"
    }

    data object Cancelled : KeyPrompt

    /** The tab key is missing, or a new enrollment invalidated it. No prompt opened. */
    data object Changed : KeyPrompt

    /** The Keystore or the prompt failed. Nothing changed. */
    data object NotNow : KeyPrompt

    /** The tab locked, unlocked or was left before the prompt could open. */
    data object Stale : KeyPrompt
}

/**
 * Fingerprint unlock on the Locked tab, while the owner has it on (amendment 18). The prompt opens by itself once per
 * lock, when the app is in front with the tab Locked; after the owner cancels it, it waits for the next lock. "Unlock
 * with fingerprint" opens it at any time, a PIN wait included, and the PIN boxes stay usable. Its negative button is
 * "Use PIN". The lock generation is read before the prompt opens, and a success unlocks only while it is unchanged.
 * A tab key a new enrollment invalidated turns the setting off and says so, and no prompt opens.
 */
@Composable
private fun FingerprintUnlock(say: (String) -> Unit, reload: () -> Unit) {
    val activity = LocalActivity.current as? ComponentActivity ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var prompting by remember { mutableStateOf(false) }
    var changed by remember { mutableStateOf(false) }

    fun open(since: Long) {
        if (prompting || changed) return
        val started = VaultLock.generation
        TabPrompt.settled = started
        prompting = true
        scope.launch {
            try {
                // The setting again, from the prefs: the owner may have turned it off before the status caught up.
                if (!withContext(Dispatchers.IO) { VaultLock.biometricOn(context) }) return@launch
                val step = tabKeyPrompt(activity, started, LockState.Locked, since, fresh = false,
                    title = VaultCopy.BIOMETRIC_UNLOCK_TITLE, detail = VaultCopy.CARD_TITLE, negative = VaultCopy.USE_PIN)
                // The prompt showed and the generation moved under it. If the prompt itself stopped the screen
                // (RESEARCH A7, unverified on a phone), the return would open it again, and again: the generation that
                // stop made is settled, so the owner reaches the PIN boxes, and the button still opens it.
                if ((step is KeyPrompt.Authorized || step == KeyPrompt.Cancelled) && VaultLock.generation != started) {
                    TabPrompt.settled = VaultLock.generation
                }
                when (step) {
                    is KeyPrompt.Authorized -> {
                        // The proof is a Keystore call, so it runs on the key's own thread, never on main.
                        val proved = withContext(VaultTabKey.thread) { VaultTabKey.proved(step.cipher) }
                        when {
                            proved && VaultLock.unlockByBiometric(context, started) -> say(VaultCopy.VAULT_UNLOCKED)
                            // The tab locked again, or was unlocked, while the prompt was up: a stale success is silent.
                            VaultLock.generation != started || VaultLock.state.value != LockState.Locked -> Unit
                            // The owner touched the sensor and the Keystore refused the proof: say so, and point at the PIN.
                            else -> say(VaultCopy.BIOMETRIC_NOT_NOW)
                        }
                    }
                    KeyPrompt.Changed -> {
                        changed = true
                        VaultTabKey.deleteLater()
                        VaultLock.setBiometric(context, false) { reload() }
                        say(VaultCopy.BIOMETRIC_CHANGED)
                    }
                    KeyPrompt.NotNow -> say(VaultCopy.BIOMETRIC_NOT_NOW)
                    KeyPrompt.Cancelled, KeyPrompt.Stale -> Unit
                }
            } finally {
                prompting = false
            }
            // A return while this one was in flight found it prompting and opened nothing: open the prompt that lock
            // is owed now, once, since open settles the generation it opens for.
            if (VaultLock.generation != TabPrompt.settled && VaultLock.state.value == LockState.Locked &&
                activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
            ) {
                open(SystemClock.uptimeMillis())
            }
        }
    }

    val openNow by rememberUpdatedState(newValue = { since: Long -> open(since) })
    DisposableEffect(activity) {
        // addObserver replays ON_RESUME when the app is already in front, so the tab turning Locked on screen counts.
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && VaultLock.generation != TabPrompt.settled) {
                openNow(SystemClock.uptimeMillis())
            }
        }
        activity.lifecycle.addObserver(observer)
        onDispose { activity.lifecycle.removeObserver(observer) }
    }
    if (!changed) {
        Secondary(VaultCopy.BIOMETRIC_UNLOCK) {
            say("")
            open(VaultScreenOps.promptClosedAt)
        }
    }
}

/**
 * One prompt over the tab key. The key work runs on the key's own thread: [fresh] makes a new key first, to turn
 * the switch on; otherwise a missing key, or one a new enrollment invalidated, is Changed and no prompt opens. The
 * prompt waits for PromptGap after [since], and opens only while the lock is still [expected] at generation
 * [started]. Cancelling the caller's scope closes it.
 */
private suspend fun tabKeyPrompt(
    activity: ComponentActivity,
    started: Int,
    expected: LockState,
    since: Long,
    fresh: Boolean,
    title: String,
    detail: String,
    negative: String,
): KeyPrompt {
    val cipher: Cipher? = try {
        withContext(VaultTabKey.thread) {
            if (fresh) VaultTabKey.create()
            // Null for a missing key and for one a new enrollment invalidated, so no probe begins a second operation.
            VaultTabKey.cipher()
        }
    } catch (stop: CancellationException) {
        throw stop
    } catch (_: Exception) {
        return KeyPrompt.NotNow
    }
    if (cipher == null) return if (fresh) KeyPrompt.NotNow else KeyPrompt.Changed
    awaitPromptGap(activity, since)
    if (VaultLock.generation != started || VaultLock.state.value != expected) return KeyPrompt.Stale
    val authenticated = try {
        prompt(activity, title, detail, cipher, negative)
    } finally {
        VaultScreenOps.promptClosedAt = SystemClock.uptimeMillis()
    }
    return if (authenticated == null) KeyPrompt.Cancelled else KeyPrompt.Authorized(authenticated)
}

/**
 * authenticateVault as a suspend call: the cipher the prompt released, or null on a cancel, an error or the negative
 * button. Cancelling the caller cancels the prompt.
 */
private suspend fun prompt(activity: ComponentActivity, title: String, detail: String, cipher: Cipher, negative: String): Cipher? =
    suspendCancellableCoroutine { waiting ->
        val signal = CancellationSignal()
        // While it is open, a touch on it is not the owner taking over from the agent (VaultSurface.prompting).
        val shown = VaultSurface.promptOpened()
        waiting.invokeOnCancellation {
            shown()
            signal.cancel()
        }
        var answered = false
        val answer = { authenticated: Cipher? ->
            shown()
            if (!answered) {
                answered = true
                if (waiting.isActive) waiting.resume(authenticated)
            }
        }
        try {
            authenticateVault(activity, title, detail, cipher, signal, negative) { answer(it) }
        } catch (_: Exception) {
            answer(null)
        }
    }

/**
 * Waits until the next prompt may open, as VaultScreenOps.afterPromptCloses does: the screen has its window focus
 * back and PromptGap.MIN_MS have passed since [since], or PromptGap.MAX_MS have whatever the focus. Uptime ms.
 */
private suspend fun awaitPromptGap(activity: ComponentActivity, since: Long) {
    while (!PromptGap.ready(activity.hasWindowFocus(), SystemClock.uptimeMillis() - since)) delay(PromptGap.POLL_MS)
}

/**
 * Unlocked, in FSB's order: the helper and the update card (or the screen-lock line), Groups agents can use with
 * Import .kdbx and Export .kdbx, Lock Vault, Change PIN, Delete vault, what agents see, the two switches, the backup
 * nudge and line, then the recovery panel, the earlier vault's move and the saved entries, or the form or groups
 * screen in their place. An open import or export screen takes the place of all of it but the helper and the card.
 * Import, Export and the nudge need a vault the key still opens: once its key is gone, or its stored key is in a form
 * this version cannot read, none of them shows.
 */
@Composable
private fun UnlockedState(
    status: VaultStatus,
    ops: VaultScreenOps,
    transfer: Transfer?,
    setTransfer: (Transfer?) -> Unit,
    exportPicker: ActivityResultLauncher<String>,
    say: (String) -> Unit,
    reload: () -> Unit,
) {
    val context = LocalContext.current
    var changing by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    var mode by remember { mutableStateOf<EntryMode>(EntryMode.List) }
    // Import, Export and the nudge need a vault this version opens: not one whose key is gone, nor one stored in a
    // form it cannot read (review IN-02).
    val canTransfer = status.recovery != VaultRecovery.Step.OfferNewVault && status.wrapKind != WrapKind.Unknown
    // An import asked for from Setup while recovery offers a new vault is dropped here, not opened later unasked.
    LaunchedEffect(canTransfer) { if (!canTransfer) setTransfer(null) }
    Text(VaultCopy.UNLOCKED_HELPER, color = colors.onSurfaceVariant)
    KeyUpdate(status, ops, say, reload)
    if (canTransfer && transfer != null) {
        when (transfer) {
            Transfer.Import -> ImportPanel(status, ops, say, reload) { setTransfer(null) }
            Transfer.Export -> ExportPanel(ops, exportPicker) { setTransfer(null) }
        }
        return
    }
    fun open(next: Transfer) {
        if (ops.busy) return
        say("")
        mode = EntryMode.List
        setTransfer(next)
    }
    Secondary(VaultCopy.GROUPS) {
        if (!ops.busy) {
            say("")
            mode = EntryMode.Groups
        }
    }
    if (canTransfer) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Secondary(VaultCopy.IMPORT_KDBX, Modifier.weight(1f)) { open(Transfer.Import) }
            Secondary(VaultCopy.EXPORT_KDBX, Modifier.weight(1f)) { open(Transfer.Export) }
        }
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Secondary(VaultCopy.LOCK, Modifier.weight(1f)) {
            VaultLock.lock()
            // The owner locked it: the fingerprint prompt does not open by itself for this lock.
            TabPrompt.settled = VaultLock.generation
            say(VaultCopy.VAULT_LOCKED)
        }
        Secondary(VaultCopy.CHANGE_PIN, Modifier.weight(1f)) {
            say("")
            changing = !changing
        }
    }
    if (changing) ChangePinPanel(say, close = { changing = false }, reload = reload)
    if (status.pinLength > 0) FingerprintSwitch(status, ops, say, reload)
    if (status.recovery != VaultRecovery.Step.OfferNewVault) {
        TextButton({ say(""); confirmDelete = true }, enabled = !deleting && !ops.busy) {
            Text(VaultCopy.DELETE_VAULT, color = dangerHue())
        }
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(VaultCopy.DELETE_VAULT) },
            text = { Text(VaultCopy.deleteVaultBody((status.total + status.legacy).takeUnless { status.countUnknown })) },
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
    val nudge = canTransfer &&
        needsBackup(BackupNudge.armed, status.backupAt, status.backupChanges, status.total, System.currentTimeMillis())
    BackupLine(status.backupAt, nudge) { open(Transfer.Export) }
    RecoveryPanel(status, ops, say, reload)
    LegacyMoveRow(status, ops, reload)
    EntrySection(status, ops, mode, { mode = it }, say, reload)
}

/**
 * The one-time update of a vault not yet updated (D-04, A-06): a card in FSB's nudge style that opens its one prompt
 * by itself once per unlock, after the tab's own prompt has had its gap (through ops), and again from its button after
 * a cancel. A prompt whose own window stopped the screen, and so locked the tab, does not open by itself again on the
 * unlock after that lock: the button does (review WR-03). Any later lock opens it once more. It stays until the vault
 * is updated. A vault whose key is gone shows the recovery panel instead, with no screen-lock line either: on Android
 * 12 to 14 removing the lock already deleted the key, and setting one again does not bring it back (review IN-06). A
 * stored key this version cannot read gets one line saying so (review IN-02). With no screen lock, it says to set one,
 * since the updated vault's key needs it (A-03).
 */
@Composable
private fun KeyUpdate(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit) {
    if (status.recovery == VaultRecovery.Step.OfferNewVault) return
    // No screen lock and no update helps a vault this version cannot read (review IN-02).
    if (status.wrapKind == WrapKind.Unknown) {
        Panel { Text(VaultCopy.UNKNOWN_VERSION) }
        return
    }
    if (!status.screenLock) {
        Panel { Text(VaultCopy.NO_SCREEN_LOCK) }
        return
    }
    val pending = status.wrapKind == WrapKind.Biometric && status.recovery != VaultRecovery.Step.OfferNewVault
    if (!pending) return
    var updating by remember { mutableStateOf(false) }
    fun update() {
        if (updating || ops.busy) return
        updating = true
        say("")
        ops.updateKey { sentence ->
            updating = false
            // As FingerprintUnlock does: if the prompt stopped the screen (RESEARCH A7, unverified on a phone), that
            // stop locked the tab, and the next unlock would open the prompt again, and again. Whatever it came to, the
            // generation it returned in is settled, so the owner reaches the tab and the button still opens it.
            UpdatePrompt.settled = VaultLock.generation
            say(sentence)
            reload()
        }
    }
    LaunchedEffect(ops) {
        // Settled before the prompt is asked for, so a return while it is up never opens a second one.
        if (UpdatePrompt.settled != VaultLock.generation) {
            UpdatePrompt.settled = VaultLock.generation
            update()
        }
    }
    Panel(border = orange) {
        Text(VaultCopy.UPDATE_TITLE, fontWeight = FontWeight.SemiBold)
        Text(VaultCopy.UPDATE_BODY, color = colors.onSurfaceVariant)
        Primary(VaultCopy.UPDATE_BUTTON, enabled = !updating && !ops.busy) { update() }
    }
}

/**
 * Change PIN: the current PIN, a counted try, then New PIN and Confirm PIN, all 6 digits (amendment 17). It always
 * asks for the PIN, whether or not fingerprint unlock is on. FSB's checks run in order before anything is sent.
 */
@Composable
private fun ChangePinPanel(say: (String) -> Unit, close: () -> Unit, reload: () -> Unit) {
    val context = LocalContext.current
    val length = VaultLock.LENGTH
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }
    var waitUntil by remember { mutableLongStateOf(0L) }
    val waiting = secondsLeft(waitUntil)
    val open = !working && waiting == 0L
    Panel {
        Text(VaultCopy.CHANGE_PIN, fontWeight = FontWeight.SemiBold)
        PinRow(VaultCopy.CURRENT_PIN, current, open) { current = it; error = "" }
        PinRow(VaultCopy.NEW_PIN, next, open) { next = it; error = "" }
        PinRow(VaultCopy.CONFIRM_PIN, confirm, open) { confirm = it; error = "" }
        if (waiting > 0) Text(VaultCopy.wait(waiting), color = dangerHue())
        else if (error.isNotEmpty()) Text(error, color = dangerHue())
        Primary(VaultCopy.CHANGE_PIN, enabled = open) {
            when {
                current.length < length -> error = VaultCopy.allDigits(length)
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

/**
 * "Unlock with fingerprint or face" (amendment 18), off by default and shown only while a PIN is set. Turning it on
 * makes a new tab key and opens one prompt over it; the setting is stored only once the cipher that prompt released
 * proves the fingerprint, and a cancel, a failure or a lock meanwhile deletes the key and leaves it off. Turning it
 * off removes the setting, then the key. While no strong biometric is enrolled it says where to set one up, and can
 * only be turned off. The PIN stays the fallback, and Change PIN and Export still ask for it.
 */
@Composable
private fun FingerprintSwitch(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit) {
    val activity = LocalActivity.current as? ComponentActivity ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var on by remember(status.biometric) { mutableStateOf(status.biometric) }
    var working by remember { mutableStateOf(false) }

    fun turnOn() {
        // The switch's prompt holds the operations' busy, so no Show, Save or move prompt starts beside it.
        if (!ops.claim()) return
        working = true
        say("")
        val started = VaultLock.generation
        scope.launch {
            val proved = try {
                val step = tabKeyPrompt(activity, started, LockState.Unlocked, VaultScreenOps.promptClosedAt, fresh = true,
                    title = VaultCopy.BIOMETRIC_ENABLE_TITLE, detail = VaultCopy.BIOMETRIC_ENABLE_DETAIL, negative = VaultCopy.CANCEL)
                // The proof is a Keystore call, so it runs on the key's own thread, never on main.
                step is KeyPrompt.Authorized && withContext(VaultTabKey.thread) { VaultTabKey.proved(step.cipher) }
            } catch (stop: CancellationException) {
                VaultTabKey.deleteLater()
                throw stop
            } finally {
                ops.release()
            }
            if (proved && VaultLock.generation == started && VaultLock.state.value == LockState.Unlocked) {
                VaultLock.setBiometric(context, true) { ok ->
                    working = false
                    if (ok) {
                        on = true
                        say(VaultCopy.BIOMETRIC_ON)
                    } else {
                        VaultTabKey.deleteLater()
                        say(VaultCopy.NOT_SAVED)
                    }
                    reload()
                }
            } else {
                VaultTabKey.deleteLater()
                working = false
                say(VaultCopy.BIOMETRIC_NOT_ON)
            }
        }
    }

    fun turnOff() {
        working = true
        say("")
        VaultLock.setBiometric(context, false) { ok ->
            working = false
            if (ok) {
                on = false
                VaultTabKey.deleteLater()
                say(VaultCopy.BIOMETRIC_OFF)
            } else {
                say(VaultCopy.NOT_SAVED)
            }
            reload()
        }
    }

    Panel {
        SwitchRow(VaultCopy.BIOMETRIC_SWITCH, on, !working && !ops.busy && (on || status.biometricAvailable)) {
            if (it) turnOn() else turnOff()
        }
        Text(if (status.biometricAvailable) VaultCopy.BIOMETRIC_HELP else VaultCopy.BIOMETRIC_UNAVAILABLE,
            fontSize = 13.sp, color = colors.onSurfaceVariant)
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

/**
 * FSB's backup nudge, when nudge says it is due (needsBackup, amendment 14): "Save a backup now" with Export .kdbx.
 * Then the last export's date, or that there is none. Read only here; the export writes it.
 */
@Composable
private fun BackupLine(backupAt: Long, nudge: Boolean, export: () -> Unit) {
    if (nudge) {
        Panel(border = orange) {
            Text(VaultCopy.BACKUP_NUDGE_TITLE, fontWeight = FontWeight.SemiBold)
            Text(VaultCopy.BACKUP_NUDGE_BODY, color = colors.onSurfaceVariant)
            Secondary(VaultCopy.EXPORT_KDBX) { export() }
        }
    }
    val text = if (backupAt <= 0L) VaultCopy.NO_BACKUP
        else VaultCopy.lastBackup(DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(backupAt)))
    Text(text, fontSize = 13.sp, color = colors.onSurfaceVariant)
}

/**
 * After the vault file's key is gone (4ct WR-04): Start a new vault, behind a confirm that says the locked entries are
 * deleted. Its title names a new fingerprint enrollment only for a vault not yet updated; an updated vault's key is
 * lost another way, such as a removed screen lock (A-05).
 */
@Composable
private fun RecoveryPanel(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit) {
    if (status.recovery != VaultRecovery.Step.OfferNewVault) return
    val context = LocalContext.current
    var confirmNewVault by remember { mutableStateOf(false) }
    var starting by remember { mutableStateOf(false) }
    Panel {
        Text(if (status.wrapKind == WrapKind.Unlocked) VaultCopy.Recovery.PANEL_TITLE_LOST else VaultCopy.Recovery.PANEL_TITLE)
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
                        if (started) {
                            // Amendment 18: a new vault also turns fingerprint unlock off and deletes the tab key.
                            // The PIN stays.
                            VaultLock.setBiometric(context, false) { reload() }
                            VaultTabKey.deleteLater()
                        }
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
 * The saved logins and cards (EntryList), a login or card form in their place, or Groups agents can use. A debug
 * build draws the Lock screen PIN section above the list, and its form in the list's place (quick task 261216-tr0,
 * plan 2); a release build draws neither. Every finished operation reloads the status. On an updated vault a save or an edit asks for nothing; on a vault not yet
 * updated a save takes one biometric, and an edit took one to read the entry and takes one more to save it. A save
 * that did not happen keeps the form open with its sentence; a conflict or a gone entry closes it with FSB's copy.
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
    // Quick task 261216-tr0, D3: a Lock screen PIN save the circuit breaker kept off, until the owner answers.
    var keptOff by remember { mutableStateOf<PinArm?>(null) }
    val back = { setMode(EntryMode.List) }
    fun done(sentence: String, savedKind: VaultKind) {
        say(sentence)
        kind = savedKind
        setMode(EntryMode.List)
    }
    fun edited(result: EditResult?, stop: String?, updated: String, savedKind: VaultKind, conflict: String = VaultCopy.CONFLICT) {
        when {
            stop != null -> formError = stop
            result == EditResult.Updated -> done(updated, savedKind)
            result == EditResult.Conflict -> done(conflict, savedKind)
            else -> done(VaultCopy.GONE, savedKind)
        }
        reload()
    }
    when (val current = mode) {
        EntryMode.List -> {
            // Not while the vault's key is lost: that vault can no longer be opened, so nothing in it is used.
            if (BuildConfig.DEBUG && status.recovery != VaultRecovery.Step.OfferNewVault) DevicePinSection(status.devicePins,
                DevicePinStatus.held(status.devicePins, status.devicePinUsable), status.devicePinUse, ops, say, reload,
                onAdd = { setMode(EntryMode.DevicePin(null)) }, onChange = { setMode(EntryMode.DevicePin(it)) })
            EntryList(status, ops, kind, { kind = it }, say, reload,
                onAdd = { setMode(if (it == VaultKind.Login) EntryMode.AddLogin else EntryMode.AddCard) },
                onEdit = { setMode(EntryMode.Edit(it)) })
        }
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
            // The prompt is SystemUI's, outside this window's capture block: a nickname holding the card's number is
            // never drawn there, as the index and the draft blank one.
            val detail = input.nickname
                ?.takeUnless { VaultModel.holdsCardNumber(it, VaultModel.cardDigits(input.cardNumber.orEmpty())) }
                ?: VaultCopy.CARD
            ops.operate(VaultCopy.SAVE_PROMPT, detail, "saved", write = true,
                op = VaultOps.addCard(input, groupId)) { _, stop ->
                if (stop != null) formError = stop else done(VaultCopy.CARD_SAVED, VaultKind.Card)
                reload()
            }
        }, onCancel = back)
        is EntryMode.Edit -> {
            val draft = current.draft
            // The group goes only when the owner changed it: an untouched select never moves the entry back from
            // wherever it is now.
            if (draft.kind == VaultKind.Login) {
                LoginForm(draft, status.groups, ops.busy, formError, onSave = { ok, groupId ->
                    formError = ""
                    ops.operate(VaultCopy.SAVE_PROMPT, draft.title, "updated", write = true,
                        op = VaultOps.edit(draft.id, ok.value, null, groupId?.takeIf { it != draft.groupId }, draft.modified)) { result, stop ->
                        edited(result, stop, VaultCopy.LOGIN_UPDATED, VaultKind.Login)
                    }
                }, onCancel = back)
            } else {
                CardForm(draft, status.groups, ops.busy, formError, onSave = { ok, groupId ->
                    formError = ""
                    ops.operate(VaultCopy.SAVE_PROMPT, draft.nickname.ifEmpty { VaultCopy.CARD }, "updated", write = true,
                        op = VaultOps.edit(draft.id, null, ok.value, groupId?.takeIf { it != draft.groupId }, draft.modified)) { result, stop ->
                        edited(result, stop, VaultCopy.CARD_UPDATED, VaultKind.Card)
                    }
                }, onCancel = back)
            }
        }
        EntryMode.Groups -> GroupsScreen(status.groups, status.denied, status.total > 0 || status.entries.isNotEmpty(), ops, say,
            reload, onDone = back)
        // The form opens blank and the saved PIN is never read into it. Only this save tells the copy it was the
        // owner's own. After a failed unlock it turns auto-unlock back on only for a different PIN; the same one, or one
        // FSB cannot compare, asks first (D3).
        is EntryMode.DevicePin -> DevicePinForm(current.id != null, ops.busy, formError, onSave = { pin ->
            formError = ""
            ops.operate(VaultCopy.SAVE_PROMPT, VaultCopy.DEVICE_PIN_TITLE, if (current.id == null) "saved" else "updated", write = true,
                op = VaultOps.saveDevicePin(current.id, pin)) { saved, stop ->
                // An Add that finds a PIN already saved says so, never that an item changed (review 2B IN-04).
                edited(saved?.result, stop, VaultCopy.DEVICE_PIN_SAVED, kind, conflict = VaultCopy.DEVICE_PIN_EXISTS)
                if (stop == null && saved?.result == EditResult.Updated && saved.arm in KEPT_OFF) keptOff = saved.arm
            }
        }, onCancel = back)
    }

    // D3: the breaker stays on until the owner, having checked the PIN, chooses Use it anyway. The answer names no digit.
    val kept = keptOff
    if (kept != null) {
        AlertDialog(
            onDismissRequest = { keptOff = null },
            text = { Text(if (kept == PinArm.FailedBefore) VaultCopy.DEVICE_PIN_FAILED_BEFORE else VaultCopy.DEVICE_PIN_CANNOT_TELL) },
            confirmButton = {
                TextButton({
                    keptOff = null
                    ops.operate(VaultCopy.SAVE_PROMPT, VaultCopy.DEVICE_PIN_TITLE, "changed", write = false,
                        op = VaultOps.useDevicePinAnyway()) { arm, stop ->
                        say(stop ?: if (arm == PinArm.Armed) VaultCopy.DEVICE_PIN_IN_USE else VaultCopy.DEVICE_PIN_STILL_OFF)
                        reload()
                    }
                }, enabled = !ops.busy) { Text(VaultCopy.USE_DEVICE_PIN_ANYWAY) }
            },
            dismissButton = { TextButton({ keptOff = null }) { Text(VaultCopy.CANCEL) } },
        )
    }
}

/** What a Lock screen PIN save can come to with the circuit breaker kept on (D3). */
private val KEPT_OFF = setOf(PinArm.FailedBefore, PinArm.Tripped)
