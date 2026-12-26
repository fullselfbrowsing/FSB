package com.fullselfbrowsing.phone.shell

import android.graphics.BlurMaskFilter
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.LinearGradientShader
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shader
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.AlignmentLine
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.LastBaseline
import androidx.compose.ui.layout.LayoutModifier
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.ColorTransition
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.FloatTransition
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

/*
 * The onboarding steps' shared parts (android/design/onboarding/html/Main.html lines 32-45, 57-87 and 117-125): the buttons,
 * the headings and leads, the message, the switch, the tiles and the two lists. Each draws from the onboarding's palette
 * at the design's sizes, where 1 px is 1 dp and a font size is sp (D-05). No control has a ripple: each clicks through
 * `obClick`, and a click presses its flight item first, as the design's click handler does (line 573).
 */

/** The steps' metrics, each from its Main.html line. A box that holds text has its height as a least height (UD-22). */
internal object ObSizes {
    /** `.go{height:52px}` (line 41). */
    val GO_HEIGHT = 52.dp
    /** `.go{border-radius:12px}` (line 41), and `.back`'s (line 40). */
    val GO_RADIUS = 12.dp
    /** `.go{gap:9px}` (line 41). */
    val GO_GAP = 9.dp
    /** `.back{width:52px;height:52px}` (line 40). */
    val BACK = 52.dp
    /** `.skip{height:44px}` (line 45). */
    val SKIP_HEIGHT = 44.dp
    /** `.skip{margin-top:4px}` (line 45). */
    val SKIP_TOP = 4.dp
    /** `.nav{gap:10px}` (line 39). */
    val NAV_GAP = 10.dp
    /** `.nav{margin-top:20px}` (line 39). */
    val NAV_TOP = 20.dp
    /** `.tile{width:36px;height:36px}` (line 119). */
    val TILE = 36.dp
    /** `.tile{border-radius:9px}` (line 119). */
    val TILE_RADIUS = 9.dp
    /** `.feat .tile{width:42px;height:42px}` (line 123). */
    val FEAT_TILE = 42.dp
    /** `.feat .tile{border-radius:12px}` (line 123). */
    val FEAT_TILE_RADIUS = 12.dp
    /** `.sw{width:48px}` (line 69), its border included. */
    val SWITCH_W = 48.dp
    /** `.sw{height:28px}` (line 69), its border included. */
    val SWITCH_H = 28.dp
    /** `.sw{border:2px solid}` (line 69). */
    val SWITCH_BORDER = 2.dp
    /** `.sw{border-radius:14px}` (line 69). */
    val SWITCH_RADIUS = 14.dp
    /** `.sw i{width:16px;height:16px}` (line 70). */
    val KNOB = 16.dp
    /** `.sw i{left:4px;top:4px}` (line 70), inside the border. */
    val KNOB_INSET = 4.dp
    /** `.sw.on i{transform:translateX(20px) ...}` (line 72). */
    val KNOB_TRAVEL = 20.dp
    /** `.sw.on i{transform: ... scale(1.25)}` (line 72). */
    const val KNOB_ON_SCALE = 1.25f
    /** `.msg{gap:8px}` (line 76). */
    val MSG_GAP = 8.dp
    /** `.msg{margin:12px 0 0}` (line 76). */
    val MSG_TOP = 12.dp
    /** `.msg{min-height:20px}` (line 76). */
    val MSG_MIN = 20.dp
    /** `.say{min-height:32px}` (line 78). */
    val SAY_MIN = 32.dp
    /** `.foot{min-height:48px}` (line 79). */
    val FOOT_MIN = 48.dp
    /** `.eyebrow{margin:0 0 12px}` (line 37). */
    val EYEBROW_BOTTOM = 12.dp
    /** `.h2{margin:0 0 10px}` (line 38). */
    val H2_BOTTOM = 10.dp
    /** `.h1{margin:0 0 16px}` (line 32). */
    val H1_BOTTOM = 16.dp
    /** `.end .h2{margin-bottom:12px}` (line 132). */
    val END_BOTTOM = 12.dp
}

/** A CSS line box: the leading split evenly above and below the letters, and neither end trimmed (UD-21). */
private val OB_LINE = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)

/**
 * A text style from the design's CSS: [size] and [line] in sp, [weight], letter [spacing] in em, and [family], the system
 * sans or, for the mono roles, the platform monospace (D-06). No font is bundled for it.
 */
internal fun obText(
    size: TextUnit,
    line: TextUnit,
    weight: FontWeight = FontWeight.Normal,
    spacing: Float = 0f,
    family: FontFamily = FontFamily.Default,
    color: Color = Color.Unspecified,
    align: TextAlign = TextAlign.Unspecified,
    lineBreak: LineBreak = LineBreak.Unspecified,
): TextStyle = TextStyle(
    color = color,
    fontSize = size,
    fontWeight = weight,
    fontFamily = family,
    letterSpacing = if (spacing == 0f) TextUnit.Unspecified else spacing.em,
    textAlign = align,
    lineHeight = line,
    lineBreak = lineBreak,
    lineHeightStyle = OB_LINE,
)

/**
 * A CSS line box (UD-21) for text set tighter than its font, as `.h2` (line 38), `.end .h2` (line 132) and the wordmark
 * (line 19) are. CSS keeps each line [line] high and lets the letters stand out of it evenly. Compose keeps the lines
 * [line] high too, then pads the first line's top and the last line's bottom back out to the font's own height, so the
 * box grows and all under it moves down (12-10). This reports the lines alone and moves the text up by its top pad.
 * Text set looser is left as it is. Its intrinsic heights are the lines alone too, so a step's fit measures the heading
 * as high as it is laid out (review IN-01).
 */
internal fun Modifier.cssLineBox(line: TextUnit): Modifier = this then CssLineBox(line)

private data class CssLineBox(val line: TextUnit) : LayoutModifier {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val text = measurable.measure(constraints.copy(minHeight = 0))
        val box = CssLines.box(text.height, text[FirstBaseline], text[LastBaseline], line.toPx())
        val height = (box?.height ?: text.height).coerceIn(constraints.minHeight, constraints.maxHeight)
        return layout(text.width, height) { text.placeRelative(0, -(box?.lift ?: 0)) }
    }

    // Asked before any measure, the text has no baselines yet: the lines are found from its height alone.
    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) =
        CssLines.boxHeight(measurable.minIntrinsicHeight(width), line.toPx())

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) =
        CssLines.boxHeight(measurable.maxIntrinsicHeight(width), line.toPx())
}

/** [cssLineBox]'s sums, kept apart from Compose so they can be tested. */
internal object CssLines {
    /** A CSS line box [height] px high, its text moved up [lift] px. */
    class Box(val height: Int, val lift: Int)

    /**
     * The CSS box of text Compose laid out [height] px high, its first and last baselines at [first] and [last], in lines
     * of [line] px; null when Compose added nothing to the lines. Compose's lines are whole pixels, [line] rounded up, and
     * the top pad it adds is the larger half (`LineHeightStyle.Alignment.Center`).
     */
    fun box(height: Int, first: Int, last: Int, line: Float): Box? {
        if (line <= 0f || first == AlignmentLine.Unspecified || last == AlignmentLine.Unspecified) return null
        val step = ceil(line).toInt()
        val lines = ((last - first) / step.toFloat()).roundToInt() + 1
        val extra = height - lines * step
        return if (extra <= 0) null else Box(lines * step, (extra + 1) / 2)
    }

    /**
     * [box]'s height for text Compose lays out [height] px high in lines of [line] px, found with no baselines, as an
     * intrinsic height must be: the whole lines in [height]. What Compose pads on is the font's height over a line's, which
     * is less than a line, so it is never counted as one. Text with nothing padded on is left as it is.
     */
    fun boxHeight(height: Int, line: Float): Int {
        if (line <= 0f) return height
        val step = ceil(line).toInt()
        val lines = height / step
        return if (lines >= 1 && height > lines * step) lines * step else height
    }
}

/**
 * Where letter spacing goes. CSS sets all of it after each letter (`letter-spacing`). Android shares it out, half before
 * each letter and half after, or, where a platform leaves it off at a line's ends, none before the first. So Android's
 * letters sit a part of the spacing toward the end (12-10). [lead] is the share before the first letter, 0 to .5 of the
 * spacing, measured once on this phone.
 */
internal object ObSpacing {
    val lead: Float by lazy {
        val paint = android.graphics.Paint().apply { textSize = 100f }
        val plain = paint.measureText(SAMPLE)
        paint.letterSpacing = .1f
        share(plain, paint.measureText(SAMPLE), SAMPLE.length, 10f)
    }

    /** The share before the first letter, from the [plain] and [spaced] widths of [letters] letters spaced [each] px. */
    fun share(plain: Float, spaced: Float, letters: Int, each: Float): Float =
        if (letters < 1 || each == 0f) .5f else ((spaced - plain - (letters - 1) * each) / (2f * each)).coerceIn(0f, .5f)

    private const val SAMPLE = "MMMM"
}

/**
 * Moves text of [size] spaced [em] by [part] of its spacing toward the start, right to left too, to where CSS sets its
 * letters ([ObSpacing]): [ObSpacing.lead] for text set from its start, and a half for centred text whatever the
 * platform does, as CSS centres the letters with the last spacing behind them. Negative spacing moves it the other way.
 */
internal fun Modifier.cssSpacing(size: TextUnit, em: Float, part: Float): Modifier = layout { measurable, constraints ->
    val text = measurable.measure(constraints)
    layout(text.width, text.height) { text.placeRelative(-(size.toPx() * em * part).roundToInt(), 0) }
}

/**
 * Text of [size] spaced [em] in CSS's own box: as wide as CSS makes it, the spacing after its last letter included, with
 * its letters where CSS sets them ([ObSpacing]). For a single line whose box its parent places, as the rail's label is.
 */
internal fun Modifier.cssSpacedBox(size: TextUnit, em: Float): Modifier = layout { measurable, constraints ->
    val text = measurable.measure(constraints)
    val each = size.toPx() * em
    val width = (text.width + (1f - 2f * ObSpacing.lead) * each).roundToInt().coerceAtLeast(0)
    layout(width, text.height) { text.placeRelative(-(ObSpacing.lead * each).roundToInt(), 0) }
}

/** One of the design's icons: its drawable, its size in the markup, and whether it turns to point the way the words go. */
@Immutable
internal class ObIcon(@DrawableRes val id: Int, val width: Dp, val height: Dp = width, val mirrors: Boolean = false)

/** The icons the shared parts draw, at their markup sizes. */
internal object ObIcons {
    /** Get started and Continue (lines 259 and 283). */
    val ARROW = ObIcon(R.drawable.ic_ob_arrow_right, 12.3.dp, 14.dp, mirrors = true)
    /** Open settings, out to Android (line 283). */
    val EXTERNAL = ObIcon(R.drawable.ic_external, 13.dp, mirrors = true)
    /** The waiting button's spinner (lines 311 and 349). */
    val SPINNER = ObIcon(R.drawable.ic_ob_spinner, 15.dp)
    /** The done button's check (lines 311, 349 and 374). */
    val CHECK = ObIcon(R.drawable.ic_ob_check, 13.1.dp, 15.dp)
    /** Back (line 283). */
    val BACK = ObIcon(R.drawable.ic_back, 14.dp, 16.dp, mirrors = true)
}

/** [icon] at its size in [color], turned in a right-to-left language when it points the way the words go. */
@Composable
internal fun ObGlyph(icon: ObIcon, color: Color, modifier: Modifier = Modifier) {
    val turned = if (icon.mirrors) Modifier.autoMirror() else Modifier
    Image(painterResource(icon.id), contentDescription = null, modifier = modifier.size(icon.width, icon.height).then(turned),
        colorFilter = ColorFilter.tint(color))
}

/**
 * A CSS `box-shadow` behind a box with [corner] radii: its offset, and a blur of sigma half the CSS blur, as a Skia
 * radius in pixels (Pitfall 7).
 */
internal fun Modifier.obShadow(shadow: CssShadow, corner: Dp): Modifier = drawWithCache {
    val radius = CssMotion.skiaRadius(CssMotion.shadowSigma(shadow.blur.toPx()))
    val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        color = shadow.color.toArgb()
        // A radius of 0 is no blur, and BlurMaskFilter refuses it.
        if (radius > 0f) maskFilter = BlurMaskFilter(radius, BlurMaskFilter.Blur.NORMAL)
    }
    val x = shadow.x.toPx()
    val y = shadow.y.toPx()
    val r = corner.toPx()
    onDrawBehind { drawIntoCanvas { it.nativeCanvas.drawRoundRect(x, y, size.width + x, size.height + y, r, r, paint) } }
}

/** The primary button's three looks: `.go`, `.go.wait` and `.go.done` (lines 41-44). */
internal enum class GoState { Ready, Wait, Done }

/**
 * The primary button (`.go`, lines 41-44): the row's width, at least 52 high, radius 12, its label 16.5/24 at 600
 * centred between its icons, 9 apart. [GoState.Ready] is the 135 degree accent gradient with its shine below, in white;
 * [GoState.Wait] is raised and outlined, with a spinner in `primary`, and takes no tap; [GoState.Done] is outlined in
 * `ok`, with a check. A change of state swaps at once. The label is a polite live region (UD-7), and a press makes the
 * button the door of the flight it starts (line 573).
 */
@Composable
internal fun ObGo(
    label: String,
    item: ObItem,
    modifier: Modifier = Modifier,
    state: GoState = GoState.Ready,
    leading: ObIcon? = null,
    trailing: ObIcon? = null,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    val host = LocalObHost.current
    val palette = LocalObPalette.current
    val shape = RoundedCornerShape(ObSizes.GO_RADIUS)
    val gradient = remember(palette) { cssAngleBrush(135f, listOf(palette.primary, palette.tint)) }
    val ink = when (state) {
        GoState.Ready -> ObFixed.onAccent
        GoState.Wait -> palette.second
        GoState.Done -> palette.ok
    }
    val look = when (state) {
        GoState.Ready -> Modifier.obShadow(CssShadow(0.dp, 4.dp, 14.dp, palette.shine), ObSizes.GO_RADIUS).background(gradient, shape)
        GoState.Wait -> Modifier.background(palette.raised, shape).border(1.dp, palette.line, shape)
        GoState.Done -> Modifier.border(1.dp, palette.ok, shape)
    }
    val icon = when (state) {
        GoState.Ready -> leading
        GoState.Wait -> ObIcons.SPINNER
        GoState.Done -> ObIcons.CHECK
    }
    // `.spin` (lines 204 and 209): a turn a second, still under reduced motion.
    val spun = remember { mutableLongStateOf(0L) }
    val spinning = state == GoState.Wait && !host.calm
    LaunchedEffect(spinning) {
        spun.longValue = 0L
        if (!spinning) return@LaunchedEffect
        val start = withFrameMillis { it }
        while (true) withFrameMillis { spun.longValue = it - start }
    }
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = ObSizes.GO_HEIGHT)
            .flies(item)
            .then(look)
            .obClick(Role.Button, enabled = enabled && state != GoState.Wait, shape = shape) {
                host.press(item)
                onClick()
            }
            .semantics { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(ObSizes.GO_GAP, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            val turn = if (state == GoState.Wait) Modifier.graphicsLayer { rotationZ = ObMotion.spinAngle(spun.longValue, host.calm) }
                else Modifier
            ObGlyph(icon, if (state == GoState.Wait) palette.primary else ink, turn)
        }
        BasicText(label, Modifier.weight(1f, fill = false),
            style = obText(16.5.sp, 24.sp, FontWeight.W600, color = ink, align = TextAlign.Center))
        if (trailing != null) ObGlyph(trailing, ink)
    }
}

/** `.back` (line 40): 52 x 52, radius 12, raised and outlined, its arrow 14 x 16 in `second`. TalkBack hears "Back". */
@Composable
internal fun ObBack(item: ObItem, onClick: () -> Unit) {
    val host = LocalObHost.current
    val palette = LocalObPalette.current
    val shape = RoundedCornerShape(ObSizes.GO_RADIUS)
    val said = OnboardingCopy.BACK
    Box(
        Modifier
            .size(ObSizes.BACK)
            .flies(item)
            .background(palette.raised, shape)
            .border(1.dp, palette.line, shape)
            .obClick(Role.Button, shape = shape) {
                host.press(item)
                onClick()
            }
            .semantics { contentDescription = said },
        contentAlignment = Alignment.Center,
    ) { ObGlyph(ObIcons.BACK, palette.second) }
}

/**
 * `.skip` (line 45): the column's width, at least 44 high, 4 below what is above; its label 13.5/20 in `muted`. A [hot] one
 * is a way of its own and not a way out: in `hot` at 600, as the links in the design's notes are (line 85).
 */
@Composable
internal fun ObSkip(label: String, item: ObItem, modifier: Modifier = Modifier, hot: Boolean = false, onClick: () -> Unit) =
    SkipButton(label, item, modifier.padding(top = ObSizes.SKIP_TOP).fillMaxWidth().heightIn(min = ObSizes.SKIP_HEIGHT).flies(item),
        hot, onClick)

/**
 * `.foot` (line 79), Allow's last row: at least 48 high and itself the flight [item], holding a `.skip` with [label], or
 * nothing when [label] is null, so the column keeps its height as the foot empties. A tap presses the foot, the item
 * that holds the button, as the design's door is (lines 517 and 537).
 */
@Composable
internal fun ObFoot(label: String?, item: ObItem, onClick: () -> Unit) {
    Box(Modifier.fillMaxWidth().heightIn(min = ObSizes.FOOT_MIN).flies(item)) {
        if (label != null) {
            SkipButton(label, item, Modifier.padding(top = ObSizes.SKIP_TOP).fillMaxWidth().heightIn(min = ObSizes.SKIP_HEIGHT),
                hot = false, onClick)
        }
    }
}

/** A `.skip` button on [modifier]: its words centred, and a tap that presses [item] before [onClick]. */
@Composable
private fun SkipButton(label: String, item: ObItem, modifier: Modifier, hot: Boolean, onClick: () -> Unit) {
    val host = LocalObHost.current
    val palette = LocalObPalette.current
    Box(
        modifier.obClick(Role.Button, shape = RectangleShape) {
            host.press(item)
            onClick()
        },
        contentAlignment = Alignment.Center,
    ) {
        BasicText(label, style = obText(13.5.sp, 20.sp, if (hot) FontWeight.W600 else FontWeight.W400,
            color = if (hot) palette.hot else palette.muted, align = TextAlign.Center))
    }
}

/** `.nav` (line 39): a row 20 below what is above, its buttons 10 apart. */
@Composable
internal fun ObNav(content: @Composable RowScope.() -> Unit) =
    Row(Modifier.padding(top = ObSizes.NAV_TOP).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ObSizes.NAV_GAP),
        content = content)

/**
 * `.eyebrow` (line 37): mono 11.5/16 at .14em in `hot`, 12 above what follows, written as it is, its first letter at the
 * start as CSS sets it ([cssSpacing]).
 */
@Composable
internal fun ObEyebrow(text: String, modifier: Modifier = Modifier) {
    val palette = LocalObPalette.current
    BasicText(
        text,
        Modifier.padding(bottom = ObSizes.EYEBROW_BOTTOM).then(modifier).fillMaxWidth().cssSpacing(11.5.sp, .14f, ObSpacing.lead),
        style = obText(11.5.sp, 16.sp, spacing = .14f, family = FontFamily.Monospace, color = palette.hot),
    )
}

/** The three headings: `.h1` (line 32), `.h2` (line 38), and Done's `.end .h2` (lines 129 and 132). */
internal enum class ObDisplay { H1, H2, End }

/**
 * A heading, at 800 in `ink`. [ObDisplay.H1] is 32/38 at -.035em, centred, 16 above what follows; [ObDisplay.H2] is 30/34
 * at -.03em, balanced, 10 above; [ObDisplay.End] is 38/42 at -.03em, centred and balanced, 12 above. A `*`-marked run is
 * drawn in the 135 degree accent gradient over its own box (`.hl`, line 33; Pattern 12), and TalkBack reads the text
 * without the marks. Its box is CSS's line box, and its letters sit where CSS's spacing puts them (12-10).
 */
@Composable
internal fun ObHeading(text: String, display: ObDisplay, modifier: Modifier = Modifier) {
    val palette = LocalObPalette.current
    val run = remember { mutableStateOf(Rect.Zero) }
    val brush = remember(palette) { RunBrush(listOf(palette.primary, palette.tint), run) }
    val (words, runs) = remember(text, brush) { starred(text, SpanStyle(brush = brush)) }
    val style = when (display) {
        ObDisplay.H1 -> obText(32.sp, 38.sp, FontWeight.W800, -.035f, color = palette.ink, align = TextAlign.Center)
        ObDisplay.H2 -> obText(30.sp, 34.sp, FontWeight.W800, -.03f, color = palette.ink, align = TextAlign.Start,
            lineBreak = LineBreak.Heading)
        ObDisplay.End -> obText(38.sp, 42.sp, FontWeight.W800, -.03f, color = palette.ink, align = TextAlign.Center,
            lineBreak = LineBreak.Heading)
    }
    val below = when (display) {
        ObDisplay.H1 -> ObSizes.H1_BOTTOM
        ObDisplay.H2 -> ObSizes.H2_BOTTOM
        ObDisplay.End -> ObSizes.END_BOTTOM
    }
    BasicText(
        words,
        Modifier
            .padding(bottom = below)
            .then(modifier)
            .fillMaxWidth()
            .semantics { heading() }
            .cssLineBox(style.lineHeight)
            .cssSpacing(style.fontSize, style.letterSpacing.value, if (display == ObDisplay.H2) ObSpacing.lead else .5f),
        style = style,
        onTextLayout = { layout ->
            if (runs.isNotEmpty()) {
                val all = Path()
                for (range in runs) all.addPath(layout.getPathForRange(range.start, range.end))
                val box = all.getBounds()
                if (run.value != box) run.value = box
            }
        },
    )
}

/** [text] with each `*`-marked run in [style], and those runs' ranges in the text without the marks. */
private fun starred(text: String, style: SpanStyle): Pair<AnnotatedString, List<TextRange>> {
    val runs = mutableListOf<TextRange>()
    val words = buildAnnotatedString {
        text.split('*').forEachIndexed { i, part ->
            if (i % 2 == 0) append(part)
            else {
                val start = length
                withStyle(style) { append(part) }
                runs += TextRange(start, length)
            }
        }
    }
    return words to runs
}

/**
 * The accent gradient over the starred words' own box. A span's brush is given the whole paragraph's size, so the box
 * is read from [run], which the text's layout sets, and the gradient is drawn there in the paragraph's coordinates. Until
 * the first layout it spans the paragraph.
 */
private class RunBrush(private val colors: List<Color>, private val run: State<Rect>) : ShaderBrush() {
    override fun createShader(size: Size): Shader {
        val box = run.value.takeUnless { it.isEmpty } ?: Rect(Offset.Zero, size)
        return angleShader(135f, box, colors)
    }
}

/** CSS `linear-gradient(<degrees>, ...)` over [box], as `cssAngleBrush` draws it over a whole box. */
private fun angleShader(degrees: Float, box: Rect, colors: List<Color>): Shader {
    val rad = Math.toRadians(degrees.toDouble())
    val dx = sin(rad).toFloat()
    val dy = -cos(rad).toFloat()
    val half = (abs(box.width * dx) + abs(box.height * dy)) / 2f
    val c = box.center
    return LinearGradientShader(Offset(c.x - dx * half, c.y - dy * half), Offset(c.x + dx * half, c.y + dy * half), colors)
}

/**
 * `.sub` (lines 34-36): 15.5/24 in `second`. [centred] is Welcome's and Done's, centred and balanced; otherwise it starts
 * where the words do and breaks as a paragraph (`text-wrap:pretty`).
 */
@Composable
internal fun ObLead(text: String, modifier: Modifier = Modifier, centred: Boolean = false) {
    val palette = LocalObPalette.current
    BasicText(text, modifier.fillMaxWidth(), style = obText(15.5.sp, 24.sp, color = palette.second,
        align = if (centred) TextAlign.Center else TextAlign.Start,
        lineBreak = if (centred) LineBreak.Heading else LineBreak.Paragraph))
}

/** The colour of a `.msg`: plain in `muted`, `.ok` or `.bad` (lines 76, 80 and 81). */
internal enum class ObTone { Plain, Ok, Bad }

/**
 * `.msg` (lines 76-81): 12 below what is above, then a row at least [least] high, its items centred and 8 apart, the
 * words 13/20 and the icon in the [tone]'s colour. TalkBack hears it as one item and, when [live], hears it change
 * (UD-7). The 12 is inside [modifier], as the design's message sits inside its flight item.
 */
@Composable
internal fun ObMessage(
    text: String,
    modifier: Modifier = Modifier,
    tone: ObTone = ObTone.Plain,
    icon: ObIcon? = null,
    live: Boolean = true,
    least: Dp = ObSizes.MSG_MIN,
) {
    val palette = LocalObPalette.current
    val ink = when (tone) {
        ObTone.Plain -> palette.muted
        ObTone.Ok -> palette.ok
        ObTone.Bad -> palette.bad
    }
    Row(
        modifier
            .padding(top = ObSizes.MSG_TOP)
            .fillMaxWidth()
            .heightIn(min = least)
            .semantics(mergeDescendants = true) { if (live) liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(ObSizes.MSG_GAP),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) ObGlyph(icon, ink)
        BasicText(text, Modifier.weight(1f, fill = false), style = obText(13.sp, 20.sp, color = ink))
    }
}

/**
 * `.sw` (lines 69-75 and 203): 48 x 28 with a 2 dp border, radius 14, and a 16 knob 4 inside the border at the start.
 * On, it fills with `primary` and the knob turns white, moves 20 toward the end and grows 1.25. The colours and the move
 * take .25 s `ease` (line 213), at once when calm. [hint] outlines it in `primary` while it is off and rings it with the
 * pulse (line 208), which stops when calm. [dim] is the illustration's switch at .4. It only draws: its row is the control.
 */
@Composable
internal fun ObSwitch(on: Boolean, modifier: Modifier = Modifier, hint: Boolean = false, dim: Boolean = false) {
    val host = LocalObHost.current
    val palette = LocalObPalette.current
    val calm = host.calm
    val hinting = hint && !on
    val border = (if (on || hinting) palette.primary else palette.rail).toArgb()
    val fill = (if (on) palette.primary else palette.primary.copy(alpha = 0f)).toArgb()
    val knob = (if (on) ObFixed.onAccent else if (hinting) palette.primary else palette.rail).toArgb()
    val moved = if (on) 1f else 0f
    val clock = remember { mutableLongStateOf(0L) }
    val edge = remember { ColorTransition(border) }
    val inside = remember { ColorTransition(fill) }
    val dot = remember { ColorTransition(knob) }
    val travel = remember { FloatTransition(moved) }
    LaunchedEffect(border, fill, knob, moved, calm) {
        val now = withFrameMillis { it }
        ObMotion.KNOB.drive(edge, border, now, calm)
        ObMotion.KNOB.drive(inside, fill, now, calm)
        ObMotion.KNOB.drive(dot, knob, now, calm)
        ObMotion.KNOB.drive(travel, moved, now, calm)
        clock.longValue = now
        while (edge.running(clock.longValue) || inside.running(clock.longValue) || dot.running(clock.longValue) ||
            travel.running(clock.longValue)) withFrameMillis { clock.longValue = it }
    }
    val pulse = remember { mutableLongStateOf(0L) }
    val pulsing = hinting && !calm
    LaunchedEffect(pulsing) {
        pulse.longValue = 0L
        if (!pulsing) return@LaunchedEffect
        val start = withFrameMillis { it }
        while (true) withFrameMillis { pulse.longValue = it - start }
    }
    Spacer(
        modifier
            .size(ObSizes.SWITCH_W, ObSizes.SWITCH_H)
            .then(if (dim) Modifier.alpha(.4f) else Modifier)
            .drawBehind {
                val now = clock.longValue
                val w = size.width
                val h = size.height
                val r = ObSizes.SWITCH_RADIUS.toPx()
                if (pulsing) {
                    // `0 0 0 <spread>` grows the box by the spread and draws only outside it.
                    val (spread, alpha) = ObMotion.pulse(pulse.longValue, calm = false)
                    val s = spread.dp.toPx()
                    if (s > 0f && alpha > 0f) {
                        val box = Path().apply { addRoundRect(RoundRect(0f, 0f, w, h, CornerRadius(r))) }
                        clipPath(box, ClipOp.Difference) {
                            drawRoundRect(ObFixed.pulse.copy(alpha = alpha), Offset(-s, -s), Size(w + 2 * s, h + 2 * s), CornerRadius(r + s))
                        }
                    }
                }
                drawRoundRect(Color(inside.value(now)), cornerRadius = CornerRadius(r))
                val b = ObSizes.SWITCH_BORDER.toPx()
                drawRoundRect(Color(edge.value(now)), Offset(b / 2f, b / 2f), Size(w - b, h - b), CornerRadius(r - b / 2f), style = Stroke(b))
                val t = travel.value(now)
                val from = b + ObSizes.KNOB_INSET.toPx() + ObSizes.KNOB.toPx() / 2f + ObSizes.KNOB_TRAVEL.toPx() * t
                val x = if (layoutDirection == LayoutDirection.Rtl) w - from else from
                val radius = ObSizes.KNOB.toPx() / 2f * CssMotion.lerp(1f, ObSizes.KNOB_ON_SCALE, t)
                drawCircle(Color(dot.value(now)), radius, Offset(x, h / 2f))
            },
    )
}

/** `.tile` (line 119): [size] square, radius [radius], `soft`, its icon in `primary`. */
@Composable
internal fun ObTile(icon: ObIcon, size: Dp = ObSizes.TILE, radius: Dp = ObSizes.TILE_RADIUS) {
    val palette = LocalObPalette.current
    Box(Modifier.size(size).background(palette.soft, RoundedCornerShape(radius)), contentAlignment = Alignment.Center) {
        ObGlyph(icon, palette.primary)
    }
}

/** One of Welcome's features: its icon, title and caption, and its flight item. */
@Immutable
internal class ObFeature(val icon: ObIcon, val title: String, val caption: String, val item: ObItem)

/**
 * `.feats` and `.feat` (lines 121-125): 34 below what is above, rows 20 apart, as wide as the widest row and centred,
 * no wider than the column, where the rows wrap (UD-11). A row is a 42 tile, radius 12, then 15 on, its title 15.5/21 at
 * 600 in `ink` and its caption 13.5/19 in `second`, 1 below. TalkBack hears each row as one item (UD-30).
 */
@Composable
internal fun FeatureList(rows: List<ObFeature>) {
    val palette = LocalObPalette.current
    Box(Modifier.padding(top = 34.dp).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.width(IntrinsicSize.Max), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            for (row in rows) {
                Row(
                    Modifier.fillMaxWidth().flies(row.item).semantics(mergeDescendants = true) {},
                    horizontalArrangement = Arrangement.spacedBy(15.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ObTile(row.icon, ObSizes.FEAT_TILE, ObSizes.FEAT_TILE_RADIUS)
                    Column(Modifier.weight(1f)) {
                        BasicText(row.title, style = obText(15.5.sp, 21.sp, FontWeight.W600, color = palette.ink))
                        BasicText(row.caption, Modifier.padding(top = 1.dp), style = obText(13.5.sp, 19.sp, color = palette.second))
                    }
                }
            }
        }
    }
}

/** One of Allow's facts: its icon, title and caption, and its flight item. */
@Immutable
internal class ObFact(val icon: ObIcon, val title: String, val caption: AnnotatedString, val item: ObItem)

/**
 * `.facts` and `.fact` (lines 117-120): 12 below what is above, facts 8 apart. A fact is raised, outlined, radius 12,
 * padded 11 12 12 inside its 1 dp border, its items at the top and 12 apart: a 36 tile, then its title 14.5/20 at 600 in
 * `ink` and its caption 12.5/18 in `second`, 1 below. TalkBack hears each fact as one item (UD-30).
 */
@Composable
internal fun FactList(facts: List<ObFact>) {
    val palette = LocalObPalette.current
    val shape = RoundedCornerShape(12.dp)
    Column(Modifier.padding(top = 12.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (fact in facts) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .flies(fact.item)
                    .background(palette.raised, shape)
                    .border(1.dp, palette.line, shape)
                    // CSS draws the border outside the padding; here it is drawn over it, so the padding grows by 1.
                    .padding(start = 13.dp, top = 12.dp, end = 13.dp, bottom = 13.dp)
                    .semantics(mergeDescendants = true) {},
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                ObTile(fact.icon)
                Column(Modifier.weight(1f)) {
                    BasicText(fact.title, style = obText(14.5.sp, 20.sp, FontWeight.W600, color = palette.ink))
                    BasicText(fact.caption, Modifier.padding(top = 1.dp), style = obText(12.5.sp, 18.sp, color = palette.second))
                }
            }
        }
    }
}
