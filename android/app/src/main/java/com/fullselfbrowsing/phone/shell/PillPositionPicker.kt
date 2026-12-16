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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.PillPosition

/**
 * Where the agent's status pill docks: six radio targets laid out as the screen they control, the
 * extension control panel's picker (`.pill-position-picker` in `ui/options.css`). The chosen slot
 * shows a miniature pill whose status line steps and whose light pings twice. A drag on the pill
 * during a run saves its slot as well.
 */
@Composable
internal fun PillPositionPicker(selected: String, select: (String) -> Unit) {
    val chosen = PillPosition.of(selected)
    val dark = colors.background.luminance() < .5f
    val look = if (dark) PickerLook.DARK else PickerLook.LIGHT
    Column {
        Text("Pill position", fontWeight = FontWeight.SemiBold)
        Text("Choose a position, or drag the pill during a run.", Modifier.padding(top = 8.dp),
            fontSize = 12.sp, color = colors.onSurfaceVariant)
        Column(
            Modifier.padding(top = 12.dp).widthIn(max = 304.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp))
                .border(1.dp, look.borderStrong, RoundedCornerShape(12.dp)).background(look.elevated),
        ) {
            Toolbar(look)
            Column(Modifier.selectableGroup().padding(horizontal = 8.dp)) {
                listOf(PillPosition.entries.take(3), PillPosition.entries.drop(3)).forEachIndexed { row, positions ->
                    if (row > 0) Spacer(Modifier.height(12.dp))
                    Row(Modifier.fillMaxWidth()) {
                        positions.forEach { position ->
                            Slot(position, position == chosen, look) { select(position.key) }
                        }
                    }
                }
            }
        }
        Text(chosen.label, Modifier.padding(top = 8.dp), fontSize = 13.sp, color = colors.onSurfaceVariant)
    }
}

/** The corner or edge centre a slot names, for Compose layouts that follow the pill. */
internal fun PillPosition.alignment(): Alignment = when (this) {
    PillPosition.TOP_LEFT -> Alignment.TopStart
    PillPosition.TOP_CENTER -> Alignment.TopCenter
    PillPosition.TOP_RIGHT -> Alignment.TopEnd
    PillPosition.BOTTOM_LEFT -> Alignment.BottomStart
    PillPosition.BOTTOM_CENTER -> Alignment.BottomCenter
    PillPosition.BOTTOM_RIGHT -> Alignment.BottomEnd
}

/** The miniature's top strip: three dots and a bar, as the extension's miniature browser has. */
@Composable
private fun Toolbar(look: PickerLook) {
    // 18 px tall with its 1 px bottom border inside, as `box-sizing: border-box` lays it out.
    Canvas(Modifier.fillMaxWidth().height(18.dp).background(look.muted)) {
        val unit = 1.dp.toPx()
        val strip = 17 * unit
        for (i in 0..2) drawCircle(look.borderStrong, 2 * unit, Offset((8 + 2 + 6 * i) * unit, strip / 2))
        val inner = size.width - 16 * unit
        drawRoundRect(look.borderSubtle, Offset(32 * unit, strip / 2 - 2.5f * unit), Size(inner * .42f, 5 * unit),
            CornerRadius(2.5f * unit))
        drawRect(look.borderSubtle, Offset(0f, strip), Size(size.width, unit))
    }
}

@Composable
private fun RowScope.Slot(position: PillPosition, chosen: Boolean, look: PickerLook, select: () -> Unit) {
    Box(
        Modifier.weight(1f).heightIn(min = 44.dp)
            .selectable(chosen, onClick = select, role = Role.RadioButton)
            .semantics { contentDescription = position.label }
            .padding(vertical = 8.dp),
        contentAlignment = position.alignment(),
    ) {
        Marker(chosen, look)
    }
}

/**
 * One slot's marker: a dashed outline, or for the chosen slot the miniature pill, which grows over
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

/** The picker's two keyframe animations, as functions of one iteration's progress. */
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
private class PickerLook(
    val elevated: Color, val muted: Color, val ink: Color, val borderStrong: Color, val borderSubtle: Color,
) {
    val primary = orange
    val glow = Color(0x66FF6B35)
    val gray100 = Color(0xFFF5F1ED)
    val gray400 = Color(0xFFA79383)

    companion object {
        val LIGHT = PickerLook(Color.White, Color(0xFFF8F4EF), Color(0xFF201917), Color(0x29291D14), Color(0x1A291D14))
        val DARK = PickerLook(Color(0xFF0D0D0D), Color(0xFF121212), Color.Black, Color(0x24FFFFFF), Color(0x14FFFFFF))
    }
}
