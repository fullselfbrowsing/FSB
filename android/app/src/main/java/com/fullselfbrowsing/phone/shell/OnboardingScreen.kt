package com.fullselfbrowsing.phone.shell

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Shader
import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.activity.compose.BackHandler
import androidx.annotation.RequiresApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.clipScrollableContainer
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.systemGestureExclusion
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.FrameRateCategory
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.*
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.*
import androidx.compose.ui.node.LayoutModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.preferredFrameRate
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.*
import androidx.compose.ui.zIndex
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.bridge.PendingPair
import com.fullselfbrowsing.phone.indicator.ColorTransition
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.FloatTransition
import com.fullselfbrowsing.phone.indicator.Transitioned
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import java.io.File
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToInt

/*
 * The onboarding's stage (android/design/onboarding/html/Main.html), over the flight engine in OnboardingCamera.kt: five
 * planes, one per step, that fly through what was pressed (D-08), fade instead under Remove animations (D-09), and each
 * shrink to fit the phone (D-10). The steps themselves draw with the API at the end of this file.
 */

/** The planes, one per step (the five `.layer` sections, lines 247-354). */
private val PLANES = ObStep.entries.size

/** What a moment feels like (UD-7): [Confirm] for a code read and for Paired, [Tick] for a swipe that moves and a rail move. */
internal enum class ObHaptic { Confirm, Tick }

/**
 * What the onboarding does beyond its stage: Skip setup, Explore FSB, and leave from Welcome (D-19); and for Pair, the
 * camera question and App info, which only the activity asks and opens (D-20, Pattern 8). The step never asks itself.
 */
internal class OnboardingActions(
    val skip: () -> Unit,
    val explore: () -> Unit,
    val leave: () -> Unit,
    val askCamera: () -> Unit,
    val cameraSettings: () -> Unit,
)

/** The stage a step body draws on. */
internal val LocalObHost: ProvidableCompositionLocal<OnboardingHost> = staticCompositionLocalOf { error("Not on the onboarding stage") }

/** True only on the plane in focus: only it takes touches, semantics and focus (R-8, Pitfall 1). */
internal val LocalObActive: ProvidableCompositionLocal<Boolean> = compositionLocalOf { false }

/** The onboarding's palette: dark or light, as the app's appearance decides. */
internal val LocalObPalette: ProvidableCompositionLocal<OnboardingPalette> = staticCompositionLocalOf { OnboardingPalette.Dark }

/** The index of the plane a step body is on, its step's ordinal. */
internal val LocalObPlane: ProvidableCompositionLocal<Int> = staticCompositionLocalOf { error("Not on a plane") }

/** The holder each plane gives its body for the plane's pane title (UD-6). */
private val LocalObPaneTitle = staticCompositionLocalOf<MutableState<String?>?> { null }

/** The room each item's layers have on every side, so that no blur and no shadow is cut off mid-flight (UD-14, R-9, Pitfall 2). */
private val FLIGHT_ROOM = 32.dp

/** A CSS line box: the leading split evenly above and below the letters. */
private val CSS_LINE = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)

/**
 * The onboarding's state and its camera, shared by the stage and the step bodies. Every step change, from a button, a key,
 * the rail, a swipe or a timer, goes through [update], so every one flies.
 *
 * The frame loop bumps [tick] once a frame while the engine moves; only the items' layers and the stage's draw read it,
 * so a flight redraws without recomposing (Pattern 1).
 */
@Stable
internal class OnboardingHost(start: Onboarding, reduced: Boolean) {
    /** The onboarding as it stands. Change it with [update]. */
    var flow: Onboarding by mutableStateOf(start)
        private set

    val camera = ObCamera(PLANES, ObMotion.PACE)

    /** One more each frame the engine moved. */
    val tick = mutableLongStateOf(0L)

    /** The frame, the safe-drawing area every position is measured from (UD-1). A plain field: only placement writes it. */
    var frame: LayoutCoordinates? = null

    /** One more each time a nudge starts or starts again, which restarts its 2.2 s (`say()`, line 609). */
    var nudges: Int by mutableIntStateOf(0)
        private set

    /** The view whose haptics this stage plays. */
    var view: View? = null

    /** Wakes the frame loop, the design's `kick()`. */
    val kicks = Channel<Unit>(Channel.CONFLATED)

    /**
     * True while nothing flies: false from a [kick] until the frame loop's engine reports rest. Pair lets its frozen
     * camera frame go only once this is true again off Pair, so the picture flies away whole (Pattern 7).
     */
    var resting: Boolean by mutableStateOf(true)

    /**
     * Called with the step being left and the step being entered, before a step change applies, while the old step's
     * plane is still the current one. Pair freezes its camera picture here, so the picture flies (Pattern 7).
     */
    val leaving: MutableList<(from: ObStep, to: ObStep) -> Unit> = mutableListOf()

    private var reducedMotion by mutableStateOf(reduced)

    /** Remove animations is on: the flights are fades, the bloom is not drawn and the stage's loops stop (D-09). */
    var calm: Boolean
        get() = reducedMotion
        set(value) {
            if (value == reducedMotion) return
            reducedMotion = value
            camera.calm = value
            kick()
        }

    init {
        camera.calm = reduced
        // At the entry step, at rest at once, with no flight (UD-20).
        camera.set(start.step.ordinal, instant = true, now = System.nanoTime() / 1e6)
    }

    /**
     * Applies [change]. A new step flies there, and a new nudge shows for [OnboardingFlow.NUDGE_MS]. The planes'
     * clock is `System.nanoTime()`, the clock the frame loop's frames are on.
     */
    fun update(change: (Onboarding) -> Onboarding) {
        val was = flow
        val next = change(was)
        if (next == was) return
        if (next.step != was.step) for (hook in leaving.toList()) hook(was.step, next.step)
        flow = next
        if (next.step != was.step) {
            camera.set(next.step.ordinal, instant = false, now = System.nanoTime() / 1e6)
            kick()
        }
        if (next.nudge != null && next.nudge != was.nudge) nudges++
    }

    /** The step after this one, or its nudge while it waits (line 607). The same nudge again shows for another 2.2 s. */
    fun next() {
        val was = flow
        update { it.next() }
        if (was.nudge != null && flow.nudge == was.nudge) nudges++
    }

    /** The step before (line 608). */
    fun back() = update { it.back() }

    /** A rail tick's tap (line 638): a step that can be reached, with a normal flight. A shut tick changes nothing. */
    fun go(step: ObStep) = update { it.railTo(step) }

    /** A press on [item]: within [OnboardingFlow.DOOR_MS], the next forward flight goes through it (line 573). */
    fun press(item: ObItem) = camera.press(item, System.nanoTime() / 1e6)

    /** Plays [kind] through the view, which honours the phone's touch feedback setting (UD-7). */
    fun haptic(kind: ObHaptic) {
        view?.performHapticFeedback(when (kind) {
            ObHaptic.Confirm -> HapticFeedbackConstants.CONFIRM
            ObHaptic.Tick -> HapticFeedbackConstants.CLOCK_TICK
        })
    }

    fun kick() {
        // Not at rest from now: whatever waits for rest waits for this kick's frames too.
        resting = false
        kicks.trySend(Unit)
    }

    /** A finger on the rail over [target], or null once it lifts (`slideTo`, line 665). A move ticks. */
    fun slide(target: ObStep?) {
        var moved = false
        update { flow -> flow.slideTo(target).let { (slid, move) -> moved = move; slid } }
        if (moved) haptic(ObHaptic.Tick)
    }

    /**
     * A drag let go (`settle()`, lines 558-562). Past .1 a way that is allowed ticks and moves, with a soft flight. A
     * blocked way forward shows the nudge, and anything else lets the items go home.
     */
    fun settle() {
        val now = flow
        when (camera.release(now.may(-1), now.may(1))) {
            Settle.Next -> {
                haptic(ObHaptic.Tick)
                next()
            }
            Settle.Back -> {
                haptic(ObHaptic.Tick)
                back()
            }
            Settle.Nudge -> {
                next()
                kick()
            }
            Settle.Home -> kick()
        }
    }

    /**
     * [item]'s rest centre from the frame's centre and its plane's fit, from where [coordinates] lay it out: before the
     * item's own layer, so its flight does not move it (Pattern 2). The engine works in dp, the design's px (D-05).
     */
    fun rest(item: ObItem, coordinates: LayoutCoordinates, density: Float) {
        val frame = frame?.takeIf { it.isAttached } ?: return
        if (!coordinates.isAttached) return
        val box = frame.localBoundingBoxOf(coordinates, clipBounds = false)
        val cx = (box.center.x - frame.size.width / 2f) / density
        val cy = (box.center.y - frame.size.height / 2f) / density
        val fit = if (coordinates.size.width > 0) box.width / coordinates.size.width else 1f
        // The layers first draw before this runs, so a plane resting away from focus would keep a centre of 0 (12-10).
        if (item.restAt(cx, cy, fit)) tick.longValue++
    }

    /**
     * [item]'s layer this frame (`apply()`, lines 489-500). At rest it is left as it is, with nothing drawn offscreen.
     * Otherwise it scales about its centre by the perspective's projection, and moves by (C - V)(s - 1) over its plane's
     * fit, with the depth's opacity. API 30 has no blur, so a blurred item fades instead (R-7).
     *
     * Its blur is on a layer of its own inside this one ([soften]), and this one keeps the picture of it. Android blurs a
     * layer again on every frame it moves, and Compose draws a layer with outsets again on every frame, so with one layer
     * and outsets a flight blurred some 27 items a frame, which was nearly all its cost (quick task 261223-32z).
     */
    fun project(layer: GraphicsLayerScope, item: ObItem) {
        tick.longValue
        if (item.resting) return
        val still = camera.calm
        val s = Depth.scale(Depth.z(item.p, item.door, still))
        val look = Depth.look(item.p, item.door, still)
        with(layer) {
            scaleX = s
            scaleY = s
            val reach = (s - 1f) / item.fit * density
            translationX = (item.cx - camera.vx) * reach
            translationY = (item.cy - camera.vy) * reach
            if (look.hidden) {
                alpha = 0f
                return
            }
            alpha = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) look.alpha else Depth.api30Alpha(look.alpha, look.blur)
            if (blur(item, density) != null) compositingStrategy = CompositingStrategy.Offscreen
        }
    }

    /** [item]'s blur this frame, on the layer inside the one [project] moves. It stays as it is while its step does. */
    fun soften(layer: GraphicsLayerScope, item: ObItem) {
        tick.longValue
        if (item.resting || Depth.look(item.p, item.door, camera.calm).hidden) return
        layer.renderEffect = blur(item, layer.density)
    }

    /** The effect for [item]'s depth, taken in steps ([Depth.step]), or null with none to draw. */
    private fun blur(item: ObItem, density: Float): RenderEffect? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) ObEffects.of(Depth.look(Depth.step(item.p), item.door, camera.calm), density) else null
}

/**
 * The onboarding: its five steps on one stage, from [entry], placed at rest there with no flight (UD-20). What lasts:
 * - through a configuration change, the onboarding as it stood, kept in [model] with the code Pair read;
 * - through process death, only the step, whether setup was skipped and whether the fourth step is Voice, so a saved
 *   Allow comes back as Pair with nothing read (Pattern 10, UI-SPEC "What the screen may show").
 *
 * Whether FSB is on is read again whenever the service starts or stops and whenever the app comes back, so Access
 * opens the moment it is (D-14). Done, paired or skipped, writes the onboarded flag (D-18). Leaving Allow for Pair, by
 * Don't pair, Back, a swipe, a key, the rail or Scan a fresh code, drops the code and the last Wi-Fi failure, and
 * withdraws a pairing that was sent and is not done ([leavingAllow], review CR-51 and X-01, D-24). Skip on a phone that
 * already has a binding goes back to the panel through [actions] instead of the skipped Done (UD-25).
 */
@Composable
internal fun OnboardingPages(entry: ObStep, model: OnboardingModel, actions: OnboardingActions, focusReady: Boolean, backLeaves: Boolean) {
    val context = LocalContext.current
    // The only saved values: the step, the skip flag and the way without a computer. Never the code.
    var savedStep by rememberSaveable { mutableStateOf(entry) }
    var savedSkipped by rememberSaveable { mutableStateOf(false) }
    var savedVoice by rememberSaveable { mutableStateOf(false) }
    val host = rememberOnboardingHost {
        model.flow ?: if (savedStep == entry && !savedSkipped) OnboardingFlow.startAt(entry, fsbOn(context))
            else OnboardingFlow.restored(savedStep, savedSkipped, fsbOn(context), savedVoice)
    }
    LaunchedEffect(host) {
        snapshotFlow { host.flow }.collect {
            model.flow = it
            savedStep = it.step
            savedSkipped = it.skipped
            savedVoice = it.voice
        }
    }
    // Once per arrival at Done, however it was reached.
    LaunchedEffect(host) {
        snapshotFlow { host.flow.step == ObStep.Done }.collect { done -> if (done) HandsetState.onboarded(context) }
    }
    // The fourth step is Allow, or Voice for somebody without a computer. It is Voice from the moment that is chosen, and
    // Allow again only once the flight back has landed, so the plane flies away as it was.
    val voice = host.flow.voice
    var lingers by remember { mutableStateOf(voice) }
    LaunchedEffect(voice) {
        if (!voice) snapshotFlow { host.resting }.first { it }
        lingers = voice
    }
    val on = rememberFsbOn()
    LaunchedEffect(on) {
        if (host.flow.on != on) host.update { it.copy(on = on) }
    }
    // Every way from Allow back to Pair comes here before the step changes, while Allow's pairing is still the flow's.
    DisposableEffect(host, model) {
        val leave = leavingAllow(host, model) { sent -> withdrawPairing(context, sent) }
        host.leaving += leave
        onDispose { host.leaving -= leave }
    }
    val stepActions = remember(host, actions) {
        OnboardingActions(
            skip = { if (HandsetState.bound.value) actions.skip() else host.update { it.skip() } },
            explore = actions.explore,
            leave = actions.leave,
            askCamera = actions.askCamera,
            cameraSettings = actions.cameraSettings,
        )
    }
    OnboardingScreen(host, stepActions, focusReady, backLeaves) { step ->
        when (step) {
            ObStep.Welcome -> WelcomeStep(host, stepActions)
            ObStep.Access -> AccessStep(host, stepActions)
            ObStep.Pair -> PairStep(host, model, stepActions)
            ObStep.Allow -> if (voice || lingers) VoiceStep(host, stepActions) else AllowStep(host, model, stepActions)
            ObStep.Done -> DoneStep(host, stepActions)
        }
    }
}

/**
 * The stage's one hook on the way from Allow back to Pair, which every route takes: Don't pair, Scan a fresh code, Back,
 * a swipe, a key and the rail (review CR-51, D-24). Hooks run before the flow changes, so [host]'s pairing is still
 * Allow's. A pairing that was sent and is not done is withdrawn through [withdraw]: in flight, but also a code that ran
 * out while it was, one the computer refused, and a computer not found, since a slow answer, or a computer whose clock
 * is behind the phone's, can still land its binding (review X-01). Only a paired Allow, a pairing the person completed,
 * just forgets its code. With nothing sent, [OnboardingModel.withdraw] only forgets too.
 */
internal fun leavingAllow(host: OnboardingHost, model: OnboardingModel, withdraw: (sent: Long) -> Unit): (ObStep, ObStep) -> Unit =
    { from, to ->
        if (from == ObStep.Allow && to == ObStep.Pair) {
            if (host.flow.pair == PairState.Done) model.forget() else model.withdraw(withdraw)
        }
    }

/**
 * Withdraws the pairing Allow sent at binding version [sent] (review CR-51, D-24). The running service withdraws it from
 * the bridge and deletes the code it saved; with no service running, the saved code is all there is to withdraw.
 */
private fun withdrawPairing(context: Context, sent: Long) {
    val service = PhoneAccessibilityService.active
    if (service != null) service.cancelPair(sent) else File(context.filesDir, PendingPair.FILE).delete()
}

/**
 * The stage's host, made once: at rest at [start]'s step (UD-20), calm if Remove animations is on now. The stage reads
 * that setting again on every resume.
 */
@Composable
internal fun rememberOnboardingHost(start: () -> Onboarding): OnboardingHost {
    val view = LocalView.current
    val host = remember { OnboardingHost(start(), BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled())) }
    SideEffect { host.view = view }
    return host
}

/**
 * The onboarding: its five planes on the stage, each with what [plane] draws for its step, and the stage's own
 * mechanics. A step body draws on its plane with [rememberFlight], [flies], [obClick], [obFocusRing] and [ObPaneTitle].
 *
 * What [plane] draws for a step: first its column (`.col`), fitted to the plane; then, if it needs them, the layer's
 * own parts (Done's `.vast` and `.meta`), each measured at the frame's size, placed at its top-left and never scaled.
 *
 * The stage takes key focus once [focusReady], after the splash (Pitfall 11). Back steps back, and from Welcome it
 * leaves through [actions] only when [backLeaves], when the onboarding was opened from the panel (D-19).
 */
@Composable
internal fun OnboardingScreen(
    host: OnboardingHost,
    actions: OnboardingActions,
    focusReady: Boolean,
    backLeaves: Boolean,
    plane: @Composable (ObStep) -> Unit,
) {
    val palette = onboardingPalette()
    val light = palette === OnboardingPalette.Light
    val flow = host.flow
    val calm = host.calm
    val density = LocalDensity.current
    val modes = LocalInputModeManager.current
    val leave by rememberUpdatedState(actions.leave)
    val styles = remember(host) { ObStyles(flow, light, palette) }
    val stageFocus = remember { FocusRequester() }
    val titles = remember { List(PLANES) { mutableStateOf<String?>(null) } }
    val scrolls = remember { List(PLANES) { ScrollState(0) } }
    var stageFocused by remember { mutableStateOf(false) }
    val railFocused = remember { mutableStateOf(false) }

    // Remove animations, read again each time the app comes back (D-09, Pattern 11).
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { host.calm = BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled()) }

    // The engine's frames (`frame()` and `kick()`, lines 519-530): only after a kick, and only until nothing moves.
    LaunchedEffect(host) {
        while (true) {
            host.kicks.receive()
            host.resting = false
            var last = System.nanoTime() / 1e6
            do {
                val moving = withFrameNanos { nanos ->
                    val t = nanos / 1e6
                    val dt = Depth.frameDt(t, last)
                    last = t
                    host.camera.frame(t, dt).also { host.tick.longValue++ }
                }
            } while (moving)
            host.resting = true
        }
    }

    // The stage's CSS transitions, set as the design's styles change and run only while one still moves.
    SideEffect { styles.drive(flow, light, palette, System.nanoTime() / 1_000_000L, calm) }
    LaunchedEffect(styles) { styles.run() }

    // A nudge shows for 2.2 s, from its last start (`say()`, line 609).
    val nudges = host.nudges
    LaunchedEffect(nudges) {
        if (nudges == 0) return@LaunchedEffect
        delay(OnboardingFlow.NUDGE_MS)
        host.update { it.clearNudge() }
    }

    // Key focus after the splash (UD-20). A step change takes the focused control's plane away, so with a keyboard the
    // stage takes focus again and the keys keep working, unless a rail tick has it.
    LaunchedEffect(focusReady) { if (focusReady) stageFocus.requestFocus() }
    LaunchedEffect(flow.step) {
        if (focusReady && modes.inputMode == InputMode.Keyboard && !railFocused.value) stageFocus.requestFocus()
    }

    // System Back (D-19, R-2, UD-28): a step back; from Welcome, back to the panel when it was opened from there.
    BackHandler(enabled = flow.step != ObStep.Welcome || backLeaves) {
        if (host.flow.step == ObStep.Welcome) leave() else host.back()
    }

    val smallest = (.6f / density.fontScale).coerceIn(.5f, .6f)
    val insets = WindowInsets.safeDrawing
    val stageSaid = OnboardingCopy.STAGE
    CompositionLocalProvider(LocalObHost provides host, LocalObPalette provides palette) {
        // Back to front (lines 16-24, 150 and 156): the background, the glow, the bloom, the stage, the header, the rail
        // and the cue. The background, the glow, the bloom and the stage reach the window's edges (UD-1). Its frames are
        // asked for at the display's high rate.
        Box(Modifier.fillMaxSize().preferredFrameRate(FrameRateCategory.High).background(palette.bg)) {
            Glow(styles, palette.soft, calm, insets)
            Bloom(host, palette, insets)
            // The stage (`.stage`, line 24), clipped at the window's edges.
            Box(
                Modifier
                    .fillMaxSize()
                    .clipToBounds()
                    .pointerInput(host) { swipe(host, scrolls) }
                    .focusRequester(stageFocus)
                    .onFocusChanged { stageFocused = it.isFocused }
                    // `onKey` (lines 660-664): arrows and Page keys before any control has them, and Space after a
                    // focused control has had it, so its own Space click wins. Not with Alt, Ctrl or Meta held.
                    .onPreviewKeyEvent { event ->
                        if (event.type != KeyEventType.KeyDown || event.isAltPressed || event.isCtrlPressed || event.isMetaPressed) false
                        else when (event.key) {
                            Key.DirectionDown, Key.PageDown -> true.also { host.next() }
                            Key.DirectionUp, Key.PageUp -> true.also { host.back() }
                            else -> false
                        }
                    }
                    .onKeyEvent { event ->
                        if (event.type != KeyEventType.KeyDown || event.key != Key.Spacebar || event.isAltPressed ||
                            event.isCtrlPressed || event.isMetaPressed) false
                        else true.also { if (event.isShiftPressed) host.back() else host.next() }
                    }
                    .semantics {
                        contentDescription = stageSaid
                        isTraversalGroup = true
                        traversalIndex = 0f
                    }
                    .focusable(),
            ) {
                for (i in 0 until PLANES) {
                    val step = ObStep.entries[i]
                    val live = i == flow.step.ordinal
                    val title = titles[i]
                    val named = title.value ?: OnboardingCopy.name(i)
                    val policy = remember(step, smallest, insets) { PlanePolicy(PlanePads.of(step), smallest, insets) }
                    val inView = remember(step, insets, density) { PlaneInView(PlanePads.of(step), insets, density) }
                    // A focused control is scrolled into the band the column is laid out in, clear of the bars, the
                    // header and the cue, not only into the window (review SB-01).
                    CompositionLocalProvider(LocalBringIntoViewSpec provides inView) {
                        Layout(
                            content = {
                                CompositionLocalProvider(
                                    LocalObPlane provides i,
                                    LocalObActive provides live,
                                    LocalObPaneTitle provides title,
                                ) { plane(step) }
                            },
                            modifier = Modifier
                                // `sync()` (line 503): flown past 4, in focus 3, the next 2, the rest 1.
                                .zIndex(host.camera.zOrder(i))
                                .fillMaxSize()
                                .then(if (live) Modifier.semantics { paneTitle = named } else Modifier.inert())
                                // The light set's planes not in focus sit at .3 (line 224, Pitfall 12). Alpha on each
                                // drawing, not offscreen, so a flight is not cut off at the plane's edge.
                                .graphicsLayer {
                                    alpha = styles.plane[i].value(styles.clock.longValue)
                                    compositingStrategy = CompositingStrategy.ModulateAlpha
                                }
                                // Only the plane in focus scrolls. The others are held at the offset they were left at,
                                // so nothing jumps when a flight starts or comes back (review WR-05), and with no input
                                // of their own: the planes flown past sit above the one in focus, and a scroll kept
                                // there, even disabled, would take every touch from it (review RG-01).
                                .then(if (live) Modifier.verticalScroll(scrolls[i]) else Modifier.heldScroll(scrolls[i])),
                            measurePolicy = policy,
                        )
                    }
                }
                // The frame: where positions are measured from, and the stage's focus ring, 4 inside it (line 227).
                Spacer(
                    Modifier
                        .zIndex(5f)
                        .fillMaxSize()
                        .windowInsetsPadding(insets)
                        .onPlaced { frame ->
                            host.frame = frame
                            host.camera.setStage(frame.size.width / density.density, frame.size.height / density.density)
                        }
                        .drawBehind {
                            if (stageFocused && modes.inputMode == InputMode.Keyboard) focusRing(RectangleShape, (-4).dp)
                        },
                )
            }
            Header(palette, insets)
            Rail(host, styles, palette, insets) { railFocused.value = it }
            Cue(host, styles, palette, insets)
        }
    }
}

/**
 * `.glow` (lines 16, 200 and 212): the frame grown by 14% of its height above and below and 10% of its width each side,
 * filled with an ellipse of `soft` 62% by 41% of that box at 50% and 14%, clear by 70%. It drifts on its 16 s loop and
 * moves left to right as the steps go on, in every language (UD-12). Still when calm.
 */
@Composable
private fun Glow(styles: ObStyles, soft: Color, calm: Boolean, insets: WindowInsets) {
    val drift = remember { mutableLongStateOf(0L) }
    LaunchedEffect(calm) {
        drift.longValue = 0L
        if (calm) return@LaunchedEffect
        val start = withFrameMillis { it }
        while (true) withFrameMillis { drift.longValue = it - start }
    }
    Spacer(
        // The box and its gradient are made once for each size; a frame only moves them (review WR-04).
        Modifier.fillMaxSize().windowInsetsPadding(insets).drawWithCache {
            val width = size.width * 1.2f
            val height = size.height * 1.28f
            val left = -.1f * size.width
            val top = -.14f * size.height
            val middle = Offset(left + width / 2f, top + height / 2f)
            val focus = Offset(left + .5f * width, top + .14f * height)
            val rx = .62f * width
            val ry = .41f * height
            // Compose's radial gradient is a circle: drawn squashed to the ellipse (UD-27 for the clear stop).
            val fill = Brush.radialGradient(0f to soft, .7f to soft.copy(alpha = 0f), center = focus, radius = rx)
            onDrawBehind {
                val pose = ObMotion.glowDrift(drift.longValue, calm)
                val shift = styles.glowShift.value(styles.clock.longValue) * width
                withTransform({
                    translate(shift + pose.dx(width), pose.dy(height))
                    scale(pose.scale, pose.scale, middle)
                }) {
                    clipRect(left, top, left + width, top + height) {
                        scale(1f, ry / rx, focus) { drawCircle(fill, rx, focus, alpha = pose.alpha) }
                    }
                }
            }
        },
    )
}

/**
 * `.bloom` (line 17): an 860 circle on the vanishing point, `shine` at its centre, `faint` at 42% and clear by 72%. It
 * shows at the cue's value v, at scale .3 + .9v, as the lead element flies. Not drawn when calm (line 234).
 */
@Composable
private fun Bloom(host: OnboardingHost, palette: OnboardingPalette, insets: WindowInsets) {
    val shine = palette.shine
    val faint = palette.faint
    Spacer(
        // One gradient at the full radius about the origin, made once for each size; a frame scales it and moves it to
        // the vanishing point (review WR-04).
        Modifier.fillMaxSize().windowInsetsPadding(insets).drawWithCache {
            val full = 430.dp.toPx()
            val fill = Brush.radialGradient(0f to shine, .42f to faint, .72f to faint.copy(alpha = 0f), center = Offset.Zero, radius = full)
            onDrawBehind {
                host.tick.longValue
                if (host.calm) return@onDrawBehind
                val v = host.camera.cue()
                if (v <= 0f) return@onDrawBehind
                val middle = Offset(size.width / 2f + host.camera.vx * density, size.height / 2f + host.camera.vy * density)
                val grown = .3f + .9f * v
                translate(middle.x, middle.y) {
                    scale(grown, grown, Offset.Zero) { drawCircle(fill, full, Offset.Zero, alpha = v) }
                }
            }
        },
    )
}

/**
 * `.top` (lines 18-23): the mark and the "Onboarding" tag, 58 high with 24 above and at the sides, over the stage and
 * taking no touches. The tag ends .16em past the edge, the trailing letter spacing the design cancels (Pitfall 10).
 */
@Composable
private fun Header(palette: OnboardingPalette, insets: WindowInsets) {
    val tag = OnboardingCopy.TAG
    Row(
        Modifier
            .fillMaxWidth()
            .windowInsetsPadding(insets.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
            .height(58.dp)
            .padding(start = 24.dp, top = 24.dp, end = 24.dp)
            .semantics {
                isTraversalGroup = true
                traversalIndex = -1f
            },
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ObMark(24.dp, palette.ink, described = true)
        BasicText(
            tag,
            Modifier
                .weight(1f)
                .wrapContentWidth(Alignment.End)
                .layout { measurable, constraints ->
                    // `margin-right:-.16em` takes CSS's spacing after the last letter; Android set only its lead there (12-10).
                    val text = measurable.measure(constraints)
                    val trailing = (11f * .16f * ObSpacing.lead).sp.roundToPx()
                    layout((text.width - trailing).coerceAtLeast(0), text.height) { text.placeRelative(0, 0) }
                },
            style = TextStyle(color = palette.muted, fontFamily = mono, fontSize = 11.sp, lineHeight = 16.sp, letterSpacing = .16.em,
                lineHeightStyle = CSS_LINE),
            softWrap = false,
            maxLines = 1,
        )
    }
}

/**
 * The wordmark at [size] (`.mark`, lines 19-22; UI-SPEC "Wordmark geometry"): F in Poppins 100 and S in Poppins 900, a
 * line of 1em with -.02em letter spacing, then the B, `ic_agent` as a .8621em square, .1408em back from the end of the
 * S, its foot .0718em under the baseline. Left to right in every language. TalkBack reads it as an image named FSB when
 * [described], and not at all otherwise.
 */
@Composable
internal fun ObMark(size: Dp, color: Color, described: Boolean) = LeftToRight {
    val letters = TextStyle(color = color, fontFamily = wordmarkFonts(), fontSize = size.asText(), lineHeight = size.asText(),
        letterSpacing = (size * -.02f).asText(), lineHeightStyle = CSS_LINE)
    Layout(
        content = {
            BasicText(wordmark("F", "S"), style = letters, softWrap = false, maxLines = 1)
            Image(painterResource(R.drawable.ic_agent), contentDescription = null, modifier = Modifier.size(size * .8621f),
                colorFilter = ColorFilter.tint(color))
        },
        modifier = Modifier.clearAndSetSemantics {
            if (described) {
                contentDescription = OnboardingCopy.FSB
                role = Role.Image
            }
        },
    ) { measurables, _ ->
        val text = measurables[0].measure(Constraints())
        val b = measurables[1].measure(Constraints())
        val em = size.toPx()
        // `line-height:1`: Poppins stands 1.4em, and CSS lets it out of the 1em box evenly (12-10).
        val first = text[FirstBaseline]
        val box = CssLines.box(text.height, first, first, em)
        val lift = box?.lift ?: 0
        val baseline = (first.takeIf { it != AlignmentLine.Unspecified } ?: text.height) - lift
        // CSS sets -.02em after each letter. Android sets its lead of it before the F and after the S, and the rest
        // between them, so the S's CSS end is found from the lead, and the letters move back by it (12-10).
        val spacing = -.02f * em
        val end = text.width + (1f - 2f * ObSpacing.lead) * spacing
        layout((end + .5704f * em).roundToInt(), box?.height ?: text.height) {
            text.place((-ObSpacing.lead * spacing).roundToInt(), -lift)
            b.place((end - .1408f * em).roundToInt(), (baseline + .0718f * em).roundToInt() - b.height)
        }
    }
}

/**
 * `.rail` (lines 150-155): five 44 x 44 ticks at the frame's end edge, centred, the step's place. A tap goes to a step
 * that can be reached; a slide moves through the steps under the finger, ticking at each, with the step's name beside
 * it. The middle 200 dp is kept from the system's Back gesture. It mirrors to the start edge right to left (R-5).
 */
@Composable
private fun Rail(host: OnboardingHost, styles: ObStyles, palette: OnboardingPalette, insets: WindowInsets, onFocus: (Boolean) -> Unit) {
    val flow = host.flow
    val ticks = flow.ticks()
    val said = ObMotion.railSaid(flow)
    val named = OnboardingCopy.RAIL
    val kept = with(LocalDensity.current) { 100.dp.toPx() }
    Box(Modifier.fillMaxSize().windowInsetsPadding(insets), contentAlignment = Alignment.CenterEnd) {
        Column(
            Modifier
                .systemGestureExclusion { rail ->
                    val middle = rail.size.height / 2f
                    Rect(0f, middle - kept, rail.size.width.toFloat(), middle + kept)
                }
                .onFocusChanged { onFocus(it.hasFocus) }
                .semantics {
                    isTraversalGroup = true
                    traversalIndex = 1f
                    contentDescription = named
                }
                .pointerInput(host) { slide(host) },
            horizontalAlignment = Alignment.End,
        ) {
            for (tick in ticks) {
                val i = tick.step.ordinal
                val source = remember(i) { MutableInteractionSource() }
                Box(
                    Modifier
                        .size(44.dp)
                        .obFocusRing(RectangleShape)
                        .clickable(source, indication = null, enabled = !tick.shut, role = Role.Button) { host.go(tick.step) }
                        .semantics {
                            contentDescription = said[i]
                            if (tick.now) selected = true
                        }
                        .drawBehind {
                            // `.tick`: 10 x 2 in `rail` at .4, .9 when past, and 18 wide in `primary` now, 6 from the end.
                            val now = styles.clock.longValue
                            val width = styles.tickWidth[i].value(now).dp.toPx()
                            val height = 2.dp.toPx()
                            val end = 6.dp.toPx()
                            val x = if (layoutDirection == LayoutDirection.Rtl) end else size.width - end - width
                            val at = Offset(x, (size.height - height) / 2f)
                            drawRoundRect(Color(styles.tickColor[i].value(now)), at, Size(width, height), CornerRadius(2.dp.toPx()),
                                alpha = styles.tickAlpha[i].value(now))
                        },
                ) {
                    if (flow.slide == tick.step) RailLabel(OnboardingCopy.name(i, flow.voice), palette)
                }
            }
        }
    }
}

/**
 * `.lbl` (line 155): the slid step's name, 2 beside its tick on the start side and centred on it, in a card with an
 * `edge` line and the `lift` shadow, mono 12/16 at .1em in capitals. Shown only while a finger slides; TalkBack has the
 * tick's own words.
 */
@Composable
private fun BoxScope.RailLabel(name: String, palette: OnboardingPalette) {
    val shape = RoundedCornerShape(8.dp)
    Box(
        Modifier
            .align(Alignment.CenterStart)
            .layout { measurable, _ ->
                val label = measurable.measure(Constraints())
                layout(0, 0) { label.placeRelative(-label.width - 2.dp.roundToPx(), -label.height / 2) }
            }
            .clearAndSetSemantics { },
    ) {
        BasicText(
            name.uppercase(Words.locale),
            Modifier
                .obShadow(palette.lift, 8.dp)
                .background(palette.card, shape)
                .border(1.dp, palette.edge, shape)
                // 11 and 7 inside the 1 dp border.
                .padding(horizontal = 12.dp, vertical = 8.dp)
                .cssSpacedBox(12.sp, .1f),
            style = TextStyle(color = palette.ink, fontFamily = mono, fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = .1.em,
                lineHeightStyle = CSS_LINE),
            softWrap = false,
            maxLines = 1,
        )
    }
}

/**
 * The rail's slide (`onRail` and `slide`, lines 571-572): past 7 dp, the step under the finger, by fifths of the rail.
 * The slide's moves are the rail's, so a tick's tap is let go. Lifting the finger ends it.
 */
private suspend fun PointerInputScope.slide(host: OnboardingHost) {
    val slop = 7.dp.toPx()
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        val from = down.position.y
        var on = false
        try {
            while (true) {
                val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                if (!change.pressed) break
                val y = change.position.y
                if (!on && abs(y - from) < slop) continue
                on = true
                change.consume()
                host.slide(ObStep.entries[floor(y / size.height * PLANES).toInt().coerceIn(0, PLANES - 1)])
            }
        } finally {
            host.slide(null)
        }
    }
}

/**
 * `.cue` (lines 156-161): 14 above the frame's foot, centred, at least 44 high and 120 wide, taking no touches. It says
 * the step, or the nudge in `hot` while one shows, warming from `muted` to `hot` and lifting as the lead element flies.
 * Under it, the steps' share of an 84 line, from the left as the design draws it. It goes on Done. A nudge wider than
 * the frame less 48 wraps and the cue grows upward (UD-24). TalkBack hears only a nudge, politely (UD-7).
 */
@Composable
private fun Cue(host: OnboardingHost, styles: ObStyles, palette: OnboardingPalette, insets: WindowInsets) {
    val flow = host.flow
    val nudge = flow.nudge != null
    val said = ObMotion.cueSaid(flow)
    val muted = palette.muted.toArgb()
    val hot = palette.hot
    val track = palette.rail.copy(alpha = palette.rail.alpha * .38f)
    val fill = palette.primary
    Box(Modifier.fillMaxSize().windowInsetsPadding(insets).padding(bottom = 14.dp), contentAlignment = Alignment.BottomCenter) {
        Column(
            Modifier
                .graphicsLayer { alpha = styles.cueAway.value(styles.clock.longValue) }
                .clearAndSetSemantics {
                    liveRegion = LiveRegionMode.Polite
                    if (nudge) contentDescription = said
                }
                .heightIn(min = 44.dp)
                .widthIn(min = 120.dp),
            verticalArrangement = Arrangement.spacedBy(9.dp, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            BasicText(
                said.uppercase(Words.locale),
                Modifier
                    .layout { measurable, constraints ->
                        val most = (constraints.maxWidth - 48.dp.roundToPx()).coerceAtLeast(0)
                        val text = measurable.measure(constraints.copy(minWidth = 0, maxWidth = most))
                        layout(text.width, text.height) { text.place(0, 0) }
                    }
                    .cssSpacing(11.sp, .2f, .5f)
                    .graphicsLayer { translationY = -2.dp.toPx() * host.lift() },
                style = TextStyle(fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.W600, letterSpacing = .2.em,
                    textAlign = TextAlign.Center, lineHeightStyle = CSS_LINE),
                color = { if (nudge) hot else Color(CssMotion.mix(muted, hot.toArgb(), host.lift())) },
            )
            Spacer(
                Modifier
                    .size(ObMotion.CUE_LINE.dp, 1.5.dp)
                    .graphicsLayer { translationY = -6.dp.toPx() * host.lift() }
                    .drawBehind {
                        val corner = CornerRadius(2.dp.toPx())
                        val high = size.height
                        drawRoundRect(track, cornerRadius = corner)
                        val wide = styles.cueFill.value(styles.clock.longValue).dp.toPx()
                        if (wide > 0f) drawRoundRect(fill, size = Size(wide, high), cornerRadius = corner)
                    },
            )
        }
    }
}

/** The cue's value this frame, read so its reader draws again each frame (`cue()`, line 507). */
private fun OnboardingHost.lift(): Float {
    tick.longValue
    return camera.cue()
}

/**
 * The stage drag (`down`, `move`, `up` and `settle`, lines 553-570), in the Main pass so a control's tap still works.
 * Nothing happens until 7 dp up or down; the measure then starts again from there (UD-3). From then on the moves are
 * the stage's, so a control's press is let go, and the drag holds the planes at `g`, a half stage height a unit, held
 * to .15 a way the flow does not allow yet. A gesture that starts with two touches, or one on a plane that scrolls
 * (R-10), is not the stage's.
 */
private suspend fun PointerInputScope.swipe(host: OnboardingHost, scrolls: List<ScrollState>) {
    val slop = 7.dp.toPx()
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        if (currentEvent.changes.count { it.pressed } > 1 || scrolls[host.flow.step.ordinal].maxValue > 0) return@awaitEachGesture
        var from = down.position.y
        var held = false
        try {
            while (true) {
                val event = awaitPointerEvent()
                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                if (!change.pressed) break
                if (!held && event.changes.count { it.pressed } > 1) return@awaitEachGesture
                val y = change.position.y
                if (!held) {
                    if (abs(y - from) < slop) continue
                    held = true
                    from = y
                }
                change.consume()
                val flow = host.flow
                val tall = host.frame?.size?.height?.toFloat() ?: size.height.toFloat()
                host.camera.grab(Depth.drag(from - y, tall, flow.may(-1), flow.may(1)), flow.may(1), System.nanoTime() / 1e6)
                host.kick()
            }
        } finally {
            if (held) host.settle()
        }
    }
}

/** A plane not in focus (R-8, T-12-09): nothing reads it and focus cannot enter it, as under the splash (ConsentActivity). */
private fun Modifier.inert(): Modifier = clearAndSetSemantics { }.focusProperties { onEnter = { cancelFocusChange() } }.focusGroup()

/**
 * A plane not in focus, held where its scroll left it (review RG-01): laid out, placed and clipped as `verticalScroll`
 * lays out, places and clips at [state]'s offset (foundation 1.13, `ScrollNode` and `clipScrollableContainer`), so the
 * plane does not move when it leaves focus or comes back. It takes no touch, key or focus and has no semantics, so a
 * plane flown past, drawn over the one in focus, lets every touch through. Its range is the scroll's to measure, once
 * the plane is in focus again.
 */
private fun Modifier.heldScroll(state: ScrollState): Modifier = clipScrollableContainer(Orientation.Vertical).then(HeldScrollElement(state))

private class HeldScrollElement(private val state: ScrollState) : ModifierNodeElement<HeldScrollNode>() {
    override fun create(): HeldScrollNode = HeldScrollNode(state)

    override fun update(node: HeldScrollNode) {
        node.state = state
    }

    override fun equals(other: Any?): Boolean = other is HeldScrollElement && other.state === state

    override fun hashCode(): Int = state.hashCode()
}

private class HeldScrollNode(var state: ScrollState) : Modifier.Node(), LayoutModifierNode {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        // The content as tall as it needs, in the plane's width; the plane no taller than the stage.
        val content = measurable.measure(constraints.copy(maxHeight = Constraints.Infinity))
        val width = content.width.coerceAtMost(constraints.maxWidth)
        val height = content.height.coerceAtMost(constraints.maxHeight)
        val range = content.height - height
        return layout(width, height) {
            val offset = state.value.coerceIn(0, range)
            withMotionFrameOfReferencePlacement { content.placeRelativeWithLayer(0, -offset) }
        }
    }

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int): Int =
        measurable.minIntrinsicWidth(Constraints.Infinity)

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int): Int =
        measurable.minIntrinsicHeight(width)

    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int): Int =
        measurable.maxIntrinsicWidth(Constraints.Infinity)

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int): Int =
        measurable.maxIntrinsicHeight(width)
}

/** A step's `.layer` padding (lines 25-30): `.layer.mid` on Welcome, `.layer.end` on Done, `.layer` between. */
internal class PlanePads(val top: Dp, val end: Dp, val bottom: Dp, val start: Dp) {
    companion object {
        fun of(step: ObStep): PlanePads = when (step) {
            ObStep.Welcome -> PlanePads(68.dp, 36.dp, 74.dp, 36.dp)
            ObStep.Done -> PlanePads(68.dp, 36.dp, 116.dp, 36.dp)
            ObStep.Access, ObStep.Pair, ObStep.Allow -> PlanePads(68.dp, 36.dp, 74.dp, 24.dp)
        }
    }
}

/** The frame the design draws on (`.ob{width:384px}`, Main.html line 13). */
private val DESIGN_WIDTH = 384.dp

/**
 * The size to draw a step's column at, as the design's Small pages draw it (D-10): its height at the phone's own column
 * [width], unscaled, as a share of [space], and never a larger share than [width] is of [designWidth], the column's
 * width in the design. [least] is the column's least height when laid out that wide. Below [smallest], the Overview's
 * fit, which is null when only a scroll helps.
 */
internal fun planeScale(space: Int, width: Int, designWidth: Int, smallest: Float, least: (width: Int) -> Int): Float? {
    val byWidth = minOf(1f, width.toFloat() / designWidth)
    val size = minOf(byWidth, space.toFloat() / least(width).coerceAtLeast(1))
    return if (size >= smallest) size else fitSize(space, width, smallest, least)
}

/**
 * A plane: as large as the window, so a flight is cut off only at the window's edge (UD-1), with its column inside the
 * frame and its layer padding, whose 36 stays on the rail's side (R-5). The column is drawn at [planeScale]'s size, as
 * the design's Small pages draw it (D-10): laid out at the room over the scale and drawn at the scale from its top-left,
 * in every language. When even the smallest scale does not fit, it is laid out at full size and the plane scrolls.
 */
internal class PlanePolicy(private val pads: PlanePads, private val smallest: Float, private val insets: WindowInsets) : MeasurePolicy {
    override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult {
        val rtl = layoutDirection == LayoutDirection.Rtl
        val frameLeft = insets.getLeft(this, layoutDirection)
        val frameTop = insets.getTop(this)
        val frameRight = insets.getRight(this, layoutDirection)
        val frameBottom = insets.getBottom(this)
        val left = frameLeft + (if (rtl) pads.end else pads.start).roundToPx()
        val right = frameRight + (if (rtl) pads.start else pads.end).roundToPx()
        val top = frameTop + pads.top.roundToPx()
        val bottom = frameBottom + pads.bottom.roundToPx()
        val width = (constraints.maxWidth - left - right).coerceAtLeast(1)
        // Inside a scrolling plane the least height is the height in view.
        val view = constraints.minHeight
        val space = (view - top - bottom).coerceAtLeast(1)
        val column = measurables.firstOrNull()
        // The column's width in the design: 312 on Welcome and Done, 324 between.
        val design = (DESIGN_WIDTH - pads.start - pads.end).roundToPx()
        val size = column?.let { body -> planeScale(space, width, design, smallest) { body.minIntrinsicHeight(it) } }
        val body = column?.measure(
            // A Column's weights share its least height when its most is unbounded, as it is inside the plane's scroll:
            // the column is given the height its content needs, so a weighted body is not cut to what the view leaves.
            if (size == null) Constraints(minWidth = width, maxWidth = width, minHeight = maxOf(space, column.minIntrinsicHeight(width)))
            // Rounded, not cut: a width over its share of the design's can come out a hair under the design's own (Access
            // on a 336 dp phone at density 3: 828 / (828f / 972) is 971.99994), a pixel narrower than the design.
            else Constraints.fixed((width / size).roundToInt(), (space / size).roundToInt()),
        )
        val tall = if (size == null && body != null) maxOf(view, top + body.height + bottom) else view
        val frameWidth = (constraints.maxWidth - frameLeft - frameRight).coerceAtLeast(0)
        val layer = (tall - frameTop - frameBottom).coerceAtLeast(0)
        val own = measurables.drop(1).map { it.measure(Constraints.fixed(frameWidth, layer)) }
        return layout(constraints.maxWidth, constraints.constrainHeight(tall)) {
            if (body != null) {
                if (size == null || size == 1f) body.place(left, top)
                else body.placeWithLayer(left, top) {
                    scaleX = size
                    scaleY = size
                    transformOrigin = TransformOrigin(0f, 0f)
                }
            }
            for (part in own) part.place(frameLeft, frameTop)
        }
    }
}

/**
 * How far focus scrolls a plane that scrolls (review SB-01): until the focused control is inside the band [PlanePolicy]
 * lays the column out in, [pads] in from the system bars, where the fitted layout draws its column too: under the
 * header's room and over the cue's, 74 (116 on Done) over the gesture bar. Measured against the window alone, as the
 * default is, a control focused at the foot stopped half under the gesture bar, under the cue. Inside that band, or
 * taller than it and covering it, nothing moves. A window with no band left between the two is taken whole.
 */
internal class PlaneInView(private val pads: PlanePads, private val insets: WindowInsets, private val density: Density) : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float {
        val top = insets.getTop(density) + with(density) { pads.top.roundToPx() }
        val bottom = insets.getBottom(density) + with(density) { pads.bottom.roundToPx() }
        val band = containerSize - top - bottom
        return if (band <= 0f) super.calculateScrollDistance(offset, size, containerSize)
        else super.calculateScrollDistance(offset - top, size, band)
    }
}

/**
 * The stage's CSS transitions (lines 212-224), on the frame clock in milliseconds: set as the styles change, and run
 * only while one still moves. Calm, each is instant (line 234).
 */
private class ObStyles(flow: Onboarding, light: Boolean, palette: OnboardingPalette) {
    /** The frame time the transitions are drawn at. */
    val clock = mutableLongStateOf(0L)

    /** Each plane's opacity: .3 for a plane not in focus in the light set, over .35 s (line 224). */
    val plane = List(PLANES) { FloatTransition(ObMotion.planeAlpha(it == flow.step.ordinal, light)) }

    /** Each rail tick's width in dp, opacity and colour (`.tick`, lines 152-154 and 213). */
    val tickWidth = List(PLANES) { FloatTransition(ObMotion.tickWidth(flow.ticks()[it])) }
    val tickAlpha = List(PLANES) { FloatTransition(ObMotion.tickAlpha(flow.ticks()[it])) }
    val tickColor = List(PLANES) { ColorTransition(tickHue(flow.ticks()[it], palette)) }

    /** The cue's fill in dp (`.cf`, lines 161 and 216) and its opacity, 0 on Done (`.cue.away`, lines 158 and 218). */
    val cueFill = FloatTransition(ObMotion.cueFillWidth(flow.cueFill))
    val cueAway = FloatTransition(ObMotion.cueAwayAlpha(flow.cueAway))

    /** The glow's progress shift, a share of its width (line 212). */
    val glowShift = FloatTransition(ObMotion.glowShiftX(flow.step.ordinal, 1f))

    private val all: List<Transitioned<*>> = plane + tickWidth + tickAlpha + tickColor + listOf(cueFill, cueAway, glowShift)
    private val kicks = Channel<Unit>(Channel.CONFLATED)

    fun drive(flow: Onboarding, light: Boolean, palette: OnboardingPalette, now: Long, calm: Boolean) {
        val ticks = flow.ticks()
        var changed = false
        for (i in 0 until PLANES) {
            changed = ObMotion.PLANE_FADE.toward(plane[i], ObMotion.planeAlpha(i == flow.step.ordinal, light), now, calm) || changed
            changed = ObMotion.TICK_WIDTH.toward(tickWidth[i], ObMotion.tickWidth(ticks[i]), now, calm) || changed
            changed = ObMotion.TICK_OPACITY.toward(tickAlpha[i], ObMotion.tickAlpha(ticks[i]), now, calm) || changed
            changed = ObMotion.TICK_COLOR.toward(tickColor[i], tickHue(ticks[i], palette), now, calm) || changed
        }
        changed = ObMotion.CUE_FILL.toward(cueFill, ObMotion.cueFillWidth(flow.cueFill), now, calm) || changed
        changed = ObMotion.CUE_AWAY.toward(cueAway, ObMotion.cueAwayAlpha(flow.cueAway), now, calm) || changed
        changed = ObMotion.GLOW_SHIFT.toward(glowShift, ObMotion.glowShiftX(flow.step.ordinal, 1f), now, calm) || changed
        if (!changed) return
        clock.longValue = now
        kicks.trySend(Unit)
    }

    suspend fun run() {
        while (true) {
            kicks.receive()
            while (all.any { it.running(clock.longValue) }) withFrameMillis { clock.longValue = it }
        }
    }
}

/** A tick's colour: `primary` for the step on screen, `rail` for the others. */
private fun tickHue(tick: ObTick, palette: OnboardingPalette): Int = (if (tick.now) palette.primary else palette.rail).toArgb()

/** Sets [property] to [target] with this transition at the stage's pace, unless it is already heading there. True when it changed. */
private fun <T> ObTransition.toward(property: Transitioned<T>, target: T, now: Long, calm: Boolean): Boolean {
    if (property.target == target) return false
    drive(property, target, now, calm, ObMotion.PACE)
    return true
}

/**
 * The blur and saturation of a depth on API 31 and later (Pattern 3): CSS `blur(r)` is a sigma, so the radius is Skia's
 * for r dp (Pitfall 7), and the saturation is drawn only below .99. Each is made once, by its quarter pixel and hundredth.
 */
@RequiresApi(Build.VERSION_CODES.S)
private object ObEffects {
    private val made = HashMap<Int, RenderEffect>()

    fun of(look: Look, density: Float): RenderEffect? {
        if (!look.blurs) return null
        val quarter = (CssMotion.skiaRadius(look.blur * density) * 4).roundToInt()
        if (quarter <= 0) return null
        val hundredths = if (look.desaturates) (look.saturation * 100).roundToInt().coerceIn(0, 99) else 100
        if (made.size > 512) made.clear()
        return made.getOrPut(quarter * 128 + hundredths) {
            val blur = android.graphics.RenderEffect.createBlurEffect(quarter / 4f, quarter / 4f, Shader.TileMode.DECAL)
            val effect = if (hundredths == 100) blur else android.graphics.RenderEffect.createColorFilterEffect(
                ColorMatrixColorFilter(ColorMatrix().apply { setSaturation(hundredths / 100f) }), blur)
            effect.asComposeRenderEffect()
        }
    }
}

/**
 * The design's `:focus-visible` outline (lines 226-227): 2 dp of #ff6b35, [outset] beyond the shape's edge (inside it
 * when negative), its corners following the shape's.
 */
private fun DrawScope.focusRing(shape: Shape, outset: Dp) {
    val width = ObFixed.focusRingWidth.toPx()
    val reach = outset.toPx() + width / 2f
    val stroke = Stroke(width)
    when (val outline = shape.createOutline(size, layoutDirection, this)) {
        is Outline.Rectangle -> {
            val box = outline.rect.inflate(reach)
            drawRect(ObFixed.focusRing, box.topLeft, box.size, style = stroke)
        }
        is Outline.Rounded -> {
            val r = outline.roundRect
            fun grow(c: CornerRadius) = if (c.x <= 0f || c.y <= 0f) CornerRadius.Zero
                else CornerRadius((c.x + reach).coerceAtLeast(0f), (c.y + reach).coerceAtLeast(0f))
            val box = RoundRect(r.left - reach, r.top - reach, r.right + reach, r.bottom + reach, grow(r.topLeftCornerRadius),
                grow(r.topRightCornerRadius), grow(r.bottomRightCornerRadius), grow(r.bottomLeftCornerRadius))
            drawPath(Path().apply { addRoundRect(box) }, ObFixed.focusRing, style = stroke)
        }
        is Outline.Generic -> drawPath(outline.path, ObFixed.focusRing, style = stroke)
    }
}

// The step bodies' API.

/**
 * An element that flies (`data-di`, line 473), on the plane it is drawn on: [k] is its place in the stagger, 0 leaving
 * and arriving first. An [always] item is the door once it is `selected`, whatever was pressed.
 */
@Composable
internal fun rememberFlight(k: Float, always: Boolean = false): ObItem {
    val host = LocalObHost.current
    val plane = LocalObPlane.current
    val item = remember(host, plane, k, always) { ObItem(plane, k, always).also { it.p = (plane - host.camera.at).toFloat() } }
    DisposableEffect(host, item) {
        host.camera.add(item)
        onDispose { host.camera.remove(item) }
    }
    return item
}

/**
 * Flies this element as [item]: its rest place is measured before its layers, and the layers draw its depth. They reach
 * 32 dp past it on every side, for its blur and its shadow (UD-14), and it is laid out as if they did not.
 */
internal fun Modifier.flies(item: ObItem): Modifier = composed {
    val host = LocalObHost.current
    val density = LocalDensity.current.density
    remember(host, item, density) {
        Modifier
            .onGloballyPositioned { host.rest(item, it, density) }
            .roomy(FLIGHT_ROOM)
            .graphicsLayer { host.project(this, item) }
            .graphicsLayer { host.soften(this, item) }
            .padding(FLIGHT_ROOM)
    }
}

/** Lets what follows be [room] larger on every side than the place this takes, which stays as it is without it. */
private fun Modifier.roomy(room: Dp): Modifier = layout { measurable, constraints ->
    val side = room.roundToPx()
    val grown = measurable.measure(constraints.offset(2 * side, 2 * side))
    layout((grown.width - 2 * side).coerceAtLeast(0), (grown.height - 2 * side).coerceAtLeast(0)) { grown.place(-side, -side) }
}

/**
 * A control on a plane: a click with no ripple, since the design has no pressed style (UD-3), and the focus ring. Off
 * the plane in focus it is not a control at all, so a plane flown past cannot be tapped (Pitfall 1, T-12-08).
 */
@Composable
internal fun Modifier.obClick(
    role: Role,
    enabled: Boolean = true,
    onClickLabel: String? = null,
    shape: Shape,
    onClick: () -> Unit,
): Modifier {
    val source = remember { MutableInteractionSource() }
    if (!LocalObActive.current) return this
    return obFocusRing(shape)
        .clickable(source, indication = null, enabled = enabled, onClickLabel = onClickLabel, role = role, onClick = onClick)
}

/**
 * The focus ring (line 226) of the focusable that follows this modifier: drawn [outset] outside [shape], and only while
 * a keyboard is in use, as `:focus-visible` is (UD-26).
 */
@Composable
internal fun Modifier.obFocusRing(shape: Shape, outset: Dp = 2.dp): Modifier {
    var focused by remember { mutableStateOf(false) }
    val modes = LocalInputModeManager.current
    return onFocusChanged { focused = it.isFocused }.drawWithContent {
        drawContent()
        if (focused && modes.inputMode == InputMode.Keyboard) focusRing(shape, outset)
    }
}

/** Names the plane this is drawn on for TalkBack, its pane title (UD-6). The title can change with the step's state. */
@Composable
internal fun ObPaneTitle(title: String) {
    val holder = LocalObPaneTitle.current ?: return
    SideEffect { holder.value = title }
}
