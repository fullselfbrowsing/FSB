package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.password
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** FSB's digit box (decision 0022): 44 by 52 dp at most, radius 12, a 2 dp border. */
private const val BOX_WIDTH = 44f
private const val BOX_HEIGHT = 52f
private val boxShape = RoundedCornerShape(12.dp)
private val ringShape = RoundedCornerShape(15.dp)

/**
 * FSB's PIN digit boxes over one hidden text field with the number-password keyboard (decision 0022). Input is
 * filtered to digits and cut to [length], so a pasted PIN replaces the row from the first box. [onFull] fires only on
 * the change that fills the row. The boxes shrink to share the width on a narrow phone, keeping their 44 by 52 shape.
 * A press anywhere on the row focuses the field. TalkBack reads the field by [label] as a password, and each box as
 * "Digit N of M". The value lives in the caller's plain remember, never a saveable one.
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
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    var focused by remember { mutableStateOf(false) }
    BasicTextField(
        value = value,
        onValueChange = { raw ->
            val next = raw.filter { it in '0'..'9' }.take(length)
            if (next != value) {
                onValueChange(next)
                if (next.length == length && value.length < length) onFull(next)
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
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    repeat(length) { index ->
                        val filled = index < value.length
                        val active = focused && index == value.length.coerceAtMost(length - 1)
                        val ring = if (active) orange.copy(alpha = .14f) else Color.Transparent
                        Box(
                            Modifier.weight(1f, fill = false)
                                .widthIn(max = (BOX_WIDTH + 6).dp)
                                .aspectRatio((BOX_WIDTH + 6) / (BOX_HEIGHT + 6))
                                .border(3.dp, ring, ringShape)
                                .padding(3.dp)
                                .border(2.dp, if (filled || active) orange else colors.outlineVariant, boxShape)
                                .semantics { contentDescription = "Digit ${index + 1} of $length" },
                            contentAlignment = Alignment.Center,
                        ) {
                            if (filled) Text("•", fontFamily = mono, fontSize = 24.sp, color = colors.onSurface)
                        }
                    }
                }
            }
        },
    )
}
