---
phase: 13-settings
plan: 03
subsystem: phone-app
tags: [kotlin, compose, vector-drawable, design-parity, font-awesome, junit4]

# Dependency graph
requires:
  - phase: 12-onboarding
    provides: "shell/OnboardingPalette.kt (cssColor, CssShadow), shell/OnboardingMotion.kt (ObTransition), the ic_ob_bell and ic_ob_check drawables, OnboardingParityTest's no-copy rule"
  - phase: 13-settings
    provides: "design/fsb/settings/ vendored and PROVENANCE's \"## Settings design\" section (13-01)"
provides:
  - "11 vector drawables: ic_st_back (auto-mirrored), ic_st_pulse (owner's stroke), ic_st_palette, ic_st_globe, ic_st_terminal, ic_st_circle_play, ic_st_user_shield, ic_st_screwdriver_wrench, ic_st_chevron_down, ic_st_rotate, ic_st_newspaper"
  - "SettingsPalette.Dark / .Light: 27 colours by name (NAMES), css map as the HTML writes it, menuShadow, MENU_SHADOW_CSS, KILL_WARN_LIGHT(_CSS)"
  - "@Composable settingsPalette(), picked by colors.background.luminance() as dangerHue() picks"
  - "SettingsMotion: WASH, SWITCH, CHECK, CHECK_FROM_SCALE, MENU_POP, MENU_FROM_SCALE, MENU_ORIGIN_X, THEME_THUMB, LABEL, PICTURE, PICTURE_OFF_ALPHA, SPIN_MS, HUSH_MS, HUSH_STEP_MS, HUSH_LOW_ALPHA, TRACE_STEP_MS"
  - "SettingsSizes: rows, icon box, card, dividers, menu, confirm, FsbSwitch, Back and focus ring"
  - "SettingsParityTest: 7 tests against design/fsb/settings/html"
affects: [13-05, 13-06, 13-07, 13-08, 13-09, 13-10, 13-11, 13-14]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A design colour is held as the HTML's own text and read with cssColor, and the test finds that text in the page in its role: the text around the value is written out with {} for the value, and the same text is checked in the dark page and its Light twin"
    - "An icon is pinned to its row: the test names the page, the svg's line and a word within two lines above or three below, so ic_st_globe cannot quietly become the Appearance icon"
    - "Motion and sizes are checked by turning the constant back into CSS text (150 ms to .15s, 1.5.dp to 1.5px) and finding it in the page"

key-files:
  created:
    - android/app/src/main/res/drawable/ic_st_back.xml
    - android/app/src/main/res/drawable/ic_st_pulse.xml
    - android/app/src/main/res/drawable/ic_st_palette.xml
    - android/app/src/main/res/drawable/ic_st_globe.xml
    - android/app/src/main/res/drawable/ic_st_terminal.xml
    - android/app/src/main/res/drawable/ic_st_circle_play.xml
    - android/app/src/main/res/drawable/ic_st_user_shield.xml
    - android/app/src/main/res/drawable/ic_st_screwdriver_wrench.xml
    - android/app/src/main/res/drawable/ic_st_chevron_down.xml
    - android/app/src/main/res/drawable/ic_st_rotate.xml
    - android/app/src/main/res/drawable/ic_st_newspaper.xml
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPalette.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsParityTest.kt
  modified:
    - design/fsb/PROVENANCE.md

key-decisions:
  - "Palette values are the HTML's own text: the plan's abbreviated menu shadow alpha (.35) and scrim (.6) are held as `0 10px 30px rgba(0,0,0,0.35)` and `rgba(0,0,0,0.6)`, which is what the pages write"
  - "traceGrid is the one value the HTML does not write as rgba: its dots are a solid fill under the rect's opacity (.085 dark, .1 light). The palette holds them together as rgba, and the test rebuilds that rgba from the two attributes"
  - "SettingsPalette's constructor is private and checks that its keys are NAMES in order, so only Dark and Light exist"
  - "The light Kill note colour is SettingsPalette.KILL_WARN_LIGHT (#a14f04). Dark has no constant: the note there reads warningHue(), and the test checks that SettingsAgentMuted.html writes FsbTokens.darkWarning"
  - "ic_st_pulse is one drawable at 15 x 15. The terminal's facts row draws the same path at 16 x 16, so that size is set at use"
  - "Three motion values beyond the plan's list, each pinned to the CSS: MENU_ORIGIN_X .9 (transform-origin 90% 0), PICTURE_OFF_ALPHA .38 (.ph .in) and HUSH_LOW_ALPHA .45 (@keyframes hush)"

patterns-established:
  - "SettingsParityTest.thePaletteIsTheDesigns: every name in SettingsPalette.NAMES must have a page and a context in the test, so a new colour fails until it is checked against the design"
  - "SettingsParityTest.everySettingsIconIsTheDesignsPath: the set of ic_st_ files must equal the test's list, so a new Settings icon fails until the test names its svg"

requirements-completed: []

# Metrics
duration: 12min
completed: 2026-12-22
---

# Phase 13 Plan 03: Settings icons, palette and motion constants Summary

**The design's 11 missing icons are now `ic_st_*` vector drawables, each with its svg path copied byte for byte. Every colour, timing and shared size the Settings pages need beyond the theme is a named constant in `SettingsPalette.kt`. `SettingsParityTest` checks all of them against the vendored HTML in both themes.**

## Performance

- **Duration:** about 12 min
- **Started:** 2026-12-22T20:57Z
- **Completed:** 2026-12-22T21:09Z
- **Tasks:** 2
- **Files modified:** 14 (13 created, 1 modified)

## Accomplishments
- **Icons (D-08, D-40):**
  - A script outside the design folder wrote the 11 drawables straight from their svg lines. For each one it checked the viewBox and drawn size against UI-SPEC "Icons", that the svg has a single path and that the path has no fill-rule.
  - 10 are Font Awesome Free. Each has the CC BY 4.0 credit on line 2 and fill `#ffffff`, so the tint at use sets the colour.
  - `ic_st_pulse` is the owner's stroke path: width 2.2, round caps and joins, no fill. Line 2 credits the owner's design.
  - Only `ic_st_back` is `autoMirrored`.
- **Nothing reused by mistake:** I compared every svg path in all 70 pages with every drawable in `res/drawable`.
  - The bell matches only `ic_ob_bell`, and the check matches only `ic_ob_check`. Neither is copied.
  - None of the 11 new paths matches an existing drawable.
  - `ic_back`, `ic_chevron` and `ic_shield_half` match no design path.
- **PROVENANCE:** the "## Settings design" section lists each `ic_st_` drawable with its Font Awesome name and row (or "the owner's pulse path"). It names the reused `ic_ob_bell` and `ic_ob_check`, and says `ic_back`, `ic_chevron` and `ic_shield_half` were not reused because their paths differ. The zip hash text is unchanged.
- **`SettingsPalette` (D-06, D-35):**
  - 27 colours per theme, each held as the HTML writes it and read once with `cssColor`.
  - `menuShadow` is parsed with `CssShadow.parse`.
  - The light `dialogSurface` is `#ece6f0` and the dark one is `#141414`.
  - `settingsPalette()` follows the theme the screen draws in.
- **`SettingsMotion` (D-10, D-11, D-36):**
  - Transitions: the 150 ms wash; 200 ms for the switch, labels and pictures; the 160 ms check from scale .6.
  - The menu: the 140 ms `pop` on `(.2, .8, .3, 1)` from .94, origin .9.
  - The theme thumb: 250 ms on `(.2, .8, .2, 1)`.
  - Loops: the 1.1 s spin; the 1.4 s hush with a 120 ms row step and alpha .45 at its midpoint; `TRACE_STEP_MS = 4000.0 / 92`.
- **`SettingsSizes`:** the shared measures from UI-SPEC "Components", each with its CSS in its KDoc.
- **`SettingsParityTest`** has 7 tests:
  - icon path, viewport, size and row;
  - credits;
  - bell and check reused, not copied;
  - provenance;
  - palette in both themes;
  - motion;
  - sizes.
- **Mutation check:** I changed the light dialog surface, the wash timing, the menu width and one globe coordinate. Each change failed its own test and no other, then the files were restored.

## Task Commits

1. **Task 1: The 11 ic_st_ drawables, and PROVENANCE's list of them** - `06a7912` (feat)
2. **Task 2: SettingsPalette and motion constants, and SettingsParityTest against the HTML** - `366432e` (feat)

## Files Created/Modified
- `android/app/src/main/res/drawable/ic_st_*.xml` (11 files): the design's icons.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPalette.kt`: `SettingsPalette`, `settingsPalette()`, `SettingsMotion`, `SettingsSizes`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsParityTest.kt`: the parity test, 386 lines.
- `design/fsb/PROVENANCE.md`: the Settings icons list, inside "## Settings design" only.

## Decisions Made
- **Text as the HTML writes it:** a colour is the page's text, not the UI-SPEC table's shorthand. So the scrim is `rgba(0,0,0,0.6)` and the menu shadow is `0 10px 30px rgba(0,0,0,0.35)`.
- **traceGrid:** the HTML draws the grid as a `#ffffff` (or `#291d14`) dot under `opacity="0.085"` (or `"0.1"`). The palette holds `rgba(255,255,255,0.085)` and `rgba(41,29,20,0.1)`, and the test rebuilds those strings from the two attributes.
- **Trace colours by layer:** the test reads the trace's two path svgs on the Bound, Reconnecting and Disconnected pages. The first must stroke only the base colour and the second only the head colour.
- **A closed palette:** the constructor is private and its keys must be `NAMES`, in order.
- **The Kill note:** the light colour is a companion constant, and dark stays `warningHue()` at the use site, as the plan offered.
- **Beyond the plan's lists, each pinned by the test to its CSS:**
  - `SettingsMotion`: `MENU_ORIGIN_X`, `PICTURE_OFF_ALPHA` and `HUSH_LOW_ALPHA`.
  - `SettingsSizes`: `MENU_PAD_V` 6, `CONFIRM_PADDING` 24, `SWITCH_RADIUS` 12, `SWITCH_BORDER` 1.5 and `BACK_RADIUS` 24.

## Deviations from Plan

### Auto-fixed Issues

None needed a fix.

### Additions beyond the plan
- **A seventh test, `theSizesAreTheDesigns`:** the plan asked for `SettingsSizes` but listed no test for it. Without one, a size could drift from the CSS without any test failing, so this test checks each size against the page's text in both themes.
- **The extra constants listed under Decisions:** they close the remaining stray literals the parts plans (13-05, 13-08, 13-10) would otherwise write by hand. Each is pinned to its CSS.
- **A private constructor for `SettingsPalette`:** the plan's signature was `SettingsPalette(val css: Map<String, String>)`. A private constructor with a names check keeps the palette to the design's two themes. `Dark`, `Light`, `css` and `NAMES` are as the plan specified.

Everything else was done as written. Every design svg's path was checked against every existing drawable, and none of the 11 matched one, so nothing was reused in place of a new `ic_st_` file.

## Issues Encountered
- **No problems in the build or the tests:** both tasks' verify commands passed the first time. The full unit suite passes: 1704 tests, 0 failures, and the 1 test that is skipped on purpose.
- **One KDoc line number:** the first draft cited the wrong `Settings.html` line for the divider. It is line 84, corrected before the commit.
- **Repo checks:** `node android/check-forbidden.mjs` and `node scripts/check-repo-boundary.mjs` both pass.
- **Two progress tables in the ROADMAP:** `roadmap.update-plan-progress` updates only the first. The second, under "## Progress", still said 1/16 after 13-02, so I set both to 3/16.

## Threat Flags
None. The plan adds icons, colours and timings copied from the vendored HTML at build time. There is no runtime loading, endpoint or data.

## Known Stubs
None. Nothing draws these constants yet. 13-05 (the parts), 13-06 (the trace), 13-07 (the card), 13-08 (pictures), 13-09 (the Kill note) and 13-10 (the skeleton) read them.

## Next Phase Readiness
- **13-05:** `settingsPalette()` (divider, pressed, menu, dialog, scrim, switch), `SettingsMotion` (WASH, SWITCH, CHECK, MENU_POP) and `SettingsSizes`. `ic_st_back` is auto-mirrored, so Back needs no `autoMirror()` modifier for this drawable.
- **13-06:** the trace colours by state, `traceBox`, `traceRing`, `traceGrid` and `SettingsMotion.TRACE_STEP_MS`.
- **13-09:** `SettingsPalette.KILL_WARN_LIGHT` for the muted Kill note in light.
- **13-11:** the Font Awesome notice can name the ten `ic_st_` Font Awesome files PROVENANCE now lists.

## Self-Check: PASSED
- FOUND: android/app/src/main/res/drawable/ic_st_back.xml, ic_st_pulse.xml, ic_st_palette.xml, ic_st_globe.xml, ic_st_terminal.xml, ic_st_circle_play.xml, ic_st_user_shield.xml, ic_st_screwdriver_wrench.xml, ic_st_chevron_down.xml, ic_st_rotate.xml, ic_st_newspaper.xml (11)
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPalette.kt (contains "#ece6f0", internal object SettingsMotion, TRACE_STEP_MS = 4000.0 / 92)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsParityTest.kt (7 @Test, 386 lines)
- FOUND: design/fsb/PROVENANCE.md (12 lines naming ic_st_, all in "## Settings design")
- FOUND: commit 06a7912
- FOUND: commit 366432e

---
*Phase: 13-settings*
*Completed: 2026-12-22*
