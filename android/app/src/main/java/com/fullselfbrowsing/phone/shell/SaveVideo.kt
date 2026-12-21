package com.fullselfbrowsing.phone.shell

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas as BitmapCanvas
import android.net.Uri
import android.util.Log
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.record.Gallery
import com.fullselfbrowsing.phone.record.NoSpaceException
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.record.RecordingTimeline
import com.fullselfbrowsing.phone.record.Storyboard
import com.fullselfbrowsing.phone.record.VideoExport
import com.fullselfbrowsing.phone.record.VideoPlan
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import java.io.File
import java.io.IOException

/** How saving a session as a video stands, for the session [id]. */
internal sealed interface VideoSave {
    val id: String

    data class Saving(override val id: String, val percent: Int) : VideoSave
    data class Saved(override val id: String, val video: Uri) : VideoSave
    data class Failed(override val id: String, val noSpace: Boolean, val again: () -> Unit) : VideoSave
}

/** What the video shows: the recording as the player draws it, with the settings the player follows. */
internal class VideoRequest(
    val record: RecordingTimeline,
    val app: String,
    val look: PlaybackPainter.Look,
    val bars: PlaybackPainter.Bars,
    val slate: PlaybackPainter.Slate,
)

/**
 * Saves a session to the phone's gallery when the person asks for it. The picture is [PlaybackPainter]'s, so the video
 * shows what the player shows, slates included. It runs on while the person looks at something else in FSB, one at a time.
 */
internal object VideoSaves {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val current = MutableStateFlow<VideoSave?>(null)
    private var job: Job? = null

    val state: StateFlow<VideoSave?> = current

    /** Called on the main thread, as are [stop] and [close]. */
    fun start(context: Context, request: VideoRequest) {
        if (current.value is VideoSave.Saving) return
        val app = context.applicationContext
        val id = request.record.sessionId
        current.value = VideoSave.Saving(id, 0)
        val made = scope.launch(start = CoroutineStart.LAZY) {
            val mine = coroutineContext.job
            val end = try {
                VideoSave.Saved(id, write(app, request) { percent ->
                    ensureActive()
                    show(mine, VideoSave.Saving(id, percent))
                })
            } catch (stopped: CancellationException) {
                throw stopped
            } catch (failure: Exception) {
                // The reason stays on the phone, and holds nothing from the recording.
                Log.w("fsb", "video not saved: ${failure.javaClass.simpleName} ${failure.message}")
                VideoSave.Failed(id, failure is NoSpaceException) { start(app, request) }
            }
            show(mine, end)
        }
        synchronized(this) { job = made }
        made.start()
    }

    @Synchronized
    fun stop() {
        job?.cancel()
        job = null
        current.value = null
    }

    /** What [maker] says, unless it was stopped meanwhile: its last word must not come after Cancel, or into another's. */
    @Synchronized
    private fun show(maker: Job, now: VideoSave) {
        if (job === maker) current.value = now
    }

    /** The person has read [seen], or its time is up. */
    fun close(seen: VideoSave) {
        current.compareAndSet(seen, null)
    }

    private fun write(context: Context, request: VideoRequest, step: (Int) -> Unit): Uri {
        val record = request.record
        val store = RecordingStore(File(context.filesDir, RecordingStore.DIRECTORY))
        val story = Storyboard(record)
        val stills = Stills(store, record.sessionId)
        val first = record.frames.firstNotNullOfOrNull { frame -> frame.still?.let(stills::get) }
        val width = first?.width ?: SLATE_WIDTH
        val height = first?.height ?: (SLATE_WIDTH.toLong() * record.height / record.width.coerceAtLeast(1)).toInt()
        val gallery = Gallery(context.contentResolver)
        val name = Gallery.nameFor(request.app, record.startedAt)
        val plans = VideoPlan.of(width, height, story.durationMs)
        plans.forEachIndexed { index, plan ->
            // The slate's words keep the size they have on this phone's screen, next to the recorded one.
            val dp = plan.width / (record.width / record.density)
            val painters = List(Runtime.getRuntime().availableProcessors().minus(1).coerceIn(1, MAX_PAINTERS)) {
                val painter = PlaybackPainter(record, story, request.slate.copy(textSize = SLATE_TEXT_DP * dp))
                return@List fun(canvas: BitmapCanvas, t: Long) {
                    painter.draw(canvas, plan.width.toFloat(), plan.height.toFloat(), t, request.look, request.bars, stills::get)
                }
            }
            try {
                return gallery.save(name, plan.bytes) { file -> VideoExport(plan, painters).write(file, step) }
            } catch (failure: Exception) {
                // An encoder that refuses the full size may take the smaller one.
                if (failure is CancellationException || failure is NoSpaceException || index == plans.lastIndex) throw failure
            }
        }
        throw IOException("no plan")
    }

    /** The recording's stills, the last few kept decoded: playback asks for one or two at a time, in order. */
    private class Stills(private val store: RecordingStore, private val id: String) {
        private val kept = object : LinkedHashMap<String, Bitmap?>(8, .75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Bitmap?>) = size > 4
        }

        @Synchronized
        fun get(name: String): Bitmap? = kept.getOrPut(name) { store.still(id, name)?.let { BitmapFactory.decodeFile(it.path) } }
    }

    private const val SLATE_WIDTH = 720
    /** Each holds a picture as large as the video, and more than a few would warm the phone for little. */
    private const val MAX_PAINTERS = 3
    private const val SLATE_TEXT_DP = 14f
}

/** Opens a saved video in the phone's own gallery or player. */
private fun openVideo(context: Context, video: Uri) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(video, Gallery.MIME)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        // No app on this phone plays videos. It is in Movies/FSB all the same.
    }
}

/** Save to gallery at the top of the picture: the button, how far it is, or a check once it is saved. */
@Composable
internal fun SaveButton(record: RecordingTimeline, app: String, look: PlaybackPainter.Look, bars: PlaybackPainter.Bars,
    slate: PlaybackPainter.Slate, tint: Color, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val save by VideoSaves.state.collectAsState()
    val mine = save?.takeIf { it.id == record.sessionId }
    Box(modifier.size(48.dp), contentAlignment = Alignment.Center) {
        when (mine) {
            is VideoSave.Saving -> {
                val done = orange
                Canvas(Modifier.size(24.dp).clearAndSetSemantics { contentDescription = PlaybackCopy.SAVING_SAID }) {
                    val stroke = 2.4.dp.toPx()
                    drawCircle(tint.copy(alpha = .25f), 9.dp.toPx(), style = Stroke(stroke))
                    drawArc(done, -90f, 360f * mine.percent / 100f, false, Offset(3.dp.toPx(), 3.dp.toPx()),
                        Size(18.dp.toPx(), 18.dp.toPx()), style = Stroke(stroke, cap = StrokeCap.Round))
                }
            }
            is VideoSave.Saved -> Icon(painterResource(R.drawable.ic_check), PlaybackCopy.SAVED_SAID, tint = colors.primary)
            else -> IconButton({ VideoSaves.start(context, VideoRequest(record, app, look, bars, slate)) }, Modifier.size(48.dp),
                // One at a time: another session's video is still being made.
                enabled = save !is VideoSave.Saving, colors = IconButtonDefaults.iconButtonColors(contentColor = tint)) {
                Icon(painterResource(R.drawable.ic_download), PlaybackCopy.SAVE)
            }
        }
    }
}

/** The message about a video being saved: how far it is with Cancel, then Open or Try again. */
@Composable
internal fun SaveMessage(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val access = LocalAccessibilityManager.current
    val save = VideoSaves.state.collectAsState().value ?: return
    if (save !is VideoSave.Saving) LaunchedEffect(save) {
        val stays = if (save is VideoSave.Saved) SAVED_MS else FAILED_MS
        delay(access?.calculateRecommendedTimeoutMillis(stays, containsText = true, containsControls = true) ?: stays)
        VideoSaves.close(save)
    }
    when (save) {
        is VideoSave.Saving -> MessageBar(PlaybackCopy.saving(save.percent), modifier, PlaybackCopy.CANCEL, PlaybackCopy.SAVING_SAID) { VideoSaves.stop() }
        is VideoSave.Saved -> MessageBar(PlaybackCopy.SAVED, modifier, PlaybackCopy.OPEN) {
            VideoSaves.close(save)
            openVideo(context, save.video)
        }
        is VideoSave.Failed -> MessageBar(PlaybackCopy.notSaved(save.noSpace), modifier, PlaybackCopy.TRY_AGAIN) { save.again() }
    }
}

/** How long the message stays once the video is saved, or was not. */
private const val SAVED_MS = 5_000L
private const val FAILED_MS = 10_000L
