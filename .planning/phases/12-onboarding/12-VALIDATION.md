---
phase: 12
slug: onboarding
status: draft
nyquist_compliant: true
wave_0_complete: true
created: 2026-12-22
---

# Phase 12 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. The decision-to-test map is in `12-RESEARCH.md`, "Validation Architecture"; the per-task rows below are filled from the ten plans.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | JUnit 4.13.2, local JVM unit tests (`android/app/src/test`), `unitTests.isReturnDefaultValues = true`, design and source files read through the `fsb.repo.root` property |
| **Config file** | `android/app/build.gradle.kts` (no separate config) |
| **Quick run command** | `cd android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.shell.Onboarding*'` (plus the touched classes) |
| **Full suite command** | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` |
| **Estimated runtime** | ~90 seconds for the full suite with Gradle start-up (1,533 tests ran in about 24 s at the last count) |

---

## Sampling Rate

- **After every task commit:** the task's own `<automated>` command, listed below
- **After every plan wave:** the full suite command
- **Before `/gsd:verify-work`:** the full suite green, `assembleDebug` built, and the D-23 emulator comparison done
- **Max feedback latency:** 120 seconds

---

## Per-Task Verification Map

Runs sequentially on the bilbao checkout (workflow.use_worktrees false). Not worktree-safe: absolute verify paths, 12-08's file deletion, 12-10's STATE.md and ROADMAP.md records. Every command runs in `android/` (`cd /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/android`), except where a row says otherwise. Each plan's `<automated>` command begins with the checkout check `test "$(git rev-parse --show-toplevel)" = /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao &&`, which this file leaves out. `--tests 'X'` stands for `--tests 'com.fullselfbrowsing.phone.shell.X'`; VaultSafetyTest is `com.fullselfbrowsing.phone.vault.VaultSafetyTest`. "Created here" means the task creates that test file and runs it in the same task.

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 12-01-T1 | 01 | 1 | D-07, D-11, D-22 | T-12-04 | Icons are path-only vectors traced to the vendored SVGs; palettes match Main.html and LiveLight.html | unit, pin | `./gradlew :app:testDebugUnitTest --tests 'OnboardingParityTest' :app:assembleDebug` | OnboardingParityTest created here | pending |
| 12-01-T2 | 01 | 1 | D-01, D-03, D-12, D-15, D-16, D-19 | T-12-01 | No step past Access is reachable while FSB is off; the state machine is pure | unit | `./gradlew :app:testDebugUnitTest --tests 'OnboardingFlowTest'` | OnboardingFlowTest created here | pending |
| 12-01-T3 | 01 | 1 | D-02, D-10, D-17, D-18 | T-12-02, T-12-03 | The migration reads only whether a secret exists; an Unpair keeps `onboarded` | unit | `./gradlew :app:testDebugUnitTest --tests 'HandsetStateTest' --tests 'OneScreenTest' --tests 'OnboardingFlowTest' --tests 'NotificationAskTest'` | exists | pending |
| 12-02-T1 | 02 | 2 | D-08, D-09, D-13 | T-12-10, T-12-11 | A release never passes a locked step; the frame loop stops at rest and in calm | unit, golden | `./gradlew :app:testDebugUnitTest --tests 'OnboardingCameraTest' --tests 'OnboardingFramesTest' --tests 'OnboardingParityTest'` | OnboardingCameraTest and OnboardingFramesTest created here | pending |
| 12-02-T2 | 02 | 2 | D-09, D-12 | — | The rail's and the cue's spoken words name only reachable steps | unit | `./gradlew :app:testDebugUnitTest --tests 'OnboardingMotionTest' --tests 'OnboardingFlowTest'` | OnboardingMotionTest created here | pending |
| 12-03-T1 | 03 | 3 | D-09, D-10, D-14, D-19, D-20 | T-12-08, T-12-09, T-12-38, T-12-39 | Only the current plane takes input and TalkBack, and it carries its step's pane title; swipe, keys and rail never pass a lock | pin, build | `./gradlew :app:testDebugUnitTest --tests 'OnboardingWiringTest' --tests 'ShellScreenTest' :app:assembleDebug` | OnboardingWiringTest created here | pending |
| 12-03-T2 | 03 | 3 | D-12 | T-12-38 | The rail reaches only reachable steps; the cue is a control only where it may move on | pin, build | `./gradlew :app:testDebugUnitTest --tests 'Onboarding*' --tests 'ShellScreenTest' --tests 'PhoneDesignTest' :app:assembleDebug` | exists | pending |
| 12-04-T1 | 04 | 4 | D-06, D-11, D-21, D-22 | — | Shared parts read their sizes from the CSS | unit, pin, build | `./gradlew :app:testDebugUnitTest --tests 'OnboardingMotionTest' --tests 'OnboardingParityTest' :app:assembleDebug` | exists | pending |
| 12-04-T2 | 04 | 4 | D-11, D-13, D-14, D-17, D-19 | T-12-12, T-12-13, T-12-15 | Access opens Android's own pages and draws none of them; a missing settings page never crashes the shared process | pin, build | `./gradlew :app:testDebugUnitTest --tests 'OnboardingWiringTest' --tests 'SettingsCopyTest' --tests 'SettingsWiringTest' --tests 'NotificationAskTest' :app:assembleDebug` | exists | pending |
| 12-04-T3 | 04 | 4 | D-03, D-17, D-18 | T-12-14 | Done shows the computer's address and dates only, no token or secret | pin, build | `./gradlew :app:testDebugUnitTest --tests 'Onboarding*' --tests 'PhoneDesignTest' :app:assembleDebug` | exists | pending |
| 12-05-T1 | 05 | 5 | D-09, D-15, D-16 | T-12-16, T-12-17 | The token lives in the ViewModel only; a decoded QR is parsed and validated before use | unit | `./gradlew :app:testDebugUnitTest --tests 'OnboardingModelTest' --tests 'OnboardingMotionTest' --tests 'HandsetStateTest'` | OnboardingModelTest created here | pending |
| 12-05-T2 | 05 | 5 | D-15 | T-12-18, T-12-19, T-12-21 | The camera runs only on the current Pair plane; the raw QR and the frozen frame are never stored | pin, build | `./gradlew :app:testDebugUnitTest --tests 'OnboardingParityTest' --tests 'ScreenCaptureTest' :app:assembleDebug` | exists | pending |
| 12-05-T3 | 05 | 5 | D-10, D-15, D-20 | T-12-20 | The camera question opens only from a tap, under the guard flag that 12-08 provides | pin, build | `./gradlew :app:testDebugUnitTest --tests 'Onboarding*' :app:assembleDebug` | exists | pending |
| 12-06-T1 | 06 | 1 | D-21 | T-12-05, T-12-06 | Same format arguments in all 14 languages; screen words only, never what the agent receives | unit | `./gradlew :app:testDebugUnitTest --tests 'OnboardingCopyTest' --tests 'LanguagesTest'` | OnboardingCopyTest created here | pending |
| 12-06-T2 | 06 | 1 | D-21 | T-12-05, T-12-07 | Product names and Wi-Fi kept in every language, `onboarding_fsb_named` included | unit, build | `./gradlew :app:testDebugUnitTest --tests 'OnboardingCopyTest' --tests 'LanguagesTest' :app:assembleDebug` | exists | pending |
| 12-07-T1 | 07 | 6 | D-08, D-09, D-16, D-23 | T-12-22, T-12-23, T-12-24, T-12-25, T-12-27 | Pairing only from the Allow tap; a used or expired code is refused; a silent pairing expires | unit, pin, build | `./gradlew :app:testDebugUnitTest --tests 'Onboarding*' --tests 'com.fullselfbrowsing.phone.vault.VaultSafetyTest' :app:assembleDebug` | exists | pending |
| 12-07-T2 | 07 | 6 | D-14, D-18, D-19, D-20 | T-12-26 | Saved state holds the step and the skip flag only, never the code | pin, full suite | `./gradlew :app:testDebugUnitTest :app:assembleDebug` | exists | pending |
| 12-08-T1 | 08 | 7 | D-01, D-02, D-03, D-14, D-18, D-19, D-20 | T-12-28, T-12-29, T-12-32, T-12-42 | No route around consent; the camera flag clears on focus after every path that sets it; an Unpair lands on Overview | pin, full suite | `./gradlew :app:testDebugUnitTest :app:assembleDebug` | exists | pending |
| 12-08-T2 | 08 | 7 | D-01, D-02, D-20 | T-12-28, T-12-30, T-12-31, T-12-32 | The service reads the moved flag; one pairing path; no token in an Intent | pin, full suite | `./gradlew :app:testDebugUnitTest :app:assembleDebug && node check-forbidden.mjs` | exists | pending |
| 12-09-T1 | 09 | 8 | D-05, D-21 | T-12-40 | The TS-CONSENT promise is pinned on the Allow fact before its old words go | pin, full suite | `./gradlew :app:testDebugUnitTest :app:assembleDebug` | exists | pending |
| 12-09-T2 | 09 | 8 | D-21 | T-12-41, T-12-43 | Every folder keeps the same key set; kept strings are intact | unit, full suite | `./gradlew :app:testDebugUnitTest :app:assembleDebug && node check-forbidden.mjs && node ../scripts/check-repo-boundary.mjs` | exists | pending |
| 12-10-T1 | 10 | 9 | D-05, D-23 | T-12-33, T-12-34, T-12-35, T-12-36 | Only an emulator serial that is this plan's is driven; nothing reaches the S24 or the Mac's hub | emulator, full suite | see "Commands for the emulator plan" below | exists | pending |
| 12-10-T2 | 10 | 9 | D-01, D-02, D-08, D-09, D-10, D-19 | T-12-34, T-12-36 | The emulator is restored; the planted binding is deleted after the Unpair check | emulator, full suite | see "Commands for the emulator plan" below | exists | pending |
| 12-10-T3 | 10 | 9 | D-04, D-05, D-21, D-22 | T-12-37 | Records claim only what was run; no requirement status changes | records | see "Commands for the emulator plan" below | exists | pending |

*Status: pending, green, red or flaky*

**Commands for the emulator plan.** They hold `|`, so they are kept out of the table. `BILBAO` is `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao`.
- **12-10-T1**, in `BILBAO/android`: `./gradlew :app:testDebugUnitTest :app:assembleDebug && test "$(find $BILBAO/.context/onboarding-check/dark -name '*.png' | wc -l)" -ge 10 && test "$(find $BILBAO/.context/onboarding-check/light -name '*.png' | wc -l)" -ge 10 && test -s $BILBAO/.context/onboarding-check/rmse.txt`
- **12-10-T2**, in `BILBAO/android`: `./gradlew :app:testDebugUnitTest :app:assembleDebug && test "$(find $BILBAO/.context/onboarding-check/small -name '*.png' | wc -l)" -ge 4 && test "$(find $BILBAO/.context/onboarding-check/motion -name '*.png' | wc -l)" -ge 8`
- **12-10-T3**, in `BILBAO`: `test "$(grep -c '^## Phase 12' android/DEVICE-GAP.md)" -eq 1 && test "$(grep -c 'Phase 12 note' .planning/REQUIREMENTS.md)" -eq 2 && grep -q '12-10-PLAN.md' .planning/ROADMAP.md && grep -q 'Phase 12 outcome' .planning/STATE.md && test "$(grep -c '^- Phase 12 owner flag: ' .planning/STATE.md)" -eq 6 && node android/check-forbidden.mjs && node scripts/check-repo-boundary.mjs`

Each plan's own `<verify>` block is the source of truth; these rows copy it.

---

## Wave 0 Requirements

None. No Wave 0 plan is needed: every test file a task runs either exists today or is created by the first task that runs it ("Created here" above), and no task's command names a test file a later task creates.

The test files the old Wave 0 list named are created by these tasks:
- [x] `OnboardingCameraTest.kt` and `OnboardingFramesTest.kt`: 12-02 Task 1 (D-08, D-09)
- [x] `OnboardingParityTest.kt`: 12-01 Task 1 (D-05, D-07)
- [x] `OnboardingFlowTest.kt`: 12-01 Task 2 (D-12, D-15, D-16, D-19)
- [x] `OnboardingWiringTest.kt`: 12-03 Task 1 (D-06, D-11, D-15, D-20, security)
- [x] `ShellScreenTest` and `HandsetStateTest`: rewritten in 12-08 Task 1 and 12-01 Task 3 (D-02, D-18)
- [x] `fitSize` reproducing the Small exports' .923 at 312 dp and .741 at 404.9 dp: 12-01 Task 3 (D-10)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Every step and state looks like its PNG, dark and light | D-05, D-13 to D-17 | Pixels and motion are judged against pictures | Emulator `Medium_Phone_API_35`, sized so the area inside the system bars is 384 x 832 dp at 2x; capture with `adb exec-out screencap` into `.context/onboarding-check/`; compare with `.context/onboarding-design/FSB for Android onboarding/screens/{dark,light}/` (12-10 Task 1) |
| The small phone fits without scrolling | D-10 | Layout at another screen size | The same at 360 x 640 dp, against `screens/dark/07 Small phone 360 x 640/` (12-10 Task 2) |
| The flights match the frame pictures | D-08 | Motion | Screen-record Get started and a code read; compare the frames at 0.16, 0.28, 0.38, 0.48 and 0.62 s (Through1-5) and 0.20 to 0.58 s (Code1-5) (12-10 Task 2) |
| Reduce Motion turns flights into fades | D-09 | System setting | Emulator with the animator duration scale at 0 (12-10 Task 2) |
| An Unpair lands on Overview, not on the onboarding | D-02 | Needs a binding and the running shell | Emulator with a made-up binding planted through `run-as`, Settings > Unpair (12-10 Task 2); otherwise logged for the phone |
| Scanning a real code, and pairing over USB and Wi-Fi | D-15, D-16 | Needs a camera, a QR from `pair_phone` and a computer | Emulator virtual-scene camera if available; otherwise logged in `android/DEVICE-GAP.md` for the owner's phone |
| API 30 without blur | D-08 | No API 30 image installed | Logged in `android/DEVICE-GAP.md` |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references (none are missing)
- [x] No watch-mode flags
- [x] Feedback latency < 120s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
