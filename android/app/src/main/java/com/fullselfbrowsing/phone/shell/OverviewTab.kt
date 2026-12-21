package com.fullselfbrowsing.phone.shell

import android.text.format.DateFormat
import androidx.activity.compose.LocalActivity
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
 * The Overview tab: the usage figures and their graph over a range, a card only when the binding needs the owner, and
 * Pair, Pause and Kill. Unpaired there is nothing to pause or kill, so the card says how to pair and the scan is the
 * one button.
 */
@Composable
internal fun Overview(bound: Boolean, paused: Boolean, reconnecting: Boolean, pairFailed: Boolean, unreachable: Boolean,
    agent: String, pairingStatus: String, binding: Pair<Long?, Boolean>?, pairedButOff: Boolean, now: Long,
    scan: () -> Unit, stop: () -> Unit) {
    val context = LocalContext.current
    var rangeName by rememberSaveable { mutableStateOf(OverviewCopy.defaultRange.name) }
    val range = UsageRange.entries.firstOrNull { it.name == rangeName } ?: OverviewCopy.defaultRange
    Choice(OverviewCopy.ranges.map { it.first }, OverviewCopy.ranges.first { it.second == range }.first) { label ->
        OverviewCopy.ranges.firstOrNull { it.first == label }?.let { rangeName = it.second.name }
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
        tokens = Figure(OverviewCopy.tokensLabel(range), totals?.let { UsageMeter.formatTokens(it.tokens) }, blank = 93.dp),
        cost = Figure(OverviewCopy.costLabel(range), totals?.let { UsageMeter.formatCost(it.costUsd) }, blank = 93.dp),
        success = Figure(OverviewCopy.SUCCESS_RATE, totals?.let { UsageMeter.formatRate(it.ok, it.requests) }, blank = 67.dp),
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
    Panel {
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

/** Pair a new terminal, Pause, and Kill, side by side, with what Kill does under them. */
@Composable
private fun Controls(canPause: Boolean, scan: () -> Unit, stop: () -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val third = Modifier.weight(1f).fillMaxHeight().heightIn(min = 48.dp)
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
        }
        Text(OverviewCopy.KILL_CAPTION, fontSize = 12.sp, lineHeight = 16.sp, color = colors.onSurfaceVariant)
    }
}

/** One figure on the usage card. A null [value] is still loading, and shows as a bar [blank] wide. */
private class Figure(val label: String, val value: String?, val caption: String = "", val blank: Dp)

private val figureLabel @Composable get() = LocalTextStyle.current.copy(fontSize = 12.sp)
private val figureValue @Composable get() =
    LocalTextStyle.current.copy(fontSize = 24.sp, lineHeight = 28.5.sp, fontWeight = FontWeight.Bold)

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
    BoxWithConstraints(Modifier.fillMaxWidth().clip(card).then(if (dark) Modifier.background(orange) else Modifier.background(brush))
        .sheen(loading, .24f).padding(20.dp).then(if (loading) Modifier.semantics { contentDescription = OverviewCopy.LOADING } else Modifier)) {
        val measurer = rememberTextMeasurer()
        val density = LocalDensity.current
        val label = figureLabel
        val value = figureValue
        fun width(text: String, style: TextStyle): Dp =
            if (text.isEmpty()) 0.dp else with(density) { measurer.measure(text, style, softWrap = false, maxLines = 1).size.width.toDp() } + 1.dp
        fun width(f: Figure): Dp = maxOf(width(f.label.uppercase(Dates.locale), label), f.value?.let { width(it, value) } ?: f.blank, width(f.caption, label))
        val first = width(success)
        val second = width(bindingLeft)
        val third = maxOf(width(cost), width(replay))
        val gap = (maxWidth - first - second - third) / 2
        val three = gap >= 8.dp && width(tokens) + 8.dp <= first + gap + second + gap
        CompositionLocalProvider(LocalContentColor provides Color.White) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                if (three) {
                    Row { FigureCell(tokens, Modifier.width(first + gap + second + gap)); FigureCell(cost, Modifier.width(third)) }
                    Row {
                        FigureCell(success, Modifier.width(first + gap))
                        FigureCell(bindingLeft, Modifier.width(second + gap))
                        FigureCell(replay, Modifier.width(third))
                    }
                } else for (row in listOf(listOf(tokens, cost), listOf(success, bindingLeft), listOf(replay))) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        row.forEach { FigureCell(it, Modifier.weight(1f), shrink = true) }
                    }
                }
            }
        }
    }
}

/** The smallest a figure shrinks to. Only one too long even at this size is cut short. */
private val figureMinSize = 10.sp

@Composable
private fun FigureCell(figure: Figure, modifier: Modifier, shrink: Boolean = false) {
    Column(modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(figure.label.uppercase(Dates.locale), Modifier.alpha(.9f), style = figureLabel)
        if (figure.value == null) Blank(figure.blank, 18.dp, 28.5.dp)
        else if (shrink) Text(figure.value, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
            autoSize = TextAutoSize.StepBased(minFontSize = figureMinSize, maxFontSize = 24.sp))
        else Text(figure.value, style = figureValue, maxLines = 1, softWrap = false)
        if (figure.caption.isNotEmpty()) {
            if (figure.value == null) Blank(60.dp, 9.dp, 24.dp) else Text(figure.caption, Modifier.alpha(.9f), style = figureLabel)
        }
    }
}

/** A bar where a figure will be. */
@Composable
private fun Blank(width: Dp, height: Dp, line: Dp) {
    Box(Modifier.height(line), contentAlignment = Alignment.CenterStart) {
        Box(Modifier.size(width, height).background(Color.White.copy(alpha = .32f), RoundedCornerShape(5.dp)))
    }
}
