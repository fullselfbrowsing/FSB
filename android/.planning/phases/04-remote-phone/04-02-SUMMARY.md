---
phase: 04-remote-phone
plan: 02
subsystem: auth
tags: [oauth, oidc-provider, pkce, consent]

requires:
  - phase: 04-01
    provides: Loopback Express 4 harness and mount paths
provides:
  - OAuth 2.1 authorization server on the harness with PKCE S256 and opaque tokens
  - Consent page that names the client_id hostname and uses product accent #ff6b35
  - Bearer verifier that rejects cookies, device secrets, hash keys, and foreign tokens
affects: [04-03, 04-04, 04-06]

tech-stack:
  added: [oidc-provider@9.16.0]
  patterns: [opaque token lookup, consent every new connection, resource metadata not taken from Host]

key-files:
  created:
    - deploy/fsb-server/src/oauth.ts
    - deploy/fsb-server/src/consent.ts
    - deploy/fsb-server/test/oauth.test.ts
  modified:
    - deploy/fsb-server/src/harness.ts
    - deploy/fsb-server/package.json

key-decisions:
  - "Cookie signing keys come from FSB_OIDC_COOKIE_KEYS, with an ephemeral process key only when that variable is unset."
  - "loadExistingGrant returns only the grant saved by the current interaction, never a grant already stored on the session."
  - "Audience is the MCP URL with the path included. The Host header is ignored."

patterns-established:
  - "verifier(token) resolves only opaque tokens stored by this provider and requires exp plus an allowlisted audience."
  - "Consent HTML is local. It does not load Google Fonts and does not render client_name."

requirements-completed: [RD-OAUTH]

duration: 10min
completed: 2026-12-02
---

# Phase 4 Plan 02: OAuth Resource Server Summary

**oidc-provider on the Express 4 harness, with PKCE S256, consent on every new connection, and opaque tokens this server issued**

## Performance

- **Duration:** 10 min
- **Started:** 2026-12-02T15:17:34Z
- **Completed:** 2026-12-02T15:27:05Z
- **Tasks:** 3
- **Files modified:** 5

## Accomplishments

- Foreign tokens, session cookies, device secrets, and hash keys are `401 invalid_token` with a protected-resource challenge.
- `client_credentials` is rejected. Discovery advertises only `S256`.
- A second authorization still renders consent. The page uses `#ff6b35` and the hostname of the client id.
- Protected-resource metadata names this harness `/mcp` URL. Authorization-server metadata does not fall through to HTML.

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing OAuth tests** - `ea9cb86` (test)
2. **Task 2: Provider, consent, and verifier** - `36a3b57` (feat)
3. **Task 3: Metadata routes** - `5903ddc` (feat)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `deploy/fsb-server/src/oauth.ts` - Provider, verifier, metadata, and the temporary `/mcp` probe
- `deploy/fsb-server/src/consent.ts` - Explicit consent page on product tokens
- `deploy/fsb-server/src/harness.ts` - Mounts the authorization server after bind
- `deploy/fsb-server/package.json` - Exact `oidc-provider@9.16.0`. No `jose` dependency
- `deploy/fsb-server/test/oauth.test.ts` - Rejection, consent, and metadata coverage

## Decisions Made

- `loadExistingGrant` returns the grant id saved by the interaction that is resuming. It does not reload a grant already stored on the session, so a later connection still shows consent.
- Public resource allowlist is `https://fsb-server.fly.dev/mcp`, `https://full-selfbrowsing.com/mcp`, and the harness `http://127.0.0.1:<port>/mcp`. Comparison ignores one trailing slash and a fragment.
- Cookie keys are not committed. `FSB_OIDC_COOKIE_KEYS` supplies them. An unset variable gets a random in-memory key so the local harness can start.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A grant hook that always returns undefined cannot finish consent**
- **Found during:** Task 2 (Provider, consent, and verifier)
- **Issue:** The resume path calls `loadExistingGrant` after Allow. Always returning undefined discarded the grant just saved, so the authorization code was never issued and consent looped.
- **Fix:** Return the grant saved on the current interaction result. A new authorization has no result yet, so it still returns undefined and renders consent again.
- **Files modified:** `deploy/fsb-server/src/oauth.ts`
- **Verification:** The consent test issues a token, then a second authorization still returns HTML containing `ff6b35`.
- **Committed in:** `36a3b57` (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** The hook still refuses a previously stored grant. The change is what lets the current consent complete.

## Known Stubs

- `deploy/fsb-server/src/oauth.ts` answers an authorized `GET /mcp` with `{ ok: true }`. That probe exists so the 401 tests can run. Plan 03 replaces it with the front door.

## Issues Encountered

None.

## User Setup Required

The live process must set `FSB_OIDC_COOKIE_KEYS`. The harness generates an ephemeral key when the variable is unset. No other external setup.

## Next Phase Readiness

Ready for 04-03. The verifier is exported for `requireBearerAuth`. Do not add `jose`. Do not fly deploy.

## Self-Check: PASSED

- FOUND: deploy/fsb-server/src/oauth.ts
- FOUND: deploy/fsb-server/src/consent.ts
- FOUND: deploy/fsb-server/test/oauth.test.ts
- FOUND: ea9cb86
- FOUND: 36a3b57
- FOUND: 5903ddc

## Verification

- `node --import tsx --test deploy/fsb-server/test/oauth.test.ts deploy/fsb-server/test/mount.test.ts` — 13 pass

---
*Phase: 04-remote-phone*
*Completed: 2026-12-02*
