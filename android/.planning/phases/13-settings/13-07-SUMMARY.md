---
phase: 13-settings
plan: 07
subsystem: phone-app
tags: [kotlin, compose, accessibility, lifecycle, design-parity, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "SettingsCopy NEARBY_TERMINAL, NO_TERMINAL, NO_PAIRING, NO_ANSWER, ms, linkOver, address, joined (13-01); HandsetState.roundTrip and answers, PhoneAccessibilityService.activeState and watchRoundTrip() (13-02); settingsPalette, SettingsMotion.SPIN_MS and ic_st_pulse / ic_st_rotate (13-03); SettingsCard, pressedWash, settingsFocusRing, rememberCalm, settingsText (13-05); TraceState and ConnectionTrace (13-06)"
  - phase: 11-redesign
    provides: "overviewStatus (ShellScreen.kt), OverviewCopy.RECONNECT and PAIR, ProductUi's mono and colors, Words.leftToRight"
provides:
  - "CardState (Bound, Reconnecting, Disconnected, NotPaired, FsbOff) and CardButton (Reconnect, Pair)"
  - "Pure mappings: connectionCard(bound, reconnecting, waiting, pairedButOff), CardState.trace(), pressable(), button(), CardButton.label(), cardTitle, cardRight, cardLine2, cardLine2Text, cardLines, cardLabel, turnAngle"
  - "@Composable ConnectionCard(state, dial, roundTrip, answers, open, reconnect, pair): the home's card, ready for 13-12 to place"
  - "@Composable WatchRoundTrip(): holds the 2 s ping inside LifecycleStartEffect while the activity is started"
  - "ConnectionCardTest: 7 tests"
affects: [13-08, 13-12, 13-14]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A card's TalkBack name and its drawn words come from the same pure functions (cardTitle, cardRight, cardLine2), so the two cannot drift"
    - "An action drawn over a card at an absolute place is a sibling of the card's link in one Box, and the link's text keeps clear of it by the button's width, measured with rememberTextMeasurer in the same style the button draws"
    - "A screen-held resource that must let go when the activity stops is taken in LifecycleStartEffect and released in onStopOrDispose, not in a DisposableEffect"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionCard.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConnectionCardTest.kt
  modified: []

key-decisions:
  - "WatchRoundTrip uses LifecycleStartEffect where D-15 names a DisposableEffect: a DisposableEffect lets go only when the page leaves composition, and a page stays composed while its activity is stopped, so the 2 s ping would run on in the background; LifecycleStartEffect lets go on stop or dispose and takes the hold again on start, which is D-15's own rule"
  - "The card button is 32 high inside its 1 dp border, 34 in all, as the HTML's content box and the design's picture draw it (the light Disconnected PNG measures 32 of fill, 34 outside, 17 above the card's inside edge and 16 from its end); the 48 dp touch area is centred on the 34"
  - "The link's text block keeps clear of the button by the button's measured width plus line 1's gap of 10. In English at the design's size every word fits beside the button, so the card looks as drawn; in Russian, and with French's Not paired note, the words would otherwise run under the button at the default font size"
  - "The button's word is a BasicText measured by rememberTextMeasurer in the same TextStyle, so the reserve equals the drawn width"
  - "The button keeps the pressed wash over its raised fill, as UI-SPEC asks, although the HTML's inline background would hide a:active's wash there"
  - "The host wires the actions (13-12): reconnect = { PhoneAccessibilityService.active?.reconnectNow() } and pair = scan; ConnectionCard takes them as parameters and its KDoc says so"

patterns-established:
  - "ConnectionCardTest.theButtonIsNotInsideTheLink: CardLink's block holds the clickable and the trace but no button word, CardAction or action callback; the card's Box holds CardLink before CardAction; the only Material3 imports are Text and Icon, and every clickable passes indication = null"
  - "ConnectionCardTest.watchingIsHeldOnlyWhileStarted: WatchRoundTrip takes watchRoundTrip() inside LifecycleStartEffect and closes it in onStopOrDispose, and the file's code (comments excluded) has no DisposableEffect("

requirements-completed: []

# Metrics
duration: 10min
completed: 2026-12-22
---

# Phase 13 Plan 07: The connection card Summary

**I built the home's connection card. It shows the trace, "Nearby terminal" or "No terminal", the live round trip with the pulse, and the address with its transport, in the design's five states and in FSB off. Reconnect and Pair sit beside the card's link, not inside it, so TalkBack reads the card as one named button and the action as a second button after it. `WatchRoundTrip` keeps the 2 s ping only while the activity is started. Every state maps through pure functions that `ConnectionCardTest` checks.**

## Performance

- **Duration:** about 10 min
- **Started:** 2026-12-22T21:48Z
- **Completed:** 2026-12-22T21:58Z
- **Tasks:** 2
- **Files modified:** 2 (both created)

## Accomplishments
- **The states (D-13, D-38):**
  - `connectionCard` maps the four flags the same way `overviewStatus` maps the header:
    - FSB off: no binding, and `pairedButOff` is set.
    - Not paired: no binding otherwise.
    - Disconnected: `reconnecting && waiting`.
    - Reconnecting: `reconnecting` alone.
    - Bound: everything else. Paused counts as Bound.
  - `trace()` gives Bound, Reconnecting and Disconnected their own trace. Not paired and FSB off get `Still`, the grid alone.
  - `button()` gives Disconnected a Reconnect button and Not paired a Pair button. The other states, FSB off included, get none.
  - `pressable()` is false only for Not paired.
- **The words:**
  - The title is `cardTitle`.
  - The right side is `cardRight`: the ms while Bound once an answer has arrived (empty before it, UD-2), "No answer yet" while Reconnecting, and nothing otherwise.
  - Line 2 is `cardLine2`: "No pairing is stored on this phone." when Not paired, `linkOver(dial)` otherwise.
  - `cardLines` and `cardLabel` join the same functions into the TalkBack name (UD-3), for example "Nearby terminal, 24 ms, 192.168.1.24:7227 · Wi-Fi".
  - `cardLine2Text` sets the address in mono at letter spacing -0.09. It finds the run as `leftToRight(address(dial))` inside the line, so in Hebrew and Arabic the isolates are inside the mono run.
- **The composable (`ConnectionCard`):**
  - It is a `SettingsCard` holding one `Box`.
  - **The link** has padding 6, radius 12, the wash, and the focus ring at radius 12. It is clickable with `Role.Button` only while `pressable()`. `clearAndSetSemantics` gives it the joined name, and the Button role only when pressable.
  - **The trace** is `ConnectionTrace(state.trace(), answers, calm, ...)`, 96 high.
  - **The text block** has padding 10 / 10 / 6:
    - Line 1: the title at 16/22, weight 600, then the right side at 14/20, muted, with a gap of 6. That is either `ic_st_pulse` 15 x 15 and the ms in `"tnum"`, or `ic_st_rotate` 13 x 13 turning once every 1.1 s, linear and still when calm, with "No answer yet".
    - Line 2: 3 below line 1, at 12/16.
  - Neither the pulse nor the arrow mirrors in right to left, and the ms is not a live region.
  - **The button** is a sibling of the link, at the bottom end with end 16 and bottom 17:
    - 32 high inside a 1 dp `outlineVariant` border, padding 0 / 13, radius 10, on `surfaceVariant`;
    - its label at 14/20, weight 500, in the ink;
    - the wash and the focus ring;
    - a 48-high touch area centred on its drawing (UD-7);
    - its own `Role.Button`.
- **`WatchRoundTrip` (D-15):** it collects `activeState`. While the activity is started it holds `service.watchRoundTrip()` inside `LifecycleStartEffect(service)`, and `onStopOrDispose { hold.close() }` releases it. The KDoc says why this is not a `DisposableEffect`, and that only the home and Nearby terminal call it.
- **Tests:**
  - `ConnectionCardTest` has 7 cases.
  - `ConnectionTraceTest` (12) still passes.
  - The full unit suite passes: 1739 tests, 0 failures, and the 1 test skipped on purpose.
  - `:app:compileDebugKotlin` succeeds with no warning in the new file.
  - `check-forbidden` and `check-repo-boundary` pass.

## Task Commits

1. **Task 1: The card's states, label and WatchRoundTrip, with ConnectionCardTest** - `1c3a301` (feat)
2. **Task 2: The ConnectionCard composable** - `90f1cea` (feat)

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionCard.kt` (369 lines):
  - the enums and the pure mappings;
  - `ConnectionCard` and its private parts: `CardLink`, `CardRight`, `Spinner`, `CardAction` and `buttonReserve`;
  - `WatchRoundTrip`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConnectionCardTest.kt` (197 lines): 7 tests.

## Decisions Made
- **LifecycleStartEffect, not DisposableEffect (D-15):** a `DisposableEffect` lets go only when the page leaves composition. A page stays composed while its activity sits stopped in the background, so the 2 s ping would keep running there. `LifecycleStartEffect` lets go on ON_STOP or on dispose, and takes the hold again on ON_START. That is D-15's own rule: the interval goes back to 25 s when the activity stops. Keying the effect on the service means that if FSB is turned off and on again, the old hold closes and the new service is held.
- **The button's height:**
  - The HTML has no `box-sizing` rule for the button, so its `height: 32px` is the content box, and the border adds 1 above and 1 below.
  - I measured the light Disconnected PNG at 2x:
    - 32 dp of `#f5f0eb` fill;
    - 34 dp from the outer edge of the top border to the outer edge of the bottom border;
    - the bottom 17 dp above the card's inside edge, and the end 16 dp from it.
  - So the drawing is `.border(1).padding(1).height(32)`, the same content-box pattern `OnBadge` uses. The 48-high touch area is centred on the 34, so its foot sits 10 above the card's inside edge.
- **The text keeps clear of the button:**
  - The design places the button absolutely over the card's lower right. At the design's English sizes nothing touches it.
  - In Russian, "Терминал поблизости" beside "Подключиться снова", or French's Not paired note beside "Associer", would run under the button even at the default font.
  - So the text block's end padding grows by the button's drawn width plus 10 whenever a button shows. Lines start at the left, so in English the card looks exactly as drawn.
  - The width is measured with `rememberTextMeasurer`, in the same style the button's `BasicText` draws, so it matches the drawing and adds no frame of lag.
- **The button's wash:** UI-SPEC asks for the pressed wash on the button, so it gets one over its raised fill. The HTML would hide it there, because its inline `background` beats `a.r:active`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Correctness] The card's text no longer runs under the button**
- **Found during:** Task 2
- **Issue:** the design places the button absolutely, over the bottom end of the text block. With longer words (Russian Disconnected, French Not paired) or a larger font, the title or line 2 would be drawn under the button and covered by it.
- **Fix:** `buttonReserve` measures the button's word in its own style, adds its padding, its border and the gap of 10, and pads the end of the text block by that amount while a button shows. In English at the design's size this changes nothing visible.
- **Files modified:** `ConnectionCard.kt`
- **Commit:** `90f1cea`

### Additions beyond the plan
- **Pure helpers, so the drawing and the TalkBack name share one source:**
  - `cardTitle`, `cardRight`, `cardLine2` and `cardLine2Text`;
  - `CardButton.label()`, which maps to `OverviewCopy.RECONNECT` and `OverviewCopy.PAIR`;
  - `turnAngle`, the spinner's angle.
- **A seventh test, `theAddressIsMonoAndTheArrowTurns`, which checks:**
  - that the mono run is exactly the address in English;
  - that the mono run is the isolated address in Hebrew;
  - that Not paired has no run;
  - the two button words;
  - the arrow's angle at 0, 550, 1100 and 7975 ms, and when calm.
- **Stronger pins in the planned tests:**
  - Test 1 also checks that all five forms are reached, and writes the rules out on their own as well as comparing them with `overviewStatus`.
  - Test 2 checks that a round trip left over from before a drop is never read while Reconnecting, Disconnected or FSB off.
  - Test 6 checks:
    - that the card's Box holds the link before the button;
    - the button's bottom-end place, its touch height, its role, its wash and its ring;
    - that there is no live region;
    - that every clickable passes `indication = null`.

Everything else was done as written.

## Issues Encountered
- Both tasks' verify commands passed the first time.
- **What was not run:** no app, device, emulator or adb.

## Known Stubs
None. The card draws whatever it is given. Nothing places it yet; the home in 13-12 does, along with `WatchRoundTrip()`.

## Threat Flags
None. The card takes only `dial`, already shown on today's Settings and Overview, and reads no secret, token or fingerprint (T-13-22, accepted).
- **T-13-23 is mitigated:** the address is set in mono inside `leftToRight()`.
- **T-13-24 is mitigated:** `LifecycleStartEffect` releases the hold on stop or dispose, test 5 pins this, and the service counts its holders.
- **Reconnect:** it calls the existing `reconnectNow()` only through the host's callback (T-13-25, accepted).

## Next Phase Readiness
- **13-12, the home:**
  - Call `WatchRoundTrip()` on the home and on the Nearby terminal page only.
  - Place the card inside a `SettingsSection { }` as `ConnectionCard(connectionCard(bound, reconnecting, waiting, pairedButOff), dial, roundTrip, answers, open = { push(NearbyTerminal) }, reconnect = { PhoneAccessibilityService.active?.reconnectNow() }, pair = scan)`. The inputs come from:
    - `roundTrip` from `HandsetState.roundTrip.collectAsState()`;
    - `answers` from `HandsetState.answers.collectAsState()`;
    - `waiting` from `HandsetState.waiting`;
    - `dial` from the stored binding, read by the host.
- **13-08, Nearby terminal:** it can reuse `connectionCard(...)` for its own form, `cardRight` for the Round trip value, and `cardLine2Text`'s mono run for the address.
- **Device check for 14:** add these to DEVICE-GAP's Phase 13 section:
  - the card against `01 Settings`, `01 Paired over USB`, `03 Reconnecting`, `04 Disconnected` and `06 Not paired`, in both themes;
  - TalkBack reading the card and then its button;
  - the 2 s ping stopping when the app goes to the background.

## Self-Check: PASSED
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConnectionCard.kt (369 lines, at least 150; `internal fun connectionCard(bound: Boolean, reconnecting: Boolean, waiting: Boolean, pairedButOff: Boolean): CardState`, `internal fun WatchRoundTrip()`, `onStopOrDispose { hold.close() }`, `internal fun ConnectionCard(state: CardState`, `"tnum"`, `LifecycleStartEffect`, `reconnectNow()`, `ConnectionTrace(`; 0 matches for `ripple\(|material3\.Button|material3\.Card`)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConnectionCardTest.kt (197 lines, at least 60; 7 @Test)
- FOUND: commit 1c3a301
- FOUND: commit 90f1cea

---
*Phase: 13-settings*
*Completed: 2026-12-22*
