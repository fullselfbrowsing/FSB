---
phase: 03
slug: nearby-phone
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-12-02
---

# Phase 3 — Validation Strategy

> Index of the automated commands already written in the phase plans. No research pass. Do not add a Wave 0 research task. Each plan's first task writes the failing test named below.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | JUnit 4.13.2 for `android/`. `node --test` via `node --import tsx --test` for `vendor/fsb/mcp/test`. |
| **Config file** | `android/` Gradle module from plan 01. No second test runner. |
| **Quick run command** | `cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.safety.SafetySupervisorTest` |
| **Full suite command** | `cd android && ./gradlew :app:testDebugUnitTest && node --import tsx --test vendor/fsb/mcp/test/install-phone.test.ts vendor/fsb/mcp/test/pair-qr.test.ts vendor/fsb/mcp/test/screenshot-jpeg.test.ts && node android/check-forbidden.mjs && node scripts/check-repo-boundary.mjs` |
| **Estimated runtime** | 180 seconds |

---

## Sampling Rate

- **After every task commit:** Run that task's automated command from the map below.
- **After every plan wave:** Run the plan's `<verification>` commands.
- **Before `/gsd-verify-work`:** Full suite must be green.
- **Max feedback latency:** 180 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 03-01-01 | 01 | 1 | TS-CONSENT, RD-DESIGN | T-03-03 | Product accent is not the overlay accent | unit | 03-01 task 1 | ❌ W0 | ⬜ pending |
| 03-01-02 | 01 | 1 | TS-CONSENT, RD-DESIGN | T-03-03 | Consent copy and tokens | unit | 03-01 task 2 | ❌ W0 | ⬜ pending |
| 03-01-03 | 01 | 1 | TS-SERVICE, TS-NOT-TOOL, TS-VISIBILITY | T-03-01 | Forbidden strings fail the scan | unit | 03-01 task 3 | ❌ W0 | ⬜ pending |
| 03-02-01 | 02 | 2 | TS-INDICATOR, TS-KILL | T-03-08 | Shared session file named before the badge exists | unit | 03-02 task 1 | ❌ W0 | ⬜ pending |
| 03-02-02 | 02 | 2 | TS-INDICATOR, RD-DESIGN | T-03-10 | Overlay accent ff8c00, acting ff6600 | unit | 03-02 task 2 | ❌ W0 | ⬜ pending |
| 03-02-03 | 02 | 2 | TS-KILL | T-03-08 | Revoke deletes key secret and does not gesture | unit | 03-02 task 3 | ❌ W0 | ⬜ pending |
| 03-03-01 | 03 | 3 | TS-GATES, TS-OTP, TS-NOGO | T-03-12 | Freeze, kids packages, OTP fixture, real delimiters | unit | 03-03 task 1 | ❌ W0 | ⬜ pending |
| 03-03-02 | 03 | 3 | TS-GATES | T-03-12 | No confirmed argument. Pending capture sink stays 0 | unit | 03-03 task 2 | ❌ W0 | ⬜ pending |
| 03-03-03 | 03 | 3 | TS-NOGO, TS-OTP, TS-DATAMARK | T-03-18 | maskBeforeAppend and no-go list | unit | 03-03 task 3 | ❌ W0 | ⬜ pending |
| 03-04-01 | 04 | 4 | TS-QR, TS-ENVELOPE | T-03-20 | Pair, revoke, reconnect fails auth | unit | 03-04 task 1 | ❌ W0 | ⬜ pending |
| 03-04-02 | 04 | 4 | TS-QR | T-03-19 | Loopback QR only | unit | 03-04 task 2 | ❌ W0 | ⬜ pending |
| 03-04-03 | 04 | 4 | TS-ENVELOPE, TS-PING | T-03-23 | mcp:task-status is not absent | unit | 03-04 task 3 | ❌ W0 | ⬜ pending |
| 03-05-01 | 05 | 5 | TS-GRAMMAR, TS-DATAMARK | T-03-29 | Real untrusted-content characters and OTP code absent | unit | 03-05 task 1 | ❌ W0 | ⬜ pending |
| 03-05-02 | 05 | 5 | TS-GRAMMAR, TS-REFS | T-03-25 | maskBeforeAppend before append | unit | 03-05 task 2 | ❌ W0 | ⬜ pending |
| 03-05-03 | 05 | 5 | TOOL-D18 | T-03-51 | getWindows is required. Spy window source fails | unit | 03-05 task 3 | ❌ W0 | ⬜ pending |
| 03-06-01 | 06 | 6 | TOOL-D01, TS-PAUSE | T-03-52 | Raw hub frame, not snake_case | unit | 03-06 task 1 | ❌ W0 | ⬜ pending |
| 03-06-02 | 06 | 6 | TS-SERVICE | T-03-30 | Installed sink is PlatformGestureSink | unit | 03-06 task 2 | ❌ W0 | ⬜ pending |
| 03-06-03 | 06 | 6 | TS-PAUSE, TS-VERIFY | T-03-52 | Touch start cancels the gesture | unit | 03-06 task 3 | ❌ W0 | ⬜ pending |
| 03-07-01 | 07 | 7 | TOOL-A01, TOOL-A03 | T-03-37 | cdp verbs, continueStroke, kids packages | unit | 03-07 task 1 | ❌ W0 | ⬜ pending |
| 03-07-02 | 07 | 7 | TOOL-A01 | T-03-35 | continueStroke on the installed sink | unit | 03-07 task 2 | ❌ W0 | ⬜ pending |
| 03-07-03 | 07 | 7 | TOOL-A09, TS-VISIBILITY | T-03-36 | navigate does not launch kids packages | unit | 03-07 task 3 | ❌ W0 | ⬜ pending |
| 03-08-01 | 08 | 8 | TS-SCREENSHOT, TOOL-D23 | T-03-43 | Raw read and task-status frames | unit | 03-08 task 1 | ❌ W0 | ⬜ pending |
| 03-08-02 | 08 | 8 | TS-SCREENSHOT, TOOL-A15 | T-03-40 | decide before takeScreenshot. JPEG hub store | unit | 03-08 task 2 | ❌ W0 | ⬜ pending |
| 03-08-03 | 08 | 8 | TS-RECORDER | T-03-43 | complete_task returns status completed. get_task_status absent | unit | 03-08 task 3 | ❌ W0 | ⬜ pending |
| 03-09-01 | 09 | 9 | TS-QR | T-03-45 | Fake adb redaction | unit | 03-09 task 1 | ❌ W0 | ⬜ pending |
| 03-09-02 | 09 | 9 | TS-QR, TS-NEARBY | T-03-46 | install --phone before Chrome host | unit | 03-09 task 2 | ❌ W0 | ⬜ pending |
| 03-09-03 | 09 | 9 | TS-NEARBY | T-03-50 | Device sequence or a gap that does not claim the task ran | unit | 03-09 task 3 | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

The Automated Command column names the task. The exact shell command is the `<automated>` block of that task, copied below. Do not invent a second command.

---

## Command Index

### 03-01

- Task 1: `test -f android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt && grep -q 'ff6b35' android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt && ! grep -q 'ff6b35' android/app/src/main/java/com/fullselfbrowsing/phone/shell/FsbTokens.kt`
- Task 2: `cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.shell.ConsentShellTest`
- Task 3: `node android/check-forbidden.mjs && cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.shell.ConsentShellTest`

### 03-02

- Task 1: `test -f android/app/src/test/java/com/fullselfbrowsing/phone/indicator/IndicatorTest.kt && grep -q 'ff8c00' android/app/src/test/java/com/fullselfbrowsing/phone/indicator/IndicatorTest.kt && grep -q 'fsb-device-session' android/app/src/test/java/com/fullselfbrowsing/phone/indicator/IndicatorTest.kt && ! grep -q 'TYPE_ACCESSIBILITY_OVERLAY' android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt`
- Task 2: `cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.indicator.IndicatorTest`
- Task 3: `node android/check-forbidden.mjs && cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.indicator.IndicatorTest`

### 03-03

- Task 1: `test -f android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt && grep -q 'confirmation_pending' android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt && grep -q 'tool_absent' android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt && grep -q 'youtube.kids' android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt && grep -q '482913' android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt && grep -q '<<untrusted-content>>' android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt && ! grep -q '&lt;&lt;untrusted-content' android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt && ! grep -q 'confirmation_pending' android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt`
- Task 2: `cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.safety.SafetySupervisorTest`
- Task 3: `node android/check-forbidden.mjs && cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.safety.SafetySupervisorTest`

### 03-04

- Task 1: `test -f android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt && grep -q 'fsb-device-pair' android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt && grep -q 'fsb-device-session' android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt && grep -q 'mcp:task-status' android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeClientTest.kt && ! grep -q 'device:pair' android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt`
- Task 2: `cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.bridge.BridgeClientTest`
- Task 3: `node android/check-forbidden.mjs && cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.bridge.BridgeClientTest com.fullselfbrowsing.phone.safety.SafetySupervisorTest`

### 03-05

- Task 1: `test -f android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt && grep -q 'refStale' android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt && grep -q 's3cret-views' android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt && grep -q '<<untrusted-content>>' android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt && grep -q '482913' android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt && grep -q 'getWindows' android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt && ! grep -q '&lt;&lt;untrusted-content' android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt && ! grep -q 'refStale' android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt`
- Task 2: `cd android && ./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.project.ProjectorTest`
- Task 3: Gradle projector and safety tests, then a node check that `PhoneAccessibilityService.kt` calls `getWindows` and does not install a spy window source, and that `Projector.kt` calls `maskBeforeAppend`. The full command is the task 3 `<automated>` block.

### 03-06

- Task 1: file and grep gate for `pressEnter`, `mcp:execute-action`, and `TYPE_TOUCH_INTERACTION_START` in `ActionExecutorTest.kt`, and absence of `pressEnter` in `ActionExecutor.kt`. Full command is the task 1 `<automated>` block.
- Task 2: `./gradlew :app:testDebugUnitTest --tests com.fullselfbrowsing.phone.act.ActionExecutorTest`, then a node check that the service installs `PlatformGestureSink` and that class contains `performAction`, `dispatchGesture`, and `GLOBAL_ACTION_`. The check exits 1 if the service names the spy.
- Task 3: executor, safety, and projector unit tests, then a node check for `TYPE_TOUCH_INTERACTION_START` and `PlatformGestureSink`, failing if the spy is installed.

### 03-07

- Task 1: grep gate for `cdpClickAt`, `continueStroke`, `youtube.kids`, and `mcp:get-tabs` in `AdaptedToolsTest.kt`, and absence of `cdpClickAt` in `ActionExecutor.kt`.
- Task 2: adapted-tools unit test, then a node check that `PlatformGestureSink.kt` contains `continueStroke` and the service does not install the spy.
- Task 3: forbidden scan plus adapted-tools and safety unit tests, then the same spy check.

### 03-08

- Task 1: grep gate for `TOOL_REMOVED`, `see you at 7`, `mcp:task-status`, `getText`, and `482913` in `PerceptionTest.kt`.
- Task 2: perception and projector unit tests, `node --import tsx --test vendor/fsb/mcp/test/screenshot-jpeg.test.ts`, then a node check that `PlatformGestureSink.kt` contains `takeScreenshot`, the service does not install the spy, and `screenshots.ts` contains `image/jpeg`.
- Task 3: perception, safety, and executor unit tests, then the spy check.

### 03-09

- Task 1: `test -f vendor/fsb/mcp/test/install-phone.test.ts && grep -q 'tcp:7225' vendor/fsb/mcp/test/install-phone.test.ts && grep -q 'Restricted Settings' vendor/fsb/mcp/test/install-phone.test.ts && ! test -f vendor/fsb/mcp/src/phone/install-phone.ts`
- Task 2: `node --import tsx --test vendor/fsb/mcp/test/install-phone.test.ts vendor/fsb/mcp/test/pair-qr.test.ts`
- Task 3: installer and JPEG tests, forbidden scan, repo boundary, a check that `android/DEVICE-GAP.md` does not claim the task ran without `status: ran`, then `cd android && ./gradlew :app:testDebugUnitTest`. The device attempt itself is the task action: when `adb devices` shows one emulator or device, assemble the debug APK, run `install --phone`, and attempt launcher to a messaging app to calendar over stdio. If that sequence cannot run, append the reason and exit 0. Package presence is not the demo.

---

## Wave 0 Requirements

Existing infrastructure covers the commands above. There is no separate Wave 0 plan and no research pass. Each plan's first task writes its failing test before the production type implements the assertion.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Scan the printed QR and enable the accessibility service, including the App info restricted-settings tap | TS-NEARBY | The phone UI cannot be completed by the planner, and ADB does not skip Restricted Settings | If a device is attached, the plan 09 task attempts the stdio sequence. If pairing or the service toggle cannot finish, the reason goes in android/DEVICE-GAP.md and the command exits 0. Do not claim the task ran. |

All other phase behaviors have automated verification in the command index.

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [ ] Feedback latency < 180s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
