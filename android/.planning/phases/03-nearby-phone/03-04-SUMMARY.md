---
phase: 03-nearby-phone
plan: 04
subsystem: android-bridge
tags: [android, okhttp, websocket, qr, mlkit]

requires:
  - phase: 03-nearby-phone
    provides: SafetySupervisor and the shared session file
provides:
  - Pairing parser for a 60-second loopback QR
  - OkHttp envelope client that does not speak MCP
  - Token store on fsb-device-session key secret
affects: [03-nearby-phone, projector, executor]

tech-stack:
  added: [OkHttp 5.5.1, CameraX 1.7.0, ML Kit barcode-scanning 17.3.0]
  patterns: [fake transport for envelope tests, supervisor before any success result]

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/TokenStore.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt
  modified:
    - android/app/build.gradle.kts

key-decisions:
  - "Pair and auth frames are JSON objects with id, type, and payload only. The auth frame has no device field."
  - "mcp:task-status is not absent. get_task_status and run_task are TOOL_ABSENT."

patterns-established:
  - "TokenStore and KillSwitch share fsb-device-session key secret"
  - "Reconnect drops the last action id and fails auth after revoke"

requirements-completed: [TS-ENVELOPE, TS-PING, TS-QR, RD-DESIGN]

duration: 8 min
completed: 2026-12-02
---

# Phase 3 Plan 04: Envelope and pairing Summary

**OkHttp client speaks `{id, type, payload}` to loopback port 7225, accepts only a 60-second `fsb-device-pair` QR, and fails auth after the shared session key is revoked**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-02T04:43:25Z
- **Completed:** 2026-12-02T04:50:00Z
- **Tasks:** 3
- **Files modified:** 8

## Accomplishments

- QR parser rejects expired, wrong-purpose, and non-loopback dials, and marks a token single-use
- Pair frame omits Origin. Auth frame sets `fsb-device://{deviceId}` and does not send a device field
- Ping interval is 25 seconds. Reconnect does not replay the last action id
- `mcp:execute-action` hits SafetySupervisor before a success result. `mcp:task-status` is not TOOL_ABSENT

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing envelope and pairing tests** - `e2470f6` (test)
2. **Task 2 and Task 3: Pairing parser, scan screen, and envelope client** - `51e78ee` (feat)

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt` - 60-second loopback QR parser
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/TokenStore.kt` - Writes key secret in fsb-device-session
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt` - OkHttp envelope, ping, supervisor handoff
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt` - CameraX and bundled ML Kit scan

## Decisions Made

- Routed frame types return not-ready until the projector and executor exist. They do not return TOOL_ABSENT.
- The scan screen uses the bundled barcode scanner, not Play Services ML Kit.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Combined the parser and client implementation commit**
- **Found during:** Task 2
- **Issue:** BridgeClientTest covers the parser, the session file, and the frame router in one class.
- **Fix:** Landed the parser, token store, scan screen, and client together after the red test.
- **Files modified:** bridge package and PairScanActivity
- **Verification:** BridgeClientTest and SafetySupervisorTest passed
- **Committed in:** 51e78ee

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** No behavior change.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 03-05. Snapshot frames return not-ready until the projector is wired.

## Self-Check: PASSED

- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt
- FOUND: e2470f6
- FOUND: 51e78ee

---
*Phase: 03-nearby-phone*
*Completed: 2026-12-02*
