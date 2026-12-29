---
phase: 13-settings
plan: 05
subsystem: phone-app
tags: [kotlin, compose, popup, accessibility, design-parity, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "SettingsCopy.BACK, CLOSE_MENU, CANCEL, ON (13-01); settingsPalette(), SettingsMotion, SettingsSizes and ic_st_back / ic_st_chevron_down (13-03)"
  - phase: 12-onboarding
    provides: "ObSwitch's transition mechanism, obFocusRing's ring, obShadow, ObTransition, the ic_ob_check drawable"
  - phase: 11-redesign
    provides: "ProductUi.kt (Header, colors, mono, dangerHue, warningHue, leftToRight), PanelCover.kt (OverPanel)"
provides:
  - "StatusMark(status), lifted out of Header, which keeps its signature and look"
  - "SettingsParts.kt: rememberCalm, Modifier.pressedWash, Modifier.settingsFocusRing, settingsText, SettingsPage, SettingsSection, SettingsCard, CardDivider, GroupHeading, CardNote, SettingsRow, OutsideRow, AccentRow, DangerRow, ValueRow, RowValue, FactsRow, RadioRow, EmptyRow, RowCheck, OnBadge, FsbSwitch, SwitchRow"
  - "SettingsMenu.kt: menuPosition (pure), MenuRow, SettingsMenu, MenuItem, ConfirmPanel"
  - "SettingsPartsTest: 7 tests, the menu's position and the parts' source pins"
affects: [13-07, 13-08, 13-09, 13-10, 13-11, 13-12, 13-14]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A pressed state is the design's wash, drawn from the interaction source's own press and release events in order, one frame apart, so a quick tap still shows; clicks pass indication = null"
    - "A popup that draws a CSS shadow keeps room around its content for the shadow (blur less or plus the offset per side) and closes on a tap in that room; its position provider places the content, not the room"
    - "A part's motion reads rememberCalm(), which reads ValueAnimator.areAnimatorsEnabled() when it composes and on every resume"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsParts.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsMenu.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsPartsTest.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt

key-decisions:
  - "The menu's popup keeps room for the design's shadow around the 232-wide menu (30 at the sides, 20 above, 40 below for 0 10px 30px); without it the popup window cuts the shadow off. The side room is less than the 35 dp between a menu and the screen's edge, so PopupProperties(focusable = true) keeps its default clipping and the menu is not pushed"
  - "Near the window's foot a menu opens above its row with the drop mirrored about the row (its foot 46 dp above the row's foot), and its pop then grows from its bottom edge (UD-20)"
  - "menuPosition takes the measured menu width, which is 232 dp, instead of writing 232 again; the test's 464 px popup gives the plan's 284"
  - "pressedWash is a composable modifier over the interaction source rather than an Indication, the mechanism ObSwitch already uses; each press and release is applied on the frame after it, in order"
  - "TalkBack reads each state once: a menu row's visible value and the Developer row's On badge are hidden, since the row's state description says them; a Price as value row reads its value as content, as UI-SPEC's page-link row does"
  - "RadioRow carries textStyle's localeList into a SpanStyle on the title, so TalkBack reads each language's own name in that language as well as drawing its glyphs"
  - "A confirm moves focus to Cancel when it opens; the scrim and the panel take taps through pointerInput, so neither is announced as a button"

patterns-established:
  - "SettingsPartsTest.materialGivesBehaviourOnly: in SettingsParts.kt and SettingsMenu.kt every .clickable(, .selectable( and .toggleable( passes indication = null, and the only Material3 imports are Text and Icon"
  - "Each page section (heading, card, note) goes in SettingsSection, since SettingsPage spaces its children 16 apart"

requirements-completed: []

# Metrics
duration: 11min
completed: 2026-12-22
---

# Phase 13 Plan 05: The Settings parts Summary

**Every Settings page can now be drawn from one set of parts in `SettingsParts.kt` and `SettingsMenu.kt`, each to the design's measures: the page with its home or sub-page header, the card, the rows, FSB's own switch, the menu under its row and the confirm over the whole panel. `Header` now calls the lifted `StatusMark(status)`, so sub-pages draw the same status. Nothing uses the parts yet; the app looks as before.**

## Performance

- **Duration:** about 11 min
- **Started:** 2026-12-22T21:24:22Z
- **Completed:** 2026-12-22T21:35Z
- **Tasks:** 2
- **Files modified:** 4 (3 created, 1 modified)

## Accomplishments
- **`StatusMark` (D-12):** the inner row of `Header(status)` is now `StatusMark(status)`, unchanged: the 8 dp dot, a gap of 7, and the 13 sp muted word. `Header` keeps its signature and calls it. PhoneDesignTest and ShellScreenTest pass unchanged.
- **The page (UI-SPEC "Frame"):**
  - `SettingsPage(status, title, back, scroll)` is one column that scrolls, with padding 24 and 16 between its children.
  - With no `back` it starts with `Header(status)`.
  - Otherwise it starts with the sub-page header: Back and the status mark on a 34-high row, a gap of 10, then the title at 24/30, weight 600, letter spacing -0.2, as a heading.
  - Back is 48 x 48 with radius 24 and the wash, placed 19 before the page's edge. Its `ic_st_back` icon is 10.6 x 17 and mirrors itself. TalkBack reads a button "Back".
- **Cards and words:**
  - `SettingsCard`: a 1 dp border, radius 12, the surface colour, its content inside the border and clipped to the inner corners (UD-1).
  - `CardDivider(start)`, `GroupHeading(text, bottom)`, `CardNote(text, color)` and `SettingsSection`, at the measures UI-SPEC lists.
- **Rows (D-14, D-38):**
  - `SettingsRow` is at least 56 high, with padding 10 and 16 and a gap of 16. It has an optional muted icon in a 24 box, the title at 15/21 weight 500, an optional note at 13/18 2 below (mono and kept left to right when `noteMono`), and an optional trailing part.
  - It is pressable, with the wash and the focus ring, only with an `onClick` and while enabled. A disabled row is drawn at .5 and announced disabled. TalkBack reads the title and the note as one, with `stateText` as the state.
  - The other kinds build on it: `OutsideRow` (`ic_external` 12 x 12), `AccentRow`, `DangerRow`, `ValueRow` (the value and the chevron-down, read as a button), `FactsRow` (not pressable, label and value merged), `RadioRow` (a radio button with the check) and `EmptyRow`.
- **`FsbSwitch` and `SwitchRow` (D-09):**
  - The switch is a 44 x 24 track, radius 12, with a 1.5 border. Its 18 thumb sits 1.5 inside the border and moves 20, toward the left in right to left.
  - Its off and on colours come from the palette and the theme.
  - Colours and the move take 200 ms `ease` through `ObTransition.drive`, and change at once when calm.
  - The switch takes no touch and has no semantics. The whole row is one `toggleable(role = Role.Switch)` with the wash.
- **Check and badge:**
  - `RowCheck` draws `ic_ob_check` in the accent. It goes from alpha 0 and scale .6 to 1 over 160 ms `ease`, and changes at once when calm (D-10).
  - `OnBadge` draws "On" with padding 1 and 7, a 1 dp border, radius 6, on the raised colour.
- **Pressed and focus (D-07, D-11, UD-17):**
  - `pressedWash` fades the palette's pressed wash in and out over 150 ms. No part has a ripple.
  - `settingsFocusRing` draws 2 dp of the accent inside the edge with radius 10. It shows for keyboard focus only, or at any focus with `always`.
  - `rememberCalm()` reads `ValueAnimator.areAnimatorsEnabled()` when it composes and on every resume.
- **Menus (D-10, D-36):**
  - `menuPosition` is pure. Left to right, the menu's end sits 10 dp in from the row's end; right to left, its start sits 10 dp in from the row's start. Its top is 46 dp down. Near the foot of the window it opens above the row, and it always stays inside the window.
  - `MenuRow` has `Role.DropdownList`, with its value as the state.
  - `SettingsMenu` is a `Popup` with `PopupProperties(focusable = true)`, 232 wide, with padding 6, radius 12, the menu border, the menu surface and the blurred menu shadow.
  - It comes in with the 140 ms pop from .94, from 90% along its top (10% in right to left), and it leaves at once.
  - TalkBack reads a pane named by the row's title, radio items in a group, and the "Close the menu" dismiss action.
  - `MenuItem` is at least 48 high, or 56 with a note. Choosing one saves and closes the menu.
- **Confirm (D-10, D-35, UD-8, UD-9):**
  - `ConfirmPanel` is drawn in `OverPanel { }` with the scrim. Back and a tap on the scrim cancel.
  - The panel is min(320, width less 32) wide, with padding 24, radius 28 and the dialog surface. The title is 24/32 and the body 14/20.
  - The buttons wrap to the end, Cancel in the accent first and then the action in the danger hue. Each is 40 high with 4 above and below, at least 58 wide, with the wash at radius 24.
  - Focus moves to Cancel. Nothing moves.
- **Tests:**
  - `SettingsPartsTest` has 7 cases (200 lines).
  - The full unit suite passes: 1720 tests, 0 failures, and the 1 test that is skipped on purpose.
  - `check-forbidden` and `check-repo-boundary` pass.
- **Mutation check:** three changes were each made and undone:
  - the above-the-row drop written as `anchor.top - popup.height`;
  - the confirm's buttons swapped;
  - the resume read removed from `rememberCalm`.

  Each change failed its own test and no other.

## Task Commits

1. **Task 1: Scaffold, status mark, card, rows, check and FsbSwitch** - `3cf7543` (feat)
2. **Task 2: Menus and the confirm panel, and SettingsPartsTest** - `6b66ecb` (feat)

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsParts.kt`: the page, headers, card, rows, check, badge, switch, wash, focus ring and `rememberCalm` (653 lines).
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsMenu.kt`: `menuPosition`, `MenuRow`, `SettingsMenu`, `MenuItem` and `ConfirmPanel` (303 lines).
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt`: `StatusMark` lifted out of `Header`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsPartsTest.kt`: 7 tests.

## Decisions Made
- **Room for the menu's shadow:**
  - A `Popup` is its own window, the size of its content, so a shadow drawn outside the menu would be cut off.
  - The popup's content is the menu plus room on each side: the blur, less the offset on the side the shadow leaves and plus it on the side it falls to. For `0 10px 30px` that is 30 at the sides, 20 above and 40 below. There the shadow has faded below 1% alpha.
  - `UnderRow` removes the room before it calls `menuPosition`, and moves the popup back by it.
  - A tap in the room closes the menu, as a tap on the design's page does. A tap on the menu between its items does nothing.
  - A menu's side is at least 35 dp from the screen's edge: the page's 24, the card's 1 and the menu's 10. That is more than the 30 dp room, so the default clipping cannot push the menu, and the properties stay `PopupProperties(focusable = true)`.
- **Above the row (UD-20):** the drop is mirrored about the row, so the menu's foot is 46 dp above the row's foot. For a 56-high row it covers the row by 10 from above, as it covers it by 10 from below. The pop then grows from the menu's bottom edge, the edge nearest the row.
- **The wash:**
  - It follows the interaction source's own press, release and cancel events. Each is applied on the next frame, in order, so a press and its release in the same frame still show a short wash.
  - `collectIsPressedAsState` would miss such a tap.
  - It runs frames only while the colour moves.
- **TalkBack reads each state once:**
  - A menu row's value is its state description, so the value's visible text is hidden.
  - The Developer row's state will be "On" (13-12), so `OnBadge` is hidden.
  - `ValueRow` (Price as) is a page link, so TalkBack reads its value as content after the title.
- **Language names in their own language:** `RadioRow` puts a `localeList` from `textStyle` into a `SpanStyle` on the title. The text TalkBack receives then carries the locale too.
- **The confirm's focus goes to Cancel,** the safe choice. The scrim and the panel take taps through `pointerInput`, so TalkBack does not offer either as a button.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing functionality] Room in the menu's popup for its shadow**
- **Found during:** Task 2
- **Issue:** UI-SPEC asks for the menu's blurred shadow. In a popup window the size of the menu, nothing outside the menu would be drawn.
- **Fix:** the popup holds room around the menu, computed from the shadow, and the position provider allows for it. Taps in the room close the menu, and the menu swallows its own taps.
- **Files modified:** SettingsMenu.kt
- **Commit:** 6b66ecb

**2. [Rule 2 - Correctness] `SettingsSection` for a page's sections**
- **Found during:** Task 1
- **Issue:** `SettingsPage` spaces its children 16 apart. Without a wrapper, a heading placed straight in the page would sit 8 + 16 above its card instead of 8, and a note 8 + 16 below it.
- **Fix:** `SettingsSection { }` is a column with no gap, as the design's `<section>` is. The page's KDoc says to use it.
- **Files modified:** SettingsParts.kt
- **Commit:** 3cf7543

**3. [Rule 2 - Correctness] TalkBack does not read a value twice**
- **Found during:** Tasks 1 and 2
- **Issue:** with `stateText` set, a visible value or badge would also be read as content, for example "Approval timeout, 20 s, drop-down list, 20 s".
- **Fix:** `RowValue(said = false)` and `OnBadge` clear their own semantics.
- **Files modified:** SettingsParts.kt, SettingsMenu.kt
- **Commits:** 3cf7543, 6b66ecb

### Additions beyond the plan
- **`settingsText(...)`:** the CSS line box `obText` uses, with letter spacing in sp at the px number (UI-SPEC "Units"). Every part's text style comes from it.
- **Extra parameters, all with defaults so the planned calls are unchanged:**
  - `SettingsRow` and `OutsideRow` take `leading`, for Help's Research marks in ink, accent or untinted, and Prometheus's letters (13-11).
  - `settingsFocusRing` takes `shape` (default radius 10) and `always`, for the search field (13-09).
  - `RowCheck` takes `modifier`, so a menu's check scales about its 16-wide box as `.ck` does.
  - `RadioRow` takes `noteMono` for the model ids (13-09).
  - `FsbSwitch` takes `modifier`.
- **`RowValue(value, said)`:** the value and the chevron-down, shared by `ValueRow` and `MenuRow`.
- **A seventh test, `theConfirmPutsCancelFirst`:**
  - Cancel comes before the action, and `confirm` is called once.
  - Back and the scrim cancel, and the panel swallows its own taps.
  - The width is min(320, width less 32), and focus is requested.

  It pins the T-13-16 and T-13-17 mitigations.
- **Stronger pins in the planned tests:**
  - Every `.clickable(`, `.selectable(` and `.toggleable(` passes `indication = null`, and the only Material3 imports are `Text` and `Icon`.
  - The menu's items are drawn inside the popup's block, and the confirm's buttons inside the `OverPanel` block.
  - Each moving part reads `rememberCalm()`.

Everything else was done as written.

## Issues Encountered
None. Both tasks compiled and passed their verify commands the first time.

## Known Stubs
None. The parts draw only what a page passes in. No page uses them yet: 13-07 to 13-11 arrange them, and 13-12 makes the tab their host.

## Threat Flags
None. The parts add no endpoint, file access or stored data. The menu's popup window and the confirm's cover are the surfaces T-13-16 and T-13-18 name, and they are mitigated as the register says:
- the cover clears the panel's semantics and the scrim takes every tap;
- Back and an outside tap close the menu;
- the menu has a dismiss action.

## Next Phase Readiness
- **Every page (13-07 to 13-11):**
  - Draw through `SettingsPage(status, title, back, scroll) { ... }`.
  - Put each heading, card and note in `SettingsSection { }`.
  - Make a card of radio rows `SettingsCard(Modifier.selectableGroup())`.
  - A menu is `MenuRow(title, value, choices, label, note = { ... }) { choice -> write }`.
  - A danger row sets `asking = true`, and `if (asking) ConfirmPanel(title, body, action, cancel = { asking = false }) { asking = false; run() }`.
- **13-07:**
  - The card link takes `pressedWash(source, RoundedCornerShape(12.dp))` and `settingsFocusRing(source)`, with `clickable(source, indication = null, ...)`.
  - The card button takes the same with radius 10.
- **13-09:**
  - The search field is `settingsFocusRing(source, RoundedCornerShape(12.dp), always = true)`, with the field's own `interactionSource = source`.
  - Price as is `ValueRow(PRICE_AS, value, onClick = if (read) open else null)`. A row with no `onClick` is not pressable and is not dimmed, so it does not flicker while the price table is read.
- **13-11:**
  - Help's Research rows draw their marks through `leading = { ... }`.
  - Discord is `SettingsRow(..., enabled = false, onClick = null)`, drawn at .5 and announced disabled.
- **13-12:**
  - The Developer row is `stateText = if (debug) SettingsCopy.ON else null` with `trailing = { if (debug) OnBadge() }`. The badge is silent, so TalkBack reads "Developer, On".
  - Its `noMaterialPiecesInSettings` regex for `Switch(` already passes on both files.

## Self-Check: PASSED
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsParts.kt (653 lines, at least 250; all six planned signatures; Role.Switch in SwitchRow's toggleable)
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsMenu.kt (303 lines, at least 150; menuPosition, PopupProperties(focusable = true), OverPanel {)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsPartsTest.kt (200 lines, at least 60; 7 @Test)
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/ProductUi.kt (StatusMark(status: String) once, Header(status: String) once, Header calls StatusMark(status))
- FOUND: commit 3cf7543
- FOUND: commit 6b66ecb

---
*Phase: 13-settings*
*Completed: 2026-12-22*
