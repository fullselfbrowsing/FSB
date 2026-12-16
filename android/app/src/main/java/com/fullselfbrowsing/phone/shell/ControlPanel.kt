package com.fullselfbrowsing.phone.shell

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.provider.Settings
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import androidx.core.graphics.drawable.toBitmap
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.act.AppCatalog
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.record.RecordedSessionSummary
import com.fullselfbrowsing.phone.record.RecordingStats
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.AuditLog
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date
import java.util.WeakHashMap

internal const val blockedSummary = "The permission screen and the package installer, always. Banking, payments, authenticators, SMS, " +
    "email, password managers, health and children’s apps, until you change them under Rules."

@Composable
internal fun StopButton(stop: () -> Unit) {
    Button(stop, Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = shape,
        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDC2626), contentColor = Color.White)) { Text("Stop agent") }
}

/**
 * The last Rules request each activity's panel handled. The panel leaves the composition whenever it closes, which
 * drops its saveable state, so this lives as long as the activity, as the activity's request counter does.
 * Read and written on the main thread only.
 */
private val handledRulesRequests = WeakHashMap<Any, Int>()

/**
 * [rulesRequest] counts the times the activity was asked to open Rules (a request notification, or a Grant the
 * service turned away). Only a request this panel has not handled switches to the Rules tab, so a later opening of
 * the panel starts on Overview as usual.
 */
@Composable
internal fun ControlPanel(paused: Boolean, scan: () -> Unit, vault: () -> Unit, stop: () -> Unit, rulesRequest: Int = 0,
    back: () -> Unit) {
    var tab by rememberSaveable { mutableStateOf("Overview") }
    val context = LocalContext.current
    val expiry = remember { TokenStore(context.filesDir).readExpiresAt() }
    val daysLeft = expiry?.let { ((it - System.currentTimeMillis()).coerceAtLeast(0) + 86_399_999) / 86_400_000 }
    val saved = appearance()
    var draft by remember(saved) { mutableStateOf(saved) }
    var watching by rememberSaveable { mutableStateOf<String?>(null) }
    val owner: Any = LocalActivity.current ?: context
    LaunchedEffect(rulesRequest) {
        if (rulesRequest > (handledRulesRequests[owner] ?: 0)) {
            handledRulesRequests[owner] = rulesRequest
            watching = null
            tab = "Rules"
        }
    }
    // Above the player, so returning from it keeps the list where it was.
    val scroll = rememberScrollState()
    BackHandler(watching != null) { watching = null }
    val open = watching
    if (open != null) {
        // The player takes the whole panel. Back, or its own Back button, returns to the Sessions tab.
        RecordingPlayer(open) { watching = null }
        return
    }
    Surface(Modifier.fillMaxSize(), color = colors.background) {
        Column(Modifier.safeDrawingPadding()) {
            Column(Modifier.weight(1f).verticalScroll(scroll).padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Header(if (paused) "Paused" else "Bound")
                Hero("Control ", "panel")
                when (tab) {
                    "Overview" -> {
                        Column(Modifier.fillMaxWidth().background(Brush.linearGradient(listOf(orange, Color(0xFFFF8C42))), shape)
                            .padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            CompositionLocalProvider(LocalContentColor provides Color(0xFF141110)) {
                                Text(if (paused) "PAUSED" else "BOUND", fontFamily = mono)
                                Text(HandsetState.agent.collectAsState().value, style = MaterialTheme.typography.headlineSmall)
                                Text(if (paused) "The agent waits for you to resume." else "The agent can drive other apps on this phone.")
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    listOf((daysLeft?.let { "$it d" } ?: "Active") to "Binding", "Per app" to "App access", "Vol − ×3" to "Kill switch").forEach { (value, label) ->
                                        Column(Modifier.weight(1f).background(Color.Black.copy(alpha = .08f), shape).padding(8.dp)) {
                                            Text(value, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold)
                                            Text(label, fontSize = 11.sp)
                                        }
                                    }
                                }
                            }
                        }
                        Secondary("Agent controls", onClick = back)
                        Secondary("Pair a new terminal", onClick = scan)
                        Secondary("Phone vault", onClick = vault)
                        StopButton(stop)
                    }
                    "Sessions" -> Sessions { watching = it }
                    "Rules" -> Rules()
                    else -> {
                        Panel {
                            Text("Theme")
                            Choice(listOf("System", "Dark", "Light"), draft.theme) { draft = draft.copy(theme = it) }
                            Spacer(Modifier.height(8.dp))
                            PillPositionPicker(draft.pillPosition) { draft = draft.copy(pillPosition = it) }
                        }
                        Panel {
                            Toggle("Animated action highlights", draft.highlights) { draft = draft.copy(highlights = it) }
                            Toggle("Tap ripples", draft.ripples) { draft = draft.copy(ripples = it) }
                            Toggle("Record sessions", draft.recording) { draft = draft.copy(recording = it) }
                        }
                        if (!context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) {
                            Secondary("Enable agent notifications") {
                                context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                    .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
                            }
                        }
                        Text("▽ " + remember { context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty() }, fontFamily = mono)
                    }
                }
            }
            if (draft != saved) Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Unsaved changes", Modifier.weight(1f))
                TextButton({ draft = saved }) { Text("Discard") }
                Button({ draft.save(context); Toast.makeText(context, "Settings saved", Toast.LENGTH_SHORT).show() }) { Text("Save") }
            }
            NavigationBar(containerColor = colors.surface) {
                listOf("Overview", "Sessions", "Rules", "Settings").forEachIndexed { i, name ->
                    NavigationBarItem(tab == name, { tab = name }, icon = { Icon(painterResource(listOf(R.drawable.ic_overview, R.drawable.ic_sessions, R.drawable.ic_rules, R.drawable.ic_settings)[i]), null) },
                        label = { Text(name) })
                }
            }
        }
    }
}

/**
 * The recorded sessions, newest first, with Watch where a recording is kept and Delete on every row.
 * Rows are read and deleted off the main thread: a row's size comes from listing its recording.
 */
@Composable
private fun Sessions(watch: (String) -> Unit) {
    var version by remember { mutableIntStateOf(0) }
    val rows by produceState<List<Pair<RecordedSessionSummary, RecordingStats>>?>(null, version) {
        value = withContext(Dispatchers.IO) { PhoneAccessibilityService.active?.sessionRows().orEmpty() }
    }
    var deleting by rememberSaveable { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Text("Recorded on this phone. Playback is look-only.")
    val list = rows ?: return
    if (list.isEmpty()) Panel { Text("No recorded sessions yet.") }
    list.forEach { (row, recording) ->
        Panel {
            Text(DateFormat.getDateTimeInstance().format(Date(row.recordedAt)))
            if (row.packageName.isNotEmpty()) Text(row.packageName, fontFamily = mono, color = colors.onSurfaceVariant)
            val count = row.actionCount ?: 0
            Text("${row.status ?: "Recorded"} · $count ${if (count == 1) "action" else "actions"}", color = colors.onSurfaceVariant)
            if (recording.available) {
                Text(PlaybackCopy.size(recording.stills, recording.bytes), fontFamily = mono, fontSize = 13.sp,
                    color = colors.onSurfaceVariant)
            } else {
                Text("No recording is kept for this session.", color = colors.onSurfaceVariant)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (recording.available) Box(Modifier.weight(1f)) { Primary("Watch") { watch(row.id) } }
                TextButton({ deleting = row.id }, Modifier.heightIn(min = 48.dp)) { Text("Delete") }
            }
        }
    }
    deleting?.let { id ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("Delete this session?") },
            text = { Text("Its recording is removed from this phone.") },
            confirmButton = {
                TextButton({
                    deleting = null
                    scope.launch {
                        withContext(Dispatchers.IO) { PhoneAccessibilityService.active?.deleteSession(id) }
                        version++
                    }
                }) { Text("Delete") }
            },
            dismissButton = { TextButton({ deleting = null }) { Text("Cancel") } },
        )
    }
}

/**
 * The owner's rules: the kept facts, the default for apps the owner has not set, the pending Ask requests, each
 * launcher app's mode, and the audit log. Labels and icons are read from the package manager off the main thread and
 * never stored.
 * The agent cannot act while this screen shows, so Grant and Deny here need no guard.
 */
@Composable
private fun Rules() {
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
                val launchable = AppAccess.launchableFrom(context, raw.map { it.packageName })
                access.setLaunchable(launchable)
                RulesCopy.appRows(raw.filter { it.packageName in launchable }, context.packageName)
            }.getOrDefault(emptyList())
        }
    }
    val labels = remember(rows) { rows.orEmpty().associate { it.pkg to it.label } }
    var query by rememberSaveable { mutableStateOf("") }
    var allApps by rememberSaveable { mutableStateOf(false) }
    val matches = remember(rows, query) { RulesCopy.search(rows.orEmpty(), query) }
    val shown = if (allApps) matches else matches.take(APP_ROWS)
    val icons = remember { mutableStateMapOf<String, ImageBitmap>() }
    LaunchedEffect(shown) { loadIcons(context, shown.map { it.pkg }, icons) }

    Facts("Always asks you" to "Sends, purchases, deletions, account changes, installs and permission grants.",
        "On phone" to "You type one-time codes yourself.",
        "Session playback" to "Screenshots of each agent action are kept on this phone for 30 days. Turn off Record sessions in Settings to stop.")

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
        val danger = dangerHue()
        val warning = warningHue()
        RulesCopy.lockedRows.filter { it.contains(query.trim(), ignoreCase = true) }.forEach { name ->
            HorizontalDivider(color = colors.outlineVariant)
            AccessRow(null, name, "Blocked", danger, RulesCopy.BLOCKED_HINT, "Off", locked = true) {}
        }
        if (rows == null) Text("Loading apps.", color = colors.onSurfaceVariant)
        shown.forEach { row ->
            val badge = RulesCopy.badge(row.pkg)
            val locked = AppAccess.locked(row.pkg)
            HorizontalDivider(color = colors.outlineVariant)
            AccessRow(icons[row.pkg], row.label, badge, if (badge == "Blocked") danger else warning,
                if (locked) RulesCopy.BLOCKED_HINT else null, AppAccess.modeOf(row.pkg, policy).name, locked) {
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

/** Reads each package's icon once, off the main thread, into [icons]. */
private suspend fun loadIcons(context: Context, packages: List<String>, icons: MutableMap<String, ImageBitmap>) {
    for (pkg in packages) {
        if (pkg in icons) continue
        val icon = withContext(Dispatchers.IO) {
            runCatching { context.packageManager.getApplicationIcon(pkg).toBitmap(96, 96).asImageBitmap() }.getOrNull()
        } ?: continue
        icons[pkg] = icon
    }
}

/** The Rules tab shows this many app rows until Show all apps. */
private const val APP_ROWS = 30

/** The audit log's rows shown until Show all. */
private const val AUDIT_ROWS = 20

/** One app's row: its icon, label and badge, then Off / Ask / Auto. A locked row is dimmed and cannot change. */
@Composable
private fun AccessRow(icon: ImageBitmap?, label: String, badge: String?, hue: Color, hint: String?, mode: String,
    locked: Boolean, select: (String) -> Unit) {
    Column(Modifier.fillMaxWidth().alpha(if (locked) .6f else 1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            AppIcon(icon)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (badge != null) StatusBadge(badge, hue)
            }
        }
        if (hint != null) Text(hint, fontSize = 13.sp, color = colors.onSurfaceVariant)
        Choice(RulesCopy.modes, mode, enabled = !locked, select = select)
    }
}

/** An app's icon at 40 dp, or a plain tile until it loads, and for the system screens that have none to show. */
@Composable
private fun AppIcon(icon: ImageBitmap?) {
    if (icon != null) {
        Image(icon, null, Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)))
    } else {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(colors.surfaceVariant),
            contentAlignment = Alignment.Center) {
            Icon(painterResource(R.drawable.ic_rules), null, Modifier.size(20.dp), tint = colors.onSurfaceVariant)
        }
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

@Composable
internal fun Choice(options: List<String>, selected: String, enabled: Boolean = true, select: (String) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        options.forEach { FilterChip(it == selected, { select(it) }, label = { Text(it) }, enabled = enabled) }
    }
}

@Composable
private fun Toggle(label: String, checked: Boolean, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(value = checked, role = Role.Switch, onValueChange = change),
        verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f))
        Switch(checked, null)
    }
}
