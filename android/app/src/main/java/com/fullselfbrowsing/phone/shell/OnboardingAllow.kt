package com.fullselfbrowsing.phone.shell

import android.graphics.BlurMaskFilter
import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.*
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.*
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.bridge.ParsedQr
import com.fullselfbrowsing.phone.bridge.PendingPair
import com.fullselfbrowsing.phone.indicator.ColorTransition
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.FloatTransition
import kotlinx.coroutines.delay

/*
 * Allow (android/design/onboarding/html/Main.html lines 316-352; D-16, L1-L6): the code's computer, FSB and this phone in
 * the Flow row, three facts, the pairing's message, its button and the foot. The pairing goes out only on the person's
 * tap, through the service's beginPair, or through PendingPair while the service is still starting; Allow never opens
 * Android's settings, and with FSB off it sends the person back to Access (review WR-51). A code PendingPair cannot
 * write leaves Allow as it was (review IN-57). The token stays in OnboardingModel: the screen shows only the computer's
 * address, for a Wi-Fi code (UI-SPEC "What the screen may show").
 */

/** Allow's log tag. Only an error's class is logged here, never the code. */
private const val TAG = "FsbPairAllow"

/** The Flow row's metrics, each from its Main.html line, where 1 px is 1 dp (D-05). */
internal object FlowSizes {
    /** `.flow`'s margin above (line 106). */
    val TOP = 20.dp

    /** `.flow`'s padding, 20 10 15 (line 106). */
    val PAD_TOP = 20.dp
    val PAD_SIDE = 10.dp
    val PAD_BOTTOM = 15.dp

    /** `.flow`'s `line` border (line 106). */
    val BORDER = 1.dp

    /** `.flow`'s radius (line 106). */
    val RADIUS = 16.dp

    /** The dot grid's tile, `background-size:14px 14px` (line 106). */
    val DOT_TILE = 14.dp

    /** A dot is `ghost` to this radius (line 106)... */
    val DOT = 1.dp

    /** ...and has faded to transparent by this one (line 106). */
    val DOT_FADE = 1.2.dp

    /** Each wire's column, the two `34px` of `grid-template-columns` (line 106). */
    val COLUMN = 34.dp

    /** `.node`'s gap between its box and its words (line 107). */
    val NODE_GAP = 9.dp

    /** `.nbox`'s width and height (line 108). */
    val NBOX_W = 56.dp
    val NBOX_H = 52.dp

    /** `.nbox`'s radius (line 108). */
    val NBOX_RADIUS = 12.dp

    /** The core's box is wider (line 110)... */
    val CORE_W = 66.dp

    /** ...with a 2 px border (line 110). */
    val CORE_BORDER = 2.dp

    /** The wordmark in the core's box, `.nbox .mark` (line 113). */
    val MARK = 20.dp

    /** `.wire`'s height (line 114). */
    val WIRE_H = 2.dp

    /** `.wire`'s margin above (lines 114 and 116). */
    val WIRE_TOP = 25.dp

    /** How far a wire reaches into the node's column beside it: the first before it (line 114), the second after (116). */
    val WIRE_REACH = 13.dp

    /** The dashes' period, `background-size:10px 2px`: half on, half off (line 114). */
    val DASH = 10.dp
}

/** Allow's icons, at their markup sizes (lines 327-347). */
private object AllowIcons {
    val LAPTOP = ObIcon(R.drawable.ic_ob_laptop, 27.5.dp, 22.dp)
    val MOBILE = ObIcon(R.drawable.ic_ob_mobile, 16.5.dp, 22.dp)
    val TAPS = ObIcon(R.drawable.ic_ob_hand_pointer, 14.9.dp, 17.dp)
    val DAYS = ObIcon(R.drawable.ic_ob_clock, 17.dp)
    val STOPS = ObIcon(R.drawable.ic_ob_power_off, 17.dp)
    val NETWORK = ObIcon(R.drawable.ic_ob_wifi, 18.8.dp, 15.dp)
    val USB = ObIcon(R.drawable.ic_ob_plug, 12.8.dp, 17.dp)
    val FIREWALL = ObIcon(R.drawable.ic_shield_half, 17.dp)
    val CLOCK = ObIcon(R.drawable.ic_ob_clock_regular, 14.dp)
    val EXPIRED = ObIcon(R.drawable.ic_ob_circle_xmark, 15.dp)
}

/**
 * Allow (`.layer`, its `.body` centred, lines 316-352; D-16, UI-SPEC L1-L6). Each pair state swaps its button, its
 * message and its foot at once:
 * - **Idle:** "Allow pairing", which sends the pairing; the countdown to the code's expiry; "Don't pair" goes back.
 * - **Busy:** the button waits; "Pairing request sent."; "Don't pair" goes back.
 * - **Done:** the wires live, the core reads "Paired", the row accepts once, a haptic, and 900 ms later the flight
 *   through the row to Done, unless "Paired" was tapped first.
 * - **Expired:** the code ran out, the pairing went unanswered 5 s past it (R-1), or the token was used already:
 *   "Scan a fresh code" goes back to Pair, withdrawing a pairing that was sent (review X-01), and the foot skips setup.
 * - **Lost:** Wi-Fi only, when the computer could not be reached: the core is cut, and the three lost facts show.
 *   "Scan a fresh code" and Back withdraw the pairing too.
 *
 * Its pane title is "Pair with this computer?", or "Can't find the computer" while Lost (UD-6).
 */
@Composable
internal fun AllowStep(host: OnboardingHost, model: OnboardingModel, actions: OnboardingActions) {
    ObPaneTitle(if (host.flow.pair == PairState.Lost) OnboardingCopy.LOST_TITLE else OnboardingCopy.ALLOW_TITLE)
    val context = LocalContext.current
    val flow = host.flow
    val pair = flow.pair
    val current = flow.step == ObStep.Allow
    val lost = pair == PairState.Lost
    val qr = model.scanned
    // The computer's address for a Wi-Fi code, or null over the cable (D-16).
    val link = qr?.let { OnboardingFlow.link(it.purpose, it.dial) }
    val wifi = link != null
    val eyebrow = rememberFlight(0f)
    val title = rememberFlight(.08f)
    val lead = rememberFlight(.16f)
    val card = rememberFlight(.3f, always = true)
    val first = rememberFlight(.42f)
    val second = rememberFlight(.49f)
    val third = rememberFlight(.56f)
    val say = rememberFlight(.63f)
    val back = rememberFlight(.7f)
    val go = rememberFlight(.75f)
    val foot = rememberFlight(.8f)
    // `data-door="always"` (line 326): once paired, the next flight goes through the Flow row.
    SideEffect { card.selected = pair == PairState.Done }

    // Allow with no code to pair is Pair's to fix: it asks for one.
    LaunchedEffect(current, qr) {
        if (current && qr == null) host.update { it.go(ObStep.Pair) }
    }

    /**
     * Allow pairing (`pairNow`, line 628), in the order the pairing review kept (D-16, Pattern 10): the model records
     * the binding version, then the running service sends the code, or the code waits in PendingPair for the service
     * about to start. With no service and FSB off, nothing would send it, so Access asks for FSB again (review WR-51).
     * An expired code, or a token the service has seen, is Expired.
     */
    fun allow() {
        val running = PhoneAccessibilityService.active
        if (running == null && !fsbOn(context)) {
            // FSB went off after Access: nothing would send the code. Access asks for it again (D-14).
            host.update { it.fsbOff() }
            return
        }
        // beginPair ends the owner's Pause itself, once the code goes out (review IN-56).
        val begin: ((ParsedQr) -> Boolean)? = running?.let { service ->
            { code: ParsedQr -> service.beginPair(code.token, code.dial, code.purpose, code.fingerprint) }
        }
        // A full or read-only disk must not end the process the accessibility service shares: the code stays unsaved,
        // Allow stays as it was, and only the error's class is logged (review IN-57).
        val state = model.allow(System.currentTimeMillis(), begin) { code ->
            runCatching { PendingPair.save(context.filesDir, code.token, code.dial, code.purpose, code.exp, code.fingerprint) }
                .onFailure { error -> Log.w(TAG, "Pairing code not saved: ${error.javaClass.simpleName}") }
                .isSuccess
        }
        host.update { if (state == PairState.Expired) it.expire() else it.pairing(state) }
    }

    // The countdown (line 671): each second while Allow is current and the pair waits. Idle runs out with the code,
    // and a pairing 5 s after it with no binding, since the cable never answers a failure (R-1).
    var now by remember(qr) { mutableLongStateOf(System.currentTimeMillis()) }
    val counting = current && qr != null && (pair == PairState.Idle || pair == PairState.Busy)
    LaunchedEffect(counting, qr) {
        val code = qr
        if (!counting || code == null) return@LaunchedEffect
        while (true) {
            val at = System.currentTimeMillis()
            now = at
            if (OnboardingFlow.expired(host.flow.pair, at, code.exp)) {
                host.update { it.expire() }
                break
            }
            delay(1_000L)
        }
    }

    // The pairing's answer: a binding stored after it was sent is Paired, with a haptic; a code the computer refused is
    // Expired (review IN-54); a Wi-Fi pairing that could not reach the computer is Lost (Pitfall 9: only the Wi-Fi path
    // sets pairFailed). A binding that lands after the code ran out, or behind a skipped Done, is Paired too: only the
    // way from Allow back to Pair withdraws a pairing (review CR-51 and X-01).
    val bound by HandsetState.bound.collectAsState()
    val version by HandsetState.bindingVersion.collectAsState()
    val refused by HandsetState.pairRefused.collectAsState()
    val failed by HandsetState.pairFailed.collectAsState()
    LaunchedEffect(pair, bound, version, refused, failed) {
        val was = host.flow.pair
        host.update { it.answered(model.paired(bound, version), refused, failed) }
        if (was != PairState.Done && host.flow.pair == PairState.Done) host.haptic(ObHaptic.Confirm)
    }

    // Paired moves on by itself 900 ms later, if Allow and its pairing still stand (line 630). Only the pairing arms it,
    // so Allow visited again, by Back from Done or the rail, waits for its button (review WR-52).
    val advancing = current && pair == PairState.Done && flow.advance
    LaunchedEffect(advancing) {
        if (!advancing) return@LaunchedEffect
        delay(OnboardingFlow.ADVANCE_MS)
        val after = host.flow
        if (after.step == ObStep.Allow && after.pair == PairState.Done && after.advance) host.next()
    }

    val label = when (pair) {
        PairState.Idle -> OnboardingCopy.ALLOW_PAIRING
        PairState.Busy -> OnboardingCopy.PAIRING
        PairState.Done -> OnboardingCopy.PAIRED
        PairState.Expired, PairState.Lost -> OnboardingCopy.SCAN_FRESH
    }
    val look = when (pair) {
        PairState.Busy -> GoState.Wait
        PairState.Done -> GoState.Done
        PairState.Idle, PairState.Expired, PairState.Lost -> GoState.Ready
    }
    val tap: () -> Unit = when (pair) {
        PairState.Idle -> ::allow
        PairState.Busy -> ({})
        PairState.Done -> ({ host.next() })
        PairState.Expired, PairState.Lost -> ({ host.back() })
    }
    // `.foot` (line 350): Don't pair while deciding, Skip setup for now once it failed, and nothing once paired.
    val footLabel = when (pair) {
        PairState.Idle, PairState.Busy -> OnboardingCopy.DONT_PAIR
        PairState.Done -> null
        PairState.Expired, PairState.Lost -> OnboardingCopy.SKIP
    }
    val footTap: () -> Unit = if (pair == PairState.Expired || lost) ({ actions.skip() }) else ({ host.back() })

    Column(Modifier.fillMaxSize()) {
        // `.body` (line 29): the rest of the column, its content centred.
        Column(Modifier.weight(1f).fillMaxWidth(), verticalArrangement = Arrangement.Center) {
            if (lost) {
                ObEyebrow(OnboardingCopy.LOST_EYEBROW, Modifier.flies(eyebrow))
                ObHeading(OnboardingCopy.LOST_TITLE, ObDisplay.H2, Modifier.flies(title))
                ObLead(OnboardingCopy.LOST_LEAD, Modifier.flies(lead))
            } else {
                ObEyebrow(OnboardingCopy.scanned(if (wifi) OnboardingCopy.WIFI else OnboardingCopy.USB), Modifier.flies(eyebrow))
                ObHeading(OnboardingCopy.ALLOW_TITLE, ObDisplay.H2, Modifier.flies(title))
                ObLead(if (wifi) OnboardingCopy.CHECK_WIFI else OnboardingCopy.CHECK_USB, Modifier.flies(lead))
            }
            PairFlow(flow, link, wifi, host.calm, Modifier.flies(card))
            FactList(if (lost) lostFacts(first, second, third) else askingFacts(first, second, third))
            // `.say` (line 78): at least 32 high, so nothing moves as the message comes and goes.
            Box(Modifier.flies(say).fillMaxWidth().heightIn(min = ObSizes.SAY_MIN)) {
                when (pair) {
                    // The countdown changes every second, so it is not a live region (UD-7).
                    PairState.Idle -> if (qr != null) {
                        ObMessage(OnboardingCopy.expiresIn(secondsRemaining(qr.exp, now)), icon = AllowIcons.CLOCK, live = false)
                    }
                    PairState.Busy -> ObMessage(OnboardingCopy.SENT)
                    PairState.Expired -> ObMessage(OnboardingCopy.EXPIRED, tone = ObTone.Bad, icon = AllowIcons.EXPIRED)
                    PairState.Done, PairState.Lost -> Unit
                }
            }
        }
        ObNav {
            ObBack(back) { host.back() }
            ObGo(label, go, Modifier.weight(1f), state = look, onClick = tap)
        }
        ObFoot(footLabel, foot, footTap)
    }
}

/** The facts while the pairing is asked for (lines 333-337), at the flight items [a], [b] and [c]. */
private fun askingFacts(a: ObItem, b: ObItem, c: ObItem): List<ObFact> = listOf(
    ObFact(AllowIcons.TAPS, OnboardingCopy.FACT_TAPS, AnnotatedString(OnboardingCopy.FACT_TAPS_TEXT), a),
    ObFact(AllowIcons.DAYS, OnboardingCopy.FACT_DAYS, AnnotatedString(OnboardingCopy.FACT_DAYS_TEXT), b),
    ObFact(AllowIcons.STOPS, OnboardingCopy.FACT_STOPS, AnnotatedString(OnboardingCopy.FACT_STOPS_TEXT), c),
)

/** The facts while the computer is out of reach (lines 338-342), at the flight items [a], [b] and [c]. */
private fun lostFacts(a: ObItem, b: ObItem, c: ObItem): List<ObFact> = listOf(
    ObFact(AllowIcons.NETWORK, OnboardingCopy.LOST_NETWORK, AnnotatedString(OnboardingCopy.LOST_NETWORK_TEXT), a),
    ObFact(AllowIcons.USB, OnboardingCopy.LOST_USB, AnnotatedString(OnboardingCopy.LOST_USB_TEXT), b),
    ObFact(AllowIcons.FIREWALL, OnboardingCopy.LOST_FIREWALL, firewallCaption(), c),
)

/**
 * The firewall fact's caption with [OnboardingCopy.NODE] as the inline code (`.two code`, line 67): mono 12, kept whole,
 * and isolated left to right inside the language's own direction.
 */
private fun firewallCaption(): AnnotatedString {
    val marker = "\uFFFC"
    val words = OnboardingCopy.lostFirewall(marker)
    val at = words.indexOf(marker)
    if (at < 0) return AnnotatedString(OnboardingCopy.lostFirewall(OnboardingCopy.NODE))
    return buildAnnotatedString {
        append(words.substring(0, at))
        withStyle(SpanStyle(fontFamily = FontFamily.Monospace, fontSize = 12.sp)) {
            // LRI and PDI: the code reads left to right whatever the words around it do.
            append("\u2066")
            append(OnboardingCopy.NODE)
            append("\u2069")
        }
        append(words.substring(at + marker.length))
    }
}

/**
 * The Flow row (`.flow`, lines 106-116 and 326-332): this computer, FSB and this phone on the card's dot grid, joined by
 * two wires. [link] is the computer's address for a Wi-Fi code, or null over the cable; [wifi] says which.
 * - **Idle and Expired:** `rail` wires at .7, and the core reads "over Wi-Fi" or "over USB".
 * - **Busy:** the wires are `primary` and their dashes move from the computer toward the phone.
 * - **Done:** live wires, the core reads "Paired", and the card accepts once (`.flow.yes`, line 223).
 * - **Lost:** the core is cut: its border and words `bad`, its halo gone, over 250 ms (lines 111-112 and 213).
 *
 * The core and the wires each draw in their own layer, so their motion redraws only them. Calm, the dashes stand, the
 * accept does not play and the core changes at once (D-09). Right to left, the row mirrors: the computer sits at the
 * start and the dashes still move away from it (R-5). TalkBack reads each node as one item and skips the wires (UD-30).
 */
@Composable
internal fun PairFlow(flow: Onboarding, link: String?, wifi: Boolean, calm: Boolean, modifier: Modifier = Modifier) {
    val palette = LocalObPalette.current
    val pair = flow.pair
    val done = pair == PairState.Done
    val cut = pair == PairState.Lost
    val live = pair == PairState.Busy || done
    val says = when {
        done -> OnboardingCopy.PAIRED
        cut -> OnboardingCopy.NO_ANSWER
        wifi -> OnboardingCopy.OVER_WIFI
        else -> OnboardingCopy.OVER_USB
    }

    // The accept (`.flow.yes`, lines 223 and 233): once, on entering Done, never when calm.
    val accepted = remember { mutableLongStateOf(0L) }
    LaunchedEffect(done) {
        accepted.longValue = 0L
        if (!done || calm) return@LaunchedEffect
        val start = withFrameMillis { it }
        while (accepted.longValue < ObMotion.ACCEPT_MS) withFrameMillis { accepted.longValue = it - start }
        accepted.longValue = 0L
    }

    // The live wires' dashes (`.wire.live`, line 202), moving while this plane is the one in focus.
    val dashed = remember { mutableLongStateOf(0L) }
    val moving = live && !calm && LocalObActive.current
    LaunchedEffect(moving) {
        if (!moving) return@LaunchedEffect
        // From where they stood, so a pause does not jump them.
        val start = withFrameMillis { it } - dashed.longValue
        while (true) withFrameMillis { dashed.longValue = it - start }
    }

    Layout(
        content = {
            FlowNode(AllowIcons.LAPTOP, link ?: OnboardingCopy.COMPUTER, address = link != null)
            Wire(live, dashed, calm)
            CoreNode(says, cut, calm)
            Wire(live, dashed, calm)
            FlowNode(AllowIcons.MOBILE, OnboardingCopy.THIS_PHONE)
        },
        modifier = Modifier
            .padding(top = FlowSizes.TOP)
            .then(modifier)
            .fillMaxWidth()
            .graphicsLayer {
                // A scale about the centre: `perspective(700px) translateZ(z)` seen head on.
                val scale = ObMotion.accept(accepted.longValue, calm)
                scaleX = scale
                scaleY = scale
            }
            .flowCard(palette)
            // The padding, plus the 1 dp border drawn over it.
            .padding(
                start = FlowSizes.PAD_SIDE + FlowSizes.BORDER,
                top = FlowSizes.PAD_TOP + FlowSizes.BORDER,
                end = FlowSizes.PAD_SIDE + FlowSizes.BORDER,
                bottom = FlowSizes.PAD_BOTTOM + FlowSizes.BORDER,
            ),
        measurePolicy = FlowPolicy,
    )
}

/**
 * `.flow`'s box (line 106): the `card` fill; the `ghost` dots, one at the centre of each 14 dp tile from the padding
 * box's top-start, each fading to the same colour at alpha 0 (UD-27), clipped to the card; then the `line` border.
 */
private fun Modifier.flowCard(palette: OnboardingPalette): Modifier = drawWithCache {
    val border = FlowSizes.BORDER.toPx()
    val radius = FlowSizes.RADIUS.toPx()
    val tile = FlowSizes.DOT_TILE.toPx()
    val fade = FlowSizes.DOT_FADE.toPx()
    val solid = FlowSizes.DOT.toPx() / fade
    val corner = CornerRadius(radius)
    val card = Path().apply { addRoundRect(RoundRect(0f, 0f, size.width, size.height, corner)) }
    val dot = Brush.radialGradient(
        0f to palette.ghost,
        solid to palette.ghost,
        1f to palette.ghost.copy(alpha = 0f),
        center = Offset.Zero,
        radius = fade,
    )
    val rtl = layoutDirection == LayoutDirection.Rtl
    onDrawBehind {
        drawRoundRect(palette.card, cornerRadius = corner)
        clipPath(card) {
            var y = border + tile / 2f
            while (y - fade < size.height) {
                var x = border + tile / 2f
                while (x - fade < size.width) {
                    translate(if (rtl) size.width - x else x, y) { drawCircle(brush = dot, radius = fade, center = Offset.Zero) }
                    x += tile
                }
                y += tile
            }
        }
        val half = border / 2f
        drawRoundRect(
            palette.line,
            topLeft = Offset(half, half),
            size = Size(size.width - border, size.height - border),
            cornerRadius = CornerRadius(radius - half),
            style = Stroke(border),
        )
    }
}

/**
 * The Flow row's grid (line 106): `minmax(0,1fr) 34px auto 34px minmax(0,1fr)`, top-aligned. The core takes its own
 * width, the computer and the phone share what is left, each centred in its column and free to overflow it evenly
 * (UD-23), and each wire is 34 + 13 wide, 25 down, reaching into the computer's column (the first) or the phone's (the
 * second). Placed relative, so right to left the computer is at the start (R-5). Its intrinsics are its own, since the
 * plane is fitted through them.
 */
private object FlowPolicy : MeasurePolicy {
    override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult {
        val column = FlowSizes.COLUMN.roundToPx()
        val reach = FlowSizes.WIRE_REACH.roundToPx()
        val down = FlowSizes.WIRE_TOP.roundToPx()
        val wire = Constraints.fixed(column + reach, FlowSizes.WIRE_H.roundToPx())
        val computer = measurables[0].measure(Constraints())
        val toCore = measurables[1].measure(wire)
        val core = measurables[2].measure(Constraints())
        val toPhone = measurables[3].measure(wire)
        val phone = measurables[4].measure(Constraints())
        val width = if (constraints.hasBoundedWidth) constraints.maxWidth
            else 2 * column + core.width + 2 * maxOf(computer.width, phone.width)
        val side = ((width - 2 * column - core.width) / 2).coerceAtLeast(0)
        val phoneAt = side + 2 * column + core.width
        val height = maxOf(computer.height, core.height, phone.height, down + toCore.height)
            .coerceIn(constraints.minHeight, constraints.maxHeight)
        return layout(width, height) {
            computer.placeRelative((side - computer.width) / 2, 0)
            toCore.placeRelative(side - reach, down)
            core.placeRelative(side + column, 0)
            toPhone.placeRelative(side + column + core.width, down)
            phone.placeRelative(phoneAt + (width - phoneAt - phone.width) / 2, 0)
        }
    }

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int =
        tallest(measurables) { it.minIntrinsicHeight(Constraints.Infinity) }

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int =
        tallest(measurables) { it.maxIntrinsicHeight(Constraints.Infinity) }

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int =
        2 * FlowSizes.COLUMN.roundToPx() + measurables[2].minIntrinsicWidth(height)

    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int =
        2 * FlowSizes.COLUMN.roundToPx() + measurables[2].maxIntrinsicWidth(height) +
            2 * maxOf(measurables[0].maxIntrinsicWidth(height), measurables[4].maxIntrinsicWidth(height))

    /** The row's height: the tallest node, and at least the wires' 25 + 2. */
    private fun IntrinsicMeasureScope.tallest(measurables: List<IntrinsicMeasurable>, of: (IntrinsicMeasurable) -> Int): Int =
        maxOf(of(measurables[0]), of(measurables[2]), of(measurables[4]),
            FlowSizes.WIRE_TOP.roundToPx() + FlowSizes.WIRE_H.roundToPx())
}

/**
 * The computer's or the phone's `.node` (lines 107-108): its 56 x 52 box on `bg`, an `edge` border at radius 12 and the
 * [icon] in `ink`, then [label] in `second`. TalkBack reads it as one item, its words (UD-30). An [address] is drawn
 * left to right.
 */
@Composable
private fun FlowNode(icon: ObIcon, label: String, address: Boolean = false) {
    val palette = LocalObPalette.current
    val shape = RoundedCornerShape(FlowSizes.NBOX_RADIUS)
    Column(
        Modifier.clearAndSetSemantics { contentDescription = label },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(FlowSizes.NODE_GAP),
    ) {
        Box(
            Modifier
                .size(FlowSizes.NBOX_W, FlowSizes.NBOX_H)
                .background(palette.bg, shape)
                .border(FlowSizes.BORDER, palette.edge, shape),
            contentAlignment = Alignment.Center,
        ) { ObGlyph(icon, palette.ink) }
        if (address) LeftToRight { NodeLabel(label, palette.second) } else NodeLabel(label, palette.second)
    }
}

/**
 * The core `.node` (lines 109-113): the wordmark at 20 in `ink` on a 66 x 52 box with a 2 dp `primary` border and the
 * `halo`, then [says] in `hot`. [cut]: the border turns `bad` and the halo goes over 250 ms `ease`, at once when [calm]
 * (line 213); the words turn `bad` at once, as `.node` has no transition. TalkBack reads it as one item, FSB named with
 * [says] through the language's own format (UD-30).
 */
@Composable
private fun CoreNode(says: String, cut: Boolean, calm: Boolean) {
    val palette = LocalObPalette.current
    val edgeTo = (if (cut) palette.bad else palette.primary).toArgb()
    val haloTo = if (cut) 0f else 1f
    val clock = remember { mutableLongStateOf(0L) }
    val edge = remember { ColorTransition(edgeTo) }
    val halo = remember { FloatTransition(haloTo) }
    LaunchedEffect(edgeTo, haloTo, calm) {
        val now = withFrameMillis { it }
        ObMotion.NODE.drive(edge, edgeTo, now, calm)
        ObMotion.NODE.drive(halo, haloTo, now, calm)
        clock.longValue = now
        while (edge.running(clock.longValue) || halo.running(clock.longValue)) withFrameMillis { clock.longValue = it }
    }
    val said = OnboardingCopy.fsbNamed(says)
    Column(
        Modifier.clearAndSetSemantics { contentDescription = said },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(FlowSizes.NODE_GAP),
    ) {
        Box(
            Modifier
                .size(FlowSizes.CORE_W, FlowSizes.NBOX_H)
                .graphicsLayer()
                .coreBox(palette, edge, halo, clock),
            contentAlignment = Alignment.Center,
        ) { ObMark(FlowSizes.MARK, palette.ink, described = true) }
        NodeLabel(says, if (cut) palette.bad else palette.hot)
    }
}

/**
 * The core's `.nbox` (lines 110 and 112) at [clock]: the `halo` beneath, then the `bg` fill and the 2 dp border in
 * [edge]'s colour. Toward `none` CSS shrinks the halo's blur and fades its colour together, so both follow [halo].
 */
private fun Modifier.coreBox(palette: OnboardingPalette, edge: ColorTransition, halo: FloatTransition, clock: LongState): Modifier =
    drawWithCache {
        val radius = FlowSizes.NBOX_RADIUS.toPx()
        val stroke = FlowSizes.CORE_BORDER.toPx()
        val glow = palette.halo
        val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
        var blurred = -1f
        onDrawBehind {
            val now = clock.longValue
            val amount = halo.value(now)
            if (amount > 0f) {
                // CSS `blur` is twice the sigma, drawn as a Skia radius (Pitfall 7).
                val r = CssMotion.skiaRadius(CssMotion.shadowSigma(glow.blur.toPx() * amount))
                if (r != blurred) {
                    // A radius of 0 is no blur, and BlurMaskFilter refuses it.
                    paint.maskFilter = if (r > 0f) BlurMaskFilter(r, BlurMaskFilter.Blur.NORMAL) else null
                    blurred = r
                }
                paint.color = glow.color.copy(alpha = glow.color.alpha * amount).toArgb()
                val x = glow.x.toPx()
                val y = glow.y.toPx()
                drawIntoCanvas { it.nativeCanvas.drawRoundRect(x, y, size.width + x, size.height + y, radius, radius, paint) }
            }
            drawRoundRect(palette.bg, cornerRadius = CornerRadius(radius))
            val half = stroke / 2f
            drawRoundRect(
                Color(edge.value(now)),
                topLeft = Offset(half, half),
                size = Size(size.width - stroke, size.height - stroke),
                cornerRadius = CornerRadius(radius - half),
                style = Stroke(stroke),
            )
        }
    }

/** A `.node`'s words (line 107): mono 11/15 in [color], centred, on one line, never broken (UD-23). */
@Composable
private fun NodeLabel(text: String, color: Color) {
    BasicText(text, style = obText(11.sp, 15.sp, family = FontFamily.Monospace, color = color, align = TextAlign.Center),
        softWrap = false, maxLines = 1)
}

/**
 * A `.wire` (lines 114-116 and 202): 2 dp dashes, 5 on and 5 off; `rail` at .7 while idle, `primary` at 1 while [live],
 * shifted by [dashed] from the computer toward the phone. In its own layer, so its dashes redraw alone; hidden from
 * TalkBack (UD-30).
 */
@Composable
private fun Wire(live: Boolean, dashed: LongState, calm: Boolean) {
    val palette = LocalObPalette.current
    Spacer(
        Modifier
            .clearAndSetSemantics { }
            .graphicsLayer()
            .drawBehind {
                val ink = if (live) palette.primary else palette.rail.copy(alpha = palette.rail.alpha * .7f)
                val period = FlowSizes.DASH.toPx()
                val on = period / 2f
                val shift = if (live) ObMotion.wireShift(dashed.longValue, calm) * density else 0f
                val rtl = layoutDirection == LayoutDirection.Rtl
                var x = shift % period - period
                while (x < size.width) {
                    val from = x.coerceAtLeast(0f)
                    val to = (x + on).coerceAtMost(size.width)
                    if (to > from) drawRect(ink, Offset(if (rtl) size.width - to else from, 0f), Size(to - from, size.height))
                    x += period
                }
            },
    )
}
