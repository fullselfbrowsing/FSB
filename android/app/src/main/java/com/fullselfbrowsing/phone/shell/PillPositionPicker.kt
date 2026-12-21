package com.fullselfbrowsing.phone.shell

import android.animation.ValueAnimator
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.PillPosition

/**
 * Where the agent's status pill docks: a small phone, whose top or bottom half is tapped to choose
 * that edge. The chosen edge shows a miniature pill whose status line steps and whose light pings
 * twice, and the other edge its dashed outline, as the markers of the extension control panel's
 * picker do (`.pill-position-marker` in `ui/options.css`). A drag on the pill during a run saves
 * its edge as well.
 */
@Composable
internal fun PillPositionPicker(selected: String, select: (String) -> Unit) {
    val chosen = PillPosition.of(selected)
    val dark = colors.background.luminance() < .5f
    val look = if (dark) PickerLook.DARK else PickerLook.LIGHT
    val shape = RoundedCornerShape(18.dp)
    Column {
        Text(SettingsCopy.PILL)
        Text(SettingsCopy.PILL_HINT, Modifier.padding(top = 4.dp),
            fontSize = 12.sp, color = colors.onSurfaceVariant)
        Column(
            Modifier.padding(top = 12.dp).size(104.dp, 200.dp).clip(shape)
                .border(1.dp, look.borderStrong, shape).background(look.elevated).selectableGroup(),
        ) {
            StatusBar(look)
            PillPosition.entries.forEach { position ->
                Slot(position, position == chosen, look) { select(position.key) }
            }
            HomeHandle(look)
        }
        Text(SettingsCopy.edge(chosen), Modifier.padding(top = 8.dp), fontSize = 13.sp, color = colors.onSurfaceVariant)
    }
}

/** The edge a pill docks at, for Compose layouts that follow it. */
internal fun PillPosition.alignment(): Alignment = if (top) Alignment.TopCenter else Alignment.BottomCenter

/** The phone's status bar: the clock, the camera and the battery, as faint marks. */
@Composable
private fun StatusBar(look: PickerLook) {
    Canvas(Modifier.fillMaxWidth().height(14.dp)) {
        val unit = 1.dp.toPx()
        val middle = 7 * unit
        drawRoundRect(look.borderStrong, Offset(12 * unit, middle - 1.5f * unit), Size(10 * unit, 3 * unit), CornerRadius(1.5f * unit))
        drawCircle(look.borderStrong, 2.5f * unit, Offset(size.width / 2, middle))
        drawRoundRect(look.borderStrong, Offset(size.width - 20 * unit, middle - 1.5f * unit), Size(8 * unit, 3 * unit), CornerRadius(1.5f * unit))
    }
}

/** The gesture handle at the foot of the screen. */
@Composable
private fun HomeHandle(look: PickerLook) {
    Canvas(Modifier.fillMaxWidth().height(12.dp)) {
        val unit = 1.dp.toPx()
        drawRoundRect(look.borderStrong, Offset(size.width / 2 - 14 * unit, 5 * unit), Size(28 * unit, 3 * unit), CornerRadius(1.5f * unit))
    }
}

/** One half of the phone: the whole half is the target, and its marker sits at that edge. */
@Composable
private fun ColumnScope.Slot(position: PillPosition, chosen: Boolean, look: PickerLook, select: () -> Unit) {
    Box(
        Modifier.weight(1f).fillMaxWidth()
            .selectable(chosen, onClick = select, role = Role.RadioButton)
            .semantics { contentDescription = SettingsCopy.edge(position) }
            .padding(vertical = 6.dp),
        contentAlignment = position.alignment(),
    ) {
        Marker(chosen, look)
    }
}

/**
 * One edge's marker: a dashed outline, or for the chosen edge the miniature pill, which grows over
 * 250 ms. Its status line steps and its light pings, twice over two seconds each (`pill-position-step`
 * and `pill-position-ping`). With animations off it holds still.
 */
@Composable
private fun Marker(chosen: Boolean, look: PickerLook) {
    val still = !ValueAnimator.areAnimatorsEnabled()
    val grow = if (still) snap<androidx.compose.ui.unit.Dp>() else tween(250, easing = { CssMotion.EASE.at(it) })
    val width by animateDpAsState(if (chosen) 64.dp else 44.dp, grow, label = "marker-width")
    val height by animateDpAsState(if (chosen) 26.dp else 18.dp, grow, label = "marker-height")
    val cycle = remember { Animatable(0f) }
    LaunchedEffect(chosen, still) {
        cycle.snapTo(0f)
        if (chosen && !still) cycle.animateTo(2f, tween(4_000, easing = LinearEasing))
    }
    Canvas(Modifier.size(width, height)) {
        val unit = 1.dp.toPx()
        if (!chosen) {
            val dash = PathEffect.dashPathEffect(floatArrayOf(3 * unit, 3 * unit))
            drawRoundRect(look.gray400, Offset(unit / 2, unit / 2), Size(size.width - unit, size.height - unit),
                CornerRadius(size.height / 2), Stroke(unit, pathEffect = dash))
            return@Canvas
        }
        val radius = 12 * unit
        drawRoundRect(look.ink, cornerRadius = CornerRadius(radius))
        drawRoundRect(look.primary, Offset(unit / 2, unit / 2), Size(size.width - unit, size.height - unit),
            CornerRadius(radius - unit / 2), Stroke(unit))
        // Inside the 1 px border: the header line, the stepping status line, and the light.
        val inner = size.width - 2 * unit
        drawRoundRect(look.gray100, Offset(unit + 8 * unit, unit + 6 * unit), Size(inner * .3f, 3 * unit), CornerRadius(1.5f * unit))
        val p = cycle.value.let { if (it >= 2f || it <= 0f) 0f else it % 1f }
        drawRoundRect(look.gray400, Offset(unit + 8 * unit, size.height - unit - 8 * unit),
            Size(inner * .56f * PickerMotion.step(p), 2 * unit), CornerRadius(unit))
        val centre = Offset(size.width - unit - 8 * unit - 2.5f * unit, unit + 5 * unit + 2.5f * unit)
        if (cycle.value > 0f && cycle.value < 2f) {
            val ping = PickerMotion.ping(p)
            if (ping.second > 0f) drawCircle(look.glow.copy(alpha = look.glow.alpha * ping.second), 2.5f * unit + ping.first * unit, centre)
        }
        drawCircle(look.primary, 2.5f * unit, centre)
    }
}

/** The marker's two keyframe animations, as functions of one iteration's progress. */
internal object PickerMotion {
    /** `pill-position-step`: 1 to 25%, down to 0.65 by 50%, held to 75%, back to 1, ease-in-out per step. */
    fun step(p: Float): Float = when {
        p < .25f -> 1f
        p < .5f -> CssMotion.lerp(1f, .65f, CssMotion.EASE_IN_OUT.at((p - .25f) / .25f))
        p < .75f -> .65f
        else -> CssMotion.lerp(.65f, 1f, CssMotion.EASE_IN_OUT.at((p - .75f) / .25f))
    }

    /** `pill-position-ping`: a ring spreading 0 to 4 px while it fades out by 45%, ease-out; then none. Spread and strength. */
    fun ping(p: Float): Pair<Float, Float> {
        if (p >= .45f) return 4f to 0f
        val e = CssMotion.EASE_OUT.at(p / .45f)
        return 4f * e to 1f - e
    }
}

/** The product tokens the picker draws with (`design/fsb/tokens/product-surface.css`). */
private class PickerLook(val elevated: Color, val ink: Color, val borderStrong: Color) {
    val primary = orange
    val glow = Color(0x66FF6B35)
    val gray100 = Color(0xFFF5F1ED)
    val gray400 = Color(0xFFA79383)

    companion object {
        val LIGHT = PickerLook(Color.White, Color(0xFF201917), Color(0x29291D14))
        val DARK = PickerLook(Color(0xFF0D0D0D), Color.Black, Color(0x24FFFFFF))
    }
}
