package com.fullselfbrowsing.phone.shell

import androidx.activity.compose.LocalActivity
import androidx.annotation.DrawableRes
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.center
import androidx.compose.ui.graphics.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.*
import androidx.core.view.WindowCompat
import com.fullselfbrowsing.phone.R
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

internal val orange = FsbTokens.color(FsbTokens.productAccent)
internal val shape = RoundedCornerShape(12.dp)
internal val mono = FontFamily.Monospace
internal val colors @Composable get() = MaterialTheme.colorScheme

/**
 * CSS `linear-gradient(<degrees>, ...)`: 0deg points up and the angle turns clockwise. The gradient line runs through
 * the centre and spans |w sin| + |h cos|, so a wide card keeps the angle a square would.
 */
internal fun cssAngleBrush(degrees: Float, colors: List<Color>): Brush = object : ShaderBrush() {
    override fun createShader(size: Size): Shader {
        val rad = Math.toRadians(degrees.toDouble())
        val dx = sin(rad).toFloat()
        val dy = -cos(rad).toFloat()
        val half = (abs(size.width * dx) + abs(size.height * dy)) / 2f
        val c = size.center
        return LinearGradientShader(Offset(c.x - dx * half, c.y - dy * half), Offset(c.x + dx * half, c.y + dy * half), colors)
    }
}

@Composable
fun FsbProductTheme(content: @Composable () -> Unit) {
    val dark = when (appearance().theme) {
        "Light" -> false
        "Dark" -> true
        else -> isSystemInDarkTheme()
    }
    val ink = FsbTokens.color(FsbTokens.darkText)
    val scheme = if (dark) darkColorScheme(primary = orange, onPrimary = Color(0xFF141110),
        secondaryContainer = Color(0xFF32251E), onSecondaryContainer = Color(0xFFFFB49A),
        surfaceContainer = Color(0xFF0A0A0A), surfaceContainerHigh = Color(0xFF141414),
        background = FsbTokens.color(FsbTokens.darkBackground), surface = Color(0xFF0A0A0A), surfaceVariant = Color(0xFF141414),
        onBackground = ink, onSurface = ink, onSurfaceVariant = Color(0xFF94A3B8),
        outlineVariant = Color.White.copy(alpha = .08f))
    else lightColorScheme(primary = Color(0xFFAF4016), background = FsbTokens.color(FsbTokens.lightBackground),
        secondaryContainer = Color(0xFFFFE6D9), onSecondaryContainer = Color(0xFF873811),
        surface = Color.White, surfaceVariant = Color(0xFFF5F0EB), onBackground = Color(0xFF1F1A17),
        onSurface = Color(0xFF1F1A17), onSurfaceVariant = Color(0xFF675D57),
        outlineVariant = Color.Black.copy(alpha = .12f))
    val activity = LocalActivity.current
    SideEffect {
        activity?.window?.let { w -> WindowCompat.getInsetsController(w, w.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        } }
    }
    // The way the words read, which is not the phone's own way where the app has no words in the phone's language.
    val direction = if (Words.rightToLeft) LayoutDirection.Rtl else LayoutDirection.Ltr
    CompositionLocalProvider(LocalLayoutDirection provides direction) { MaterialTheme(colorScheme = scheme, content = content) }
}

/** What keeps its order in every language: the wordmark, a PIN's boxes, a player's controls. */
@Composable
internal fun LeftToRight(content: @Composable () -> Unit) =
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr, content = content)

/**
 * The style of a value that is not words: a card number, a password, an ID. Inside Hebrew or Arabic its parts would
 * change places, so it reads from its first letter's side, or left to right. It still starts where the words do.
 */
@Composable
internal fun valueStyle(): TextStyle = LocalTextStyle.current.copy(textDirection = TextDirection.ContentOrLtr,
    textAlign = if (LocalLayoutDirection.current == LayoutDirection.Rtl) TextAlign.Right else TextAlign.Unspecified)

/** This size for text whatever text size the person chose: letters drawn as a picture, or that would no longer fit. */
@Composable
internal fun Dp.asText(): TextUnit = with(LocalDensity.current) { toSp() }

@Composable
internal fun Wordmark() = LeftToRight {
    val ink = colors.onBackground
    Row(Modifier.clearAndSetSemantics { contentDescription = "FSB" }, verticalAlignment = Alignment.CenterVertically) {
        Text(wordmark("F", "S"), fontFamily = wordmarkFonts(), color = ink, fontSize = 24.dp.asText(), letterSpacing = (-.48).dp.asText())
        Icon(painterResource(R.drawable.ic_agent), null,
            Modifier.offset(x = (-2).dp).size(21.dp), tint = ink)
    }
}

/** The brand's two-weight letters: [thin], then [heavy]. FSB's wordmark, and its sister project's mark in Help. */
internal fun wordmark(thin: String, heavy: String): AnnotatedString = buildAnnotatedString {
    withStyle(SpanStyle(fontWeight = FontWeight.Thin)) { append(thin) }
    withStyle(SpanStyle(fontWeight = FontWeight.Black)) { append(heavy) }
}

@Composable
internal fun wordmarkFonts(): FontFamily =
    remember { FontFamily(Font(R.font.poppins_100, FontWeight.Thin), Font(R.font.poppins_900, FontWeight.Black)) }

@Composable
internal fun Page(content: @Composable ColumnScope.() -> Unit) {
    Surface(Modifier.fillMaxSize(), color = colors.background) {
        Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding().verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp), content = content)
    }
}

@Composable
internal fun Header(status: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Wordmark()
        StatusMark(status)
    }
}

/**
 * The binding's state at the end of a header: an 8 dp dot, then the status word at 13 sp in the muted ink. The dot has no
 * words, so TalkBack reads the word alone. The home's [Header] and every Settings sub-page draw it (D-12).
 */
@Composable
internal fun StatusMark(status: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        val dot = when (status) {
            "Bound" -> Color(0xFF22C55E)
            "Paused" -> Color(0xFFEAB308)
            "Reconnecting" -> warningHue()
            "Stopped" -> Color(0xFFEF4444)
            else -> colors.onSurfaceVariant
        }
        Spacer(Modifier.size(8.dp).background(dot, RoundedCornerShape(50)))
        Text(ShellCopy.status(status), fontSize = 13.sp, color = colors.onSurfaceVariant)
    }
}

@Composable
internal fun Badge(label: String) {
    Surface(shape = RoundedCornerShape(50), color = colors.surface, border = BorderStroke(1.dp, colors.outlineVariant)) {
        Text("●  " + label.uppercase(), Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
            fontFamily = mono, fontSize = 12.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold)
    }
}

/** The product danger hue (decisions 0014 and 0015), softened on the dark background. */
@Composable
internal fun dangerHue(): Color =
    FsbTokens.color(if (colors.background.luminance() < .5f) FsbTokens.darkDanger else FsbTokens.danger)

/** The product warning hue (decisions 0014 and 0015), softened on the dark background. */
@Composable
internal fun warningHue(): Color =
    FsbTokens.color(if (colors.background.luminance() < .5f) FsbTokens.darkWarning else FsbTokens.warning)

/** The product success hue (decisions 0014 and 0015), softened on the dark background. */
@Composable
internal fun successHue(): Color =
    FsbTokens.color(if (colors.background.luminance() < .5f) FsbTokens.darkSuccess else FsbTokens.success)

/**
 * A status pill: the hue on the dot, the border and a 10% wash, and the label in the surface's ink, since amber
 * text fails contrast on white (decision 0014).
 */
@Composable
internal fun StatusBadge(label: String, hue: Color) {
    Surface(shape = RoundedCornerShape(50), color = hue.copy(alpha = .1f).compositeOver(colors.surface),
        border = BorderStroke(1.dp, hue)) {
        Text(buildAnnotatedString {
            withStyle(SpanStyle(color = hue)) { append("●") }
            append("  " + label.uppercase())
        }, Modifier.padding(horizontal = 10.dp, vertical = 4.dp), color = colors.onSurface, fontFamily = mono,
            fontSize = 11.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold)
    }
}

/** A page's title. The words between asterisks take the accent, so a language can put them where they belong. */
@Composable
internal fun Hero(title: String) {
    val accent = colors.primary
    Text(buildAnnotatedString {
        title.split('*').forEachIndexed { i, part ->
            if (i % 2 == 1) withStyle(SpanStyle(color = accent)) { append(part) } else append(part)
        }
    },
        fontSize = 30.sp, lineHeight = 34.sp, fontWeight = FontWeight.Bold, letterSpacing = (-.6).sp)
}

@Composable
internal fun Panel(border: Color = colors.outlineVariant, content: @Composable ColumnScope.() -> Unit) {
    Surface(Modifier.fillMaxWidth(), shape = shape, border = BorderStroke(1.dp, border), color = colors.surface) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
}

@Composable
internal fun Facts(vararg rows: Pair<String, String>) {
    Panel {
        rows.forEachIndexed { index, (label, value) ->
            if (index > 0) HorizontalDivider(color = colors.outlineVariant)
            Text(label, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
            Text(value, fontSize = 15.sp, lineHeight = 21.sp)
        }
    }
}

@Composable
internal fun Primary(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    val background = if (enabled) Brush.linearGradient(listOf(orange, Color(0xFFFF8C42)))
        else SolidColor(colors.surfaceVariant)
    Button(onClick, Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(shape).background(background),
        enabled = enabled, shape = shape, colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent,
            contentColor = Color(0xFF141110), disabledContainerColor = Color.Transparent)) {
        Text(label, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
    }
}

@Composable
internal fun Secondary(label: String, modifier: Modifier = Modifier.fillMaxWidth(), @DrawableRes icon: Int? = null, onClick: () -> Unit) {
    OutlinedButton(onClick, modifier.heightIn(min = 44.dp), shape = shape, border = BorderStroke(1.dp, colors.outlineVariant),
        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
        colors = ButtonDefaults.outlinedButtonColors(containerColor = colors.surfaceVariant, contentColor = colors.onSurface)) {
        if (icon != null) {
            Icon(painterResource(icon), null)
            Spacer(Modifier.width(8.dp))
        }
        Text(label, textAlign = TextAlign.Center)
    }
}

/** Two [Secondary] buttons side by side, as high as each other when a long label wraps. */
@Composable
internal fun ButtonPair(content: @Composable RowScope.(Modifier) -> Unit) =
    // The row keeps the 48 dp a button is given to be touched in, so the button can fill what is left.
    CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides Dp.Unspecified) {
        Row(Modifier.fillMaxWidth().padding(vertical = 2.dp).height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            content(Modifier.weight(1f).fillMaxHeight())
        }
    }

/** The brand's washes on a product surface (decision 0018): the accent at 12%. */
@Composable
internal fun accentWash(): Color = orange.copy(alpha = .12f)

/** A row that opens something: an accent icon, a title with its caption, and an arrow, or a box-arrow for a page outside the app. */
@Composable
internal fun LinkRow(@DrawableRes icon: Int, title: String, caption: String? = null, outside: Boolean = false, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = if (caption == null) 48.dp else 56.dp).clickable(role = Role.Button, onClick = onClick)
        .padding(vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(24.dp), contentAlignment = Alignment.Center) {
            Icon(painterResource(icon), null, tint = colors.primary)
        }
        LinkWords(title, caption, Modifier.weight(1f))
        GoesTo(outside)
    }
}

@Composable
internal fun LinkWords(title: String, caption: String?, modifier: Modifier) {
    Column(modifier) {
        Text(title, lineHeight = 22.sp)
        if (caption != null) Text(caption, fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = .4.sp, color = colors.onSurfaceVariant)
    }
}

/**
 * The widths of a row's two ends in [room]: what each asks for while both fit, and otherwise about half each, with
 * neither narrower than its longest word ([startWord], [endWord]) while those fit.
 */
internal fun endWidths(room: Int, start: Int, end: Int, startWord: Int = 0, endWord: Int = 0): Pair<Int, Int> = when {
    start + end <= room -> start to end
    start <= room / 2 -> start to room - start
    end <= room / 2 -> room - end to end
    else -> (if (startWord + endWord > room) room / 2 else (room / 2).coerceIn(startWord, room - endWord)).let { it to room - it }
}

/** A label at the start and its value at the end. In a language with long words either may wrap, and neither is squeezed out. */
@Composable
internal fun Ends(modifier: Modifier = Modifier, start: @Composable () -> Unit, end: @Composable () -> Unit) {
    Layout({ Box { start() }; Box { end() } }, modifier.fillMaxWidth()) { (label, value), limits ->
        val room = (limits.maxWidth - 12.dp.roundToPx()).coerceAtLeast(0)
        val (first, second) = endWidths(room, label.maxIntrinsicWidth(Constraints.Infinity), value.maxIntrinsicWidth(Constraints.Infinity),
            label.minIntrinsicWidth(Constraints.Infinity), value.minIntrinsicWidth(Constraints.Infinity))
        val left = label.measure(Constraints(maxWidth = first))
        val right = value.measure(Constraints(maxWidth = second))
        val height = maxOf(left.height, right.height, limits.minHeight)
        layout(limits.maxWidth, height) {
            left.placeRelative(0, (height - left.height) / 2)
            right.placeRelative(limits.maxWidth - right.width, (height - right.height) / 2)
        }
    }
}

/** Where a row goes: further into the app, or out of it. */
@Composable
internal fun GoesTo(outside: Boolean) {
    Icon(painterResource(if (outside) R.drawable.ic_external else R.drawable.ic_chevron), null,
        Modifier.autoMirror(), tint = colors.onSurfaceVariant)
}

/** Turned around where the language reads right to left: an arrow points the way the words go. */
@Composable
internal fun Modifier.autoMirror(): Modifier =
    if (LocalLayoutDirection.current == LayoutDirection.Rtl) this then Modifier.scale(scaleX = -1f, scaleY = 1f) else this

/**
 * A message over the page's foot, with one thing to do about it. TalkBack reads it when it comes, and again when it
 * changes, so a message that counts gives the words that stay the same as [said].
 */
@Composable
internal fun MessageBar(text: String, modifier: Modifier = Modifier, action: String? = null, said: String = text, onAction: () -> Unit = {}) {
    val dark = colors.background.luminance() < .5f
    // Dark in both themes, as the system's own toasts are, so it stands off the page behind it.
    Surface(modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }, shape = shape,
        color = if (dark) Color(0xFF262626) else FsbTokens.color(FsbTokens.lightText), contentColor = Color(0xFFF8FAFC),
        shadowElevation = 6.dp, border = if (dark) BorderStroke(1.dp, Color.White.copy(alpha = .1f)) else null) {
        Row(Modifier.heightIn(min = 48.dp).padding(start = 16.dp, top = 4.dp, end = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Text(text, Modifier.weight(1f).semantics { if (said != text) contentDescription = said }, fontSize = 14.sp, lineHeight = 20.sp, letterSpacing = .25.sp)
            if (action != null) TextButton(onAction, colors = ButtonDefaults.textButtonColors(contentColor = if (dark) orange else FsbTokens.color(FsbTokens.productTint))) { Text(action) }
        }
    }
}

/** The app's version as the site's footer draws it: a small outlined triangle, then the number, spaced out. */
@Composable
internal fun VersionLine(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val version = remember { context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty() }
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(painterResource(R.drawable.ic_version), null, tint = colors.onSurfaceVariant)
        Text(version, fontFamily = mono, letterSpacing = 4.7.sp, fontSize = 12.sp, color = colors.onSurfaceVariant)
    }
}
