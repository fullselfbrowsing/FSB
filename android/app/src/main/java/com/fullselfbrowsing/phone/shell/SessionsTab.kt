package com.fullselfbrowsing.phone.shell

import android.graphics.BitmapFactory
import androidx.compose.animation.core.EaseOut
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.record.RecordedSessionSummary
import com.fullselfbrowsing.phone.record.RecordingStats
import com.fullselfbrowsing.phone.record.RecordingStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.math.roundToInt

/** The Sessions tab with the accessibility service off: the recordings are kept, and listed once FSB is on. */
internal val SESSIONS_NEED_SERVICE: String get() = words(R.string.sessions_sessions_need_service)

/**
 * The sessions swiped away. The last one can still come back: its row goes at once, and its files when its time is up,
 * when another is swiped away, or when the person leaves the app. [run] does the deleting, off the main thread and
 * whatever happens to the screen that asked.
 */
@Stable
internal class SessionBin(private val run: (() -> Unit) -> Unit = { task -> disk.launch { task() } }) {
    private class Waiting(val id: String, val remove: () -> Unit)

    private val gone = mutableStateSetOf<String>()
    private var last by mutableStateOf<Waiting?>(null)

    /** The session that Undo brings back, or null. */
    val waiting: String? get() = last?.id

    fun hides(id: String): Boolean = id == last?.id || id in gone

    /** Hides a session. [remove] deletes it for good once Undo is over. */
    fun delete(id: String, remove: () -> Unit) {
        empty()
        last = Waiting(id, remove)
    }

    fun undo() {
        last = null
    }

    /** Deletes the last one for good. */
    fun empty() {
        val waiting = last ?: return
        // It stays hidden while its files go, and in a list read before they went.
        gone += waiting.id
        last = null
        run(waiting.remove)
    }

    companion object {
        /** How long Undo is offered. */
        const val UNDO_MS = 6_000L
        val DELETED: String get() = words(R.string.sessions_deleted)
        val UNDO: String get() = words(R.string.sessions_undo)
        private val disk = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }
}

/** One session as the list shows it. */
private class SessionLine(val row: RecordedSessionSummary, val recording: RecordingStats, val cover: File?)

/**
 * The recorded sessions, newest first. A row with a recording plays it, and every row is swiped away to delete it.
 * They are read off the main thread: a row's size comes from listing its recording.
 * They are listed through the accessibility service. With FSB off in Accessibility, as after a Kill, the tab says
 * so instead of claiming there are no recordings (review WR-06).
 */
@Composable
internal fun Sessions(bin: SessionBin, watch: (String) -> Unit) {
    val service = PhoneAccessibilityService.activeState.collectAsState().value
    val context = LocalContext.current
    val rows by produceState<List<SessionLine>?>(null, service) {
        value = withContext(Dispatchers.IO) {
            val store = RecordingStore(File(context.filesDir, RecordingStore.DIRECTORY))
            service?.sessionRows().orEmpty().map { (row, recording) -> SessionLine(row, recording, store.cover(row.id)) }
        }
    }
    Text(words(R.string.sessions_caption), fontSize = 13.sp, color = colors.onSurfaceVariant)
    if (service == null) {
        Panel { Text(SESSIONS_NEED_SERVICE) }
        return
    }
    val list = rows?.filter { !bin.hides(it.row.id) } ?: return
    if (list.isEmpty()) Panel { Text(words(R.string.sessions_none)) }
    val names = appLabels(remember(rows) { rows.orEmpty().map { it.row.packageName }.filter { it.isNotEmpty() }.distinct() })
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        list.forEach { line ->
            val id = line.row.id
            key(id) {
                SessionRow(line, names[line.row.packageName], { watch(id) }) {
                    // The service that listed it does it when FSB was turned off since, so a deletion the person saw happens.
                    bin.delete(id) { (PhoneAccessibilityService.active ?: service).deleteSession(id) }
                }
            }
        }
    }
}

/**
 * A session's row over its red Delete. It follows a finger to the left, or to the right in a language written that way.
 * Let go past [SWIPE] it leaves and the session is deleted; before that it goes back. TalkBack offers Delete as an
 * action, and a keyboard's Delete key does the same.
 */
@Composable
private fun SessionRow(line: SessionLine, app: String?, watch: () -> Unit, delete: () -> Unit) {
    var dx by remember { mutableFloatStateOf(0f) }
    val far = with(LocalDensity.current) { SWIPE.toPx() }
    var width by remember { mutableIntStateOf(0) }
    val drag = rememberDraggableState { dx = (dx + it).coerceAtMost(0f) }
    val title = sessionTitle(line.row.recordedAt, app)
    val detail = PlaybackCopy.rowDetail(line.recording.bytes.takeIf { line.recording.available }, line.row.actionCount ?: 0)
    Box(Modifier.onSizeChanged { width = it.width }) {
        if (dx < 0f) Row(Modifier.matchParentSize().background(DELETE_RED, shape).padding(end = 24.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End), verticalAlignment = Alignment.CenterVertically) {
            Icon(painterResource(R.drawable.ic_trash), null, tint = Color.White)
            Text(DELETE, color = Color.White, fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium)
        }
        Surface(Modifier.fillMaxWidth().offset { IntOffset(dx.roundToInt(), 0) }
            .draggable(drag, Orientation.Horizontal, reverseDirection = LocalLayoutDirection.current == LayoutDirection.Rtl,
                onDragStopped = {
                    // Both ways the row settles in 180 ms, or at once with the system's animations off.
                    val leaves = dx < -far
                    animate(dx, if (leaves) -width.toFloat() else 0f, animationSpec = tween(180, easing = EaseOut)) { at, _ -> dx = at }
                    if (leaves) delete()
                })
            .onKeyEvent { event ->
                (event.type == KeyEventType.KeyUp && (event.key == Key.Delete || event.key == Key.Backspace)).also { if (it) delete() }
            }
            .then(if (line.recording.available) Modifier.clip(shape).clickable(onClickLabel = words(R.string.sessions_watch), onClick = watch) else Modifier.focusable())
            .semantics(mergeDescendants = true) { customActions = listOf(CustomAccessibilityAction(DELETE) { delete(); true }) },
            shape = shape, color = colors.surface, border = BorderStroke(1.dp, colors.outlineVariant)) {
            Row(Modifier.heightIn(min = 88.dp).padding(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Thumbnail(line)
                Column(Modifier.weight(1f)) {
                    Text(title, fontWeight = FontWeight.Medium, letterSpacing = .2.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(detail, fontSize = 14.sp, lineHeight = 20.sp, color = colors.onSurfaceVariant)
                }
            }
        }
    }
}

private val DELETE: String get() = words(R.string.common_delete)
private val DELETE_RED = FsbTokens.color(FsbTokens.danger)

/** How far a row is pulled before letting go deletes it. */
private val SWIPE = 112.dp

/** The recording's first picture with a play mark on it, or a mark that says there is no recording. */
@Composable
private fun Thumbnail(line: SessionLine) {
    val target = with(LocalDensity.current) { 64.dp.roundToPx() }
    val image by produceState<ImageBitmap?>(null, line) {
        value = withContext(Dispatchers.IO) { line.cover?.let { thumbnail(it, target) } }
    }
    Box(Modifier.size(48.dp, 64.dp).clip(RoundedCornerShape(8.dp)).background(colors.surfaceVariant), contentAlignment = Alignment.Center) {
        // The upper part of a screen says more than its middle, so the cut leans up.
        image?.let { Image(it, null, Modifier.fillMaxSize(), BiasAlignment(0f, -.44f), ContentScale.Crop) }
        if (line.recording.available) Image(painterResource(R.drawable.ic_play_badge), null)
        else Icon(painterResource(R.drawable.ic_no_recording), null, tint = colors.onSurfaceVariant)
    }
}

/** [file] decoded no larger than a [side] pixel tall thumbnail needs. */
private fun thumbnail(file: File, side: Int): ImageBitmap? {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, size)
    val short = minOf(size.outWidth, size.outHeight)
    if (short <= 0) return null
    var sample = 1
    while (short / (sample * 2) >= side) sample *= 2
    return BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })?.asImageBitmap()
}
