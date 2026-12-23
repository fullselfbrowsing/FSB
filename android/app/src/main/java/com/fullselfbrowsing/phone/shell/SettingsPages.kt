package com.fullselfbrowsing.phone.shell

import android.app.LocaleManager
import android.content.Context
import android.content.res.Resources
import android.os.Build
import android.widget.Toast
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.BasicText
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorProducer
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.ColorTransition
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.FloatTransition
import com.fullselfbrowsing.phone.indicator.PillPosition
import java.time.ZoneId
import java.util.Locale

/*
 * Three Settings pages: Nearby terminal (D-17, D-38; `SettingsTerminal.html`, `SettingsTerminalLost.html` and
 * `SettingsUnpairOff.html`), Appearance (D-18, `SettingsAppearance.html`) and Language (D-19, `SettingsLanguage.html`).
 * Each choice saves when it is tapped (D-28): a switch or a picture through `settingsWrite` and `SettingsWrites`, a
 * language through `Languages.choose` on the main thread. Each page reads the stores back through their listeners
 * ([phoneSettings], [appearance], `Languages.choices`), so a write by the agent's `settings` tool shows at once.
 */

/** A row of the Nearby terminal page's facts card, in the design's order. [Reconnect] is the disconnected form's action. */
internal enum class Fact { RoundTrip, Address, PairedOver, ThisPhone, BindingExpires, Reconnect }

/**
 * The facts card's rows for the binding's [state] (D-17, D-38):
 * - Bound and Reconnecting: Round trip, Address, Paired over, This phone and Binding expires (`SettingsTerminal.html`);
 * - Disconnected: Round trip dropped, and the accent Reconnect row after Binding expires (`SettingsTerminalLost.html`);
 * - FSB off: Round trip dropped and no Reconnect, since Accessibility, not this page, turns FSB on (`SettingsUnpairOff.html`);
 * - Not paired: nothing, and the page closes itself.
 */
internal fun terminalFacts(state: CardState): List<Fact> = when (state) {
    CardState.Bound, CardState.Reconnecting ->
        listOf(Fact.RoundTrip, Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires)
    CardState.Disconnected -> listOf(Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires, Fact.Reconnect)
    CardState.FsbOff -> listOf(Fact.Address, Fact.PairedOver, Fact.ThisPhone, Fact.BindingExpires)
    CardState.NotPaired -> emptyList()
}

/**
 * Whether Nearby terminal closes itself: once no binding is left, and never before the panel has read the binding
 * ([bindingRead]). Until that read lands, a stored binding with FSB off maps to Not paired for a frame or two, as when
 * the activity is made again with the page open, and the page would close under the owner (review WR-02).
 */
internal fun terminalCloses(state: CardState, bindingRead: Boolean): Boolean = state == CardState.NotPaired && bindingRead

/**
 * A fact's value (`SettingsTerminal.html` line 55): `font-size: 15px; line-height: 21px; font-weight: 400;
 * letter-spacing: 0.1px`, muted. Round trip, Paired over and Binding expires.
 */
private val FACT_TEXT = settingsText(15.sp, 21.sp, spacing = .1.sp)

/**
 * An address or a name among the facts (`SettingsTerminal.html` line 63): `font-size: 14px; line-height: 21px;
 * letter-spacing: -0.22px` in the mono, muted. Address and This phone.
 */
private val FACT_MONO = settingsText(14.sp, 21.sp, spacing = (-.22).sp, family = mono)

/** The gap between the pulse and the ms (`gap: 6px`, `SettingsTerminal.html` line 55). */
private val PULSE_GAP = 6.dp

/** The pulse beside the ms: 16 x 16 (`SettingsTerminal.html` line 56), a step larger than the home card's 15. */
private val PULSE = 16.dp

/**
 * Nearby terminal (D-17, D-38), in the design's order:
 * 1. the facts card, divided 16 to 16, with the rows [terminalFacts] gives the [state]. Round trip is the live
 *    [HandsetState.roundTrip], read as the home card reads it ([cardRight]): the pulse and the ms in tabular figures,
 *    nothing before the first answer (UD-2), and "No answer yet" while the phone reconnects. The address and this
 *    phone's name are in the mono and kept left to right. Until the host has read the binding's record ([deviceId] is
 *    null) the record's three facts are left empty, so no wrong address or name shows for a moment;
 * 2. Reconnect automatically and its note;
 * 3. Unpair this agent, offered once the record is read with a secret in it, behind the design's confirm. The confirm's
 *    body is the case's own ([SettingsCopy.unpairBody]: FSB on or off in Accessibility, [bound] or not).
 *
 * The host passes [dial], [deviceId], [binding] (its expiry and whether a secret exists) and [now], the panel's one
 * clock; the page reads nothing of the stored binding itself, and no secret. The host holds the 2 s ping while this
 * page shows (`WatchRoundTrip`, D-15), and [unpaired] is where it goes after an Unpair. A binding forgotten from the
 * terminal's side while the page is open turns the state to Not paired, and the page closes itself; [binding] still
 * null, the panel's read not landed, is not that ([terminalCloses]).
 */
@Composable
internal fun TerminalPage(
    status: String,
    scroll: ScrollState,
    back: () -> Unit,
    state: CardState,
    dial: String?,
    deviceId: String?,
    binding: Pair<Long?, Boolean>?,
    now: Long,
    serviceOn: Boolean,
    bound: Boolean,
    unpaired: () -> Unit,
) {
    val context = LocalContext.current
    // Writes and the toast hold the application's context, so nothing of the page is held after it goes.
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val reconnect = phoneSettings().reconnect
    val roundTrip by HandsetState.roundTrip.collectAsState()
    val facts = terminalFacts(state)
    // The record is read once the host has its device id, which every pairing stores.
    val read = deviceId != null
    val unpairable = binding?.second == true && deviceId != null
    var asking by rememberSaveable { mutableStateOf(false) }
    // Not before the panel's read of the binding lands: until then FSB off reads as Not paired (review WR-02).
    val closes = terminalCloses(state, binding != null)
    LaunchedEffect(closes) { if (closes) back() }

    SettingsPage(status, SettingsCopy.NEARBY_TERMINAL, back, scroll) {
        if (facts.isNotEmpty()) SettingsSection {
            SettingsCard {
                facts.forEachIndexed { i, fact ->
                    if (i > 0) CardDivider()
                    when (fact) {
                        Fact.RoundTrip -> FactsRow(SettingsCopy.ROUND_TRIP) { RoundTrip(state, roundTrip) }
                        Fact.Address -> FactsRow(SettingsCopy.ADDRESS) {
                            FactValue(if (read) leftToRight(SettingsCopy.address(dial)) else "", FACT_MONO)
                        }
                        Fact.PairedOver -> FactsRow(SettingsCopy.PAIRED_OVER) {
                            FactValue(if (read) SettingsCopy.transport(dial) else "", FACT_TEXT)
                        }
                        Fact.ThisPhone -> FactsRow(SettingsCopy.THIS_PHONE) {
                            FactValue(if (read) leftToRight(SettingsCopy.terminalName(deviceId)) else "", FACT_MONO)
                        }
                        Fact.BindingExpires -> FactsRow(SettingsCopy.BINDING_EXPIRES) {
                            FactValue(SettingsCopy.bindingExpires(binding?.first, true, now, ZoneId.systemDefault()), FACT_TEXT)
                        }
                        // Overview's Reconnect: dials the stored binding once and never pairs.
                        Fact.Reconnect -> AccentRow(OverviewCopy.RECONNECT) { PhoneAccessibilityService.active?.reconnectNow() }
                    }
                }
            }
        }
        SettingsSection {
            SettingsCard {
                SwitchRow(SettingsCopy.RECONNECT, reconnect) { on ->
                    scope.settingsWrite { SettingsWrites.phone(app) { it.copy(reconnect = on) } }
                }
            }
            CardNote(SettingsCopy.RECONNECT_HINT)
        }
        if (unpairable) SettingsSection {
            SettingsCard {
                DangerRow(SettingsCopy.UNPAIR) { asking = true }
            }
        }
    }

    // Offered once the record is read, so the confirm always names the terminal's forget command.
    if (asking && unpairable) {
        ConfirmPanel(SettingsCopy.UNPAIR_TITLE, SettingsCopy.unpairBody(SettingsCopy.terminalName(deviceId), serviceOn, bound),
            SettingsCopy.UNPAIR_CONFIRM, cancel = { asking = false }) {
            asking = false
            // On the main thread, as before. The panel then follows HandsetState.unpairs; after the Phase 12 merge
            // that lands on Overview (Phase 12 D-02).
            SettingsActions.unpair(context)
            Toast.makeText(app, SettingsCopy.UNPAIRED, Toast.LENGTH_SHORT).show()
            unpaired()
        }
    }
}

/**
 * The Round trip value (`SettingsTerminal.html` lines 55-58): the 16 x 16 `ic_st_pulse`, muted, a gap of 6, then the ms
 * in tabular figures, as the home card's right side. Nothing before the first answer (UD-2). While reconnecting it is
 * the card's "No answer yet", on its own: the pulse goes with a measured ms. The pulse does not mirror, and the ms is
 * not a live region, so a new answer every 2 s is not announced.
 */
@Composable
private fun RoundTrip(state: CardState, roundTrip: Long?) {
    val words = cardRight(state, roundTrip) ?: return
    val muted = colors.onSurfaceVariant
    if (state == CardState.Reconnecting) {
        Text(words, style = FACT_TEXT.copy(color = muted))
        return
    }
    Row(horizontalArrangement = Arrangement.spacedBy(PULSE_GAP), verticalAlignment = Alignment.CenterVertically) {
        Icon(painterResource(R.drawable.ic_st_pulse), null, Modifier.size(PULSE), tint = muted)
        Text(words, style = FACT_TEXT.copy(color = muted, fontFeatureSettings = "tnum"))
    }
}

/** A fact's value at the end of its row, muted, in [style]. */
@Composable
private fun FactValue(text: String, style: TextStyle) {
    Text(text, style = style.copy(color = colors.onSurfaceVariant))
}

/**
 * Appearance (D-18, `SettingsAppearance.html`), in the design's order: Theme, the segmented control; Pill position, the
 * two pictures and their note; then a card with Animated action highlights and Tap ripples. Each choice saves when it is
 * tapped through [SettingsWrites.look], which reads the store fresh under its lock, so a pill dragged during a run is
 * not put back by an older copy (T-13-29). The theme applies at once: [FsbProductTheme] follows [appearance].
 */
@Composable
internal fun AppearancePage(status: String, scroll: ScrollState, back: () -> Unit) {
    val context = LocalContext.current
    // Writes hold the application's context, so nothing of the page is held while one runs.
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val look = appearance()

    SettingsPage(status, SettingsCopy.APPEARANCE, back, scroll) {
        SettingsSection {
            GroupHeading(SettingsCopy.THEME)
            ThemeSegments(look.theme) { theme ->
                scope.settingsWrite { SettingsWrites.look(app) { it.copy(theme = theme) } }
            }
        }
        SettingsSection {
            GroupHeading(SettingsCopy.PILL)
            PillPictures(PillPosition.of(look.pillPosition)) { position ->
                scope.settingsWrite { SettingsWrites.look(app) { it.copy(pillPosition = position.key) } }
            }
            CardNote(SettingsCopy.PILL_HINT)
        }
        SettingsSection {
            SettingsCard {
                SwitchRow(SettingsCopy.HIGHLIGHTS, look.highlights) { on ->
                    scope.settingsWrite { SettingsWrites.look(app) { it.copy(highlights = on) } }
                }
                CardDivider()
                SwitchRow(SettingsCopy.RIPPLES, look.ripples) { on ->
                    scope.settingsWrite { SettingsWrites.look(app) { it.copy(ripples = on) } }
                }
            }
        }
    }
}

/** The themes as they are stored, and as [FsbProductTheme] and the agent's `settings` tool read them: System at the start. */
internal val THEMES = listOf("System", "Dark", "Light")

/** The third a stored [theme] lights. Anything but Dark or Light is the phone's own, as [FsbProductTheme] reads it. */
internal fun themeIndex(theme: String): Int = THEMES.indexOf(theme).coerceAtLeast(0)

/** The theme card's padding around the control: `padding: 8px 12px` (`SettingsAppearance.html` line 53). */
private val SEGMENT_PAD_H = 12.dp
private val SEGMENT_PAD_V = 8.dp

/** The track: `height: 40px; border: 1px solid; border-radius: 10px` (line 54). The thumb has the same corner (line 55). */
private val SEGMENT_TRACK = 40.dp
private val SEGMENT_RADIUS = 10.dp

/** The track's and the thumb's border. */
private val SEGMENT_BORDER = 1.dp

/** The three choices' touch area: 50 high, 5 beyond the track above and below (`inset: -5px -1px`, line 56; UI-SPEC). */
private val SEGMENT_TOUCH = 50.dp

/** A segment's and a pill choice's words: `font-size: 14px; line-height: 20px; font-weight: 500; letter-spacing: 0.1px`. */
private val CHOICE_TEXT = settingsText(14.sp, 20.sp, FontWeight.Medium, .1.sp, align = TextAlign.Center)

/**
 * The theme control (`SettingsAppearance.html` lines 52-62; D-18), in a card with padding 8 and 12:
 * - **The track** is 40 high, with a 1 dp `outlineVariant` border, radius 10, and no fill.
 * - **The thumb** is a third of the track, its border included (`calc((100% + 2px) / 3)` from -1 to +1), radius 10, with
 *   a 1 dp `segmentThumbBorder` on `secondaryContainer`. It slides to the [selected] third over
 *   [SettingsMotion.THEME_THUMB], at once when calm. System is at the start, so on the right in right to left.
 * - **The labels** are [ShellCopy.theme]'s, coloured as `.one` colours them.
 * - **The choices** are three radio buttons in a group, each a third of a 50-high touch area, with no wash (`.one` has
 *   none) and the focus ring for a keyboard. [choose] gets the stored key.
 */
@Composable
internal fun ThemeSegments(selected: String, choose: (String) -> Unit) {
    val calm = rememberCalm()
    val at = themeIndex(selected)
    val clock = remember { mutableLongStateOf(0L) }
    val thumb = remember { FloatTransition(at.toFloat()) }
    LaunchedEffect(at, calm) {
        val now = withFrameMillis { it }
        SettingsMotion.THEME_THUMB.drive(thumb, at.toFloat(), now, calm)
        clock.longValue = now
        while (thumb.running(clock.longValue)) withFrameMillis { clock.longValue = it }
    }
    val track = colors.outlineVariant
    val fill = colors.secondaryContainer
    val edge = settingsPalette().segmentThumbBorder
    SettingsCard {
        Row(
            Modifier.fillMaxWidth()
                // The touch area reaches 5 into the card's padding of 8, above and below the track.
                .padding(horizontal = SEGMENT_PAD_H, vertical = SEGMENT_PAD_V - (SEGMENT_TOUCH - SEGMENT_TRACK) / 2)
                .height(SEGMENT_TOUCH)
                .drawBehind {
                    val b = SEGMENT_BORDER.toPx()
                    val r = SEGMENT_RADIUS.toPx()
                    val top = (SEGMENT_TOUCH - SEGMENT_TRACK).toPx() / 2f
                    val high = SEGMENT_TRACK.toPx()
                    val third = size.width / THEMES.size
                    drawRoundRect(track, Offset(b / 2f, top + b / 2f), Size(size.width - b, high - b), CornerRadius(r - b / 2f),
                        style = Stroke(b))
                    // Read only here, so a slide redraws the track and recomposes nothing.
                    val moved = third * thumb.value(clock.longValue)
                    val x = if (layoutDirection == LayoutDirection.Rtl) size.width - third - moved else moved
                    drawRoundRect(fill, Offset(x, top), Size(third, high), CornerRadius(r))
                    drawRoundRect(edge, Offset(x + b / 2f, top + b / 2f), Size(third - b, high - b), CornerRadius(r - b / 2f),
                        style = Stroke(b))
                }
                .selectableGroup(),
        ) {
            THEMES.forEachIndexed { i, theme ->
                Segment(ShellCopy.theme(theme), i == at, calm, Modifier.weight(1f).fillMaxHeight()) { choose(theme) }
            }
        }
    }
}

/** One third of the theme control: its label centred, a radio button with no wash, and the focus ring for a keyboard. */
@Composable
private fun Segment(label: String, on: Boolean, calm: Boolean, modifier: Modifier, choose: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    Box(
        modifier.settingsFocusRing(source).selectable(on, source, indication = null, role = Role.RadioButton, onClick = choose),
        contentAlignment = Alignment.Center,
    ) {
        BasicText(label, style = CHOICE_TEXT, color = labelInk(on, calm))
    }
}

/**
 * A segment's or a pill choice's colour (`.one`, `SettingsAppearance.html` lines 18-19): muted, or
 * `onSecondaryContainer` when [on], over [SettingsMotion.LABEL], at once when [calm]. It is read only while the words
 * are drawn, so the fade redraws them and recomposes nothing.
 */
@Composable
private fun labelInk(on: Boolean, calm: Boolean): ColorProducer {
    val target = (if (on) colors.onSecondaryContainer else colors.onSurfaceVariant).toArgb()
    val clock = remember { mutableLongStateOf(0L) }
    val ink = remember { ColorTransition(target) }
    LaunchedEffect(target, calm) {
        val now = withFrameMillis { it }
        SettingsMotion.LABEL.drive(ink, target, now, calm)
        clock.longValue = now
        while (ink.running(clock.longValue)) withFrameMillis { clock.longValue = it }
    }
    return remember(ink, clock) { ColorProducer { Color(ink.value(clock.longValue)) } }
}

/**
 * Pill position (`SettingsAppearance.html` lines 67-82; D-18): a card holding a centred row, gap 28, padding 16 at the
 * top and sides and 10 at the foot, a radio group TalkBack names "Pill position". Each choice is a [PillChoice]. It
 * replaces the old tab's single phone. [choose] gets the edge tapped.
 */
@Composable
internal fun PillPictures(selected: PillPosition, choose: (PillPosition) -> Unit) {
    val calm = rememberCalm()
    val name = SettingsCopy.PILL
    SettingsCard {
        Row(
            Modifier.fillMaxWidth()
                .selectableGroup()
                .semantics { contentDescription = name }
                .padding(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(28.dp, Alignment.CenterHorizontally),
        ) {
            PillPosition.entries.forEach { position ->
                PillChoice(position, position == selected, calm) { choose(position) }
            }
        }
    }
}

/**
 * One edge (`SettingsAppearance.html` line 69): a column, gap 8, padding 0, 8 and 4, holding the [PillPicture] and then
 * "Top" or "Bottom", coloured as the theme's labels. A radio button TalkBack names by its word, with no wash (`.one`)
 * and the focus ring for a keyboard. The picture lights over [SettingsMotion.PICTURE], at once when [calm].
 */
@Composable
private fun PillChoice(position: PillPosition, on: Boolean, calm: Boolean, choose: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val target = if (on) 1f else 0f
    val clock = remember { mutableLongStateOf(0L) }
    val lit = remember { FloatTransition(target) }
    LaunchedEffect(target, calm) {
        val now = withFrameMillis { it }
        SettingsMotion.PICTURE.drive(lit, target, now, calm)
        clock.longValue = now
        while (lit.running(clock.longValue)) withFrameMillis { clock.longValue = it }
    }
    Column(
        Modifier.settingsFocusRing(source)
            .selectable(on, source, indication = null, role = Role.RadioButton, onClick = choose)
            .padding(start = 8.dp, end = 8.dp, bottom = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        PillPicture(position) { lit.value(clock.longValue) }
        BasicText(SettingsCopy.edge(position), style = CHOICE_TEXT, color = labelInk(on, calm))
    }
}

/** A pill picture's border: `border: 1.5px solid` (`.ph`, `SettingsAppearance.html` line 22). */
private val PICTURE_BORDER = 1.5.dp

/** A pill picture's corner: `border-radius: 15px` (`.ph`, line 22). */
private val PICTURE_RADIUS = 15.dp

/**
 * A phone with the pill at [position]'s edge (`.ph` and its `svg`, `SettingsAppearance.html` lines 22-26, 71 and 77):
 * 88 x 112, radius 15, `pictureFill` inside a 1.5 border that goes from `pictureBorder` to `pictureSelected` as it is
 * [lit]. Inside the border, an 85 x 109 drawing in the design's own units: the camera dot and the home bar in
 * `pictureMarks`, then the pill, a group at (14.5, 15) for Top or (14.5, 74) for Bottom whose opacity goes from .38 to 1
 * as it is lit. [lit] is read only while drawing. TalkBack skips the picture: its choice's word names it.
 */
@Composable
private fun PillPicture(position: PillPosition, lit: () -> Float) {
    val palette = settingsPalette()
    val off = palette.pictureBorder.toArgb()
    val chosen = palette.pictureSelected.toArgb()
    Box(
        Modifier.size(88.dp, 112.dp)
            .clearAndSetSemantics {}
            .drawBehind {
                val b = PICTURE_BORDER.toPx()
                val r = PICTURE_RADIUS.toPx()
                // The fill runs under the border, as CSS paints a background.
                drawRoundRect(palette.pictureFill, cornerRadius = CornerRadius(r))
                drawRoundRect(Color(CssMotion.mix(off, chosen, lit())), Offset(b / 2f, b / 2f), Size(size.width - b, size.height - b),
                    CornerRadius(r - b / 2f), style = Stroke(b))
            }
            .padding(PICTURE_BORDER),
    ) {
        Canvas(Modifier.size(85.dp, 109.dp)) {
            // The drawing's own units, one to a dp, as the design's `viewBox="0 0 85 109"`.
            scale(density, Offset.Zero) {
                drawCircle(palette.pictureMarks, 2f, Offset(42.5f, 7f))
                drawRoundRect(palette.pictureMarks, Offset(30.5f, 103f), Size(24f, 2.5f), CornerRadius(1.25f))
                translate(14.5f, if (position.top) 15f else 74f) {
                    // The group's opacity applies to the pill as one, as SVG's `opacity` on a `g` does, so its stroke
                    // does not show through its fill.
                    val group = CssMotion.lerp(SettingsMotion.PICTURE_OFF_ALPHA, 1f, lit())
                    drawContext.canvas.saveLayer(Rect(0f, 0f, 56f, 23f), Paint().apply { alpha = group })
                    drawRoundRect(palette.pillFill, Offset(.5f, .5f), Size(55f, 22f), CornerRadius(10f))
                    drawRoundRect(palette.pictureSelected, Offset(.5f, .5f), Size(55f, 22f), CornerRadius(10f), style = Stroke(1f))
                    drawRoundRect(palette.pillBarLight, Offset(8f, 6f), Size(16f, 2.6f), CornerRadius(1.3f))
                    drawRoundRect(palette.pillBarDark, Offset(8f, 14f), Size(20f, 2f), CornerRadius(1f))
                    drawCircle(palette.pictureSelected, 2.2f, Offset(46f, 7.5f))
                    drawContext.canvas.restore()
                }
            }
        }
    }
}

/**
 * Language (D-19, `SettingsLanguage.html`, 1128 high, so it scrolls): "Same as phone", with the phone's own language as
 * its note (UD-13); then All languages, the 14 of [Languages.all] in its order, divided 16 to 16, each name drawn and
 * read in its own language. The chosen one has the check. The fifteen rows are one radio group, since they are one
 * choice.
 *
 * A tap calls [Languages.choose] on the main thread, straight from the click, and no write follows it, since it makes
 * the screen again (D-28). The host's saveable stack then brings the owner back to this page (Pitfall 5). The choice is
 * read with the two lines the Save bar's draft used, so it is read again after every choice, a choice the system makes
 * no new screen for included.
 */
@Composable
internal fun LanguagePage(status: String, scroll: ScrollState, back: () -> Unit) {
    val context = LocalContext.current
    val choices by Languages.choices.collectAsState()
    val chosen = remember(LocalConfiguration.current, choices) { Languages.chosen(context) }
    // A change of the phone's own language makes the screen again too, so it is read once per configuration.
    val phone = remember(LocalConfiguration.current) { phoneLanguage(context) }

    SettingsPage(status, SettingsCopy.LANGUAGE, back, scroll) {
        Column(Modifier.fillMaxWidth().selectableGroup(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            SettingsSection {
                SettingsCard {
                    RadioRow(SettingsCopy.SAME_AS_PHONE, note = phone.ifEmpty { null }, selected = chosen == Languages.PHONE) {
                        Languages.choose(context, Languages.PHONE)
                    }
                }
            }
            SettingsSection {
                GroupHeading(SettingsCopy.ALL_LANGUAGES)
                SettingsCard {
                    Languages.all.forEachIndexed { i, language ->
                        if (i > 0) CardDivider()
                        // Its own glyphs and shaping, and RadioRow carries the locale into what TalkBack reads.
                        RadioRow(language.name, selected = chosen == language.tag,
                            textStyle = TextStyle(localeList = LocaleList(language.tag))) {
                            Languages.choose(context, language.tag)
                        }
                    }
                }
            }
        }
    }
}

/**
 * The phone's own language under its own name, for "Same as phone"'s note: the system's first language, which from
 * Android 13 the system keeps apart from the app's, and before that the system resources' (13-RESEARCH.md).
 */
private fun phoneLanguage(context: Context): String {
    val locale = (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
        context.getSystemService(LocaleManager::class.java).systemLocales.get(0) else null)
        ?: Resources.getSystem().configuration.locales.get(0)
        ?: Locale.getDefault()
    return phoneLanguageName(locale)
}

/**
 * [locale] under its own name (UD-13): the app's own name for it where the app has words in it, as es-MX is Español,
 * and otherwise the platform's name for it in itself.
 */
internal fun phoneLanguageName(locale: Locale): String {
    val tag = Languages.of(locale.toLanguageTag())
    return if (tag == Languages.PHONE) locale.getDisplayName(locale) else Languages.nameOf(tag)
}
