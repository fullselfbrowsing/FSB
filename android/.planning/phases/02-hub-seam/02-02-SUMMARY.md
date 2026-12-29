---
phase: 02-hub-seam
plan: 02
subsystem: infra
tags: [qrcode, websocket, pairing, lan-listener]

requires:
  - phase: 02-hub-seam
    provides: authenticated device socket and server-stamped device id
provides:
  - 60-second single-use terminal QR a fake socket can complete
  - 60-day device binding stored in the 0600 auth file
  - Separate listener that injects only an already-authenticated socket
affects: [02-hub-seam, nearby-phone]

tech-stack:
  added: [qrcode@1.5.4]
  patterns:
    - "consumePairingToken deletes the token before minting the 60-day binding"
    - "LanListener is not a WebSocketBridge and does not bind the hub"

key-files:
  created:
    - vendor/fsb/mcp/src/phone/pair-qr.ts
    - vendor/fsb/mcp/src/lan-listener.ts
    - vendor/fsb/mcp/test/pair-qr.test.ts
    - vendor/fsb/mcp/test/lan-listener.test.ts
  modified:
    - vendor/fsb/mcp/src/bridge.ts
    - vendor/fsb/mcp/src/bridge-auth.ts
    - vendor/fsb/mcp/src/index.ts
    - vendor/fsb/mcp/package.json

key-decisions:
  - "The QR payload carries the 60-second token, not the 60-day secret"
  - "pair --phone prints the terminal QR for ws://127.0.0.1:7225 and does not reset the Chrome origin"
  - "The listener uses the server clock. A client-supplied now is not an expiry bypass"

patterns-established:
  - "Pattern: attachAuthenticatedDevice throws unless identity.authenticated is true"
  - "Pattern: qrcode toString type terminal, no canvas"

requirements-completed: [TS-LAN]

duration: 7min
completed: 2026-12-02
---

# Phase 2 Plan 2: QR exchange and LAN inject Summary

**A fake socket completes a 60-second single-use terminal QR, and a separate listener injects only an already-authenticated socket**

## Performance

- **Duration:** 7 min
- **Started:** 2026-12-02T03:16:00Z
- **Completed:** 2026-12-02T03:23:00Z
- **Tasks:** 3
- **Files modified:** 10

## Accomplishments

- `issuePairingToken` stores a 60-second token in memory and in the 0600 auth file. `consumePairingToken` succeeds once, then mints a 60-day `deviceId` and secret.
- `pair --phone` prints a terminal QR for `ws://127.0.0.1:7225` without logging the token or secret and without resetting the Chrome origin.
- `LanListener` checks `device:pair` or `device:auth` and calls `attachAuthenticatedDevice` only after that check. `new WebSocketBridge({ host: '0.0.0.0' })` still throws.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing tests for the QR exchange and the LAN inject** - `185a464` (test)
2. **Task 2: Single-use terminal QR a fake socket can complete** - `7dcde5e` (feat)
3. **Task 3: Separate LAN listener that injects an authenticated socket** - `5aea2f4` (feat)

## Files Created/Modified

- `vendor/fsb/mcp/src/phone/pair-qr.ts` - Token issue, single consume, and `qrcode` terminal render
- `vendor/fsb/mcp/src/lan-listener.ts` - Separate WebSocket server that injects after auth
- `vendor/fsb/mcp/src/bridge.ts` - `attachAuthenticatedDevice` and hub `device:pair`
- `vendor/fsb/mcp/src/bridge-auth.ts` - Optional `pairingTokens` the Chrome reader ignores
- `vendor/fsb/mcp/src/index.ts` - `pair --phone` prints the QR and does not require a Chrome session
- `vendor/fsb/mcp/package.json` - `qrcode` pinned at 1.5.4, SDK still 1.29.0, private true

## Decisions Made

- The long-lived secret is returned once on `device:paired` and stored in the auth file. It is not in the QR payload and not in console output.
- Help text says FSB device pairing. It does not say `adb pair` or wireless debugging, and the code does not spawn adb.
- TS-QR and TS-NEARBY stay open. Those close when a phone scans the QR and `install --phone` can run.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Socket exchange cannot use a timestamp that is already expired**
- **Found during:** Task 2 (Single-use terminal QR)
- **Issue:** The socket test issued the token at a fixed 2023 timestamp. The hub consumes with the server clock, so that token was already past `exp`.
- **Fix:** The function test still uses the injected clock, including the exact 60000 ms boundary. The socket test issues with `Date.now()` and checks the 60-day window. The listener ignores a client-supplied `now`.
- **Files modified:** `vendor/fsb/mcp/test/pair-qr.test.ts`, `vendor/fsb/mcp/test/lan-listener.test.ts`
- **Verification:** Pair and LAN fake-socket tests pass.
- **Committed in:** `7dcde5e` and `5aea2f4`

**2. [Rule 2 - Missing Critical] Chrome native-host reader accepts pairingTokens**
- **Found during:** Task 2 (Single-use terminal QR)
- **Issue:** Storing `pairingTokens` in the same 0600 file would make the native-host exact-key reader reject the Chrome session.
- **Fix:** Allow `pairingTokens` as an optional key and do not read the token in that reader.
- **Files modified:** `vendor/fsb/mcp/src/native-host/bootstrap.ts`
- **Verification:** `pair --phone` leaves `allowedExtensionOrigin` unchanged and the auth file still reads.
- **Committed in:** `7dcde5e`

**3. [Rule 1 - Bug] Second LAN socket missed its open event**
- **Found during:** Task 3 (LAN listener)
- **Issue:** The wrong-token socket was constructed before the test listened for `open`, so the event had already fired.
- **Fix:** Construct that socket only after the success path, then listen for open.
- **Files modified:** `vendor/fsb/mcp/test/lan-listener.test.ts`
- **Verification:** The wrong-token socket closes with no `mcp:*` frame and no other device id.
- **Committed in:** `5aea2f4`

---

**Total deviations:** 3 auto-fixed (2 bugs, 1 missing critical)
**Impact on plan:** The clock and open-event fixes make the fake-socket proof real. The native-host key keeps the Chrome slot readable. No phone app, no adb, no Fly route.

## Issues Encountered

None

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 02-03. The hub bind is still loopback-only. `adb reverse` is not implemented here and remains the path the next phase must ship.

## Self-Check: PASSED

- FOUND: vendor/fsb/mcp/src/phone/pair-qr.ts
- FOUND: vendor/fsb/mcp/src/lan-listener.ts
- FOUND: 185a464
- FOUND: 7dcde5e
- FOUND: 5aea2f4

## Verification

- `HOME=$(mktemp -d) node --import tsx --test vendor/fsb/mcp/test/pair-qr.test.ts vendor/fsb/mcp/test/lan-listener.test.ts vendor/fsb/mcp/test/device-socket.test.ts` — 13 pass
- `node scripts/check-repo-boundary.mjs` — exit 0
- `qrcode` dependency is `1.5.4`
- `android/` does not exist

---
*Phase: 02-hub-seam*
*Completed: 2026-12-02*
