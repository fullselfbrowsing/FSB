---
phase: 13-settings
plan: 15
subsystem: records
tags: [docs, device-gap, provenance, roadmap, state, settings]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "13-14's emulator check: what was captured, fixed, measured and logged, and the list of what only a real phone can check"
provides:
  - "android/DEVICE-GAP.md, \"## Phase 13: Settings\": where the check ran, what the emulator showed, what was logged rather than captured, and 16 checks by hand on a phone, the round trip over Wi-Fi and over the cable first"
  - "design/fsb/PROVENANCE.md's Settings section: the icons reused from the app (ic_help, ic_scale, ic_external, ic_version) beside ic_ob_bell and ic_ob_check, and where the design's PNGs and source/ are kept outside git"
  - "ROADMAP: 13-15 ticked, both Phase 13 progress rows at 15/16"
  - "STATE: the Phase 13 outcome line, and two Blockers/Concerns paragraphs: the phone checks in DEVICE-GAP, and the merge (13-16), the deep code review (D-04) and the verifier still to run"
affects: [13-16]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Phase records kept to the phase's own section, rows and lines, so the merge with a parallel phase resolves by keeping both"

key-files:
  created:
    - .planning/phases/13-settings/13-15-SUMMARY.md
  modified:
    - android/DEVICE-GAP.md
    - design/fsb/PROVENANCE.md
    - .planning/ROADMAP.md
    - .planning/STATE.md

key-decisions:
  - "DEVICE-GAP's cable check names the reverse install --phone sets up today, adb reverse tcp:7225 tcp:7228 (the phone's 7225 to the computer's cable listener), not the plan's tcp:7225 tcp:7225, which is the older form hub-port-notice.ts warns about"
  - "The phone list carries the plan's 13 checks and 13-14's three extra ones (Price as loading, a real device id in This phone, the fallback fonts), with the S24 kept last and only when the owner says so"

patterns-established: []

requirements-completed: []

# Metrics
duration: 5min
completed: 2026-12-22
---

# Phase 13 Plan 15: Phase 13's records before the merge Summary

**DEVICE-GAP now has a Phase 13 section: the emulator-only check with its made-up cable binding, what it showed and logged, and 16 checks by hand on a phone, starting with the round trip over Wi-Fi and over the cable. PROVENANCE names every Settings icon and where it came from, and ROADMAP and STATE show 15 of 16 plans done, with the merge, the review and the verifier still to run.**

## Performance

- **Duration:** about 5 min
- **Started:** 2026-12-23T00:27Z (about)
- **Completed:** 2026-12-23T00:31Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments

- `android/DEVICE-GAP.md` ends with `## Phase 13: Settings`, in the Phase 11 section's shape:
  - an opening paragraph: the Android 15 emulator only (`Medium_Phone_API_35`, `-read-only`, port 5590, 384 dp, light and dark), a made-up cable binding, a throwaway terminal on 127.0.0.1:7391, and nothing of the owner's touched;
  - "Checked on the emulator": the pictures, the one fix, the measured pings (about 2 s on the Settings home and Nearby terminal, 25 s elsewhere and in the background), the trace's three colours and its stillness with Remove animations, the language relaunch, the menus and confirms;
  - what was logged rather than captured or fixed, among them 02/12 Price as loading and 01/11 Blocked services;
  - 16 numbered checks by hand on a phone, Wi-Fi first and the cable second;
  - one line saying D-04's review and its fixes follow, in `13-REVIEW.md`.
- `design/fsb/PROVENANCE.md`: the Settings section already had the zip's hash and all 11 `ic_st_` icons with their source and licence. Two things were missing and were added: the icons Settings reuses without copying (`ic_help`, `ic_scale`, `ic_external`, `ic_version`), and where the PNGs and `source/` are kept outside git.
- `.planning/ROADMAP.md`: 13-15 ticked, 13-16 open, both Phase 13 rows at `15/16 | In Progress | -`. No other phase's row or block changed.
- `.planning/STATE.md`: a "Phase 13 outcome (2026-12-22)" line under Roadmap Evolution, and two paragraphs at the end of Blockers/Concerns. No existing line changed (the diff removes 0 lines).

## Task Commits

1. **Task 1: The Phase 13 section in DEVICE-GAP, and PROVENANCE checked**: `64d557e` (docs)
2. **Task 2: ROADMAP and STATE**: `c3318af` (docs)

**Plan metadata:** see the docs commit for this SUMMARY.

## Files Created/Modified

- `android/DEVICE-GAP.md`: the new last section, `## Phase 13: Settings`.
- `design/fsb/PROVENANCE.md`: two sentences added to `## Settings design`.
- `.planning/ROADMAP.md`: the 13-15 tick and the two progress rows.
- `.planning/STATE.md`: the outcome line and the two Blockers/Concerns paragraphs.

## Decisions Made

- The cable check uses `adb reverse tcp:7225 tcp:7228`, as the current server's `install --phone` sets it up (see Deviations).
- The phone list carries the plan's 13 checks and 13-14's three extra ones, so nothing 13-14 handed over is dropped. The S24 stays last, and only when the owner says so.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The cable reverse named in the plan is the old one**
- **Found during:** Task 1
- **Issue:** The plan's item 2 says `adb reverse tcp:7225 tcp:7225`. The vendored server's `install --phone` and `pair --phone --usb` set up `adb reverse tcp:7225 tcp:7228`, to the hub's cable listener (`vendor/fsb/mcp/src/index.ts` lines 139 and 149, `phone/install-phone.ts` line 47). `phone/hub-port-notice.ts` describes `tcp:7225 tcp:7225` as the mapping an earlier build left behind. Copying the plan's form would send the person checking to the wrong port.
- **Fix:** Item 2 names `adb reverse tcp:7225 tcp:7228` as what `install --phone` sets up. The address line the phone shows is still "127.0.0.1:7225 · USB cable", because the phone dials its own 7225.
- **Files modified:** `android/DEVICE-GAP.md`
- **Commit:** `64d557e`

**2. [Rule 2 - Missing] 13-14's three extra phone checks**
- **Found during:** Task 1
- **Issue:** The plan's list of 13 has no item for the Price as loading skeleton, a real device id in "This phone", or the Arabic and CJK fallback fonts. 13-14's SUMMARY hands all three to this section.
- **Fix:** They are items 13 to 15. The S24 is item 16, still last. The list is 16 items long, above the 12 the acceptance asks for.
- **Files modified:** `android/DEVICE-GAP.md`
- **Commit:** `64d557e`

---

**Total deviations:** 2 auto-fixed (1 bug, 1 missing item). **Impact:** records only. No code changed.

## Issues Encountered

- After the tasks, `state.update-progress` wrote 85 to the frontmatter's `percent` while the body read 94%, and `last_activity` lost its text. Both were set back by hand to the pattern 13-14 left: 94, which is 73 of 78, and "Plan 13-15 complete (...)".
- `roadmap.update-plan-progress 13` rewrote one Phase 13 row as `| In Progress|  |`. That broke the plan's exact form, so the file was put back to the committed version, which already had both rows right.

## Verification

- Task 1's verify passed:
  - `## Phase 13: Settings` is present once, and it is the last `## ` heading (line 758);
  - every `ic_st_*` drawable is named in PROVENANCE.md, and the zip's hash is there;
  - `SettingsParityTest` passed under JDK 17, 7 tests with 0 failures.
- Task 1's acceptance: 16 numbered items, the first naming Wi-Fi and the second the cable. The emoji scan of the new section and of PROVENANCE.md exits 0.
- Task 2's verify passed: the outcome line and `DEVICE-GAP.md` are in STATE, both rows read `15/16 | In Progress`, and 13-16 is open. `git diff` of STATE removed no line.

## Threat Model

- T-13-57 (Repudiation, what was checked where): DEVICE-GAP says emulator only, with a made-up binding and a throwaway terminal, and lists every phone check. STATE's Blockers/Concerns points at the section.
- T-13-58 (Repudiation, icon licensing): every `ic_st_*` is named with its source and CC BY 4.0, and the reused icons are named with theirs. Checked by the verify loop and SettingsParityTest.
- T-13-59 (Tampering, Phase 12's records): only Phase 13's own section, rows and lines changed. Phase 12's rows, blocks and STATE lines are as they were.

## Next Phase Readiness

- 13-16 can merge Phase 12's branch once Phase 12 is complete. In these four files Phase 13's edits are a new last section in DEVICE-GAP, its own Settings section in PROVENANCE, its own ROADMAP rows and ticks, and new STATE lines. The merge keeps both sides.
- D-04's deep code review and the verifier run after the phase's plans, and their fixes can be added to the same DEVICE-GAP section and STATE paragraphs.

## Self-Check: PASSED

- FOUND: `android/DEVICE-GAP.md` (`## Phase 13: Settings`)
- FOUND: `design/fsb/PROVENANCE.md` (all 11 `ic_st_` names, the zip hash)
- FOUND: `.planning/ROADMAP.md` (two `15/16` rows, 13-16 open)
- FOUND: `.planning/STATE.md` ("Phase 13 outcome (2026-12-22)")
- FOUND: commit `64d557e`
- FOUND: commit `c3318af`
