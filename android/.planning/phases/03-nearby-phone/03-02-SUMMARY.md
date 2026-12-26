---
phase: 03-nearby-phone
plan: 02
subsystem: android-indicator
tags: [android, accessibility, overlay, notification, kill-switch]

requires:
  - phase: 03-nearby-phone
    provides: FsbTokens overlay palette and the accessibility service declaration
provides:
  - Overlay badge in the overlay palette and an ongoing connectedDevice notification
  - Kill switch that deletes key secret from fsb-device-session and calls disableSelf
  - Volume chord of three volume-down presses inside 800 ms
affects: [03-nearby-phone, bridge, token-store]

tech-stack:
  added: []
  patterns: [one session file fsb-device-session, MediaSession volume chord, TYPE_ACCESSIBILITY_OVERLAY badge]

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/KillSwitch.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/VolumeChord.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt

key-decisions:
  - "KillSwitch and the later TokenStore share fsb-device-session key secret"
  - "The notification Stop action starts the accessibility service with an explicit kill action instead of a gesture"

patterns-established:
  - "Acting color ff6600 is a badge state, cleared on kill"
  - "Volume chord uses a MediaSession callback and does not request the key-filter flag"

requirements-completed: [TS-INDICATOR, TS-KILL, RD-DESIGN]

duration: 2 min
completed: 2026-12-02
---

# Phase 3 Plan 02: Indicator and kill switch Summary

**Ongoing notification and an overlay badge in `#ff8c00`, with a volume chord and notification action that delete the shared session key and unbind without a gesture**

## Performance

- **Duration:** 2 min
- **Started:** 2026-12-02T04:39:14Z
- **Completed:** 2026-12-02T04:41:06Z
- **Tasks:** 3
- **Files modified:** 7

## Accomplishments

- Overlay badge is a View in `TYPE_ACCESSIBILITY_OVERLAY`, width capped at 248 px, accent `#ff8c00`, acting `#ff6600`
- Service posts an ongoing connectedDevice notification that says the agent can drive other apps
- Kill path deletes `secret` from `fsb-device-session` and calls `disableSelf` with a zero gesture count
- Three volume-down presses inside 800 ms call the same revoke. One press does not.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing indicator and kill tests** - `c16d755` (test)
2. **Task 2 and Task 3: Foreground notification, overlay badge, and both kill paths** - `9ad25a2` (feat)

The service class hosts the notification, the badge, and both kill paths, so the two implementation tasks share one compiling commit.

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt` - Overlay view and acting color
- `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt` - Ongoing notification and Stop action
- `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/KillSwitch.kt` - Shared session-file revoke
- `android/app/src/main/java/com/fullselfbrowsing/phone/indicator/VolumeChord.kt` - MediaSession three-press chord
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` - Starts the indicator and handles the kill action
- `android/app/src/main/res/drawable/ic_agent.xml` - Unique notification icon in the overlay accent

## Decisions Made

- The session file name and key are `fsb-device-session` and `secret`, so plan 04's token store can write the same file.
- Stop uses an explicit service intent. It does not dispatch a gesture and does not read the foreground window.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Combined the badge and kill implementation commit**
- **Found during:** Task 2
- **Issue:** The notification Stop action and the service both reference KillSwitch, and the indicator test asserts badge and revoke together. A badge-only commit would not compile.
- **Fix:** Landed the badge, notification, volume chord, and revoke in one commit after the red test commit.
- **Files modified:** indicator package and PhoneAccessibilityService.kt
- **Verification:** IndicatorTest and the forbidden scan passed
- **Committed in:** 9ad25a2

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** No behavior change. Both kill paths exist and the key-filter flag is absent.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 03-03. The kill switch deletes the shared key, but pairing does not exist yet, so the revoke-then-reconnect auth test waits for the bridge plan.

## Self-Check: PASSED

- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/indicator/OverlayBadge.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/indicator/KillSwitch.kt
- FOUND: c16d755
- FOUND: 9ad25a2

---
*Phase: 03-nearby-phone*
*Completed: 2026-12-02*
