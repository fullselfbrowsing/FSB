---
phase: 02-hub-seam
plan: 01
subsystem: infra
tags: [websocket, fsb-mcp-server, device-auth, loopback, tsx]

requires:
  - phase: 01-measurement-spike
    provides: spike stays off the install path and the repo-boundary rule starts here
provides:
  - Vendored fsb-mcp-server 0.11.5 at 39dc1941 with no .git
  - Loopback hub that authenticates an fsb-device socket before any mcp forward
  - Server-stamped device id and a repo-root boundary check
affects: [02-hub-seam, phone-pairing, lan-listener]

tech-stack:
  added: []
  patterns:
    - "Device sockets live in deviceClients and never occupy extensionClient"
    - "stampDevice deletes a caller-supplied device and sets the server id"
    - "Repo boundary check ignores prohibition lines and package repository metadata"

key-files:
  created:
    - vendor/fsb/UPSTREAM.md
    - vendor/fsb/mcp/src/phone/device-session.ts
    - vendor/fsb/mcp/test/device-socket.test.ts
    - scripts/check-repo-boundary.mjs
  modified:
    - vendor/fsb/mcp/src/bridge.ts
    - vendor/fsb/mcp/src/bridge-auth.ts
    - vendor/fsb/mcp/src/types.ts
    - vendor/fsb/mcp/src/agent-bridge.ts
    - vendor/fsb/mcp/src/native-host/bootstrap.ts
    - vendor/fsb/mcp/package.json

key-decisions:
  - "Device identity is the stored binding matched to the fsb-device origin, not a client-supplied device field"
  - "Unknown device:pair tokens are rejected with no forward traffic until the QR store lands"
  - "The boundary checker skips node_modules so installed packages are not treated as publish workflows"
  - "A root symlink points node --import tsx at the vendored install"

patterns-established:
  - "Pattern: authenticate a device socket before any mcp:* frame"
  - "Pattern: keep BRIDGE_NON_LOOPBACK_BIND and add no host bypass"

requirements-completed: [TS-REPO, TS-SDK-PIN, TS-BRIDGE]

duration: 17min
completed: 2026-12-02
---

# Phase 2 Plan 1: Vendored loopback device seam Summary

**Vendored fsb-mcp-server 0.11.5 authenticates an `fsb-device://` socket on the loopback hub and stamps `device` from the server, not the caller**

## Performance

- **Duration:** 17 min
- **Started:** 2026-12-02T02:59:00Z
- **Completed:** 2026-12-02T03:16:00Z
- **Tasks:** 3
- **Files modified:** 148

## Accomplishments

- Copied `mcp/`, `extension/ai/tool-definitions.js`, and `scripts/` from `39dc1941b3bfc28ce796c2fc23470765ae4c55e8` into `vendor/fsb/` with no `.git`, `private: true`, and the SDK pin left at 1.29.0.
- A fake device socket with the stored secret receives `agent:register` stamped with the server id, then `mcp:get-page-snapshot` when no Chrome client is attached. A wrong secret receives no `mcp:*` frame and no other device id.
- `scripts/check-repo-boundary.mjs` passes this tree and fails a temp plan that affirmatively pushes or opens a pull request against `fullselfbrowsing/FSB`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Vendor the pinned tree and add a failing device-socket test** - `49d2421` (test)
2. **Task 2: Accept an authenticated device socket without opening the hub bind** - `b636e61` (feat)
3. **Task 3: Repo-boundary check for the vendored tree** - `43f3842` (feat)

**Verification fix:** `6b4af9f` (fix: root `tsx` symlink)

## Files Created/Modified

- `vendor/fsb/UPSTREAM.md` - Pinned SHA and the do-not-push sentence
- `vendor/fsb/mcp/src/phone/device-session.ts` - Origin parse, secret compare, and `stampDevice`
- `vendor/fsb/mcp/src/bridge.ts` - `deviceClients`, auth-before-forward, `listeningPort()`, loopback throw kept
- `vendor/fsb/mcp/src/bridge-auth.ts` - Optional `devices` array that does not replace the Chrome slot
- `vendor/fsb/mcp/src/types.ts` - Optional `device` and sibling `deviceCapabilities`
- `vendor/fsb/mcp/src/agent-bridge.ts` - Drops a caller-supplied `device` before send
- `vendor/fsb/mcp/src/native-host/bootstrap.ts` - Chrome reader still accepts a file that also holds devices
- `vendor/fsb/mcp/test/device-socket.test.ts` - Fake-socket proof of auth, stamp, and the loopback throw
- `scripts/check-repo-boundary.mjs` - Fails an upstream remote, workflow, or affirmative push or PR
- `node_modules/tsx` - Symlink so the repo-root verify command can load the vendored runner

## Decisions Made

- The origin device id must match the stored binding. A `device` field on the auth payload or the outbound message is deleted and replaced by `stampDevice`.
- An unknown `device:pair` token closes the socket and sends no `mcp:*` and no `relay:state`. Plan 02 fills the token store.
- Authenticated `relay:state` carries `deviceCapabilities` of `screenshot`, `ime`, and `notifications` as a sibling field. Those strings are not added to the `agent-spawn` capabilities array.
- The boundary checker reads `.git/config` for remotes and does not treat `package.json` `repository` as a remote. It skips `node_modules`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Chrome native-host reader still accepts a devices array**
- **Found during:** Task 2 (Accept an authenticated device socket)
- **Issue:** `native-host/bootstrap.ts` required the exact Chrome key set and a 2048-byte cap. Writing device secrets into the same 0600 file would make that reader return unavailable.
- **Fix:** Allow an optional `devices` array, reject a device origin in `allowedExtensionOrigin`, and raise the read cap to 8192 bytes.
- **Files modified:** `vendor/fsb/mcp/src/native-host/bootstrap.ts`
- **Verification:** Chrome slot tests still pass with a devices array present, and `tsc --noEmit` in `vendor/fsb/mcp` reports no errors.
- **Committed in:** `b636e61` (Task 2 commit)

**2. [Rule 3 - Blocking] Repo-root `node --import tsx` could not resolve the runner**
- **Found during:** Plan verification after Task 3
- **Issue:** The plan's verify command runs from the repo root. `tsx` is installed only under `vendor/fsb/mcp/node_modules`, so the command failed with `ERR_MODULE_NOT_FOUND` before the suite ran.
- **Fix:** Track a root symlink `node_modules/tsx` pointing at the vendored install. No new package was installed.
- **Files modified:** `node_modules/tsx`
- **Verification:** `HOME=$(mktemp -d) node --import tsx --test vendor/fsb/mcp/test/device-socket.test.ts` passes 7/7 from the repo root.
- **Committed in:** `6b4af9f`

---

**Total deviations:** 2 auto-fixed (1 missing critical, 1 blocking)
**Impact on plan:** Both keep the Chrome slot and the documented verify command working. No scope creep into QR, LAN, or the phone app.

## Issues Encountered

None

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 02-02. The hub still throws `BRIDGE_NON_LOOPBACK_BIND`. An unknown pairing token is rejected on purpose; the next plan fills the 60-second token store and the separate listener.

## Self-Check: PASSED

- FOUND: vendor/fsb/UPSTREAM.md
- FOUND: vendor/fsb/mcp/src/bridge.ts
- FOUND: vendor/fsb/mcp/src/phone/device-session.ts
- FOUND: vendor/fsb/mcp/test/device-socket.test.ts
- FOUND: scripts/check-repo-boundary.mjs
- FOUND: 49d2421
- FOUND: b636e61
- FOUND: 43f3842
- FOUND: 6b4af9f

## Verification

- `HOME=$(mktemp -d) node --import tsx --test vendor/fsb/mcp/test/device-socket.test.ts` — 7 pass
- `node scripts/check-repo-boundary.mjs && node scripts/check-repo-boundary.mjs --self-test` — exit 0
- `test ! -d vendor/fsb/.git` and `test ! -d android`
- SDK dependency remains `1.29.0`; no `@modelcontextprotocol/server` dependency

---
*Phase: 02-hub-seam*
*Completed: 2026-12-02*
