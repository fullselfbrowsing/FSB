package com.fullselfbrowsing.phone.shell

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.provider.Settings
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import com.fullselfbrowsing.phone.act.AppCatalog
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.AuditLog
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date

/**
 * The owner's rules: the kept facts, the default for apps the owner has not set, the pending Ask requests, each
 * launcher app's mode, and the audit log. Labels and icons are read from the package manager off the main thread and
 * never stored.
 * The agent cannot act while this screen shows, so Grant and Deny here need no guard.
 */
@Composable
internal fun Safeguard() {
    val context = LocalContext.current
    // The access prefs load off the main thread, as the audit file does (review IN-02).
    val loaded by produceState(AppAccess.current) { value = withContext(Dispatchers.IO) { AppAccess.install(context) } }
    val access = loaded
    if (access == null) {
        Text("Loading rules.", color = colors.onSurfaceVariant)
        return
    }
    RulesLoaded(access)
}

@Composable
private fun RulesLoaded(access: AppAccessStore) {
    val context = LocalContext.current
    val audit = remember { AuditLog.install(context.filesDir) }
    // Modes and requests change from the service as well as here; the prefs listener brings them in. A write to the
    // pending list moves only the pending card, so the app rows do not recompose for it (review IN-03).
    var revision by remember { mutableIntStateOf(0) }
    var pendingRevision by remember { mutableIntStateOf(0) }
    DisposableEffect(context) {
        val prefs = context.getSharedPreferences(AppAccess.PREFS, Context.MODE_PRIVATE)
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
            if (key == AppAccess.PENDING_KEY) pendingRevision++ else revision++
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    val policy = remember(revision) { access.policy }
    val rows by produceState<List<RulesCopy.AppRow>?>(null) {
        value = withContext(Dispatchers.IO) {
            runCatching {
                val raw = AppCatalog().query(context.packageManager)
                val launchable = AppAccess.launchableFrom(context, raw)
                access.setLaunchable(launchable)
                RulesCopy.appRows(raw.filter { it.packageName in launchable }, context.packageName)
            }.getOrDefault(emptyList())
        }
    }
    // The system rows' package names that are on this phone, so each row shows the mode of the one it has. Null until
    // read: a system row waits for it rather than show a mode it then corrects (review IN-03). A row none of whose
    // names the phone has is not shown (re-review WR-02).
    val installedSystem by produceState<Set<String>?>(null) {
        value = withContext(Dispatchers.IO) {
            RulesCopy.systemRows.flatMap { it.packages }.filter { pkg ->
                runCatching { context.packageManager.getApplicationInfo(pkg, 0) }.isSuccess
            }.toSet()
        }
    }
    // A pending request or audit row from a system screen shows that row's label, never a package name.
    val labels = remember(rows) {
        rows.orEmpty().associate { it.pkg to it.label } +
            RulesCopy.systemRows.flatMap { row -> row.packages.map { it to row.label } }
    }
    var query by rememberSaveable { mutableStateOf("") }
    var allApps by rememberSaveable { mutableStateOf(false) }
    val matches = remember(rows, query) { RulesCopy.search(rows.orEmpty(), query) }
    val shown = if (allApps) matches else matches.take(APP_ROWS)
    val icons = remember { mutableStateMapOf<String, ImageBitmap>() }
    LaunchedEffect(shown) { loadIcons(context, shown.map { it.pkg }, icons) }

    Facts("Always asks you" to "Sends, purchases, deletions, account changes, installs and permission grants.",
        "On phone" to "You type one-time codes yourself.",
        "Session playback" to PlaybackCopy.kept(phoneSettings().retentionDays))

    Panel {
        Text(RulesCopy.DEFAULT_TITLE, fontWeight = FontWeight.SemiBold)
        Text(RulesCopy.DEFAULT_BODY)
        Choice(RulesCopy.modes, policy.default.name) {
            access.setDefault(AppAccess.Mode.valueOf(it))
            revision++
        }
        Text(RulesCopy.DEFAULT_HINT, fontSize = 13.sp, color = colors.onSurfaceVariant)
    }

    // Read inside the card, so a pending write or a tick recomposes the card alone.
    PendingCard(access, { revision + pendingRevision }, rows != null, labels, icons) { revision++ }

    Panel {
        Text(RulesCopy.APPS_TITLE, fontWeight = FontWeight.SemiBold)
        Text(RulesCopy.APPS_BODY)
        OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth(), label = { Text("Search apps") },
            singleLine = true, shape = shape)
        val warning = warningHue()
        RulesCopy.systemRows.filter { it.label.contains(query.trim(), ignoreCase = true) }.forEach { row ->
            val shownMode = RulesCopy.systemMode(row, policy, installedSystem)
            if (shownMode != null) {
                HorizontalDivider(color = colors.outlineVariant)
                AccessRow(null, row.label, null, warning, RulesCopy.SYSTEM_HINT, shownMode.name) { mode ->
                    row.packages.forEach { access.setMode(it, AppAccess.Mode.valueOf(mode)) }
                    revision++
                }
            }
        }
        if (rows == null) Text("Loading apps.", color = colors.onSurfaceVariant)
        shown.forEach { row ->
            val badge = RulesCopy.badge(row.pkg)
            HorizontalDivider(color = colors.outlineVariant)
            val authenticator = access.authenticator(row.pkg)
            val hint = RulesCopy.hint(row.pkg, policy, authenticator)
            val shownMode = AppAccess.modeOf(row.pkg, policy, authenticator = authenticator)
            AccessRow(icons[row.pkg], row.label, badge, warning, hint, shownMode.name) {
                access.setMode(row.pkg, AppAccess.Mode.valueOf(it))
                revision++
            }
        }
        if (!allApps && matches.size > APP_ROWS) Secondary("Show all apps") { allApps = true }
    }

    AuditCard(audit, labels)
}

/**
 * The pending requests, with Grant and Deny. Its own 30-second tick moves "asked 2 min ago" on and drops a request a
 * day old while the tab is open; the tick lives here, so the app rows never recompose for it (review IN-03).
 * [revision] reads a count that moves with any write to the access prefs, and [answered] reports a Grant or Deny
 * made here.
 */
@Composable
private fun PendingCard(access: AppAccessStore, revision: () -> Int, rowsLoaded: Boolean, labels: Map<String, String>,
    icons: MutableMap<String, ImageBitmap>, answered: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            now = System.currentTimeMillis()
        }
    }
    val pending by produceState(emptyList<AppAccess.Request>(), revision(), now) {
        value = withContext(Dispatchers.IO) { access.pending() }
    }
    // A pending app with no launcher row still gets its own label; its package shows only as a last resort.
    val pendingLabels = remember { mutableStateMapOf<String, String>() }
    LaunchedEffect(pending, rowsLoaded) {
        if (!rowsLoaded) return@LaunchedEffect
        for (request in pending) {
            if (request.pkg in labels || request.pkg in pendingLabels) continue
            val label = withContext(Dispatchers.IO) {
                runCatching {
                    context.packageManager.getApplicationLabel(context.packageManager.getApplicationInfo(request.pkg, 0)).toString()
                }.getOrNull()
            }?.takeIf { it.isNotBlank() } ?: continue
            pendingLabels[request.pkg] = label
        }
    }
    LaunchedEffect(pending) { loadIcons(context, pending.map { it.pkg }, icons) }

    Panel {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(RulesCopy.PENDING_TITLE, Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
            if (pending.isNotEmpty()) Surface(shape = RoundedCornerShape(50), color = colors.surfaceVariant) {
                Text(RulesCopy.pendingPill(pending.size), Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                    fontFamily = mono, fontSize = 12.sp)
            }
        }
        Text(RulesCopy.PENDING_BODY)
        if (!context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) {
            Secondary("Enable agent notifications") {
                context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
            }
        }
        if (pending.isEmpty()) Text(RulesCopy.PENDING_EMPTY, color = colors.onSurfaceVariant)
        pending.forEach { request ->
            val answer = { grant: Boolean ->
                scope.launch {
                    val done = withContext(Dispatchers.IO) {
                        if (grant) AppAccess.grant(context, request.pkg) else AppAccess.deny(context, request.pkg)
                    }
                    answered()
                    val said = if (!done) RulesCopy.NO_LONGER_PENDING else if (grant) "Access granted" else "Request denied"
                    Toast.makeText(context, said, Toast.LENGTH_SHORT).show()
                }
                Unit
            }
            HorizontalDivider(color = colors.outlineVariant)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                AppIcon(icons[request.pkg])
                Column(Modifier.weight(1f)) {
                    Text(labels[request.pkg] ?: pendingLabels[request.pkg] ?: request.pkg, maxLines = 2,
                        overflow = TextOverflow.Ellipsis)
                    Text(RulesCopy.askedAgo(request.at, now), fontSize = 13.sp, color = colors.onSurfaceVariant)
                }
                // Primary fills its width; the box holds it to the width of its label.
                Box(Modifier.width(IntrinsicSize.Max)) { Primary("Grant") { answer(true) } }
                TextButton({ answer(false) }, Modifier.heightIn(min = 48.dp)) { Text("Deny") }
            }
        }
    }
}

/** The audit log's rows shown until Show all. */
private const val AUDIT_ROWS = 20

/** One app's row: its icon, label and badge, then Off / Ask / Auto. */
@Composable
private fun AccessRow(icon: ImageBitmap?, label: String, badge: String?, hue: Color, hint: String?, mode: String,
    select: (String) -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            AppIcon(icon)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (badge != null) StatusBadge(badge, hue)
            }
        }
        if (hint != null) Text(hint, fontSize = 13.sp, color = colors.onSurfaceVariant)
        Choice(RulesCopy.modes, mode, select = select)
    }
}

/**
 * The last [AUDIT_ROWS] audit rows, newest first, with Show all, Export log through the system save picker, and
 * Clear log behind a confirmation. Rows are read off the main thread whenever the log changes.
 */
@Composable
private fun AuditCard(audit: AuditLog, labels: Map<String, String>) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val changes by audit.revision.collectAsState()
    val entries by produceState<List<AuditLog.Entry>?>(null, changes) {
        value = withContext(Dispatchers.IO) { audit.recent(AuditLog.MAX_ENTRIES) }
    }
    var showAll by rememberSaveable { mutableStateOf(false) }
    var clearing by rememberSaveable { mutableStateOf(false) }
    val format = remember { DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT) }
    val export = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) scope.launch {
            val ok = withContext(Dispatchers.IO) {
                runCatching {
                    checkNotNull(context.contentResolver.openOutputStream(uri, "wt")).use {
                        it.write(audit.exportJson(System.currentTimeMillis()).toByteArray())
                    }
                }.isSuccess
            }
            Toast.makeText(context, if (ok) "Audit log exported" else "Audit log export failed", Toast.LENGTH_SHORT).show()
        }
    }
    Panel {
        Text(RulesCopy.AUDIT_TITLE, fontWeight = FontWeight.SemiBold)
        Text(RulesCopy.AUDIT_BODY)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Secondary("Export log", Modifier.weight(1f)) { export.launch(RulesCopy.exportFileName(System.currentTimeMillis())) }
            TextButton({ clearing = true }, Modifier.heightIn(min = 48.dp)) { Text("Clear log") }
        }
        val list = entries.orEmpty()
        if (entries != null && list.isEmpty()) Text(RulesCopy.AUDIT_EMPTY, color = colors.onSurfaceVariant)
        (if (showAll) list else list.take(AUDIT_ROWS)).forEach { entry ->
            val app = labels[entry.pkg] ?: entry.pkg.ifEmpty { "No app" }
            Text(RulesCopy.auditLine(format.format(Date(entry.time)), app, entry), fontFamily = mono, fontSize = 12.sp,
                lineHeight = 16.sp)
        }
        if (list.size > AUDIT_ROWS) TextButton({ showAll = !showAll }, Modifier.heightIn(min = 48.dp)) {
            Text(if (showAll) "Show fewer" else "Show all")
        }
    }
    if (clearing) {
        AlertDialog(
            onDismissRequest = { clearing = false },
            title = { Text(RulesCopy.CLEAR_TITLE) },
            text = { Text(RulesCopy.CLEAR_BODY) },
            confirmButton = {
                TextButton({
                    clearing = false
                    audit.clear()
                    Toast.makeText(context, "Audit log cleared", Toast.LENGTH_SHORT).show()
                }) { Text("Clear log") }
            },
            dismissButton = { TextButton({ clearing = false }) { Text("Cancel") } },
        )
    }
}
