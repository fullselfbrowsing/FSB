---
phase: 13-settings
plan: 12
subsystem: phone-app
tags: [kotlin, compose, saveable-state, navigation, back-handler, source-pins, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "SettingsRoute, SettingsStack (home, push, pop, dropped, Saver) (13-04); SettingsPage, SettingsSection, SettingsCard, CardDivider, SettingsRow, SwitchRow, OnBadge, SettingsSizes (13-05); SettingsWrites and settingsWrite (13-06); CardState, connectionCard, ConnectionCard, WatchRoundTrip and HandsetState.roundTrip / answers (13-02, 13-07); TerminalPage, AppearancePage, LanguagePage (13-08); AgentPage, ReplayPage, PriceAsPage (13-09); PrivacyPage, DeveloperPage, LegalPage (13-10); HelpPage, LicencesPage, LicenceTextPage (13-11)"
  - phase: 11-redesign
    provides: "ControlPanel's tab bar, Choice, Toggle, the guided page and the message bar; agentNotificationShows, notificationsTapped, openPage, openLink and savedPriceAs in SettingsTab.kt; VersionLine"
provides:
  - "SettingsHost(stack, pages, move, status, binding, now, pairedButOff, scan, guide): the top page of the saveable stack inside a SaveableStateHolder, Back popping one page, the fast ping for Home and Terminal only, the dial and device id read on IO (D-29, D-15)"
  - "settleStack(stack, next, remove) and SaveableStateHolder.settle(stack, next): a page that leaves the stack loses its saved place"
  - "SettingsTab(status, scroll, card, dial, roundTrip, answers, open, scan): the new home (D-12, D-13, D-14)"
  - "ControlPanel without the draft, the Save and Discard row or the helping flag; the stack and holder above the player and the guided page; the Settings re-tap returning home (D-28, D-29)"
  - "SettingsHostTest (5 tests) and SettingsSourceTest (4 tests); every old-tab pin in SettingsCopyTest, ShellScreenTest, LicencesTest, OnboardingWiringTest and VaultTabSourceTest moved to the new files"
affects: [13-13, 13-14, 13-15, 13-16]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A saveable page stack: the route list in rememberSaveable with a string Saver, a rememberSaveableStateHolder beside it, the top route drawn in SaveableStateProvider(route.key), and removeState for every route that leaves, so a page under another keeps its scroll and a page opened again starts at its top"
    - "One source check across a feature's files (SettingsSourceTest): a list of every file the feature is drawn from, with Material pieces matched by a lookbehind regex, so the app's own FsbSwitch(, SwitchRow(, SettingsCard( and ConnectionCard( pass"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsHost.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsHostTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsSourceTest.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/LicencesTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt

key-decisions:
  - "WatchRoundTrip() is called before SaveableStateProvider, at one place in the host, so moving between Home and Nearby terminal keeps the same hold and does not release and take the 2 s ping again"
  - "Each home card sits in a SettingsSection, as the other pages' lone cards do; the dividers use SettingsSizes.DIVIDER_ICON_START, the 56 the plan names"
  - "ControlPanel also loses its now-unused val scope and the Toast and launch imports: Phase 12's panel reads all three only in the Save row, so the removals merge cleanly at 13-16"
  - "The file's description of the tab is a plain block comment at the top of SettingsTab.kt, since SettingsDraft's KDoc, the old top comment, went with it"

patterns-established:
  - "SettingsHostTest.everyRouteHasItsPage: one call of each of the thirteen pages inside SaveableStateProvider(top.key), and no else"
  - "SettingsCopyTest.theSettingsFilesKeepTheSecretAndTheMainThreadOutOfThem: each destructive action called once across settingsFiles, the three disk actions inside IO inside NonCancellable with their toast in the same file, one startActivity, one usage prefs open on IO, one System.currentTimeMillis"

requirements-completed: []

# Metrics
duration: 10min
completed: 2026-12-22
---

# Phase 13 Plan 12: The Settings home, its host and no Save bar Summary

**The Settings tab now opens on the redesign's home: the header, the live connection card, a card with Appearance, Language, Agent and safety, Session replay and the Notifications switch, a card with Privacy and data, Help, Legal and Developer (with its On badge), then the version line. A new `SettingsHost` routes each of the thirteen routes to its page inside a saveable state holder. Back and each page's Back pop one page. Tapping Settings on a Settings page returns to the home. Leaving the tab and coming back shows the page that was open, at its scroll. The fast ping is held only while the home or Nearby terminal shows. The draft, `savedSettings`, the panel's Save and Discard row and the `helping` flag are gone: every choice is written by its page as it is tapped. The onboarding's four shared helpers are byte-for-byte unchanged.**

## Performance

- **Duration:** about 10 min
- **Started:** 2026-12-22T22:48:10Z
- **Completed:** 2026-12-22T22:58:36Z
- **Tasks:** 3
- **Files modified:** 10 (3 created, 7 modified)

## Accomplishments
- **`SettingsHost.kt` (D-29, D-15):**
  - `settleStack` is pure: it calls `remove(key)` for each route `SettingsStack.dropped` names, then returns the next stack. `SaveableStateHolder.settle` runs it with `removeState`. A page being popped while it is still drawn keeps nothing once it leaves the composition.
  - `go`, `back` and `open` go through `settle`. `BackHandler(stack.size > 1) { back() }`, so on the home system Back still reaches the panel's own handlers and then the activity.
  - Live state: `bound`, `reconnecting`, `waiting`, `bindingVersion`, `serviceOn`, `roundTrip` and `answers`, and `connectionCard(...)` for the card state.
  - The dial and the device id are read with `TokenStore(context.filesDir).let { it.readDial() to it.readDeviceId() }` inside `withContext(Dispatchers.IO)`, keyed on `bindingVersion` and `binding`. No secret, fingerprint or expiry is read there.
  - `if (top == SettingsRoute.Home || top == SettingsRoute.Terminal) WatchRoundTrip()`.
  - `pages.SaveableStateProvider(top.key) { val scroll = rememberScrollState(); when (top) { ... } }` routes all thirteen routes, exhaustively over the sealed interface with no `else`. After an Unpair on Nearby terminal the stack returns to the home.
- **`SettingsTab.kt` (D-12, D-13, D-14):**
  - The home is `SettingsPage(status, null, null, scroll)`. It holds:
    - the `ConnectionCard`: a tap opens Terminal, Reconnect calls `PhoneAccessibilityService.active?.reconnectNow()`, and Pair calls `scan`;
    - card one: Appearance, Language, Agent and safety (20.3 x 18), Session replay, then `SwitchRow(SettingsCopy.NOTIFICATIONS, shows == true, R.drawable.ic_ob_bell, DpSize(15.8.dp, 18.dp)) { notificationsTapped(context, activity) }`;
    - card two: Privacy and data (22.5 x 18), Help, Legal (22.5 x 18), and Developer with `stateText` "On" and `OnBadge()` while debug mode is on;
    - `VersionLine(Modifier.align(Alignment.CenterHorizontally))` last.
  - The dividers are 56 to 16.
  - Deleted: `SettingsDraft`, `savedSettings`, the old body, `ExportLogs`, `InstallIdRow`, `Group`, `Hint`, `ConnectionRow`, `Pick`, `DangerAction`, `LanguageRow`, `Options`, `PriceAsRow`, `PriceAsDialog` and `NotificationsRow`, and the imports only they used. The file went from 572 lines to 197.
  - Unchanged, checked byte for byte against the previous commit: `savedPriceAs`, `storedPriceAs`, `agentNotificationAllowed`, `agentNotificationShows`, `notificationsTapped`, `openPage` and `openLink`.
- **`ControlPanel.kt` (D-28, D-29, D-01):**
  - Gone: `saved`, `draft`, `helping`, the `HELP` place, `BackHandler(helping && !guided)`, every `helping = false`, and the Save row (`UNSAVED`, `DISCARD`, `SAVE`, `SAVED`, `Languages.choose`).
  - The Safeguard request keeps `watching = null`, `guided = false` and `tab = "Safeguard"`, and leaves the Settings stack as it is.
  - `places` is `TABS.associateWith { rememberScrollState() }`. Beside it, above the player and the guided page, are `var settings by rememberSaveable(stateSaver = SettingsStack.Saver) { mutableStateOf(SettingsStack.home()) }` and `val settingsPages = rememberSaveableStateHolder()`.
  - `else if (tab == "Settings") SettingsHost(settings, settingsPages, { settings = it }, status, binding, now, pairedButOff, scan) { guided = true }` sits between the Overview and the other tabs' column. Settings scrolls in its own page and is not nested in that column.
  - The tab bar's item: `if (name == "Settings" && tab == "Settings") settings = settingsPages.settle(settings, SettingsStack.home()); tab = name`.
  - Unchanged: the signature, `Choice`, `Toggle`, `binding`, the two `System.currentTimeMillis()` calls, `pairedButOff`, `UndoTime`, the message bar and `LocalPanelCover`.
- **Tests:**
  - `SettingsHostTest`, 5 tests:
    - the settle, including a push that removes nothing;
    - every route's page, with no `else`;
    - the fast ping, with no page holding one of its own;
    - the binding read on IO, with no secret;
    - the panel's stack above the player and the guided page, with nothing of the draft or Help left.
  - `SettingsCopyTest`:
    - `aChoiceLeavesThePriceAsModelAlone` writes through `SettingsWrites`;
    - `theHomeListsComeInTheOwnersOrder` (D-14) also pins each row's route, the card's Reconnect and Pair, and that the home writes nothing;
    - `theReportingWordsAndTheInstallIdStayAsPromised` pins the follower order inside `SettingsWrites.phone`;
    - `theSettingsFilesKeepTheSecretAndTheMainThreadOutOfThem` runs over all fifteen Settings files;
    - the unlock and PIN check covers every Settings file plus `SettingsCopy.kt`;
    - `agentAndSafetyWordsAreTheOwners`;
    - Help and Legal: each of the 18 links occurs once across `HelpPage.kt` and `PrivacyPages.kt`.
  - `SettingsSourceTest`, 4 tests: no Material pieces, no secrets or unlock, no literal words or `stringResource(`, and no emoji, across every Settings file.
  - `ShellScreenTest`, `LicencesTest`, `OnboardingWiringTest` and `VaultTabSourceTest` now pin the new files.

## Task Commits

1. **Task 1: SettingsHost, the new home, and ControlPanel's one hunk:** `ffb4d13` (feat)
2. **Task 2: SettingsCopyTest rewritten for the new files, and one source check across Settings:** `b920192` (test)
3. **Task 3: The panel, licences, onboarding and vault pins, then the full suite:** `90df4c6` (test)

**Plan metadata:** the docs commit after this SUMMARY.

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsHost.kt`: created; the stack's host, `settleStack` and `settle`.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt`: the home, plus the kept helpers.
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt`: no draft, no Save row, no `helping`; the stack, the holder, the Settings branch and the re-tap.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsHostTest.kt`: created, 5 tests.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsSourceTest.kt`: created, 4 tests.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsCopyTest.kt`: eight tests rewritten or replaced, plus `settingsFiles`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ShellScreenTest.kt`: four tests moved to the new panel and the Language page.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/LicencesTest.kt`: `legalOpensTheListAndTheHostRoutesItsTexts`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt`: the Notifications line is now the `SwitchRow`.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/VaultTabSourceTest.kt`: Vault comes after the Settings branch.

## Decisions Made
- **One fast-ping call, before the provider:** `WatchRoundTrip()` sits once in the host, outside `SaveableStateProvider`. Going from Home to Nearby terminal keeps the same call site composed, so the service's hold is not released and taken again, and no 25 s gap opens between the two pages.
- **Sections and the divider constant:** each home card is in a `SettingsSection`, as Developer's and Legal's lone cards are (13-10). The dividers use `SettingsSizes.DIVIDER_ICON_START`, which is the plan's `56.dp`, as `HelpPage` does.
- **Unused panel code goes too:** removing the Save row left `val scope`, `import android.widget.Toast` and `import kotlinx.coroutines.launch` unused. I removed them so the compiler warns about nothing in the panel. Phase 12's `ControlPanel.kt` (read only, on its own branch) uses all three only in that Save row, so these removals merge with 12-08 without a clash.
- **The tab's description:** the old top comment was `SettingsDraft`'s KDoc, which went with it. The new description is a block comment at the top of `SettingsTab.kt`. It says the tab is a home and its pages, that choices are written through `SettingsWrites` as they are tapped, that there is no Save bar, and why the four onboarding helpers keep their names.
- **`call` stays in SettingsCopyTest:** the plan keeps it, and Kotlin does not warn about an unused private function. No test reads it now.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Dead code left by the Save row's removal**
- **Found during:** Task 1
- **Issue:** the Save row was the only reader of `val scope = rememberCoroutineScope()` and of the `Toast` and `launch` imports. Left in place, they were unused, and the compiler would warn about the variable.
- **Fix:** removed all three. This adds two small import hunks and a one-line hunk next to the planned body hunk. Phase 12's branch uses all three only in the same Save row, so the 13-16 merge takes the removals cleanly.
- **Files modified:** ControlPanel.kt
- **Commit:** `ffb4d13`

### Additions beyond the plan
- **Stronger pins in the planned tests:**
  - `settleDropsOnlyThePagesThatLeft` also checks that a push removes nothing.
  - `everyRouteHasItsPage` also pins `val scroll = rememberScrollState()` inside the provider, the `BackHandler`, the `LicenceText` smart cast and the Unpair's return to the home.
  - `theFastPingIsHeldForTheHomeAndTheTerminalOnly` also checks that no page file calls `WatchRoundTrip()`.
  - `theHomeListsComeInTheOwnersOrder` pins each of the nine rows' routes, the card's Reconnect and Pair, and that the home calls no write.
  - `legalOpensTheListAndTheHostRoutesItsTexts` pins the Licences route's lambda.
  - `settingsPagesStackInThePanelAndTheTabReturnsHome` checks there is no `HELP` in the panel.
  - `noEmojiInSettingsSources` checks that the helper finds an emoji.

Everything else was done as written.

## Issues Encountered
- Every verify command passed on its first run.
- The full suite: 1,779 tests and 0 failures. The one skip is `LanInteropTest`, in the bridge package, which this plan does not touch.
- `assembleDebug` built.
- `node android/check-forbidden.mjs` ("forbidden scan clean (12 needles)") and `node scripts/check-repo-boundary.mjs` both exit 0.
- A full `compileDebugKotlin --rerun` showed no warning in any file this plan changed.
- **What was not run:** no app, device, emulator or adb.

## Known Stubs
None. The home reads the live connection state, the stored dial, the round trip, the notification state and debug mode. Every route opens its real page.

## Threat Flags
None. The plan's register covers this surface, and each mitigation is pinned:
- **T-13-43:** the host reads only `readDial()` and `readDeviceId()`, on IO (`theHostReadsNoSecret`, `noSecretsOrUnlockInSettings`).
- **T-13-44:** the host's `when` is exhaustive with no `else` (`everyRouteHasItsPage`), and the restored stack goes through 13-04's Saver.
- **T-13-45:** there is no draft. Each page writes through `settingsWrite`, which is UNDISPATCHED and NonCancellable (`theSettingsTabSavesAsItIsTapped`, `thePanelHoldsTheStackAboveThePlayer`).
- **T-13-46:** `WatchRoundTrip()` is called once, for Home and Terminal only (`theFastPingIsHeldForTheHomeAndTheTerminalOnly`).
- **T-13-47:** no Settings file names the unlock switch, the saved PIN or `BuildConfig` (`settingsNeverTouchesTheUnlockSwitchOrTheSavedPin`, `noSecretsOrUnlockInSettings`).
- **T-13-48:** Unpair, Delete all, Reset and Clear are each called once across the Settings files, behind their confirms (`theSettingsFilesKeepTheSecretAndTheMainThreadOutOfThem`).

## Next Phase Readiness
- **13-13, the clean-up.** Main code no longer reads any of these:
  - `HelpScreen.kt`, `LicencesDialog.kt` and `PillPositionPicker.kt`, which now reference only each other;
  - `ShellCopy.UNSAVED`, `DISCARD`, `SAVE` and `SAVED`;
  - `SettingsCopy.GROUPS`, `DEBUG_HINT_ON`, `CONNECTION`, `DATA`, `HELP`, `HELP_CAPTION`, `LISTED_AS`, `LOADING_PRICE_AS`, `ACCESSIBILITY`, `PRIVACY`, `DETAIL_HINT`, `VOLUME_HINT`, `DELETE_FAILED`, `NOTHING_TO_DELETE`, `STANDARD`, `SHARPER`, `USB` and `WIFI`.
  - Check each name against the tests and against `SettingsCopy.kt`'s own helpers before deleting it: some are read inside their own file, and `theChoicesReadAsTheyAreOffered` still reads `DETAIL_HINT`.
  - `LicencesTest` still holds the dialog test and the `CLOSE` sentence-case check, for 13-13 to move.
  - `PillPosition.alignment()` must move before `PillPositionPicker.kt` goes (13-08).
- **13-16, the Phase 12 merge:**
  - **ControlPanel:** keep 12-08's signature (`unpairs`, `guide: () -> Unit`), its `LaunchedEffect(unpairs)` and its Overview call. Take this plan's `settings` and `settingsPages` lines, the `SettingsHost` branch and the tab bar's re-tap.
  - **The guide:** 12-08 drops `guided` and calls `guide` directly. Pass the panel's `guide` to `SettingsHost` in place of `{ guided = true }`.
  - **The Unpair landing:** add `settings = settingsPages.settle(settings, SettingsStack.home())` to 12-08's `LaunchedEffect(unpairs)` branch, so the Nearby terminal page of a binding that is gone does not come back (13-RESEARCH).
  - 12-08 never edits `helping`'s removal, the `HELP` place or the Save row, except as context lines. Take this plan's side of each.
- **Device check for 14:** add these to DEVICE-GAP's Phase 13 section:
  - the home against `01/01 Settings` in both themes;
  - Back from every page;
  - the Settings re-tap returning home;
  - leaving the tab and returning to the same page and scroll;
  - a language change returning to the Language page;
  - the 2 s ping running only on the home and Nearby terminal.

## Self-Check: PASSED
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsHost.kt (104 lines, at least 80). It holds `internal fun settleStack(`, `internal fun SaveableStateHolder.settle(`, `pages.SaveableStateProvider(top.key)`, and `WatchRoundTrip()` once.
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/SettingsTab.kt, which holds `internal fun SettingsTab(status: String, scroll: ScrollState` and the four onboarding helpers' signatures.
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsSourceTest.kt (66 lines, at least 50; 4 @Test)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/SettingsHostTest.kt (5 @Test)
- FOUND: ControlPanel.kt holds `else if (tab == "Settings") SettingsHost(` once, with 0 `helping` and 2 `System.currentTimeMillis()`.
- FOUND: commit ffb4d13
- FOUND: commit b920192
- FOUND: commit 90df4c6

---
*Phase: 13-settings*
*Completed: 2026-12-22*
