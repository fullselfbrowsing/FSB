package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.unit.*
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.record.RecordedSessionSummary
import com.fullselfbrowsing.phone.record.RecordingStats
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date

/** The Sessions tab with the accessibility service off: the recordings are kept, and listed once FSB is on. */
internal const val SESSIONS_NEED_SERVICE = "Turn FSB on in Accessibility to list recorded sessions."

/**
 * The recorded sessions, newest first, with Watch where a recording is kept and Delete on every row.
 * Rows are read and deleted off the main thread: a row's size comes from listing its recording.
 * They are listed through the accessibility service. With FSB off in Accessibility, as after a Kill, the tab says
 * so instead of claiming there are no recordings (review WR-06).
 */
@Composable
internal fun Sessions(watch: (String) -> Unit) {
    val service = PhoneAccessibilityService.activeState.collectAsState().value
    var version by remember { mutableIntStateOf(0) }
    val rows by produceState<List<Pair<RecordedSessionSummary, RecordingStats>>?>(null, version, service) {
        value = withContext(Dispatchers.IO) { service?.sessionRows().orEmpty() }
    }
    var deleting by rememberSaveable { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Text("Recorded on this phone. Playback is look-only.")
    if (service == null) {
        Panel { Text(SESSIONS_NEED_SERVICE) }
        return
    }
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
