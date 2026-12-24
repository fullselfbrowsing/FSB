package com.fullselfbrowsing.phone.shell

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.unit.dp
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.CubicBezier

/**
 * The Settings design's colours that [FsbProductTheme] does not already hold (D-06, UI-SPEC "SettingsPalette"), one per
 * theme. Page, card, raised, ink, muted, the card border, accent, danger, warning and the tab bar's colours are read from
 * the theme and are not repeated here.
 *
 * Each value is held as the design's HTML writes it (`design/fsb/settings/html`), so SettingsParityTest finds it there
 * verbatim, and is read once with [cssColor]. The one exception is [traceGrid]: the HTML draws the grid's dots in a solid
 * colour under an `opacity` attribute, and this holds the two together as one `rgba`.
 */
@Immutable
internal class SettingsPalette private constructor(val css: Map<String, String>) {
    init {
        require(css.keys.toList() == NAMES) { "a Settings palette holds exactly ${NAMES.joinToString()}" }
    }

    /** The 1 dp divider inside a card (`Settings.html` line 84 and on, `height: 1px; ... background`). */
    val divider: Color = color("divider")
    /** The pressed wash on rows, Back, menu items, the card and the card button (`a.r:active`, line 13). */
    val pressed: Color = color("pressed")
    /** The menu's fill (`SettingsTimeout.html` line 79). */
    val menuSurface: Color = color("menuSurface")
    /** The menu's 1 dp border (`SettingsTimeout.html` line 79). */
    val menuBorder: Color = color("menuBorder")
    /** The menu's shadow, the same in both themes (`SettingsTimeout.html` line 79): y 10, blur 30, black .35. */
    val menuShadow: CssShadow = CssShadow.parse(MENU_SHADOW_CSS)
    /** The confirm panel (`SettingsUnpair.html` line 134): `#141414` dark, `#ece6f0` light (D-35). */
    val dialogSurface: Color = color("dialogSurface")
    /** The confirm's scrim, the same in both themes (`SettingsUnpair.html` line 133). */
    val scrim: Color = color("scrim")
    /** FsbSwitch off: its border (`.sw`, line 15). The off track is the theme's raised colour. */
    val switchOffBorder: Color = color("switchOffBorder")
    /** FsbSwitch off: its thumb (`.sw i`, line 16). */
    val switchOffThumb: Color = color("switchOffThumb")
    /** FsbSwitch on: its thumb (line 18). The on track and border are the accent. */
    val switchOnThumb: Color = color("switchOnThumb")
    /** The theme control's thumb border (`SettingsAppearance.html` line 55). Its fill is `secondaryContainer`. */
    val segmentThumbBorder: Color = color("segmentThumbBorder")
    /** A pill picture's border while not chosen (`.ph`, line 23). */
    val pictureBorder: Color = color("pictureBorder")
    /** A pill picture's fill (`.ph`, line 23). */
    val pictureFill: Color = color("pictureFill")
    /** A chosen pill picture's border, and the pill's stroke and dot inside every picture (line 26). */
    val pictureSelected: Color = color("pictureSelected")
    /** The camera dot and the home bar inside a pill picture (`SettingsAppearance.html` line 71). */
    val pictureMarks: Color = color("pictureMarks")
    /** The pill inside a picture (`SettingsAppearance.html` line 71). */
    val pillFill: Color = color("pillFill")
    /** The pill's upper, lighter bar (`SettingsAppearance.html` line 71). */
    val pillBarLight: Color = color("pillBarLight")
    /** The pill's lower, darker bar (`SettingsAppearance.html` line 71). */
    val pillBarDark: Color = color("pillBarDark")
    /** The connection card's trace box (`Settings.html` line 51). */
    val traceBox: Color = color("traceBox")
    /** The trace box's 1 dp inset ring (`Settings.html` line 51). */
    val traceRing: Color = color("traceRing")
    /** The trace's dot grid: `fill` with `opacity` .085 dark and .1 light (`Settings.html` line 53), held as one rgba. */
    val traceGrid: Color = color("traceGrid")
    /** The trace while bound: the base layer (`Settings.html` line 55). */
    val traceBoundBase: Color = color("traceBoundBase")
    /** The trace while bound: the head layer (`Settings.html` line 55). */
    val traceBoundHead: Color = color("traceBoundHead")
    /** The trace while reconnecting: the base layer (`SettingsReconnecting.html` line 55). */
    val traceWaitingBase: Color = color("traceWaitingBase")
    /** The trace while reconnecting: the head layer (`SettingsReconnecting.html` line 55). */
    val traceWaitingHead: Color = color("traceWaitingHead")
    /** The trace while disconnected: the base layer (`SettingsDisconnected.html` line 55). */
    val traceLostBase: Color = color("traceLostBase")
    /** The trace while disconnected: the head layer (`SettingsDisconnected.html` line 55). */
    val traceLostHead: Color = color("traceLostHead")
    /** The status dot while bound (`Settings.html` line 47). `Header()` keeps its own literal of the same green. */
    val statusBound: Color = color("statusBound")

    private fun color(name: String): Color = cssColor(css.getValue(name))

    companion object {
        /** Every colour a palette holds, in the order of UI-SPEC "SettingsPalette". */
        val NAMES: List<String> = listOf("divider", "pressed", "menuSurface", "menuBorder", "dialogSurface", "scrim",
            "switchOffBorder", "switchOffThumb", "switchOnThumb", "segmentThumbBorder", "pictureBorder", "pictureFill",
            "pictureSelected", "pictureMarks", "pillFill", "pillBarLight", "pillBarDark", "traceBox", "traceRing",
            "traceGrid", "traceBoundBase", "traceBoundHead", "traceWaitingBase", "traceWaitingHead", "traceLostBase",
            "traceLostHead", "statusBound")

        /** The menu's `box-shadow`, as `SettingsTimeout.html` line 79 writes it in both themes. */
        const val MENU_SHADOW_CSS = "0 10px 30px rgba(0,0,0,0.35)"

        /**
         * The muted Kill note's colour in light, as `SettingsAgentMutedLight.html` writes it: not `warningHue()`'s
         * `#d97706`. Dark has no constant: its note is `warningHue()` (`#e6b844`), read at the use site.
         */
        const val KILL_WARN_LIGHT_CSS = "#a14f04"
        val KILL_WARN_LIGHT: Color = cssColor(KILL_WARN_LIGHT_CSS)

        /** The dark pages: `Settings.html` and its siblings. */
        val Dark = SettingsPalette(mapOf(
            "divider" to "rgba(255,255,255,0.07)",
            "pressed" to "rgba(255,255,255,0.06)",
            "menuSurface" to "#1b1b1c",
            "menuBorder" to "rgba(255,255,255,0.14)",
            "dialogSurface" to "#141414",
            "scrim" to "rgba(0,0,0,0.6)",
            "switchOffBorder" to "#64748b",
            "switchOffThumb" to "#94a3b8",
            "switchOnThumb" to "#141110",
            "segmentThumbBorder" to "rgba(255,107,53,0.45)",
            "pictureBorder" to "rgba(255,255,255,0.16)",
            "pictureFill" to "#000000",
            "pictureSelected" to "#ff6b35",
            "pictureMarks" to "rgba(255,255,255,0.22)",
            "pillFill" to "#000000",
            "pillBarLight" to "#f5f1ed",
            "pillBarDark" to "#a79383",
            "traceBox" to "#000000",
            "traceRing" to "rgba(255,255,255,0.05)",
            "traceGrid" to "rgba(255,255,255,0.085)",
            "traceBoundBase" to "#ff6b35",
            "traceBoundHead" to "#ffd9c7",
            "traceWaitingBase" to "#94a3b8",
            "traceWaitingHead" to "#f1f5f9",
            "traceLostBase" to "#ef4444",
            "traceLostHead" to "#ffa3a3",
            "statusBound" to "#22c55e",
        ))

        /** The light pages: `SettingsLight.html` and its siblings. */
        val Light = SettingsPalette(mapOf(
            "divider" to "rgba(41,29,20,0.09)",
            "pressed" to "rgba(41,29,20,0.06)",
            "menuSurface" to "#ffffff",
            "menuBorder" to "rgba(0,0,0,0.12)",
            "dialogSurface" to "#ece6f0",
            "scrim" to "rgba(0,0,0,0.6)",
            "switchOffBorder" to "#8b7f77",
            "switchOffThumb" to "#8b7f77",
            "switchOnThumb" to "#ffffff",
            "segmentThumbBorder" to "rgba(175,64,22,0.4)",
            "pictureBorder" to "rgba(41,29,20,0.2)",
            "pictureFill" to "#ffffff",
            "pictureSelected" to "#ff6b35",
            "pictureMarks" to "rgba(41,29,20,0.24)",
            "pillFill" to "#201917",
            "pillBarLight" to "#f5f1ed",
            "pillBarDark" to "#a79383",
            "traceBox" to "#fbf6f1",
            "traceRing" to "rgba(41,29,20,0.06)",
            "traceGrid" to "rgba(41,29,20,0.1)",
            "traceBoundBase" to "#af4016",
            "traceBoundHead" to "#702508",
            "traceWaitingBase" to "#675d57",
            "traceWaitingHead" to "#1f1a17",
            "traceLostBase" to "#dc2626",
            "traceLostHead" to "#991b1b",
            "statusBound" to "#22c55e",
        ))
    }
}

/** The Settings palette for the theme the screen draws in, decided as [dangerHue] decides its hue. */
@Composable
internal fun settingsPalette(): SettingsPalette =
    if (colors.background.luminance() < .5f) SettingsPalette.Dark else SettingsPalette.Light

/**
 * The Settings pages' timings and curves (UI-SPEC "Motion"), each from the design's CSS (`Settings.html` lines 12-31
 * unless named). A transition without a curve is CSS `ease`. Under reduced motion each is instant (D-11): pass `calm`
 * to [ObTransition], and stand the spinner, the skeleton and the trace's pen still.
 */
internal object SettingsMotion {
    /** The pressed wash, in and out: `.r{transition:background .15s}` (line 12). */
    val WASH = ObTransition(150L, CssMotion.EASE)
    /** FsbSwitch's track, border and thumb: `.sw` and `.sw i`, `.2s` (lines 15-16). */
    val SWITCH = ObTransition(200L, CssMotion.EASE)
    /** A row that waits for the switch above it: its opacity, `transition: opacity .2s` (`SettingsAgent.html`, Privacy screen). */
    val WAITING = ObTransition(200L, CssMotion.EASE)
    /** That row's opacity while the switch above it is off: `s[n] ? 1 : 0.45` (`SettingsAgent.html`, its script). */
    const val WAITING_ALPHA = .45f
    /** The check in list rows and menu items: `.ck{transition:opacity .16s,transform .16s}` (line 21, D-10). */
    val CHECK = ObTransition(160L, CssMotion.EASE)
    /** The check's scale while not chosen, `.ck{transform:scale(.6)}` (line 21): the scale-in D-10 keeps. */
    const val CHECK_FROM_SCALE = .6f
    /** The menu's entrance: `animation: pop .14s cubic-bezier(.2,.8,.3,1)` (`SettingsTimeout.html` line 79, D-36). */
    val MENU_POP = ObTransition(140L, CubicBezier(.2f, .8f, .3f, 1f))
    /** `@keyframes pop{from{opacity:0;transform:scale(.94)}}` (line 30): the owner's exception to no scale-in (D-36). */
    const val MENU_FROM_SCALE = .94f
    /** The menu's `transform-origin: 90% 0` (`SettingsTimeout.html` line 79); 1 minus this in right to left. */
    const val MENU_ORIGIN_X = .9f
    /** The theme control's thumb: `transition: transform .25s cubic-bezier(.2,.8,.2,1)` (`SettingsAppearance.html`). */
    val THEME_THUMB = ObTransition(250L, CubicBezier(.2f, .8f, .2f, 1f))
    /** The segment and pill labels' colour: `.one{transition:color .2s}` (line 19). */
    val LABEL = ObTransition(200L, CssMotion.EASE)
    /** A pill picture's border and its pill group's alpha: `.ph` and `.ph .in`, `.2s` (lines 23 and 25). */
    val PICTURE = ObTransition(200L, CssMotion.EASE)
    /** A pill group's alpha while its picture is not chosen, `.ph .in{opacity:.38}` (line 25). */
    const val PICTURE_OFF_ALPHA = .38f
    /** The Reconnecting spinner's turn: `animation: turn 1.1s linear infinite` (`SettingsReconnecting.html`). */
    const val SPIN_MS = 1_100L
    /** The skeleton's breath: `animation: hush 1.4s ease-in-out` (`SettingsPriceLoading.html`). */
    const val HUSH_MS = 1_400L
    /** Row n of the skeleton starts `-0.12s` times n into [HUSH_MS] (`SettingsPriceLoading.html`). */
    const val HUSH_STEP_MS = 120L
    /** The skeleton's alpha halfway through, `@keyframes hush{50%{opacity:.45}}` (line 31). */
    const val HUSH_LOW_ALPHA = .45f
    /** One step of the trace's pen: `animation: pen 4s steps(92)` (`Settings.html` lines 54 and 57), 43.478 ms. */
    const val TRACE_STEP_MS = 4000.0 / 92
}

/** The Settings pages' shared measures (UI-SPEC "Components"), each from the design's CSS, where 1 px is 1 dp. */
internal object SettingsSizes {
    /** A row's least height: `min-height: 56px` (`Settings.html` rows). */
    val ROW_MIN = 56.dp
    /** A row's vertical padding: `padding: 10px 16px`. */
    val ROW_PAD_V = 10.dp
    /** A row's horizontal padding: `padding: 10px 16px`. */
    val ROW_PAD_H = 16.dp
    /** The gap between a row's icon box, text and trailing part: `gap: 16px`. */
    val ROW_GAP = 16.dp
    /** A row's icon box: `width: 24px; height: 24px`. */
    val ICON_BOX = 24.dp
    /** A card's corner: `border-radius: 12px`, with a 1 dp `outlineVariant` border. */
    val CARD_RADIUS = 12.dp
    /** A divider's start inset in an icon list: `margin: 0 16px 0 56px`. */
    val DIVIDER_ICON_START = 56.dp
    /** A divider's end inset, and its start inset outside icon lists: `margin: 0 16px`. */
    val DIVIDER_INSET = 16.dp
    /** The menu's width: `width: 232px` (`SettingsTimeout.html` line 79). */
    val MENU_WIDTH = 232.dp
    /** The menu's top below its row's top: `top: 46px` (`SettingsTimeout.html` line 77). */
    val MENU_TOP = 46.dp
    /** The menu's end inset from its row's end: `right: 10px` (`SettingsTimeout.html` line 77). */
    val MENU_END = 10.dp
    /** The menu's padding above and below its items: `padding: 6px 0` (`SettingsTimeout.html` line 79). */
    val MENU_PAD_V = 6.dp
    /** The confirm panel's width: `width: 320px` (`SettingsUnpair.html` line 134). */
    val CONFIRM_WIDTH = 320.dp
    /** The confirm panel's padding: `padding: 24px` (`SettingsUnpair.html` line 134). */
    val CONFIRM_PADDING = 24.dp
    /** The confirm panel's corner: `border-radius: 28px` (`SettingsUnpair.html` line 134). */
    val CONFIRM_RADIUS = 28.dp
    /** FsbSwitch's width, its border included: `.sw{width:44px}` (line 15). */
    val SWITCH_W = 44.dp
    /** FsbSwitch's height, its border included: `.sw{height:24px}` (line 15). */
    val SWITCH_H = 24.dp
    /** FsbSwitch's corner: `.sw{border-radius:12px}` (line 15). */
    val SWITCH_RADIUS = 12.dp
    /** FsbSwitch's border: `.sw{border:1.5px solid}` (line 15). */
    val SWITCH_BORDER = 1.5.dp
    /** FsbSwitch's thumb: `.sw i{width:18px;height:18px}` (line 16). */
    val THUMB = 18.dp
    /** The thumb's inset inside the border: `.sw i{left:1.5px;top:1.5px}` (line 16). */
    val THUMB_INSET = 1.5.dp
    /** How far the thumb moves when on: `translateX(20px)` (line 18). */
    val THUMB_TRAVEL = 20.dp
    /** Back's pressable square: `width: 48px; height: 48px` (`SettingsTerminal.html`). */
    val BACK = 48.dp
    /** Back's start margin: `margin-left: -19px` (`SettingsTerminal.html`). */
    val BACK_START = (-19).dp
    /** Back's corner: `border-radius: 24px` (`SettingsTerminal.html`). */
    val BACK_RADIUS = 24.dp
    /** The keyboard focus ring's width: `outline:2px solid` (line 14). */
    val FOCUS_RING = 2.dp
    /** The focus ring's inset: `outline-offset:-2px` (line 14). */
    val FOCUS_INSET = 2.dp
    /** The focus ring's corner: `border-radius:10px` (line 14). */
    val FOCUS_RADIUS = 10.dp
}
