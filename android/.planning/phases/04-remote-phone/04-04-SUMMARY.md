---
phase: 04-remote-phone
plan: 04
subsystem: api
tags: [websocket, idempotency, device-socket]

requires:
  - phase: 04-03
    provides: Authenticated /mcp front door and shared tool factory
provides:
  - Device hub that pairs on the first frame and fails in-flight calls on close
  - In-memory invocation handle map that does not gesture twice
affects: [04-05, 04-06]

tech-stack:
  added: []
  patterns: [device:pair then device:auth, binding plus handle idempotency, memory-only results]

key-files:
  created:
    - vendor/fsb/mcp/src/relay/device-hub.ts
    - vendor/fsb/mcp/src/relay/dispatch.ts
    - vendor/fsb/mcp/src/relay/idempotency.ts
    - deploy/fsb-server/src/device-socket.ts
  modified:
    - deploy/fsb-server/src/harness.ts
    - deploy/fsb-server/src/front-door.ts

key-decisions:
  - "A 60-second pairing token is consumed once. The 60-day secret is issued in device:paired and is not an MCP access token."
  - "URL query credentials do not complete the /device upgrade."
  - "The invocation handle is the Idempotency-Key header, or the JSON-RPC id when the header is absent. Arguments are not the key."

patterns-established:
  - "Socket close resolves waiters immediately with device_disconnected. A late mcp:result for an unknown id is dropped."
  - "Results stay in a 32-entry, 5-minute memory map. They are not logged and not written to /data."

requirements-completed: [RD-DISCONNECT, RD-IDEMPOTENT]

duration: 12min
completed: 2026-12-02
---

# Phase 4 Plan 04: Disconnect and Idempotency Summary

**A dropped phone fails the waiting call with device_disconnected, and the same handle does not gesture twice**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-02T15:31:40Z
- **Completed:** 2026-12-02T15:43:30Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- `/device` authenticates from `device:pair` or `device:auth`, not from an MCP token or hash key on the URL.
- Closing the phone socket returns `device_disconnected` within 5 seconds. `secret-marker` and `ffd8` stay out of the log and out of `/data`.
- The same Idempotency-Key returns the stored result and does not send a second frame. A new id may.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing disconnect and idempotency tests** - `0d7a8eb` (test)
2. **Task 2: Device hub and dispatch** - `c736a9e` (feat)
3. **Task 3: Invocation handle map** - `feb544b` (test)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `vendor/fsb/mcp/src/relay/device-hub.ts` - Pairing tokens, bindings, in-flight waiters, close failure
- `vendor/fsb/mcp/src/relay/dispatch.ts` - Plain JSON tool dispatch, no Zod 4 import
- `vendor/fsb/mcp/src/relay/idempotency.ts` - Memory map, TTL 5 minutes, cap 32
- `deploy/fsb-server/src/device-socket.ts` - `/device` upgrade before any other path
- `deploy/fsb-server/src/front-door.ts` - `click` goes through dispatch
- `deploy/fsb-server/test/disconnect.test.ts` - Close bound and log redaction
- `deploy/fsb-server/test/idempotency.test.ts` - One frame per handle

## Decisions Made

- Pairing token lifetime is 60 seconds. The binding `expiresAt` returned in `device:paired` is 60 days.
- `device:auth` requires the secret and `origin` `fsb-device://<deviceId>`.
- The relay modules do not import v2 packages, Zod 4, or `WebSocketBridge`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A reused pairing token left the socket open**
- **Found during:** Task 2 (Device hub and dispatch)
- **Issue:** The failure path marked the handshake settled and then returned before closing, so a second use of the token hung the client.
- **Fix:** Close with 1008 on the failure path itself.
- **Files modified:** `vendor/fsb/mcp/src/relay/device-hub.ts`
- **Verification:** The second `device:pair` does not receive `device:paired`.
- **Committed in:** `c736a9e`

**2. [Rule 1 - Bug] Modern tools/call was rejected before dispatch**
- **Found during:** Task 2
- **Issue:** The strict arm requires `Mcp-Name` to match `params.name`. Without it the call never reached the phone.
- **Fix:** The test client sends `mcp-name`.
- **Files modified:** `deploy/fsb-server/test/mcp-client.ts`
- **Verification:** The phone receives one `mcp:execute-action` frame and close returns `device_disconnected`.
- **Committed in:** `c736a9e`

---

**Total deviations:** 2 auto-fixed (2 bugs)
**Impact on plan:** Both fixes make the locked disconnect and one-time token behavior observable. No new credential path was added.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 04-05. Dispatch can carry `mcp:start-task` without a second gesture. Do not persist results. Do not fly deploy.

## Self-Check: PASSED

- FOUND: vendor/fsb/mcp/src/relay/device-hub.ts
- FOUND: vendor/fsb/mcp/src/relay/idempotency.ts
- FOUND: vendor/fsb/mcp/src/relay/dispatch.ts
- FOUND: 0d7a8eb
- FOUND: c736a9e
- FOUND: feb544b

## Verification

- `node --import tsx --test --test-timeout 20000 deploy/fsb-server/test/disconnect.test.ts deploy/fsb-server/test/idempotency.test.ts` — 4 pass

---
*Phase: 04-remote-phone*
*Completed: 2026-12-02*
