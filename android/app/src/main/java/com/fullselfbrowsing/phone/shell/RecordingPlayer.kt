package com.fullselfbrowsing.phone.shell

import android.animation.ValueAnimator
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.view.accessibility.AccessibilityManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.PillPosition
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.record.RecordingTimeline
import com.fullselfbrowsing.phone.record.Storyboard
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.io.File

/** One recording being played: where playback is, whether it runs and how fast. Everything drawn is computed from it. */
@Stable
internal class Playback {
    val position = mutableLongStateOf(0L)
    var playing by mutableStateOf(false)
    var speed by mutableFloatStateOf(1f)
}

/**
 * Look-only playback of a recorded session. It reads the recording from this app's private storage and draws it with
 * [PlaybackPainter]. It has no way to reach the agent, the bridge, or another app.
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
    val playback = remember(sessionId) { Playback() }
    val position = playback.position
    var full by rememberSaveable(sessionId) { mutableStateOf(false) }

    // Advances on the display's frame clock. Everything drawn is computed from the position, so a seek
    // or a speed change only moves the position.
    LaunchedEffect(playback.playing, playback.speed, story) {
        val board = story ?: return@LaunchedEffect
        if (!playback.playing) return@LaunchedEffect
        if (position.longValue >= board.durationMs) position.longValue = 0
        var exact = position.longValue.toDouble()
        var shown = position.longValue
        var last = withFrameNanos { it }
        while (true) {
            val frame = withFrameNanos { it }
            if (position.longValue != shown) exact = position.longValue.toDouble()
            exact += Storyboard.advance(frame - last, playback.speed)
            last = frame
            shown = exact.toLong().coerceAtMost(board.durationMs)
            position.longValue = shown
            if (shown >= board.durationMs) {
                playback.playing = false
                break
            }
        }
    }

    // Only the stills the current beat and the next one show are decoded.
    val images = remember(sessionId) { mutableStateMapOf<String, Bitmap>() }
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
            images[name] = withContext(Dispatchers.IO) {
                store.still(sessionId, name)?.let { BitmapFactory.decodeFile(it.path) }
            } ?: continue
        }
    }

    val pkg = record?.actions?.firstOrNull()?.packageName.orEmpty()
    val app = appLabels(listOf(pkg))[pkg].orEmpty()
    val title = record?.let { sessionTitle(it.startedAt, app) }
    val slate = PlaybackPainter.Slate(colors.surface.toArgb(), colors.onSurfaceVariant.toArgb(),
        with(LocalDensity.current) { 14.sp.toPx() })
    val painter = remember(record, story, slate) {
        if (record == null || story == null) null else PlaybackPainter(record, story, slate)
    }
    val look = playbackLook(animate)
    val bars = playbackBars()
    if (full && record != null && story != null && painter != null) {
        BackHandler { full = false }
        FullScreen(record, story, playback, title.orEmpty(),
            save = { tint -> SaveButton(record, app, look, bars, slate, tint) },
            picture = { modifier -> Picture(painter, position, images, look, bars, modifier) }) { full = false }
        return
    }

    Surface(Modifier.fillMaxSize(), color = colors.background) {
        Box(Modifier.fillMaxSize().safeDrawingPadding()) {
            Column(Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(PlaybackCopy.title, style = MaterialTheme.typography.headlineSmall)
                        if (title != null) Text(title, color = colors.onSurfaceVariant, fontSize = 13.sp)
                    }
                    TextButton(back, Modifier.heightIn(min = 48.dp)) { Text("Back") }
                }
                if (record?.truncated == true) Text(PlaybackCopy.truncated, color = colors.onSurfaceVariant)
                Stage(playback, loading, painter?.let { { modifier -> Picture(it, position, images, look, bars, modifier) } },
                    save = { modifier -> if (record != null) SaveButton(record, app, look, bars, slate, colors.onSurface, modifier) }) { full = true }
                Caption(record, story, position)
                // A recording runs left to right in every language, as a video's controls do.
                LeftToRight {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Transport(story, playback)
                        Spacer(Modifier.weight(1f))
                        Clock(story, position)
                    }
                    Scrubber(story, position, colors.primary, colors.outlineVariant, colors.onSurfaceVariant)
                    Choice(PlaybackCopy.speeds, PlaybackCopy.labelOf(playback.speed)) { playback.speed = PlaybackCopy.speedOf(it) }
                }
                Text(PlaybackCopy.footnote, color = colors.onSurfaceVariant, fontSize = 13.sp)
            }
            SaveMessage(Modifier.align(Alignment.BottomCenter).padding(16.dp))
        }
    }
}

/** "Dec 21, 1:02 AM · Clock": when a session was and the app it started in, where one is known. */
@Composable
internal fun sessionTitle(at: Long, app: String?): String {
    val hour24 = android.text.format.DateFormat.is24HourFormat(LocalContext.current)
    return Dates.dayAndTime(at, hour24) + if (app.isNullOrEmpty()) "" else " · $app"
}

@Composable
private fun LeftToRight(content: @Composable () -> Unit) =
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr, content = content)

/** Previous action, play or pause, next action. */
@Composable
private fun Transport(story: Storyboard?, playback: Playback, tint: Color = LocalContentColor.current) {
    val ready = story != null
    val position = playback.position
    val inks = IconButtonDefaults.iconButtonColors(contentColor = tint)
    IconButton({ story?.let { position.longValue = it.previous(position.longValue) } }, Modifier.size(48.dp), ready, colors = inks) {
        Icon(painterResource(R.drawable.ic_previous), "Previous action")
    }
    IconButton({ playback.playing = !playback.playing }, Modifier.size(48.dp), ready, colors = inks) {
        Icon(painterResource(if (playback.playing) R.drawable.ic_pause else R.drawable.ic_play), if (playback.playing) "Pause" else "Play")
    }
    IconButton({ story?.let { position.longValue = it.next(position.longValue) } }, Modifier.size(48.dp), ready, colors = inks) {
        Icon(painterResource(R.drawable.ic_next), "Next action")
    }
}

@Composable
private fun Clock(story: Storyboard?, position: MutableLongState, modifier: Modifier = Modifier, ink: Color = Color.Unspecified) {
    val seconds by remember(position) { derivedStateOf { position.longValue / 1_000 } }
    Text(Storyboard.clock(seconds * 1_000) + " / " + Storyboard.clock(story?.durationMs ?: 0L), modifier, color = ink,
        fontFamily = mono, fontSize = 13.sp, textAlign = TextAlign.Center, maxLines = 1)
}

/**
 * The scrubber follows the position without recomposing: a snapshot flow moves the slider's own state, and
 * the track reads it while drawing. A drag moves the position, and playback carries on from there.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Scrubber(story: Storyboard?, position: MutableLongState, active: Color, inactive: Color, tickInk: Color) {
    val duration = story?.durationMs ?: 0L
    val state = remember(duration) { SliderState(0f, 0, 0f..duration.coerceAtLeast(1).toFloat()) }
    LaunchedEffect(state, position) {
        snapshotFlow { position.longValue }.collect { state.value = it.toFloat() }
    }
    val ticks = remember(story) {
        story?.let { board -> board.ticks.map { it / board.durationMs.toFloat() } }.orEmpty()
    }
    Slider(
        state = state,
        onValueChange = {
            state.value = it
            position.longValue = it.toLong()
        },
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Seek" },
        enabled = story != null,
        colors = SliderDefaults.colors(thumbColor = active),
        track = { ScrubTrack(it, ticks, active, inactive, tickInk) },
    )
}

/** How far ahead of the position to decode stills: one beat and a half of playback. */
private val AHEAD = listOf(0L, 250L, 600L, 1_100L, 1_350L, 1_600L, 1_850L, 2_400L)

/** The recording at the playback position, drawn again whenever the position or a decoded still changes. */
@Composable
private fun Picture(painter: PlaybackPainter, position: MutableLongState, images: Map<String, Bitmap>, look: PlaybackPainter.Look,
    bars: PlaybackPainter.Bars, modifier: Modifier) {
    Canvas(modifier) {
        drawIntoCanvas { canvas ->
            painter.draw(canvas.nativeCanvas, size.width, size.height, position.longValue, look, bars) { images[it] }
        }
    }
}

@Composable
private fun playbackLook(animate: Boolean): PlaybackPainter.Look {
    val look = appearance()
    return PlaybackPainter.Look(PillPosition.of(look.pillPosition), look.highlights, look.ripples, animate)
}

/** What the live pill keeps clear of. The bars count while the full screen hides them: they were there when it was recorded. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun playbackBars(): PlaybackPainter.Bars {
    val density = LocalDensity.current
    val direction = LocalLayoutDirection.current
    val insets = WindowInsets.systemBarsIgnoringVisibility.union(WindowInsets.displayCutout)
    return PlaybackPainter.Bars(
        insets.getLeft(density, direction) / density.density, insets.getTop(density) / density.density,
        insets.getRight(density, direction) / density.density, insets.getBottom(density) / density.density,
        LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE,
    )
}

@Composable
private fun ColumnScope.Stage(
    playback: Playback,
    loading: Boolean,
    picture: (@Composable (Modifier) -> Unit)?,
    save: @Composable (Modifier) -> Unit,
    openFull: () -> Unit,
) {
    val ink = colors.onSurfaceVariant
    Box(Modifier.weight(1f).fillMaxWidth().clip(shape).background(colors.surfaceVariant)) {
        // The stage is a picture, not the recorded app. Touching it only plays or pauses.
        Box(Modifier.matchParentSize().clickable(remember { MutableInteractionSource() }, null, enabled = picture != null,
            onClickLabel = if (playback.playing) "Pause" else "Play") { playback.playing = !playback.playing }) {
            when {
                loading -> Text(PlaybackCopy.loading, Modifier.align(Alignment.Center), color = ink)
                picture == null ->
                    Text(PlaybackCopy.missing, Modifier.align(Alignment.Center).padding(24.dp), color = ink, textAlign = TextAlign.Center)
                else -> picture(Modifier.fillMaxSize().padding(8.dp))
            }
        }
        if (picture != null) {
            save(Modifier.align(Alignment.TopEnd).padding(8.dp))
            StageButton(R.drawable.ic_full_screen, PlaybackCopy.FULL, colors.onSurface,
                Modifier.align(Alignment.BottomEnd).padding(8.dp), openFull)
        }
    }
}

@Composable
private fun StageButton(@DrawableRes icon: Int, label: String, tint: Color, modifier: Modifier = Modifier, onClick: () -> Unit) {
    IconButton(onClick, modifier.size(48.dp), colors = IconButtonDefaults.iconButtonColors(contentColor = tint)) {
        Icon(painterResource(icon), label)
    }
}

/** The action being shown: what it did, the tool, and when in the session it was. */
@Composable
private fun shownAction(record: RecordingTimeline?, story: Storyboard?, position: MutableLongState): Pair<String, String> {
    val index by remember(story, position) { derivedStateOf { story?.actionAt(position.longValue) ?: -1 } }
    val action = record?.actions?.getOrNull(index)
    return (action?.summary ?: PlaybackCopy.start) to
        if (action == null) "at 0:00" else "${action.tool} · at ${story?.elapsedLabel(index)}"
}

@Composable
private fun Caption(record: RecordingTimeline?, story: Storyboard?, position: MutableLongState) {
    val (summary, where) = shownAction(record, story, position)
    Column(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(PlaybackCopy.eyebrow, fontFamily = mono, fontSize = 12.sp, color = colors.onSurfaceVariant)
        Text(summary, fontSize = 16.sp)
        Text(where, fontFamily = mono, fontSize = 13.sp, color = colors.onSurfaceVariant)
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

/**
 * The recording over the whole screen, black behind it in both themes. A tap shows or hides the controls. While it
 * plays they hide by themselves, unless TalkBack is on, and they are back when playback stops. Hidden, a thin line at
 * the foot still says how far it is.
 */
@Composable
private fun FullScreen(
    record: RecordingTimeline,
    story: Storyboard,
    playback: Playback,
    title: String,
    save: @Composable (Color) -> Unit,
    picture: @Composable (Modifier) -> Unit,
    exit: () -> Unit,
) {
    HiddenBars()
    var controls by remember { mutableStateOf(true) }
    val context = LocalContext.current
    val position = playback.position
    // Using a control starts the wait again, and they stay while a finger is on one.
    var held by remember { mutableStateOf(false) }
    LaunchedEffect(controls, playback.playing, held) {
        if (!playback.playing) controls = true
        else if (controls && !held && context.getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled != true) {
            delay(CONTROLS_MS)
            controls = false
        }
    }
    val white = Color.White
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        Box(Modifier.fillMaxSize().clickable(remember { MutableInteractionSource() }, null,
            onClickLabel = if (controls) PlaybackCopy.HIDE_CONTROLS else PlaybackCopy.SHOW_CONTROLS) { controls = !controls }) {
            picture(Modifier.fillMaxSize())
        }
        if (!controls) Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).drawBehind {
            drawRect(orange, size = Size(size.width * position.longValue / story.durationMs, size.height))
        })
        AnimatedVisibility(controls, Modifier.align(Alignment.TopCenter), fadeIn(tween(150)), fadeOut(tween(150))) {
            Row(Modifier.fillMaxWidth()
                .background(Brush.verticalGradient(0f to Color.Black.copy(alpha = .82f), .55f to Color.Black.copy(alpha = .6f), 1f to Color.Transparent))
                .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Top))
                .padding(start = 20.dp, top = 12.dp, end = 8.dp, bottom = 44.dp).heightIn(min = 48.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Text(title, Modifier.weight(1f), color = white, fontWeight = FontWeight.Medium, letterSpacing = .2.sp,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                save(white)
            }
        }
        AnimatedVisibility(controls, Modifier.align(Alignment.BottomCenter), fadeIn(tween(150)), fadeOut(tween(150))) {
            Column(Modifier.fillMaxWidth()
                .background(Brush.verticalGradient(0f to Color.Transparent, .3f to Color.Black.copy(alpha = .78f), .62f to Color.Black.copy(alpha = .95f), 1f to Color.Black.copy(alpha = .95f)))
                .padding(start = 16.dp, top = 64.dp, end = 16.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)) {
                val (summary, where) = shownAction(record, story, position)
                Column(Modifier.fillMaxWidth().padding(horizontal = 4.dp).semantics { liveRegion = LiveRegionMode.Polite }) {
                    Text(summary, color = white, fontWeight = FontWeight.Medium, letterSpacing = .2.sp)
                    Text(where, color = white.copy(alpha = .78f), fontFamily = mono, fontSize = 13.sp)
                }
                LeftToRight {
                    Column(Modifier.onHeld { held = it }, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Scrubber(story, position, orange, white.copy(alpha = .28f), white.copy(alpha = .75f))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Transport(story, playback, white)
                            Clock(story, position, Modifier.weight(1f), white)
                            TextButton({ playback.speed = PlaybackCopy.nextSpeed(playback.speed) },
                                Modifier.size(48.dp).semantics { contentDescription = PlaybackCopy.speedSaid(playback.speed) },
                                contentPadding = PaddingValues(0.dp), colors = ButtonDefaults.textButtonColors(contentColor = white)) {
                                Text(PlaybackCopy.labelOf(playback.speed))
                            }
                            StageButton(R.drawable.ic_exit_full_screen, PlaybackCopy.EXIT_FULL, white, onClick = exit)
                        }
                    }
                }
            }
        }
        // Above the controls while they show.
        SaveMessage(Modifier.align(Alignment.BottomCenter).padding(start = 16.dp, end = 16.dp, bottom = if (controls) 216.dp else 16.dp))
    }
}

/** Says when a finger is down inside, and when the last one is up. It takes nothing from the control it lands on. */
private fun Modifier.onHeld(held: (Boolean) -> Unit): Modifier = pointerInput(Unit) {
    awaitEachGesture {
        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        held(true)
        do {
            val event = awaitPointerEvent(PointerEventPass.Initial)
        } while (event.changes.any { it.pressed })
        held(false)
    }
}

/** How long the full screen's controls stay while it plays. */
private const val CONTROLS_MS = 3_000L

/** Hides the system's bars while it is shown, so a recorded screen fills the phone's own. A swipe brings them back for a moment. */
@Composable
private fun HiddenBars() {
    val window = LocalActivity.current?.window ?: return
    DisposableEffect(window) {
        val bars = WindowCompat.getInsetsController(window, window.decorView)
        val before = bars.systemBarsBehavior
        bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        bars.hide(WindowInsetsCompat.Type.systemBars())
        onDispose {
            bars.show(WindowInsetsCompat.Type.systemBars())
            bars.systemBarsBehavior = before
        }
    }
}
