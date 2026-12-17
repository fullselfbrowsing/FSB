package com.fullselfbrowsing.phone.shell

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.vault.BackupNudge
import com.fullselfbrowsing.phone.vault.ExportFile
import com.fullselfbrowsing.phone.vault.GroupTicks
import com.fullselfbrowsing.phone.vault.ImportChoices
import com.fullselfbrowsing.phone.vault.ImportMode
import com.fullselfbrowsing.phone.vault.ImportRunner
import com.fullselfbrowsing.phone.vault.ImportStage
import com.fullselfbrowsing.phone.vault.KdbxHeaderCheck
import com.fullselfbrowsing.phone.vault.MAX_EXPORT_PASSWORD_LENGTH
import com.fullselfbrowsing.phone.vault.MIN_EXPORT_PASSWORD_LENGTH
import com.fullselfbrowsing.phone.vault.Opened
import com.fullselfbrowsing.phone.vault.OwnVault
import com.fullselfbrowsing.phone.vault.PinResult
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultOps
import com.fullselfbrowsing.phone.vault.VaultStore
import com.fullselfbrowsing.phone.vault.VaultUnreadable
import com.fullselfbrowsing.phone.vault.calibrateIterations
import com.fullselfbrowsing.phone.vault.deniedAfter
import com.fullselfbrowsing.phone.vault.exportFileName
import com.fullselfbrowsing.phone.vault.generatePassphrase
import com.fullselfbrowsing.phone.vault.measureOneIteration
import com.fullselfbrowsing.phone.vault.readCapped
import com.fullselfbrowsing.phone.vault.usableAfter
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import java.time.LocalDate
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/*
 * The Vault tab's import and export screens (D-06, D-07). Each system picker opens under a picker hold, so leaving
 * for DocumentsUI does not lock the tab (binding answer 8), while a screen-off still does (amendment 15). A picker's
 * answer that arrives with no flow waiting for it, or after the tab locked, is dropped; for the export that means
 * the document the picker made is deleted. The import password, the export password and the PIN live in plain
 * remember String state until the flow closes or submits them; their CharArray copies are zeroed, and so are the
 * file, key file and export bytes.
 */

/** Rows of groups or app suggestions shown before Show more, as the tab's other lists. */
private const val TRANSFER_ROWS = 30

/** No picker answer is awaited. Lock generations start at 0. */
private const val NO_PICK = -1

/** Shown while an import waits on the import thread behind an earlier, dropped one whose key derivation runs on. */
private const val WAITING_FOR_EARLIER = "Waiting for the previous file to finish opening..."

/** ImportRunner.CONTENT_TOO_LARGE: the file is within FSB's 25 MB, but what it holds is too much for this phone. */
private const val CONTENT_TOO_LARGE = "This database's contents are too large to open on this phone."

/** What a failed import says: FSB's copy for its reasons, and the phone's own for a file whose contents are too large. */
internal fun importFailure(reason: String?, twofish: Boolean): String =
    if (reason == ImportRunner.CONTENT_TOO_LARGE) CONTENT_TOO_LARGE else VaultCopy.openFailure(reason, twofish)

/**
 * The import screen that is open, if any. Closing it drops the import, and a file read that ends after it closed is
 * dropped rather than handed to ImportRunner.
 */
private object ImportSession {
    private var open: Any? = null

    @Synchronized
    fun start(token: Any) {
        open = token
        ImportRunner.cancel()
    }

    @Synchronized
    fun end(token: Any) {
        if (open !== token) return
        open = null
        ImportRunner.cancel()
    }

    /** block's answer while token's screen is open, or null; under the lock end takes, so the two never cross. */
    @Synchronized
    fun <T> whileOpen(token: Any, block: () -> T): T? = if (open === token) block() else null
}

/** What reading the picked files came to: stop is FSB's sentence, or null; twofish when the header names Twofish. */
private class ReadResult(val stop: String?, val twofish: Boolean)

/** At most max bytes of the document at uri. Not on the main thread. */
private fun read(context: Context, uri: Uri, max: Long): ByteArray =
    (context.contentResolver.openInputStream(uri) ?: throw IOException("no stream")).use { readCapped(it, max) }

/** The document's name as its provider gives it, without control characters, or null. Not on the main thread. */
private fun displayName(context: Context, uri: Uri): String? = try {
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst() && !cursor.isNull(0)) cursor.getString(0) else null
    }?.filterNot(Char::isISOControl)?.take(200)?.ifBlank { null }
} catch (_: Exception) {
    null
}

/**
 * Reads the database and the optional key file, capped at FSB's limits, and hands both and password to ImportRunner,
 * which zeroes them, while token's screen is open and the tab has not locked since started. Whatever is not handed
 * over is zeroed here, the password included. Not on the main thread.
 */
private fun readAndOpen(context: Context, file: Uri, key: Uri?, password: CharArray, token: Any, started: Int): ReadResult {
    var bytes: ByteArray? = null
    var keyBytes: ByteArray? = null
    var handed = false
    try {
        val database = try {
            read(context, file, KdbxHeaderCheck.Limits.MAX_FILE_BYTES)
        } catch (refused: VaultUnreadable) {
            return ReadResult(VaultCopy.openFailure(refused.reason, twofish = false), false)
        } catch (_: OutOfMemoryError) {
            return ReadResult(VaultCopy.openFailure("too_large", twofish = false), false)
        } catch (_: Exception) {
            return ReadResult(VaultCopy.FAILED, false)
        }
        bytes = database
        if (key != null) {
            keyBytes = try {
                read(context, key, KdbxHeaderCheck.Limits.MAX_KEY_FILE_BYTES)
            } catch (_: Exception) {
                return ReadResult(VaultCopy.BAD_KEY_FILE, false)
            } catch (_: OutOfMemoryError) {
                return ReadResult(VaultCopy.BAD_KEY_FILE, false)
            }
        }
        // The cipher refusal does not say which cipher; FSB names Twofish in its copy, so the header is read here.
        val twofish = try {
            KdbxHeaderCheck.inspect(database).cipher == "twofish"
        } catch (_: Exception) {
            false
        }
        val app = context.applicationContext
        val keyFile = keyBytes
        handed = ImportSession.whileOpen(token) {
            if (VaultLock.generation != started) {
                false
            } else {
                ImportRunner.open(database, password, keyFile, own = { OwnVault.load(app) })
                true
            }
        } == true
        return ReadResult(null, twofish)
    } finally {
        if (!handed) {
            bytes?.fill(0)
            keyBytes?.fill(0)
            password.fill('\u0000')
        }
    }
}

/**
 * Import a KeePass database (D-06), FSB's import modal on the phone. The system picker opens first, for any type
 * (Pitfall 8). Then the database password, typed here, and an optional key file; Open reads both, capped, and hands
 * them to ImportRunner, which checks the header before any key derivation, asks above about 120 s, and opens the
 * file on its own thread while the screen is kept on (amendment 16). The preview follows, in FSB's words with app
 * for site, with Merge or Replace, the groups agents can use, what agents could use after it, and app suggestions.
 * Import runs through ops, with no fingerprint once the vault is updated or one biometric on a vault not yet
 * updated, and stores the group choices with the file. Cancel is always offered; leaving the screen drops the import.
 */
@Composable
internal fun ImportPanel(status: VaultStatus, ops: VaultScreenOps, say: (String) -> Unit, reload: () -> Unit, close: () -> Unit) {
    val activity = LocalActivity.current as? ComponentActivity ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val token = remember { Any() }
    DisposableEffect(token) {
        ImportSession.start(token)
        onDispose { ImportSession.end(token) }
    }
    val stage by ImportRunner.stage.collectAsState()
    val behind by ImportRunner.behind.collectAsState()
    var file by remember { mutableStateOf<Uri?>(null) }
    var fileName by remember { mutableStateOf("") }
    var keyFile by remember { mutableStateOf<Uri?>(null) }
    var keyName by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var reading by remember { mutableStateOf(false) }
    var twofish by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var filePending by remember { mutableIntStateOf(NO_PICK) }
    var keyPending by remember { mutableIntStateOf(NO_PICK) }

    // The screen stays on while the database opens, whatever ends it: done, a refusal, Cancel, a lock or leaving.
    // Not at the consent question: nothing runs there, and a phone put down on it must still time out and lock.
    val opening = stage == ImportStage.Checking || stage == ImportStage.Opening || stage == ImportStage.Reading
    DisposableEffect(activity, opening) {
        if (opening) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose { if (opening) activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }

    val databasePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        VaultLock.releaseHold()
        val pending = filePending
        filePending = NO_PICK
        if (uri == null || pending != VaultLock.generation) {
            // The first pick cancelled: there is nothing to import.
            if (file == null) close()
            return@rememberLauncherForActivityResult
        }
        ImportRunner.cancel()
        file = uri
        fileName = ""
        error = ""
        twofish = false
        scope.launch { fileName = withContext(Dispatchers.IO) { displayName(context, uri) }.orEmpty() }
    }
    val keyFilePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        VaultLock.releaseHold()
        val pending = keyPending
        keyPending = NO_PICK
        if (uri == null || pending != VaultLock.generation) return@rememberLauncherForActivityResult
        keyFile = uri
        keyName = ""
        error = ""
        scope.launch { keyName = withContext(Dispatchers.IO) { displayName(context, uri) }.orEmpty() }
    }

    fun chooseDatabase() {
        filePending = VaultLock.generation
        VaultLock.holdForPicker(SystemClock.elapsedRealtime())
        try {
            databasePicker.launch(arrayOf("*/*"))
        } catch (_: Exception) {
            VaultLock.releaseHold()
            filePending = NO_PICK
            error = VaultCopy.FAILED
        }
    }

    fun chooseKeyFile() {
        keyPending = VaultLock.generation
        VaultLock.holdForPicker(SystemClock.elapsedRealtime())
        try {
            keyFilePicker.launch(arrayOf("*/*"))
        } catch (_: Exception) {
            VaultLock.releaseHold()
            keyPending = NO_PICK
            error = VaultCopy.FAILED
        }
    }

    LaunchedEffect(Unit) { chooseDatabase() }

    fun openFile() {
        val uri = file ?: return chooseDatabase()
        if (reading || opening) return
        val chars = password.toCharArray()
        password = ""
        error = ""
        twofish = false
        reading = true
        val started = VaultLock.generation
        val key = keyFile
        // Whoever takes the password zeroes it: the read below, or this coroutine if the read never starts.
        val taken = AtomicBoolean(false)
        scope.launch {
            try {
                val result = withContext(Dispatchers.IO) {
                    if (!taken.compareAndSet(false, true)) ReadResult(null, false)
                    else readAndOpen(context, uri, key, chars, token, started)
                }
                twofish = result.twofish
                if (result.stop != null) error = result.stop
            } finally {
                reading = false
                if (taken.compareAndSet(false, true)) chars.fill('\u0000')
            }
        }
    }

    val opened = remember(stage) { if (stage == ImportStage.Preview) ImportRunner.opened() else null }
    val failure = if (stage == ImportStage.Failed) importFailure(ImportRunner.failure, twofish) else ""

    Panel {
        Text(VaultCopy.IMPORT_HEADING, fontWeight = FontWeight.SemiBold)
        if (fileName.isNotEmpty()) {
            Text(fileName, fontFamily = mono, fontSize = 13.sp, color = colors.onSurfaceVariant, maxLines = 2,
                overflow = TextOverflow.Ellipsis)
        }
        if (opened != null) {
            ImportPreview(opened, fileName, status, ops, say, reload, close)
            return@Panel
        }
        val busy = reading || opening
        OutlinedTextField(
            password, { password = it; error = "" }, Modifier.fillMaxWidth(), enabled = !busy,
            label = { Text(VaultCopy.DATABASE_PASSWORD) }, singleLine = true, shape = shape,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
        )
        Text(VaultCopy.KEY_FILE, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Secondary(VaultCopy.CHOOSE_KEY_FILE, Modifier.weight(1f)) { if (!busy) chooseKeyFile() }
            if (keyFile != null) {
                TextButton({ keyFile = null; keyName = "" }, enabled = !busy) { Text(VaultCopy.REMOVE_KEY_FILE) }
            }
        }
        if (keyFile != null && keyName.isNotEmpty()) {
            Text(keyName, fontFamily = mono, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Text(VaultCopy.KEY_FILE_HELP, fontSize = 13.sp, color = colors.onSurfaceVariant)
        when {
            stage == ImportStage.NeedsConsent -> {
                // Nothing runs yet: Cancel here drops the file outright, so the background sentence waits for Opening.
                val minutes = (ImportRunner.estimate + 59_999L) / 60_000L
                Text(VaultCopy.slowOpen(minutes))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Secondary(VaultCopy.CANCEL, Modifier.weight(1f)) { ImportRunner.cancel() }
                    Box(Modifier.weight(1f)) { Primary(VaultCopy.CONTINUE) { ImportRunner.proceed() } }
                }
            }
            behind && (stage == ImportStage.Checking || stage == ImportStage.Opening) ->
                Text(WAITING_FOR_EARLIER, color = colors.onSurfaceVariant)
            // The key derivation cannot be stopped: from here, Cancel stops waiting and the work runs on, discarded.
            stage == ImportStage.Opening || stage == ImportStage.Reading -> {
                Text(if (stage == ImportStage.Reading) VaultCopy.READING else VaultCopy.OPENING, color = colors.onSurfaceVariant)
                Text(VaultCopy.SLOW_CANCEL, fontSize = 13.sp, color = colors.onSurfaceVariant)
            }
            busy -> Text(VaultCopy.OPENING, color = colors.onSurfaceVariant)
        }
        val problem = error.ifEmpty { failure }
        if (problem.isNotEmpty()) Text(problem, color = dangerHue())
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            // Always offered: leaving drops the import, and a key derivation already running is discarded when it ends.
            Secondary(VaultCopy.CANCEL, Modifier.weight(1f)) { close() }
            Box(Modifier.weight(1f)) { Primary(VaultCopy.OPEN, enabled = !busy && file != null) { openFile() } }
        }
    }
}

/**
 * FSB's import preview (`extension/ui/vault-page.js` 2349 to 2400 at 83b9b3ba) over Preview: the counts, Merge or
 * Replace while the vault holds entries, "Groups agents can use" as a tick tree that starts from the vault's own
 * choices, what agents could use after the import and which switches it turns on, and app suggestions, each
 * unticked. Import builds the choices first, refuses FSB's tooManyGroupsOff without running anything, asks Replace's
 * confirm, then runs Merge or Replace, with no fingerprint once the vault is updated, or behind one biometric on a
 * vault not yet updated.
 */
@Composable
private fun ImportPreview(
    opened: Opened,
    fileName: String,
    status: VaultStatus,
    ops: VaultScreenOps,
    say: (String) -> Unit,
    reload: () -> Unit,
    close: () -> Unit,
) {
    val preview = opened.preview
    val groups = remember(opened) { preview.groups.map { it.group } }
    var on by remember(opened) { mutableStateOf(GroupTicks.ticksOf(groups, preview.ownDenied)) }
    var mode by remember(opened) { mutableStateOf(ImportMode.Merge) }
    var picked by remember(opened) { mutableStateOf(emptySet<String>()) }
    var rows by remember(opened) { mutableIntStateOf(TRANSFER_ROWS) }
    var appRows by remember(opened) { mutableIntStateOf(TRANSFER_ROWS) }
    var confirmReplace by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    // Into an empty vault the two modes are one: the file is all there is.
    val adopt = preview.vaultEmpty
    val merge = mode == ImportMode.Merge
    val usable = usableAfter(preview, mode, on)
    val turnLogins = preview.turnsOnPossible.logins && usable.logins > 0
    val turnCards = preview.turnsOnPossible.cards && usable.cards > 0

    fun runImport() {
        val current = ImportRunner.opened()
        if (current == null) {
            error = VaultCopy.FAILED
            return
        }
        val shown = current.preview.groups.mapTo(LinkedHashSet()) { it.group.id }
        val unticked = GroupTicks.deniedFrom(groups, on)
        // The switches are not set from here: the import's run turns one on, once per vault, from what it wrote.
        val choices = ImportChoices(
            deniedAfter(mode, status.denied, shown, unticked, current.preview.fileRootId, current.preview.ownRootId),
            stored = status.denied,
        )
        choices.refusal()?.let {
            error = it
            return
        }
        val appMap = current.preview.suggestions.filter { it.id in picked }.associate { it.id to it.app }
        val op = if (mode == ImportMode.Merge) VaultOps.merge(current.source, appMap, choices)
            else VaultOps.replace(current.source, appMap, choices)
        error = ""
        say("")
        ops.operate(VaultCopy.IMPORT_PROMPT, fileName.ifEmpty { VaultCopy.CARD_TITLE }, "imported", write = true, op = op) { stats, stop ->
            if (stats == null) {
                error = stop ?: VaultCopy.FAILED
                reload()
                return@operate
            }
            ImportRunner.finish()
            // Only an import that changed the vault leaves something a backup lacks.
            if (stats.changedVault) BackupNudge.armed = true
            say(VaultCopy.importDone(stats.added, stats.updated, stats.unchanged))
            reload()
            close()
        }
    }

    Text(VaultCopy.importCounts(preview.logins, preview.cards))
    if (preview.other > 0) Text(VaultCopy.importOther(preview.other))
    if (merge && !adopt && preview.existing > 0) Text(VaultCopy.importExisting(preview.existing))
    if (preview.noApp > 0) Text(VaultCopy.importNoApp(preview.noApp))
    if (preview.hidden > 0) Text(VaultCopy.importHidden(preview.hidden))
    if (preview.recycleBin > 0) Text(VaultCopy.importBinSkipped(preview.recycleBin))
    Text(VaultCopy.IMPORT_AGENTS_SEE, fontSize = 13.sp, color = colors.onSurfaceVariant)
    if (!adopt) {
        ModeRow(VaultCopy.MODE_MERGE, VaultCopy.MODE_MERGE_HELP, merge, !ops.busy) { mode = ImportMode.Merge }
        ModeRow(VaultCopy.MODE_REPLACE, VaultCopy.MODE_REPLACE_HELP, !merge, !ops.busy) { mode = ImportMode.Replace }
    }
    Text(VaultCopy.usableAfter(usable.logins, usable.cards))
    if (turnLogins || turnCards) Text(VaultCopy.turnsOn(turnLogins, turnCards), fontSize = 13.sp, color = colors.onSurfaceVariant)

    Text(VaultCopy.GROUPS, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
    Text(VaultCopy.GROUPS_HELP, fontSize = 13.sp, color = colors.onSurfaceVariant)
    val root = groups.firstOrNull()?.id
    val reach = remember(groups, on) { GroupTicks.reachableAll(groups, on) }
    for (row in preview.groups.take(rows)) {
        val group = row.group
        val isRoot = group.id == root
        val enabled = reach[group.id] != false && !ops.busy
        val checked = reach[group.id] != false && on[group.id] != false
        // In a merge the file's top level lands in the vault's, so its row covers the vault's own top-level entries.
        val count = group.entries + if (isRoot && merge && !adopt) preview.ownRootEntries else 0
        val label = when {
            !isRoot -> groupName(group, root = false)
            merge && !adopt -> VaultCopy.TOP_LEVEL_MERGE
            else -> VaultCopy.TOP_LEVEL
        }
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .toggleable(value = checked, enabled = enabled, role = Role.Checkbox) { on = on + (group.id to it) }
                .padding(start = (minOf(group.depth, MAX_INDENT) * 16).dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Checkbox(checked, null, enabled = enabled)
            Text(label, Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
            // The number is for the eye; a screen reader hears "Entries: N".
            val spoken = VaultCopy.groupEntries(count)
            Text(count.toString(), Modifier.clearAndSetSemantics { contentDescription = spoken }, fontFamily = mono,
                fontSize = 13.sp, color = colors.onSurfaceVariant)
        }
    }
    if (preview.groups.size > rows) Secondary(VaultCopy.SHOW_MORE) { rows += TRANSFER_ROWS }

    if (preview.suggestions.isNotEmpty()) {
        Text(VaultCopy.SUGGESTED_APPS, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
        Text(VaultCopy.SUGGESTED_HELP, fontSize = 13.sp, color = colors.onSurfaceVariant)
        for (suggestion in preview.suggestions.take(appRows)) {
            val ticked = suggestion.id in picked
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(value = ticked, enabled = !ops.busy, role = Role.Checkbox) {
                    picked = if (it) picked + suggestion.id else picked - suggestion.id
                },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Checkbox(ticked, null, enabled = !ops.busy)
                Text(VaultCopy.suggestion(suggestion.title.ifBlank { VaultCopy.UNTITLED }, suggestion.label), Modifier.weight(1f),
                    maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        if (preview.suggestions.size > appRows) Secondary(VaultCopy.SHOW_MORE) { appRows += TRANSFER_ROWS }
    }

    if (ops.busy) Text(VaultCopy.IMPORTING, color = colors.onSurfaceVariant)
    if (error.isNotEmpty()) Text(error, color = dangerHue())
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Secondary(VaultCopy.CANCEL, Modifier.weight(1f)) { close() }
        Box(Modifier.weight(1f)) {
            Primary(VaultCopy.IMPORT_IT, enabled = !ops.busy) {
                if (mode == ImportMode.Replace) confirmReplace = true else runImport()
            }
        }
    }
    if (confirmReplace) {
        AlertDialog(
            onDismissRequest = { confirmReplace = false },
            title = { Text(VaultCopy.REPLACE_TITLE) },
            text = { Text(VaultCopy.replaceBody(status.total, status.legacy > 0)) },
            confirmButton = {
                TextButton({
                    confirmReplace = false
                    runImport()
                }) { Text(VaultCopy.REPLACE_CONFIRM, color = dangerHue()) }
            },
            dismissButton = { TextButton({ confirmReplace = false }) { Text(VaultCopy.CANCEL) } },
        )
    }
}

/** One of Merge and Replace: its label and what it does. */
@Composable
private fun ModeRow(label: String, help: String, selected: Boolean, enabled: Boolean, choose: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = choose),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        RadioButton(selected, null, enabled = enabled)
        Column(Modifier.weight(1f)) {
            Text(label)
            Text(help, fontSize = 13.sp, color = colors.onSurfaceVariant)
        }
    }
}

// ---- Export ---------------------------------------------------------------------------

/**
 * The export's bytes from the moment the vault op made them until the save picker answers, for the process: the
 * picker can answer after the export screen closed or the tab locked, and then the bytes are zeroed and the
 * document deleted. waiting is true while bytes are held or being written. Main thread only.
 */
private object ExportHolder {
    private var file: ExportFile? = null
    private var generation = NO_PICK
    private var changes = 0

    var waiting by mutableStateOf(false)

    /** made, the export, in the tab's generation at, holding the changes counted since the last export then. */
    fun hold(made: ExportFile, at: Int, changes: Int) {
        file?.wipe()
        file = made
        generation = at
        this.changes = changes
        waiting = true
    }

    /**
     * The held bytes and the changes counted when they were made, once, while the tab is still in the generation
     * they were made in; otherwise zeroed and null.
     */
    fun take(now: Int): Pair<ExportFile, Int>? {
        val held = file ?: return null
        file = null
        if (generation != now) {
            held.wipe()
            return null
        }
        return held to changes
    }

    fun drop() {
        file?.wipe()
        file = null
        waiting = false
    }
}

/**
 * Writes the export on its own thread, which a closed screen does not stop part way. A write that fails, or a
 * document with nothing to write into it, is deleted (Pitfall 7). The bytes are zeroed either way.
 */
private object ExportWriter {
    private val executor = Executors.newSingleThreadExecutor { task -> Thread(task, "fsb-vault-export").apply { isDaemon = true } }
    private val main by lazy { Handler(Looper.getMainLooper()) }

    /** done gets the saved document's name, or null when nothing was saved, on the main thread. */
    fun write(context: Context, uri: Uri, file: ExportFile?, fallbackName: String, done: (String?) -> Unit) {
        executor.execute {
            var written = false
            try {
                if (file != null) {
                    (context.contentResolver.openOutputStream(uri, "wt") ?: throw IOException("no stream")).use { out ->
                        out.write(file.bytes)
                        out.flush()
                    }
                    written = true
                }
            } catch (_: Exception) {
                written = false
            } finally {
                file?.wipe()
            }
            if (!written) {
                try {
                    DocumentsContract.deleteDocument(context.contentResolver, uri)
                } catch (_: Exception) {
                    // The provider would not delete it; the file is empty or partial and says so by failing to open.
                }
            }
            val name = if (written) displayName(context, uri) ?: fallbackName else null
            main.post { done(name) }
        }
    }
}

/**
 * The export's save picker, kept by the tab above its lock states, so an answer that comes back after the tab locked
 * still reaches it, and the document the picker made is deleted. A saved file records the last backup, clears the
 * nudge and says FSB's done line; saved then closes the export screen. A cancel records nothing.
 */
@Composable
internal fun rememberExportPicker(say: (String) -> Unit, saved: () -> Unit): ActivityResultLauncher<String> {
    val context = LocalContext.current.applicationContext
    return rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        VaultLock.releaseHold()
        // Taken whatever came back: bytes made before a lock, or none at all, are never written.
        val taken = ExportHolder.take(VaultLock.generation)
        val file = taken?.first
        val exported = taken?.second ?: 0
        if (uri == null) {
            file?.wipe()
            ExportHolder.waiting = false
            return@rememberLauncherForActivityResult
        }
        ExportWriter.write(context, uri, file, exportFileName(LocalDate.now())) { name ->
            if (name == null || file == null) {
                ExportHolder.waiting = false
                say(VaultCopy.NOT_SAVED)
                return@write
            }
            VaultStore.recordBackup(context, System.currentTimeMillis(), exported) { recorded ->
                ExportHolder.waiting = false
                if (recorded) BackupNudge.armed = false
                say(VaultCopy.exportDone(name, file.entries))
                saved()
            }
        }
    }
}

/**
 * Export your vault (D-07), FSB's export modal on the phone: a generated password (the default) or the owner's own,
 * the deletions note, then the PIN again. Export checks the password first, then the PIN as a counted try (never a
 * fingerprint: the PIN is what Export asks for), calibrates the KDF here, makes the file, with no fingerprint once
 * the vault is updated or behind one biometric on a vault not yet updated, and only then opens the save picker, so a
 * refused PIN or biometric leaves no empty file.
 */
@Composable
internal fun ExportPanel(ops: VaultScreenOps, exportPicker: ActivityResultLauncher<String>, close: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var passphrase by remember { mutableStateOf(generatePassphrase()) }
    var own by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf(false) }
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }
    val alive = remember { AtomicBoolean(true) }
    DisposableEffect(Unit) { onDispose { alive.set(false) } }
    val busy = working || ops.busy || ExportHolder.waiting

    fun clear() {
        passphrase = ""
        password = ""
        confirm = ""
        pin = ""
    }

    fun seconds(ms: Long): Long = (ms + 999L) / 1_000L

    fun exportWith(chosen: String, started: Int) {
        scope.launch {
            // The changes the export will hold, read before it is made: recording it subtracts them, so a change
            // made while the picker is open still counts. One made in between is counted twice, never lost.
            val changes = withContext(Dispatchers.IO) { VaultStore.backupChanges(context) }
            val iterations = try {
                withContext(Dispatchers.IO) { calibrateIterations(measureOneIteration()) }
            } catch (stop: CancellationException) {
                throw stop
            } catch (_: Throwable) {
                null
            }
            if (iterations == null) {
                working = false
                error = VaultCopy.FAILED
                return@launch
            }
            if (ops.closed || VaultLock.generation != started) {
                working = false
                return@launch
            }
            ops.operate(VaultCopy.EXPORT_PROMPT, VaultCopy.CARD_TITLE, "exported", write = false,
                op = VaultOps.export(chosen, iterations)) { made, stop ->
                if (made == null) {
                    error = stop ?: VaultCopy.FAILED
                    return@operate
                }
                // The screen closed or the tab locked while the file was made: nothing is saved.
                if (!alive.get() || ops.closed || VaultLock.generation != started) {
                    made.wipe()
                    return@operate
                }
                ExportHolder.hold(made, started, changes)
                VaultLock.holdForPicker(SystemClock.elapsedRealtime())
                try {
                    exportPicker.launch(exportFileName(LocalDate.now()))
                } catch (_: Exception) {
                    VaultLock.releaseHold()
                    ExportHolder.drop()
                    error = VaultCopy.NOT_SAVED
                }
            }
            working = false
        }
    }

    fun submit(typed: String) {
        if (busy) return
        val chosen: String
        if (own) {
            // FSB refuses a password over its maximum with the same message as a short one.
            if (password.length < MIN_EXPORT_PASSWORD_LENGTH || password.length > MAX_EXPORT_PASSWORD_LENGTH) {
                error = VaultCopy.passwordTooShort(MIN_EXPORT_PASSWORD_LENGTH)
                return
            }
            if (password != confirm) {
                confirm = ""
                error = VaultCopy.PASSWORDS_DIFFER
                return
            }
            chosen = password
        } else {
            if (!saved) {
                error = VaultCopy.EXPORT_SAVE_FIRST
                return
            }
            chosen = passphrase
        }
        if (typed.length < VaultLock.LENGTH) {
            error = VaultCopy.allDigits(VaultLock.LENGTH)
            return
        }
        val chars = typed.toCharArray()
        pin = ""
        error = ""
        working = true
        val started = VaultLock.generation
        VaultLock.check(context, chars) { result ->
            when (result) {
                PinResult.Ok -> if (alive.get()) exportWith(chosen, started) else working = false
                is PinResult.Wrong -> {
                    working = false
                    error = if (result.attemptsLeft > 0) VaultCopy.wrongPin(result.attemptsLeft)
                        else VaultCopy.wait(seconds(result.retryAfterMs))
                }
                is PinResult.Wait -> {
                    working = false
                    error = VaultCopy.wait(seconds(result.retryAfterMs))
                }
                PinResult.BadLength -> {
                    working = false
                    error = VaultCopy.allDigits(VaultLock.LENGTH)
                }
                PinResult.NotSetUp, PinResult.Failed -> {
                    working = false
                    error = VaultCopy.FAILED
                }
            }
        }
    }

    Panel {
        Text(VaultCopy.EXPORT_TITLE, fontWeight = FontWeight.SemiBold)
        Text(VaultCopy.EXPORT_INTRO, color = colors.onSurfaceVariant)
        Text(VaultCopy.FILE_PASSWORD, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
        ChoiceRow(VaultCopy.USE_GENERATED, !own, !busy) { own = false; error = "" }
        if (!own) {
            // Monospace, as FSB's code element, and never selectable: selection would offer Copy. Kept out of the
            // accessibility tree like every shown secret: another service or a uiautomator dump would read the one
            // passphrase that opens the whole export. TalkBack hears "Passphrase shown" instead.
            Text(passphrase, Modifier.clearAndSetSemantics { contentDescription = VaultCopy.PASSPHRASE_SHOWN },
                fontFamily = mono, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            Secondary(VaultCopy.SUGGEST_ANOTHER) {
                if (!busy) {
                    passphrase = generatePassphrase()
                    saved = false
                }
            }
            Text(VaultCopy.TYPE_EXACTLY, fontSize = 13.sp, color = colors.onSurfaceVariant)
            Text(VaultCopy.WRITE_IT_DOWN, fontSize = 13.sp, color = colors.onSurfaceVariant)
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(value = saved, enabled = !busy, role = Role.Checkbox) {
                    saved = it
                    error = ""
                },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Checkbox(saved, null, enabled = !busy)
                Text(VaultCopy.SAVED_IT, Modifier.weight(1f))
            }
        }
        ChoiceRow(VaultCopy.USE_OWN, own, !busy) { own = true; error = "" }
        if (own) {
            SecretInput(password, VaultCopy.FILE_PASSWORD, !busy) { password = it; error = "" }
            SecretInput(confirm, VaultCopy.CONFIRM_PASSWORD, !busy) { confirm = it; error = "" }
            Text(VaultCopy.OWN_HELP, fontSize = 13.sp, color = colors.onSurfaceVariant)
        }
        Text(VaultCopy.EXPORT_DELETIONS, fontSize = 13.sp, color = colors.onSurfaceVariant)
        Text(VaultCopy.EXPORT_PIN, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
        PinBoxes(VaultCopy.EXPORT_PIN, VaultLock.LENGTH, pin, { pin = it; error = "" }, enabled = !busy, onFull = { submit(it) })
        if (busy) Text(VaultCopy.EXPORTING, color = colors.onSurfaceVariant)
        if (error.isNotEmpty()) Text(error, color = dangerHue())
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Secondary(VaultCopy.CANCEL, Modifier.weight(1f)) {
                clear()
                close()
            }
            Box(Modifier.weight(1f)) { Primary(VaultCopy.EXPORT, enabled = !busy) { submit(pin) } }
        }
    }
}

/** One of the export's two password choices, as FSB's radio rows. */
@Composable
private fun ChoiceRow(label: String, selected: Boolean, enabled: Boolean, choose: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = choose),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        RadioButton(selected, null, enabled = enabled)
        Text(label, Modifier.weight(1f))
    }
}

/** A masked password field, kept out of the keyboard's learning, its value in the caller's plain state only. */
@Composable
private fun SecretInput(value: String, label: String, enabled: Boolean, change: (String) -> Unit) {
    OutlinedTextField(
        value, change, Modifier.fillMaxWidth(), enabled = enabled, label = { Text(label) }, singleLine = true, shape = shape,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
    )
}
