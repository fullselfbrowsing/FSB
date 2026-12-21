package com.fullselfbrowsing.phone.shell

import android.animation.ValueAnimator
import android.content.res.Configuration
import android.graphics.BitmapFactory
import android.graphics.RectF
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.withSave
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.FeedbackPainter
import com.fullselfbrowsing.phone.indicator.PillPainter
import com.fullselfbrowsing.phone.indicator.PillPosition
import com.fullselfbrowsing.phone.indicator.PillReel
import com.fullselfbrowsing.phone.record.RecordedFrame
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.record.RecordingTimeline
import com.fullselfbrowsing.phone.record.Storyboard
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.text.DateFormat
import java.util.Date
import kotlin.math.roundToInt

/**
 * Look-only playback of a recorded session. It reads the recording from this app's private storage and
 * draws it: the stills, and FSB's overlay, its status pill included, drawn again over them by the painters
 * the live overlay uses.
 * It has no way to reach the agent, the bridge, or another app.
 */
@Composable
internal fun RecordingPlayer(sessionId: String, back: () -> Unit) {
    val context = LocalContext.current
    val store = remember { RecordingStore(File(context.filesDir, RecordingStore.DIRECTORY)) }
    var loading by remember(sessionId) { mutableStateOf(true) }
    var timeline by remember(sessionId) { mutableStateOf<RecordingTimeline?>(null) }
    LaunchedEffect(sessionId) {
        timeline = withContext(Dispatchers.IO) { store.timeline(sessionId) }
        loading = false
    }
    val record = timeline
    val story = remember(record) { record?.let(::Storyboard) }
    // Read once: playback follows the system's reduced-motion setting the way the live overlay does.
    val animate = remember { ValueAnimator.areAnimatorsEnabled() }
    val position = remember(sessionId) { mutableLongStateOf(0L) }
    var playing by remember(sessionId) { mutableStateOf(false) }
    var speed by remember { mutableFloatStateOf(1f) }
    val duration = story?.durationMs ?: 0L

    // Advances on the display's frame clock. Everything drawn is computed from the position, so a seek
    // or a speed change only moves the position.
    LaunchedEffect(playing, speed, story) {
        val board = story ?: return@LaunchedEffect
        if (!playing) return@LaunchedEffect
        if (position.longValue >= board.durationMs) position.longValue = 0
        var exact = position.longValue.toDouble()
        var shown = position.longValue
        var last = withFrameNanos { it }
        while (true) {
            val frame = withFrameNanos { it }
            if (position.longValue != shown) exact = position.longValue.toDouble()
            exact += Storyboard.advance(frame - last, speed)
            last = frame
            shown = exact.toLong().coerceAtMost(board.durationMs)
            position.longValue = shown
            if (shown >= board.durationMs) {
                playing = false
                break
            }
        }
    }

    // Only the stills the current beat and the next one show are decoded.
    val images = remember(sessionId) { mutableStateMapOf<String, ImageBitmap>() }
    val needed by remember(story, position) {
        derivedStateOf {
            val board = story ?: return@derivedStateOf emptySet<String>()
            val frames = record?.frames.orEmpty()
            val now = position.longValue
            AHEAD.flatMap { offset ->
                val state = board.stateAt(now + offset)
                listOf(state.base, state.over)
            }.mapNotNull { frames.getOrNull(it)?.still }.toSet()
        }
    }
    LaunchedEffect(needed) {
        images.keys.filter { it !in needed }.forEach { images.remove(it) }
        for (name in needed) {
            if (name in images) continue
            val image = withContext(Dispatchers.IO) {
                store.still(sessionId, name)?.let { BitmapFactory.decodeFile(it.path) }?.asImageBitmap()
            } ?: continue
            images[name] = image
        }
    }

    val ready = story != null
    Surface(Modifier.fillMaxSize(), color = colors.background) {
        Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal = 24.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(PlaybackCopy.title, style = MaterialTheme.typography.headlineSmall)
                    record?.let { recorded ->
                        val pkg = recorded.actions.firstOrNull()?.packageName.orEmpty()
                        Text(DateFormat.getDateTimeInstance().format(Date(recorded.startedAt)) +
                            if (pkg.isEmpty()) "" else " · $pkg", color = colors.onSurfaceVariant, fontSize = 13.sp)
                    }
                }
                TextButton(back, Modifier.heightIn(min = 48.dp)) { Text("Back") }
            }
            if (record?.truncated == true) Text(PlaybackCopy.truncated, color = colors.onSurfaceVariant)
            Stage(record, story, position, images, animate, playing, ready, loading) { playing = !playing }
            Caption(record, story, position)
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton({ story?.let { position.longValue = it.previous(position.longValue) } }, Modifier.size(48.dp), enabled = ready) {
                    Icon(painterResource(R.drawable.ic_previous), "Previous action")
                }
                IconButton({ playing = !playing }, Modifier.size(48.dp), enabled = ready) {
                    Icon(painterResource(if (playing) R.drawable.ic_pause else R.drawable.ic_play), if (playing) "Pause" else "Play")
                }
                IconButton({ story?.let { position.longValue = it.next(position.longValue) } }, Modifier.size(48.dp), enabled = ready) {
                    Icon(painterResource(R.drawable.ic_next), "Next action")
                }
                Spacer(Modifier.weight(1f))
                val seconds by remember(position) { derivedStateOf { position.longValue / 1_000 } }
                Text(Storyboard.clock(seconds * 1_000) + " / " + Storyboard.clock(duration), fontFamily = mono, fontSize = 13.sp)
            }
            Scrubber(story, position, ready)
            Choice(PlaybackCopy.speeds, PlaybackCopy.labelOf(speed)) { speed = PlaybackCopy.speedOf(it) }
            Text(PlaybackCopy.footnote, color = colors.onSurfaceVariant, fontSize = 13.sp)
        }
    }
}

/**
 * The scrubber follows the position without recomposing: a snapshot flow moves the slider's own state, and
 * the track reads it while drawing. A drag moves the position, and playback carries on from there.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Scrubber(story: Storyboard?, position: MutableLongState, ready: Boolean) {
    val duration = story?.durationMs ?: 0L
    val state = remember(duration) { SliderState(0f, 0, 0f..duration.coerceAtLeast(1).toFloat()) }
    LaunchedEffect(state, position) {
        snapshotFlow { position.longValue }.collect { state.value = it.toFloat() }
    }
    val ticks = remember(story) {
        story?.let { board -> board.ticks.map { it / board.durationMs.toFloat() } }.orEmpty()
    }
    val active = colors.primary
    val inactive = colors.outlineVariant
    val tickInk = colors.onSurfaceVariant
    Slider(
        state = state,
        onValueChange = {
            state.value = it
            position.longValue = it.toLong()
        },
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Seek" },
        enabled = ready,
        track = { ScrubTrack(it, ticks, active, inactive, tickInk) },
    )
}

/** How far ahead of the position to decode stills: one beat and a half of playback. */
private val AHEAD = listOf(0L, 250L, 600L, 1_100L, 1_350L, 1_600L, 1_850L, 2_400L)

private val NO_BARS = WindowInsets(0, 0, 0, 0)

@Composable
private fun ColumnScope.Stage(
    record: RecordingTimeline?,
    story: Storyboard?,
    position: MutableLongState,
    images: Map<String, ImageBitmap>,
    animate: Boolean,
    playing: Boolean,
    ready: Boolean,
    loading: Boolean,
    toggle: () -> Unit,
) {
    val painter = remember { FeedbackPainter() }
    val reel = remember(record, story) { if (record == null || story == null) null else PillReel(record, story.ticks) }
    val look = appearance()
    // What the live pill keeps clear of. It fits a still taken with the phone held as it is now.
    val bars = WindowInsets.systemBars.union(WindowInsets.displayCutout)
    val wide = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
    val measurer = rememberTextMeasurer()
    val ink = colors.onSurfaceVariant
    val slateFill = colors.surface
    val style = MaterialTheme.typography.bodyMedium.copy(color = ink, textAlign = TextAlign.Center)
    val targets = remember(record) {
        record?.actions.orEmpty().map { action ->
            action.bounds?.let { RectF(it.left.toFloat(), it.top.toFloat(), it.right.toFloat(), it.bottom.toFloat()) }
        }
    }
    Box(Modifier.weight(1f).fillMaxWidth().clip(shape).background(colors.surfaceVariant)
        // The stage is a picture, not the recorded app. Touching it only plays or pauses.
        .clickable(remember { MutableInteractionSource() }, null, enabled = ready,
            onClickLabel = if (playing) "Pause" else "Play", onClick = toggle)) {
        when {
            loading -> Text(PlaybackCopy.loading, Modifier.align(Alignment.Center), color = ink)
            record == null || story == null ->
                Text(PlaybackCopy.missing, Modifier.align(Alignment.Center).padding(24.dp), color = ink, textAlign = TextAlign.Center)
            else -> Canvas(Modifier.fillMaxSize().padding(8.dp)) {
                val state = story.stateAt(position.longValue, animate)
                val reference = record.frames.firstOrNull { it.still != null }?.let { Size(it.width.toFloat(), it.height.toFloat()) }
                    ?: Size(record.width.toFloat(), record.height.toFloat())
                frame(record.frames.getOrNull(state.base), reference, images, 1f, measurer, style, slateFill)
                if (state.over >= 0 && state.fade > 0f) {
                    frame(record.frames.getOrNull(state.over), reference, images, state.fade, measurer, style, slateFill)
                }
                val shown = record.frames.getOrNull(state.base)
                val source = if (shown?.still != null) Size(shown.width.toFloat(), shown.height.toFloat()) else reference
                val area = fit(source)
                if (area.width <= 0f || source.width <= 0f) return@Canvas
                val scale = area.width / source.width
                val safe = if ((source.width > source.height) == wide) bars else NO_BARS
                val pillLook = PillReel.Look(
                    PillPainter.Screen.of(source.width / record.density, source.height / record.density,
                        safe.getLeft(this, layoutDirection) / density, safe.getTop(this) / density,
                        safe.getRight(this, layoutDirection) / density, safe.getBottom(this) / density),
                    PillPosition.of(look.pillPosition), look.highlights, animate,
                )
                drawIntoCanvas { canvas ->
                    val native = canvas.nativeCanvas
                    native.withSave {
                        translate(area.left, area.top)
                        scale(scale, scale)
                        clipRect(0f, 0f, source.width, source.height)
                        // As live: the edge glow is part of the action highlights and follows that setting.
                        if (look.highlights) {
                            painter.edge(this, source.width.toInt(), source.height.toInt(), record.density,
                                FeedbackPainter.Edge.steady(state.acting))
                        }
                        val action = record.actions.getOrNull(state.action)
                        if (action != null && action.marked && state.markAgeMs >= 0) {
                            painter.mark(this, record.density, state.markAgeMs, animate, state.acting, targets[state.action],
                                action.x.toFloat(), action.y.toFloat(), action.tapped, look.highlights, look.ripples,
                                source.width, source.height)
                        }
                        // Last, as live: the pill's window is above the glow's.
                        reel?.draw(this, position.longValue, pillLook)
                    }
                }
            }
        }
    }
}

private fun DrawScope.fit(source: Size): Rect {
    if (source.width <= 0f || source.height <= 0f) return Rect(Offset.Zero, size)
    val scale = minOf(size.width / source.width, size.height / source.height)
    val width = source.width * scale
    val height = source.height * scale
    return Rect(Offset((size.width - width) / 2, (size.height - height) / 2), Size(width, height))
}

private fun DrawScope.frame(
    frame: RecordedFrame?,
    reference: Size,
    images: Map<String, ImageBitmap>,
    alpha: Float,
    measurer: TextMeasurer,
    style: TextStyle,
    slateFill: Color,
) {
    val still = frame?.still
    if (still != null) {
        val image = images[still] ?: return
        val area = fit(Size(frame.width.toFloat(), frame.height.toFloat()))
        drawImage(image, dstOffset = IntOffset(area.left.roundToInt(), area.top.roundToInt()),
            dstSize = IntSize(area.width.roundToInt(), area.height.roundToInt()), alpha = alpha)
        return
    }
    val area = fit(reference)
    drawRect(slateFill, area.topLeft, area.size, alpha = alpha)
    val layout = measurer.measure(PlaybackCopy.slate(frame?.slate), style,
        constraints = Constraints(maxWidth = (area.width * .8f).roundToInt().coerceAtLeast(1)))
    drawText(layout, topLeft = Offset(area.center.x - layout.size.width / 2f, area.center.y - layout.size.height / 2f), alpha = alpha)
}

@Composable
private fun Caption(record: RecordingTimeline?, story: Storyboard?, position: MutableLongState) {
    val index by remember(story, position) { derivedStateOf { story?.actionAt(position.longValue) ?: -1 } }
    val action = record?.actions?.getOrNull(index)
    Column(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(PlaybackCopy.eyebrow, fontFamily = mono, fontSize = 12.sp, color = colors.onSurfaceVariant)
        Text(action?.summary ?: PlaybackCopy.start, fontSize = 16.sp)
        Text(if (action == null) "at 0:00" else "${action.tool} · at ${story?.elapsedLabel(index)}",
            fontFamily = mono, fontSize = 13.sp, color = colors.onSurfaceVariant)
    }
}

/** The scrubber's line, with a tick where each action's beat starts. Drawn in the slider's own track space. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ScrubTrack(state: SliderState, ticks: List<Float>, active: Color, inactive: Color, tickInk: Color) {
    Canvas(Modifier.fillMaxWidth().height(24.dp)) {
        val y = size.height / 2
        val stroke = 4.dp.toPx()
        drawLine(inactive, Offset(0f, y), Offset(size.width, y), stroke, StrokeCap.Round)
        drawLine(active, Offset(0f, y), Offset(size.width * state.coercedValueAsFraction, y), stroke, StrokeCap.Round)
        for (tick in ticks) {
            val x = size.width * tick
            drawLine(tickInk, Offset(x, 0f), Offset(x, y - stroke), 2.dp.toPx())
        }
    }
}
