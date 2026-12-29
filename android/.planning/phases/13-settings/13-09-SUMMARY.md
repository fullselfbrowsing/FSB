---
phase: 13-settings
plan: 09
subsystem: phone-app
tags: [kotlin, compose, coroutines, text-field, accessibility, design-parity, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "SettingsCopy KILL, APPROVALS, LOCKED_PHONE, CALLS, OPEN_ACCESSIBILITY, SEARCH_MODELS, NO_MATCHING_MODELS, RECORDINGS and pxWide (13-01); SettingsWrites.phone, SettingsWrites.look and settingsWrite (13-04); SettingsPage, SettingsSection, SettingsCard, CardDivider, GroupHeading, CardNote, SwitchRow, MenuRow, ValueRow, AccentRow, DangerRow, RadioRow, EmptyRow, ConfirmPanel, settingsFocusRing, rememberCalm, settingsText (13-05); settingsPalette, SettingsPalette.KILL_WARN_LIGHT, SettingsMotion.HUSH_MS, HUSH_STEP_MS and HUSH_LOW_ALPHA (13-03)"
  - phase: 11-redesign
    provides: "savedPriceAs, agentNotificationShows and openPage (SettingsTab.kt), phoneSettings() and appearance(), UsageMeter.install and savePriceAs, SettingsActions.deleteAllRecordings, OverviewCopy.modelName, warningHue, colors, the ic_flask magnifier, CssMotion.EASE_IN_OUT and Keyframes"
provides:
  - "AgentPage(status, scroll, back, priceAs): Agent and safety in D-20's order, with D-02's Screenshot detail menu"
  - "ReplayPage(status, scroll, back): Session replay (D-22), with Delete all behind ConfirmPanel"
  - "PriceAsPage(status, scroll, back): the Price as page (D-21) with search, list, empty row and skeleton"
  - "Pure: PriceAsEntry, priceAsRows(models, stored, query, name, defaultLabel), hushAlpha(row, elapsedMs), PRICE_SKELETON"
  - "savedPriceAs() is internal, so the pages share the one read"
  - "AgentPagesTest: 8 tests"
affects: [13-12, 13-13, 13-14]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A text field uses the state-based BasicTextField(state = rememberTextFieldState(), lineLimits, onKeyboardAction, decorator = TextFieldDecorator { }); the value-based overload is deprecated in this Compose version"
    - "A repeating CSS keyframe pulse is a pure function of elapsed ms (Keyframes with the CSS timing per interval, floorMod for the row's negative delay), read inside graphicsLayer from one frame clock, so only drawing is invalidated"
    - "A page that saves and then goes back guards the tap with a remembered flag, so a second quick tap cannot pop a second page"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/AgentPages.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PriceAsPage.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/AgentPagesTest.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt

key-decisions:
  - "The search field is the state-based BasicTextField. The plan's value-based field with a rememberSaveable String compiles with a deprecation warning in foundation 1.13. rememberTextFieldState is itself saveable, so the query still survives a rotation or a language change"
  - "The Price as row shows no value until the stored model is read. Before the read savedPriceAs returns (false, null), which would show each agent's default for a moment even when a model is chosen. SettingsCopy.LOADING_PRICE_AS is not used, because 13-13 deletes it"
  - "A Price as tap is guarded by a remembered flag, so two quick taps save once and go back once. back() follows the save in the same launch; if the page has already left, withContext's prompt cancellation drops the back() call"
  - "The search field's box is the CSS box: a 1 dp border, then padding 44 and 16 inside it, so the text starts 45 from the outer edge. The magnifier is 16 from the outer edge, as the HTML's absolutely placed icon is"
  - "The Search key clears focus, which closes the keyboard and the ring; the list already follows each keystroke"
  - "The skeleton's pulse runs on one withFrameMillis clock read in graphicsLayer, and hushAlpha is pure and unit-tested; under reduced motion the clock never starts and every row stands at 1"

patterns-established:
  - "AgentPagesTest.replayHasItsMenusAndOneDeleteAll: SettingsActions.deleteAllRecordings( once, inside the confirm's action, inside withContext(Dispatchers.IO) inside withContext(NonCancellable) with its toast, inside a launch started UNDISPATCHED"
  - "AgentPagesTest.priceAsSavesOffTheMainThreadAndGoesBack: UsageMeter.install( once and on IO, no getSharedPreferences( in the page, UsageMeter.savePriceAs(app once inside withContext(NonCancellable + Dispatchers.IO), and back() after it in the same launch"

requirements-completed: []

# Metrics
duration: 7min
completed: 2026-12-22
---

# Phase 13 Plan 09: Agent and safety, Price as, and Session replay Summary

**I built three Settings pages for 13-12 to route to. Agent and safety follows D-20's order, with the Screenshot detail menu that D-02 keeps. Price as is its own page: a search field, the meter's models with a check on the chosen one, "No matching models", and the design's eight-row skeleton while the meter installs. Session replay has its three menus and Delete all behind the design's confirm. Every choice saves on tap off the main thread. Price as saves and then goes back. The app looks as before until 13-12 wires the pages in.**

## Performance

- **Duration:** about 7 min
- **Started:** 2026-12-22T22:02:42Z
- **Completed:** 2026-12-22T22:09:18Z
- **Tasks:** 2
- **Files modified:** 5 (3 created, 2 modified)

## Accomplishments
- **Agent and safety (`AgentPage`, D-20):**
  - Kill: the Volume down x3 switch, and `volumeHint(notificationShows)` under it. The note is drawn in the warning colour when `!phone.volumeKill && notificationShows == false`: `warningHue()` in dark and the HTML's `#a14f04` in light.
  - Approvals: the Approval timeout menu (10, 15 or 20 s), then its note.
  - Locked phone: Allow agent to wake phone, then its note.
  - Calls: Action change reports, then its note.
  - Screenshot detail (D-02, UD-4): a card with no heading. Its menu reads "Standard, 720 px wide" and "Sharper, 1080 px wide", with no "more storage", then the screenshot hint.
  - Price as: a `ValueRow` that shows the model's name or "Each agent's default model". It opens the Price as page, but only once `savedPriceAs()` has read the stored model. Its note comes next.
  - Open accessibility settings: an accent row that calls the guarded `openPage`.
  - Each switch and menu writes through `scope.settingsWrite { SettingsWrites.phone(app) { it.copy(...) } }`.
- **Session replay (`ReplayPage`, D-22):**
  - Record sessions, written through `SettingsWrites.look`.
  - Recordings: the Detail menu ("1080 px wide, more storage" on the sharper item), Keep recordings for (7, 30 or 90 days) and Storage limit (128, 256 or 512 MB), divided 16 to 16.
  - The note `sentences(KEEP_HINT, STORAGE_HINT)`: "At most 30 sessions are kept. The oldest recordings go first."
  - Delete all recordings: a danger row that only opens `ConfirmPanel`. The confirm's action closes the panel, then launches with `CoroutineStart.UNDISPATCHED` the same `withContext(NonCancellable) { withContext(Dispatchers.IO) { deleteAllRecordings(app) }; toast(...) }` that runs today. The toast goes on the application context.
- **Price as (`PriceAsPage`, D-21):**
  - `priceAsRows` builds the list:
    - each agent's default comes first;
    - then a stored id the table does not price, by its id (UD-12);
    - then each priced model, its name with the id as the note.
  - The list is filtered by name or id on each keystroke. The default row is found by its own words.
  - The search field:
    - 48 high, with a 1 dp border, radius 12 and the raised colour;
    - the 16 x 16 magnifier, the 15/24 text and the muted placeholder;
    - the 2 dp accent ring at any focus;
    - one line with the Search key;
    - nothing focuses it when the page opens;
    - disabled while loading;
    - TalkBack reads it as "Search models".
  - The list is one `selectableGroup` card of radio rows, with a divider before each row but the first and a check on the chosen row. The ids are in mono, left to right. With no match the card shows the one "No matching models" row.
  - While the meter or the stored model loads, the page shows the skeleton:
    - eight rows of two bars at the design's widths;
    - each row pulses from 1 to .45 and back over 1.4 s ease-in-out, 120 ms ahead of the row above;
    - under reduced motion every row stands at 1;
    - TalkBack hears "Loading models" as a polite live region, and the bars are hidden.
  - A tap runs `withContext(NonCancellable + Dispatchers.IO) { UsageMeter.savePriceAs(app, id) }`, then `back()`, in one undispatched launch.
- **`savedPriceAs()`** is `internal`, a one-word change in `SettingsTab.kt`. SettingsCopyTest's pin reads `internal fun savedPriceAs(`.
- **Tests:**
  - `AgentPagesTest` has 8 cases (274 lines).
  - The full unit suite passes: 1747 tests, 0 failures, and the 1 test that is skipped on purpose.
  - `checkForbidden` and `check-repo-boundary` pass, and neither new file compiles with a warning.
- **Mutation check:** four changes were made and undone, two at a time:
  - the Kill warning's `!` removed;
  - `more = true` added to the Screenshot note;
  - the unpriced stored id filtered the wrong way;
  - the skeleton's row offset given the wrong sign.

  Each failed its own test and no other.

## Task Commits

1. **Task 1: Agent and safety, and Session replay** - `9ba6da9` (feat)
2. **Task 2: The Price as page** - `4bdb2f9` (feat)

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/AgentPages.kt`: `AgentPage`, `ReplayPage` and the Kill warning colour (197 lines).
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PriceAsPage.kt`: `PriceAsEntry`, `priceAsRows`, `PriceAsPage`, the search field, `PRICE_SKELETON`, `hushAlpha` and the loading card (238 lines).
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/AgentPagesTest.kt`: 8 tests.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt`: `savedPriceAs` made internal (1 line).
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt`: the pin follows `internal fun savedPriceAs(` (1 line).

## Decisions Made
- **The state-based text field:**
  - In foundation 1.13 the value-based `BasicTextField(value, onValueChange, ...)` is deprecated. The page uses `BasicTextField(state = rememberTextFieldState(), ...)` with `lineLimits = TextFieldLineLimits.SingleLine`, `onKeyboardAction` and a `TextFieldDecorator`.
  - `rememberTextFieldState` saves through `rememberSaveable`, which meets the plan's "the query is `rememberSaveable`".
  - `PinBoxes.kt` still uses the old overload; it is outside this plan.
- **No value before the read:** `savedPriceAs()` returns `(false, null)` until the stored model is read. If the row turned null into "Each agent's default model", it could name the wrong choice for a moment. Until the read it shows nothing and cannot be tapped.
- **One back per page:** a remembered `leaving` flag means only the first tap saves and goes back. Without it, two quick taps could both reach `back()` before the page left the composition, and the stack would pop past Agent and safety.
- **The search field's measures follow the CSS box:**
  - Padding goes inside the 1 dp border, so the text starts 45 dp from the outer edge.
  - The magnifier is placed from the outer edge, at 16 and 16.
  - The caret takes the ink, as CSS's `caret-color: currentColor` does. The default black would vanish on the dark field.
- **The Search key clears focus.** The list already follows each keystroke, so the key only closes the keyboard and drops the ring.
- **The skeleton's pulse:**
  - It is a pure `hushAlpha`, using `Keyframes` with CSS `ease-in-out` on each half, and `floorMod` for each row's negative delay.
  - It is drawn from one `withFrameMillis` clock that is read only inside `graphicsLayer`.
  - It reads `rememberCalm()`, so a phone that turns motion off at resume stands still.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The value-based BasicTextField is deprecated**
- **Found during:** Task 2
- **Issue:** the plan's field compiled with a deprecation warning: "Use the BasicTextField(state: TextFieldState, ...) overload instead".
- **Fix:** the state-based overload, with a saveable `rememberTextFieldState()` in place of `rememberSaveable { mutableStateOf("") }`. The look and behaviour did not change.
- **Files modified:** PriceAsPage.kt, AgentPagesTest.kt
- **Commit:** 4bdb2f9

**2. [Rule 1 - Bug] A Price as row could name the wrong model before the read**
- **Found during:** Task 1
- **Issue:** before the read, `savedPriceAs()` returns `(false, null)`, so the plan's mapping would show "Each agent's default model" even when a model is stored.
- **Fix:** the value is empty until `read`, and the row is not pressable until then (as planned).
- **Files modified:** AgentPages.kt
- **Commit:** 9ba6da9

**3. [Rule 2 - Correctness] Two quick taps on Price as**
- **Found during:** Task 2
- **Issue:** each tap would launch a save and a `back()`. Two saves finishing before the page left could pop two pages.
- **Fix:** a remembered `leaving` flag. Only the first tap saves and goes back.
- **Files modified:** PriceAsPage.kt
- **Commit:** 4bdb2f9

### Additions beyond the plan
- **`hushAlpha` and `PRICE_SKELETON`** are internal and pure, so an eighth test, `theSkeletonBreathesAsDrawn`, checks the pulse: 1 at the start, .45 halfway, each row 120 ms ahead, eased on each half, and 1 under reduced motion.
- **The search field turns autocorrect off**, which is the nearest Android match to the HTML's `autocomplete="off"`. Without it the keyboard would "correct" model ids.
- **Stronger pins in the planned tests:**
  - Each Agent step appears once.
  - Each choice saves through `settingsWrite`.
  - The Replay delete sits inside the confirm's action and inside an undispatched launch.
  - The Price as page opens no prefs of its own.
  - Nothing requests focus on the field.
  - The page has no `System.currentTimeMillis()`, which 13-12's pin needs across every Settings file.

Everything else was done as written.

## Issues Encountered
None beyond the deprecation above. Both tasks passed their verify commands.

## Known Stubs
None. The pages read the live stores, the meter and the system. Nothing routes to them yet; 13-12's host routes Agent, PriceAs and Replay here. The empty Price as value before the read is intentional (see Decisions Made).

## Threat Flags
None. The plan's register covers these pages, and each mitigation is pinned:
- T-13-30: Delete all runs once, only from the confirm, NonCancellable, with its toast (`replayHasItsMenusAndOneDeleteAll`).
- T-13-31: the meter install and the save run only on IO, and `savedPriceAs` is unchanged (`priceAsSavesOffTheMainThreadAndGoesBack`).
- T-13-32: no secret, `BuildConfig`, unlock or device PIN appears on these pages (`noBackgroundAgentsAndNoSecrets`).
- T-13-33: the writes and the Price as save are NonCancellable.

## Next Phase Readiness
- **13-12:**
  - Route `Agent` to `AgentPage(status, scroll, back) { open(SettingsRoute.PriceAs) }`.
  - Route `PriceAs` to `PriceAsPage(status, scroll, back)` and `Replay` to `ReplayPage(status, scroll, back)`.
  - Its planned pins already hold in these files:
    - one `SettingsActions.deleteAllRecordings(` inside IO inside NonCancellable with `toast(`;
    - `openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)`;
    - `volumeHint(notificationShows)` and `notificationShows == false`;
    - no `startActivity(`, no `getSharedPreferences(UsageMeter.PREFS`, and no `System.currentTimeMillis()`;
    - every `UsageMeter.install(` written `withContext(Dispatchers.IO) { UsageMeter.install(`;
    - no `Text("` literal and no Material `Switch(`, `Card(` or `AlertDialog`.
- **13-13:** nothing here reads `SettingsCopy.LOADING_PRICE_AS` or `SettingsCopy.ACCESSIBILITY`.

## Self-Check: PASSED
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/AgentPages.kt (197 lines, at least 150; `internal fun AgentPage(` and `internal fun ReplayPage(`; 0 `startActivity(`)
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/PriceAsPage.kt (238 lines, at least 150; `internal fun priceAsRows(`, `internal fun PriceAsPage(`, one `withContext(Dispatchers.IO) { UsageMeter.install(context) }`; 0 `AlertDialog`)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/AgentPagesTest.kt (274 lines, at least 70; 8 @Test)
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt (`internal fun savedPriceAs()` once; 1 line changed since 482b5e8)
- FOUND: commit 9ba6da9
- FOUND: commit 4bdb2f9

---
*Phase: 13-settings*
*Completed: 2026-12-22*
