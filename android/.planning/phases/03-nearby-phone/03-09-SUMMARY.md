---
phase: 03-nearby-phone
plan: 09
subsystem: installer
tags: [adb, qr, install-phone]

requires:
  - phase: 03-nearby-phone
    provides: the phone app and issuePairingToken
provides:
  - install --phone using adb on PATH, an explicit serial, and a 60-second QR
  - A device-gap log when no device is attached
affects: [03-nearby-phone]

tech-stack:
  added: []
  patterns: [injected adb runner, return before the Chrome native-host installer]

key-files:
  created:
    - vendor/fsb/mcp/src/phone/install-phone.ts
    - android/DEVICE-GAP.md
  modified:
    - vendor/fsb/mcp/src/index.ts

key-decisions:
  - "Zero devices exits 0 after writing the gap. More than one device and no serial exits 2 before install."
  - "The printed QR does not include the raw token in the log lines. Help text does not say ADB skips Restricted Settings."

patterns-established:
  - "install --phone returns before runInstall"
  - "A missing device is status: not-run, not a claim that the cross-app task ran"

requirements-completed: [TS-NEARBY, TS-QR, TS-NOT-TOOL]

duration: 8 min
completed: 2026-12-02
---

# Phase 3 Plan 09: install --phone Summary

**`install --phone` installs with `adb -s`, reverses `tcp:7225`, and prints a 60-second `fsb-device-pair` QR without logging the token**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-02T05:18:00Z
- **Completed:** 2026-12-02T05:25:00Z
- **Tasks:** 3
- **Files modified:** 4

## Accomplishments

- A fake adb covers zero devices, two devices, and one device with install, reverse, and a redacted QR
- Help text names the App info restricted-settings tap and does not say ADB skips it
- The command returns before the Chrome native-host installer
- No device was attached, so `android/DEVICE-GAP.md` records status not-run for launcher, messaging, and calendar

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing installer tests with a fake adb** - `a7bc8a5` (test)
2. **Task 2: install --phone command** - `c005da5` (feat)
3. **Task 3: Device gap** - `23b36f5` (docs)

## Files Created/Modified

- `vendor/fsb/mcp/src/phone/install-phone.ts` - adb install, reverse, and terminal QR
- `vendor/fsb/mcp/src/index.ts` - `install --phone` returns before `runInstall`
- `android/DEVICE-GAP.md` - No device attached. The demo was not run.

## Decisions Made

- A missing `adb` on PATH and an empty device list are a gap, not a successful cross-app run.
- The QR purpose is printed. The token is not written to stdout or stderr.

## Deviations from Plan

None - plan executed as written. The cross-app sequence could not run because no device was attached.

## Issues Encountered

adb is not on PATH. The SDK platform-tools binary listed no emulator or device. The demo was not run. JVM tests passed without a device.

## User Setup Required

None - no external service configuration required. A nearby phone still needs `adb` on PATH and the App info restricted-settings tap.

## Next Phase Readiness

Phase 3 nearby-phone plans 01 through 09 are implemented. Fly deploy, OAuth, and `run_task` stay out of this phase. The cross-app demo waits for a device.

## Self-Check: PASSED

- FOUND: vendor/fsb/mcp/src/phone/install-phone.ts
- FOUND: android/DEVICE-GAP.md
- FOUND: a7bc8a5
- FOUND: c005da5
- FOUND: 23b36f5

---
*Phase: 03-nearby-phone*
*Completed: 2026-12-02*
