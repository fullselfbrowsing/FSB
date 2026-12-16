package com.fullselfbrowsing.phone.shell

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.center
import androidx.compose.ui.graphics.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.*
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
    MaterialTheme(colorScheme = scheme, content = content)
}

@Composable
internal fun Wordmark() {
    val ink = colors.onBackground
    val fonts = remember { FontFamily(Font(R.font.poppins_100, FontWeight.Thin), Font(R.font.poppins_900, FontWeight.Black)) }
    Row(Modifier.clearAndSetSemantics { contentDescription = "FSB" }, verticalAlignment = Alignment.CenterVertically) {
        Text(buildAnnotatedString {
            withStyle(SpanStyle(fontWeight = FontWeight.Thin)) { append("F") }
            withStyle(SpanStyle(fontWeight = FontWeight.Black)) { append("S") }
        }, fontFamily = fonts, color = ink, fontSize = 24.sp, letterSpacing = (-.48).sp)
        Icon(androidx.compose.ui.res.painterResource(R.drawable.ic_agent), null,
            Modifier.offset(x = (-2).dp).size(21.dp), tint = ink)
    }
}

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
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            val dot = when (status) {
                "Bound" -> Color(0xFF22C55E)
                "Paused" -> Color(0xFFEAB308)
                "Reconnecting" -> warningHue()
                "Stopped" -> Color(0xFFEF4444)
                else -> colors.onSurfaceVariant
            }
            Spacer(Modifier.size(8.dp).background(dot, RoundedCornerShape(50)))
            Text(status, fontSize = 13.sp, color = colors.onSurfaceVariant)
        }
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

@Composable
internal fun Hero(first: String, accent: String) {
    Text(buildAnnotatedString { append(first); withStyle(SpanStyle(color = colors.primary)) { append(accent) } },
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
        Text(label, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
internal fun Secondary(label: String, modifier: Modifier = Modifier.fillMaxWidth(), onClick: () -> Unit) {
    OutlinedButton(onClick, modifier.heightIn(min = 44.dp), shape = shape, border = BorderStroke(1.dp, colors.outlineVariant),
        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
        colors = ButtonDefaults.outlinedButtonColors(containerColor = colors.surfaceVariant, contentColor = colors.onSurface)) {
        Text(label)
    }
}
