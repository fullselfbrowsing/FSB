# Phase 13: Settings - Pattern Map

**Mapped:** 2026-12-22
**Files analyzed:** 44 (14 new Kotlin and test files, 11 new drawables, 17 modified or deleted source and test files, the 14 `strings.xml` counted as one row, 2 records)
**Analogs found:** 40 / 44

All paths are relative to the worktree `.context/tmp/wt-settings`. `shell/` means `android/app/src/main/java/com/fullselfbrowsing/phone/shell/`, `bridge/` means `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/`, and `test/shell/` means `android/app/src/test/java/com/fullselfbrowsing/phone/shell/`. Line numbers are the worktree at `c392511`.

The file split follows the UI-SPEC "Component Inventory" and CONTEXT "Claude's Discretion". Where RESEARCH.md suggests a separate file (`SettingsHost.kt`, `SettingsWrites.kt`, `SettingsPalette.kt`, `ConnectionCard.kt`, `PillPictures.kt`), the row says so; the planner picks one name per role.

## File Classification

### New files

| New file | Role | Data flow | Closest analog | Match quality |
|----------|------|-----------|----------------|---------------|
| `shell/SettingsParts.kt` (or `SettingsPalette.kt` split out) : `SettingsPalette` | config (named design constants) | transform (CSS text to `Color`) | `shell/OnboardingPalette.kt` | exact |
| `shell/SettingsParts.kt` : `SettingsPage`, `StatusMark`, `SettingsCard`, `CardDivider`, `GroupHeading`, `CardNote`, `SettingsRow` and its kinds | component | event-driven (tap) | `shell/ProductUi.kt` (`Header`, `Panel`, `LinkRow`, `LinkWords`), `shell/HelpScreen.kt` Back row, `shell/ControlPanel.kt` `Toggle` | role-match |
| `shell/SettingsParts.kt` : `FsbSwitch` | component | event-driven, animated | `shell/OnboardingParts.kt` `ObSwitch` | exact |
| `shell/SettingsParts.kt` : `pressedWash()`, `focusRing()` | utility (modifier) | event-driven | `shell/OnboardingScreen.kt` `obClick`, `obFocusRing`, `DrawScope.focusRing` | role-match |
| `shell/SettingsParts.kt` : `MenuRow`, `SettingsMenu`, `MenuItem`, `RowCheck` | component | event-driven | `shell/SettingsTab.kt` `Options` (radio semantics); no `Popup` exists in the app | partial |
| `shell/SettingsParts.kt` : `ConfirmPanel` | component (overlay) | event-driven, then IO | `shell/PanelCover.kt` `OverPanel` + `shell/SettingsTab.kt` `DangerAction` | role-match |
| `shell/SettingsWrites.kt` (or inside `SettingsParts.kt`) | service | CRUD (prefs read-modify-write) | `shell/SettingsTab.kt` `SettingsDraft.save` | exact |
| `shell/SettingsHome.kt` (or `ConnectionCard.kt`) | component (screen) | request-response (reads `HandsetState`, `TokenStore`) | `shell/SettingsTab.kt` Connection group + `shell/OverviewTab.kt` `overviewCard` | role-match |
| `shell/SettingsPages.kt` (Terminal, Appearance, Language, Agent, Replay, Privacy, Developer, Legal) | component (screens) | CRUD (store reads, writes on tap) | `shell/SettingsTab.kt` groups | exact (behaviour), role-match (look) |
| `shell/SettingsPages.kt` or `SettingsHost.kt` : `SettingsRoute`, its saver, the host | model + controller | state (saveable stack) | `shell/OnboardingFlow.kt` (pure state) + `shell/ControlPanel.kt` (saveable state, `BackHandler`) | partial (no saver exists) |
| `shell/SettingsPages.kt` (or `PillPictures.kt`) : `ThemeSegments`, `PillPictures` | component | event-driven | `shell/PillPositionPicker.kt` (Canvas, `selectable`) | role-match |
| `shell/PriceAsPage.kt` | component (screen) | request-response (meter install on IO), filter | `shell/SettingsTab.kt` `PriceAsDialog` + `savedPriceAs`; `shell/PinBoxes.kt` `BasicTextField` | role-match |
| `shell/LicencePages.kt` | component (screens) | file-I/O (assets on IO) | `shell/LicencesDialog.kt` | exact |
| `shell/ConnectionTrace.kt` | component + pure model | streaming (frame clock) | `shell/OnboardingScreen.kt` `Glow`, `shell/OnboardingMotion.kt` `ObMotion`, `shell/OnboardingParts.kt` `obShadow` | role-match |
| `res/drawable/ic_st_*.xml` (10 Font Awesome) | asset | none | `res/drawable/ic_ob_check.xml`, `ic_help.xml` | exact |
| `res/drawable/ic_st_pulse.xml` (owner's stroke path) | asset | none | `res/drawable/ic_ob_version.xml` | exact |
| `test/shell/SettingsParityTest.kt` | test (parity, source pin) | file-I/O (reads HTML) | `test/shell/OnboardingParityTest.kt` | exact |
| `test/shell/ConnectionTraceTest.kt` | test (pure model) | transform | `test/shell/OnboardingParityTest.kt` `engineConstantsAreTheScripts` + `test/shell/OnboardingFlowTest.kt` | role-match |
| `test/bridge/RoundTripTest.kt` (or new cases in `BridgeClientTest.kt`) | test | event-driven | `test/bridge/BridgeClientTest.kt` `metered`, `GatedSocket`, `RecordingSockets` | exact |
| `test/shell/SettingsWritesTest.kt` | test | CRUD | `test/telemetry/TelemetryGateTest.kt` lines 88-117, `test/shell/PhoneSettingsTest.kt` lines 16-24 | exact |
| `test/shell/SettingsStackTest.kt` | test (pure model) | state | `test/shell/OnboardingFlowTest.kt` | role-match |

### Modified files

| Modified file | Role | Data flow | Analog (itself unless named) | Match quality |
|---------------|------|-----------|------------------------------|---------------|
| `shell/SettingsTab.kt` | component (home host) + helpers | request-response | itself; keeps four shared helpers and `VersionLine` last | exact |
| `shell/ControlPanel.kt` | controller (tab routing) | state | itself | exact |
| `shell/HelpScreen.kt` | component (screen) | event-driven (links) | itself, redrawn on `SettingsPage` and `SettingsRow` | exact |
| `shell/SettingsCopy.kt` | config (words) | transform | itself | exact |
| `shell/ShellCopy.kt` | config (words) | transform | itself (delete lines 12-15) | exact |
| `shell/HelpCopy.kt` | config (words) | transform | itself (drop `BACK` if `help_back` goes) | exact |
| `shell/OpenSourceLicences.kt` | config (data) | transform | itself (drop `CLOSE`, widen the Font Awesome notice) | exact |
| `shell/HandsetState.kt` | store (process state) | pub-sub (`MutableStateFlow`) | itself | exact |
| `shell/AgentSettings.kt` | service | CRUD | itself (KDoc only) | exact |
| `bridge/BridgeClient.kt` | service (socket) | streaming / event-driven | itself (`startPing`, `accept`, callbacks) | exact |
| `PhoneAccessibilityService.kt` | service | event-driven | itself (callback wiring, `reconnectNow`) | exact |
| `res/values*/strings.xml` (14 files) | config | none | itself | exact |
| `test/shell/SettingsCopyTest.kt` | test (source pins) | file-I/O | itself (`call`, `blocks`, `repoFile` helpers) | exact |
| `test/shell/ShellScreenTest.kt` | test (source pins) | file-I/O | itself | exact |
| `test/shell/LicencesTest.kt` | test (source pins) | file-I/O | itself | exact |
| `test/shell/OnboardingWiringTest.kt` | test (source pins) | file-I/O | itself (line 154 only) | exact |
| `test/telemetry/TelemetryGateTest.kt` | test | CRUD | itself (lines 8, 94) | exact |
| `test/bridge/BridgeClientTest.kt` | test | event-driven | itself | exact |
| `design/fsb/PROVENANCE.md`, `android/DEVICE-GAP.md` | records | none | the Onboarding section (PROVENANCE lines 88-90), the Phase 11 section (DEVICE-GAP lines 697-716) | exact |

### Deleted files

| File | Replaced by | Pins to move first |
|------|-------------|--------------------|
| `shell/LicencesDialog.kt` | `shell/LicencePages.kt` | `test/shell/LicencesTest.kt` lines 286-312 |
| `shell/PillPositionPicker.kt` | `PillPictures` | none; `PillPosition.alignment()` (line 68) is used nowhere else |

---

## Pattern Assignments

### `SettingsPalette` (config, transform)

**Analog:** `shell/OnboardingPalette.kt`

D-06 says the theme's values come from `FsbProductTheme` and everything else is a named constant. The onboarding's way of holding design values is the model: each value is parsed from the exact CSS text by `cssColor`, carries a KDoc naming its HTML line, and is compared string for string by a parity test.

**Exact CSS parsing, reuse as is** (lines 95-109):
```kotlin
private val hexColour = Regex("#[0-9a-fA-F]{6}")
private val rgbaColour = Regex("""rgba\((\d{1,3}),(\d{1,3}),(\d{1,3}),(\d+|\d*\.\d+)\)""")

internal fun cssColor(css: String): Color {
    if (hexColour.matches(css)) return FsbTokens.color(css)
    val parts = rgbaColour.matchEntire(css)?.groupValues ?: throw IllegalArgumentException("not a CSS colour: $css")
    ...
}
```
`cssColor` is `internal` and in the same package, so `SettingsPalette` calls it directly. The design writes alphas as `0.06`, `0.14` and so on (`Settings.html` line 13: `background:rgba(255,255,255,0.06)`), which this regex reads. `CssShadow.parse` (lines 80-93) reads `0 10px 30px rgba(0,0,0,0.35)` for `menuShadow`.

**Named fixed values with their HTML line** (lines 111-138):
```kotlin
/** The onboarding's values that are the same in both themes (UI-SPEC "Fixed values"), each from its Main.html line. */
internal object ObFixed {
    /** The finder's corners once a code is read (line 99). Not `ok`: it stays this green in light too. */
    val codeRead: Color = cssColor("#22c55e")
    /** The keyboard focus ring (lines 226-227), [focusRingWidth] wide. */
    val focusRing: Color = cssColor("#ff6b35")
    val focusRingWidth: Dp = 2.dp
    ...
}
```
Copy this shape: one `@Immutable` class or object per theme (`SettingsPalette.Dark`, `SettingsPalette.Light`) with the UI-SPEC "SettingsPalette" table's 23 constants, each `cssColor("...")` of the value as the HTML writes it, and a KDoc naming the page and line (for example `Settings.html` line 15 for `switchOffBorder`, `SettingsTimeout.html` line 79 for `menuSurface`, `SettingsUnpair.html` lines 133-134 for `scrim` and `dialogSurface`).

**Picking the theme:** the onboarding re-reads `appearance().theme` (lines 140-149). Settings draws inside `FsbProductTheme`, so follow `dangerHue()` instead (`ProductUi.kt` lines 156-159):
```kotlin
@Composable
internal fun dangerHue(): Color =
    FsbTokens.color(if (colors.background.luminance() < .5f) FsbTokens.darkDanger else FsbTokens.danger)
```
A `@Composable internal fun settingsPalette(): SettingsPalette = if (colors.background.luminance() < .5f) Dark else Light` keeps the palette in step with the theme the screen already uses.

**Theme values that stay in the scheme, not the palette** (`ProductUi.kt` lines 62-72): `primary`, `background`, `surface` (`#0A0A0A` / white), `surfaceVariant` (raised `#141414` / `#F5F0EB`), `onSurfaceVariant` (muted), `outlineVariant` (white .08 / black .12), `secondaryContainer` and `onSecondaryContainer`. `warningHue()` is lines 161-164. Do not repeat them as constants.

---

### `SettingsParts.kt`: page scaffold, headers, card, rows (component, event-driven)

**Analogs:** `shell/ProductUi.kt`, `shell/HelpScreen.kt`, `shell/ControlPanel.kt`

**Imports convention** (`ProductUi.kt` lines 3-32): wildcard imports for `androidx.compose.foundation.*`, `foundation.layout.*`, `material3.*`, `runtime.*`, `ui.*`, `ui.graphics.*`, `ui.semantics.*`, `ui.text.*`, `ui.unit.*`, plus `com.fullselfbrowsing.phone.R`. `OnboardingParts.kt` lines 3-84 uses explicit imports. Either is in use; the newer onboarding files use explicit imports.

**Shared values to reuse** (`ProductUi.kt` lines 34-37):
```kotlin
internal val orange = FsbTokens.color(FsbTokens.productAccent)
internal val shape = RoundedCornerShape(12.dp)
internal val mono = FontFamily.Monospace
internal val colors @Composable get() = MaterialTheme.colorScheme
```

**Home header, reuse unchanged** (`ProductUi.kt` lines 130-146). Its dot colours already match the design (Bound `#22C55E`, Paused `#EAB308`, Reconnecting `warningHue()`, else muted), and its label is `ShellCopy.status(status)` at 13 sp:
```kotlin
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
            Text(ShellCopy.status(status), fontSize = 13.sp, color = colors.onSurfaceVariant)
        }
    }
}
```
`StatusMark` is the inner `Row` of this function, lifted out so the sub-page header can place it at the end of its Back row. Lifting it means `Header` calls `StatusMark(status)`; keep `Header`'s signature, since `ControlPanel` line 134 and 140 call it.

**Sub-page Back row, the existing 34-high row with a 48 target** (`HelpScreen.kt` lines 39-48):
```kotlin
// The Back button is as tall as a finger needs, and sits closer to its neighbours than a card does.
Box(Modifier.height(34.dp), contentAlignment = Alignment.CenterStart) {
    Row(Modifier.requiredHeight(48.dp).offset(x = (-14).dp, y = 1.dp), horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically) {
        IconButton(back) {
            Icon(painterResource(R.drawable.ic_back), HelpCopy.BACK, Modifier.autoMirror(), tint = colors.onSurface)
        }
        Text(HelpCopy.TITLE, Modifier.semantics { heading() }, fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold)
    }
}
```
Change to the design: `ic_st_back` at 10.6 x 17, offset -19 not -14, a 48 x 48 box with the 24-radius pressed wash instead of `IconButton`'s ripple, the `StatusMark` at the end of the row, and the title moved to its own line below at 24/30 weight 600 letter spacing -0.2 with `semantics { heading() }`. Back's TalkBack name is `SettingsCopy.BACK` (new `settings_back`).

**Scroll column per page** (`ControlPanel.kt` lines 138-139, the shape the Settings branch leaves):
```kotlin
else Column(Modifier.fillMaxSize().verticalScroll(places.getValue(if (helping) HELP else tab)).padding(24.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)) {
```
`SettingsPage` takes the same form with `rememberScrollState()` inside a `SaveableStateProvider` (see the stack below), padding 24 and `spacedBy(16.dp)`.

**Card** (`ProductUi.kt` lines 199-204). `Panel` has padding 16 and spacing 8, which the design does not use, so `SettingsCard` copies only its surface and border:
```kotlin
@Composable
internal fun Panel(border: Color = colors.outlineVariant, content: @Composable ColumnScope.() -> Unit) {
    Surface(Modifier.fillMaxWidth(), shape = shape, border = BorderStroke(1.dp, border), color = colors.surface) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
}
```
`SettingsCard`: the same `Surface`, a `Column` with no padding and no spacing, and `Modifier.clip(shape)` so a pressed wash follows the corners (UD-1).

**Row with icon, words and trailing part** (`ProductUi.kt` lines 255-275):
```kotlin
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
```
`SettingsRow` keeps this structure and changes the numbers to the UI-SPEC "Rows": min 56, padding 10/16, gap 16, a 24 x 24 icon box tinted `onSurfaceVariant` (not `primary`), title 15/21 weight 500 letter spacing .1, note 13/18 letter spacing .15 two below. No trailing chevron on page links; outside links end with `ic_external` 12 x 12 muted. Keep `LinkRow` for the other tabs.

**Switch row semantics, the existing one** (`ControlPanel.kt` lines 212-220):
```kotlin
@Composable
internal fun Toggle(label: String, checked: Boolean, enabled: Boolean = true, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp)
        .toggleable(value = checked, enabled = enabled, role = Role.Switch, onValueChange = change),
        verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f).padding(end = 12.dp), color = if (enabled) Color.Unspecified else colors.onSurfaceVariant)
        Switch(checked, null, enabled = enabled)
    }
}
```
The Settings switch row takes the same `.toggleable(value, enabled, role = Role.Switch, onValueChange)` on the whole row, with `FsbSwitch(checked)` in place of Material's `Switch`. `Toggle` itself stays: `VaultTab.kt` and `VaultDevicePin.kt` call it, and `ShellScreenTest` line 370 pins its signature.

**Disabled row** (`HelpScreen.kt` lines 102-109), the design's own .5:
```kotlin
// Shown for later: it opens nothing, and says why.
Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).alpha(.55f).semantics(mergeDescendants = true) { disabled() },
```
UD-6 and the UI-SPEC set the disabled alpha to .5 (the Help HTML's value), not .55.

**Direction helpers to reuse** (`ProductUi.kt` lines 85-96, 312-315; `Words.kt` lines 76-80):
```kotlin
internal fun LeftToRight(content: @Composable () -> Unit) =
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr, content = content)
internal fun Modifier.autoMirror(): Modifier =
    if (LocalLayoutDirection.current == LayoutDirection.Rtl) this then Modifier.scale(scaleX = -1f, scaleY = 1f) else this
internal fun leftToRight(text: String): String = if (Words.rightToLeft) "\u2066$text\u2069" else text
internal fun sentences(vararg parts: String): String = parts.reduce { all, next -> words(R.string.common_sentences, all, next) }
```
`autoMirror()` on `ic_st_back` only. `leftToRight()` on the address, the terminal name, the Install ID and model ids. `sentences(SettingsCopy.KEEP_HINT, SettingsCopy.STORAGE_HINT)` for the Replay note.

**Text style helper** (`OnboardingParts.kt` lines 155-181): `obText(size, line, weight, spacing, family, color, align, lineBreak)` builds a CSS-like `TextStyle` with `LineHeightStyle(Center, Trim.None)`. Its `spacing` is in em, while the Settings design's letter spacing is in px read as sp (UI-SPEC "Units"). A `settingsText(...)` copy with `letterSpacing = spacing.sp` keeps the CSS line box the onboarding already proved.

---

### `FsbSwitch` (component, event-driven, animated)

**Analog:** `shell/OnboardingParts.kt` `ObSwitch`, lines 490-553

Copy the whole mechanism: one `ColorTransition` per colour and one `FloatTransition` for the travel, driven by an `ObTransition` inside `LaunchedEffect`, a frame loop only while something runs, and all drawing in `drawBehind`:
```kotlin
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
Spacer(
    modifier
        .size(ObSizes.SWITCH_W, ObSizes.SWITCH_H)
        .drawBehind {
            val now = clock.longValue
            ...
            drawRoundRect(Color(inside.value(now)), cornerRadius = CornerRadius(r))
            val b = ObSizes.SWITCH_BORDER.toPx()
            drawRoundRect(Color(edge.value(now)), Offset(b / 2f, b / 2f), Size(w - b, h - b), CornerRadius(r - b / 2f), style = Stroke(b))
            val t = travel.value(now)
            val from = b + ObSizes.KNOB_INSET.toPx() + ObSizes.KNOB.toPx() / 2f + ObSizes.KNOB_TRAVEL.toPx() * t
            val x = if (layoutDirection == LayoutDirection.Rtl) w - from else from
            ...
            drawCircle(Color(dot.value(now)), radius, Offset(x, h / 2f))
        },
)
```
Differences for D-09 (`Settings.html` lines 15-18): 44 x 24, border 1.5, thumb 18 at inset 1.5 inside the border box (CSS `box-sizing:border-box`, `left:1.5px`), travel 20, no scale, and 200 ms `ease`. `ObMotion.KNOB` is 250 ms, so add `ObTransition(200L, CssMotion.EASE)` (`OnboardingMotion.kt` lines 56-70) as the Settings switch's own constant. Colours come from `SettingsPalette` (off border, off thumb, on thumb) and the scheme (raised track off, `primary` track and border on). `ObSwitch` reads `LocalObHost.current.calm`; Settings has no host, so pass `calm` in from the reduced-motion helper (see Shared Patterns).

**Transitions it uses** (`indicator/CssMotion.kt` lines 126-203): `Transitioned.set(next, now, durationMs, delayMs, timing)` follows the CSS reversing rules; `ColorTransition` mixes in premultiplied sRGB as CSS does. `ObTransition.drive` (`OnboardingMotion.kt` lines 67-69) sets the duration to 0 when calm.

---

### `pressedWash()` and `focusRing()` (utility, event-driven)

**Analogs:** `shell/OnboardingScreen.kt` lines 1050-1080 and 993-1009

**Click with no Material ripple** (lines 1054-1066):
```kotlin
@Composable
internal fun Modifier.obClick(role: Role, enabled: Boolean = true, onClickLabel: String? = null, shape: Shape, onClick: () -> Unit): Modifier {
    val source = remember { MutableInteractionSource() }
    if (!LocalObActive.current) return this
    return obFocusRing(shape)
        .clickable(source, indication = null, enabled = enabled, onClickLabel = onClickLabel, role = role, onClick = onClick)
}
```
Settings needs the same `clickable(source, indication = null, ...)` plus the design's pressed background (`Settings.html` line 13, `a.r:active{background:rgba(255,255,255,0.06)}`, and line 12 `.r{transition:background .15s}`). Drive the wash from `source.collectIsPressedAsState()` through a `ColorTransition` at 150 ms `ease`, the `FsbSwitch` mechanism above, drawn in `drawBehind` with the element's shape. Drop the `LocalObActive` check; it is the onboarding's planes.

**Keyboard-only focus ring** (lines 1072-1080):
```kotlin
@Composable
internal fun Modifier.obFocusRing(shape: Shape, outset: Dp = 2.dp): Modifier {
    var focused by remember { mutableStateOf(false) }
    val modes = LocalInputModeManager.current
    return onFocusChanged { focused = it.isFocused }.drawWithContent {
        drawContent()
        if (focused && modes.inputMode == InputMode.Keyboard) focusRing(shape, outset)
    }
}
```
The design's ring is `outline:2px solid #ff6b35;outline-offset:-2px;border-radius:10px` (`Settings.html` line 14) and `#af4016` in light (`SettingsLight.html` line 14). `DrawScope.focusRing` (line 997) is private and always draws `ObFixed.focusRing` (`#ff6b35`). Either give it a colour parameter and make it internal, or copy it into `SettingsParts.kt` with `colors.primary`, outset -2 and a 10 radius. A negative outset already draws inside (KDoc line 994: "inside it when negative").

---

### Menus: `MenuRow`, `SettingsMenu`, `MenuItem`, `RowCheck` (component, event-driven)

**Analog for radio semantics:** `shell/SettingsTab.kt` `Options`, lines 429-441
```kotlin
Column(Modifier.heightIn(max = height).verticalScroll(rememberScrollState()).selectableGroup()) {
    options.forEach {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(it == selected, role = Role.RadioButton) { choose(it) },
            verticalAlignment = Alignment.CenterVertically) {
            RadioButton(it == selected, null)
            Column(Modifier.padding(start = 8.dp)) { option(it) }
        }
    }
}
```
Keep `selectableGroup()` and `selectable(selected, role = Role.RadioButton)`; replace `RadioButton` with the 16-wide box holding `ic_ob_check` at 12.3 x 14 in `colors.primary`, whose alpha and scale (0 / .6 to 1) run through a `FloatTransition` at 160 ms `ease` (`Settings.html` lines 21-22: `.ck{opacity:0;transform:scale(.6);transition:opacity .16s,transform .16s}`).

**Analog for the scale-in entrance** (`OnboardingParts.kt` lines 266-293): `ObGo`'s spinner runs a `withFrameMillis` loop in `LaunchedEffect` and applies it in `Modifier.graphicsLayer { rotationZ = ... }`. The menu's `pop` (`Settings.html` line 30, `@keyframes pop{from{opacity:0;transform:scale(.94)}}`, 140 ms `cubic-bezier(.2,.8,.3,1)`, origin 90% 0) is `CssMotion.once(elapsedMs, 140, CubicBezier(.2f, .8f, .3f, 1f))` (`CssMotion.kt` lines 69-72) applied as `graphicsLayer { alpha; scaleX; scaleY; transformOrigin = TransformOrigin(.9f, 0f) }`.

**Menu surface numbers** (`SettingsTimeout.html` line 79): `width: 232px; padding: 6px 0; border: 1px solid rgba(255,255,255,0.14); border-radius: 12px; background: #1b1b1c; box-shadow: 0 10px 30px rgba(0,0,0,0.35); transform-origin: 90% 0`. Items (line 80): `gap: 12px; min-height: 48px; padding: 6px 14px`.

**Shadow drawing, reuse** (`OnboardingParts.kt` lines 213-224):
```kotlin
internal fun Modifier.obShadow(shadow: CssShadow, corner: Dp): Modifier = drawWithCache {
    val radius = CssMotion.skiaRadius(CssMotion.shadowSigma(shadow.blur.toPx()))
    val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        color = shadow.color.toArgb()
        if (radius > 0f) maskFilter = BlurMaskFilter(radius, BlurMaskFilter.Blur.NORMAL)
    }
    ...
    onDrawBehind { drawIntoCanvas { it.nativeCanvas.drawRoundRect(x, y, size.width + x, size.height + y, r, r, paint) } }
}
```
`Modifier.obShadow(SettingsPalette.menuShadow, 12.dp)` draws the design's blurred shadow without Material elevation, as the UI-SPEC asks.

**The `Popup` and its position provider have no analog in the app.** Use RESEARCH.md "A menu anchored under its row" (`UnderRow : PopupPositionProvider`) with `PopupProperties(focusable = true)` and `onDismissRequest`. The menu row's role is `Role.DropdownList` (RESEARCH.md verified it exists in ui 1.13.0; the app does not use it yet).

---

### `ConfirmPanel` (component, overlay, then IO)

**Analogs:** `shell/PanelCover.kt` lines 18-31, `shell/SettingsTab.kt` `DangerAction` lines 385-408 and the action blocks at 220-229, 268-285

**Over the whole panel, tab bar included** (`PanelCover.kt` lines 22-31):
```kotlin
@Composable
internal fun OverPanel(content: @Composable () -> Unit) {
    val cover = LocalPanelCover.current
    val current by rememberUpdatedState(content)
    DisposableEffect(cover) {
        val mine: @Composable () -> Unit = { current() }
        cover.content = mine
        onDispose { if (cover.content === mine) cover.content = null }
    }
}
```
Its one user today is `VaultForms.kt` line 189: `if (scanning) OverPanel { CardScanScreen(...) }`. `ControlPanel.kt` lines 119-122 and 180 provide the cover and clear the panel's semantics under it, so TalkBack sees only the confirm (`VaultTabSourceTest` lines 240-243 pin that and must keep holding).

**What the confirm replaces** (`SettingsTab.kt` lines 389-408):
```kotlin
@Composable
private fun DangerAction(label: String, title: String, body: String, confirm: String, run: () -> Unit) {
    var asking by rememberSaveable { mutableStateOf(false) }
    val danger = dangerHue()
    TextButton({ asking = true }, Modifier.heightIn(min = 48.dp)) { Text(label, color = danger) }
    if (asking) {
        AlertDialog(
            onDismissRequest = { asking = false },
            ...
            confirmButton = { TextButton({ asking = false; run() }) { Text(confirm, color = danger) } },
            dismissButton = { TextButton({ asking = false }) { Text(SettingsCopy.CANCEL) } },
        )
    }
}
```
Keep `rememberSaveable` for `asking`, the danger row as the opener, `dangerHue()` for the action, and `SettingsCopy.CANCEL`. Replace `AlertDialog` with `if (asking) OverPanel { ... }` drawn to `SettingsUnpair.html` lines 133-134 (`background: rgba(0,0,0,0.6)` scrim; `width: 320px; padding: 24px; border-radius: 28px; background: #141414`), a `BackHandler(onBack = cancel)` inside, and a scrim tap that cancels (UD-8). RESEARCH.md "The confirm over the whole panel" has the sketch.

**The action, kept word for word** (`SettingsTab.kt` lines 220-229):
```kotlin
DangerAction(SettingsCopy.DELETE_ALL, SettingsCopy.DELETE_ALL_TITLE, SettingsCopy.DELETE_ALL_BODY,
    SettingsCopy.DELETE_ALL_CONFIRM) {
    // Not cancelled when the tab leaves the screen, so the outcome is always shown (review B-IN-01).
    scope.launch {
        withContext(NonCancellable) {
            val removed = withContext(Dispatchers.IO) { SettingsActions.deleteAllRecordings(context) }
            toast(SettingsCopy.deletedRecordings(removed))
        }
    }
}
```
Reset (lines 268-276) and Clear (lines 277-285) have the same shape with `SettingsActions.resetUsage` and `clearAppMemory`. Unpair (lines 202-209) runs on the main thread: `SettingsActions.unpair(context); toast(SettingsCopy.UNPAIRED)`. `SettingsCopyTest` lines 366-378 pin each call once, inside `withContext(Dispatchers.IO) { ... }` inside `withContext(NonCancellable) {`, with a `toast(` in the same block, and exactly four `withContext(NonCancellable) {` (three actions plus the log export). Keep the `scope` the panel's or the host's, not a page's, so a popped page cannot cancel it (RESEARCH.md Pitfall 4).

**Toast helper** (`SettingsTab.kt` line 160), pinned by `SettingsCopyTest` line 378:
```kotlin
fun toast(text: String) = Toast.makeText(context.applicationContext, text, Toast.LENGTH_SHORT).show()
```

---

### `SettingsWrites` (service, CRUD)

**Analog:** `shell/SettingsTab.kt` `SettingsDraft.save`, lines 82-99

The order D-28 keeps:
```kotlin
fun save(context: Context) {
    look.save(context)
    phone.save(context)
    runCatching { TelemetryGate.of(context).check() }
    runCatching { DebugLog.of(context).follow(phone.debugMode) }
    if (priceAsRead) UsageMeter.savePriceAs(context, priceAs)
}
```
`SettingsWrites.phone(context) { it.copy(...) }` reads fresh with `PhoneSettings.read(context)` (`PhoneSettings.kt` lines 103-124), saves with `.save(context)` (lines 55-70), then the two `runCatching` followers in this order. `SettingsWrites.look` uses `PhoneAppearance.read` and `.save` (`PhoneAppearance.kt` lines 17-33). Price as stays `UsageMeter.savePriceAs(context, id)` (`record/UsageMeter.kt` lines 534-546), which is `@Synchronized`, trims, and must run off the main thread. RESEARCH.md "No Save bar" has the object sketch with one lock.

**Call site, from the panel's scope** (`ControlPanel.kt` lines 155-163, the code being removed, which shows the off-main write and `Languages.choose` last on main):
```kotlin
val saving = draft
scope.launch {
    withContext(Dispatchers.IO) { saving.save(context) }
    Toast.makeText(context, ShellCopy.SAVED, Toast.LENGTH_SHORT).show()
    // Last: a new language makes the screen again in it.
    Languages.choose(context, saving.language)
}
```
Keep `scope.launch { withContext(NonCancellable + Dispatchers.IO) { SettingsWrites.phone(...) } }`; drop the toast (UI-SPEC "Saving"); call `Languages.choose` straight from the Language row's click on main.

**Why fresh reads matter** (`AgentSettings.kt` lines 34-50): the agent's tool writes whole objects from the service thread, for example `now.look.copy(theme = value as String).save(context)`, and `PhoneAppearance.savePillPosition` (lines 35-38) writes on a pill drag.

---

### `SettingsHome.kt` and the connection card (component, request-response)

**Analogs:** `shell/SettingsTab.kt` lines 154-210, `shell/ControlPanel.kt` lines 55-79, `shell/OverviewTab.kt` lines 40-52

**Reading the stored dial and device id off main, again on each pairing** (`SettingsTab.kt` lines 163-167):
```kotlin
// The dial and the device id, read again on every pairing and every Unpair. Nothing else of the binding is read.
val bindingVersion by HandsetState.bindingVersion.collectAsState()
val stored by produceState<Pair<String?, String?>?>(null, bindingVersion, binding) {
    value = withContext(Dispatchers.IO) { TokenStore(context.filesDir).let { it.readDial() to it.readDeviceId() } }
}
```
`SettingsCopyTest` lines 340-342 pin that Settings never reads `readSecret` or `readFingerprint`. `binding` (expiry and whether a secret exists) stays the panel's, from `ControlPanel.kt` lines 66-69; pass it down as `SettingsTab` gets it today.

**The state flags, collected as the panel does** (`ControlPanel.kt` lines 55-63, 79, 107):
```kotlin
val bound by HandsetState.bound.collectAsState()
val paused by HandsetState.paused.collectAsState()
val reconnecting by HandsetState.reconnecting.collectAsState()
val waiting by HandsetState.waiting.collectAsState()
val serviceOn = PhoneAccessibilityService.activeState.collectAsState().value != null
val pairedButOff = OverviewCopy.pairedButOff(bound, serviceOn, binding?.first, binding?.second == true, now)
val status = overviewStatus(bound, reconnecting, paused, pairedButOff, waiting)
```

**Card state mapping, copy the precedence** (`OverviewTab.kt` lines 42-52 and `ShellScreen.kt` lines 54-60):
```kotlin
internal fun overviewCard(bound: Boolean, interrupted: Boolean, reconnecting: Boolean, waiting: Boolean,
    unreachable: Boolean, paused: Boolean, pairFailed: Boolean): OverviewCard = when {
    !bound -> OverviewCard.Unpaired
    interrupted -> OverviewCard.Interrupted
    reconnecting && waiting -> OverviewCard.Disconnected
    ...
}
```
A pure `internal fun connectionCard(bound, reconnecting, waiting, pairedButOff): ConnectionCard` beside it (FsbOff, NotPaired, Disconnected, Reconnecting, Bound) is testable on the JVM the way `overviewStatus` is.

**The two buttons, the same calls Overview makes** (`OverviewTab.kt` line 127 and line 103):
```kotlin
Primary(OverviewCopy.RECONNECT) { PhoneAccessibilityService.active?.reconnectNow() }
if (card == OverviewCard.Unpaired) Primary(ConsentCopy.SCAN, onClick = scan)
```
`ShellScreenTest` lines 365-366 pin the Overview line; the Settings card button calls the same thing with `OverviewCopy.RECONNECT`, and Pair calls the panel's `scan` with `OverviewCopy.PAIR`.

**Address and transport** (`SettingsCopy.kt` lines 201-205):
```kotlin
fun transport(dial: String?): String = if (dial?.let(PairingPayload::lanHost) != null) WIFI else USB
fun address(dial: String?): String = (dial ?: PairingPayload.LOOPBACK).removePrefix("wss://").removePrefix("ws://")
```

**Notifications switch row** (`SettingsTab.kt` lines 535-540), keep the call:
```kotlin
val activity = LocalActivity.current as? ConsentActivity
Toggle(SettingsCopy.NOTIFICATIONS, shows == true) { notificationsTapped(context, activity) }
```
`OnboardingWiringTest` line 154 and `SettingsCopyTest` line 182 pin this exact `Toggle(...)` text in `SettingsTab.kt`. If the row becomes the new switch row, update both pins to its new line, and keep it in `SettingsTab.kt` so `NotificationAskTest` line 186 (`activity.askForNotificationsFromSettings()`) keeps reading the right file.

**Version line, last** (`SettingsTab.kt` line 299; `ProductUi.kt` lines 336-345). `PhoneDesignTest` lines 44-55 pin `VersionLine(Modifier.align(Alignment.CenterHorizontally)` in `SettingsTab.kt` and that only braces follow it inside `internal fun SettingsTab(`. So the home's `Column` stays in `SettingsTab.kt` and ends with that call.

---

### `SettingsPages.kt`: the eight pages (component, CRUD)

**Analog:** `shell/SettingsTab.kt` lines 171-301, one group per page

Behaviour moves; only the drawing changes. The page-by-page source:

| Page | Lines to move from `SettingsTab.kt` | Notes |
|------|-------------------------------------|-------|
| Nearby terminal | 182-210 (Connection group) | `ConnectionRow` x4 (lines 190-194) become facts rows; `LISTED_AS` becomes `THIS_PHONE`; `SettingsCopy.unpairBody(name, serviceOn, bound)` and the `if (paired && name != null)` guard stay, pinned by `SettingsCopyTest` lines 362-365 |
| Appearance | 172-180 | `Choice(listOf("System", "Dark", "Light"), ..., name = ShellCopy::theme)` becomes the segmented control; `ShellCopy.theme` (lines 40-45) still names the three |
| Language | 175, 410-427, and `savedSettings` lines 108-109 | see below |
| Agent and safety | 232-245, 264-267 | order pinned by `SettingsCopyTest` lines 419-445; rewrite those pins against the new calls |
| Session replay | 212-230 | `Pick(...)` x3 become menu rows with `PhoneSettings.REPLAY_CHOICES`, `RETENTION_CHOICES`, `STORAGE_CHOICES` and `SettingsCopy::detailLabel`, `retentionLabel`, `storageLabel` |
| Privacy and data | 247-256, 268-285 | usage and failure switches, `InstallIdRow`, Reset and Clear |
| Developer | 257-260 | `if (draft.phone.debugMode && phoneSettings().debugMode) ExportLogs()` becomes `if (phoneSettings().debugMode) ExportLogs()` |
| Legal | 290-297 | `openLink(context, HelpLinks.LEGAL)`, `openLink(context, HelpLinks.PRIVACY)`, then the Licences page link |

**The failure switch that follows usage** (`SettingsTab.kt` lines 248-255):
```kotlin
val usage = draft.phone.usageReports
Toggle(SettingsCopy.USAGE_REPORTS, usage) { setPhone(draft.phone.copy(usageReports = it)) }
Hint(SettingsCopy.USAGE_REPORTS_HINT)
// Off with usage, and back as it was when usage is turned on again: the owner's own choice is kept.
Toggle(SettingsCopy.FAILURE_REPORTS, usage && draft.phone.failureReports, enabled = usage) {
    setPhone(draft.phone.copy(failureReports = it))
}
Hint(if (usage) SettingsCopy.FAILURE_REPORTS_HINT else SettingsCopy.FAILURE_REPORTS_OFF)
```
Replace `draft.phone` with the live `phoneSettings()` read, and `setPhone(...)` with `SettingsWrites.phone(context) { it.copy(...) }`.

**Kill note with its warning** (`SettingsTab.kt` lines 233-235):
```kotlin
Toggle(SettingsCopy.VOLUME, draft.phone.volumeKill) { setPhone(draft.phone.copy(volumeKill = it)) }
// With the chord off and no notification, Kill on Overview is the only kill left: said in warning.
Hint(SettingsCopy.volumeHint(notificationShows), warn = !draft.phone.volumeKill && notificationShows == false)
```
`SettingsCopyTest` line 178 pins the `Hint(...)` text; rewrite it to the new `CardNote(...)` line. The light warning colour is the new `killWarnLight` constant (`#a14f04`), not `warningHue()`'s `#d97706`.

**Install ID, keep its logic** (`SettingsTab.kt` lines 335-354):
```kotlin
var resumes by remember { mutableIntStateOf(0) }
LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
val stored by produceState<String?>(null, resumes) {
    value = withContext(Dispatchers.IO) { InstallIdentity(TelemetryGate.storeOf(context)).stored() }
}
val id = stored ?: return
Column(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) {
    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(SettingsCopy.INSTALL_ID, id))
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        Toast.makeText(context.applicationContext, SettingsCopy.INSTALL_ID_COPIED, Toast.LENGTH_SHORT).show()
    }
}, verticalArrangement = Arrangement.Center) {
```
`SettingsCopyTest` lines 238-242 pin `InstallIdentity(TelemetryGate.storeOf(context)).stored()`, `ClipData.newPlainText(SettingsCopy.INSTALL_ID, id)` and no `getOrCreate`, reading `private fun InstallIdRow() {`. Keep the function name or move the pin with it.

**Export logs, keep** (`SettingsTab.kt` lines 304-328). It is one of the four `withContext(NonCancellable) {` blocks and holds the only `System.currentTimeMillis()` (`SettingsCopyTest` lines 415-416). Its `Secondary(...)` button becomes the accent action row.

**Language page, the read SettingsCopyTest and ShellScreenTest pin** (`SettingsTab.kt` lines 108-109):
```kotlin
val choices by Languages.choices.collectAsState()
val language = remember(LocalConfiguration.current, choices) { Languages.chosen(context) }
```
`ShellScreenTest` lines 378-386 pin these two lines inside `savedSettings()`. They move to the Language page; repoint the pin there. The rows come from `Languages.all` (`Languages.kt` lines 25-40) and each name from `Languages.nameOf(tag)` (line 72); a tap calls `Languages.choose(context, tag)` (lines 81-84), whose `made.value++` ending is pinned.

**Open accessibility settings, keep the guarded opener** (`SettingsTab.kt` lines 265-267):
```kotlin
openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
```
`SettingsCopyTest` lines 387-389 pin `openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)` and exactly one `startActivity(` in `SettingsTab.kt`. If the Agent page lives in `SettingsPages.kt`, the pin reads that file, and `SettingsPages.kt` must contain no bare `startActivity(`.

**Pill pictures** (`shell/PillPositionPicker.kt`): the Canvas-in-dp-units drawing (lines 71-89) and the `selectable` slot (lines 92-103) are the patterns:
```kotlin
Canvas(Modifier.fillMaxWidth().height(14.dp)) {
    val unit = 1.dp.toPx()
    val middle = 7 * unit
    drawRoundRect(look.borderStrong, Offset(12 * unit, middle - 1.5f * unit), Size(10 * unit, 3 * unit), CornerRadius(1.5f * unit))
    drawCircle(look.borderStrong, 2.5f * unit, Offset(size.width / 2, middle))
```
```kotlin
Box(Modifier.weight(1f).fillMaxWidth()
    .selectable(chosen, onClick = select, role = Role.RadioButton)
    .semantics { contentDescription = SettingsCopy.edge(position) }
```
Draw each 85 x 109 picture the same way in its own coordinates (UI-SPEC "Pill position pictures"), in a `selectableGroup()` named "Pill position". `SettingsCopy.edge(position)` (`SettingsCopy.kt` lines 49-50) gives "Top" and "Bottom". The reduced-motion check there (line 112, `val still = !ValueAnimator.areAnimatorsEnabled()`) is read once per composition; prefer the resume-aware helper in Shared Patterns.

---

### The page stack: `SettingsRoute`, saver and host (model + controller, state)

**Analogs:** `shell/OnboardingFlow.kt` lines 22-80 (pure state with methods returning new values), `shell/ControlPanel.kt` lines 52, 82-84, 100, 109-110 (saveable state and `BackHandler`), `shell/OnboardingScreen.kt` lines 385-388

**Pure state, JVM-testable** (`OnboardingFlow.kt` lines 22-28, 72):
```kotlin
/**
 * The onboarding's state, the design's `Component` (Main.html lines 588-665) ported as plain Kotlin (D-12). Each method
 * returns a new value. Words, timers and Android calls are not here: ...
 */
internal data class Onboarding(
    val step: ObStep = ObStep.Welcome,
    ...
) {
    fun go(target: ObStep): Onboarding = move(target, skipped)
```
`SettingsRoute` with `key: String`, `of(key)`, and stack helpers (`push`, `pop`, `home`) as plain functions returning new lists follows this, so `SettingsStackTest` needs no Android.

**Saveable state in the panel today** (`ControlPanel.kt` lines 52 and 82-84):
```kotlin
var tab by rememberSaveable { mutableStateOf("Overview") }
...
var watching by rememberSaveable { mutableStateOf<String?>(null) }
var helping by rememberSaveable { mutableStateOf(false) }
var guided by rememberSaveable { mutableStateOf(false) }
```
The project has no `kotlin-parcelize` and no custom `Saver` yet (grep found none). Hold the stack as strings with `rememberSaveable(stateSaver = ...)` and a `listSaver` (RESEARCH.md "The saveable stack").

**Back, one layer at a time** (`ControlPanel.kt` lines 100 and 108-110):
```kotlin
BackHandler(watching != null) { watching = null }
...
// Back goes from the pairing page to Help, and from Help to Settings.
BackHandler(helping && !guided) { helping = false }
BackHandler(guided) { guided = false }
```
And the onboarding's (`OnboardingScreen.kt` lines 385-388):
```kotlin
BackHandler(enabled = flow.step != ObStep.Welcome || backLeaves) {
    if (host.flow.step == ObStep.Welcome) leave() else host.back()
}
```
`BackHandler(tab == "Settings" && settings.size > 1) { pop() }` replaces the `helping` handler. A menu's `Popup` and the confirm's `BackHandler` are composed later, so they take Back first.

**Per-page scroll today** (`ControlPanel.kt` line 96): `val places = (TABS + HELP).associateWith { rememberScrollState() }`. Settings pages move to `rememberSaveableStateHolder()` plus `SaveableStateProvider(route.key)`; Sessions, Safeguard and Vault keep `places`.

---

### `PriceAsPage.kt` (component, request-response plus filter)

**Analogs:** `shell/SettingsTab.kt` `PriceAsDialog` lines 470-502 and `savedPriceAs` lines 113-144; `shell/PinBoxes.kt` lines 106-127; `shell/UsageGraphCard.kt` lines 251-268

**The list, keep its rules** (`SettingsTab.kt` lines 476-497):
```kotlin
// The meter reads its prefs and prunes when it installs, so that happens off the main thread.
val meter = produceState(UsageMeter.current) { value = withContext(Dispatchers.IO) { UsageMeter.install(context) } }.value
...
val models = remember(meter) { meter.pricing.models() }
val entries = listOf<String?>(null) + listOfNotNull(selected?.takeIf { it !in models }) + models
...
    id == null -> Text(SettingsCopy.EACH_AGENT_DEFAULT)
    id in models -> {
        Text(OverviewCopy.modelName(id))
        Text(id, fontFamily = mono, fontSize = 12.sp, color = colors.onSurfaceVariant)
    }
    else -> Text(id, fontFamily = mono)
```
`SettingsCopyTest` lines 408-410 pin every `UsageMeter.install(` as `withContext(Dispatchers.IO) { UsageMeter.install(`. `meter == null` is the loading state (the skeleton).

**The stored model, read off main with its own listener** (`SettingsTab.kt` lines 119-140). Keep `savedPriceAs()` as it is (CONTEXT: "savedPriceAs (reused)"); `SettingsCopyTest` lines 393-404 pin its body (`if (key == UsageMeter.PRICE_AS || key == null)`, one `getSharedPreferences(UsageMeter.PREFS` inside IO, `UsageMeter.current?.let { true to it.priceAs() } ?: (false to null)`). If it moves out of `SettingsTab.kt`, move the pins with it.

**Text field** (`PinBoxes.kt` lines 106-127): the one `BasicTextField` in the app, with `singleLine = true`, `keyboardOptions`, focus tracking through `onFocusChanged`, and a `decorationBox`. The search field uses the same parts with `KeyboardOptions(imeAction = ImeAction.Search)`, the 16 x 16 `ic_flask` magnifier at start 16, text start 44, and the 2 accent ring while focused.

**Pulse that stands still under reduced motion** (`UsageGraphCard.kt` lines 251-259):
```kotlin
@Composable
internal fun Modifier.sheen(loading: Boolean, strength: Float): Modifier {
    if (!loading || !ValueAnimator.areAnimatorsEnabled()) return this
    val pass by rememberInfiniteTransition(label = "sheen").animateFloat(-1f, 1f, infiniteRepeatable(keyframes {
        durationMillis = 1_700
        -1f at 0 using EaseInOut
        1f at 1_190
    }), label = "sheen")
```
The skeleton's `hush` (`Settings.html` line 31, `@keyframes hush{50%{opacity:.45}}`, 1.4 s ease-in-out, each row 0.12 s earlier) is the same `rememberInfiniteTransition` with a per-row `StartOffset`, returning alpha 1 under reduced motion.

**A tap saves and pops:** `UsageMeter.savePriceAs(context, id)` on IO in the panel's `NonCancellable` scope, then pop (RESEARCH.md Pitfall 4).

---

### `LicencePages.kt` (component, file-I/O)

**Analog:** `shell/LicencesDialog.kt` (deleted by this phase)

**Glyph looked up by name, keep** (lines 47-55):
```kotlin
@SuppressLint("DiscouragedApi")
@Composable
internal fun LicencesRow() {
    val context = LocalContext.current
    ...
    val hasVaultGlyph = remember(context) {
        context.resources.getIdentifier("ic_vault", "drawable", context.packageName) != 0
    }
```
**Text read on IO inside `produceState`, keep** (lines 97-106):
```kotlin
val lines by produceState<List<String>?>(null, name) {
    value = withContext(Dispatchers.IO) {
        runCatching {
            context.assets.open("${OpenSourceLicences.DIRECTORY}/$name").bufferedReader().use { it.readLines() }
        }.getOrDefault(emptyList())
    }
}
```
**English text kept left to right** (lines 119-123):
```kotlin
// Every licence is in English.
LeftToRight { LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp)) {
    items(loaded) { line -> Text(line, fontFamily = mono, fontSize = 12.sp, lineHeight = 16.sp) }
} }
```
D-34 changes the text to sans 13/19 muted paragraphs 12 apart: split the file on blank lines and join each paragraph's lines with a space, all inside the IO block. An entry with several `textAssets` reads them in order. `null` is loading (`OpenSourceLicences.LOADING`); an empty result is the new `settings_licence_unreadable` paragraph. `LicencesTest` lines 286-300 pin one `assets.open(` inside `withContext(Dispatchers.IO) {`, `produceState` before it, `getIdentifier("ic_vault", "drawable"` and no `R.drawable.ic_vault`; repoint the read of `LicencesDialog.kt` to `LicencePages.kt` and drop the `DialogProperties`, `LazyColumn` (optional) and `LinkRow(R.drawable.ic_file, ...)` pins.

**Entries** (`OpenSourceLicences.kt` lines 47-111): `all(hasVaultGlyph)`; each `Licence(name, version, licence, notice, textAssets, artifacts)`. The title line is `if (entry.version.isEmpty()) entry.name else "${entry.name} ${entry.version}"` (`LicencesDialog.kt` line 76).

---

### `ConnectionTrace.kt` (component + pure model, streaming)

**Analogs:** `shell/OnboardingScreen.kt` `Glow` lines 480-514, `shell/OnboardingMotion.kt` `ObMotion` lines 72-210, `shell/OnboardingParts.kt` `obShadow` lines 213-224

**A frame clock read only inside drawing** (`OnboardingScreen.kt` lines 485-496):
```kotlin
@Composable
private fun Glow(styles: ObStyles, soft: Color, calm: Boolean, insets: WindowInsets) {
    val drift = remember { mutableLongStateOf(0L) }
    LaunchedEffect(calm) {
        drift.longValue = 0L
        if (calm) return@LaunchedEffect
        val start = withFrameMillis { it }
        while (true) withFrameMillis { drift.longValue = it - start }
    }
    Spacer(
        Modifier.fillMaxSize().windowInsetsPadding(insets).drawBehind {
            val pose = ObMotion.glowDrift(drift.longValue, calm)
```
The trace keeps a `mutableLongStateOf` step, written only when `floor(t / 43.478)` changes, and read only in `drawBehind` or `Canvas` (RESEARCH.md Pitfall 9). Under `calm` it never ticks and draws the static frame.

**Pure functions of time with a `calm` branch** (`OnboardingMotion.kt` lines 96-100, 155-160):
```kotlin
fun glowDrift(elapsedMs: Long, calm: Boolean): GlowPose {
    if (calm) return GLOW_BASE
    val u = Math.floorMod(elapsedMs, GLOW_MS).toFloat() / GLOW_MS
    return GlowPose(glowScale.at(u), glowX.at(u), glowY.at(u), glowAlpha.at(u))
}

fun spinAngle(elapsedMs: Long, calm: Boolean): Float =
    if (calm) 0f else Math.floorMod(elapsedMs, SPIN_MS) * 360f / SPIN_MS
```
`TraceModel` in the same file follows this: an `internal object` or class whose functions take (step, beat times, state, calm) and return per-dot alphas, with the design's numbers as named constants (RESEARCH.md "The trace": columns `1.75 + 3.5 i`, rows `6 + 3.5 k`, baseline 58.5, the three layers, the masks, `T = 4000 / 92`). The Reconnecting spinner's turn is `spinAngle` with 1.1 s (`Settings.html` line 29, `@keyframes turn`).

**Cached drawing** (`OnboardingParts.kt` lines 213-224, `drawWithCache` then `onDrawBehind`): draw the 2300-dot grid once per size and theme into an `ImageBitmap` inside `drawWithCache`.

**TalkBack:** hide the canvas (`Modifier.clearAndSetSemantics {}`, as `Wordmark` does at `ProductUi.kt` line 105 and the Prometheus mark at `HelpScreen.kt` line 80).

---

### `res/drawable/ic_st_*.xml` (asset)

**Analog:** `res/drawable/ic_ob_check.xml` (Font Awesome) and `res/drawable/ic_ob_version.xml` (owner's stroke)

Font Awesome template, exactly this shape (`ic_ob_check.xml`):
```xml
<?xml version="1.0" encoding="utf-8"?>
<!-- A Font Awesome Free solid icon from the owner's design, CC BY 4.0, Fonticons, Inc. See design/fsb/PROVENANCE.md. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="13.1dp"
    android:height="15dp"
    android:viewportWidth="448"
    android:viewportHeight="512">
    <path
        android:fillColor="#ffffff"
        android:pathData="M439 105Q448 115 ..." />
</vector>
```
`OnboardingParityTest` lines 123-139 check, for each credited file: line 2 is the credit verbatim, `pathData` equals a design SVG path after `normalise` (commas to spaces, runs of spaces to one), the viewport equals the SVG `viewBox`, the size is one the design draws, `fillColor` is `#ffffff`, and there is no `fillType`. `SettingsParityTest` applies the same checks to `ic_st_*` against `design/fsb/settings/html/*.html`.

Stroke template for `ic_st_pulse` (`ic_ob_version.xml`), with the owner's credit line:
```xml
<!-- From the owner's design. See design/fsb/PROVENANCE.md. -->
<vector ... android:width="8dp" android:height="8dp" android:viewportWidth="8" android:viewportHeight="8">
    <path
        android:strokeColor="#ffffff"
        android:strokeWidth="0.8"
        android:pathData="M0.6 1.2H7.2L3.9 7.6z" />
</vector>
```
`ic_st_pulse` is `viewBox 0 0 24 24`, `stroke-width 2.2`, round caps and joins (`Settings.html` line 66), so add `android:strokeLineCap="round"` and `android:strokeLineJoin="round"`, and no `fillColor`.

**Do not copy** `ic_ob_bell` or `ic_ob_check` as `ic_st_*`: `OnboardingParityTest.noOnboardingIconRepeatsAnIconTheAppHas` (lines 141-152) fails on any non-`ic_ob_` drawable carrying an `ic_ob_` path (D-40, RESEARCH.md Pitfall 6).

---

### `test/shell/SettingsParityTest.kt` (test, parity)

**Analog:** `test/shell/OnboardingParityTest.kt`

**Reading the design's lines by number** (lines 98-100):
```kotlin
@Test fun fixedValuesAreTheDesigns() {
    fun value(line: Int, pattern: String): Color = cssColor(Regex(pattern).find(main[line - 1])!!.groupValues[1])
    val hex = "(#[0-9a-f]{6})"
    assertEquals(value(41, "[;{]color:$hex"), ObFixed.onAccent)
```
Settings' shared CSS sits on the same lines in every page (dark `Settings.html`, light `SettingsLight.html`): line 13 pressed wash, line 14 focus ring, line 15 `.sw` (off border and track), line 16 `.sw i` (off thumb), line 18 on thumb, line 19-20 `.one` colours, line 21 `.ck`, line 23 `.ph` (picture border and fill), lines 28-31 the keyframes. The menu is `SettingsTimeout.html` line 79 and the confirm is `SettingsUnpair.html` lines 133-134. Pin each `SettingsPalette` constant against its line in both themes.

**Rule and px helpers for measures** (lines 253-269):
```kotlin
fun rule(line: Int, selector: String): String =
    main[line - 1].also { assertTrue("Main.html line $line is `$selector{...}`: ${it.take(60)}", it.startsWith("$selector{")) }
fun px(line: Int, selector: String, property: String): Float {
    val found = Regex("[{;]" + Regex.escape(property) + ":(-?[0-9.]+)px").find(rule(line, selector))
        ?: throw AssertionError("Main.html line $line has no `$property:...px`")
    return found.groupValues[1].toFloat()
}
fun same(css: Float, held: Dp) = assertEquals(css, held.value, 0f)
```
Use these for the switch (`px(15, ".sw", "width")` is 44, `"height"` 24, `"border-radius"` 12; `px(16, ".sw i", "width")` 18, `"left"` 1.5) against a `SettingsSizes` object shaped like `ObSizes` (`OnboardingParts.kt` lines 93-153, each constant with its CSS line in its KDoc).

**Script text and numbers** (lines 179-188), for the trace constants and the `pop` curve:
```kotlin
val script = repoFile(mainPage).readText()
fun says(text: String) = assertTrue("Main.html has `$text`", script.contains(text))
fun number(before: String, after: String): Double { ... }
fun same(constant: Float, value: Double) = assertEquals(value, constant.toDouble(), 1e-6)
```
**Curves compared at nine points** (lines 328-330):
```kotlin
fun sameCurve(expected: CubicBezier, actual: CubicBezier) {
    for (i in 1..9) assertEquals(expected.at(i / 10f), actual.at(i / 10f), 1e-6f)
}
```
**Icons, provenance, no copies** (lines 123-152 and 168-173), plus the helpers `attr`, `channels`, `normalise` and `repoFile` (lines 424-443). The SVG scan (lines 35-48) reads `<svg ...>...</svg>` with its `viewBox`, `width` and `height`; Settings pages have several SVGs per line, which `findAll` already handles.

---

### `test/shell/ConnectionTraceTest.kt` (test, pure model)

**Analogs:** `test/shell/OnboardingFlowTest.kt` lines 1-50 (pure-state cases with named fixtures), `test/shell/OnboardingParityTest.kt` lines 179-250 (constants pinned to the page's script)

Fixture style (`OnboardingFlowTest.kt` lines 15-22):
```kotlin
class OnboardingFlowTest {
    private val welcome = Onboarding()
    private val accessOff = Onboarding(step = ObStep.Access)
    ...
    @Test fun accessIsBlockedWhileFsbIsOffAndOpensOnceItIsOn() {
        assertTrue(accessOff.needs())
        assertFalse(accessOff.may(1))
```
Compare the static frame (beats at columns 11 and 57, pen at 262) with the dot lists extracted from `Settings.html`, `SettingsReconnecting.html` and `SettingsDisconnected.html` in both themes, reading the `<path d="M x y h0 ...">` data from the page as `OnboardingParityTest` reads SVGs, and the check values RESEARCH.md lists at p = 262 (column 74 trail .994, head .961; columns 75-80 erased; column 81 trail .262).

---

### `test/bridge/RoundTripTest.kt` or new cases in `BridgeClientTest.kt` (test, event-driven)

**Analog:** `test/bridge/BridgeClientTest.kt`

**A bound client whose sends are recorded** (lines 1044-1072, 1074-1085):
```kotlin
private fun metered(
    accepts: Boolean,
    block: (BridgeClient, GatedSocket, SocketEvents, MutableList<Inbound>, MutableList<Pair<String, String>>) -> Unit,
) {
    val dir = Files.createTempDirectory("fsb-meter").toFile()
    val store = TokenStore(dir)
    store.write("s", "dev", Long.MAX_VALUE)
    val socket = GatedSocket(accepts)
    var captured: SocketEvents? = null
    val fake = object : DeviceSocket {
        override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
            captured = events
            return socket
        }
    }
    val client = BridgeClient(store, SafetySupervisor(), fake)
    ...
    try {
        assertTrue(client.openAuth("dev", "s") === socket)
        block(client, socket, captured!!, inbound, results)
    } finally {
        client.shutDown()
    }
}

private class GatedSocket(private val accepts: Boolean) : WebSocket {
    val sent = mutableListOf<String>()
    override fun send(text: String): Boolean {
        sent += text
        return accepts
    }
    ...
}
```
For the round trip, pass an injected clock to the constructor (`BridgeClient.kt` line 39, `private val clock: () -> Long`), call `events.onOpen(socket)` so the socket counts as authenticated (`authOpenGeneration`, lines 438-446), then drive pings through a test entry point (RESEARCH.md suggests `internal fun pingNow()`) and pongs through `events.onMessage(socket, """{"type":"mcp:pong","payload":{"ts":1}}""")`, recording `client.onRoundTrip`.

**Several sockets in order** (lines 250-267, `RecordingSockets` with `at(index)` and `count()`) for "a replaced socket forgets what was in flight", and `events.onClosed(socket)` (for example lines 528-529) for the drop.

**Pins that must keep holding:** line 95 (`assertEquals(25_000L, BridgeClient.PING_MS)`), lines 1002-1021 (`onlyAgentRequestsAreMeteredInbound`: a ping and a pong reach no meter hook and no result; a pong with nothing in flight is ignored), lines 792-813 (the scheduler stops only on `shutDown`; `pingEvery` must reschedule on the same scheduler).

---

### `test/shell/SettingsWritesTest.kt` (test, CRUD)

**Analogs:** `test/telemetry/TelemetryGateTest.kt` lines 88-117, `test/shell/PhoneSettingsTest.kt` lines 16-24, `test/shell/SettingsCopyTest.kt` lines 130-154

**Many prefs files in memory** (`TelemetryGateTest.kt` lines 90-93):
```kotlin
val files = HashMap<String?, MemoryPrefs>()
val context = object : ContextWrapper(null) {
    override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = files.getOrPut(name) { MemoryPrefs() }
}
```
`MemoryPrefs` is `com.fullselfbrowsing.phone.safety.MemoryPrefs` (`test/.../safety/AppAccessTest.kt` line 652).

**Meter swapped for the test and put back** (`SettingsCopyTest.kt` lines 137-153):
```kotlin
val before = UsageMeter.current
UsageMeter.use(null)
try {
    val usage = context.getSharedPreferences(UsageMeter.PREFS, 0)
    usage.edit().putString(UsageMeter.PRICE_AS, "claude-opus-5-5").apply()
    ...
} finally {
    UsageMeter.use(before)
}
```
Cases: the order (save, then `TelemetryGate.check()`, then `DebugLog.follow`), that a fresh read keeps a value written between two taps (the agent's tool), and every write asking the gate (the flip test in `TelemetryGateTest` lines 105-111).

---

### `test/shell/SettingsStackTest.kt` (test, state)

**Analog:** `test/shell/OnboardingFlowTest.kt` (pure methods, named fixtures, one behaviour per test). Cases: the saver's save and restore round trip including `LicenceText:<entry>` and an unknown key falling back to Home, pop, re-tap to Home, and a push of a page already on top.

---

### `shell/SettingsTab.kt` (modified: home host and shared helpers)

Keep, with names and signatures unchanged (CONTEXT; `OnboardingWiringTest` lines 151-155; the onboarding calls them):
- `internal fun agentNotificationAllowed(...)` lines 509-510;
- `internal fun agentNotificationShows(): Boolean?` lines 516-529;
- `internal fun notificationsTapped(context: Context, activity: ConsentActivity?)` lines 547-557;
- `internal fun openPage(context: Context, intent: Intent, missing: String = SettingsCopy.NO_SETTINGS_PAGE)` lines 564-568;
- `internal fun openLink(context: Context, url: String)` lines 571-572;
- `savedPriceAs()` and `storedPriceAs()` lines 119-144;
- `internal fun SettingsTab(` ending in `VersionLine(Modifier.align(Alignment.CenterHorizontally)...)` (`PhoneDesignTest` lines 44-55).

Remove: `SettingsDraft` (lines 74-99), `savedSettings()` (lines 101-111), `Group`, `Hint`, `ConnectionRow`, `Pick`, `DangerAction`, `LanguageRow`, `Options`, `PriceAsRow`, `PriceAsDialog` (lines 356-502), once their callers and pins have moved. `Hint` is `internal` but only `SettingsTab.kt` calls it (`CardScanScreen` has its own private `Hint`).

Every source in Settings files must keep: no `autoUnlock`, `saveAutoUnlock`, `LockPin`, `DevicePin`, `stopUnlocking` or `BuildConfig` (`SettingsCopyTest` lines 288-295; `ScreenCaptureTest` line 45 for `DevicePin`), and no `readSecret` or `readFingerprint` (lines 340-342). Extend those pins to every new Settings file.

---

### `shell/ControlPanel.kt` (modified: tab routing)

**Lines this phase changes, in one hunk if possible (RESEARCH.md "Merge risk"):**
- Remove lines 80-81 (`val saved = savedSettings()`, `var draft by remember(saved) { mutableStateOf(saved) }`).
- Remove `helping` (line 83), its `BackHandler` (line 109), `helping = false` in the request effect (line 90) and in `guide`'s callback (line 114), and `HELP` (line 184) with `places`' `+ HELP` (line 96).
- Replace the shared column's `else -> if (helping) HelpScreen(...) else SettingsTab(draft, ...)` (lines 145-146) with a separate `else if (tab == "Settings") SettingsHost(...)` branch that fills the same `Box(Modifier.weight(1f))` (lines 132-150), leaving Sessions, Safeguard and Vault in the shared column with `Header(status)`.
- Remove the Save row (lines 152-165).
- Change the tab item's click (line 168) from `{ helping = false; tab = name }` to reset the stack on a re-tap of Settings.
- Keep: `guided` and `guide(status) {...}` (lines 84, 110-118) until the merge; `message`/`SaveMessage(foot)` (line 129, pinned by `RecordingPlayerTest` line 97); `UndoTime` (lines 190-201, pinned by `RecordingPlayerTest` lines 127-129); `LocalPanelCover provides cover` and the `clearAndSetSemantics` line (line 122, pinned by `VaultTabSourceTest` lines 240-243); `Choice` and `Toggle` (lines 203-220).
- `scope` (line 54) stays: it becomes the scope the Settings writes and danger actions launch in, so a popped page cannot cancel them.

**The pins to rewrite with it:** `ShellScreenTest` lines 336-348 (Help stack), 350-371 (draft and Save row; keep the OverviewTab and `Toggle` pins at 363-370), 377-386 (the language read, repointed).

---

### `shell/HelpScreen.kt` (modified)

Keep every `HelpLinks.*` call once (`SettingsCopyTest` lines 462-472 count each link once across the Settings files and `HelpScreen.kt`; `PRIVACY` becomes 1, on Legal only), `HelpCopy.SETUP_CAPTION, outside = false, onClick = guide)` (line 475 pin) unless rewritten, no `discord.g`, and the Prometheus `wordmark("P", "M")` mark (lines 78-82). Redraw the tiles (lines 50-57) and `Links` panels (lines 137-144) as `SettingsCard`s of `SettingsRow`s with muted icons and `ic_external`; drop the Privacy tile, the "All posts" button (lines 85-93) and the Back row (lines 39-48), which the `SettingsPage` header replaces. Signature changes from `HelpScreen(back, guide)` to a page in the stack; Phase 12's 12-08 edits the doc lines 30-33, so keep the KDoc edit small.

---

### `shell/SettingsCopy.kt`, `ShellCopy.kt`, `HelpCopy.kt`, `OpenSourceLicences.kt` (modified, words)

**Getter pattern for every new word** (`SettingsCopy.kt` lines 27-33):
```kotlin
val APPEARANCE: String get() = words(R.string.settings_appearance)
val CONNECTION: String get() = words(R.string.settings_connection)
val SESSIONS: String get() = words(R.string.common_session_replay)
```
A word with a figure is a function (lines 217-221):
```kotlin
fun retentionLabel(days: Int): String = wordsFor(R.plurals.settings_days, days)
fun storageLabel(mb: Int): String = words(R.string.size_mb, mb.toString())
fun approvalLabel(seconds: Int): String = words(R.string.settings_seconds, seconds)
```
So `fun ms(value: Long): String = words(R.string.settings_ms, value)`, `fun pxWide(px: Int, more: Boolean)`, and `fun linkOver(dial: String?) = words(R.string.settings_link_over, leftToRight(address(dial)), transport(dial))`. `words()` formats with `Words.locale` (`Words.kt` lines 66-68), so digits follow the language as `settings_seconds` does.

**Remove** with their pins in the same task (RESEARCH.md "Tests that pin today's code"): `CONNECTION`, `PRIVACY`, `DATA`, `HELP`, `GROUPS` (lines 28-36), `LISTED_AS` (line 53), `DETAIL_HINT` (line 92), `DEBUG_HINT_ON` (line 165), `HELP_CAPTION` (line 181); `ShellCopy.UNSAVED`, `DISCARD`, `SAVE`, `SAVED` (`ShellCopy.kt` lines 12-15); `OpenSourceLicences.CLOSE` (line 35, pinned by `LicencesTest` line 316); `HelpCopy.BACK` if `help_back` goes. `SettingsCopyTest` line 101 pins `DETAIL_HINT` and lines 214-215 `DEBUG_HINT_ON`.

**Font Awesome notice** (`OpenSourceLicences.kt` lines 107-110): widen "The vault icon is from 6.6.0." to cover the app's other Font Awesome icons (D-40). `LicencesTest` lines 260-270 pin that the entry exists only with the vault glyph and has no text assets.

---

### `shell/HandsetState.kt` (modified, pub-sub)

**Pattern for a new flow** (lines 21-23):
```kotlin
/**
 * Moves on with every pairing, after its binding is written, so a screen showing the binding reads it again. ...
 */
val bindingVersion = MutableStateFlow(0L)
/** The binding dropped while Reconnect automatically is off; no retry is scheduled. */
val waiting = MutableStateFlow(false)
```
Add the round trip (`MutableStateFlow<Long?>(null)`) and the recent beats (a small immutable list of `elapsedRealtime` answer times) after `dismiss` (line 96) so the merge with 12-08's doc edits (lines 18-30 and 60-72) stays clean. Clear them in `unpaired()` (lines 83-91) and `stop()` (lines 70-77) as the other connection flags are. `HandsetStateTest` lines 26-50 save every flow and put it back in `@After`; add the new flows there. Lines 56-60 show how a test pins a declaration's start value from source.

---

### `bridge/BridgeClient.kt` (modified, streaming)

**Callbacks, add one beside the others** (lines 58-94): plain `var onX: (...) -> Unit = {}` with a KDoc, for example `var onRoundTrip: (Long?) -> Unit = {}`. Invoke through `runCatching { ... }` as `onReconnectSkipped` is (line 573).

**The ping today** (lines 544-558):
```kotlin
private fun startPing(webSocket: WebSocket) {
    pingTask = scheduler.scheduleAtFixedRate({
        if (webSocket !== socket) return@scheduleAtFixedRate
        val frame = EnvelopeCodec.encode(
            "ping-${System.currentTimeMillis()}",
            "mcp:ping",
            """{"ts":${System.currentTimeMillis()}}""",
        )
        try {
            webSocket.send(frame)
        } catch (_: Exception) {
            webSocket.cancel()
        }
    }, PING_MS, PING_MS, TimeUnit.MILLISECONDS)
}
```
**The pong drop** (line 494): `if (pairingPurpose != null || type == "mcp:pong") return`. The round-trip hook goes here, before line 495's `metered` and before `onInbound`, so UsageMeter, telemetry and the icon keep ignoring it.

**The authenticated socket** (lines 384-386):
```kotlin
private fun authedSocket(): WebSocket? =
    if (terminated || dropped || authOpenGeneration != connectionGeneration) null else socket
```
Fast pings go only to `authedSocket()`; `onOpen` of an auth socket (lines 438-446) is where a fast ping restarts at once.

**Where to forget what was in flight:** `connect()` (line 428 `stopPing()`, line 434 new generation), `scheduleReconnect()` (lines 565-567), `endSession()` (lines 608-612), `unbind()` (lines 645-661), `shutDown()` (lines 668-683). **Locking:** public state changes are `@Synchronized` (lines 379, 413, 602, 618, 630, 645, 668); `pingEvery(ms)` follows them. **Constants** (line 686): keep `PING_MS = 25_000L`, add `FAST_PING_MS = 2_000L`; OkHttp's `.pingInterval(BridgeClient.PING_MS, ...)` (line 786) stays. RESEARCH.md "Round trip" and "The bridge's round-trip hook" give the counter design.

---

### `PhoneAccessibilityService.kt` (modified)

**Wiring a bridge callback to `HandsetState`** (lines 331-342 and 343-361):
```kotlin
client.onAuthSocketOpened = {
    // Back within the grace period: the session goes on. A new run id still ends it.
    grace.back()
    debugLog.event("connected", ...)
    HandsetState.reconnecting.value = false
    ...
}
client.onDisconnected = {
    debugLog.event("disconnected")
    HandsetState.reconnecting.value = HandsetState.bound.value
    ...
}
```
`client.onRoundTrip = { ms -> HandsetState.roundTrip.value = ms; ... }` goes beside these. Do not call `debugLog.event`, `telemetry` or `badge` from it (D-15: pings are never activity).

**An `internal fun` the panel calls** (lines 1154-1170, `reconnectNow`): KDoc saying what it does and never does, then the work. `watchRoundTrip(): AutoCloseable` follows this shape with an `AtomicInteger` of watchers (RESEARCH.md "The interval"). The screen reaches the service through `PhoneAccessibilityService.activeState` (lines 1610-1615), as `ControlPanel.kt` line 63 does.

---

### `res/values*/strings.xml` (14 files)

English insertion point: after the `settings_days` plural, which ends on line 468 of `values/strings.xml`, before the blank line 469 and `help_title` on line 470. That keeps the new block inside the `settings_` region and away from 12-09's edits around lines 34-120. Lines to delete in English: 23-25 (`shell_unsaved`, `shell_discard`, `shell_saved`), 359 (`settings_connection`), 367 (`settings_listed_as`), 389 (`settings_detail_hint`), 432 (`settings_debug_hint_on`), 471 (`help_back`), 506 (`licences_close`), and `settings_privacy`, `settings_data`, `settings_help`, `settings_help_caption` (grep each before deleting). `settings_screenshot_hint` (line 412) stays (D-02).

Rules every new string meets (`LanguagesTest` lines 52-59 and the rest of that file; `SettingsCopyTest` lines 110-128): the key exists in all 14 folders; the same `%1$d` / `%1$s` places in every language; a `settings_` string starts with an upper-case letter or `%1$` (`settings_ms`, `settings_link_over`, `settings_px_wide` start with `%1$`); no `!`, no emoji; apostrophes escaped as `TestWords.plain` requires (lines 52-72: an unescaped `'` or `"` fails the read). `settings_` keys stay at least 100 and `help_` at least 30 (`SettingsCopyTest` lines 113 and 479).

---

## Shared Patterns

### Words through copy objects
**Source:** `shell/Words.kt` lines 66-80, `shell/SettingsCopy.kt` lines 26-36
**Apply to:** every visible string in every new file
Composables never call `stringResource`. They read `SettingsCopy.X` (a getter over `words(R.string.x)`), `ShellCopy.status(...)`, `OverviewCopy.RECONNECT`/`PAIR`, `HelpCopy.*` or `OpenSourceLicences.*`. Tests then read the same words through `TestWords` without Android. What the agent receives and debug-log text stay English and are not in `strings.xml`.

### Design values pinned to the HTML
**Source:** `shell/OnboardingPalette.kt` lines 102-138, `shell/OnboardingParts.kt` lines 93-153, `test/shell/OnboardingParityTest.kt` lines 98-121 and 253-307
**Apply to:** `SettingsPalette`, a `SettingsSizes` object, the motion constants, the trace constants
Each value lives once in a named constant whose KDoc names its page and line; the parity test reads that line and compares. Use `cssColor` and `CssShadow.parse` for colours and shadows.

### Reduced motion, read again on resume
**Source:** `shell/OnboardingScreen.kt` line 308 and line 346; `shell/BrandFold.kt` line 215
```kotlin
val host = remember { OnboardingHost(start(), BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled())) }
...
// Remove animations, read again each time the app comes back (D-09, Pattern 11).
LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { host.calm = BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled()) }
```
**Apply to:** `FsbSwitch`, the menu `pop`, the check, the segmented thumb, the pill pictures, the trace, the spinner, the skeleton
A small `@Composable internal fun rememberCalm(): Boolean` holding `mutableStateOf(BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled()))` and refreshing it in `LifecycleEventEffect(ON_RESUME)` gives every Settings part one source (RESEARCH.md Pitfall 10). `ObTransition.ms(calm)` (`OnboardingMotion.kt` line 58) makes every transition instant when calm.

### Off the main thread, not cancelled by a page
**Source:** `shell/SettingsTab.kt` lines 220-229 and 304-328
**Apply to:** the four danger actions, every settings write, Price as, the log export
`scope.launch { withContext(NonCancellable) { withContext(Dispatchers.IO) { ... }; toast(...) } }`, with `scope` the panel's (`ControlPanel.kt` line 54), not a page's. Reads of files and prefs go in `produceState { value = withContext(Dispatchers.IO) { ... } }` (`SettingsTab.kt` lines 165-167, 340-342; `LicencesDialog.kt` lines 100-106).

### Stores read through their listeners
**Source:** `shell/PhoneSettings.kt` lines 148-159, `shell/PhoneAppearance.kt` lines 42-53
```kotlin
@Composable
internal fun phoneSettings(): PhoneSettings {
    val context = LocalContext.current
    var value by remember { mutableStateOf(PhoneSettings.read(context)) }
    DisposableEffect(context) {
        val prefs = PhoneSettings.prefs(context)
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> value = PhoneSettings.read(context) }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return value
}
```
**Apply to:** every page that shows a setting
Read `phoneSettings()` and `appearance()` on each page (or once at the host and pass the values down). Never keep a remembered copy to save from; writes go through `SettingsWrites`, which reads fresh.

### Clicks without Material visuals
**Source:** `shell/OnboardingScreen.kt` lines 1054-1080
**Apply to:** rows, Back, the card, the card button, menu items, confirm buttons
`clickable(source, indication = null, role = ...)` plus the design's pressed wash and a keyboard-only focus ring. No `ripple()`, `Switch`, `AlertDialog`, `DropdownMenu` or `FilterChip` look on Settings pages (UI-SPEC "Design System").

### Source pins in tests
**Source:** `test/shell/SettingsCopyTest.kt` lines 492-536
```kotlin
private fun call(source: String, start: String): String { ... }   // one call to its own closing parenthesis
private fun blocks(source: String, opener: String): List<IntRange> { ... }   // every brace block an opener starts
private fun repoFile(relative: String): String {
    val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
    return File(root, relative).readText()
}
```
**Apply to:** every rewritten pin and the new parity test
`blocks(tab, "withContext(Dispatchers.IO) {")` with `io.any { at in it }` is how "this call runs off the main thread" is pinned (lines 183-188, 396-399). A removal and its pin edits go in one task: a removed member breaks the test source set's compile and with it every unit test (RESEARCH.md Pitfall 12).

### Records
**Source:** `design/fsb/PROVENANCE.md` lines 88-90 (Onboarding's icon list), lines 92-102 (the Settings section already started); `android/DEVICE-GAP.md` lines 697-716 (Phase 11 section: what was checked on the emulator, then a numbered list "To check by hand on a phone")
**Apply to:** the Settings icon list in PROVENANCE (every `ic_st_*`, the Font Awesome ones in one sentence with "Each file says so in its first comment", `ic_st_pulse` as the owner's own mark), and a "Phase 13: Settings" section in DEVICE-GAP with the round trip over Wi-Fi and over USB against a real computer.

## No Analog Found

| File or part | Role | Data flow | Reason | Use instead |
|--------------|------|-----------|--------|-------------|
| `SettingsMenu`'s `Popup` and `PopupPositionProvider` | component | event-driven | The app has no `Popup` anywhere | RESEARCH.md "A menu anchored under its row"; UI-SPEC "Menu" |
| `SettingsRoute`'s `listSaver` and `rememberSaveableStateHolder` | model | state | No custom `Saver` and no saveable state holder exist; all saveable state today is primitives | RESEARCH.md "The saveable stack" and "The stack" |
| `WatchRoundTrip()` with `LifecycleStartEffect` | effect | event-driven | No `LifecycleStartEffect` or `LifecycleResumeEffect` in the app; `LifecycleEventEffect(ON_RESUME/ON_STOP)` is the nearest (`ControlPanel.kt` line 199, `SettingsTab.kt` line 339) | RESEARCH.md "The interval" |
| Round-trip counter in `BridgeClient` | service | streaming | The ping is fire-and-forget today; nothing times anything on the socket | RESEARCH.md "Measuring" and "The bridge's round-trip hook" |

## Metadata

**Analog search scope:** `android/app/src/main/java/com/fullselfbrowsing/phone/{shell,bridge,indicator,record}/`, `PhoneAccessibilityService.kt`, `android/app/src/test/java/com/fullselfbrowsing/phone/{shell,bridge,telemetry}/`, `android/app/src/main/res/{drawable,values}/`, `design/fsb/settings/html/` (CSS lines only), `design/fsb/PROVENANCE.md`, `android/DEVICE-GAP.md`
**Files scanned:** about 45 read in part or whole
**Pattern extraction date:** 2026-12-22
