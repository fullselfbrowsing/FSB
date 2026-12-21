package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.password
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** FSB's digit box (decision 0022): 44 by 52 dp at most, radius 12, a 2 dp border. */
private const val BOX_WIDTH = 44f
private const val BOX_HEIGHT = 52f
private const val GAP = 6
private val boxShape = RoundedCornerShape(12.dp)

/** The focus ring, 3 dp wide just outside the active box, with a 15 dp outer radius. Drawn, so it takes no room. */
private const val RING = 3f
private const val RING_RADIUS = 15f

/**
 * The row after one change to the hidden field: digits only, at most [length]. A change that adds more than one
 * character at the end, a paste, keeps only what it added, so pasting 654321 into a row holding 12 gives 654321, not
 * 126543 spending a counted try on a PIN nobody typed. Typing one digit, deleting, or a paste over a selection is
 * taken as the field now reads.
 */
internal fun pinInput(value: String, raw: String, length: Int): String {
    val added = if (raw.length > value.length + 1 && raw.startsWith(value)) raw.removePrefix(value) else raw
    return added.filter { it in '0'..'9' }.take(length)
}

/**
 * What the row holds as of the last change, which can be ahead of the last frame drawn. Digits typed faster than the
 * screen draws arrive as changes to a text the composition has not seen yet; compared with the drawn value, two of them
 * would read as a paste and replace the row, losing the digits before them (phase 11, step 8).
 */
internal class PinTyping(var value: String) {
    /** The row after the field reads [raw], or null when nothing changed. */
    fun change(raw: String, length: Int): String? {
        val next = pinInput(value, raw, length)
        if (next == value) return null
        value = next
        return next
    }
}

/**
 * FSB's PIN digit boxes over one hidden text field with the number-password keyboard (decision 0022). Input is
 * filtered to digits and cut to [length], and a paste replaces the row from the first box (pinInput). [onFull] fires
 * only on the change that fills the row. Every caller passes VaultLock.LENGTH, 6 (amendment 17): six boxes at 44 by 52 dp and
 * their gaps take 294 dp, which the tab has on a 360 dp phone. The boxes shrink to share the width, keeping their
 * shape, only as a guard: inside a panel on such a phone, or on a narrower one. The focus ring is drawn outside the
 * active box and takes no room. A press anywhere on the row focuses the field. TalkBack reads the field by [label] as
 * a password, and each box as "Digit N of M". The value lives in the caller's plain remember, never a saveable one.
 */
@Composable
internal fun PinBoxes(
    label: String,
    length: Int,
    value: String,
    onValueChange: (String) -> Unit,
    enabled: Boolean = true,
    onFull: (String) -> Unit = {},
) {
    val start = if (LocalLayoutDirection.current == LayoutDirection.Rtl) Alignment.End else Alignment.Start
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    var focused by remember { mutableStateOf(false) }
    val typing = remember { PinTyping(value) }
    // The caller may have cleared the row.
    SideEffect { typing.value = value }
    BasicTextField(
        value = value,
        onValueChange = { raw ->
            val before = typing.value
            val next = typing.change(raw, length)
            if (next != null) {
                onValueChange(next)
                if (next.length == length && before.length < length) onFull(next)
            }
        },
        modifier = Modifier.fillMaxWidth()
            .focusRequester(focus)
            .onFocusChanged { focused = it.isFocused }
            .semantics {
                contentDescription = label
                password()
            },
        enabled = enabled,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
        visualTransformation = PasswordVisualTransformation(),
        decorationBox = { innerTextField ->
            Box(
                Modifier.fillMaxWidth().alpha(if (enabled) 1f else .5f).pointerInput(enabled) {
                    detectTapGestures {
                        if (enabled) {
                            focus.requestFocus()
                            keyboard?.show()
                        }
                    }
                },
                contentAlignment = Alignment.CenterStart,
            ) {
                Box(Modifier.size(1.dp).alpha(0f)) { innerTextField() }
                // Digits fill from the left in every language.
                LeftToRight { Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(GAP.dp, start)) {
                    repeat(length) { index ->
                        val filled = index < value.length
                        val active = focused && index == value.length.coerceAtMost(length - 1)
                        Box(
                            Modifier.weight(1f, fill = false)
                                .widthIn(max = BOX_WIDTH.dp)
                                .aspectRatio(BOX_WIDTH / BOX_HEIGHT)
                                .drawBehind {
                                    if (active) {
                                        val half = (RING / 2).dp.toPx()
                                        drawRoundRect(
                                            color = orange.copy(alpha = .14f),
                                            topLeft = Offset(-half, -half),
                                            size = Size(size.width + 2 * half, size.height + 2 * half),
                                            cornerRadius = CornerRadius((RING_RADIUS - RING / 2).dp.toPx()),
                                            style = Stroke(width = RING.dp.toPx()),
                                        )
                                    }
                                }
                                .border(2.dp, if (filled || active) orange else colors.outlineVariant, boxShape)
                                .semantics { contentDescription = VaultCopy.digitOf(index + 1, length) },
                            contentAlignment = Alignment.Center,
                        ) {
                            if (filled) Text("•", fontFamily = mono, fontSize = 24.sp, color = colors.onSurface)
                        }
                    }
                } }
            }
        },
    )
}
