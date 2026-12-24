---
phase: 04-remote-phone
plan: 01
subsystem: infra
tags: [express, websocket, harness, fsb-server]

requires: []
provides:
  - Loopback Express 4 harness that stands in for the existing fsb-server process
  - Mount delta naming the paths to add and the paths that must not become the phone relay
  - Dumb-pipe alternative as an unimplemented document
affects: [04-02, 04-03, 04-04, 04-06]

tech-stack:
  added: [express@4.22.3, ws@8.19.0]
  patterns: [loopback JSON stubs, method-path-status-duration log, mount record before HTML 404]

key-files:
  created:
    - deploy/fsb-server/package.json
    - deploy/fsb-server/src/harness.ts
    - deploy/fsb-server/MOUNT.md
    - deploy/fsb-server/test/mount.test.ts
    - deploy/fsb-server/test/dumb-pipe.test.ts
    - docs/hardening/dumb-pipe.md
  modified: []

key-decisions:
  - "The harness binds 127.0.0.1 only and returns JSON for relay paths, never a showcase HTML 404."
  - "fly is on PATH and was not invoked. No missing-credential gap was appended."
  - "Forbidden paths are rejected as a phone socket without being registered as the relay."

patterns-established:
  - "Relay routes are registered before any HTML 404, and /device is the first upgrade branch."
  - "Request logs are method, path, status, and duration. Bodies and query strings are omitted."

requirements-completed: [RD-REMOTE, RD-DUMBPIPE-DOC]

duration: 4min
completed: 2026-12-02
---

# Phase 4 Plan 01: Mount Harness Summary

**Local Express 4 harness for fsb-server on 127.0.0.1, with a mount delta and an unimplemented dumb-pipe note**

## Performance

- **Duration:** 4 min
- **Started:** 2026-12-02T15:13:02Z
- **Completed:** 2026-12-02T15:17:16Z
- **Tasks:** 3
- **Files modified:** 7

## Accomplishments

- Private `deploy/fsb-server` package stands in for the existing `fsb-server` process. No second `fly.toml` and no deploy script.
- Relay paths answer JSON. `/ws`, `/api/pair`, and `/dashboard` do not accept a phone socket. The log sink omits bodies.
- `docs/hardening/dumb-pipe.md` records the alternative as not implemented. `android/` and `vendor/fsb/` do not import it.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing mount and dumb-pipe tests** - `970dfce` (test)
2. **Task 2: Harness and mount record** - `16da71b` (feat)
3. **Task 3: Dumb-pipe document and gap line** - `5139cbd` (docs)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `deploy/fsb-server/package.json` - Private Express 4 harness package, exact `express@4.22.3` and `ws@8.19.0`
- `deploy/fsb-server/package-lock.json` - Lockfile for that package only
- `deploy/fsb-server/src/harness.ts` - Loopback server, JSON stubs, `/device` upgrade branch, redacted log
- `deploy/fsb-server/MOUNT.md` - Paths to add, forbidden paths, insertion point, no second app
- `deploy/fsb-server/test/mount.test.ts` - Forbidden paths, log redaction, no `/data` write, no fly deploy
- `deploy/fsb-server/test/dumb-pipe.test.ts` - Document exists and is not imported
- `docs/hardening/dumb-pipe.md` - Unimplemented alternative

## Decisions Made

- Fly is installed at `/opt/homebrew/bin/fly`. It was not called. No deploy was claimed, and no missing-binary line was added to `android/DEVICE-GAP.md`.
- `/device` is branched first on upgrade and currently answers 401 JSON. Later plans replace that stub. `/ws` stays a reject.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Mount tests resolved the package root one directory too high**
- **Found during:** Task 2 (Harness and mount record)
- **Issue:** `dirname(fileURLToPath(new URL('..', import.meta.url)))` pointed at `deploy/` instead of `deploy/fsb-server/`, so the package and mount assertions could not see the files under test.
- **Fix:** Resolve `..` from the test file and do not apply an extra `dirname`.
- **Files modified:** `deploy/fsb-server/test/mount.test.ts`
- **Verification:** `node --import tsx --test deploy/fsb-server/test/mount.test.ts` passed 6 tests.
- **Committed in:** `16da71b` (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** The path fix was required for the mount assertions to observe the package they describe. No scope change.

## Known Stubs

- `deploy/fsb-server/src/harness.ts` returns JSON `unauthorized` for `/mcp`, `/.well-known/*`, `/oauth`, and `/phone`, and rejects `/device` with 401. Intentional empty mount. Plans 02, 03, 04, and 06 replace these responses.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 04-02. The harness can be extended with the authorization server. Do not fly deploy.

## Self-Check: PASSED

- FOUND: deploy/fsb-server/package.json
- FOUND: deploy/fsb-server/src/harness.ts
- FOUND: deploy/fsb-server/MOUNT.md
- FOUND: deploy/fsb-server/test/mount.test.ts
- FOUND: deploy/fsb-server/test/dumb-pipe.test.ts
- FOUND: docs/hardening/dumb-pipe.md
- FOUND: 970dfce
- FOUND: 16da71b
- FOUND: 5139cbd

## Verification

- `node --import tsx --test deploy/fsb-server/test/dumb-pipe.test.ts deploy/fsb-server/test/mount.test.ts` — 8 pass
- `node scripts/check-repo-boundary.mjs` — exit 0
- fly was not invoked

---
*Phase: 04-remote-phone*
*Completed: 2026-12-02*
