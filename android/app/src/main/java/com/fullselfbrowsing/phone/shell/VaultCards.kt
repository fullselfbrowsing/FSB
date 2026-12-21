package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.keemobile.kotpass.database.KeePassDatabase
import com.fullselfbrowsing.phone.vault.EntryDraft
import com.fullselfbrowsing.phone.vault.Found
import com.fullselfbrowsing.phone.vault.IndexEntry
import com.fullselfbrowsing.phone.vault.LockState
import com.fullselfbrowsing.phone.vault.OpResult
import com.fullselfbrowsing.phone.vault.VaultKind
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultModel
import com.fullselfbrowsing.phone.vault.VaultOps
import com.fullselfbrowsing.phone.vault.groupedNumber

/** The rows listed before Show more. */
private const val LIST_ROWS = 30

/** FSB's brand name for a card's brand, or its "Unknown". */
internal fun brandLabel(brand: String): String =
    VaultModel.BRAND_LABELS[brand]?.takeIf { brand != "unknown" } ?: VaultCopy.UNKNOWN_BRAND

/**
 * An entry's name on its row, in its delete confirm and in its prompts: its title, or, for an imported login with
 * none, its first app's name, then its username, then "Untitled entry". A card with none is "Card". (FSB falls back
 * to the login's domain; on the phone the app stands in for it.)
 */
internal fun shownTitle(entry: IndexEntry, labels: Map<String, String>): String = when {
    entry.title.isNotEmpty() -> entry.title
    entry.kind == VaultKind.Card -> VaultCopy.CARD
    else -> entry.apps.firstNotNullOfOrNull { app -> labels[app]?.takeIf { it.isNotBlank() } }
        ?: entry.username.ifEmpty { VaultCopy.UNTITLED }
}

/** Whether an entry matches the search: its title, its username or one of its apps' names, ignoring case. */
internal fun entryMatches(entry: IndexEntry, labels: Map<String, String>, query: String): Boolean {
    val needle = query.trim()
    if (needle.isEmpty()) return true
    return entry.title.contains(needle, ignoreCase = true) ||
        entry.username.contains(needle, ignoreCase = true) ||
        entry.apps.any { (labels[it] ?: it).contains(needle, ignoreCase = true) }
}

/** Whether the lock screen PIN's row matches the search: its title, or "This phone". */
internal fun pinMatches(query: String): Boolean {
    val needle = query.trim()
    return VaultCopy.DEVICE_PIN_TITLE.contains(needle, ignoreCase = true) ||
        VaultCopy.DEVICE_PIN_WHERE.contains(needle, ignoreCase = true)
}

/** FSB's card brand badge. */
@Composable
internal fun BrandPill(label: String) {
    Surface(shape = RoundedCornerShape(50), color = colors.surfaceVariant, border = BorderStroke(1.dp, colors.outlineVariant)) {
        Text(label, Modifier.padding(horizontal = 10.dp, vertical = 3.dp), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
    }
}

/**
 * FSB's vault items: Logins and Cards with their counts, the search box, Add login or Add card, FSB's empty states
 * in phone words, and the first LIST_ROWS rows, then Show more. Every row shows the app's icon or a letter tile, and
 * "No app" when it names none; a card adds its brand, last four, expiry and holder. The lock screen PIN, pins, comes
 * first among the logins and counts as one, and its Edit and Delete open the PIN's own dialogs.
 *
 * Show reads one value and displays it for SHOW_MS, 10 s, one at a time, in monospace: never selectable, never copied.
 * A value whose read finished after the tab locked, or locked and opened again, is never drawn; once drawn it is
 * dropped on leaving the tab, on a lock, and when its row is no longer drawn (review 2B IN-09). Edit
 * reads the entry and opens the form, and its save writes it back. Delete asks FSB's confirm first. Once the vault is
 * updated (2026-12-16, quick task 261216-pn6) none of them asks for a fingerprint; on a vault not yet updated each
 * read, save and delete asks for one biometric. No two prompts run back to back: each operation's end waits for its
 * prompt to close before another can start.
 */
@Composable
internal fun EntryList(
    status: VaultStatus,
    pins: List<String>,
    ops: VaultScreenOps,
    kind: VaultKind,
    onKind: (VaultKind) -> Unit,
    openPin: (PinDialog) -> Unit,
    say: (String) -> Unit,
    reload: () -> Unit,
    onAdd: (VaultKind) -> Unit,
    onEdit: (EntryDraft) -> Unit,
) {
    val context = LocalContext.current
    var query by remember { mutableStateOf("") }
    var rows by remember(kind, query) { mutableIntStateOf(LIST_ROWS) }
    var target by remember { mutableStateOf<IndexEntry?>(null) }
    var cooling by remember { mutableStateOf(false) }
    var shown by remember { mutableStateOf<Shown?>(null) }
    // SHOW_MS, the one Show time (review 2B IN-10), restarted by each new value and cancelled with the list.
    LaunchedEffect(shown) { if (shown != null) ShowRules.hideAfter { shown = null } }
    val lock by VaultLock.state.collectAsState()
    DisposableEffect(Unit) { onDispose { shown = null } }
    val idle = !ops.busy && !cooling

    val logins = remember(status.entries) { status.entries.filter { it.kind == VaultKind.Login } }
    val cards = remember(status.entries) { status.entries.filter { it.kind == VaultKind.Card } }
    val ofKind = if (kind == VaultKind.Login) logins else cards
    val labels = appLabels(remember(status.entries) { status.entries.flatMap { it.apps }.distinct() })
    val matches = remember(ofKind, labels, query) { ofKind.filter { entryMatches(it, labels, query) } }
    val visible = matches.take(rows)
    val visiblePins = if (kind == VaultKind.Login) pins.filter { pinMatches(query) } else emptyList()
    // A shown value leaves with its row: a chip switch, a search, or anything else that stops drawing the row drops
    // it, so coming back never draws it again without a prompt. A lock drops it too, as does a lock and an unlock.
    val visibleIds = visiblePins + visible.map { it.id }
    LaunchedEffect(lock, visibleIds, shown) {
        if (shown != null && !ShowRules.stays(shown, lock, VaultLock.generation, visibleIds)) shown = null
    }
    val icons = remember { mutableStateMapOf<String, ImageBitmap>() }
    LaunchedEffect(visible) { loadIcons(context, visible.mapNotNull { it.apps.firstOrNull() }.distinct(), icons) }

    // After an operation, the next waits for its prompt to close (PromptGap).
    fun settle() {
        cooling = true
        ops.afterPromptCloses { cooling = false }
    }

    // Read live in the handlers: two taps that land in one frame see the first one's busy.
    fun reveal(id: String, prompt: String, title: String, read: (KeePassDatabase) -> OpResult<Found<String>>) {
        if (ops.busy || cooling) return
        say("")
        shown = null
        val generation = VaultLock.generation
        ops.operate(prompt, title, VaultAct.Show, write = false, op = read) { found, stop ->
            settle()
            val value = found?.value
            when {
                stop != null -> say(stop)
                value == null -> say(VaultCopy.GONE)
                // The tab locked, or locked and opened again, while the value was read: it is dropped unseen.
                ops.closed || VaultLock.generation != generation || VaultLock.state.value != LockState.Unlocked -> Unit
                else -> shown = Shown(id, value, generation)
            }
            // A read can rebuild a stale index, so the list follows the file.
            reload()
        }
    }

    fun edit(entry: IndexEntry) {
        if (ops.busy || cooling) return
        say("")
        shown = null
        val generation = VaultLock.generation
        val prompt = if (entry.kind == VaultKind.Login) VaultCopy.EDIT_LOGIN else VaultCopy.EDIT_CARD
        ops.operate(prompt, shownTitle(entry, labels), VaultAct.Open, write = false, op = VaultOps.draft(entry.id)) { found, stop ->
            val draft = found?.value
            reload()
            when {
                stop != null -> {
                    settle()
                    say(stop)
                }
                draft == null -> {
                    settle()
                    say(VaultCopy.GONE)
                }
                else -> {
                    cooling = true
                    // The form opens once the prompt has closed, and only while the tab is still the one that read it.
                    ops.afterPromptCloses {
                        cooling = false
                        if (!ops.closed && VaultLock.generation == generation) onEdit(draft)
                    }
                }
            }
        }
    }

    Text(VaultCopy.ITEMS.uppercase(), fontFamily = mono, fontSize = 12.sp, color = colors.onSurfaceVariant)
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        FilterChip(kind == VaultKind.Login, { onKind(VaultKind.Login) }, label = { Text(VaultCopy.loginsCount(pins.size + logins.size)) })
        FilterChip(kind == VaultKind.Card, { onKind(VaultKind.Card) }, label = { Text(VaultCopy.cardsCount(cards.size)) })
    }
    OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth(), label = { Text(VaultCopy.SEARCH) }, singleLine = true,
        shape = shape)
    if (kind == VaultKind.Login) Secondary(VaultCopy.ADD_LOGIN) { if (!ops.busy && !cooling) onAdd(VaultKind.Login) }
    else Secondary(VaultCopy.ADD_CARD) { if (!ops.busy && !cooling) onAdd(VaultKind.Card) }
    when {
        visiblePins.isNotEmpty() -> Unit
        ofKind.isEmpty() && (kind == VaultKind.Card || pins.isEmpty()) -> Text(if (kind == VaultKind.Login) VaultCopy.NO_LOGINS else VaultCopy.NO_CARDS, color = colors.onSurfaceVariant)
        matches.isEmpty() -> Text(VaultCopy.NO_MATCH, color = colors.onSurfaceVariant)
    }
    for (id in visiblePins) {
        val value = shown?.takeIf { it.id == id }?.value
        DevicePinRow(value, idle,
            show = {
                if (value != null) shown = null
                else reveal(id, VaultCopy.SHOW_DEVICE_PIN, VaultCopy.DEVICE_PIN_TITLE, VaultOps.revealDevicePin(id))
            },
            edit = { say(""); shown = null; openPin(PinDialog.Enter(id)) },
            delete = { say(""); openPin(PinDialog.Delete(id)) })
    }
    for (entry in visible) {
        val value = shown?.takeIf { it.id == entry.id }?.value
        val title = shownTitle(entry, labels)
        val prompt = if (entry.kind == VaultKind.Login) VaultCopy.SHOW_PASSWORD else VaultCopy.SHOW_CARD_NUMBER
        EntryRow(entry, title, icons[entry.apps.firstOrNull()], value, idle,
            show = { if (value != null) shown = null else reveal(entry.id, prompt, title, VaultOps.reveal(entry.id)) },
            edit = { edit(entry) },
            delete = { say(""); target = entry })
    }
    if (matches.size > rows) Secondary(VaultCopy.SHOW_MORE) { rows += LIST_ROWS }

    val doomed = target
    if (doomed != null) {
        AlertDialog(
            onDismissRequest = { target = null },
            text = {
                Text(if (doomed.kind == VaultKind.Login) VaultCopy.loginDeleteBody(shownTitle(doomed, labels)) else VaultCopy.CARD_DELETE_BODY)
            },
            confirmButton = {
                TextButton({
                    target = null
                    if (shown?.id == doomed.id) shown = null
                    ops.operate(VaultCopy.DELETE_PROMPT, shownTitle(doomed, labels), VaultAct.Delete, write = true, op = VaultOps.delete(doomed.id)) { gone, stop ->
                        settle()
                        say(stop ?: when {
                            gone != true -> VaultCopy.GONE
                            doomed.kind == VaultKind.Login -> VaultCopy.LOGIN_DELETED
                            else -> VaultCopy.CARD_DELETED
                        })
                        reload()
                    }
                }, enabled = idle) { Text(VaultCopy.REMOVE, color = dangerHue()) }
            },
            dismissButton = { TextButton({ target = null }) { Text(VaultCopy.CANCEL) } },
        )
    }
}

/** One credential card: the icon, the title and details, the badge, a value Show displays, and the actions. */
@Composable
private fun EntryRow(
    entry: IndexEntry,
    title: String,
    icon: ImageBitmap?,
    value: String?,
    idle: Boolean,
    show: () -> Unit,
    edit: () -> Unit,
    delete: () -> Unit,
) {
    val login = entry.kind == VaultKind.Login
    Panel {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            EntryIcon(icon, title)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (!login) BrandPill(brandLabel(entry.cardBrand))
                Text(title, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (login) {
                    Text(entry.username.ifEmpty { VaultCopy.NO_USERNAME }, color = colors.onSurfaceVariant, maxLines = 1,
                        overflow = TextOverflow.Ellipsis)
                } else {
                    val line = VaultCopy.cardLine(entry.last4, entry.expiry)
                    if (line.isNotEmpty()) Text(line, fontFamily = mono, fontSize = 13.sp, color = colors.onSurfaceVariant)
                    if (entry.holder.isNotEmpty()) Text(entry.holder, color = colors.onSurfaceVariant, maxLines = 1,
                        overflow = TextOverflow.Ellipsis)
                }
            }
        }
        if (entry.apps.isEmpty()) StatusBadge(VaultCopy.NO_APP, warningHue())
        // Plain text: no selection, no copy. It leaves with the row, the tab and the lock. Its semantics are cleared
        // and replaced by a label, so the value never reaches the accessibility tree: FLAG_SECURE stops captures, not
        // other accessibility services or a uiautomator dump. TalkBack hears the label only (owner's choice).
        if (value != null) {
            val heard = if (login) VaultCopy.PASSWORD_SHOWN else VaultCopy.CARD_NUMBER_SHOWN
            Text(if (login) value else groupedNumber(value), Modifier.clearAndSetSemantics { contentDescription = heard },
                fontFamily = mono, fontSize = 16.sp, style = valueStyle())
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            val showLabel = when {
                value != null && login -> VaultCopy.HIDE_PASSWORD
                value != null -> VaultCopy.HIDE_CARD_NUMBER
                login -> VaultCopy.SHOW_PASSWORD
                else -> VaultCopy.SHOW_CARD_NUMBER
            }
            TextButton(show, enabled = idle || value != null) { Text(showLabel) }
            TextButton(edit, enabled = idle) { Text(VaultCopy.EDIT) }
            TextButton(delete, enabled = idle) { Text(VaultCopy.REMOVE, color = dangerHue()) }
        }
    }
}
