package com.fullselfbrowsing.phone.shell

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.LongState
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.LayerOutsets
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.CssMotion
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlin.random.Random

/*
 * Pair (android/design/onboarding/html/Main.html lines 289-313; D-15, P1-P7): the agent bar, which rolls through the agents
 * while nothing is scanned, the note, the finder, and the scan's message and button. The camera question and App info
 * are the activity's, through OnboardingActions (D-20, Pattern 8): the step never asks for a permission itself. A code
 * read is parsed and kept by OnboardingModel, in memory only (T-12-16, T-12-17).
 */

/** Scan code's QR (line 311), a bad message's circle-xmark (lines 307-308) and the note's circle-info (line 296). */
private val SCAN_QR = ObIcon(R.drawable.ic_ob_qrcode, 14.dp, 16.dp)
private val BAD = ObIcon(R.drawable.ic_ob_circle_xmark, 15.dp)
private val NOTE_INFO = ObIcon(R.drawable.ic_ob_circle_info, 13.dp)

/** The mark's room for its glitch's blur, which is at most 2.2 dp (line 231), so its layer does not cut it off. */
private val GLITCH_OUTSETS = LayerOutsets(8.dp)

/** Pair's primary button for a scan (line 311): its words, its look and its icons. What it does is [PairStep]'s. */
private class PairButton(val label: String, val state: GoState, val leading: ObIcon? = null, val trailing: ObIcon? = null)

/** The camera is FSB's to use. */
private fun cameraGranted(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

/**
 * Pair (`.layer`, `.body.high`, lines 289-313; D-15, UI-SPEC P1-P7). Each scan state swaps its button and its message
 * at once:
 * - **Idle:** "Scan code", which goes live, or asks for the camera through the activity first; the agent bar rolls.
 * - **Live:** the camera in the finder, read for the pairing code, and the button waits.
 * - **Found:** the frame frozen at the read and the read corners, a haptic, and 900 ms later the flight through the
 *   finder to Allow, unless "Code read" was tapped first.
 * - **Bad:** the frame recoils, and "Scan again".
 * - **Fail:** the camera did not start, or 30 frames could not be read, and "Try again".
 * - **Off and Shut:** the camera refused, or refused for good: "Allow camera" asks again, "Open settings" opens App
 *   info, and on return a camera granted meanwhile goes live.
 *
 * "No computer? Talk to FSB", over Skip setup in every state, is not in the design: it goes to Voice (owner, 2026-12-26).
 *
 * The frozen frame flies with the plane: it is taken when the step leaves Pair mid-scan, and let go once Pair is not
 * current and the stage rests, or when the scan shows no picture (T-12-18). Before Android 13 the window is secure while
 * it is held, so the recent apps card does not keep the code ([KeepCodeOffRecents], review IN-58). Its pane title is
 * "Just ask your agent" (UD-6).
 */
@Composable
internal fun PairStep(host: OnboardingHost, model: OnboardingModel, actions: OnboardingActions) {
    ObPaneTitle(OnboardingCopy.PAIR_TITLE)
    val context = LocalContext.current
    val flow = host.flow
    val scan = flow.scan
    val current = flow.step == ObStep.Pair
    val handle = remember { ScannerHandle() }
    val eyebrow = rememberFlight(0f)
    val title = rememberFlight(.08f)
    val bar = rememberFlight(.2f)
    val note = rememberFlight(.3f)
    val finder = rememberFlight(.42f, always = true)
    val say = rememberFlight(.55f)
    val back = rememberFlight(.7f)
    val go = rememberFlight(.75f)
    val talk = rememberFlight(.8f)
    val skip = rememberFlight(.85f)
    // `data-door="always"` (line 297): once a code is read, the next flight goes through the finder.
    SideEffect { finder.selected = scan == ScanState.Found }

    /** Scan code, Scan again and Try again (`scan`, line 653): live with the camera, or the activity asks for it. */
    fun scanNow() {
        if (cameraGranted(context)) host.update { it.scanned(ScanState.Live) } else actions.askCamera()
    }

    // Android's answer to the camera question the activity asked: taken once, and applied only on Pair (Pattern 8).
    LaunchedEffect(model.cameraAnswer) {
        val answer = model.takeCameraAnswer() ?: return@LaunchedEffect
        if (host.flow.step != ObStep.Pair) return@LaunchedEffect
        val next = when {
            answer.granted -> ScanState.Live
            answer.forGood -> ScanState.Shut
            else -> ScanState.Off
        }
        host.update { it.scanned(next) }
    }

    // Back from App info, or from anywhere: a camera refused before and granted since goes live (Pattern 8).
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        val now = host.flow
        if (now.step == ObStep.Pair && (now.scan == ScanState.Off || now.scan == ScanState.Shut) && cameraGranted(context)) {
            host.update { it.scanned(ScanState.Live) }
        }
    }

    // A code the finder decoded. The frame at the read is kept first, so the finder holds it (Pattern 7). Only a code
    // that parses as FSB's, in time, is kept; anything else is Bad, with no haptic (T-12-16, UD-7).
    val read: (String, ImageBitmap?) -> Unit = read@{ raw, frame ->
        val now = host.flow
        if (now.step != ObStep.Pair || now.scan != ScanState.Live) return@read
        model.freeze(frame)
        if (model.read(raw, System.currentTimeMillis())) {
            host.update { it.found() }
            host.haptic(ObHaptic.Confirm)
        } else {
            host.update { it.scanned(ScanState.Bad) }
        }
    }
    // A camera that did not start, or 30 frames in a row not read (P7, T-12-21): the ghost, and Try again.
    val failed: () -> Unit = failed@{
        if (host.flow.step != ObStep.Pair || host.flow.scan != ScanState.Live) return@failed
        model.releaseFrame()
        host.update { it.scanned(ScanState.Fail) }
    }

    // Code read moves on by itself 900 ms later, if Pair and its read still stand (line 626). Only the read arms it, so
    // Pair visited again, by Back or the rail, waits for Continue (review WR-52).
    val advancing = current && scan == ScanState.Found && flow.advance
    LaunchedEffect(advancing) {
        if (!advancing) return@LaunchedEffect
        delay(OnboardingFlow.ADVANCE_MS)
        val now = host.flow
        if (now.step == ObStep.Pair && now.scan == ScanState.Found && now.advance) host.next()
    }

    // No computer: the fourth step turned into Voice with this frame, and is drawn before the flight to it starts, as an
    // element that joins a flight late does not fly.
    val talking = current && flow.voice
    LaunchedEffect(talking) {
        if (!talking) return@LaunchedEffect
        repeat(2) { withFrameMillis { } }
        val now = host.flow
        if (now.step == ObStep.Pair && now.voice) host.next()
    }

    // The picture flies with the plane: leaving Pair mid-scan freezes it while the camera still runs (Pattern 7).
    DisposableEffect(host, model, handle) {
        val freeze: (ObStep, ObStep) -> Unit = { from, _ ->
            if (from == ObStep.Pair && host.flow.scan == ScanState.Live) model.freeze(handle.frame())
        }
        host.leaving += freeze
        onDispose { host.leaving -= freeze }
    }
    // Off Pair, the picture is let go once the flight has landed (T-12-18).
    LaunchedEffect(current) {
        if (current) return@LaunchedEffect
        snapshotFlow { host.resting }.first { it }
        model.releaseFrame()
    }
    // On Pair, a scan that shows no frozen picture lets it go at once (UI-SPEC "What the screen may show").
    LaunchedEffect(current, scan) {
        if (current && scan != ScanState.Found && scan != ScanState.Bad) model.releaseFrame()
    }
    // Before Android 13 the recent apps card would keep the code the frozen frame shows, so it is secure meanwhile
    // (review IN-58).
    KeepCodeOffRecents(held = model.frozen != null)

    val button = when (scan) {
        ScanState.Idle -> PairButton(OnboardingCopy.SCAN_CODE, GoState.Ready, leading = SCAN_QR)
        ScanState.Live -> PairButton(OnboardingCopy.LOOKING, GoState.Wait)
        ScanState.Found -> PairButton(OnboardingCopy.CODE_READ, GoState.Done)
        ScanState.Bad -> PairButton(OnboardingCopy.SCAN_AGAIN, GoState.Ready)
        ScanState.Fail -> PairButton(OnboardingCopy.TRY_AGAIN, GoState.Ready)
        ScanState.Off -> PairButton(OnboardingCopy.ALLOW_CAMERA, GoState.Ready)
        ScanState.Shut -> PairButton(OnboardingCopy.OPEN_SETTINGS, GoState.Ready, trailing = ObIcons.EXTERNAL)
    }
    val tap: () -> Unit = when (scan) {
        ScanState.Idle, ScanState.Bad, ScanState.Fail -> ::scanNow
        ScanState.Live -> ({})
        ScanState.Found -> ({ host.next() })
        ScanState.Off -> ({ actions.askCamera() })
        ScanState.Shut -> ({ actions.cameraSettings() })
    }

    Column(Modifier.fillMaxSize()) {
        // `.body.high` (line 30): the rest of the column, from 27 below its top.
        Column(Modifier.weight(1f).fillMaxWidth().padding(top = 27.dp)) {
            ObEyebrow(OnboardingCopy.PAIR_EYEBROW, Modifier.flies(eyebrow))
            ObHeading(OnboardingCopy.PAIR_TITLE, ObDisplay.H2, Modifier.flies(title))
            AgentBar(flow, host.calm, Modifier.flies(bar))
            PairNote(Modifier.flies(note))
            Finder(scan, model.frozen, handle, host.calm, onCode = read, onFailed = failed, modifier = Modifier.flies(finder))
            // `.say` (line 78): at least 32 high, so nothing moves as the message comes and goes; Found shows none.
            Box(Modifier.flies(say).fillMaxWidth().heightIn(min = ObSizes.SAY_MIN)) {
                when (scan) {
                    ScanState.Idle, ScanState.Off, ScanState.Shut -> ObMessage(OnboardingCopy.SCAN_WAIT)
                    ScanState.Live -> ObMessage(OnboardingCopy.SCAN_LOOK)
                    ScanState.Bad -> ObMessage(OnboardingCopy.SCAN_BAD, tone = ObTone.Bad, icon = BAD)
                    ScanState.Fail -> ObMessage(OnboardingCopy.CAMERA_FAILED, tone = ObTone.Bad, icon = BAD)
                    ScanState.Found -> Unit
                }
            }
        }
        ObNav {
            ObBack(back) { host.back() }
            ObGo(button.label, go, Modifier.weight(1f), state = button.state, leading = button.leading,
                trailing = button.trailing, onClick = tap)
        }
        ObSkip(OnboardingCopy.NO_COMPUTER, talk, hot = true) { host.update { it.noComputer() } }
        ObSkip(OnboardingCopy.SKIP, skip) { actions.skip() }
    }
}

/**
 * `.bar.ask` (lines 47-52 and 294): 10 below the heading, raised and outlined at radius 14 under `lift` and a 30 dp
 * `faint` glow, padded 14 14 15 15 (top, end, bottom, start) inside its border. The agent's mark, then its name over
 * the phrase, 13 apart. TalkBack reads only the phrase: the mark and the name are `aria-hidden`.
 *
 * The roll (lines 614-622 and 674): every 1.8 s while Pair is current, nothing is scanned and motion is not calm, the next
 * agent's mark glitches in and its name unscrambles letter by letter, as the extension's install command does. The
 * names are the products' own and are never translated.
 */
@Composable
private fun AgentBar(flow: Onboarding, calm: Boolean, modifier: Modifier) {
    val host = LocalObHost.current
    val palette = LocalObPalette.current
    val agent = OnboardingFlow.AGENTS[flow.agent]
    var who by remember { mutableStateOf<String?>(null) }
    val glitch = remember { mutableLongStateOf(0L) }
    val rolling = flow.step == ObStep.Pair && flow.scan == ScanState.Idle && !calm
    LaunchedEffect(rolling) {
        if (!rolling) return@LaunchedEffect
        try {
            // The design's `setInterval(..., 1800)`: a turn every 1.8 s from the start, however long each roll takes.
            val began = System.nanoTime() / 1_000_000L
            var turns = 0L
            while (true) {
                turns++
                delay((began + turns * OnboardingFlow.ROLL_MS - System.nanoTime() / 1_000_000L).coerceAtLeast(0L))
                // The new mark shows at once; the old name stays until the first scramble (`roll`, line 616).
                who = OnboardingFlow.AGENTS[host.flow.agent].name
                host.update { it.nextAgent() }
                val to = OnboardingFlow.AGENTS[host.flow.agent].name
                val start = withFrameMillis { it }
                var ticks = 0L
                while (true) {
                    val gone = withFrameMillis { it - start }
                    glitch.longValue = gone
                    // `setInterval(..., 34)` (line 617): the name changes on the scramble's ticks, the glitch every frame.
                    val tick = gone / OnboardingFlow.ROLL_TICK_MS
                    if (tick > ticks) {
                        ticks = tick
                        if (gone >= OnboardingFlow.ROLL_DONE_MS) break
                        who = OnboardingFlow.rolled(to, gone) { Random.nextInt(it) }
                    }
                }
                who = null
                glitch.longValue = 0L
            }
        } finally {
            who = null
            glitch.longValue = 0L
        }
    }
    val shape = RoundedCornerShape(14.dp)
    Row(
        Modifier
            .padding(top = 10.dp)
            .then(modifier)
            .fillMaxWidth()
            // `box-shadow:var(--lift),0 0 30px var(--faint)`: the last listed is drawn first.
            .obShadow(CssShadow(0.dp, 0.dp, 30.dp, palette.faint), 14.dp)
            .obShadow(palette.lift, 14.dp)
            .background(palette.raised, shape)
            .border(1.dp, palette.line, shape)
            // The padding, plus the 1 dp border drawn over it.
            .padding(start = 16.dp, top = 15.dp, end = 15.dp, bottom = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AgentMark(agent.mark, glitch, calm)
        // `.saying` (line 50): the name over the phrase.
        Column(Modifier.weight(1f)) {
            // `.who` (line 51): kept on one line as written, left to right in every language.
            LeftToRight {
                BasicText(who ?: agent.name, Modifier.clearAndSetSemantics { }, softWrap = false, maxLines = 1,
                    overflow = TextOverflow.Clip,
                    style = obText(12.sp, 16.sp, family = FontFamily.Monospace, color = palette.hot))
            }
            // `.words` (line 52): one line where it fits, and wrapped rather than cut when a translation is longer (UD-10).
            BasicText(OnboardingCopy.PAIR_PHRASE, Modifier.padding(top = 1.dp).fillMaxWidth(),
                style = obText(19.sp, 26.sp, FontWeight.W700, -.01f, color = palette.ink))
        }
    }
}

/**
 * `.mm` (line 49): 42 x 42 at radius 11 in `soft`, and centred in it the agent's own [mark] in `primary`, as the tiles
 * have their icons, where the design has two letters (owner, 2026-12-26). While a roll runs, [glitch] is its time into
 * `obGlitch` (lines 221 and 231): it shifts, scales and fades, and blurs from API 31 (UD-13). Hidden from TalkBack.
 */
@Composable
private fun AgentMark(@DrawableRes mark: Int, glitch: LongState, calm: Boolean) {
    val palette = LocalObPalette.current
    Box(
        Modifier
            .size(42.dp)
            .clearAndSetSemantics { }
            .graphicsLayer {
                val pose = ObMotion.glitch(glitch.longValue, calm)
                translationX = pose.dx * density
                translationY = pose.dy * density
                scaleX = pose.scale
                scaleY = pose.scale
                alpha = pose.alpha
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    // CSS `blur(r)` is a sigma.
                    val r = CssMotion.skiaRadius(pose.blur * density)
                    if (r > 0f) {
                        renderEffect = BlurEffect(r, r, TileMode.Decal)
                        outsets = GLITCH_OUTSETS
                    }
                }
            }
            .background(palette.soft, RoundedCornerShape(11.dp)),
        contentAlignment = Alignment.Center,
    ) {
        // Each drawable has its mark's own size, so that a tall one looks as big as a wide one.
        Image(painterResource(mark), contentDescription = null, colorFilter = ColorFilter.tint(palette.primary))
    }
}

/** `.note` (lines 53-54 and 296): 12 below the bar, the circle-info 2 down in `primary`, 8 from the words in `muted`. */
@Composable
private fun PairNote(modifier: Modifier) {
    val palette = LocalObPalette.current
    Row(
        Modifier.padding(top = 12.dp).then(modifier).fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.Top,
    ) {
        ObGlyph(NOTE_INFO, palette.primary, Modifier.padding(top = 2.dp))
        BasicText(OnboardingCopy.PAIR_NOTE, Modifier.weight(1f), style = obText(12.5.sp, 18.sp, color = palette.muted))
    }
}
