package com.fullselfbrowsing.phone.shell

import android.text.format.DateFormat
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.KillSwitch
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.record.UsageRange
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Instant
import java.time.ZoneId

/** What the Overview asks of the owner. With [None] the phone is bound and well, and no card shows. */
internal enum class OverviewCard { None, Unpaired, Interrupted, Disconnected, Unreachable, Paused, LastTryFailed }

/** The one card for the binding's state. A stop that needs an unlock comes first, then a drop, then the owner's own pause. */
internal fun overviewCard(bound: Boolean, interrupted: Boolean, reconnecting: Boolean, waiting: Boolean,
    unreachable: Boolean, paused: Boolean, pairFailed: Boolean): OverviewCard = when {
    !bound -> OverviewCard.Unpaired
    interrupted -> OverviewCard.Interrupted
    reconnecting && waiting -> OverviewCard.Disconnected
    reconnecting && unreachable -> OverviewCard.Unreachable
    paused -> OverviewCard.Paused
    pairFailed -> OverviewCard.LastTryFailed
    else -> OverviewCard.None
}

/**
 * The Overview tab, the parts of a [OneScreen]: the usage figures and their graph over a range, a card only when the
 * binding needs the owner, and Pair, Pause and Kill. Unpaired there is nothing to pause or kill, so the card says how to
 * pair and the scan is the one button.
 */
@Composable
internal fun Overview(bound: Boolean, paused: Boolean, reconnecting: Boolean, pairFailed: Boolean, unreachable: Boolean,
    agent: String, pairingStatus: String, binding: Pair<Long?, Boolean>?, pairedButOff: Boolean, now: Long,
    scan: () -> Unit, stop: () -> Unit) {
    val context = LocalContext.current
    var rangeName by rememberSaveable { mutableStateOf(OverviewCopy.defaultRange.name) }
    val range = UsageRange.entries.firstOrNull { it.name == rangeName } ?: OverviewCopy.defaultRange
    // A chip is 32 dp high, or as high as its label in a large font, in the 48 it keeps to be touched in. All but 4 of the rest can go.
    val blank = with(LocalDensity.current) { 44.dp - maxOf(32.dp, MaterialTheme.typography.labelLarge.lineHeight.toDp()) }
    Squeeze(Spacing(), Modifier.trim(blank.coerceAtLeast(0.dp)), rows = { chips, width -> wrapped(chips.map { it.maxIntrinsicWidth(Constraints.Infinity) }, width, 6.dp.roundToPx()) }) {
        for ((name, each) in OverviewCopy.ranges) Box { FilterChip(each == range, { rangeName = each.name }, label = { Text(name) }) }
    }
    // The meter reads its prefs and prunes when it installs, so that happens off the main thread.
    val meter = produceState(UsageMeter.current) { value = withContext(Dispatchers.IO) { UsageMeter.install(context) } }.value
    val stored by produceState<Long?>(null, now) {
        value = withContext(Dispatchers.IO) { RecordingStore(File(context.filesDir, RecordingStore.DIRECTORY)).totalBytes() }
    }
    val changes = meter?.version?.collectAsState()?.value
    val totals = remember(meter, changes, range, now) { meter?.totals(range) }
    val limit = phoneSettings().storageMb
    val expiresAt = binding?.first
    val hasSecret = binding?.second == true
    UsageCard(
        tokens = Figure(OverviewCopy.tokensLabel(range), totals?.let { Figures.grouped(it.tokens) }, blank = 93.dp),
        cost = Figure(OverviewCopy.costLabel(range), totals?.let { Figures.cost(it.costUsd) }, blank = 93.dp),
        success = Figure(OverviewCopy.SUCCESS_RATE, totals?.let { Figures.rate(it.ok, it.requests) }, blank = 67.dp),
        bindingLeft = Figure(OverviewCopy.BINDING, binding?.let { OverviewCopy.bindingValue(expiresAt, hasSecret, now) },
            OverviewCopy.bindingCaption(expiresAt, hasSecret, now, ZoneId.systemDefault()), blank = 48.dp),
        replay = Figure(OverviewCopy.SESSION_REPLAY, stored?.let { OverviewCopy.storage(it) }, OverviewCopy.storageLimit(limit), blank = 75.dp),
    )
    // Before the first pairing there is nothing to draw. After one the graph stays, whatever the binding does.
    val used = remember(meter, changes, now) { meter?.totals(UsageRange.Month)?.let { it.requests > 0 || it.tokens > 0 } }
    if (bound || pairedButOff || used == true) {
        val today = remember(now) { Instant.ofEpochMilli(now).atZone(ZoneId.systemDefault()).toLocalDate() }
        val series = remember(meter, changes, range, now) { meter?.series(range) }
        UsageGraphCard(series, range, today, DateFormat.is24HourFormat(context))
    }
    Text(if (meter == null || totals == null) OverviewCopy.APPROXIMATE else OverviewCopy.footnote(totals.models, meter.pricing),
        fontSize = 12.sp, lineHeight = 16.sp, color = colors.onSurfaceVariant)
    val waiting by HandsetState.waiting.collectAsState()
    // A protected session was interrupted and the phone locked (quick task 261216-j18): only Resume agent.
    val interrupted by HandsetState.interrupted.collectAsState()
    val card = overviewCard(bound, interrupted, reconnecting, waiting, unreachable, paused, pairFailed)
    StateCard(card, agent, pairedButOff, pairingStatus, pairFailed, scan)
    if (card == OverviewCard.Unpaired) Primary(ConsentCopy.SCAN, onClick = scan)
    else Controls(canPause = !paused && !interrupted, scan, stop)
}

/** Why the agent is not acting, with the one thing to do about it. */
@Composable
private fun StateCard(card: OverviewCard, agent: String, pairedButOff: Boolean, pairingStatus: String, pairFailed: Boolean,
    scan: () -> Unit) {
    // Resume agent hands the phone back to the agent, so FSB's app, which the agent may not use, goes to the back.
    val activity = LocalActivity.current
    if (card == OverviewCard.None) return
    StatePanel {
        if (card != OverviewCard.Unpaired && card != OverviewCard.LastTryFailed) Text(agent, fontSize = 22.sp, lineHeight = 26.sp)
        when (card) {
            OverviewCard.Interrupted -> {
                Text(OverviewCopy.INTERRUPTED)
                Primary(OverviewCopy.RESUME) {
                    PhoneAccessibilityService.active?.protectedSession?.resume()
                    activity?.moveTaskToBack(true)
                }
            }
            // With Reconnect automatically off, nothing retries after a drop: this dials the stored binding once.
            OverviewCard.Disconnected -> {
                Text(OverviewCopy.DISCONNECTED)
                Primary(OverviewCopy.RECONNECT) { PhoneAccessibilityService.active?.reconnectNow() }
            }
            OverviewCard.Unreachable, OverviewCard.LastTryFailed -> {
                Text(ConsentCopy.pairFailed)
                Primary(ConsentCopy.SCAN_FRESH, onClick = scan)
            }
            OverviewCard.Paused -> {
                Text(OverviewCopy.PAUSED)
                Primary(OverviewCopy.RESUME) {
                    PhoneAccessibilityService.active?.pauseLatch?.clearFromResumeControl()
                    activity?.moveTaskToBack(true)
                }
            }
            else -> {
                Text(if (pairedButOff) OverviewCopy.PAIRED_BUT_OFF else OverviewCopy.NOT_PAIRED)
                // What came of a pairing started here: sent, expired, waiting for Accessibility, or a failed Wi-Fi try.
                val status = ConsentCopy.pairingStatus(pairingStatus, pairFailed)
                if (status.isNotBlank()) Text(status)
            }
        }
    }
}

/** A [Panel] whose spacing gives way on a short screen. */
@Composable
private fun StatePanel(content: @Composable () -> Unit) {
    Surface(Modifier.fillMaxWidth(), shape = shape, border = BorderStroke(1.dp, colors.outlineVariant), color = colors.surface) {
        Squeeze(Spacing(top = 12.dp..16.dp, gap = 5.dp..8.dp), Modifier.padding(horizontal = 16.dp), content = content)
    }
}

/** Pair a new terminal, Pause, and Kill, side by side, with what Kill does under them. */
@Composable
private fun Controls(canPause: Boolean, scan: () -> Unit, stop: () -> Unit) {
    Squeeze(Spacing(gap = 6.dp..6.dp), rows = { parts, width ->
        val buttons = parts.dropLast(1).map { it.minIntrinsicWidth(Constraints.Infinity) }
        listOf(abreast(buttons, width, 8.dp.roundToPx()), listOf(Place(parts.lastIndex, 0, width)))
    }) {
        val third = Modifier.fillMaxWidth().heightIn(min = 48.dp)
        Secondary(OverviewCopy.PAIR, third.semantics { contentDescription = OverviewCopy.PAIR_SAID }, R.drawable.ic_qr, scan)
        if (canPause) Secondary(OverviewCopy.PAUSE, third) {
            PhoneAccessibilityService.active?.apply {
                gestureSink.cancelInFlight()
                pauseLatch.trip()
            }
        }
        Button(stop, third, shape = shape, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Color(KillSwitch.RED), contentColor = Color.White)) {
            Text(OverviewCopy.KILL)
        }
        Text(OverviewCopy.KILL_CAPTION, fontSize = 12.sp, lineHeight = 16.sp, color = colors.onSurfaceVariant)
    }
}

/** One figure on the usage card. A null [value] is still loading, and shows as a bar [blank] wide at the normal text size. */
private class Figure(val label: String, val value: String?, val caption: String = "", val blank: Dp)

private val figureLabel @Composable get() = LocalTextStyle.current.copy(fontSize = 12.sp)
private val figureValue @Composable get() =
    LocalTextStyle.current.copy(fontSize = 24.sp, lineHeight = 28.5.sp, fontWeight = FontWeight.Bold)

/** How much larger the phone's text size makes a figure, which is less than it makes the small words. */
private val figureScale @Composable get() = with(LocalDensity.current) { 24.sp.toDp() / 24.dp }

/** How wide the words of each figure on the usage card are. */
internal data class FigureWidths(val tokens: Int, val cost: Int, val success: Int, val binding: Int, val replay: Int)

/**
 * Where the usage card's figures go in [width], in the order of [FigureWidths]: tokens and cost over the other three, in
 * columns that share one left edge and are at least [gap] apart. The card's side edges narrow from [edge] to [narrow]
 * where that keeps three columns. Where the words are still too long, the figures go two to a row, [between] apart.
 */
internal fun figureRows(asks: FigureWidths, width: Int, narrow: Int, edge: Int, gap: Int, between: Int): List<List<Place>> {
    val third = maxOf(asks.cost, asks.replay)
    val needed = maxOf(asks.success + asks.binding + third + 2 * gap, asks.tokens + third + gap)
    if (needed > width - 2 * narrow) {
        val half = (width - 2 * edge - between) / 2
        val second = edge + half + between
        return listOf(listOf(Place(0, edge, half), Place(1, second, half)), listOf(Place(2, edge, half), Place(3, second, half)),
            listOf(Place(4, edge, width - 2 * edge)))
    }
    val first = ((width - needed) / 2).coerceAtMost(edge)
    val apart = (width - 2 * first - asks.success - asks.binding - third) / 2
    val second = first + asks.success + apart
    val last = second + asks.binding + apart
    return listOf(listOf(Place(0, first, last - first), Place(1, last, third)),
        listOf(Place(2, first, second - first), Place(3, second, last - second), Place(4, last, third)))
}

/**
 * The usage card, FSB's analytics hero: a 135 degree gradient in light (flat brand orange in dark) with white ink. The
 * tokens and the cost of the range sit over the success rate, the binding's time left and what the recordings take, in
 * three columns that share one left edge. Where the words are too long for three, as with a large font or a longer
 * language, the figures go two to a row and shrink to fit, because a figure must never be cut short (review WR-07).
 */
@Composable
private fun UsageCard(tokens: Figure, cost: Figure, success: Figure, bindingLeft: Figure, replay: Figure) {
    // The in-app theme can differ from the system's, so dark is read from the theme's background.
    val dark = colors.background.luminance() < .5f
    val brush = remember { cssAngleBrush(135f, listOf(FsbTokens.color(FsbTokens.productAccent), FsbTokens.color(FsbTokens.productTint))) }
    val card = RoundedCornerShape(FsbTokens.radiusLg.dp)
    val loading = tokens.value == null
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val label = figureLabel
    val value = figureValue
    val scale = figureScale
    fun width(text: String, style: TextStyle): Int =
        if (text.isEmpty()) 0 else measurer.measure(text, style, softWrap = false, maxLines = 1).size.width
    fun width(f: Figure): Int = with(density) {
        maxOf(width(f.label.uppercase(Words.locale), label), f.value?.let { width(it, value) } ?: (f.blank * scale).roundToPx(), width(f.caption, label)) + 1.dp.roundToPx()
    }
    val asks = FigureWidths(width(tokens), width(cost), width(success), width(bindingLeft), width(replay))
    CompositionLocalProvider(LocalContentColor provides Color.White) {
        Squeeze(Spacing(top = 14.dp..20.dp, gap = 10.dp..16.dp),
            Modifier.fillMaxWidth().clip(card).then(if (dark) Modifier.background(orange) else Modifier.background(brush)).sheen(loading, .24f)
                .then(if (loading) Modifier.semantics { contentDescription = OverviewCopy.LOADING } else Modifier),
            rows = { _, width -> figureRows(asks, width, narrow = 14.dp.roundToPx(), edge = 20.dp.roundToPx(), gap = 8.dp.roundToPx(), between = 12.dp.roundToPx()) }) {
            for (figure in listOf(tokens, cost, success, bindingLeft, replay)) FigureCell(figure)
        }
    }
}

/** The smallest a figure shrinks to. Only one too long even at this size is cut short. */
private val figureMinSize = 10.sp

@Composable
private fun FigureCell(figure: Figure) {
    // A label is 12 sp on a line twice that, and gives up some of it where the page is short.
    val words = with(LocalDensity.current) { 12.sp.toDp() }
    val air = words * (7f / 12f)
    // The figure's own line, which it keeps when it shrinks, so the captions of a row stay level.
    val line = 28.5.dp * figureScale
    Squeeze(Spacing(gap = 2.dp..2.dp), Modifier.semantics(mergeDescendants = true) {}) {
        Text(figure.label.uppercase(Words.locale), Modifier.trim(air).alpha(.9f), style = figureLabel)
        if (figure.value == null) Blank(figure.blank * figureScale, 18.dp, line)
        else Box(Modifier.heightIn(min = line), contentAlignment = Alignment.CenterStart) {
            Text(figure.value, style = figureValue.copy(lineHeight = (28.5f / 24f).em), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
                autoSize = TextAutoSize.StepBased(minFontSize = figureMinSize, maxFontSize = 24.sp))
        }
        if (figure.caption.isNotEmpty()) {
            if (figure.value == null) Blank(60.dp, 9.dp, words * 2, Modifier.trim(air)) else Text(figure.caption, Modifier.trim(air).alpha(.9f), style = figureLabel)
        }
    }
}

/** A bar where a figure will be. */
@Composable
private fun Blank(width: Dp, height: Dp, line: Dp, modifier: Modifier = Modifier) {
    Box(modifier.height(line), contentAlignment = Alignment.CenterStart) {
        Box(Modifier.size(width, height).background(Color.White.copy(alpha = .32f), RoundedCornerShape(5.dp)))
    }
}
