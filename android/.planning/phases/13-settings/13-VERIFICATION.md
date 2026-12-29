---
phase: 13-settings
verified: 2026-12-23T01:52:36Z
status: human_needed
score: 18/18 must-haves verified
overrides_applied: 0
human_verification:
  - test: "Round trip against a real computer over Wi-Fi (the LAN listener, wss://<address>:7227): open the Settings home, then Nearby terminal"
    expected: "The card shows a live ms with the pulse and an orange trace that moves; Nearby terminal's Round trip shows the same ms; line 2 reads '<address>:7227 · Wi-Fi' as 01 Settings and 02 Nearby terminal draw it"
    why_human: "The emulator only ran a cable binding against a throwaway terminal on 7391; a Wi-Fi binding and the real hub need the owner's computer (DEVICE-GAP Phase 13 items 1, 14)"
  - test: "The same over the cable, with the reverse install --phone sets up"
    expected: "Line 2 reads '127.0.0.1:7225 · USB cable'; ms and trace as over Wi-Fi"
    why_human: "Needs the owner's computer and its real FSB hub (DEVICE-GAP item 2)"
  - test: "Ping cadence on a real phone: Settings home and Nearby terminal in front, then another tab, another Settings page, screen off, app in the background"
    expected: "About 2 s only while the home or Nearby terminal shows in front, first ping at once; 25 s everywhere else; Overview's calls, usage figures and Sessions do not count the pings"
    why_human: "Measured on the emulator before the WR-01 fix changed restartPing; the post-fix cadence is only unit-tested (DEVICE-GAP item 3)"
  - test: "WR-01: on slow Wi-Fi, start a Reconnect (or let a retry dial) from the Settings home and leave Settings before the handshake completes"
    expected: "The socket authenticates; it is not closed by the hub as unauthenticated (1008), and pings resume at 25 s"
    why_human: "Needs a handshake longer than 2 s against the real LAN listener (13-REVIEW-FIX WR-01 'requires human verification')"
  - test: "WR-02: with FSB off and a stored binding, open Nearby terminal, then rotate the phone or switch the system dark mode"
    expected: "Nearby terminal stays open (FSB-off form, no Round trip, Unpair offered); it does not close to the home"
    why_human: "Activity recreation with the panel's binding read in flight is only covered by a pure-function test (13-REVIEW-FIX WR-02)"
  - test: "Joined flows after the merge (DEVICE-GAP items 17 to 19): Help > Guided setup; the not-paired card's Pair; Unpair from Nearby terminal; pair --phone --forget from the computer with Nearby terminal open"
    expected: "Guided setup opens the onboarding at Welcome and Back returns to Settings' Help page; Pair opens it at Pair (or at Access while FSB is off); both Unpairs land on Overview, and Settings opened again shows its home, not Nearby terminal"
    why_human: "No emulator run has seen the merged tree; the routing is pinned by source tests and BridgeBindingEndedTest, not by a running UI"
  - test: "A real drop: stop FSB on the computer or turn Wi-Fi off, with Reconnect automatically on and then off"
    expected: "Card and trace go grey with 'No answer yet', then red with a Reconnect button once the drop waits for the owner; Reconnect brings the connection back"
    why_human: "Live network failure on a real phone (DEVICE-GAP item 4)"
  - test: "TalkBack on every Settings page, menu and confirm"
    expected: "Titles and group headings read as headings, Back as 'Back', the card as one button naming the terminal and the ms, menu rows as drop-down lists, menu items as radio buttons, switch rows as switches, confirms as panes that take focus"
    why_human: "Screen-reader behaviour cannot be checked by grep (D-30, DEVICE-GAP item 6)"
  - test: "Price as on a fresh install before UsageMeter has a price"
    expected: "The design's loading skeleton (SettingsPriceLoading) shows, then the model list"
    why_human: "Not reachable on the emulator: the meter installs at service start and on Overview (13-14, DEVICE-GAP item 13)"
  - test: "Phone-only details: Notifications switch on Android 13+, Install ID tap, Debug mode then Export logs, a language change, Arabic and CJK names, 'This phone' with a real device id, a Samsung (One UI), and the owner's S24 only when the owner says so"
    expected: "First Notifications tap asks, later taps open the app's notification settings and the switch follows the system; Install ID copies with the system notice on 13+; Export logs saves a file and Debug off deletes the log; the language page stays open in the new language with the connection up; fallback fonts draw without clipping; 'This phone' matches list_browsers; menus, confirms and switches look and move as on the emulator"
    why_human: "Real devices and system UI (DEVICE-GAP items 7 to 16)"
---

# Phase 13: Settings Verification Report

**Phase Goal:** The Settings tab matches the owner's design of 22 December 2026, 1:1, in light and dark: a home with a live connection card and a short list, one page per topic, and every choice applied as it is tapped (and every word in 14 languages).
**Verified:** 2026-12-23T01:52:36Z
**Status:** human_needed
**Re-verification:** No, initial verification
**Tree verified:** worktree `.context/tmp/wt-settings`, branch `LakshmanTurlapati/settings-redesign`, HEAD `9a5e2d3` (includes merge `ef93d63` of Phase 12 at `a95c891` and quick task 261222-me6, and fix `2612767`)

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC-1: The Settings home, every page, menu and confirm, and each connection state match the design's picture at 384 dp, light and dark | VERIFIED (emulator) | 68 captures (34 dark, 34 light) with montages and RMSE lines exist read-only in `.context/settings-check/` (rmse.txt has 34 `dark/` + 34 `light/` lines). Spot-checked four montages myself (dark 01 Settings, dark 02/05 Terminal disconnected, light 01/05 Agent and safety, light 02/14 Unpair): layout, type, colours, cards, switches and the confirm match the PNGs; differences are sample data and the deliberate D-02 card. Changes after the captures (WR-02, IN-02, IN-06, IN-07, merge) touch only transient frames, contexts, an icon name with the same path, and routing. Real-phone and Wi-Fi pictures go to human checks. |
| 2 | SC-2: A choice applies when tapped, and there is no Save bar; Unpair, Delete all recordings, Reset usage metrics and Clear app memory ask first | VERIFIED | Every switch/menu/segment/picture calls `scope.settingsWrite { SettingsWrites.phone/look(app) {...} }` (SettingsPages.kt, AgentPages.kt, PrivacyPages.kt); `SettingsWrites.phone` saves then `TelemetryGate.check()` then `DebugLog.follow()` under one lock, `NonCancellable + Dispatchers.IO`. Price as: `UsageMeter.savePriceAs` then `back()` (PriceAsPage.kt). Language: `Languages.choose` on main. `SettingsDraft`, `savedSettings`, `ShellCopy.UNSAVED/DISCARD/SAVE/SAVED`, `helping`, `guided` absent from main sources (grep). The four actions sit behind `ConfirmPanel` (`asking`, `resetting`, `clearing` state; SettingsPages.kt:211, AgentPages.kt, PrivacyPages.kt). |
| 3 | SC-3: The card shows the round trip measured about every 2 s while Settings shows; trace orange bound, grey reconnecting, red disconnected, still under reduced motion | VERIFIED | BridgeClient: one timed ping in flight (`inFlight`, `sentAt`, `roundTripLock`), first `mcp:pong` answers it, `onRoundTrip` -> `HandsetState.answered` (PhoneAccessibilityService.kt:362). `FAST_PING_MS = 2_000L`, `PING_MS = 25_000L`, OkHttp `pingInterval(PING_MS)` unchanged. `SettingsHost.kt:84` calls `WatchRoundTrip()` for Home and Terminal only; `LifecycleStartEffect` releases on stop/dispose; service counts holders. `traceInk` maps Bound/Reconnecting/Disconnected to `#ff6b35`/`#94a3b8`/`#ef4444` (dark) and `ConnectionTrace` skips its frame loop when `calm`. Independently recomputed from the emulator's pings.log: 1999-2002 ms on the home, 25001-25002 ms on Overview and in the background. |
| 4 | SC-4: Screenshot detail and Install ID kept in the new style; Background agents and Blocked services not shown | VERIFIED | AgentPages.kt: `MenuRow(SettingsCopy.SCREENSHOT, ..., SCREENSHOT_CHOICES (720, 1080), detailLabel, note = pxWide(it))` after the Calls card, note `settings_screenshot_hint` (no "more storage"). PrivacyPages.kt `InstallIdCard`: read-only `InstallIdentity(...).stored()` on IO, again on resume, row note in mono, tap copies via ClipboardManager, toast only below Android 13, shown only once an id exists. No "Background agents", "Experimental", "Blocked" in main sources or strings; `SettingsRoute` has no Blocked page; LegalPage has three rows. |
| 5 | SC-5: Every word is in English and 13 more languages | VERIFIED | 14 `strings.xml` folders, 836 keys each, identical key sets. All 26 new keys present everywhere and translated (only `settings_link_over` and, in Latin-script languages, `settings_ms` equal English, by design); placeholders match. The 13 keys 13-13 retired plus `common_accessibility` are absent everywhere. No key in `values/strings.xml` is unread. No English UI literal in the Settings composables. `LanguagesTest` 14/14 pass. |
| 6 | D-15: The round trip uses the existing mcp:ping/mcp:pong; no server change; pings and pongs stay out of usage, telemetry, journal, debug log and badge | VERIFIED | `git diff e72fc96 04a3ae2 -- vendor/` and `git diff a95c891 HEAD -- vendor/` are empty. In `accept`, a pong is consumed by the timer and then returns before metering (`if (pairingPurpose != null || type == "mcp:pong") return`); ticks send directly, not through `noteSent`. `onRoundTrip` only calls `HandsetState.answered`. RoundTripStateTest pins no debugLog/telemetry/badge/notification in the hook; UsageMeterTest, FailureClassifierTest, IconActivityTest ignore ping/pong. |
| 7 | D-12/D-13/D-14: The home has the wordmark and status, the live card in five states plus FSB off, card one (Appearance, Language, Agent and safety, Session replay, Notifications switch), card two (Privacy and data, Help, Legal, Developer with On), then the version line | VERIFIED | SettingsTab.kt:93-138 against `Settings.html`'s labels (same order). ConnectionCard.kt `connectionCard`: FsbOff, NotPaired, Disconnected, Reconnecting, Bound; Reconnect button calls `PhoneAccessibilityService.active?.reconnectNow()`; Pair calls the panel's `scan`; Not paired not pressable. Notifications switch is `shows == true` and taps `notificationsTapped`. |
| 8 | D-17 to D-27: Each topic has its own page with the design's rows | VERIFIED | Terminal (facts by state, Reconnect automatically, Unpair behind confirm with FSB on/off body), Appearance (3-way segments, two pill pictures + note, highlights/ripples), Language (Same as phone with phone's language note, 14 names via `Languages.all`), Agent (Kill, Approvals, Locked phone, Calls, Screenshot detail, Price as, Open accessibility settings), Price as (search, default, models, mono ids, empty row, skeleton, unpriced stored model listed), Replay (Record, 3 menus, note, Delete all), Privacy, Developer (Debug + Export logs only when saved on, one note), Help (icon lists, Guided setup = guide, Discord disabled), Legal (3 rows), Licences and Licence text (13/19 paragraphs from assets on IO). Each page file is 155-571 lines and substantive. |
| 9 | D-29: Saveable page stack; Back and each page's Back pop one page; tapping Settings on a Settings page returns home; leaving the tab and coming back shows the open page at its scroll; survives recreation | VERIFIED | SettingsStack.kt (keys, push/pop, `listSaver`); ControlPanel.kt:82-83 holds `rememberSaveable(stateSaver = SettingsStack.Saver)` and `rememberSaveableStateHolder()`; SettingsHost.kt `BackHandler(stack.size > 1)`, `pages.SaveableStateProvider(top.key)` with per-page `rememberScrollState()`; ControlPanel.kt:157 resets the stack on a Settings re-tap. Emulator: a language change relaunched the activity and kept the Language page. |
| 10 | D-09/D-10/D-11/D-30: FSB's own switch, the design's menus and confirms, reduced motion, and TalkBack roles | VERIFIED (code) | SettingsParts.kt `FsbSwitch` + `SwitchRow` (`toggleable`, `Role.Switch`, no Material Switch); SettingsMenu.kt `Popup(focusable)` with `menuPosition`, `Role.DropdownList` rows, `Role.RadioButton` items, `dismiss(CLOSE_MENU)`, `ConfirmPanel` over `OverPanel` with `BackHandler` and `paneTitle`; `rememberCalm()` reads `ValueAnimator.areAnimatorsEnabled()` on resume; sub-page titles and group headings use `heading()`; Back's description is `SettingsCopy.BACK`. No Material Switch, AlertDialog, DropdownMenu, FilterChip or ripple in any Settings file (grep; SettingsSourceTest). Emulator confirmed still trace and instant switches/menus with scales at 0. Real TalkBack is a human check. |
| 11 | Merge: an Unpair from Settings or from the computer (Phase 12 VG-01) lands on Overview from any tab and sends the Settings stack home | VERIFIED (code + tests) | ControlPanel.kt:98-105 `LaunchedEffect(unpairs)`: `watching = null`, `settings = settingsPages.settle(settings, SettingsStack.home())`, `tab = "Overview"`. TerminalPage's confirm calls `SettingsActions.unpair` then `unpaired()` -> `go(SettingsStack.home())`. VG-01 path traced: `onClosed` -> `endSession()` (which now calls `resetRoundTrip()`) -> `bindingEnded()` (stopPing, no retry) -> `onBindingEnded` -> `service.unpair()` -> `HandsetState.unpaired()` -> `unpairs + 1`. BridgeBindingEndedTest 4/4 and ShellScreenTest `anUnpairLandsOnOverviewFromAnyTab` pass. |
| 12 | Merge: Help's Guided setup and the not-paired card's Pair open the onboarding | VERIFIED (code + tests) | ConsentActivity.kt:237 `ControlPanel(scan, stop, rulesRequest, unpairs) { open(ObStep.Welcome, panelBehind = true) }`; ControlPanel.kt:141 `SettingsHost(settings, settingsPages, { settings = it }, status, binding, now, pairedButOff, scan, guide)`; HelpPage.kt `onClick = guide`; SettingsTab.kt `pair = scan` where `scan` opens `OnboardingFlow.entry(false, fsbOn)`. ShellScreenTest `settingsPagesStackInThePanelAndTheTabReturnsHome` passes. |
| 13 | Merge: HelpScreen.kt stays deleted, nothing references ic_flask, Phase 12's deleted strings stay deleted, 261222-me6's behaviour is intact | VERIFIED | `HelpScreen.kt`, `LicencesDialog.kt`, `PillPositionPicker.kt` absent; `ic_flask` appears in main sources nowhere (test asserts the file is gone). `git diff a95c891 HEAD` shows no change to any me6 file (session/, indicator/, act/, ScreenshotGrab, WakeActivity); PhoneAccessibilityService gains only the 23 round-trip lines; `PhoneSettings.save` still writes `privacyScreen`, `AgentSettings` keeps `privacyScreen` read-only. The bilbao branch is still at `a95c891` and does not contain HEAD. |
| 14 | The code review's 9 fixes are present and tested | VERIFIED | WR-01 `openedSocket` gate in `tick` and the handshake branch of `restartPing` (BridgeClient.kt:211, 681, 747-760) with 3 tests; WR-02 `terminalCloses(state, bindingRead)` + `LaunchedEffect(closes)` (SettingsPages.kt:104, 167); IN-01 `AgentSettings.write` under `synchronized(SettingsWrites.lock)`; IN-02 `cardLine2(..., read)` and `dialRead`; IN-03 publish inside `roundTripLock` with the generation check; IN-04 KDoc reworded; IN-05 notice without "owner" (OpenSourceLicences.kt:112); IN-06 `app.contentResolver` and `DebugLog.of(app)`; IN-07 `ic_magnifier`, `places` without Settings. All 12 named fix tests passed in my fresh run. |
| 15 | D-02/D-39: the Install ID is only read, never created here, and never given to an agent's settings tool | VERIFIED | `InstallIdentity.stored()` is `store.get(...)?.takeIf(::valid)`, no write. `AgentSettings.entries` has no install id key. |
| 16 | Project rules: no secret on the bridge or in logs, no new identifying data to bridge/logs/telemetry, FsbTokens with dynamic colour off | VERIFIED | Settings reads only `readDial()`/`readDeviceId()`, and from the panel `readExpiresAt()` plus secret-existence (pre-existing, never shown). The ping frame stays `{"ts":...}`; the round trip goes only to `HandsetState`. `FsbTokens.dynamicColor = false`; new colours are named constants in `SettingsPalette` (`#ece6f0`, `#141414`, `#1b1b1c`, `#22c55e`, trace colours). No Co-Authored-By trailer and no emoji in any phase commit or added line. |
| 17 | D-08/D-32/D-40: icons and records | VERIFIED | 11 `ic_st_*` drawables, each named in `design/fsb/PROVENANCE.md` with the zip SHA-256 `ed33c6ab...e9af9`; ten credit Font Awesome Free CC BY 4.0 in the first comment, `ic_st_pulse` credits the owner's design as PROVENANCE says. `ic_ob_bell` and `ic_ob_check` reused. DEVICE-GAP has "## Phase 13: Settings" with 19 hand checks. |
| 18 | The full unit suite, assembleDebug, lint and the node checks pass on HEAD | VERIFIED | My own run: `./gradlew --offline :app:cleanTestDebugUnitTest :app:testDebugUnitTest --rerun-tasks` 1850 tests, 0 failures, 0 errors, 1 skipped (LanInteropTest, as before); `:app:lintDebug :app:assembleDebug` BUILD SUCCESSFUL, 0 errors, 209 warnings; `check-forbidden` clean (12 needles); `check-repo-boundary` exit 0; `check-readme` passed. |

**Score:** 18/18 truths verified (truths 1, 10, 11 and 12 also carry real-phone checks below)

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `shell/SettingsHost.kt` | Routes the stack, holds the fast ping for Home/Terminal | VERIFIED | 106 lines; called from ControlPanel.kt:141 |
| `shell/SettingsTab.kt` | The home and the kept helpers | VERIFIED | 198 lines; `SettingsTab(status, scroll, card, dial, dialRead, ...)`; helpers still used by the onboarding |
| `shell/SettingsStack.kt` | Routes, push/pop, saver | VERIFIED | 88 lines; used by ControlPanel and SettingsHost |
| `shell/SettingsWrites.kt` | Writes on tap, one lock, followers | VERIFIED | 71 lines; used by every page and AgentSettings |
| `shell/SettingsParts.kt`, `SettingsMenu.kt` | Scaffold, rows, FsbSwitch, menu, confirm | VERIFIED | 653 and 303 lines; used by all pages |
| `shell/SettingsPalette.kt` | Named colours and motion | VERIFIED | 270 lines; `#ece6f0` light confirm |
| `shell/ConnectionCard.kt`, `ConnectionTrace.kt` | Card states, WatchRoundTrip, trace | VERIFIED | 377 and 400 lines; card on the home, trace in the card |
| `shell/SettingsPages.kt` | Terminal, Appearance, Language | VERIFIED | 571 lines |
| `shell/AgentPages.kt`, `PriceAsPage.kt` | Agent and safety, Replay, Price as | VERIFIED | 197 and 238 lines |
| `shell/PrivacyPages.kt` | Privacy, Developer, Legal | VERIFIED | 230 lines |
| `shell/HelpPage.kt`, `LicencePages.kt` | Help, Licences, Licence text | VERIFIED | 155 and 194 lines |
| `bridge/BridgeClient.kt` | Timed ping, fast pings, WR-01/IN-03 fixes | VERIFIED | `FAST_PING_MS = 2_000L`, `onRoundTrip`, `pingEvery`, `openedSocket` |
| `shell/HandsetState.kt` | `roundTrip`, `answers`, `answered()` | VERIFIED | Collected in SettingsHost and TerminalPage |
| `PhoneAccessibilityService.kt` | `onRoundTrip` wiring, `watchRoundTrip()` | VERIFIED | Lines 362 and 1238 |
| `res/drawable/ic_st_*.xml` (11) | The design's icons | VERIFIED | All present and referenced |
| `android/DEVICE-GAP.md`, `design/fsb/PROVENANCE.md` | Records | VERIFIED | Phase 13 section; Settings section |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| ControlPanel | SettingsHost | `else if (tab == "Settings") SettingsHost(settings, settingsPages, { settings = it }, status, binding, now, pairedButOff, scan, guide)` | WIRED | ControlPanel.kt:141 |
| ConsentActivity | ControlPanel's `guide` | trailing lambda `open(ObStep.Welcome, panelBehind = true)` | WIRED | ConsentActivity.kt:237 |
| SettingsHost | WatchRoundTrip | Home and Terminal only | WIRED | SettingsHost.kt:84 |
| WatchRoundTrip | `service.watchRoundTrip()` -> `bridge.pingEvery` | LifecycleStartEffect, holder count | WIRED | ConnectionCard.kt:371-377, PhoneAccessibilityService.kt:1238-1246 |
| BridgeClient pong | HandsetState.roundTrip/answers | `onRoundTrip` inside `roundTripLock` | WIRED | BridgeClient.kt:583-595, service line 362 |
| HandsetState | Card and Terminal page | `collectAsState()` | WIRED | SettingsHost.kt:76-77, SettingsPages.kt TerminalPage |
| Pages | Stores | `settingsWrite { SettingsWrites.phone/look(app) }` | WIRED | All switch/menu callbacks |
| SettingsWrites.phone | TelemetryGate, DebugLog | `check()`, `follow(debugMode)` after save | WIRED | SettingsWrites.kt:43-50 |
| TerminalPage confirm | SettingsActions.unpair | then `unpaired()` sends stack home | WIRED | SettingsPages.kt:211-220 |
| LaunchedEffect(unpairs) | Settings stack and Overview | `settingsPages.settle(settings, SettingsStack.home())`, `tab = "Overview"` | WIRED | ControlPanel.kt:98-105 |
| BridgeClient onClosed (VG-01) | service unpair | `endSession` -> `bindingEnded` -> `onBindingEnded` -> `unpair()` | WIRED | BridgeClient.kt:530-545, service line 317 |
| PriceAsPage | UsageMeter.savePriceAs | NonCancellable IO, then back | WIRED | PriceAsPage.kt |
| AgentPages | SettingsActions.deleteAllRecordings | confirm, NonCancellable IO, toast | WIRED | AgentPages.kt |
| PrivacyPages | InstallIdentity.stored | `produceState` on IO, keyed on resumes | WIRED | PrivacyPages.kt |
| LegalPage | HelpLinks.LEGAL / PRIVACY | `openLink` | WIRED | PrivacyPages.kt |
| HelpPage | guide | `onClick = guide` | WIRED | HelpPage.kt |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|--------|
| ConnectionCard / TerminalPage RoundTrip | `roundTrip` | BridgeClient timed ping and hub pong -> `HandsetState.answered` | Yes (emulator showed 1 to 8 ms on loopback) | FLOWING |
| ConnectionTrace | `answers` | Same, `SystemClock.elapsedRealtime` per answer | Yes | FLOWING |
| Card line 2, Terminal facts | `stored` (dial, device id) | `TokenStore.readDial()/readDeviceId()` on IO | Yes | FLOWING |
| Binding expires, Unpair offer | `binding` | Panel's `TokenStore.readExpiresAt()` and secret existence | Yes | FLOWING |
| Every page's switches and menus | `phoneSettings()`, `appearance()` | Store listeners | Yes | FLOWING |
| Price as list | `meter.pricing.models()`, `savedPriceAs()` | UsageMeter on IO, prefs listener | Yes | FLOWING |
| Install ID | `stored` | `InstallIdentity(TelemetryGate.storeOf(context)).stored()` | Yes, once telemetry has minted one | FLOWING |
| Licence text | `paragraphs` | `assets/licenses/*` on IO | Yes | FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Full unit suite, fresh | `./gradlew --offline :app:cleanTestDebugUnitTest :app:testDebugUnitTest --rerun-tasks` | 1850 tests, 0 failures, 0 errors, 1 skipped | PASS |
| Build and lint | `./gradlew --offline :app:lintDebug :app:assembleDebug` | BUILD SUCCESSFUL; lint 0 errors, 209 warnings | PASS |
| Forbidden flags | `node android/check-forbidden.mjs` | "forbidden scan clean (12 needles)" | PASS |
| Repo boundary | `node scripts/check-repo-boundary.mjs` | exit 0 | PASS |
| README | `node scripts/check-readme.mjs` | "README checks passed: 14 languages, 18 captures, 2 clips" | PASS |
| String key parity | python over 14 `strings.xml` | 836 keys each, identical; 26 new present and translated; retired absent; 0 unread | PASS |
| Ping cadence (emulator log, pre-fix build) | recomputed from `.context/settings-check/pings.log` and `rt-phases.txt` | home 1999-2002 ms; Overview 25002 ms; background 25001 ms | PASS |

### Probe Execution

Not applicable: no `scripts/*/tests/probe-*.sh` is declared by any Phase 13 plan, and this is not a migration or tooling phase.

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| (none) | 13-01 to 13-16 (`requirements: []`) | The phase adds no requirement IDs; the owner's design and 13-CONTEXT D-01 to D-40 are the contract | N/A | REQUIREMENTS.md maps no ID to Phase 13; no orphaned requirements |

Decision coverage (13-CONTEXT): D-01 (worktree, merge in, no merge back: bilbao branch at `a95c891`, HEAD not in it), D-02, D-03, D-05 to D-40 verified as above. Documented, justified deviations that keep the decision's intent: D-15's `DisposableEffect` became `LifecycleStartEffect` (13-07 must-have, honours D-15's own stop rule); D-02's Screenshot detail is its own card after the Calls note (UI-SPEC UD-4); D-39's Install ID is its own Sharing card (UD-5, the design gives each Sharing control its own card); D-20's "secondary button" is the HTML's accent row (D-05 precedence); D-38's disabled opacity is the design's .5.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| (phase-modified Kotlin and drawables) | - | TBD/FIXME/XXX/TODO/HACK/placeholder | none found | - |
| `shell/HelpPage.kt` | 151 | `enabled = false, onClick = null` (Discord) | Info | Intentional: the design shows Discord for later, drawn at .5 and announced disabled |
| `shell/ControlPanel.kt` | 191-208 | Material `FilterChip` and `Switch` in `Choice`/`Toggle` | Info | Used only by Safeguard, Vault and the player, not by Settings (grep) |
| lint | - | 209 warnings, e.g. `ModifierParameter` x2 in SettingsParts.kt, `LocalContextResourcesRead` in LicencePages.kt | Info | 0 errors; 261222-me6 recorded 206 on its side |

### Human Verification Required

The code, the tests and the emulator evidence support every truth. These need a real phone and the owner's computer, and some cover changes the emulator never saw (the review fixes and the merge).

1. **Round trip over Wi-Fi.** Test: with a real computer, open the Settings home, then Nearby terminal. Expected: a live ms with the pulse, an orange moving trace, the same ms on Nearby terminal, line 2 "<address>:7227 · Wi-Fi". Why human: the emulator ran only a cable binding against a throwaway terminal.
2. **Round trip over the cable.** Expected: "127.0.0.1:7225 · USB cable", the ms and the trace as over Wi-Fi. Why human: needs the real hub.
3. **Ping cadence.** Expected: about 2 s only on the home and Nearby terminal in front, first at once; 25 s on other tabs, other Settings pages, screen off and in the background; usage figures and Sessions not counting pings. Why human: measured on the emulator before the WR-01 fix changed `restartPing`.
4. **WR-01.** Test: on slow Wi-Fi, Reconnect from the home and leave Settings before the handshake completes. Expected: the socket authenticates and is not closed as unauthenticated; pings go on at 25 s. Why human: needs a handshake over 2 s.
5. **WR-02.** Test: FSB off with a stored binding, open Nearby terminal, rotate or switch the system dark mode. Expected: the page stays open in its FSB-off form. Why human: activity recreation.
6. **Joined flows after the merge (DEVICE-GAP 17 to 19).** Expected: Guided setup opens the onboarding at Welcome and Back returns to Help; the not-paired card's Pair opens it at Pair (Access while FSB is off); an Unpair from Nearby terminal, and `pair --phone --forget` from the computer with Nearby terminal open, both land on Overview and Settings reopens at its home. Why human: no running UI has seen the merged tree.
7. **A real drop.** Expected: grey with "No answer yet", then red with Reconnect once the drop waits; Reconnect restores it. Why human: live network failure.
8. **TalkBack** on every page, menu and confirm (D-30). Why human: screen-reader behaviour.
9. **Price as loading skeleton** on a fresh install. Why human: not reachable on the emulator.
10. **Phone-only details:** the Notifications switch on Android 13+, Install ID copy, Debug mode and Export logs, a language change, Arabic and CJK fallback fonts, "This phone" with a real device id, a Samsung (One UI), and the owner's S24 only when the owner says so. Why human: real devices and system UI.

### Gaps Summary

No gaps. Every roadmap success criterion and every plan must-have has codebase evidence:

- the home, its live card in all six forms, and twelve pages built from one set of parts;
- writes on tap through the named stores, with no Save bar or draft left anywhere;
- the round trip measured from the existing ping and pong, fast only while the home or Nearby terminal shows, with no server change;
- the D-02 additions and the D-03 omissions;
- 836 keys in each of 14 languages.

The merge holds both phases together. The Unpair landing and stack reset, Guided setup and Pair into the onboarding, and VG-01 now resetting the round trip are all wired and tested. HelpScreen.kt and `ic_flask` are gone, and 261222-me6's files are unchanged. All nine review fixes are in the code, each with a passing test.

Status is human_needed because several checks need a real phone, the owner's computer, or a running UI:

- the Wi-Fi and cable round trip against the real hub;
- the post-fix ping cadence;
- TalkBack;
- the three joined flows after the merge;
- the review's "requires human verification" items, WR-01 and WR-02.

Two items are out of this phase's scope and are informational only. Quick task 261222-me6's task 6, the Privacy screen switch on Agent and safety, is that task's own follow-up after the merge back. The merge back into the bilbao branch waits for the owner.

---

_Verified: 2026-12-23T01:52:36Z_
_Verifier: Claude (gsd-verifier)_
