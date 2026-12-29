---
phase: 03-nearby-phone
plan: 03
subsystem: android-safety
tags: [android, safety, confirmation-gate, password-mask, datamark]

requires:
  - phase: 03-nearby-phone
    provides: FsbTokens and the accessibility service
provides:
  - SafetySupervisor.decide as the only Allow path, with no confirmed argument
  - Password, OTP, no-go, pause, injection, and hidden-tool refusals
  - In-process confirmation activity that the executor cannot tap through a tool
affects: [03-nearby-phone, bridge, projector, executor]

tech-stack:
  added: []
  patterns: [decide before any sink, confirmation_pending while a gate is open, maskBeforeAppend before a line is written]

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConfirmationActivity.kt
  modified:
    - android/app/src/main/AndroidManifest.xml
    - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt

key-decisions:
  - "A model-set confirmed field is ignored. The gate resolves only from ConfirmationActivity."
  - "OTP text is masked by maskBeforeAppend and a fill returns otp_refused with no gesture."

patterns-established:
  - "Refuse codes are confirmation_pending, no_go, tool_absent, otp_refused, and self_disabled"
  - "DataMark uses the real <<untrusted-content>> characters, not HTML entities"

requirements-completed: [TS-NOGO, TS-SELF-DISABLE, TS-PAUSE, TS-GATES, TS-OTP, TS-PASSWORD-MASK, TS-DATAMARK, TS-NORETAIN, RD-DESIGN, TOOL-H01, TOOL-H02, TOOL-H03, TOOL-H04, TOOL-H05, TOOL-H06, TOOL-H07, TOOL-H08, TOOL-H09, TOOL-H10]

duration: 12 min
completed: 2026-12-02
---

# Phase 3 Plan 03: Safety rails Summary

**SafetySupervisor refuses every mutation while a confirmation is open, masks password and OTP text, and returns tool_absent for the hidden tools including run_task**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-02T04:41:06Z
- **Completed:** 2026-12-02T04:48:00Z
- **Tasks:** 3
- **Files modified:** 14

## Accomplishments

- An open gate returns confirmation_pending for click, click_at, press_enter, press_key, navigate, back, IME commit, and capture_screenshot, with the sink left at 0
- No-go list refuses permission controllers, package installers, YouTube Kids, and Family Link
- Password fixture s3cret-views and OTP fixture 482913 are removed by maskBeforeAppend while the field remains
- Injection fixture flags. PauseLatch does not clear itself. Recorder log drops message bodies.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing safety-rule tests** - `7a5b0b2` (test)
2. **Task 2 and Task 3: Supervisor, gate, masks, and hidden tools** - `e607548` (feat)

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt` - Only Allow path
- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt` - In-memory gate, 60-second denial
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConfirmationActivity.kt` - In-process confirm, product accent
- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/PasswordMask.kt` - Masks password and OTP fields
- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/NoGoList.kt` - Decision-time package refusals
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` - Queries Advanced Protection and unbinds on a thrown query

## Decisions Made

- Confirmation state lives in memory. Process start has no pending action.
- Advanced Protection is queried on API 36+. A missing class does not refuse. A thrown query unbinds.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Combined the gate and rail implementation commit**
- **Found during:** Task 2
- **Issue:** The safety test covers the freeze, no-go list, mask, and hidden tools in one class. A gate-only commit cannot pass that class.
- **Fix:** Landed the supervisor, gate, masks, and refusals together after the red test commit.
- **Files modified:** safety package and ConfirmationActivity
- **Verification:** SafetySupervisorTest passed
- **Committed in:** e607548

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** No behavior change. The rails the test names are present.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 03-04. Inbound action frames can call SafetySupervisor before a result is built.

## Self-Check: PASSED

- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConfirmationActivity.kt
- FOUND: 7a5b0b2
- FOUND: e607548

---
*Phase: 03-nearby-phone*
*Completed: 2026-12-02*
