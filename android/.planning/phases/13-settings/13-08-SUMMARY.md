---
phase: 13-settings
plan: 08
subsystem: phone-app
tags: [kotlin, compose, canvas, accessibility, locale, design-parity, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "SettingsCopy NEARBY_TERMINAL, ROUND_TRIP, THIS_PHONE, NO_ANSWER, ms, terminalName, transport, address, bindingExpires, unpairBody, ALL_LANGUAGES and the Appearance words (13-01); HandsetState.roundTrip (13-02); settingsPalette, SettingsMotion THEME_THUMB, LABEL, PICTURE, PICTURE_OFF_ALPHA and ic_st_pulse (13-03); SettingsWrites.phone, SettingsWrites.look and settingsWrite (13-04); SettingsPage, SettingsSection, SettingsCard, CardDivider, GroupHeading, CardNote, FactsRow, AccentRow, DangerRow, RadioRow, SwitchRow, ConfirmPanel, settingsText, settingsFocusRing and rememberCalm (13-05); CardState and cardRight (13-07)"
  - phase: 11-redesign
    provides: "Languages (all, PHONE, choices, of, nameOf, chosen, choose), phoneSettings(), appearance(), PillPosition, SettingsActions.unpair, OverviewCopy.RECONNECT, ShellCopy.theme, mono, leftToRight"
provides:
  - "Fact and terminalFacts(state): the Nearby terminal facts card's rows for each connection state (D-17, D-38)"
  - "TerminalPage(status, scroll, back, state, dial, deviceId, binding, now, serviceOn, bound, unpaired): Nearby terminal with its facts, Reconnect automatically and Unpair behind the design's confirm"
  - "AppearancePage(status, scroll, back), ThemeSegments(selected, choose) and PillPictures(selected, choose) (D-18)"
  - "LanguagePage(status, scroll, back) and phoneLanguageName(locale) (D-19, UD-13)"
  - "THEMES and themeIndex(theme)"
  - "SettingsPagesTest: 7 tests"
affects: [13-12, 13-13, 13-14, 13-16]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A label whose colour fades passes a ColorProducer to BasicText, read only while the words are drawn, so a 200 ms fade redraws them and recomposes nothing"
    - "An SVG group's opacity is drawn with drawContext.canvas.saveLayer and an alpha Paint, so the group composites as one and a stroke does not show through its own fill"
    - "A drawing from the design's viewBox is drawn in its own units inside scale(density, Offset.Zero), so every number in the Kotlin is the SVG's number"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPages.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsPagesTest.kt
  modified: []

key-decisions:
  - "Round trip reads as the home card's right side (cardRight): the pulse and the ms while bound, empty before the first answer (UD-2), and No answer yet while reconnecting, drawn on its own with no pulse, since the pulse goes with a measured ms"
  - "Address, Paired over and This phone stay empty until the host has read the binding's record (deviceId non-null), so the cable's loopback address or android-legacy never shows for a moment"
  - "The Unpair confirm shows only while asking and the record is read with a secret in it, and runs as before: confirm closes, SettingsActions.unpair on the main thread, the toast on the application's context, then unpaired()"
  - "The Language page's Same as phone row and the 14 languages are one radio group (one selectableGroup column around both cards), since they are one choice; TalkBack counts fifteen"
  - "The theme thumb starts at the start, so on the right in right to left, as UI-SPEC asks; the HTML's absolute left would not mirror"
  - "The theme control's touch area is UI-SPEC's 50, drawn as card padding 3 plus a 50-high row with the 40 track 5 inside it, the same 56 the design's 8 + 40 + 8 makes"
  - "A pill picture's border colour and its pill's opacity move with one 0-to-1 progress over SettingsMotion.PICTURE, since the design gives both the same 200 ms ease"
  - "Segments and pill choices keep the keyboard focus ring: the design's button:focus-visible covers its .one buttons too. Neither has a wash"
  - "The page does not hold the fast ping itself; the host calls WatchRoundTrip() for the Terminal route (13-12)"

patterns-established:
  - "SettingsPagesTest.thePillPicturesAreTheDesigns: each drawn line of PillPicture is pinned, and the same numbers are found in SettingsAppearance.html's svg and .ph rule"
  - "SettingsPagesTest.theLanguageIsReadAgainAfterEveryChoice: Languages.choose( is called twice, only in LanguagePage, and never inside a settingsWrite or withContext block"

requirements-completed: []

# Metrics
duration: 8min
completed: 2026-12-22
---

# Phase 13 Plan 08: Nearby terminal, Appearance and Language Summary

**Three Settings pages now exist in `SettingsPages.kt`, ready for the host (13-12) to route. Nearby terminal shows the facts for each connection state, Reconnect automatically, and Unpair behind the design's confirm. Appearance has the segmented Theme control, the two pill pictures drawn number for number, and the highlights and ripples switches. Language lists Same as phone and the 14 languages in their own scripts. Every choice saves when it is tapped. The app looks as before until 13-12 routes these pages.**

## Performance

- **Duration:** about 8 min
- **Started:** 2026-12-22T22:24:25Z
- **Completed:** 2026-12-22T22:32:47Z
- **Tasks:** 2
- **Files modified:** 2 (both created)

## Accomplishments
- **Nearby terminal (D-17, D-38):**
  - `terminalFacts(state)` gives the facts card's rows:
    - Bound and Reconnecting: Round trip, Address, Paired over, This phone and Binding expires.
    - Disconnected: Round trip is dropped, and the accent Reconnect row comes last.
    - FSB off: Round trip is dropped, with no Reconnect.
    - Not paired: no rows. The page then closes itself through `LaunchedEffect(state) { if (state == CardState.NotPaired) back() }`.
  - **Round trip** is the live `HandsetState.roundTrip`, read through `cardRight`. It shows `ic_st_pulse` at 16 x 16, a gap of 6 and the ms in tabular figures. It is empty before the first answer and reads "No answer yet" while reconnecting.
  - **Address and This phone** are mono at 14/21 with letter spacing -0.22, inside `leftToRight()`.
  - **Paired over and Binding expires** are sans at 15/21, muted.
  - **Reconnect** is Overview's: `PhoneAccessibilityService.active?.reconnectNow()`.
  - **Reconnect automatically** saves on tap through `SettingsWrites.phone`, and its note follows the card.
  - **Unpair this agent** is a danger row that only asks. The confirm's body comes from `unpairBody(terminalName(deviceId), serviceOn, bound)`. Confirming closes the panel, runs `SettingsActions.unpair(context)` on the main thread, shows the "Agent unpaired" toast on the application's context, and calls `unpaired()`.
  - The page reads no secret and nothing of the stored binding. The host passes the dial, the device id, the expiry and the clock.
- **Appearance (D-18):**
  - **`ThemeSegments`:**
    - A card with padding 8 and 12 holds a 40-high track with a 1 dp `outlineVariant` border and radius 10.
    - The thumb is a third of the track at radius 10, with a 1 dp `segmentThumbBorder` on `secondaryContainer`. It slides over 250 ms `(.2, .8, .2, 1)`, and moves at once when calm.
    - The labels are 14/20 weight 500. Each fades between muted and `onSecondaryContainer` over 200 ms.
    - The three thirds are radio buttons in a `selectableGroup()`. The touch area is 50 high, with no wash.
  - **`PillPictures`:**
    - A card holds a centred row with gap 28 and padding 16 / 16 / 10. It is a `selectableGroup()` that TalkBack names "Pill position".
    - Each edge is a radio button: an 88 x 112 picture (radius 15, a 1.5 border) above "Top" or "Bottom".
    - Inside each picture, an 85 x 109 `Canvas` draws the design's SVG in its own units: the camera dot, the home bar and the pill group at (14.5, 15) or (14.5, 74).
    - The pill's opacity goes from .38 to 1, composited as one group, and the border goes from `pictureBorder` to `pictureSelected`. Both take 200 ms.
    - The drawing is hidden from TalkBack.
  - **`AppearancePage`:** Theme, Pill position and its note, then Animated action highlights and Tap ripples. All four save through `SettingsWrites.look` and read back through `appearance()`.
- **Language (D-19, UD-13):**
  - The choice is read with today's two lines, `val choices by Languages.choices.collectAsState()` and `remember(LocalConfiguration.current, choices) { Languages.chosen(context) }`.
  - "Same as phone" shows the phone's own language as its note:
    - `LocaleManager.systemLocales` on Android 13 and later, `Resources.getSystem()` before that;
    - the name through `phoneLanguageName`: the app's name where the app has words in that language, otherwise the platform's name for it in itself.
  - "All languages" follows with the 14 of `Languages.all`, divided 16 to 16. Each is drawn with `TextStyle(localeList = LocaleList(tag))`.
  - A tap calls `Languages.choose(context, tag)` on the main thread, straight from the click.
- **Tests:**
  - `SettingsPagesTest` has 7 cases (326 lines). `LanguagesTest` still passes.
  - The full unit suite passes: 1761 tests, 0 failures, and the 1 test that is skipped on purpose.
  - `:app:compileDebugKotlin` succeeds with no warning in the new file.
  - `check-forbidden` and `check-repo-boundary` pass.

## Task Commits

1. **Task 1: Nearby terminal** - `38e28f7` (feat)
2. **Task 2: Appearance and Language** - `3b99641` (feat)

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPages.kt` (561 lines):
  - `Fact` and `terminalFacts`;
  - `TerminalPage` with its private `RoundTrip` and `FactValue`;
  - `AppearancePage`, `ThemeSegments` and `PillPictures`, with the private `Segment`, `labelInk`, `PillChoice` and `PillPicture`;
  - `THEMES` and `themeIndex`;
  - `LanguagePage`, the private `phoneLanguage`, and `phoneLanguageName`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsPagesTest.kt` (326 lines): 7 tests.

## Decisions Made
- **Round trip while reconnecting (discretion, as the plan asked to record):** it reads "No answer yet", as the card does, through the same `cardRight`. It is drawn without the pulse, because the pulse goes with a measured ms. The card's turning arrow is private to `ConnectionCard.kt` and belongs to the card's 14 sp line.
- **The Language page is one radio group:**
  - A `Column(Modifier.fillMaxWidth().selectableGroup())` holds both sections, so TalkBack counts Same as phone and the 14 languages as one choice of fifteen.
  - Per-card groups would make Same as phone "1 of 1".
  - The HTML has no radiogroup there, so nothing visible changes.
- **The theme thumb in right to left:** it starts at the start, as UI-SPEC says ("System sits at the start (right)"). The HTML positions the thumb with `left` and `translateX`, which would not mirror.
- **The theme control's touch area:** UI-SPEC's 50, centred on the 40 track. The card's padding becomes 3 above and below, so the card is still 56 high inside, as the design's 8 + 40 + 8. The HTML's `inset: -5px` sits inside the track's border, which would give 48. The plan and UI-SPEC name 50.
- **One progress per picture:** the border colour and the pill's opacity have the same 200 ms `ease` in the design. One `FloatTransition` from 0 to 1 drives both. Colours mix in premultiplied sRGB through `CssMotion.mix`, so a reversal mid-way gives what two CSS transitions would.
- **Keyboard focus ring on the segments and the pill choices:** the design's `button:focus-visible` rule covers its `.one` buttons. Neither has a wash, as the design draws none.
- **The fast ping:** the page does not call `WatchRoundTrip()`. The host calls it for the Terminal route (13-12, D-15).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Correctness] No wrong facts before the binding's record is read**
- **Found during:** Task 1
- **Issue:** the host passes `stored?.first` and `stored?.second`, which are null until its IO read finishes, for example after the activity is made again. With those nulls, `address(null)` is the cable's `127.0.0.1:7225`, `transport(null)` is "USB cable", and `terminalName(null)` is `android-legacy`. All three would show briefly on a Wi-Fi binding.
- **Fix:**
  - Address, Paired over and This phone stay empty while `deviceId` is null. Every pairing stores a device id, so a read record always has one. That is the same rule the plan gives Unpair.
  - The rows stay in place, so nothing moves when the values arrive.
- **Files modified:** SettingsPages.kt
- **Commit:** 38e28f7

**2. [Rule 2 - Correctness] The confirm follows the record too**
- **Found during:** Task 1
- **Issue:** the confirm's `asking` flag is saveable. If the binding went while it was open, the confirm would stay up for a pairing that no longer exists.
- **Fix:** the confirm shows only while `asking && unpairable`, the same condition as its row.
- **Files modified:** SettingsPages.kt
- **Commit:** 38e28f7

### Additions beyond the plan
- **Pure helpers, each tested on the JVM:**
  - `THEMES` and `themeIndex`: an unknown stored theme is System, as `FsbProductTheme` reads it.
  - `phoneLanguageName`, the "Same as phone" note's rule. The test covers es-MX, pt-BR, zh-HK, zh-Hans-SG and a language the app has no words in.
- **Stronger pins in the planned tests:**
  - **Test 1** also checks that Round trip shows only while there is a connection to time and Reconnect only while a drop waits. It also checks the page's order and the mono run of each value.
  - **Test 3** checks the action's order inside the confirm: close, unpair, toast, `unpaired()`. It also checks that nothing in the action leaves the main thread.
  - **Test 6** checks that the file's only two `.selectable(` both pass `indication = null` and `Role.RadioButton`, and that there is no `ripple(`.
  - **Test 7** checks every drawn line of the picture and the same numbers in the design's HTML.

Everything else was done as written.

## Issues Encountered
- Both tasks' verify commands passed the first time.
- **What was not run:** no app, device, emulator or adb.

## Known Stubs
None. Each page draws what the stores and the host give it. Nothing routes to them yet; 13-12's host does.

## Threat Flags
None. The pages add no endpoint, file access or stored data. Each threat in the plan's register is mitigated as listed:
- **T-13-26:** the page takes only the dial, the device id and the expiry. `nearbyTerminalReadsNoSecret` pins that no secret, fingerprint, unlock or stored-binding read is in the file.
- **T-13-27:** Unpair runs once, only from the confirm's action, followed by today's toast. `unpairAsksFirstAndRunsAsToday` pins this.
- **T-13-28:** the address and the terminal name are mono inside `leftToRight()`.
- **T-13-29:** every Appearance write goes through `SettingsWrites.look`, which reads fresh under its lock.

## Next Phase Readiness
- **13-12, the host:**
  - Route `Terminal` to `TerminalPage(status, scroll, back, card, stored?.first, stored?.second, binding, now, serviceOn, bound) { go(SettingsStack.home()) }`.
  - Route `Appearance` to `AppearancePage(status, scroll, back)` and `Language` to `LanguagePage(status, scroll, back)`.
  - Call `WatchRoundTrip()` for Home and Terminal only.
- **13-12, the tests:**
  - Repoint `ShellScreenTest.theSavedLanguageIsReadAgainAfterEveryChoice` to the body of `internal fun LanguagePage(`. Both of its pins are there verbatim.
  - `SettingsActions.unpair(` is in SettingsTab.kt and in SettingsPages.kt until 13-12 rewrites the tab. Its "exactly once across settingsFiles" pin holds only after that.
- **13-13:** `PillPositionPicker(` is no longer needed by any Settings page. The file can go as planned, with `PillPosition.alignment()` moved.
- **Device check for 14:** add these to DEVICE-GAP's Phase 13 section:
  - Nearby terminal against `01/02`, `02/02 Terminal over USB`, `02/05 Terminal disconnected` and `02/15 Unpair FSB off`;
  - Appearance against `01/03`, including the thumb's slide and the pictures' fade, and the thumb in Hebrew or Arabic;
  - Language against `01/04`, and that a tap returns to Language after the screen is made again on Android 12 and on 13 or later;
  - TalkBack on the theme thirds, the Pill position group and the fifteen language rows.

## Self-Check: PASSED
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsPages.kt (561 lines, at least 250). It holds `internal fun TerminalPage(`, `internal fun terminalFacts(state: CardState): List<Fact>`, `internal fun AppearancePage(`, `internal fun LanguagePage(`, `internal fun ThemeSegments(`, `internal fun PillPictures(`, `remember(LocalConfiguration.current, choices) { Languages.chosen(context) }` and `Role.RadioButton` twice. It has 1 `SettingsActions.unpair(` and 0 `readSecret|TokenStore`.
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsPagesTest.kt (326 lines, at least 60; 7 @Test)
- FOUND: commit 38e28f7
- FOUND: commit 3b99641

---
*Phase: 13-settings*
*Completed: 2026-12-22*
