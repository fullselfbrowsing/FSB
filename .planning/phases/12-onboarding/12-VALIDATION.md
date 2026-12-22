---
phase: 12
slug: onboarding
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-12-22
---

# Phase 12 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. The decision-to-test map is in `12-RESEARCH.md`, "Validation Architecture"; the planner fills the per-task rows below.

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

- **After every task commit:** the quick run command, with `--tests` for each test class the task touched
- **After every plan wave:** the full suite command
- **Before `/gsd:verify-work`:** the full suite green, `assembleDebug` built, and the D-23 emulator comparison done
- **Max feedback latency:** 120 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 12-xx-xx | xx | x | D-xx (12-CONTEXT.md) | T-12-xx / — | filled by the planner | unit / pin / emulator | `./gradlew :app:testDebugUnitTest --tests '...'` | missing (Wave 0) | pending |

*Status: pending, green, red or flaky*

---

## Wave 0 Requirements

- [ ] `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingCameraTest.kt` — the engine's formulas, tweens, delays, vanishing point, follow, drag clamp and calm branch (D-08, D-09)
- [ ] `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFramesTest.kt` — the inline depth, opacity and blur printed in Through1-5, Code1-5, SwipeHalf and SwipeBlocked, checked against the port (D-08)
- [ ] `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingParityTest.kt` — the constants and both `.ob` variable sets read from Main.html and LiveLight.html (D-05, D-07)
- [ ] `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingFlowTest.kt` — the state machine, rail labels, scan and pair transitions, and Back (D-12, D-15, D-16, D-19)
- [ ] `android/app/src/test/java/com/fullselfbrowsing/phone/shell/OnboardingWiringTest.kt` — source pins for the camera, the intents, the guards, the API gate and where the token lives (D-06, D-11, D-15, D-20, security)
- [ ] `ShellScreenTest` and `HandsetStateTest` rewritten for the three screens, the `onboarded` flag and its migration (D-02, D-18)
- [ ] `fitSize` reproduces the Small exports' .923 at 312 dp and .741 at 404.9 dp (D-10)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Every step and state looks like its PNG, dark and light | D-05, D-13 to D-17 | Pixels and motion are judged against pictures | Emulator `Medium_Phone_API_35`, sized so the area inside the system bars is 384 x 832 dp at 2x; capture with `adb exec-out screencap` into `.context/onboarding-check/`; compare with `.context/onboarding-design/FSB for Android onboarding/screens/{dark,light}/` |
| The small phone fits without scrolling | D-10 | Layout at another screen size | The same at 360 x 640 dp, against `screens/dark/07 Small phone 360 x 640/` |
| The flights match the frame pictures | D-08 | Motion | Screen-record Get started and a code read; compare the frames at 0.16, 0.28, 0.38, 0.48 and 0.62 s (Through1-5) and 0.20 to 0.58 s (Code1-5) |
| Reduce Motion turns flights into fades | D-09 | System setting | Emulator with the animator duration scale at 0 |
| Scanning a real code, and pairing over USB and Wi-Fi | D-15, D-16 | Needs a camera, a QR from `pair_phone` and a computer | Emulator webcam if available; otherwise logged in `android/DEVICE-GAP.md` for the owner's phone |
| API 30 without blur | D-08 | No API 30 image installed | Logged in `android/DEVICE-GAP.md` |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 120s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
