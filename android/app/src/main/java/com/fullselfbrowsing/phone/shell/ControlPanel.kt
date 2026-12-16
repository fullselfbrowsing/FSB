package com.fullselfbrowsing.phone.shell

import android.app.NotificationManager
import android.content.Intent
import android.provider.Settings
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.*
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.safety.NoGoList
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.record.RecordedSessionSummary
import com.fullselfbrowsing.phone.record.RecordingStats
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date

internal const val blockedSummary = "Banking, payments, authenticators, SMS, email, password managers, health and children’s apps."

@Composable
internal fun StopButton(stop: () -> Unit) {
    Button(stop, Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = shape,
        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDC2626), contentColor = Color.White)) { Text("Stop agent") }
}

@Composable
internal fun ControlPanel(paused: Boolean, scan: () -> Unit, vault: () -> Unit, stop: () -> Unit, back: () -> Unit) {
    var tab by rememberSaveable { mutableStateOf("Overview") }
    val context = LocalContext.current
    val expiry = remember { TokenStore(context.filesDir).readExpiresAt() }
    val daysLeft = expiry?.let { ((it - System.currentTimeMillis()).coerceAtLeast(0) + 86_399_999) / 86_400_000 }
    val saved = appearance()
    var draft by remember(saved) { mutableStateOf(saved) }
    var watching by rememberSaveable { mutableStateOf<String?>(null) }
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
                                    listOf((daysLeft?.let { "$it d" } ?: "Active") to "Binding", "8 kinds" to "Blocked apps", "Vol − ×3" to "Kill switch").forEach { (value, label) ->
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
                    "Rules" -> {
                        var expanded by rememberSaveable { mutableStateOf(false) }
                        Facts("Never opened" to blockedSummary,
                            "Always asks you" to "Sends, purchases, deletions, account changes, installs and permission grants.",
                            "On phone" to "You type one-time codes yourself.",
                            "Session playback" to "Screenshots of each agent action are kept on this phone for 30 days. Turn off Record sessions in Settings to stop.")
                        Secondary(if (expanded) "Hide blocked packages" else "Show blocked packages") { expanded = !expanded }
                        if (expanded) Panel {
                            Text("Names containing " + NoGoList.nameFragments.joinToString())
                            Text("Names ending in " + NoGoList.systemSuffixes.joinToString())
                            NoGoList.exact.sorted().forEach { Text(it, fontFamily = mono, fontSize = 13.sp) }
                        }
                    }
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

@Composable
internal fun Choice(options: List<String>, selected: String, select: (String) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        options.forEach { FilterChip(it == selected, { select(it) }, label = { Text(it) }) }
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
