---
phase: 03-nearby-phone
plan: 08
subsystem: android-perception
tags: [android, screenshot, jpeg, recorder]

requires:
  - phase: 03-nearby-phone
    provides: PasswordMask, DataMark, and SafetySupervisor
provides:
  - Masked reads and a DOM projector with a 2000-element default cap
  - JPEG screenshot acceptance in the hub store
  - Session close without message bodies
affects: [03-nearby-phone, installer]

tech-stack:
  added: []
  patterns: [decide before takeScreenshot, image/jpeg stored at mode 0600 for 7 days]

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotPolicy.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/record/SessionRecorder.kt
    - vendor/fsb/mcp/test/screenshot-jpeg.test.ts
  modified:
    - vendor/fsb/mcp/src/tools/screenshots.ts
    - vendor/fsb/mcp/src/screenshot-store.ts

key-decisions:
  - "The hub accepts image/jpeg and image/png. JPEG bytes start with FF D8 FF."
  - "mcp:task-status closes the recorder. get_task_status stays TOOL_ABSENT."

patterns-established:
  - "A pending gate leaves the capture sink at 0"
  - "Visual session frames return TOOL_REMOVED"

requirements-completed: [TS-SCREENSHOT, TS-RECORDER, TS-NORETAIN, TS-PASSWORD-MASK, TS-DATAMARK, TOOL-D19, TOOL-D20, TOOL-D21, TOOL-D23, TOOL-D24, TOOL-D25, TOOL-D33, TOOL-D34, TOOL-A14, TOOL-A15, TOOL-H01, TOOL-H02, TOOL-H03, TOOL-H04, TOOL-H05, TOOL-H06, TOOL-H07, TOOL-H08, TOOL-H09, TOOL-H10]

duration: 8 min
completed: 2026-12-02
---

# Phase 3 Plan 08: Perception and recorder Summary

**Reads stay masked and datamarked, a pending confirmation takes no screenshot, and the hub stores JPEG bytes under the existing 0600 and 7-day policy**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-02T05:12:00Z
- **Completed:** 2026-12-02T05:18:00Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- Password and OTP fixtures are absent from the snapshot, DOM JSON, and get_text
- Screenshot predicates are unit-tested. A pending gate and a no-go package do not capture
- complete_task, partial_task, and fail_task close the recorder. get_task_status stays absent
- The hub accepts image/jpeg without rejecting a PNG from the Chrome path

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing perception and recorder tests** - `bbdcd8a` (test)
2. **Task 2 and Task 3: Reads, JPEG store, and recorder close** - `7ce8ea4` (feat)

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/act/Perception.kt` - Read, capture, and close routing
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotPolicy.kt` - Capture predicates and 720 px width
- `android/app/src/main/java/com/fullselfbrowsing/phone/record/SessionRecorder.kt` - Close without message bodies
- `vendor/fsb/mcp/src/screenshot-store.ts` - JPEG signature beside the PNG signature
- `vendor/fsb/mcp/src/tools/screenshots.ts` - Accepts image/jpeg

## Decisions Made

- An interval error retries once. A secure window and a no-go package do not call capture.
- Visual session frames return TOOL_REMOVED and do not start a session.

## Deviations from Plan

None - plan executed as written, with the perception types and the JPEG store landing in one implementation commit after the red test.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 03-09. The phone can pair, project, and refuse. The installer still has to print the terminal QR.

## Self-Check: PASSED

- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotPolicy.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/record/SessionRecorder.kt
- FOUND: vendor/fsb/mcp/test/screenshot-jpeg.test.ts
- FOUND: bbdcd8a
- FOUND: 7ce8ea4

---
*Phase: 03-nearby-phone*
*Completed: 2026-12-02*
