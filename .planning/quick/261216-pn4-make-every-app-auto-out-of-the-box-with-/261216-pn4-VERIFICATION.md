---
phase: quick-261216-pn4
verified: 2026-12-17T02:53:27Z
status: human_needed
score: 10/10 must-haves verified
overrides_applied: 0
head: 22d65a5dbb195cdcae5ed6c345c548b29ed0a876
base: e65dc51
human_verification:
  - test: "DEVICE-GAP 261216-pn4 check 1: on a fresh install, Gmail, Google Messages (com.google.android.apps.messaging) and a banking app show Auto with a Sensitive badge; Samsung Messages shows no badge; the agent can read and act in all of them"
    expected: "All Auto out of the box, badge only on the Sensitive-list apps, agent calls succeed"
    why_human: "Needs the owner's phone and installed third-party apps; no adb by rule"
  - test: "DEVICE-GAP check 2: Rules shows Permission controller and Package installer as Auto rows with no Blocked badge and no flash of another mode; Off on Package installer makes get_page_snapshot there answer app_off, and Auto again lets it succeed; record `pm list packages | grep -E 'permissioncontroller|packageinstaller'`"
    expected: "Rows switch; app_off then success; the S24 Ultra's package names recorded"
    why_human: "Compose rendering, real package visibility through <queries>, and real installer window"
  - test: "DEVICE-GAP check 3: opening the package installer or a runtime permission dialog during an agent session"
    expected: "The agent is not stopped, not unpaired, and FSB stays on in Accessibility"
    why_human: "Window-state events and Accessibility service lifecycle only exist on a device"
  - test: "DEVICE-GAP check 4: the agent's tap on Allow, While using the app, Only this time, Don't allow, Install, Update, Update anyway and the uninstall OK"
    expected: "Each raises the approval sheet; after approval the tap acts on the dialog and does not end as confirmation_target_changed; snapshot, screenshot, list scroll, Back and Home raise no sheet; press_key enter does"
    why_human: "Whether the system dialog survives FSB's sheet over it and stays the foreground for the held run is device behaviour"
  - test: "DEVICE-GAP check 5: split screen or pop-up window, coordinate tap, drag, cdpScrollAt and click by ref on a permission or installer window that is not in front"
    expected: "Refused system_screen_not_in_front, nothing tapped, no sheet"
    why_human: "Multi-window geometry and window ownership on a real device"
  - test: "DEVICE-GAP check 6: Gmail set to Off"
    expected: "Agent call refused app_off, nothing stops, stills show the new blocked_app slate; Recents shows the same slate"
    why_human: "Recording stills and Recents window only on device"
  - test: "DEVICE-GAP check 7: Permission controller row set to Off, agent taps there"
    expected: "Refused app_off, no sheet"
    why_human: "Real permission dialog"
  - test: "DEVICE-GAP check 8: update over a 261216-600 build where Gmail was set to Off"
    expected: "Gmail is still Off"
    why_human: "Install-over-upgrade with real stored prefs"
  - test: "DEVICE-GAP check 9: FSB's own notification ask from Settings and the camera ask while pairing"
    expected: "Agent requests refused while each is open; nothing stops"
    why_human: "Runtime permission dialogs and service state"
  - test: "DEVICE-GAP check 10: an app set to Off still shows its notifications in the shade"
    expected: "Observed and recorded as the README's known limit; nothing to fix"
    why_human: "System UI notification shade"
  - test: "DEVICE-GAP check 11: short sideways cdpScrollAt (about 80 px) on While using the app"
    expected: "Sheet raised; nothing granted before approval"
    why_human: "Real touch-slop and click semantics of the system dialog button"
  - test: "DEVICE-GAP check 12: Auto app in front, permission dialog in a pop-up over part of it, click by ref on an app element whose centre is under the dialog"
    expected: "Fallback tap refused by the sink backstop; dialog button not pressed"
    why_human: "Pop-up window layering and ACTION_CLICK fallback on device"
  - test: "DEVICE-GAP check 13: scroll in a permission dialog or the installer"
    expected: "List moves via its scroll action or nothing happens; no swipe lands on a button"
    why_human: "Real list scroll actions and swipe fallback"
  - test: "DEVICE-GAP check 14: Permission controller set to Ask, agent taps, then Grant"
    expected: "app_ask, Pending row labelled Permission controller, Grant sets Auto, next tap raises the sheet"
    why_human: "Pending card, notification Grant and Rules recomposition on device"
  - test: "DEVICE-GAP check 15: arm a trigger in an Auto app, then set the app to Off"
    expected: "get_trigger_status reports stopped with stopped_reason app_off; the watch never fires again"
    why_human: "Live accessibility content events"
  - test: "DEVICE-GAP check 16: navigate to app://com.google.android.packageinstaller"
    expected: "No approval sheet; a tap inside the installer still raises one"
    why_human: "Real launch of the installer package"
  - test: "DEVICE-GAP check 17: default set to Off"
    expected: "Both system rows still read Auto; Overview's Kept from the agent names the apps that follow the default"
    why_human: "On-device UI"
---

# Quick task 261216-pn4: Verification Report

**Goal:** Every app is Auto out of the box and no app is blocked, so Off and Ask only refuse and nothing stops the agent. The permission controller and the package installer become switchable rows. Any agent touch on those two screens raises the owner's approval sheet. A coordinate touch on one that is not in front is refused. The Sensitive badge stays as a hint.
**Verified:** 2026-12-17T02:53:27Z (2026-12-16 local), at HEAD `22d65a5`, base `e65dc51`, 22 commits
**Status:** human_needed
**Re-verification:** No, initial verification

## Goal Achievement

### Observable Truths

| # | Truth (PLAN must_haves) | Status | Evidence |
|---|-------|--------|----------|
| 1 | With no stored mode every app answers null (Auto), Gmail, Messages, a bank app, Kids and both system screens included; nothing in app access produces no_go | VERIFIED | `AppAccess.modeOf` (AppAccess.kt:80-84) has no sensitive-list arm; `refusal` (:87-94) answers only `APP_ASK`/`APP_OFF`; `answer` with no store is `refusal(pkg, Policy())` = Auto (:203-206). `grep NO_GO` in main finds only the kept constant, `ACCESS_CODES`, `consentFor` and VaultController's now-unreachable mapping (see Info). Tests `theTwoSystemScreensArePlainAutoRows`, `sensitiveAppsAreAutoOutOfTheBoxAndOffIsAPlainRefusal`, `withNoStoreEveryAppIsAuto`, `appAccessNeverAnswersNoGo` pass. |
| 2 | Off answers app_off, Ask app_ask, sensitive or not; neither sets selfDisabled nor stops the agent; a stored mode is read back unchanged | VERIFIED | SafetySupervisor.kt:85-89 refuses with the code and never sets `selfDisabled`; `readPolicy` (AppAccess.kt:442-454) reads every valid package, no migration. Every remaining `stopAgent`/`selfDisabled = true` site is a stop code, the volume chord, Kill Switch, injection or the owner's Stop. Tests `anOffAppThroughTheInstalledStoreNeverStopsTheAgent`, `anyAccessCodeIsAPlainRefusal`, `aModeStoredBeforeThisTaskIsKept` pass. |
| 3 | No app coming to the front stops the agent; window-state stop and its exemption, onRefusal's no_go arm, dispatchObservation's no_go term and both no_go branches of decide are gone; the other stops remain | VERIFIED | Service diff has exactly those deletions (onRefusal :314, window-state block :650-653, dispatchObservation :1173-1178). `AppAccessStopsTest` (5 source pins that fail safe on a missing anchor) passes. Locked, pairing lost, AP (:315, :507), injection (:499), KillSwitch (:565), VolumeChord (:223) untouched. |
| 4 | Every executed agent touch in *.permissioncontroller / *.packageinstaller raises the sheet (PermissionGrant / Install) whatever the label; reads, screenshot, scrolls, focus, leaving and vault_fill are not held; an Off system screen answers app_off before any sheet | VERIFIED | `EffectClassifier.systemScreen` and `SafetySupervisor.screenEffect` (:146-150, frame type `mcp:execute-action` only) run ahead of the label (:94); the Off/Ask refusal (:86) runs before it. After review CR-01, `cdpScrollAt` is also held (stricter than the plan's "scrolls not held"). List scrolls are not held, but their swipe fallback goes through `dragPath` -> `pointRefused` -> `ShownWindows.touchRefused`, which refuses any system-screen window not approved. Leave tools dispatch only globalBack/home/launch and never click their ref. `aTouchInEitherSystemScreenAsksTheOwner`, `readsScrollsAndLeavingAreNotHeldInASystemScreen`, `onlyAnExecutedActionIsHeldInASystemScreen`, `aSensitiveAppOrASystemScreenSetToOffIsAPlainRefusal` pass. |
| 5 | A coordinate tap or drag landing in a system-screen window that is not the active package is refused system_screen_not_in_front before decide; the sink backstop refuses it too; in front it goes to decide and the sheet opens | VERIFIED | ActionExecutor.kt:116-120 refuses before `supervisor.decide` (:121) via `systemScreenBehind` (:286-290), and now also refs (WR-01) in the executor and in BridgeClient.kt:196-198. The backstop is keyed on the approved screen, not the foreground (CR-02): service :402-404 -> `ShownWindows.touchRefused` (ShownWindows.kt:83-92); `approvedScreen` is set only for an approved decision (ActionExecutor :146-153). `aTouchOnASystemScreenThatIsNotInFrontIsRefused`, `aTouchOnASystemScreenInFrontAsksTheOwner`, `onlyTheApprovedDispatchMayTouchItsSystemScreen`, `ShownWindowsTouchTest`, `BridgeSystemScreenTest` pass. |
| 6 | FSB's own camera and notification asks still refuse agent requests through deviceUiVisible(); only the window-state exemption went | VERIFIED | `deviceUiVisible()` (service :1321-1324) still names both flags and feeds `privateSurfaceVisible` (:239-241). `NotificationAsk.kt` and `PairScanActivity.kt` changed comments only; `ConsentActivity.kt` changed comments plus the Stopped list. |
| 7 | Rules tab: no Blocked row, badge or hint; two switchable system rows, Auto by default, writing every known name; row shows installed then stored then Auto; Sensitive badge only | VERIFIED | `RulesCopy.systemRows` and `systemMode` (RulesCopy.kt:47-53, :109-114); ControlPanel.kt:434-442 draws each row and writes `row.packages.forEach { access.setMode(...) }`; `AccessRow` has no `locked`. Manifest adds four explicit `<package>` queries. `NoGoList.kt` renamed to `SensitiveApps.kt` with no system names. `RulesCopyTest` (12), `PackageVisibilityTest` (4) pass. |
| 8 | Overview, pairing facts, Rules default hint, Stopped page, playback slate, result words and the server prompt say nothing is kept out of the box, only Off or Ask | VERIFIED | `blockedSummary` (ControlPanel.kt:58-59), `ConsentCopy.allowedPackages` (:31-33), `DEFAULT_HINT`, the Stopped list (ConsentActivity.kt:171-172), the slate (PlaybackCopy.kt:29-30), ResultWords `capture_refused` / `observation_unavailable` / `recording_unavailable` / `capability_unavailable` / `vault_unavailable`, and `PHONE_PROMPT_TEXT`. "blocked" in ResultWords appears only in the kept `no_go` entry (A-05). `phone-surface.test.ts` pins the prompt. |
| 9 | VaultEntryRules.appAllowed no longer consults app access (A-01) | VERIFIED | VaultStore.kt:480-481 = `PACKAGE.matches(app) && app != OWN_PACKAGE`; the `AppAccess` import is gone; the only change in that file. `VaultEntryRulesTest` (17) and `appAccessNeverRefusesASave` pass. |
| 10 | README, REQUIREMENTS, PROJECT, both docs and DEVICE-GAP carry dated pn4 notes; 600 checks 10 and 11 superseded; cvu check 14 changed; shade limit stated once, in README | VERIFIED | README:304 (one `shade` line, pinned by ConsentShellTest); four `2026-12-16 note (quick 261216-pn4)` sub-bullets in REQUIREMENTS; PROJECT :23 and :64; docs/phone-capabilities.md:28; docs/android-distribution.md:143; DEVICE-GAP :207, :208 superseded, :309 changed, new section at :426 with checks 1-17. |

**Score:** 10/10 truths verified

### Plan gates the review fixes changed (judged on intent)

| Gate | Literal | Now | Intent met? |
|------|---------|-----|-------------|
| DEVICE-GAP "Superseded on 2026-12-16 by quick task 261216-pn4" count = 2 | 2 | 3 | Yes. 600 checks 10 (:207) and 11 (:208) carry it; the third is 9nc check 11 (:257), which expected a permission screen to stop the agent (review B-WR-04). Removed lines in DEVICE-GAP vs base: still 3, so old checks were appended to, not rewritten. |
| PlaybackCopy holds "an app you set to Off or Ask was in front" | present | gone | Yes. The slate now reads "an app set to Off or Ask, the recent apps screen, or a window the phone could not read was on screen" (review B-WR-02), which names the real producers of `blocked_app` and still never says "blocked". `RecordingPlayerTest` pins it; docs/phone-capabilities.md:28 matches; the old sentence appears nowhere in the tree. |

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `safety/EffectClassifier.kt` | `fun systemScreen(` | VERIFIED | Used by SafetySupervisor, ActionExecutor (3 sites), ShownWindows. |
| `safety/SafetySupervisor.kt` | `EffectClassifier.systemScreen(action.packageName)`, no no_go branch | VERIFIED | :150; no `NO_GO` / `"no_go"`. |
| `act/ActionExecutor.kt` | `"system_screen_not_in_front"` | VERIFIED | :119, before `decide`. |
| `act/ResultWords.kt` | `"system_screen_not_in_front" to Words(`, `no_go` words kept | VERIFIED | :180 and :168. Server `phone-refusal-words` passes. |
| `safety/AppAccess.kt` | `Mode.Off -> APP_OFF`; NO_GO, ACCESS_CODES, consentFor kept | VERIFIED | :92, :46, :49, :158. |
| `safety/SensitiveApps.kt` | `object SensitiveApps`, no system screen | VERIFIED | Renamed from NoGoList.kt (git follow); no permissioncontroller/packageinstaller. |
| `shell/RulesCopy.kt` | `val systemRows`, `SYSTEM_HINT`, `systemMode`, Sensitive-only badge | VERIFIED | `systemMode` now returns `Mode?` and takes `Set<String>?` (review B-WR-01/IN-03); wired in ControlPanel. |
| `AppAccessStopsTest.kt` | `client.onRefusal = { code ->` | VERIFIED | 5 tests pass. |
| `vendor/fsb/mcp/src/phone/phone-prompts.ts` | `Off or Ask` | VERIFIED | Line 5. |
| `android/DEVICE-GAP.md` | `261216-pn4` section | VERIFIED | :426 onward, checks 1-17. |

`gsd-sdk query verify.artifacts`: 10/10 passed.

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| SafetySupervisor.kt | EffectClassifier.systemScreen | screenEffect, execute-action only, ahead of label in decide and effectName | WIRED | :150, used at :94, :97, :121, :159 |
| ActionExecutor.kt | EffectClassifier.systemScreen | windowPackageAt per point, before decide | WIRED | :288 (systemScreenBehind), :146, :361 |
| PhoneAccessibilityService.kt | stopAgent | onRefusal only for the three stop codes | WIRED | :314 |
| AppAccess.kt | SensitiveApps.matches | sensitive() for the badge | WIRED | :78; used by RulesCopy.badge |
| ControlPanel.kt | AppAccessStore.setMode | system row writes each name | WIRED | :439 |
| AndroidManifest.xml | installed check | four `<package>` queries | WIRED | :16-19; read by ControlPanel :392-397 |
| phone-surface.test.ts | PHONE_PROMPT_TEXT | no no-go, no blocked, has Off or Ask | WIRED | :57-61 |

`gsd-sdk query verify.key-links` reported 2/7. The other 5 are tool false negatives: the tool reads the YAML-escaped patterns with their backslashes doubled, and calls one of them an invalid regex. Every pattern was re-run with `grep -E` as written in the PLAN and found (table above).

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|--------|
| ControlPanel system rows | `installedSystem` | `produceState` on IO, `packageManager.getApplicationInfo(pkg, 0)` over `systemRows` names, visible through the four `<queries>` | Yes | FLOWING |
| ControlPanel system rows | `policy` | `AppAccessStore.policy` from `readPolicy()` prefs | Yes | FLOWING |
| Sink backstop | `approvedScreen` | Set by `ActionExecutor.run` from `decision.approved` (only the `gate.matches` branch), cleared in `finally` | Yes | FLOWING |
| Bridge refusal | `ActionContext.foreground` | Service `actionContext` passes `info.packageName` | Yes | FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Android unit tests and debug build | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` | BUILD SUCCESSFUL, 44 tasks executed; 104 suites, 1052 tests, 0 failures, 0 errors, 1 skipped (fresh XMLs); `app-debug.apk` rebuilt | PASS |
| Build's forbidden scan | `:app:checkForbidden` in the same run | "forbidden scan clean (12 needles)" | PASS |
| Server tests | `cd vendor/fsb/mcp && node --import tsx --test test/*.test.ts` | 462 tests, 462 pass, 0 fail (local node is v25.9.0) | PASS |
| Server typecheck | `npx tsc --noEmit -p .` | exit 0 | PASS |

### Probe Execution

Step 7c: SKIPPED. The PLAN and SUMMARY declare no probe, and no `scripts/*/tests/probe-*.sh` exists. This is not a migration or tooling phase.

### Rule Scans over `git diff e65dc51..HEAD`

| Rule | Result | Status |
|------|--------|--------|
| No added "data"+"Sync" | 0 added lines, 0 removed | PASS |
| No added QUERY_ALL_PACKAGES | Manifest has 0. Added-line hits are prose that forbids it: `.planning/PROJECT.md:64` (rewritten to append a dated note, so -1/+1, net 0) and the committed planning docs `261216-pn4-CONTEXT.md` (2) and `261216-pn4-RESEARCH.md` (1). No permission or code was added. | PASS |
| No emoji | None on added lines or in commit messages (scanned U+1F000-1FAFF, 2300-27BF, 2B00-2BFF, FE0F, 200D) | PASS |
| No commit trailers | `%(trailers:only)` empty on all 22 commits; no Co-Authored-By, Signed-off-by or "Generated with" | PASS |
| Subjects | All 22 match `(feat\|fix\|test\|docs)(quick-261216-pn4): ` | PASS |
| `indicator/OverlayBadge.kt` unchanged | No diff, no commit touches it | PASS |
| Debt markers (TBD/FIXME/XXX/TODO/HACK) on added lines outside .planning/quick | None | PASS |
| Locked files untouched | VaultController, VaultKeyWrap, VaultForms, ConfirmationActivity, ShownWindowsTest, RulesLoadTest, build.gradle.kts not in the diff | PASS |
| Working tree | Only the four untracked planning files (REVIEW-A, REVIEW-B, REVIEW-FIX, SUMMARY) | PASS |

### Requirements Coverage (CONTEXT decisions and amendments)

| ID | Description | Status | Evidence |
|----|-------------|--------|----------|
| D-01 | Every app Auto out of the box; stored modes kept | SATISFIED | Truths 1, 2 |
| D-02 | No blocked apps; system screens plain switchable rows; NEVER_DEFAULT, home and keyboard rules kept | SATISFIED | `locked()` gone everywhere; NEVER_DEFAULT and `covered()` unchanged; truth 7 |
| D-03 | Off and Ask only refuse; Ask queue unchanged | SATISFIED | Truth 2; grant/deny code not in diff |
| D-04 | Sensitive badge list only | SATISFIED | SensitiveApps.kt, `RulesCopy.badge` |
| D-05 | Remove no_go stops; keep no_go words; other stops kept | SATISFIED | Truth 3 |
| D-06 / A-01 | Banking app can hold a login; appAllowed ignores access | SATISFIED | Truth 9 |
| D-07 | Rules tab without locked rows or "always blocked" | SATISFIED | Truth 7; `theRulesTabNamesNoBlockedApp` |
| D-08 | Wording on every surface | SATISFIED | Truth 8 |
| D-09 / A-04 | Keep the notification request and both flags; drop only the exemption | SATISFIED | Truth 6 |
| D-10 | Tests updated and new cases | SATISFIED | All named suites green; new AppAccessStopsTest, SystemScreenWiringTest, ShownWindowsTouchTest, BridgeSystemScreenTest |
| D-11 | Dated doc notes; 600 checks 10-11 superseded; shade once | SATISFIED | Truth 10 |
| A-02 | Switchable rows writing every known name; explicit `<package>` queries only | SATISFIED | Truth 7 |
| A-03 | systemScreen sheet net; reads, screenshot, scrolls, back and leaving not gated | SATISFIED | Truths 4, 5 (cdpScrollAt now held, stricter) |
| A-05 | Keep NO_GO, ACCESS_CODES, "blocked", blocked_app | SATISFIED | AppAccess.kt:46, :49, :158; RecordingTimeline and AuditLog not in diff |
| A-06 | dispatchObservation minimal change | SATISFIED | Only the no_go term and its reason removed; `val answer` kept |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `vault/VaultController.kt` | 54, 366-374 | Unreachable `NO_GO` mapping (`accessCode` can no longer get `no_go`, so `vault_unavailable` -> `NO_GO` at :54 never runs) | Info | Dead code only; nothing produces `no_go`. The plan locks this file for Unit B (pn6); REVIEW-FIX records it for whichever lands second. |
| Rules rows vs OEM names | RulesCopy.kt:47-53 | Rows write only the `com.android.*` / `com.google.android.*` names | Info | On a phone whose installer or permission screen has another prefix (e.g. `com.samsung.android.packageinstaller`), the row's Off/Ask has no effect. The sheet still covers it by suffix. Recorded as A-IN-03 and in DEVICE-GAP check 2. |
| SUMMARY "For the owner" | bullet 7 | Says an Off app answers Auto "for about the first moment after the service starts" | Info | Review A found the store installed on the main thread before the bridge exists, so this overstates the risk. Not a code defect. |

### Human Verification Required

No phone, emulator or adb was used, by rule. Each item is a check in `android/DEVICE-GAP.md`, section "On 2026-12-16, quick task 261216-pn4" (from line 426).

1. **Check 1, Sensitive apps Auto out of the box.** Gmail, Google Messages and a banking app read Auto with a Sensitive badge, Samsung Messages has no badge, and the agent can read and act in all of them.
2. **Check 2, system rows.** The rows show Auto with no flash of another mode. Off on Package installer gives `app_off` for `get_page_snapshot` there, and Auto again lets it succeed. Record the `pm list packages` names.
3. **Check 3, no stop.** Opening the installer or a runtime permission dialog during a session does not stop the agent, unpair it, or turn FSB off in Accessibility.
4. **Check 4, sheet on every button.** Every button in the dialog and the installer raises the sheet. After approval the tap acts on the dialog rather than ending as `confirmation_target_changed`. Record whether the dialog survives FSB's sheet over it. Reads, list scrolls, Back and Home raise no sheet; Enter does.
5. **Check 5, not in front.** A coordinate tap, drag, `cdpScrollAt` or click by ref on a system screen that is not in front is refused as `system_screen_not_in_front`, with no sheet.
6. **Check 6, Gmail set to Off.** Calls get `app_off`, nothing stops, and the stills and Recents show the new slate.
7. **Check 7, Permission controller set to Off.** A tap there gets `app_off` and no sheet.
8. **Check 8, upgrade.** After updating over a 261216-600 build, Gmail stays Off.
9. **Check 9, FSB's own asks.** While the notification or camera ask is open, agent requests are refused and nothing stops.
10. **Check 10, shade limit.** Observe it and record it. Nothing is to be fixed.
11. **Check 11.** A sideways `cdpScrollAt` of about 80 px on "While using the app" raises the sheet.
12. **Check 12.** In a pop-up window, a click by ref under the permission dialog does not press the dialog's button.
13. **Check 13.** A `scroll` on a system screen never swipes onto a button.
14. **Check 14, Ask on a system row.** A tap gets `app_ask` and leaves a Pending row labelled Permission controller. Grant sets Auto, and the next tap raises the sheet.
15. **Check 15, triggers.** A trigger whose app is set to Off reports `stopped` with `stopped_reason` `app_off` and never fires again.
16. **Check 16.** `navigate` to the installer raises no sheet, while a tap inside it still does.
17. **Check 17.** With the default set to Off, both system rows read Auto and the Overview names the apps that follow the default.

### Gaps Summary

There are no gaps. The code at HEAD does what the goal and all 10 must-have truths require.

- **Auto out of the box.** Nothing in app access produces `no_go`. Off and Ask only refuse, and nothing keyed on an app's mode stops the agent.
- **System screens.** The permission controller and the package installer are switchable Rules rows. Every executed touch on them goes through the approval sheet, and a touch on one that is not in front is refused before any sheet opens.
- **Review fixes.** These made the net stricter than planned:
  - `cdpScrollAt` is held;
  - the sink backstop accepts only the screen the owner approved;
  - a ref on a system screen that is not in front is refused in both the bridge and the executor.
- **Checks.** Both suites pass and every rule scan is clean.

The status is human_needed only because the 17 DEVICE-GAP checks need the owner's phone. The three Info items need no action in this task.

---

_Verified: 2026-12-17T02:53:27Z_
_Verifier: Claude (gsd-verifier)_

## Addendum after review rounds 2 and 3 (orchestrator, 2026-12-16)

This verification ran at `22d65a5`. After it, the review fixes went through two more rounds (`d06ab7f`..`2b61176`, from REVIEW-2 and REVIEW-3):
- a touch on a window that cannot be read yet waits up to 300 ms, then is refused;
- the start point is re-checked after the pill steps aside;
- the generation is read before the first window wait, so a stop, a Pause or the owner's touch during any wait sends nothing;
- a system row is hidden when the phone has neither of its names.

These rounds tighten the safety net and remove no must-have. The fixer ran both full suites at `2b61176`: Gradle 104 suites, 1062 tests, 0 failures, 1 skipped, and the server 462/462 with `tsc` clean. The orchestrator re-runs both suites on the combined tree before landing. DEVICE-GAP checks 18 to 21 cover the new behaviour on a phone. The status stays human_needed.
