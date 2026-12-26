package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldDecorator
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.Keyframes
import com.fullselfbrowsing.phone.record.UsageMeter
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/*
 * The Price as page (D-21; `SettingsPriceAs.html`, `SettingsPriceLoading.html`): a search field, then one card of every
 * model the usage meter prices, each agent's default first, with a check on the chosen one. A tap saves and goes back.
 * While the meter installs the page shows the design's skeleton. The list is the meter's own table at run time, not the
 * design's snapshot.
 */

/** One row of the Price as list: [id] null for each agent's default, its [title], and the id as its [note], if any. */
internal data class PriceAsEntry(val id: String?, val title: String, val note: String?)

/**
 * The Price as list for [query]: each agent's default ([defaultLabel], no note) first; then a [stored] model the table
 * does not price, by its id and with no note, so it can still be seen and changed (UD-12); then each of [models], under
 * its [name] with its id as the note. A row stays when its title and id, lower-cased, hold the trimmed, lower-cased
 * query; the default row is found by its own words. A blank query keeps every row.
 */
internal fun priceAsRows(
    models: List<String>,
    stored: String?,
    query: String,
    name: (String) -> String,
    defaultLabel: String,
): List<PriceAsEntry> {
    val all = buildList {
        add(PriceAsEntry(null, defaultLabel, null))
        if (stored != null && stored !in models) add(PriceAsEntry(stored, stored, null))
        for (model in models) add(PriceAsEntry(model, name(model), model))
    }
    val find = query.trim().lowercase()
    if (find.isEmpty()) return all
    return all.filter { entry -> listOfNotNull(entry.title, entry.id).joinToString(" ").lowercase().contains(find) }
}

/**
 * Price as (D-21). The meter reads its store and prunes when it installs, so it is installed here only off the main
 * thread, as the old dialog did; until it is in and the stored model is read ([savedPriceAs]), the field is disabled and
 * the list is the skeleton. A tap saves through `UsageMeter.savePriceAs` on IO, which may wait for the meter's install,
 * and then goes back. The save is started before the tap's frame ends and is not cancelled when the page leaves; a page
 * that has already left does not go back a second time.
 */
@Composable
internal fun PriceAsPage(status: String, scroll: ScrollState, back: () -> Unit) {
    val context = LocalContext.current
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val meter = produceState(UsageMeter.current) { value = withContext(Dispatchers.IO) { UsageMeter.install(context) } }.value
    val (read, stored) = savedPriceAs()
    // Saveable: rememberTextFieldState keeps the query through a rotation or a language change.
    val search = rememberTextFieldState()
    val query = search.text.toString()
    // One tap goes back once, however quickly a second row is tapped after it.
    var leaving by remember { mutableStateOf(false) }

    SettingsPage(status, SettingsCopy.PRICE_AS, back, scroll) {
        SearchField(search, enabled = meter != null && read)
        if (meter == null || !read) {
            LoadingRows(PRICE_SKELETON)
        } else {
            val models = remember(meter) { meter.pricing.models() }
            val rows = priceAsRows(models, stored, query, OverviewCopy::modelName, SettingsCopy.EACH_AGENT_DEFAULT)
            SettingsCard(Modifier.selectableGroup()) {
                // The query stays in the field to edit.
                if (rows.isEmpty()) EmptyRow(SettingsCopy.NO_MATCHING_MODELS)
                rows.forEachIndexed { at, row ->
                    key(row.id) {
                        // A divider before each row but the first (`margin-top: -1px` under `overflow: hidden`).
                        if (at > 0) CardDivider()
                        RadioRow(row.title, row.note, selected = row.id == stored, noteMono = true) {
                            if (!leaving) {
                                leaving = true
                                scope.launch(start = CoroutineStart.UNDISPATCHED) {
                                    withContext(NonCancellable + Dispatchers.IO) { UsageMeter.savePriceAs(app, row.id) }
                                    back()
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * The search field (`SettingsPriceAs.html` lines 52-57): 48 high, a 1 dp `outlineVariant` border, radius 12, the raised
 * colour, the text at 15/24 with letter spacing 0.1 from 44 inside the border to 16 before its end, and the placeholder
 * muted. The 16 x 16 magnifier sits at 16 from the start and the top, hidden from TalkBack. While it has focus, from a
 * touch too, it shows the 2 dp accent ring 2 inside its edge (`.find:focus`). It is one line with the keyboard's Search
 * key, which closes the keyboard, since the list follows each keystroke. Nothing focuses it when the page opens (UD-21).
 * TalkBack reads an edit text named [label], "Search models" here.
 */
@Composable
internal fun SearchField(search: TextFieldState, enabled: Boolean, label: String = SettingsCopy.SEARCH_MODELS) {
    val source = remember { MutableInteractionSource() }
    val focus = LocalFocusManager.current
    val corner = RoundedCornerShape(SettingsSizes.CARD_RADIUS)
    val text = settingsText(15.sp, 24.sp, spacing = .1.sp, color = colors.onSurface)
    BasicTextField(
        state = search,
        modifier = Modifier.fillMaxWidth().height(48.dp).semantics { contentDescription = label },
        enabled = enabled,
        textStyle = text,
        keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Search),
        onKeyboardAction = { focus.clearFocus() },
        lineLimits = TextFieldLineLimits.SingleLine,
        interactionSource = source,
        cursorBrush = SolidColor(colors.onSurface),
        decorator = TextFieldDecorator { field ->
            Box(
                Modifier.fillMaxSize()
                    .background(colors.surfaceVariant, corner)
                    .border(1.dp, colors.outlineVariant, corner)
                    .settingsFocusRing(source, corner, always = true)
                    .padding(1.dp),
            ) {
                Icon(painterResource(R.drawable.ic_magnifier), null,
                    Modifier.padding(start = 15.dp, top = 15.dp).size(16.dp), tint = colors.onSurfaceVariant)
                Box(Modifier.fillMaxSize().padding(start = 44.dp, end = 16.dp), contentAlignment = Alignment.CenterStart) {
                    if (search.text.isEmpty()) {
                        Text(label, Modifier.clearAndSetSemantics {}, maxLines = 1,
                            style = text.copy(color = colors.onSurfaceVariant))
                    }
                    field()
                }
            }
        },
    )
}

/** The skeleton's bar widths in dp, row by row: the top bar's, then the bottom bar's (`SettingsPriceLoading.html`). */
internal val PRICE_SKELETON = listOf(140 to 96, 118 to 104, 126 to 112, 118 to 104, 132 to 104, 118 to 104, 118 to 104, 126 to 112)

/** `@keyframes hush{50%{opacity:.45}}` under `ease-in-out`, which CSS applies to each half. */
private val HUSH = Keyframes(floatArrayOf(0f, .5f, 1f), floatArrayOf(1f, SettingsMotion.HUSH_LOW_ALPHA, 1f), CssMotion.EASE_IN_OUT)

/**
 * The alpha of skeleton row [row] [elapsedMs] into the pulse: `hush 1.4s ease-in-out infinite`, row n delayed by
 * `-0.12s` times n, so each row's cycle runs [SettingsMotion.HUSH_STEP_MS] ahead of the row above.
 */
internal fun hushAlpha(row: Int, elapsedMs: Long): Float {
    val into = Math.floorMod(elapsedMs + row * SettingsMotion.HUSH_STEP_MS, SettingsMotion.HUSH_MS)
    return HUSH.at(into.toFloat() / SettingsMotion.HUSH_MS)
}

/**
 * The loading card (`SettingsPriceLoading.html`): a row for each of [bars], eight here, each at least 64
 * high with padding 10 and 16 and divided 16 to 16, of two raised bars 8 apart, 12 high with radius 6 over 9 high with radius 5. Each row pulses ([hushAlpha]) and
 * stands at 1 under reduced motion. The frame clock is read only where the rows are drawn. TalkBack hears "Loading
 * models" once, politely; the bars are hidden.
 */
@Composable
internal fun LoadingRows(bars: List<Pair<Int, Int>>) {
    val calm = rememberCalm()
    val since = remember { mutableLongStateOf(0L) }
    LaunchedEffect(calm) {
        if (calm) return@LaunchedEffect
        val start = withFrameMillis { it }
        while (true) withFrameMillis { since.longValue = it - start }
    }
    SettingsCard(Modifier.clearAndSetSemantics {
        contentDescription = SettingsCopy.LOADING_MODELS
        liveRegion = LiveRegionMode.Polite
    }) {
        bars.forEachIndexed { row, (top, bottom) ->
            if (row > 0) CardDivider()
            Box(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 10.dp),
                contentAlignment = Alignment.CenterStart) {
                Column(Modifier.graphicsLayer { alpha = if (calm) 1f else hushAlpha(row, since.longValue) },
                    verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Spacer(Modifier.size(top.dp, 12.dp).background(colors.surfaceVariant, RoundedCornerShape(6.dp)))
                    Spacer(Modifier.size(bottom.dp, 9.dp).background(colors.surfaceVariant, RoundedCornerShape(5.dp)))
                }
            }
        }
    }
}
