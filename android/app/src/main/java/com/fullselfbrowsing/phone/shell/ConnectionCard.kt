package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleStartEffect
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R

/*
 * The Settings home's connection card (UI-SPEC "Connection card", D-13, D-38): the trace, the title, the live round
 * trip, the address with its transport, and the one action a state needs. Every state is a pure mapping here, so the
 * home (13-12) places one composable and the tests read the same words TalkBack reads.
 */

/**
 * The card's six forms (D-13, D-38). Paused is [Bound]: the trace stays orange and the header alone says Paused.
 * [FsbOff] is a stored binding while FSB is off in Accessibility, drawn from the design's "Unpair, FSB off" page but for
 * its trace ([trace]).
 */
internal enum class CardState { Bound, Reconnecting, Disconnected, NotPaired, FsbOff }

/** The action drawn beside the card, outside its link (Pitfall 8). */
internal enum class CardButton { Reconnect, Pair }

/**
 * The card for the binding's state, mapped as [overviewStatus] maps the header, so the two never disagree: a stored
 * binding with FSB off is [CardState.FsbOff], no binding is [CardState.NotPaired], a drop that waits for the owner
 * ([waiting], Reconnect automatically off) is [CardState.Disconnected], any other drop is [CardState.Reconnecting], also
 * once the header reads "Away", since the phone still dials, and the rest, Paused included, is [CardState.Bound].
 */
internal fun connectionCard(bound: Boolean, reconnecting: Boolean, waiting: Boolean, pairedButOff: Boolean): CardState = when {
    !bound && pairedButOff -> CardState.FsbOff
    !bound -> CardState.NotPaired
    reconnecting && waiting -> CardState.Disconnected
    reconnecting -> CardState.Reconnecting
    else -> CardState.Bound
}

/**
 * What the trace draws: beats while connected, a red flat line whenever a pairing is stored and the phone is not
 * connected, and the grid alone with no pairing. The flat line while reconnecting and with FSB off is the owner's choice
 * of 2026-12-23 (quick task 261223-ryv): the design has grey blips for the first and no picture of the card for the other.
 */
internal fun CardState.trace(): TraceState = when (this) {
    CardState.Bound -> TraceState.Bound
    CardState.Reconnecting, CardState.Disconnected, CardState.FsbOff -> TraceState.Lost
    CardState.NotPaired -> TraceState.Still
}

/** The title: "No terminal" with no pairing stored, "Nearby terminal" otherwise. */
internal fun cardTitle(state: CardState): String =
    if (state == CardState.NotPaired) SettingsCopy.NO_TERMINAL else SettingsCopy.NEARBY_TERMINAL

/**
 * Line 1's right side: the latest round trip while bound, or "No answer yet" while reconnecting; nothing in the other
 * states, and nothing while bound before the first answer (UD-2), which lasts one round trip since the first fast ping
 * goes at once (D-15).
 */
internal fun cardRight(state: CardState, roundTrip: Long?): String? = when (state) {
    CardState.Bound -> roundTrip?.let(SettingsCopy::ms)
    CardState.Reconnecting -> SettingsCopy.NO_ANSWER
    else -> null
}

/**
 * Line 2: the address and the transport in `settings_link_over`'s order, or "No pairing is stored on this phone.". Empty
 * while the binding's record is still being read ([read] false): a null [dial] then means "not read yet", not the
 * cable's loopback, so no wrong address or transport shows for a moment (review IN-02).
 */
internal fun cardLine2(state: CardState, dial: String?, read: Boolean = true): String = when {
    state == CardState.NotPaired -> SettingsCopy.NO_PAIRING
    !read -> ""
    else -> SettingsCopy.linkOver(dial)
}

/** Line 2 as drawn: the address run set in [mono] at letter spacing -0.09, kept left to right; the rest in the sans. */
internal fun cardLine2Text(state: CardState, dial: String?, read: Boolean = true): AnnotatedString {
    val line = cardLine2(state, dial, read)
    if (state == CardState.NotPaired || line.isEmpty()) return AnnotatedString(line)
    // linkOver already wraps the address in leftToRight(), so the run is found as it sits in the line.
    val address = leftToRight(SettingsCopy.address(dial))
    val at = line.indexOf(address)
    if (at < 0) return AnnotatedString(line)
    return AnnotatedString(line, listOf(AnnotatedString.Range(ADDRESS_RUN, at, at + address.length)))
}

/** The card's visible lines in reading order: the title, the right side when it shows, then line 2 once it has words. */
internal fun cardLines(state: CardState, dial: String?, roundTrip: Long?, read: Boolean = true): List<String> =
    listOfNotNull(cardTitle(state), cardRight(state, roundTrip), cardLine2(state, dial, read).takeIf { it.isNotEmpty() })

/**
 * The card's one TalkBack name: its visible lines joined as the language lists things (UD-3), for example "Nearby
 * terminal, 24 ms, 192.168.1.24:7227 · Wi-Fi". No sentence of its own, so it reads what is drawn in every language.
 */
internal fun cardLabel(state: CardState, dial: String?, roundTrip: Long?, read: Boolean = true): String =
    SettingsCopy.joined(cardLines(state, dial, roundTrip, read))

/** Whether a tap on the card opens Nearby terminal. With no pairing stored there is nothing to open. */
internal fun CardState.pressable(): Boolean = this != CardState.NotPaired

/**
 * The action beside the card: Reconnect once a drop waits for the owner, Pair with no pairing stored, and none
 * otherwise. FSB off has none (D-38): Accessibility, not the card, turns FSB back on.
 */
internal fun CardState.button(): CardButton? = when (this) {
    CardState.Disconnected -> CardButton.Reconnect
    CardState.NotPaired -> CardButton.Pair
    else -> null
}

/** The button's word, Overview's own: "Reconnect" or "Pair". */
internal fun CardButton.label(): String = when (this) {
    CardButton.Reconnect -> OverviewCopy.RECONNECT
    CardButton.Pair -> OverviewCopy.PAIR
}

/** The Reconnecting spinner's angle [elapsedMs] into its turn (`turn 1.1s linear infinite`): clockwise, 0 when calm. */
internal fun turnAngle(elapsedMs: Long, calm: Boolean): Float =
    if (calm) 0f else Math.floorMod(elapsedMs, SettingsMotion.SPIN_MS) * 360f / SettingsMotion.SPIN_MS

/** The address run in line 2: `font-family: 'Droid Sans Mono', monospace; letter-spacing: -0.09px` (`Settings.html` line 70). */
private val ADDRESS_RUN = SpanStyle(fontFamily = mono, letterSpacing = (-.09).sp)

/** The card link's corner, its wash and its focus ring: `padding: 6px; border-radius: 12px` (`Settings.html` line 50). */
private val LINK_SHAPE = RoundedCornerShape(12.dp)

/** The link's padding around the trace and the text block (`Settings.html` line 50). */
private val LINK_PAD = 6.dp

/** The trace box's height (`Settings.html` line 51). */
private val TRACE_HIGH = 96.dp

/** The text block's padding at the top and sides (`padding: 10px 10px 6px`, `Settings.html` line 62). */
private val TEXT_PAD = 10.dp

/** The text block's padding at the bottom. */
private val TEXT_PAD_BOTTOM = 6.dp

/** The gap between line 1's title and its right side (`gap: 10px`, line 63), and between the text and the button. */
private val LINE_GAP = 10.dp

/** The gap inside the right side, between the icon and its words (`gap: 6px`, line 65). */
private val RIGHT_GAP = 6.dp

/** Line 2's distance below line 1 (`margin-top: 3px`, line 70). */
private val LINE2_TOP = 3.dp

/** The card button's corner (`border-radius: 10px`, `SettingsDisconnected.html` line 70); the focus ring's as well. */
private val BUTTON_SHAPE = RoundedCornerShape(10.dp)

/** The button's 1 dp `outlineVariant` border, drawn outside its 32 as the HTML's content box draws it. */
private val BUTTON_BORDER = 1.dp

/** The button's height inside its border (`height: 32px`), 34 with the border, as the design's pictures measure it. */
private val BUTTON_HIGH = 32.dp

/** The button's padding at its sides (`padding: 0 13px`). */
private val BUTTON_PAD = 13.dp

/** The button's place: `right: 16px; bottom: 17px`, from the card's inside edge to the button's border. */
private val BUTTON_END = 16.dp
private val BUTTON_BOTTOM = 17.dp

/** The button's touch area (UD-7): 48 high around the drawn 34, so the drawing keeps its place. */
private val BUTTON_TOUCH = 48.dp

/** The button's words: `font-size: 14px; line-height: 20px; font-weight: 500; letter-spacing: 0.1px`, in the ink. */
private val BUTTON_TEXT = settingsText(14.sp, 20.sp, FontWeight.Medium, .1.sp)

/**
 * The home's connection card (UI-SPEC "Connection card", `Settings.html` lines 49-73): a [SettingsCard] holding the card
 * link and, beside it in the same box, the one button the state needs.
 *
 * - **The link** fills the card with padding 6, radius 12, the wash and the focus ring, and opens Nearby terminal
 *   ([open]) in every state but Not paired, where it is plain text. It holds the [ConnectionTrace] and the text block:
 *   the title, the right side (the pulse and the ms in tabular figures, or the turning arrow and "No answer yet") and
 *   line 2 (the address in monospace, kept left to right, then the transport), left empty until the host has read the
 *   binding's record ([dialRead]).
 * - **TalkBack** reads the link as one button named by [cardLabel] (UD-3), or as that text when Not paired. The trace
 *   is hidden and the ms is not a live region, so a new answer every 2 s is not announced.
 * - **The button** is a sibling of the link, not inside it (Pitfall 8), so TalkBack reaches it after the card as its own
 *   button: Reconnect calls [reconnect], Pair calls [pair]. The host (13-12) passes
 *   `reconnect = { PhoneAccessibilityService.active?.reconnectNow() }`, Overview's Reconnect, which dials the stored
 *   binding once and never pairs; and `pair = scan`, the panel's scan, as Overview's Pair, which opens the onboarding.
 *   The text block keeps clear of the button, so a longer word or a larger font wraps beside it rather than under it.
 * - No Material card, button or ripple: the parts' own wash and ring (D-09, D-10).
 */
@Composable
internal fun ConnectionCard(state: CardState, dial: String?, dialRead: Boolean, roundTrip: Long?, answers: List<Answer>,
    open: () -> Unit, reconnect: () -> Unit, pair: () -> Unit) {
    val calm = rememberCalm()
    val button = state.button()
    val reserve = buttonReserve(button?.label())
    SettingsCard {
        Box(Modifier.fillMaxWidth()) {
            CardLink(state, dial, dialRead, roundTrip, answers, calm, reserve, open)
            when (button) {
                CardButton.Reconnect -> CardAction(button, reconnect)
                CardButton.Pair -> CardAction(button, pair)
                null -> Unit
            }
        }
    }
}

/** The card link: the trace and the text block, pressable only while there is a Nearby terminal page to open. */
@Composable
private fun CardLink(state: CardState, dial: String?, dialRead: Boolean, roundTrip: Long?, answers: List<Answer>, calm: Boolean,
    reserve: Dp, open: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val pressable = state.pressable()
    val label = cardLabel(state, dial, roundTrip, dialRead)
    val muted = colors.onSurfaceVariant
    Column(
        Modifier.fillMaxWidth()
            .pressedWash(source, LINK_SHAPE, enabled = pressable)
            .settingsFocusRing(source, LINK_SHAPE)
            .then(if (pressable) Modifier.clickable(source, indication = null, role = Role.Button, onClick = open) else Modifier)
            .clearAndSetSemantics {
                contentDescription = label
                if (pressable) role = Role.Button
            }
            .padding(LINK_PAD),
    ) {
        ConnectionTrace(state.trace(), answers, calm, Modifier.fillMaxWidth().height(TRACE_HIGH))
        Column(Modifier.fillMaxWidth()
            .padding(start = TEXT_PAD, top = TEXT_PAD, end = TEXT_PAD + reserve, bottom = TEXT_PAD_BOTTOM)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(LINE_GAP),
                verticalAlignment = Alignment.CenterVertically) {
                Text(cardTitle(state), Modifier.weight(1f),
                    style = settingsText(16.sp, 22.sp, FontWeight.SemiBold, color = colors.onSurface))
                CardRight(state, roundTrip, calm)
            }
            Text(cardLine2Text(state, dial, dialRead), Modifier.padding(top = LINE2_TOP),
                style = settingsText(12.sp, 16.sp, spacing = .2.sp, color = muted))
        }
    }
}

/**
 * Line 1's right side (`Settings.html` lines 65-67, `SettingsReconnecting.html` lines 65-69): 14/20, letter spacing 0.1,
 * muted, gap 6. Bound with an answer: `ic_st_pulse` 15 x 15 and the ms in tabular figures. Reconnecting: `ic_st_rotate`
 * 13 x 13 turning and "No answer yet". Nothing otherwise. Neither icon mirrors in right to left.
 */
@Composable
private fun CardRight(state: CardState, roundTrip: Long?, calm: Boolean) {
    val words = cardRight(state, roundTrip) ?: return
    val muted = colors.onSurfaceVariant
    val style = settingsText(14.sp, 20.sp, spacing = .1.sp, color = muted)
    Row(horizontalArrangement = Arrangement.spacedBy(RIGHT_GAP), verticalAlignment = Alignment.CenterVertically) {
        if (state == CardState.Reconnecting) {
            Spinner(calm)
            Text(words, style = style)
        } else {
            Icon(painterResource(R.drawable.ic_st_pulse), null, Modifier.size(15.dp), tint = muted)
            Text(words, style = style.copy(fontFeatureSettings = "tnum"))
        }
    }
}

/**
 * The Reconnecting arrow, one turn every [SettingsMotion.SPIN_MS], linear (`@keyframes turn`). The angle is read only in
 * the layer, so a frame turns the arrow and recomposes nothing. Still when [calm] (D-11), and no frames run.
 */
@Composable
private fun Spinner(calm: Boolean) {
    val spun = remember { mutableLongStateOf(0L) }
    LaunchedEffect(calm) {
        spun.longValue = 0L
        if (calm) return@LaunchedEffect
        val start = withFrameMillis { it }
        while (true) withFrameMillis { spun.longValue = it - start }
    }
    Icon(painterResource(R.drawable.ic_st_rotate), null,
        Modifier.size(13.dp).graphicsLayer { rotationZ = turnAngle(spun.longValue, calm) }, tint = colors.onSurfaceVariant)
}

/**
 * The card button (`SettingsDisconnected.html` line 70, `SettingsUnpaired.html` line 64), placed at end 16 and bottom
 * 17: 32 high inside a 1 dp `outlineVariant` border, padding 0 13, radius 10, on the raised colour, 14/20 weight 500 in
 * the ink, with the wash and the focus ring. Its touch area is 48 high around the drawing (UD-7). TalkBack reads it as
 * its own button after the card.
 */
@Composable
private fun BoxScope.CardAction(button: CardButton, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val drawn = BUTTON_HIGH + BUTTON_BORDER * 2
    Box(
        Modifier.align(Alignment.BottomEnd)
            .padding(end = BUTTON_END, bottom = BUTTON_BOTTOM - (BUTTON_TOUCH - drawn) / 2)
            .height(BUTTON_TOUCH)
            .clickable(source, indication = null, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        BasicText(button.label(),
            Modifier.background(colors.surfaceVariant, BUTTON_SHAPE)
                .border(BUTTON_BORDER, colors.outlineVariant, BUTTON_SHAPE)
                .pressedWash(source, BUTTON_SHAPE)
                .settingsFocusRing(source, BUTTON_SHAPE)
                .padding(BUTTON_BORDER)
                .height(BUTTON_HIGH)
                .padding(horizontal = BUTTON_PAD)
                .wrapContentHeight(Alignment.CenterVertically),
            style = BUTTON_TEXT.copy(color = colors.onSurface), maxLines = 1)
    }
}

/**
 * How far the text block keeps from the card's end so it never runs under the button: the button's drawn width (its
 * words measured as [CardAction] draws them, its padding and its border) and line 1's gap of 10. Zero with no button.
 * At the design's size every word fits beside it, so the card looks as drawn.
 */
@Composable
private fun buttonReserve(label: String?): Dp {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    return remember(label, measurer, density) {
        if (label == null) 0.dp
        else with(density) { measurer.measure(label, BUTTON_TEXT, maxLines = 1).size.width.toDp() } +
            BUTTON_PAD * 2 + BUTTON_BORDER * 2 + LINE_GAP
    }
}

/**
 * Holds the bridge's 2 s ping while the screen that calls it is in front (D-15): the host calls it for the Settings home
 * and the Nearby terminal page only. With no service running there is nothing to hold.
 *
 * D-15 names a `DisposableEffect`; this uses `LifecycleStartEffect` on purpose. A `DisposableEffect` lets go only when
 * the page leaves composition, and a page stays composed while its activity sits stopped in the background, so the 2 s
 * ping would run on behind the owner's back. `LifecycleStartEffect` takes the hold on ON_START, lets go on ON_STOP or
 * on dispose, and takes it again on the next start, which is D-15's own rule: when the screen leaves, or the activity
 * stops, the interval goes back to 25 s. A new service (FSB turned off and on) is a new key, so the old hold is closed
 * and the new service is held. The service counts its holders, so two pages composed at once during a change of page
 * keep one fast ping.
 */
@Composable
internal fun WatchRoundTrip() {
    val service = PhoneAccessibilityService.activeState.collectAsState().value ?: return
    LifecycleStartEffect(service) {
        val hold = service.watchRoundTrip()
        onStopOrDispose { hold.close() }
    }
}
