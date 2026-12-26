---
phase: 04-remote-phone
plan: 05
subsystem: api
tags: [mcp, long-action, server-json]

requires:
  - phase: 04-04
    provides: Device dispatch and invocation handle map
provides:
  - Remote-only run_task, stop_task, and get_task_status
  - server.json remotes entry for https://fsb-server.fly.dev/mcp
affects: [04-06]

tech-stack:
  added: []
  patterns: [remote flag on createRuntime, needs_provider without a model call, persistence sentence on every remote tool]

key-files:
  created:
    - vendor/fsb/mcp/src/relay/long-action.ts
    - deploy/fsb-server/test/long-action.test.ts
    - deploy/fsb-server/test/directory.test.ts
  modified:
    - vendor/fsb/mcp/src/phone/tool-surface.ts
    - vendor/fsb/mcp/src/runtime.ts
    - vendor/fsb/mcp/server.json
    - deploy/fsb-server/src/front-door.ts

key-decisions:
  - "createRuntime({ phone: true }) still omits the three tools. remote: true is the only stdio registration path."
  - "No provider key yields needs_provider. The relay does not call a model and does not say the task completed."
  - "run_task sends one mcp:start-task and returns the handle on that response."

patterns-established:
  - "Every remote tool description includes the persistence sentence and a title plus readOnlyHint or destructiveHint."
  - "Tool arguments are forwarded without the MCP access token or the SDK request object."

requirements-completed: [RD-LONGACTION, RD-DIRECTORY, TOOL-A16, TOOL-A17, TOOL-A18]

duration: 15min
completed: 2026-12-02
---

# Phase 4 Plan 05: Long-Action Tools Summary

**run_task, stop_task, and get_task_status exist only on the remote surface, and a retry returns the same handle**

## Performance

- **Duration:** 15 min
- **Started:** 2026-12-02T15:44:00Z
- **Completed:** 2026-12-02T15:59:00Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- Nearby `createRuntime({ phone: true })` still hides the three tools. `phone-surface.test.ts` stays green.
- Remote `tools/list` includes the three tools plus `click`, `get_page_snapshot`, and `capture_screenshot`.
- `run_task` returns a handle without waiting. The same Idempotency-Key does not send a second `mcp:start-task`.
- With no provider key, status is `needs_provider` and does not say completed.
- `server.json` keeps the stdio package and adds `https://fsb-server.fly.dev/mcp`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing long-action and directory tests** - `538d8a3` (test)
2. **Task 2: Remote registration only** - `603c8b8` (feat)
3. **Task 3: Directory metadata** - `6145816` (feat)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `vendor/fsb/mcp/src/relay/long-action.ts` - Remote tool surface and the three handle tools
- `vendor/fsb/mcp/src/phone/tool-surface.ts` - `isRemoteAdvertised`
- `vendor/fsb/mcp/src/runtime.ts` - `remote` flag registers the three names only when set
- `deploy/fsb-server/src/front-door.ts` - Shared v2 factory uses that surface
- `vendor/fsb/mcp/server.json` - `remotes[0].url`

## Decisions Made

- A missing handle is `{ success: false, errorCode: 'handle_required' }`.
- `stop_task` does not send `mcp:execute-action`.
- Provider presence is `FSB_PROVIDER_KEY`. It is unset. No key was added to the repo.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Tool arguments were not visible without a schema**
- **Found during:** Task 2
- **Issue:** The v2 factory dropped `handle` unless `inputSchema` was set, so stop and status always looked missing.
- **Fix:** Use a loose object schema in the relay factory only. Strip `mcpReq` and `http` before dispatch so the access token is not forwarded.
- **Files modified:** `deploy/fsb-server/src/front-door.ts`, `vendor/fsb/mcp/src/relay/dispatch.ts`
- **Verification:** `stop_task` with the returned handle does not gesture, and status is `needs_provider`.
- **Committed in:** `603c8b8`

**2. [Rule 1 - Bug] The wire test still required run_task to be absent**
- **Found during:** Task 2
- **Issue:** Plan 03 asserted `run_task` was not registered yet. This plan requires it on the remote list.
- **Fix:** The shared-list assertion now expects `run_task` on both arms.
- **Files modified:** `deploy/fsb-server/test/wires.test.ts`
- **Verification:** `wires.test.ts` passes with the remote surface.
- **Committed in:** `603c8b8`

---

**Total deviations:** 2 auto-fixed (1 missing critical, 1 bug)
**Impact on plan:** The schema fix is required for the handle tools to see their arguments. The wire assertion now matches this plan's tool list.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required. A provider key is intentionally absent.

## Next Phase Readiness

Ready for 04-06. The phone can accept `mcp:start-task` on a relay-purpose session. Do not call a model. Do not fly deploy.

## Self-Check: PASSED

- FOUND: vendor/fsb/mcp/src/relay/long-action.ts
- FOUND: vendor/fsb/mcp/server.json
- FOUND: 538d8a3
- FOUND: 603c8b8
- FOUND: 6145816

## Verification

- `node --import tsx --test deploy/fsb-server/test/long-action.test.ts deploy/fsb-server/test/directory.test.ts vendor/fsb/mcp/test/phone-surface.test.ts` — pass

---
*Phase: 04-remote-phone*
*Completed: 2026-12-02*
