package com.fullselfbrowsing.phone.shell

import android.animation.ValueAnimator
import androidx.annotation.DrawableRes
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.ColorTransition
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.FloatTransition
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/*
 * The parts every Settings page is drawn from (UI-SPEC "Components", D-05): the page and its two headers, the card, the
 * divider, the group heading and the note under a card, the row kinds of UI-SPEC "Rows", the check, the "On" badge and
 * FSB's own switch. Menus and confirms are in SettingsMenu.kt. Each measure is the design's own
 * (android/design/settings/html), where 1 px is 1 dp and a font size is sp, and each colour is the theme's or
 * [settingsPalette]'s. Material gives behaviour only: Text and Icon with their style and tint set here, and no
 * Material switch, ripple, menu or dialog look (D-09, D-10).
 */

/** A CSS line box: the leading split evenly above and below the letters, and neither end trimmed, as `obText` does. */
private val ST_LINE = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)

/**
 * A text style from the design's CSS: [size] and [line] in sp, [weight], letter [spacing] in sp at the CSS px number
 * (UI-SPEC "Units": `0.1px` is `0.1.sp`), and [family], the system sans or, for ids and addresses, [mono] (D-07).
 */
internal fun settingsText(
    size: TextUnit,
    line: TextUnit,
    weight: FontWeight = FontWeight.Normal,
    spacing: TextUnit = 0.sp,
    family: FontFamily = FontFamily.Default,
    color: Color = Color.Unspecified,
    align: TextAlign = TextAlign.Unspecified,
): TextStyle = TextStyle(
    color = color,
    fontSize = size,
    fontWeight = weight,
    fontFamily = family,
    letterSpacing = spacing,
    textAlign = align,
    lineHeight = line,
    lineHeightStyle = ST_LINE,
)

/** A disabled row's opacity: Help's Discord row, `opacity: 0.5` (`Help.html` line 249; UI-SPEC "Disabled", D-38). */
private const val DISABLED_ALPHA = .5f

/** A card's and a badge's hairline border, and a divider's height: `1px` throughout the design. */
private val HAIRLINE = 1.dp

/** The keyboard focus ring's shape: `:focus-visible{border-radius:10px}` (`Settings.html` line 14). */
private val FOCUS_SHAPE = RoundedCornerShape(SettingsSizes.FOCUS_RADIUS)

/** The fully clear colour a wash fades from and back to, as CSS's `transparent`. */
private const val CLEAR = 0

/**
 * Whether motion is off on this phone now (D-11): `!ValueAnimator.areAnimatorsEnabled()`, read when the part first
 * composes and again on every resume, never once for the life of the process (Pitfall 10).
 */
@Composable
internal fun rememberCalm(): Boolean {
    var calm by remember { mutableStateOf(BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled())) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { calm = BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled()) }
    return calm
}

/**
 * The design's pressed wash (`.r{transition:background .15s}` and `a.r:active{background:...}`, `Settings.html` lines
 * 12-13): [settingsPalette]'s `pressed` drawn in [shape] behind the content while [interaction] holds a press, in and out
 * over [SettingsMotion.WASH], at once when calm. It is the indication of every pressable Settings part; none has a
 * ripple. Each press and release is applied on the frame after it, in order, so a quick tap still shows a short wash.
 */
@Composable
internal fun Modifier.pressedWash(interaction: MutableInteractionSource, shape: Shape, enabled: Boolean = true): Modifier {
    val calm by rememberUpdatedState(rememberCalm())
    val wash by rememberUpdatedState(settingsPalette().pressed.toArgb())
    val on by rememberUpdatedState(enabled)
    val clock = remember { mutableLongStateOf(0L) }
    val fill = remember { ColorTransition(CLEAR) }
    LaunchedEffect(interaction) {
        val held = ArrayList<PressInteraction.Press>()
        var frames: Job? = null
        interaction.interactions.collect { event ->
            when (event) {
                is PressInteraction.Press -> held += event
                is PressInteraction.Release -> held -= event.press
                is PressInteraction.Cancel -> held -= event.press
                else -> return@collect
            }
            val now = withFrameMillis { it }
            SettingsMotion.WASH.drive(fill, if (held.isNotEmpty() && on) wash else CLEAR, now, calm)
            clock.longValue = now
            frames?.cancel()
            frames = launch { while (fill.running(clock.longValue)) withFrameMillis { clock.longValue = it } }
        }
    }
    return drawBehind {
        val color = fill.value(clock.longValue)
        if (color ushr 24 != 0) drawOutline(shape.createOutline(size, layoutDirection, this), Color(color))
    }
}

/**
 * The design's focus ring (`a:focus-visible,button:focus-visible{outline:2px solid;outline-offset:-2px;border-radius:10px}`,
 * `Settings.html` line 14): 2 dp of the accent inside the element's edge, its outer corners following [shape]. It shows
 * while [interaction] holds focus and a keyboard or D-pad is in use, as `:focus-visible` does (UD-17), or at any focus
 * when [always], as the search field's `.find:focus` does.
 */
@Composable
internal fun Modifier.settingsFocusRing(interaction: MutableInteractionSource, shape: Shape = FOCUS_SHAPE, always: Boolean = false): Modifier {
    val focused by interaction.collectIsFocusedAsState()
    val modes = LocalInputModeManager.current
    val ring = colors.primary
    return drawWithContent {
        drawContent()
        if (focused && (always || modes.inputMode == InputMode.Keyboard)) focusRing(shape, ring)
    }
}

/** The ring's 2 dp band, from the element's edge to 2 dp inside it: its centre line is 1 dp in, as the outline's is. */
private fun DrawScope.focusRing(shape: Shape, color: Color) {
    val width = SettingsSizes.FOCUS_RING.toPx()
    val reach = width / 2f - SettingsSizes.FOCUS_INSET.toPx()
    val stroke = Stroke(width)
    when (val outline = shape.createOutline(size, layoutDirection, this)) {
        is Outline.Rectangle -> {
            val box = outline.rect.inflate(reach)
            drawRect(color, box.topLeft, box.size, style = stroke)
        }
        is Outline.Rounded -> {
            val r = outline.roundRect
            fun grow(c: CornerRadius) = if (c.x <= 0f || c.y <= 0f) CornerRadius.Zero
                else CornerRadius((c.x + reach).coerceAtLeast(0f), (c.y + reach).coerceAtLeast(0f))
            val box = RoundRect(r.left - reach, r.top - reach, r.right + reach, r.bottom + reach, grow(r.topLeftCornerRadius),
                grow(r.topRightCornerRadius), grow(r.bottomRightCornerRadius), grow(r.bottomLeftCornerRadius))
            drawPath(Path().apply { addRoundRect(box) }, color, style = stroke)
        }
        is Outline.Generic -> drawPath(outline.path, color, style = stroke)
    }
}

/**
 * A Settings page (UI-SPEC "Frame"): one column that scrolls with [scroll], padding 24 and 16 between its children
 * (`<main style="gap: 16px; padding: 24px">`). With no [back] it is the home and starts with [Header]; otherwise it
 * starts with the sub-page header, Back and the [StatusMark] on one row and the [title] below. The pages arrange
 * sections in [content]; a heading, its card and its note go in one [SettingsSection], since the page spaces each of its
 * children 16 apart.
 */
@Composable
internal fun SettingsPage(
    status: String,
    title: String?,
    back: (() -> Unit)?,
    scroll: ScrollState,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize().verticalScroll(scroll).padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        if (back == null) Header(status) else SubPageHeader(status, title, back)
        content()
    }
}

/**
 * The sub-page header (`SettingsTerminal.html` lines 42-49): a column with a gap of 10. Row 1 is 34 high, Back at the
 * start and the status at the end; row 2 is the title at 24/30, weight 600, letter spacing -0.2, a heading for TalkBack.
 */
@Composable
private fun SubPageHeader(status: String, title: String?, back: () -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth().height(34.dp), horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically) {
            BackButton(back)
            StatusMark(status)
        }
        if (title != null) Text(title, Modifier.semantics { heading() },
            style = settingsText(24.sp, 30.sp, FontWeight.SemiBold, (-.2).sp, color = colors.onSurface))
    }
}

/**
 * Back (`SettingsTerminal.html` lines 44-46): a 48 x 48 pressable, radius 24, its start 19 before the page's edge, so it
 * reaches 7 above and below its 34 row. Its icon is `ic_st_back` at 10.6 x 17 in the ink; the drawable mirrors itself in
 * right to left, so nothing here turns it again. TalkBack reads a button "Back".
 */
@Composable
private fun BackButton(back: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val round = RoundedCornerShape(SettingsSizes.BACK_RADIUS)
    Box(
        Modifier.offset(x = SettingsSizes.BACK_START).requiredSize(SettingsSizes.BACK)
            .pressedWash(source, round)
            .settingsFocusRing(source)
            .clickable(source, indication = null, role = Role.Button, onClick = back)
            .semantics { contentDescription = SettingsCopy.BACK },
        contentAlignment = Alignment.Center,
    ) {
        Icon(painterResource(R.drawable.ic_st_back), null, Modifier.size(10.6.dp, 17.dp), tint = colors.onSurface)
    }
}

/**
 * One of a page's sections (`<section>`): a [GroupHeading], its [SettingsCard] and the [CardNote] under it, with no gap
 * of their own between them.
 */
@Composable
internal fun SettingsSection(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth(), content = content)
}

/**
 * A card (`Settings.html` line 75): a 1 dp `outlineVariant` border, radius 12, the theme's `surface`, flat. Its content
 * sits inside the border and is clipped to the inner corners, so a pressed first or last row keeps the round corner (UD-1).
 */
@Composable
internal fun SettingsCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val corner = RoundedCornerShape(SettingsSizes.CARD_RADIUS)
    Column(
        modifier.fillMaxWidth()
            .background(colors.surface, corner)
            .border(HAIRLINE, colors.outlineVariant, corner)
            .padding(HAIRLINE)
            .clip(RoundedCornerShape(SettingsSizes.CARD_RADIUS - HAIRLINE)),
        content = content,
    )
}

/**
 * The 1 dp line between rows in a card, in [settingsPalette]'s `divider`: [start] in from the start, 56 in icon lists and
 * 16 elsewhere, and 16 in from the end (`margin: 0 16px 0 56px` and `0 16px`, `Settings.html` line 84).
 */
@Composable
internal fun CardDivider(start: Dp = SettingsSizes.DIVIDER_INSET) {
    Spacer(Modifier.fillMaxWidth().padding(start = start, end = SettingsSizes.DIVIDER_INSET).height(HAIRLINE)
        .background(settingsPalette().divider))
}

/**
 * A group heading (`<h2 style="margin: 4px 16px 8px; font-size: 14px; line-height: 20px; font-weight: 500;
 * letter-spacing: 0.1px">`, `SettingsTimeout.html` line 65) in the accent, a heading for TalkBack. Help's Research
 * heading passes a [bottom] of 2.
 */
@Composable
internal fun GroupHeading(text: String, bottom: Dp = 8.dp) {
    Text(text, Modifier.padding(start = 16.dp, top = 4.dp, end = 16.dp, bottom = bottom).semantics { heading() },
        style = settingsText(14.sp, 20.sp, FontWeight.Medium, .1.sp, color = colors.primary))
}

/**
 * The note under a card (`<p style="margin: 8px 16px 0; font-size: 13px; line-height: 18px; letter-spacing: 0.15px">`,
 * `SettingsTimeout.html` line 62), muted unless a page passes the muted Kill note's warning [color].
 */
@Composable
internal fun CardNote(text: String, color: Color = colors.onSurfaceVariant) {
    Text(text, Modifier.padding(start = 16.dp, top = 8.dp, end = 16.dp),
        style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = color))
}

/**
 * A row as UI-SPEC "Rows" draws every row (`Settings.html` lines 76-82): at least 56 high, padding 10 and 16, gap 16,
 * centred; the [icon] at [iconSize] in a 24 x 24 box, muted and hidden from TalkBack ([leading] draws something else in
 * that box: Help's Research marks); the [title] at 15/21 weight 500 in [titleColor]; the [note] at 13/18 muted 2 below,
 * in [mono] at 12 sp and kept left to right when [noteMono]; then [trailing].
 *
 * It is pressable, with the wash, the focus ring and [role], only when [onClick] is given and [enabled]. A row with no
 * [onClick] is not a control and is not dimmed. A disabled row is drawn at .5 and announced disabled (D-38). TalkBack
 * reads the title and the note as one, with [stateText] as the state. A row that [waits] for another one to be set fades
 * as [SwitchRow]'s does.
 */
@Composable
internal fun SettingsRow(
    title: String,
    modifier: Modifier = Modifier,
    @DrawableRes icon: Int? = null,
    iconSize: DpSize = DpSize(18.dp, 18.dp),
    leading: (@Composable () -> Unit)? = null,
    note: String? = null,
    noteMono: Boolean = false,
    titleColor: Color = colors.onSurface,
    enabled: Boolean = true,
    role: Role? = Role.Button,
    stateText: String? = null,
    mark: RowMark? = null,
    waits: Boolean = false,
    onClick: (() -> Unit)?,
    trailing: @Composable RowScope.() -> Unit = {},
) {
    val source = remember { MutableInteractionSource() }
    val input = Modifier
        .pressedWash(source, RectangleShape, enabled = onClick != null && enabled)
        .settingsFocusRing(source)
        .then(if (onClick != null) Modifier.clickable(source, indication = null, enabled = enabled, role = role, onClick = onClick)
            else Modifier.semantics(mergeDescendants = true) { if (!enabled) disabled() })
        .then(if (stateText != null) Modifier.semantics { stateDescription = stateText } else Modifier)
    val dimmed = if (waits) Modifier.waiting(enabled, rememberCalm()).then(input) else input
    RowFrame(title, modifier.then(dimmed), enabled || waits, icon, iconSize, leading, note, noteMono, titleColor, TextStyle.Default, mark, trailing)
}

/** A brand's mark at 18 x 18 in the ink, [gap] before a row's title: OpenRouter's (`design/voice/app`). */
internal class RowMark(@DrawableRes val icon: Int, val gap: Dp)

/**
 * What every row kind lays out (`Settings.html` lines 76-82): the icon box, the words, then [trailing]. [input] is the
 * row's control and semantics; a disabled row is drawn at [DISABLED_ALPHA].
 */
@Composable
private fun RowFrame(
    title: String,
    input: Modifier,
    enabled: Boolean,
    @DrawableRes icon: Int?,
    iconSize: DpSize,
    leading: (@Composable () -> Unit)?,
    note: String?,
    noteMono: Boolean,
    titleColor: Color,
    titleStyle: TextStyle,
    mark: RowMark? = null,
    trailing: @Composable RowScope.() -> Unit,
) {
    Row(
        Modifier.fillMaxWidth()
            .then(if (enabled) Modifier else Modifier.alpha(DISABLED_ALPHA))
            .then(input)
            .heightIn(min = SettingsSizes.ROW_MIN)
            .padding(horizontal = SettingsSizes.ROW_PAD_H, vertical = SettingsSizes.ROW_PAD_V),
        horizontalArrangement = Arrangement.spacedBy(SettingsSizes.ROW_GAP),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null || leading != null) {
            Box(Modifier.size(SettingsSizes.ICON_BOX), contentAlignment = Alignment.Center) {
                // An icon wider than the box (Help's 25-wide Research marks) overflows it evenly, as drawn.
                if (leading != null) leading()
                else if (icon != null) Icon(painterResource(icon), null, Modifier.requiredSize(iconSize), tint = colors.onSurfaceVariant)
            }
        }
        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(mark?.gap ?: 0.dp), verticalAlignment = Alignment.CenterVertically) {
            if (mark != null) Icon(painterResource(mark.icon), null, Modifier.size(18.dp), tint = colors.onSurface)
            Column(Modifier.weight(1f)) {
                // A language's own name carries its locale into what TalkBack reads, as well as into its glyphs.
                val locale = titleStyle.localeList
                Text(if (locale == null) AnnotatedString(title) else AnnotatedString(title, SpanStyle(localeList = locale)),
                    style = settingsText(15.sp, 21.sp, FontWeight.Medium, .1.sp, color = titleColor).merge(titleStyle))
                if (note != null) RowNote(note, noteMono)
            }
        }
        trailing()
    }
}

/**
 * A row's note, 2 below its title (`margin-top: 2px; font-size: 13px; line-height: 18px; letter-spacing: 0.15px`). An id
 * or a model id is [mono] at 12 sp, letter spacing -0.09, inside the same line box (`SettingsPriceAs.html` line 78), and
 * keeps its order in right to left.
 */
@Composable
private fun RowNote(note: String, monospace: Boolean) {
    val style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = colors.onSurfaceVariant)
    val text = if (monospace) AnnotatedString(leftToRight(note), SpanStyle(fontFamily = mono, fontSize = 12.sp, letterSpacing = (-.09).sp))
        else AnnotatedString(note)
    Text(text, Modifier.padding(top = 2.dp), style = style)
}

/**
 * A row that opens a page outside the app (Help's links, Legal posture, Privacy policy): `ic_external` 12 x 12 muted at
 * its end, the same way round in every language (`Help.html` line 60).
 */
@Composable
internal fun OutsideRow(
    title: String,
    modifier: Modifier = Modifier,
    @DrawableRes icon: Int? = null,
    iconSize: DpSize = DpSize(18.dp, 18.dp),
    leading: (@Composable () -> Unit)? = null,
    note: String? = null,
    enabled: Boolean = true,
    onClick: () -> Unit,
) = SettingsRow(title, modifier, icon, iconSize, leading, note, enabled = enabled, onClick = onClick) {
    Icon(painterResource(R.drawable.ic_external), null, Modifier.size(12.dp), tint = colors.onSurfaceVariant)
}

/**
 * An action row whose title is the accent (Export logs, Open accessibility settings, Reconnect): UI-SPEC "Rows". [value]
 * stands at its end, muted at 13/18, as Install's size does.
 */
@Composable
internal fun AccentRow(title: String, modifier: Modifier = Modifier, enabled: Boolean = true, value: String? = null, mark: RowMark? = null,
    onClick: () -> Unit) =
    SettingsRow(title, modifier, titleColor = colors.primary, enabled = enabled, mark = mark, onClick = onClick) {
        if (value != null) Text(value, color = colors.onSurfaceVariant, style = settingsText(13.sp, 18.sp))
    }

/**
 * A row whose title is the danger hue and that opens a confirm (Unpair, Delete all, Reset, Clear): `color: #e57373` on the
 * row (`SettingsTerminal.html` line 97), [dangerHue] in both themes.
 */
@Composable
internal fun DangerRow(title: String, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) =
    SettingsRow(title, modifier, titleColor = dangerHue(), enabled = enabled, onClick = onClick)

/**
 * A page link that shows its value (Price as): the value and the chevron-down as a menu row draws them, but a button for
 * TalkBack, which reads the value after the title. Pass no [onClick] for a row that is not pressable yet; it is not dimmed.
 * One that [waits] for another row to be set fades instead, as [SettingsRow]'s does.
 */
@Composable
internal fun ValueRow(title: String, value: String, modifier: Modifier = Modifier, enabled: Boolean = true, note: String? = null,
    waits: Boolean = false, onClick: (() -> Unit)?) =
    SettingsRow(title, modifier, note = note, enabled = enabled, waits = waits, onClick = onClick) { RowValue(value, said = true) }

/**
 * A menu row's end (`SettingsTimeout.html` lines 72-75): the value at 13/18 muted, a gap of 8, and `ic_st_chevron_down`
 * at 11 x 11 muted, the same way round in every language. Unless [said], TalkBack skips it, since the row's state says it.
 */
@Composable
internal fun RowValue(value: String, said: Boolean) {
    Row(if (said) Modifier else Modifier.clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically) {
        // A model's name can be long, and leaves the row's title its room.
        Text(value, if (said) Modifier.widthIn(max = 200.dp) else Modifier, textAlign = if (said) TextAlign.End else null,
            style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = colors.onSurfaceVariant))
        Icon(painterResource(R.drawable.ic_st_chevron_down), null, Modifier.size(11.dp), tint = colors.onSurfaceVariant)
    }
}

/**
 * A row of facts (`SettingsTerminal.html` lines 52-58): [label] at 15/21 weight 500 in the ink, taking the room, then
 * [value] at the end. It is not pressable, and TalkBack reads the label and the value as one.
 */
@Composable
internal fun FactsRow(label: String, modifier: Modifier = Modifier, value: @Composable () -> Unit) {
    Row(
        modifier.fillMaxWidth().semantics(mergeDescendants = true) {}.heightIn(min = SettingsSizes.ROW_MIN)
            .padding(horizontal = SettingsSizes.ROW_PAD_H, vertical = SettingsSizes.ROW_PAD_V),
        horizontalArrangement = Arrangement.spacedBy(SettingsSizes.ROW_GAP),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, Modifier.weight(1f), style = settingsText(15.sp, 21.sp, FontWeight.Medium, .1.sp, color = colors.onSurface))
        value()
    }
}

/**
 * A choice in a list (Language, Price as; `SettingsLanguage.html` lines 52-59): a radio button for TalkBack, with the
 * wash, and the accent check at 13.1 x 15 at its end while [selected]. [textStyle] is merged into the title's, as the
 * Language page's `localeList`. Its card is the `selectableGroup()`.
 */
@Composable
internal fun RadioRow(
    title: String,
    note: String? = null,
    selected: Boolean,
    modifier: Modifier = Modifier,
    noteMono: Boolean = false,
    textStyle: TextStyle = TextStyle.Default,
    onClick: () -> Unit,
) {
    val source = remember { MutableInteractionSource() }
    val input = Modifier
        .pressedWash(source, RectangleShape)
        .settingsFocusRing(source)
        .selectable(selected, source, indication = null, role = Role.RadioButton, onClick = onClick)
    RowFrame(title, modifier.then(input), true, null, DpSize.Zero, null, note, noteMono, colors.onSurface, textStyle) {
        RowCheck(selected, DpSize(13.1.dp, 15.dp), rememberCalm())
    }
}

/** The row a list shows when nothing is in it ("No matching models"): 15/21 weight 500, muted, at least 56 high. */
@Composable
internal fun EmptyRow(text: String) {
    Row(Modifier.fillMaxWidth().heightIn(min = SettingsSizes.ROW_MIN)
        .padding(horizontal = SettingsSizes.ROW_PAD_H, vertical = SettingsSizes.ROW_PAD_V),
        verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = settingsText(15.sp, 21.sp, FontWeight.Medium, .1.sp, color = colors.onSurfaceVariant))
    }
}

/**
 * The check (`.ck`, `Settings.html` lines 20-21): `ic_ob_check` at [size] in the accent, at alpha 0 and scale .6 while
 * not [chosen], and 1 and 1 while chosen, over [SettingsMotion.CHECK], at once when [calm] (D-10). The scale is about the
 * centre of [modifier]'s box: the 16-wide box in a menu item, the check itself in a list row. TalkBack skips it: the
 * row's selected state says it.
 */
@Composable
internal fun RowCheck(chosen: Boolean, size: DpSize, calm: Boolean, modifier: Modifier = Modifier) {
    val target = if (chosen) 1f else 0f
    val clock = remember { mutableLongStateOf(0L) }
    val shown = remember { FloatTransition(target) }
    LaunchedEffect(target, calm) {
        val now = withFrameMillis { it }
        SettingsMotion.CHECK.drive(shown, target, now, calm)
        clock.longValue = now
        while (shown.running(clock.longValue)) withFrameMillis { clock.longValue = it }
    }
    Box(modifier.graphicsLayer {
        val t = shown.value(clock.longValue)
        alpha = t
        scaleX = CssMotion.lerp(SettingsMotion.CHECK_FROM_SCALE, 1f, t)
        scaleY = scaleX
    }, contentAlignment = Alignment.CenterStart) {
        Icon(painterResource(R.drawable.ic_ob_check), null, Modifier.size(size), tint = colors.primary)
    }
}

/**
 * The Developer row's "On" (`SettingsDebugOn.html` line 161): padding 1 and 7 inside a 1 dp `outlineVariant` border,
 * radius 6, on the raised colour, 12/16, letter spacing 0.2, muted. TalkBack skips it: the row's state says "On".
 */
@Composable
internal fun OnBadge() = RowBadge(SettingsCopy.ON)

/** The same badge around other words the row's state already says: the Updates row's newer version. */
@Composable
internal fun RowBadge(text: String) {
    val round = RoundedCornerShape(6.dp)
    Text(text,
        Modifier.clearAndSetSemantics {}.background(colors.surfaceVariant, round).border(HAIRLINE, colors.outlineVariant, round)
            .padding(HAIRLINE).padding(horizontal = 7.dp, vertical = 1.dp),
        style = settingsText(12.sp, 16.sp, spacing = .2.sp, color = colors.onSurfaceVariant))
}

/**
 * FSB's switch (`.sw` and `.sw i`, `Settings.html` lines 15-18; D-09): a 44 x 24 track, radius 12, with a 1.5 border; an
 * 18 thumb 1.5 inside the border at the start, moved 20 toward the end when [on], toward the left in right to left. Off,
 * the border is `switchOffBorder`, the track the raised colour and the thumb `switchOffThumb`; on, the track and border
 * are the accent and the thumb `switchOnThumb`. Colours and the move take [SettingsMotion.SWITCH], at once when [calm],
 * driven as `ObSwitch` drives its own. It only draws: it takes no touch and has no semantics, since its row is the control.
 */
@Composable
internal fun FsbSwitch(on: Boolean, calm: Boolean, modifier: Modifier = Modifier) {
    val palette = settingsPalette()
    val border = (if (on) colors.primary else palette.switchOffBorder).toArgb()
    val fill = (if (on) colors.primary else colors.surfaceVariant).toArgb()
    val knob = (if (on) palette.switchOnThumb else palette.switchOffThumb).toArgb()
    val moved = if (on) 1f else 0f
    val clock = remember { mutableLongStateOf(0L) }
    val edge = remember { ColorTransition(border) }
    val inside = remember { ColorTransition(fill) }
    val dot = remember { ColorTransition(knob) }
    val travel = remember { FloatTransition(moved) }
    LaunchedEffect(border, fill, knob, moved, calm) {
        val now = withFrameMillis { it }
        SettingsMotion.SWITCH.drive(edge, border, now, calm)
        SettingsMotion.SWITCH.drive(inside, fill, now, calm)
        SettingsMotion.SWITCH.drive(dot, knob, now, calm)
        SettingsMotion.SWITCH.drive(travel, moved, now, calm)
        clock.longValue = now
        while (edge.running(clock.longValue) || inside.running(clock.longValue) || dot.running(clock.longValue) ||
            travel.running(clock.longValue)) withFrameMillis { clock.longValue = it }
    }
    Spacer(
        modifier
            .size(SettingsSizes.SWITCH_W, SettingsSizes.SWITCH_H)
            .drawBehind {
                val now = clock.longValue
                val w = size.width
                val h = size.height
                val r = SettingsSizes.SWITCH_RADIUS.toPx()
                // The track's colour runs under its border, as CSS paints a background.
                drawRoundRect(Color(inside.value(now)), cornerRadius = CornerRadius(r))
                val b = SettingsSizes.SWITCH_BORDER.toPx()
                drawRoundRect(Color(edge.value(now)), Offset(b / 2f, b / 2f), Size(w - b, h - b), CornerRadius(r - b / 2f), style = Stroke(b))
                val from = b + SettingsSizes.THUMB_INSET.toPx() + SettingsSizes.THUMB.toPx() / 2f +
                    SettingsSizes.THUMB_TRAVEL.toPx() * travel.value(now)
                val x = if (layoutDirection == LayoutDirection.Rtl) w - from else from
                drawCircle(Color(dot.value(now)), SettingsSizes.THUMB.toPx() / 2f, Offset(x, h / 2f))
            },
    )
}

/**
 * A row with FSB's switch at its end (`<button class="r" role="switch">`, `SettingsAgent.html` line 53): the whole row is
 * one toggle with the switch role, the wash as its indication, and TalkBack reads its title, and its [note] under it, with
 * on or off. A disabled row is drawn at .5 and announced disabled (D-38). One that [waits] for the switch above it fades
 * to [SettingsMotion.WAITING_ALPHA] and back instead. The home's Notifications row passes the bell at 15.8 x 18.
 */
@Composable
internal fun SwitchRow(
    title: String,
    on: Boolean,
    @DrawableRes icon: Int? = null,
    iconSize: DpSize = DpSize(18.dp, 18.dp),
    enabled: Boolean = true,
    note: String? = null,
    waits: Boolean = false,
    change: (Boolean) -> Unit,
) {
    val source = remember { MutableInteractionSource() }
    val input = Modifier
        .pressedWash(source, RectangleShape, enabled)
        .settingsFocusRing(source)
        .toggleable(value = on, interactionSource = source, indication = null, enabled = enabled, role = Role.Switch,
            onValueChange = change)
    val calm = rememberCalm()
    RowFrame(title, if (waits) Modifier.waiting(enabled, calm).then(input) else input, enabled || waits, icon, iconSize, null, note, false,
        colors.onSurface, TextStyle.Default) {
        FsbSwitch(on, calm)
    }
}

/** The opacity of a row that waits for the switch above it, moved as [FsbSwitch] moves its thumb. */
@Composable
private fun Modifier.waiting(enabled: Boolean, calm: Boolean): Modifier {
    val target = if (enabled) 1f else SettingsMotion.WAITING_ALPHA
    val clock = remember { mutableLongStateOf(0L) }
    val strength = remember { FloatTransition(target) }
    LaunchedEffect(target, calm) {
        val now = withFrameMillis { it }
        SettingsMotion.WAITING.drive(strength, target, now, calm)
        clock.longValue = now
        while (strength.running(clock.longValue)) withFrameMillis { clock.longValue = it }
    }
    return graphicsLayer { alpha = strength.value(clock.longValue) }
}
