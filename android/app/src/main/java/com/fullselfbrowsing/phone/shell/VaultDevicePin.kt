package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.vault.DevicePinHeld
import com.fullselfbrowsing.phone.vault.DevicePinStatus
import com.fullselfbrowsing.phone.vault.EditResult
import com.fullselfbrowsing.phone.vault.FormCheck
import com.fullselfbrowsing.phone.vault.PinArm
import com.fullselfbrowsing.phone.vault.UnlockLine
import com.fullselfbrowsing.phone.vault.VaultEntryRules
import com.fullselfbrowsing.phone.vault.VaultOps
import com.fullselfbrowsing.phone.vault.VaultStore

/*
 * The phone's own lock screen PIN in the Vault tab: the switch that lets FSB type it, its row in the logins list, and
 * their dialogs. The PIN is one vault entry marked as the phone's own (DevicePinEntry). Agents never see or fill it, and
 * nothing here logs it. The copy the lock screen uses is kept by the vault store, never by this screen.
 */

/** The lock screen PIN dialog that is open over the Vault tab. */
internal sealed interface PinDialog {
    /** The PIN, typed twice: a change of the entry [id], or, with none, the first save, which turns the switch on. */
    data class Enter(val id: String?) : PinDialog

    /** The circuit breaker stayed on after a save or the switch (D3): the owner checks the PIN, then decides. */
    data class KeptOff(val arm: PinArm) : PinDialog

    data class Delete(val id: String) : PinDialog
}

/** What a save, or the switch turned on, can come to with the circuit breaker kept on (D3). */
private val KEPT_OFF = setOf(PinArm.FailedBefore, PinArm.Tripped)

/**
 * "Let the agent unlock this phone" and its line. It is drawn on only while nothing in the vault stops FSB typing the
 * PIN (DevicePinStatus.on), and it acts at once:
 *
 * - On with no PIN saved asks for it. On with one saved stores the switch, then opens the vault once so the
 *   locked-usable copy takes the entry's PIN; a copy that could not be made stores it off again. After a failed unlock
 *   the answer is the owner's, in the dialog that asks.
 * - On while more than one PIN is saved, or one FSB cannot type, changes nothing: the line says what to fix first.
 * - Off stores the switch and removes the copy. The PIN stays in the list.
 *
 * It and Settings' Allow agent to wake phone are one choice, stored together (quick task 261223-30e). [wanted] when that
 * switch sent the owner here: this one is then turned on by itself, once, and [back] is called when it is on. One that
 * could not be turned on stays here with its reason, and goes back once the owner has fixed it.
 */
@Composable
internal fun UnlockSwitch(
    status: VaultStatus,
    ops: VaultScreenOps,
    wanted: Boolean,
    back: () -> Unit,
    open: (PinDialog) -> Unit,
    say: (String) -> Unit,
    reload: () -> Unit,
) {
    val context = LocalContext.current
    val held = DevicePinStatus.held(status.devicePins, status.devicePinUsable)
    val use = status.devicePinUse
    val on = DevicePinStatus.on(held, use)
    // What was just asked for, shown until the status read after it says what it came to.
    var asked by remember(status) { mutableStateOf<Boolean?>(null) }

    fun turnOn() {
        if (held == DevicePinHeld.None) return open(PinDialog.Enter(null))
        if (held != DevicePinHeld.Usable) return
        asked = true
        VaultStore.allowUnlocking(context) { stored ->
            if (!stored) {
                asked = null
                say(VaultCopy.NOT_SAVED)
                return@allowUnlocking
            }
            ops.operate(VaultCopy.SAVE_PROMPT, VaultCopy.DEVICE_PIN_TITLE, VaultAct.Change, write = false,
                op = VaultOps.useDevicePin()) { arm, stop ->
                when (arm) {
                    PinArm.Armed -> reload()
                    PinArm.FailedBefore, PinArm.Tripped -> {
                        asked = null
                        open(PinDialog.KeptOff(arm))
                        reload()
                    }
                    PinArm.NotArmed, null -> VaultStore.stopUnlocking(context) {
                        asked = null
                        say(stop ?: VaultCopy.DEVICE_PIN_STILL_OFF)
                        reload()
                    }
                }
            }
        }
    }

    var begun by remember { mutableStateOf(false) }
    LaunchedEffect(wanted, on, ops.busy) {
        when {
            !wanted -> Unit
            on -> back()
            !begun && !ops.busy -> {
                begun = true
                turnOn()
            }
        }
    }

    Toggle(VaultCopy.SWITCH_UNLOCK, asked ?: on, enabled = !ops.busy && asked == null) { turned ->
        say("")
        if (turned) {
            turnOn()
        } else {
            asked = false
            VaultStore.stopUnlocking(context) { reload() }
        }
    }
    val line = DevicePinStatus.line(held, use)
    Text(VaultCopy.unlockLine(line), fontSize = 13.sp,
        color = if (line == UnlockLine.Plain) colors.onSurfaceVariant else warningHue())
}

/**
 * The lock screen PIN in the logins list: a lock, "Lock screen PIN", "This phone", and Show PIN, Edit and Delete. value
 * is the PIN while Show has it on screen, as the list keeps every shown value: plain text, never selectable or copied,
 * its only semantics the label, so the digits reach no accessibility service and no uiautomator dump.
 */
@Composable
internal fun DevicePinRow(value: String?, idle: Boolean, show: () -> Unit, edit: () -> Unit, delete: () -> Unit) {
    Panel {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(40.dp).background(accentWash(), RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                Icon(painterResource(R.drawable.ic_lock), null, tint = orange)
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(VaultCopy.DEVICE_PIN_TITLE, fontWeight = FontWeight.SemiBold)
                Text(VaultCopy.DEVICE_PIN_WHERE, color = colors.onSurfaceVariant)
            }
        }
        if (value != null) {
            Text(value, Modifier.clearAndSetSemantics { contentDescription = VaultCopy.DEVICE_PIN_SHOWN }, fontFamily = mono,
                fontSize = 16.sp, style = valueStyle())
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(show, enabled = idle || value != null) {
                Text(if (value != null) VaultCopy.HIDE_DEVICE_PIN else VaultCopy.SHOW_DEVICE_PIN)
            }
            TextButton(edit, enabled = idle) { Text(VaultCopy.EDIT) }
            TextButton(delete, enabled = idle) { Text(VaultCopy.REMOVE, color = dangerHue()) }
        }
    }
}

/**
 * The open lock screen PIN dialog, if any. They belong to the tab's own composition, so they keep its capture block.
 * [refuse] closes the first PIN's dialog when the owner does not enter one.
 */
@Composable
internal fun PinDialogs(
    dialog: PinDialog?,
    open: (PinDialog?) -> Unit,
    refuse: () -> Unit,
    ops: VaultScreenOps,
    say: (String) -> Unit,
    reload: () -> Unit,
) {
    when (dialog) {
        null -> Unit
        is PinDialog.Enter -> EnterPin(dialog.id, open, if (dialog.id == null) refuse else ({ open(null) }), ops, say, reload)
        is PinDialog.KeptOff -> KeptOff(dialog.arm, open, ops, say, reload)
        is PinDialog.Delete -> DeletePin(dialog.id, open, ops, say, reload)
    }
}

/**
 * The phone's own PIN, in one secret field and again in a second. It opens blank for a change too: the saved PIN is
 * never read into it.
 *
 * Each field keeps exactly what was typed or pasted: nothing is filtered or cut, so the PIN saved is the PIN entered
 * (review 2A IN-07). While the owner types, VaultEntryRules.devicePinTyping says the rule for anything but ASCII digits
 * or more than 16 of them, and says so when the two entries differ. Save is enabled only once both hold the same 4 to
 * 16 ASCII digits (review 2A WR-03, 2B IN-05), and runs VaultEntryRules.devicePinForm again; only an Ok is saved.
 *
 * The first save stores the switch on before it writes the entry, since the copy is made by that same run (D1). A save
 * that did not happen, or left no copy, stores it off again. A change leaves the switch as it is; after a failed
 * unlock it turns auto-unlock back on only for a different PIN, and the same one, or one FSB cannot compare, asks (D3).
 *
 * Known limit: a Compose text field keeps the typed String, and one more String per keystroke, in heap state nothing can
 * zero before garbage collection. Both fields are cleared after each save and when the dialog closes, the state is
 * plain remember state that is never saved with the screen, and the save hands the value straight to kotpass's
 * protected value.
 */
@Composable
private fun EnterPin(
    id: String?,
    open: (PinDialog?) -> Unit,
    refuse: () -> Unit,
    ops: VaultScreenOps,
    say: (String) -> Unit,
    reload: () -> Unit,
) {
    val context = LocalContext.current
    var pin by remember { mutableStateOf("") }
    var again by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    DisposableEffect(Unit) {
        onDispose {
            pin = ""
            again = ""
            problem = ""
        }
    }
    val busy = saving || ops.busy
    // Read from what is typed, on every change: the rule or the mismatch, and whether Save may run at all.
    val typing = VaultEntryRules.devicePinTyping(pin, again)
    val ready = VaultEntryRules.devicePinForm(pin, again) is FormCheck.Ok

    fun store(value: String) {
        ops.operate(VaultCopy.SAVE_PROMPT, VaultCopy.DEVICE_PIN_TITLE, if (id == null) VaultAct.Save else VaultAct.Update, write = true,
            op = VaultOps.saveDevicePin(id, value)) { saved, stop ->
            val arm = saved?.arm.takeIf { saved?.result == EditResult.Updated }
            fun finish() {
                saving = false
                when {
                    stop != null -> problem = stop
                    arm != null && arm in KEPT_OFF -> {
                        say(VaultCopy.DEVICE_PIN_SAVED)
                        open(PinDialog.KeptOff(arm))
                    }
                    else -> {
                        say(when (saved?.result) {
                            EditResult.Updated -> if (id == null && arm != PinArm.Armed) VaultCopy.DEVICE_PIN_STILL_OFF else VaultCopy.DEVICE_PIN_SAVED
                            // An add that finds a PIN already saved says so, never that an item changed (review 2B IN-04).
                            EditResult.Conflict -> VaultCopy.DEVICE_PIN_EXISTS
                            else -> VaultCopy.GONE
                        })
                        open(null)
                    }
                }
                reload()
            }
            // The first save turned the switch on for this run. Nothing to type, so it goes back off.
            if (id == null && (arm == null || arm == PinArm.NotArmed)) VaultStore.stopUnlocking(context, ::finish) else finish()
        }
    }

    fun save() {
        when (val check = VaultEntryRules.devicePinForm(pin, again)) {
            is FormCheck.Refused -> problem = check.message
            is FormCheck.Ok -> {
                problem = ""
                say("")
                saving = true
                // Both typed values leave the form with every save.
                pin = ""
                again = ""
                if (id != null) return store(check.value)
                VaultStore.allowUnlocking(context) { stored ->
                    if (stored) {
                        store(check.value)
                    } else {
                        saving = false
                        problem = VaultCopy.NOT_SAVED
                    }
                }
            }
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) refuse() },
        title = { Text(if (id == null) VaultCopy.ENTER_DEVICE_PIN else VaultCopy.CHANGE_DEVICE_PIN) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (id == null) Text(VaultCopy.ENTER_DEVICE_PIN_BODY)
                PinField(pin, VaultCopy.DEVICE_PIN_FIELD, !busy) { pin = it; problem = "" }
                PinField(again, VaultCopy.DEVICE_PIN_AGAIN, !busy) { again = it; problem = "" }
                val wrong = problem.ifEmpty { typing.orEmpty() }
                if (wrong.isNotEmpty()) Text(wrong, color = dangerHue())
            }
        },
        confirmButton = { TextButton(::save, enabled = !busy && ready) { Text(VaultCopy.SAVE) } },
        dismissButton = { TextButton(refuse, enabled = !busy) { Text(VaultCopy.CANCEL) } },
    )
}

@Composable
private fun PinField(value: String, label: String, enabled: Boolean, change: (String) -> Unit) {
    SecretField(value, label, VaultCopy.SHOW_DEVICE_PIN, VaultCopy.HIDE_DEVICE_PIN, VaultCopy.DEVICE_PIN_SHOWN, kept = null,
        keyboard = KeyboardType.NumberPassword, enabled = enabled, change = change)
}

/**
 * The breaker stays on until the owner, having checked the PIN, chooses Use it anyway (D3). Cancel leaves auto-unlock
 * off. When FSB could not compare the PIN, Cancel also removes the copy, or the next look would compare the PIN with
 * itself and call it the one that failed.
 */
@Composable
private fun KeptOff(arm: PinArm, open: (PinDialog?) -> Unit, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit) {
    val context = LocalContext.current
    fun leave() {
        open(null)
        if (arm == PinArm.Tripped) VaultStore.stopUnlocking(context) { reload() }
    }
    AlertDialog(
        onDismissRequest = ::leave,
        text = { Text(if (arm == PinArm.FailedBefore) VaultCopy.DEVICE_PIN_FAILED_BEFORE else VaultCopy.DEVICE_PIN_CANNOT_TELL) },
        confirmButton = {
            TextButton({
                open(null)
                ops.operate(VaultCopy.SAVE_PROMPT, VaultCopy.DEVICE_PIN_TITLE, VaultAct.Change, write = false,
                    op = VaultOps.useDevicePinAnyway()) { now, stop ->
                    say(stop ?: if (now == PinArm.Armed) VaultCopy.DEVICE_PIN_IN_USE else VaultCopy.DEVICE_PIN_STILL_OFF)
                    reload()
                }
            }, enabled = !ops.busy) { Text(VaultCopy.USE_DEVICE_PIN_ANYWAY) }
        },
        dismissButton = { TextButton(::leave) { Text(VaultCopy.CANCEL) } },
    )
}

@Composable
private fun DeletePin(id: String, open: (PinDialog?) -> Unit, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit) {
    val context = LocalContext.current
    AlertDialog(
        onDismissRequest = { open(null) },
        text = { Text(VaultCopy.DEVICE_PIN_DELETE_BODY) },
        confirmButton = {
            TextButton({
                open(null)
                ops.operate(VaultCopy.DELETE_PROMPT, VaultCopy.DEVICE_PIN_TITLE, VaultAct.Delete, write = true, op = VaultOps.delete(id)) { gone, stop ->
                    say(stop ?: if (gone == true) VaultCopy.DEVICE_PIN_DELETED else VaultCopy.GONE)
                    // The run already dropped the copy; the switch follows, so an added PIN is used only once asked for.
                    if (gone == true) VaultStore.stopUnlocking(context) { reload() } else reload()
                }
            }, enabled = !ops.busy) { Text(VaultCopy.REMOVE, color = dangerHue()) }
        },
        dismissButton = { TextButton({ open(null) }) { Text(VaultCopy.CANCEL) } },
    )
}
