---
phase: 1
slug: device-test
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-12-28
---

# Phase 1 - Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> The full detail, with measured durations, is in `01-RESEARCH.md` under "Validation Architecture".

This phase has two kinds of check, and they must never be confused. Automated checks on the Mac (M1 to M9) prove the spike is sound. Numbered checks on the owner's iPhone (P0 to P18) are the only things that answer a requirement. No M check closes a P row.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `node:test` with `node:assert/strict`, plus `xcodebuild` builds and one simulator run |
| **Config file** | none |
| **Quick run command** | `node ios/spike/check.mjs && node --test ios/spike/test/*.test.mjs` (from the repository root) |
| **Full suite command** | the quick run, then M3 to M9 |
| **Estimated runtime** | quick run about 1 s; full suite about 2 to 3 minutes with a simulator boot, more when the Mac is loaded |

Nothing is added to the root `npm test` chain in this phase, so `REFINEMENT_ROOT_TEST_COMMANDS` is not touched. This Mac has Node 24 only; the scripts keep to Node 20's API surface by rule, and the first real Node 20 run is Phase 3's CI job.

---

## Sampling Rate

- **After every task commit:** the quick run (M1, M2). Add M3 if the project file or the scheme changed, and M4 if a Swift or Objective-C file changed.
- **After every plan:** M1 to M6, then M7. Add M8 if the start path, the build settings or the runner's entry changed. M9 whenever the results file or the renderer changed.
- **Before verification of the Mac half:** M1 to M9 green in one pass; `MEASUREMENTS.md` shows seventeen "Not checked" rows; `ios/DEVICE-GAP.md` lists P0 to P18 as open; `git status` shows no change outside `ios/`.
- **Before verification of the phone half:** every P row has a result line with all evidence fields or reads "Not checked" with a reason; M9 is green on the final results file; P18 is written by the owner.
- **Max feedback latency:** about 30 s for a build check, about 60 s for the simulator run.

---

## Automated checks on the Mac

| # | What it proves | Command |
|---|----------------|---------|
| M1 | Nothing under `ios/` outside `spike/` names the spike | `node ios/spike/check.mjs` |
| M2 | Harness, renderer and import check behave | `node --test ios/spike/test/*.test.mjs` |
| M3 | The project file is well formed, has two targets and a shared scheme, and carries no team id | `plutil -lint`, `xcodebuild -list`, and a search that fails on `DEVELOPMENT_TEAM` |
| M4 | It builds for the simulator in Swift 6 mode | `xcodebuild build-for-testing ... -destination 'generic/platform=iOS Simulator'` |
| M5 | It builds for a device with signing off | the same with `-destination 'generic/platform=iOS'` and `CODE_SIGNING_ALLOWED=NO` |
| M6 | The products have the expected shape | `plutil -p` on the two `Info.plist` files |
| M7 | Every command runs on the simulator and returns a value or a named "not possible on the simulator" | `xcodebuild test-without-building` against the harness, then a Node assertion over the results file |
| M8 | The runner starts with no Xcode attached and reports a bare start | `xcrun simctl launch` with the framework paths, then a Node assertion |
| M9 | `MEASUREMENTS.md` is what the renderer produces and nothing else | `node ios/spike/harness/render.mjs --check` |

M7 and M8 boot a simulator. Only the simulator the check booted is shut down, and the two apps are uninstalled afterwards.

---

## Per-Task Verification Map

The planner fills this table when the plans exist. Each task maps to the M checks that cover it; a task with no automated check must say why.

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| to be filled from the plans | | | | | | | | | pending |

*Status values: pending, green, red, flaky.*

---

## Wave 0 Requirements

Nothing exists yet under `ios/spike/`. Before any measuring code:

- [ ] `ios/spike/check.mjs` and `ios/spike/test/check.test.mjs` (plants an import): RD-SPIKE
- [ ] `ios/spike/harness/cert.mjs`, `wss.mjs` and `ios/spike/test/wss.test.mjs` (handshake, frames, ping, a 1013 close): DT-S13
- [ ] `ios/spike/harness/render.mjs` and `ios/spike/test/render.test.mjs` (seventeen "Not checked" rows; simulator rows never count; `--check`): RD-SPIKE
- [ ] `ios/spike/harness/run.mjs` and `ios/spike/test/results.test.mjs` (evidence fields on every line; median and 90th percentile)
- [ ] `ios/spike/FSBSpike.xcodeproj` with its shared scheme and the two source folders, so M3 to M6 can run from the first plan
- [ ] `ios/DEVICE-GAP.md` with an id column and a status column
- [ ] Framework install: none

---

## Manual-Only Verifications

Only the owner's iPhone can pass these. Until taken, each reads "Not checked" in `MEASUREMENTS.md` and has an open line in `ios/DEVICE-GAP.md`.

| # | Requirement | Why manual | The check |
|---|-------------|------------|-----------|
| P0 | RD-SPIKE | Needs a signed build on a phone | The spike installs, and its results file comes back with `devicectl` |
| P1 | DT-S01 | A start from an icon cannot be rehearsed | Five starts recorded separately; the pairing-code route |
| P2 | DT-S02 | Survival is a property of the phone | Alive through cable removal, switches, lock, Low Power Mode and eight hours; storage before and after |
| P3 | DT-S03 | A person sees the banner and holds the buttons | Banner; hand use under it; session closed and reopened ten times; both volume buttons |
| P4 | DT-S04 | Simulator timings say nothing about a phone | Read time and projected size on ten apps, public and private |
| P5 | DT-S05 | Same | Web content in the tree: Safari and an in-app web view |
| P6 | DT-S06 | Same | The same key for the same row after scroll-and-return |
| P7 | DT-S07 | Same; a stop rule | 20 of 20 for each gesture and button; a path of several points; the other keys |
| P8 | DT-S08 | The fault is reported only on physical phones; a stop rule | Four fields by four scripts by each method, at two times after a restart; the marker search |
| P9 | DT-S09 | Simulator timings say nothing about a phone | Screenshot cost against a full read |
| P10 | DT-S10 | The simulator has no lock state | What is readable when locked; wake; the lock signal |
| P11 | DT-S11 | A person's reaction time is the measurement | The notification flow; the owner's four timings |
| P12 | DT-S12 | The simulator's runner has no entitlements | A file and a key shared both ways; again after a re-sign; loopback if sharing fails |
| P13 | DT-S13 | The simulator never shows the Local Network alert | The alert; the socket held for hours |
| P14 | DT-S14 | The simulator has no battery | Battery per hour idle and under the loop; heat |
| P15 | DT-S15 | A restart of a real phone | Steps and time back after a restart; "Pair with app" |
| P16 | DT-S16 | Reported to differ on physical iOS 27; a stop rule | The right front app in 50 of 50 switches; probe cost |
| P17 | DT-S17 | System surfaces differ on a phone | Alerts, prompts, share sheet, Control Center, Notification Center, keyboard |
| P18 | DT-GO | The owner's decision | A written go or no-go against the stop rules |

---

## Validation Sign-Off

- [ ] All tasks have an automated verify or a Wave 0 dependency
- [ ] Sampling continuity: no three consecutive tasks without an automated verify
- [ ] Wave 0 covers every missing reference
- [ ] No watch-mode flags
- [ ] Feedback latency under 60 s for the quick run
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
