---
phase: 13
slug: settings
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-12-22
---

# Phase 13 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. The decision-to-test map is in `13-RESEARCH.md`, "Validation Architecture". The per-task rows below are filled from the plans once they are written.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | JUnit 4.13.2, local JVM unit tests (`android/app/src/test`), `unitTests.isReturnDefaultValues = true`, no Robolectric. Design and source files are read through the `fsb.repo.root` property |
| **Config file** | `android/app/build.gradle.kts` (no separate config) |
| **Quick run command** | `cd android && ./gradlew :app:testDebugUnitTest --tests 'com.fullselfbrowsing.phone.shell.Settings*' --tests 'com.fullselfbrowsing.phone.bridge.BridgeClientTest'`, plus the classes the task touches |
| **Full suite command** | `cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug` |
| **Estimated runtime** | About 90 seconds for the full suite, Gradle start-up included |

Every command runs in the worktree `/Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/wt-settings`, never in the bilbao checkout (D-01).

---

## Sampling Rate

- **After every task commit:** the task's own `<automated>` command.
- **After every plan wave:** the full suite command.
- **Before `/gsd:verify-work`:** the full suite green, `assembleDebug` built, `node android/check-forbidden.mjs` and `node scripts/check-repo-boundary.mjs` clean, and the D-33 emulator comparison done.
- **Max feedback latency:** 120 seconds.

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| (filled from the plans) | | | | | | | | | |

*Status: pending, green, red or flaky*

---

## Wave 0 Requirements

These test files are new. Each is created by the first task that runs it, so no separate Wave 0 plan is needed:
- [ ] `shell/SettingsParityTest.kt`: the `ic_st_*` icons, the palette constants and the measures against `design/fsb/settings/html`. No copy of an `ic_ob_` path (SC-1, D-05, D-06, D-08, D-40).
- [ ] `shell/ConnectionTraceTest.kt`: the trace model against the design's dot tables, for all three states (SC-3, D-16).
- [ ] `bridge/RoundTripTest.kt`, or new cases in `BridgeClientTest`: with the existing fakes and an injected clock (SC-3, D-15).
- [ ] `shell/SettingsWritesTest.kt`: apply-at-once writes, their side effects and their order (SC-2, D-28).
- [ ] `shell/SettingsStackTest.kt`: the page stack's saver, Back, and re-tapping the tab (SC-2, D-29).

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Every page, state, menu and confirm looks like its PNG, dark and light | SC-1, D-05 | Pixels are judged against pictures | Run a `-read-only` instance of `Medium_Phone_API_35` on its own port (D-33), sized so the area inside the system bars is 384 dp wide at 2x. Capture into `.context/settings-check/` and compare with `.context/settings-design/FSB for Android settings/screens/{dark,light}/` |
| The trace moves while bound, is grey while reconnecting and red once disconnected, and stands still with animations off | SC-3, D-16, D-11 | Motion and live state | The same emulator, with a planted binding and the animator duration scale set to 0 for the still check |
| The round trip against a real computer, over Wi-Fi and USB | SC-3, D-15 | Needs the owner's computer and hub | Logged in `android/DEVICE-GAP.md` for the owner's phone |
| Choosing a language applies at once and keeps the open page | SC-2, D-19, D-29 | Activity recreation | Emulator |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 120s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
