package com.fullselfbrowsing.phone.shell

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.absolutePadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.dismiss
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import com.fullselfbrowsing.phone.indicator.CssMotion
import kotlin.math.max
import kotlin.math.roundToInt

/*
 * The Settings menus and confirms, as the design draws them (D-10, D-35, D-36): a menu is a popup under its row
 * (`SettingsTimeout.html` lines 77-99) and a confirm is a panel over the whole control panel (`SettingsUnpair.html`
 * lines 133-141). Material gives behaviour only: the popup window, selection, focus and Back. Their look is the
 * design's, from SettingsParts.kt and [settingsPalette].
 */

/**
 * Where a menu [popup] wide and high opens for its row at [anchor], in a [window] of that size, all in px at [density]
 * px per dp (UI-SPEC "Menu", D-10):
 * - left to right, its end is 10 dp in from the row's end (`right: 10px`): x is the row's right less 10 dp less the
 *   menu's width, 232 dp; right to left ([rtl]), its start is 10 dp in from the row's start;
 * - its top is 46 dp below the row's top (`top: 46px`);
 * - near the window's foot, where that would pass the bottom, it opens above its row instead (UD-20, Pitfall 11): the
 *   drop is mirrored about the row, so its bottom is 46 dp above the row's bottom and it covers as much of the row
 *   from above as it would have from below;
 * - it is kept inside the window, at the top or start edge when it is taller or wider than the window.
 */
internal fun menuPosition(anchor: IntRect, window: IntSize, popup: IntSize, rtl: Boolean, density: Float): IntOffset {
    fun px(length: Dp): Int = (length.value * density).roundToInt()
    val inset = px(SettingsSizes.MENU_END)
    val drop = px(SettingsSizes.MENU_TOP)
    val x = if (rtl) anchor.left + inset else anchor.right - inset - popup.width
    val below = anchor.top + drop
    val y = if (below + popup.height <= window.height) below else anchor.bottom - drop - popup.height
    return IntOffset(x.coerceIn(0, max(0, window.width - popup.width)), y.coerceIn(0, max(0, window.height - popup.height)))
}

/**
 * The room a menu's popup keeps around the menu for its shadow, in px, so the popup's window does not cut the shadow
 * off: the blur on each side, less the offset on the side the shadow leaves and plus it on the side it falls to. For the
 * design's `0 10px 30px` it is 30 at the sides, 20 above and 40 below, where the shadow has faded to nothing.
 */
private class ShadowRoom(val left: Int, val top: Int, val right: Int, val bottom: Int)

/** Opens the menu under its row through [menuPosition], allowing for the popup's [room] around the menu. */
private class UnderRow(private val density: Float, private val room: ShadowRoom) : PopupPositionProvider {
    /** Whether the menu last opened above its row, so its entrance grows from the edge nearest the row. */
    var above by mutableStateOf(false)
        private set

    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection,
        popupContentSize: IntSize): IntOffset {
        val menu = IntSize(popupContentSize.width - room.left - room.right, popupContentSize.height - room.top - room.bottom)
        val at = menuPosition(anchorBounds, windowSize, menu, layoutDirection == LayoutDirection.Rtl, density)
        above = at.y < anchorBounds.top + (SettingsSizes.MENU_TOP.value * density).roundToInt()
        return IntOffset(at.x - room.left, at.y - room.top)
    }
}

/**
 * A row that opens a menu (`<button aria-haspopup="menu">`, `SettingsTimeout.html` lines 68-76): [title], then the
 * [label] of [value] and the chevron-down at its end. TalkBack reads a drop-down list named by the title, with the value
 * as its state (D-30). A tap opens [SettingsMenu] of [choices] under the row; choosing one calls [select] and closes it.
 * One that [waits] for another row to be set fades while it is not [enabled], as [SettingsRow]'s does.
 */
@Composable
internal fun <T> MenuRow(
    title: String,
    value: T,
    choices: List<T>,
    label: (T) -> String,
    note: (T) -> String? = { null },
    enabled: Boolean = true,
    waits: Boolean = false,
    select: (T) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    // The menu's popup is anchored to this box, which is the row.
    Box {
        SettingsRow(title, enabled = enabled, waits = waits, role = Role.DropdownList, stateText = label(value), onClick = { open = true }) {
            RowValue(label(value), said = false)
        }
        if (open) SettingsMenu(title, value, choices, label, note, select) { open = false }
    }
}

/**
 * The menu (`role="menu"`, `SettingsTimeout.html` lines 77-99): a popup under its row, placed by [menuPosition], that
 * takes Back and a tap outside it to close ([dismiss]). It is 232 wide, padding 6 above and below, radius 12, a 1 dp
 * `menuBorder` on `menuSurface`, with the design's blurred `menuShadow` rather than an elevation. It comes in with the
 * `pop`: alpha 0 to 1 and scale .94 to 1 over [SettingsMotion.MENU_POP], from 90% along its top, 10% in right to left
 * (D-36), at once when calm, and it leaves at once (UD-9). TalkBack reads a pane named [title], radio items in a group,
 * and a dismiss action, "Close the menu".
 */
@Composable
internal fun <T> SettingsMenu(
    title: String,
    value: T,
    choices: List<T>,
    label: (T) -> String,
    note: (T) -> String?,
    select: (T) -> Unit,
    dismiss: () -> Unit,
) {
    val palette = settingsPalette()
    val density = LocalDensity.current
    val shadow = palette.menuShadow
    val room = with(density) {
        ShadowRoom((shadow.blur - shadow.x).coerceAtLeast(0.dp).roundToPx(), (shadow.blur - shadow.y).coerceAtLeast(0.dp).roundToPx(),
            (shadow.blur + shadow.x).coerceAtLeast(0.dp).roundToPx(), (shadow.blur + shadow.y).coerceAtLeast(0.dp).roundToPx())
    }
    val placing = remember(density, room.left, room.top, room.right, room.bottom) { UnderRow(density.density, room) }
    val close by rememberUpdatedState(dismiss)
    val calm = rememberCalm()
    val corner = RoundedCornerShape(SettingsSizes.CARD_RADIUS)
    Popup(popupPositionProvider = placing, onDismissRequest = dismiss, properties = PopupProperties(focusable = true)) {
        val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
        val since = remember { mutableLongStateOf(0L) }
        LaunchedEffect(Unit) {
            val start = withFrameMillis { it }
            while (since.longValue < SettingsMotion.MENU_POP.durationMs) withFrameMillis { since.longValue = it - start }
        }
        // The shadow's room is outside the menu, where the design's page is: a tap there closes the menu.
        Box(Modifier.pointerInput(Unit) { detectTapGestures { close() } }.absolutePadding(
            with(density) { room.left.toDp() }, with(density) { room.top.toDp() },
            with(density) { room.right.toDp() }, with(density) { room.bottom.toDp() })) {
            Column(
                Modifier
                    .graphicsLayer {
                        val f = CssMotion.once(since.longValue, SettingsMotion.MENU_POP.ms(calm), SettingsMotion.MENU_POP.curve) ?: 1f
                        alpha = f
                        scaleX = CssMotion.lerp(SettingsMotion.MENU_FROM_SCALE, 1f, f)
                        scaleY = scaleX
                        transformOrigin = TransformOrigin(if (rtl) 1f - SettingsMotion.MENU_ORIGIN_X else SettingsMotion.MENU_ORIGIN_X,
                            if (placing.above) 1f else 0f)
                    }
                    .obShadow(shadow, SettingsSizes.CARD_RADIUS)
                    .width(SettingsSizes.MENU_WIDTH)
                    // The menu itself is not the page: a tap between its items leaves it open.
                    .pointerInput(Unit) { detectTapGestures { } }
                    .background(palette.menuSurface, corner)
                    .border(1.dp, palette.menuBorder, corner)
                    .padding(1.dp)
                    .padding(vertical = SettingsSizes.MENU_PAD_V)
                    .semantics {
                        paneTitle = title
                        this.dismiss(SettingsCopy.CLOSE_MENU) { close(); true }
                    }
                    .selectableGroup(),
            ) {
                for (choice in choices) MenuItem(label(choice), note(choice), choice == value) {
                    // Saved at once, and the menu closes (UI-SPEC "Menu").
                    select(choice)
                    close()
                }
            }
        }
    }
}

/**
 * A menu item (`role="menuitemradio"`, `SettingsTimeout.html` lines 80-87 and `SettingsDetail.html` lines 78-85): at
 * least 48 high, or 56 with a [note], padding 6 and 14, gap 12; a 16-wide box with the 12.3 x 14 check, then [title] at
 * 15/21 weight 500 and the note at 13/18 muted 2 below. It is a radio button with the wash, and TalkBack reads its title
 * and note as one, with its selected state.
 */
@Composable
internal fun MenuItem(title: String, note: String?, chosen: Boolean, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    Row(
        Modifier.fillMaxWidth()
            .heightIn(min = if (note == null) 48.dp else SettingsSizes.ROW_MIN)
            .pressedWash(source, RectangleShape)
            .settingsFocusRing(source)
            .selectable(chosen, source, indication = null, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RowCheck(chosen, DpSize(12.3.dp, 14.dp), rememberCalm(), Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = settingsText(15.sp, 21.sp, FontWeight.Medium, .1.sp, color = colors.onSurface))
            if (note != null) Text(note, Modifier.padding(top = 2.dp),
                style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = colors.onSurfaceVariant))
        }
    }
}

/**
 * A confirm (`SettingsUnpair.html` lines 133-141; D-10, D-35), drawn over the whole panel, the tab bar included, through
 * [OverPanel], whose panel then takes no taps and is hidden from TalkBack. A `scrim` fills it, and Back or a tap on the
 * scrim [cancel]s (UD-8). The panel is centred: 320 wide, or the width less 32 on a narrower phone (UD-8), padding 24,
 * radius 28, `dialogSurface`. The [title] is 24/32 weight 400 in the ink, 16 above the [body] at 14/20 muted; 24 below,
 * the buttons wrap to the end, 8 apart: Cancel in the accent first, then [action] in [dangerHue]. Each is 40 high with 4
 * above and below, at least 58 wide, padding 0 and 12, radius 24, unfilled, with the wash. Confirming calls [confirm];
 * the caller closes the panel and runs the action. Nothing moves (UD-9). TalkBack reads a pane named [title], and focus
 * moves to Cancel when it opens. A question that deletes nothing gives its own [tone] and [refusal].
 */
@Composable
internal fun ConfirmPanel(
    title: String,
    body: String,
    action: String,
    tone: Color = dangerHue(),
    refusal: String = SettingsCopy.CANCEL,
    cancel: () -> Unit,
    confirm: () -> Unit,
) = OverPanel {
    val palette = settingsPalette()
    val leave by rememberUpdatedState(cancel)
    val first = remember { FocusRequester() }
    BackHandler { leave() }
    LaunchedEffect(Unit) { first.requestFocus() }
    BoxWithConstraints(
        Modifier.fillMaxSize().background(palette.scrim).pointerInput(Unit) { detectTapGestures { leave() } },
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier.width(min(SettingsSizes.CONFIRM_WIDTH, (maxWidth - 32.dp).coerceAtLeast(0.dp)))
                // A tap on the panel is not a tap on the scrim.
                .pointerInput(Unit) { detectTapGestures { } }
                .background(palette.dialogSurface, RoundedCornerShape(SettingsSizes.CONFIRM_RADIUS))
                .padding(SettingsSizes.CONFIRM_PADDING)
                .semantics { paneTitle = title },
        ) {
            Text(title, Modifier.padding(bottom = 16.dp).semantics { heading() },
                style = settingsText(24.sp, 32.sp, color = colors.onSurface))
            Text(body, style = settingsText(14.sp, 20.sp, spacing = .2.sp, color = colors.onSurfaceVariant))
            FlowRow(Modifier.fillMaxWidth().padding(top = 24.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                ConfirmButton(refusal, colors.primary, Modifier.focusRequester(first), cancel)
                ConfirmButton(action, tone, Modifier, confirm)
            }
        }
    }
}

/** One of a confirm's two text buttons (`SettingsUnpair.html` lines 137-138), with the wash at radius 24 (UD-8). */
@Composable
private fun ConfirmButton(label: String, color: Color, modifier: Modifier, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    Box(
        modifier
            .padding(vertical = 4.dp)
            .heightIn(min = 40.dp)
            .widthIn(min = 58.dp)
            .pressedWash(source, RoundedCornerShape(24.dp))
            .settingsFocusRing(source)
            .clickable(source, indication = null, role = Role.Button, onClick = onClick)
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, style = settingsText(14.sp, 20.sp, FontWeight.Medium, .1.sp, color = color, align = TextAlign.Center))
    }
}
