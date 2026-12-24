---
phase: 13-settings
plan: 04
subsystem: phone-app
tags: [kotlin, compose, coroutines, shared-preferences, rememberSaveable, junit4]

# Dependency graph
requires:
  - phase: 11-redesign
    provides: "shell/PhoneSettings.kt and PhoneAppearance.kt (the stores, read and save), telemetry/TelemetryGate.kt (of, storeOf, check), record/DebugLog.kt (of, follow), the SettingsDraft.save order being replaced"
provides:
  - "SettingsWrites.phone(context, change) and SettingsWrites.look(context, change): read fresh, change, save under one lock; a phone write then runs TelemetryGate.check and DebugLog.follow, in that order"
  - "CoroutineScope.settingsWrite(block): Job, launched UNDISPATCHED and run in withContext(NonCancellable + Dispatchers.IO)"
  - "SettingsRoute: Home, Terminal, Appearance, Language, Agent, PriceAs, Replay, Privacy, Developer, Help, Legal, Licences, LicenceText(entry); key, PAGES, of(key)"
  - "SettingsStack: home(), push, pop, dropped and Saver (a listSaver of the keys)"
  - "TelemetryGateTest saves through SettingsWrites.phone, so it no longer needs SettingsDraft"
affects: [13-07, 13-08, 13-09, 13-10, 13-11, 13-12, 13-13]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A Settings write is a plain function on the caller's thread (JVM-testable with MemoryPrefs), and pages reach it through one launcher that is undispatched, NonCancellable and on IO"
    - "Navigation state is a list of string keys behind a listSaver, rebuilt through the same push the screen uses, so a restored stack obeys the live rules"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsWrites.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsStack.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWritesTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsStackTest.kt
  modified:
    - android/app/src/test/java/com/fullselfbrowsing/phone/telemetry/TelemetryGateTest.kt

key-decisions:
  - "SettingsStack.push goes back to a route already lower in the stack instead of opening it twice, so each key is in the stack once; the host's SaveableStateProvider(route.key) and dropped() rely on that"
  - "SettingsStack.Saver restores by folding the known keys through push from home(), so a restored stack has Home at the bottom, no duplicates, and no unknown or non-string keys (T-13-15)"
  - "The saver is listSaver<List<SettingsRoute>, Any> and casts each restored item with as? String, so a value that is not a string is dropped instead of throwing"
  - "SettingsWrites.phone and look return Unit; the stores' listeners are how a page sees the result"

patterns-established:
  - "SettingsWritesTest.theFollowersRunInTodaysOrder: the save, then TelemetryGate.of(context).check(), then DebugLog.of(context).follow(next.debugMode), each follower in its own runCatching and the save outside them, both functions under the one synchronized(lock)"
  - "SettingsStackTest.everyRouteKeyComesBack: SettingsRoute.PAGES equals the twelve objects, and each key is the object's own name"

requirements-completed: []

# Metrics
duration: 6min
completed: 2026-12-22
---

# Phase 13 Plan 04: Settings writes and the page stack Summary

**A Settings choice can now be saved when it is tapped through `SettingsWrites`. It reads the store fresh, changes it and saves it under one lock. A phone write then runs `TelemetryGate.check` and `DebugLog.follow`, in that order. `settingsWrite` starts the write undispatched and finishes it on IO under `NonCancellable`. The page stack is a list of string keys behind a `listSaver`, with Home always at the bottom. Nothing uses either yet; the host lands in 13-12.**

## Performance

- **Duration:** about 6 min
- **Started:** 2026-12-22T21:10:30Z
- **Completed:** 2026-12-22T21:16Z
- **Tasks:** 2
- **Files modified:** 5 (4 created, 1 modified)

## Accomplishments
- **`SettingsWrites` (D-28):**
  - `phone(context) { it.copy(...) }` takes a private lock. It reads `PhoneSettings.read(context)`, applies the change and saves. Then it runs `runCatching { TelemetryGate.of(context).check() }` and `runCatching { DebugLog.of(context).follow(next.debugMode) }`, the order `SettingsDraft.save` used.
  - `look(context) { ... }` takes the same lock to read and save `PhoneAppearance`.
  - `CoroutineScope.settingsWrite(block)` is `launch(start = CoroutineStart.UNDISPATCHED) { withContext(NonCancellable + Dispatchers.IO) { block() } }`.
  - The KDoc says there is no Save bar and no toast, and that pages read the stores back through `phoneSettings()` and `appearance()`. It also says Price as and Language save elsewhere (13-09, 13-08).
- **`SettingsStack` (D-29):**
  - `SettingsRoute` has 12 `data object` pages, each keyed by its own name, plus `LicenceText(entry)` keyed `"LicenceText:<entry>"`.
  - `of(key)` reverses `key`. It returns null for an unknown key and for `"LicenceText:"` with no entry.
  - `home()`, `push`, `pop`, `dropped` and `Saver` return new lists. A push of Home, or of the page already on top, changes nothing. `pop` never goes below Home.
  - The KDoc says why the keys are strings (the project has no kotlin-parcelize) and where the host keeps them (ControlPanel, beside `tab`, 13-12). Keeping them there carries the open page through leaving the tab and through a language change (Pitfall 5).
- **`TelemetryGateTest`:** it imports `SettingsWrites` in place of `SettingsDraft` and `PhoneAppearance`, and its helper is `fun save(phone: PhoneSettings) = SettingsWrites.phone(context) { phone }`. Nothing else in the test changed, and all 7 cases still pass.
- **Tests:**
  - `SettingsWritesTest` has 5 cases (157 lines) and `SettingsStackTest` has 4 (89 lines).
  - The whole unit suite passes: 1713 tests, 0 failures, and the 1 test that is skipped on purpose.
  - `check-forbidden` and `check-repo-boundary` pass.

## Task Commits

1. **Task 1: SettingsWrites, its test, and TelemetryGateTest moved onto it** - `de84647` (feat)
2. **Task 2: SettingsStack, the route keys and their saver** - `b9f98a4` (feat)

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsWrites.kt`: `SettingsWrites` and `settingsWrite`.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsStack.kt`: `SettingsRoute` and `SettingsStack`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWritesTest.kt`: fresh read, telemetry flip, follower order, the launcher, and a write that finishes after its scope is gone.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsStackTest.kt`: keys, push and pop, `dropped`, and the saver.
- `android/app/src/test/java/com/fullselfbrowsing/phone/telemetry/TelemetryGateTest.kt`: two import lines and the `save` helper.

## Decisions Made
- **One copy of each route:** if `push` gets a route already lower in the stack, it cuts the stack back to that route instead of adding a second copy. The plan named only the double tap and Home. The host keeps each page's saved state under `route.key` and removes it for `dropped(before, after)`, so a key that appeared twice would share its scroll and would not be removed on pop. The design's pages form a tree, so this never happens in normal use; the rule only makes it impossible.
- **The saver restores through `push`:** `restore` maps each key through `of`, drops what is unknown or not a string, and folds the rest through `push` starting from `home()`. That covers the plan's rules ("Terminal" gives `[Home, Terminal]`, "Nope" gives `[Home]`). It also means a reordered or repeated list still comes back with Home at the bottom and no duplicates (T-13-15).
- **`listSaver<List<SettingsRoute>, Any>`:** each restored item is read with `as? String`. A saved state holding something other than a string is dropped, not a `ClassCastException`.
- **The telemetry test proves the order by behaviour as well as by source:**
  - The gate is asked once first, so it has applied "usage on".
  - The usage-off write must then clear the queue and the pending list, and leave `APPLIED_USAGE` at "false".
  - If the gate ran before the save, it would still see "on" and clear nothing.

## Deviations from Plan

### Additions beyond the plan
- **[Rule 2 - Correctness] `push` goes back to a lower route.** The reason is under Decisions Made. `pushAndPopFollowTheRules` pins it. Commit `b9f98a4`.
- **[Rule 2 - Correctness] The restore runs through `push` and tolerates values that are not strings.** The plan's own cases still hold, and `theSaverRestoresTheStack` adds a reordered list, a repeated list and a non-string list. Commit `b9f98a4`.
- **A fifth `SettingsWritesTest` case, `aWriteFinishesWhenItsPageHasAlreadyLeft`:** it launches a write from a scope that is already cancelled, joins it, and checks two things: the value was saved, and the block ran off the caller's thread. Test 4's source pin only shows the launcher is written as the plan says. This case shows it behaves that way (T-13-13). Commit `de84647`.

Everything else was done exactly as written. `SettingsTab.kt` and `ControlPanel.kt` are untouched.

## Issues Encountered
None. Both verify commands passed the first time.

## Known Stubs
None. Both pieces are complete but have no callers yet. The pages in 13-07 to 13-11 call `settingsWrite` and `SettingsWrites`, and 13-12 hoists the stack into ControlPanel and removes `SettingsDraft` and `savedSettings`.

## Threat Flags
None. No endpoint, auth path, file access or trust-boundary schema was added. T-13-12 to T-13-15 are mitigated as the plan's register says, each by the test it names.

## Next Phase Readiness
- **13-07 to 13-11:** a choice is `scope.settingsWrite { SettingsWrites.phone(context.applicationContext) { it.copy(...) } }`. Use the panel's scope, not the page's. Pages read `phoneSettings()` and `appearance()`, never a held copy.
- **13-12:** the host can do the following:
  - hold `var settings by rememberSaveable(stateSaver = SettingsStack.Saver) { mutableStateOf(SettingsStack.home()) }`;
  - draw the top route in `SaveableStateProvider(route.key)`;
  - call `removeState(it.key)` for each of `SettingsStack.dropped(before, after)`;
  - reset to `SettingsStack.home()` on a second tap of Settings.

  `TelemetryGateTest` no longer blocks removing `SettingsDraft`. `SettingsCopyTest` (lines 142, 150, 246, 412) and `ShellScreenTest` (lines 355, 379) still pin it, and 13-12 must move those pins.

## Self-Check: PASSED
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsWrites.kt (contains NonCancellable, CoroutineStart.UNDISPATCHED once)
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsStack.kt (contains "LicenceText:", sealed interface SettingsRoute, listSaver)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsWritesTest.kt (157 lines, at least 50)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsStackTest.kt (89 lines, at least 40)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/telemetry/TelemetryGateTest.kt (no SettingsDraft; one `SettingsWrites.phone(context) { phone }`)
- FOUND: commit de84647
- FOUND: commit b9f98a4

---
*Phase: 13-settings*
*Completed: 2026-12-22*
