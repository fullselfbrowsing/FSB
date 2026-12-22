---
phase: 13
slug: settings
status: planned
nyquist_compliant: true
wave_0_complete: false
created: 2026-12-22
---

# Phase 13 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. The decision-to-test map is in `13-RESEARCH.md`, "Validation Architecture". The per-task rows below are filled from the 16 plans (2026-12-22).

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
| 13-01-T1 | 13-01 | 1 | D-31, D-30; SC-5 | T-13-01..03 | Every word from strings.xml in 14 languages, same placeholders, Hebrew isolates | unit | `./gradlew :app:testDebugUnitTest --tests '*.LanguagesTest' --tests '*.SettingsCopyTest'` | existing | pending |
| 13-01-T2 | 13-01 | 1 | D-31 | T-13-01..03 | The 26 keys sit in one block beside the settings_ keys (merge stays small) | unit | `./gradlew :app:testDebugUnitTest --tests '*.SettingsWordsTest' --tests '*.LanguagesTest'` | created by task | pending |
| 13-02-T1 | 13-02 | 1 | D-15; SC-3 | T-13-04..08d | One timed ping in flight, marked before the send and cleared if the send fails; the first pong after it is published, even past the 2 s interval; one unanswered after PING_MS is cleared; an unasked pong is ignored; fast pings only on the authed socket; the rate after each handshake is the current one; no client lock in pingEvery, the tick or the restart; pings never metered. Tests drive ticks through the autoPing = false seam; the two scheduler tests keep the real one | unit + grep | greps (pingEvery not `@Synchronized`; no `synchronized(this` in pingEvery, tick or restartPing; `inFlight = true` before `.send(` in tick; no `outstanding`; no `autoPing` in the service), then `./gradlew :app:testDebugUnitTest --tests '*.BridgeClientTest' --tests '*.UsageMeterTest' --tests '*.FailureClassifierTest'` (bridge.*), 13 new cases | existing, new cases | pending |
| 13-02-T2 | 13-02 | 1 | D-15; SC-3 | T-13-04..08d | Round trip published, reset on drop; the fast interval held by a counted, idempotent watch | unit | `./gradlew :app:testDebugUnitTest --tests '*.RoundTripStateTest' --tests '*.HandsetStateTest' --tests '*.BridgeClientTest'`, compileDebugKotlin | created by task | pending |
| 13-03-T1 | 13-03 | 1 | D-08, D-40, D-32 | T-13-09..11 | Each ic_st_ credits CC BY 4.0; no copy of an ic_ob_ path; PROVENANCE names each | unit + resources | `./gradlew :app:testDebugUnitTest --tests '*.OnboardingParityTest' --tests '*.LicencesTest'`, mergeDebugResources | existing | pending |
| 13-03-T2 | 13-03 | 1 | D-05, D-06, D-35, D-11, D-36; SC-1 | T-13-09..11 | Palette and motion values found verbatim in the design's HTML | unit | `./gradlew :app:testDebugUnitTest --tests '*.SettingsParityTest' --tests '*.OnboardingParityTest'` | created by task | pending |
| 13-04-T1 | 13-04 | 1 | D-28; SC-2 | T-13-12..15 | A write reads fresh, saves under a lock, off main, NonCancellable; followers in today's order | unit | `./gradlew :app:testDebugUnitTest --tests '*.SettingsWritesTest' --tests '*.TelemetryGateTest' --tests '*.PhoneSettingsTest'` | created by task | pending |
| 13-04-T2 | 13-04 | 1 | D-29; SC-2 | T-13-12..15 | A restored stack drops unknown keys and keeps Home | unit | `./gradlew :app:testDebugUnitTest --tests '*.SettingsStackTest'` | created by task | pending |
| 13-05-T1 | 13-05 | 2 | D-07, D-09, D-11, D-12, D-30, D-38 | T-13-16..19 | FsbSwitch, rows and scaffold with no Material look; Header unchanged | unit + compile | compileDebugKotlin, `./gradlew :app:testDebugUnitTest --tests '*.PhoneDesignTest' --tests '*.ShellScreenTest'` | existing | pending |
| 13-05-T2 | 13-05 | 2 | D-10, D-35, D-36, D-30 | T-13-16..19 | Menus anchored and dismissable; confirms over the panel take Back first | unit | `./gradlew :app:testDebugUnitTest --tests '*.SettingsPartsTest' --tests '*.PhoneDesignTest'` | created by task | pending |
| 13-06-T1 | 13-06 | 2 | D-16; SC-3 | T-13-20..21 | The trace model matches the design's dot tables in all three states | unit | `./gradlew :app:testDebugUnitTest --tests '*.ConnectionTraceTest'` | created by task | pending |
| 13-06-T2 | 13-06 | 2 | D-16, D-11; SC-3 | T-13-20..21 | Frame clock only while composed; still when calm | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.ConnectionTraceTest'`, compileDebugKotlin | created in 13-06-T1 | pending |
| 13-07-T1 | 13-07 | 3 | D-13, D-15, D-38, D-30 | T-13-22..25 | Card state as the header's; fast ping held only while started (LifecycleStartEffect, not D-15's DisposableEffect, so a stopped activity lets go) | unit | `./gradlew :app:testDebugUnitTest --tests '*.ConnectionCardTest'` | created by task | pending |
| 13-07-T2 | 13-07 | 3 | D-13, D-30 | T-13-22..25 | One button for the card, the action button its sibling | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.ConnectionCardTest' --tests '*.ConnectionTraceTest'`, compileDebugKotlin | created in 13-07-T1 | pending |
| 13-08-T1 | 13-08 | 4 | D-17, D-10, D-28 | T-13-26..29 | Unpair only from its confirm; no secret read | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.SettingsPagesTest'`, compileDebugKotlin | created by task | pending |
| 13-08-T2 | 13-08 | 4 | D-18, D-19 | T-13-26..29 | Language read again after each choice; names in their own locale | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.SettingsPagesTest' --tests '*.LanguagesTest'`, compileDebugKotlin | created in 13-08-T1 | pending |
| 13-09-T1 | 13-09 | 3 | D-20, D-22, D-02, D-03 | T-13-30..33 | Delete all only from its confirm, off main, NonCancellable | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.AgentPagesTest' --tests '*.SettingsCopyTest'`, compileDebugKotlin | created by task | pending |
| 13-09-T2 | 13-09 | 3 | D-21 | T-13-30..33 | The meter installs and Price as saves off main | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.AgentPagesTest' --tests '*.UsageMeterTest'`, compileDebugKotlin | created in 13-09-T1 | pending |
| 13-10-T1 | 13-10 | 3 | D-23, D-39, D-02, D-38 | T-13-34..38 | Install ID only read, never created; Reset and Clear behind confirms | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.PrivacyPagesTest'`, compileDebugKotlin | created by task | pending |
| 13-10-T2 | 13-10 | 3 | D-24, D-26, D-37, D-03 | T-13-34..38 | Export off main; debug off deletes the log | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.PrivacyPagesTest' --tests '*.SettingsCopyTest'`, compileDebugKotlin | created in 13-10-T1 | pending |
| 13-11-T1 | 13-11 | 4 | D-25, D-26 | T-13-39..42 | Each HelpLinks URL opens from one place | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.HelpPageTest' --tests '*.SettingsCopyTest'`, compileDebugKotlin | created by task | pending |
| 13-11-T2 | 13-11 | 4 | D-27, D-34, D-40 | T-13-39..42 | Licence texts read on IO, never an empty page | unit + compile | `./gradlew :app:testDebugUnitTest --tests '*.LicencesTest' --tests '*.OnboardingParityTest'`, compileDebugKotlin | existing | pending |
| 13-12-T1 | 13-12 | 5 | D-14, D-28, D-29, D-15, D-12, D-13, D-01; SC-2 | T-13-43..48 | The host reads only dial and device id, on IO; the stack is saveable; no draft | unit + build | compileDebugUnitTestKotlin, assembleDebug, `./gradlew :app:testDebugUnitTest --tests '*.SettingsHostTest' --tests '*.SettingsStackTest' --tests '*.PhoneDesignTest' --tests '*.NotificationAskTest' --tests '*.TelemetryGateTest'` | created by task | pending |
| 13-12-T2 | 13-12 | 5 | D-28, D-30, D-31, D-09, D-10 | T-13-43..48 | No secret, unlock, Material piece, literal word or emoji in any Settings file | unit | `./gradlew :app:testDebugUnitTest --tests '*.SettingsCopyTest' --tests '*.SettingsSourceTest' --tests '*.SettingsWordsTest'` | created by task | pending |
| 13-12-T3 | 13-12 | 5 | D-29, D-01; SC-2 | T-13-43..48 | Every pin of the old tab moved to the new files | full suite | `./gradlew :app:testDebugUnitTest :app:assembleDebug`, check-forbidden, check-repo-boundary | existing | pending |
| 13-13-T1 | 13-13 | 6 | D-28, D-01 | T-13-49..50 | The approval sheet keeps the pill's edge after the picker file goes; no test reads a deleted file | unit + build | file-gone checks, compileDebugUnitTestKotlin, assembleDebug, `./gradlew :app:testDebugUnitTest --tests '*.LicencesTest' --tests '*.HelpPageTest' --tests '*.SettingsSourceTest' --tests '*.SettingsCopyTest' --tests '*.ShellScreenTest'` | existing | pending |
| 13-13-T2 | 13-13 | 6 | D-28, D-37, D-31 | T-13-50 | A member is deleted only when nothing reads it; ACCESSIBILITY and LOADING_PRICE_AS go, their shared keys stay for ConsentCopy and OpenSourceLicences | unit + build | member grep gate, compileDebugUnitTestKotlin, assembleDebug, `./gradlew :app:testDebugUnitTest --tests '*.SettingsCopyTest' --tests '*.LicencesTest' --tests '*.SettingsSourceTest' --tests '*.ShellScreenTest' --tests '*.HelpPageTest'` | existing | pending |
| 13-13-T3 | 13-13 | 6 | D-31; SC-5 | T-13-50 | A key is deleted only when nothing reads it; same key set in 14 folders; common_accessibility and settings_loading_price_as kept | full suite | compileDebugUnitTestKotlin, `./gradlew :app:testDebugUnitTest :app:assembleDebug`, check-forbidden, check-repo-boundary | existing | pending |
| 13-14-T1 | 13-14 | 7 | D-33, D-05, D-10, D-35, D-36; SC-1 | T-13-52..56 | Only its own -read-only emulator serial; never the owner's hub or S24; network off; throwaway port never 7225; restore if it stops early | manual (emulator) + full suite | full suite and assembleDebug, then 25+ dark captures with montages and `dark/` rmse lines, restore.txt, run.txt with FAKE_PORT not 7225, in bilbao .context/settings-check, or not-run.txt | created by task (scratch) | pending |
| 13-14-T2 | 13-14 | 7 | D-33, D-05, D-15, D-16, D-11, D-19, D-29; SC-1, SC-3 | T-13-52..56 | Same safety rules re-checked first; emulator put back and gone; throwaway terminal stopped | manual (emulator) + full suite | full suite and assembleDebug, then 25+ light captures with montages and `light/` rmse lines, pings.log, FAKE_PORT closed, serial gone from adb devices | created by task (scratch) | pending |
| 13-15-T1 | 13-15 | 8 | D-32, D-08, D-33 | T-13-57..59 | Records say emulator only, with a made-up binding; every icon credited | docs + unit | DEVICE-GAP heading grep, ic_st_ names in PROVENANCE, `./gradlew :app:testDebugUnitTest --tests '*.SettingsParityTest'` | existing | pending |
| 13-15-T2 | 13-15 | 8 | D-32, D-04, D-01 | T-13-57..59 | Only Phase 13's own rows and lines change | docs | STATE and ROADMAP greps (two 15/16 rows, 13-16 open) | existing | pending |
| 13-16-T1 | 13-16 | 9 | D-01 | T-13-60..63 | Read-only checks of the bilbao tree; owner approves the merge | checkpoint | 12-10-SUMMARY on Phase 12's branch, bilbao clean and at its branch head, WT clean | n/a | pending |
| 13-16-T2 | 13-16 | 9 | D-01; Phase 12 D-02 | T-13-60..63 | Unpair lands on Overview and resets Settings; Guided setup and Pair open the onboarding | build | no unmerged files, MERGE_HEAD set, compileDebugUnitTestKotlin, assembleDebug | existing | pending |
| 13-16-T3 | 13-16 | 9 | D-01; SC-1..5 | T-13-60..63 | Merge commit only on the Settings branch; nothing merged back | full suite | merge commit with two parents, full suite, assembleDebug, both node checks, bilbao branch unchanged | existing | pending |

Every command runs as `cd android && ...` after the worktree check `test "$(git rev-parse --show-toplevel)" = /Users/lakshmanturlapati/conductor/workspaces/fsb-for-android/bilbao/.context/tmp/wt-settings`. `*.Name` stands for the test class's full name under `com.fullselfbrowsing.phone`. The plans hold the exact commands.

*Status: pending, green, red or flaky*

---

## Wave 0 Requirements

No separate Wave 0 plan: each new test file is created by the first task that runs it, beside the code (no TDD gate).
- [ ] `shell/SettingsWordsTest.kt` (13-01-T2): the new keys' block and their words (SC-5, D-31).
- [ ] `bridge/BridgeClientTest.kt` new cases (13-02-T1) and `shell/RoundTripStateTest.kt` (13-02-T2): the round trip with a new `PingSockets` fake beside the existing ones (SC-3, D-15).
- [ ] `shell/SettingsParityTest.kt` (13-03-T2): the `ic_st_*` icons, the palette and motion against `design/fsb/settings/html`; no copy of an `ic_ob_` path (SC-1, D-05, D-06, D-08, D-40).
- [ ] `shell/SettingsWritesTest.kt` and `shell/SettingsStackTest.kt` (13-04): apply-at-once writes and the page stack (SC-2, D-28, D-29).
- [ ] `shell/SettingsPartsTest.kt` (13-05-T2), `shell/ConnectionTraceTest.kt` (13-06-T1), `shell/ConnectionCardTest.kt` (13-07-T1).
- [ ] `shell/SettingsPagesTest.kt` (13-08), `shell/AgentPagesTest.kt` (13-09), `shell/PrivacyPagesTest.kt` (13-10), `shell/HelpPageTest.kt` (13-11).
- [ ] `shell/SettingsHostTest.kt` and `shell/SettingsSourceTest.kt` (13-12).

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

- [x] All tasks have `<automated>` verify or Wave 0 dependencies (the 13-16 checkpoint runs its precondition checks)
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references (none is MISSING: each new test is made by the task that runs it)
- [x] No watch-mode flags
- [x] Feedback latency < 120s for the per-task commands; the full-suite tasks (13-12-T3, 13-13-T3, 13-14, 13-16-T3) take the suite's own time
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** planned 2026-12-22; statuses are set during execution and by the verifier.
