---
phase: 04-remote-phone
plan: 03
subsystem: api
tags: [mcp, streamable-http, express, zod]

requires:
  - phase: 04-02
    provides: Bearer verifier and protected-resource metadata URL
provides:
  - One /mcp path that serves legacy sessionful Streamable HTTP and the 2026-07-28 strict arm
  - Shared ping tool factory so the two arms cannot drift
affects: [04-04, 04-05]

tech-stack:
  added: ["@modelcontextprotocol/server@2.4.0", "@modelcontextprotocol/node@2.1.2", "@modelcontextprotocol/express@2.0.2", "zod@4.6.7"]
  patterns: [isLegacyRequest in front of createMcpHandler legacy reject, session map only on the legacy arm]

key-files:
  created:
    - deploy/fsb-server/src/front-door.ts
    - deploy/fsb-server/test/wires.test.ts
  modified:
    - deploy/fsb-server/src/harness.ts
    - deploy/fsb-server/src/oauth.ts
    - deploy/fsb-server/package.json

key-decisions:
  - "v2 packages stay inside deploy/fsb-server. vendor/fsb/mcp still pins @modelcontextprotocol/sdk@1.29.0."
  - "A claim-less initialize uses NodeStreamableHTTPServerTransport. A 2026-07-28 claim goes to createMcpHandler with legacy reject."
  - "GET /mcp after the probe is the session arm. A valid token is not 401; a sessionless GET is not a successful tool call."

patterns-established:
  - "Both arms call buildRelayServer(). The front door does not import vendor/fsb/mcp/src/http.ts or the v1 StreamableHTTPServerTransport."
  - "requireBearerAuth wraps GET, POST, and DELETE /mcp with the plan 02 verifier."

requirements-completed: [RD-WIRES]

duration: 4min
completed: 2026-12-02
---

# Phase 4 Plan 03: MCP Front Door Summary

**One /mcp endpoint, modern-first, with a sessionful 2025 arm and a strict 2026-07-28 arm sharing a ping tool**

## Performance

- **Duration:** 4 min
- **Started:** 2026-12-02T15:27:23Z
- **Completed:** 2026-12-02T15:31:33Z
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments

- A claim-less initialize returns a session id and is not 405.
- A request with `MCP-Protocol-Version: 2026-07-28` does not get a session id and is answered by the strict arm.
- `tools/list` on both arms returns `ping` and not `run_task`. A malformed modern claim is not 500.
- The clone SDK pin is still 1.29.0. v2 packages are not dependencies of `vendor/fsb/mcp`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing wire tests** - `84f22f1` (test)
2. **Task 2: Modern-first front door** - `3d458d4` (feat)
3. **Task 3: Shared tool list** - `5135b8e` (test)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `deploy/fsb-server/src/front-door.ts` - Classifier, session arm, strict arm, shared ping factory
- `deploy/fsb-server/src/harness.ts` - Mounts the front door after the authorization server
- `deploy/fsb-server/src/oauth.ts` - Removes the temporary authorized `/mcp` probe
- `deploy/fsb-server/package.json` - Exact v2 packages and zod 4, only in this package
- `deploy/fsb-server/test/wires.test.ts` - Both shapes, the pin, and the shared tool list
- `deploy/fsb-server/test/oauth.test.ts` - A valid token is no longer expected to make a sessionless GET return 200

## Decisions Made

- The strict arm is `createMcpHandler(factory, { legacy: 'reject' })`. False from `isLegacyRequest` always goes there, including a malformed modern claim.
- JSON parsing is limited to `POST /mcp`. The request log still omits the body.
- `expectedResource` is the harness MCP URL, not the Host header.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The OAuth success check still expected the deleted probe**
- **Found during:** Task 2 (Modern-first front door)
- **Issue:** After the probe was removed, an authorized `GET /mcp` with no session id is a session-arm 406, not 200. The OAuth test treated that as a failed token.
- **Fix:** Assert the valid token is not 401. The session arm may still refuse a sessionless GET.
- **Files modified:** `deploy/fsb-server/test/oauth.test.ts`
- **Verification:** `oauth.test.ts` and `wires.test.ts` pass together.
- **Committed in:** `3d458d4` (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** The bearer check still wraps every `/mcp` method. The 200 probe was the thing this plan was required to delete.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 04-04. The shared factory can register phone tools and dispatch plain JSON. Do not install v2 packages into the clone. Do not fly deploy.

## Self-Check: PASSED

- FOUND: deploy/fsb-server/src/front-door.ts
- FOUND: deploy/fsb-server/test/wires.test.ts
- FOUND: 84f22f1
- FOUND: 3d458d4
- FOUND: 5135b8e

## Verification

- `node --import tsx --test deploy/fsb-server/test/wires.test.ts deploy/fsb-server/test/oauth.test.ts` — pass
- `vendor/fsb/mcp/package.json` still pins `@modelcontextprotocol/sdk` to `1.29.0` and does not depend on `@modelcontextprotocol/server`

---
*Phase: 04-remote-phone*
*Completed: 2026-12-02*
