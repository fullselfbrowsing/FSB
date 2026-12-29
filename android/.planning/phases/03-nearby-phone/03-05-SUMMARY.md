---
phase: 03-nearby-phone
plan: 05
subsystem: android-projector
tags: [android, accessibility, snapshot, refs]

requires:
  - phase: 03-nearby-phone
    provides: PasswordMask, DataMark, and the accessibility service
provides:
  - FSB markdown grammar from a fixture tree, masked before each line
  - Ref table that ignores bounds and returns refStale on a miss
  - Live getWindows mapper that recycles platform nodes
affects: [03-nearby-phone, executor]

tech-stack:
  added: []
  patterns: [maskBeforeAppend before append, uniqueId wins the ref key, getWindows is the installed window source]

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/project/WindowMapper.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt

key-decisions:
  - "Primary ref key is window, resource id, class, and normalized text. Bounds are not in the key."
  - "The snapshot field is wrapped with the real untrusted-content delimiters."

patterns-established:
  - "Own package and overlay windows are dropped on every project call"
  - "The service calls getWindows and recycles windows. The unit-test spy is not installed."

requirements-completed: [TS-GRAMMAR, TS-DISPATCH-FIELDS, TS-REFS, TS-PASSWORD-MASK, TS-DATAMARK, TOOL-D18]

duration: 10 min
completed: 2026-12-02
---

# Phase 3 Plan 05: Snapshot projector Summary

**get_page_snapshot returns FSB's region grammar, masks `s3cret-views` and OTP `482913` before the line is written, and keeps the same eN when bounds move**

## Performance

- **Duration:** 10 min
- **Started:** 2026-12-02T04:50:00Z
- **Completed:** 2026-12-02T04:55:00Z
- **Tasks:** 3
- **Files modified:** 10

## Accomplishments

- Views fixture projects an app header, the region headings in order, one Keyboard section, and backtick eN refs
- Password and OTP values are absent. A password mark remains. The log sink does not contain the fixtures
- A missing ref returns refStale and does not call the sink
- The service reads windows with getWindows and recycles them

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing grammar and ref tests** - `beb3dff` (test)
2. **Task 2 and Task 3: Projector, ref table, and live window wiring** - `602d514` (feat)

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt` - Grammar, mask, and datamark
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt` - Session refs and refStale
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/WindowMapper.kt` - Platform window copy and recycle
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` - Installed getWindows path

## Decisions Made

- Empty region buckets say `(none)`. Keyboard is one summary line, not key nodes.
- url is `app://package/activity`. tabId is the window id.

## Deviations from Plan

None - plan executed as written, with the projector and the live mapper landing in one implementation commit after the red test.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 03-06. A ref miss can already return refStale before any gesture sink exists.

## Self-Check: PASSED

- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/project/WindowMapper.kt
- FOUND: beb3dff
- FOUND: 602d514

---
*Phase: 03-nearby-phone*
*Completed: 2026-12-02*
