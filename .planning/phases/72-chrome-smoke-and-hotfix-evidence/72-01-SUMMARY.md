---
phase: 72-chrome-smoke-and-hotfix-evidence
plan: 01
status: complete
requirements-completed: [SMOKE-03]
---

# A–K hotfix port

The production and test changes from the standalone hotfix branch were ported to the current base in `bfffd0a08`. The source branch remains available for item-by-item history.

Stack Overflow's opt-in redirect now runs in Chrome's isolated world with Fetch's same-origin mode. That binds the restriction to the native request and each redirect. Other bound requests keep their existing transport. The unit suite checks the native mode supplied by the opt-in and the retained manual default.

## Verification

- All 13 targeted suites passed, including the capability fetch, catalog, search, router, handler and readiness suites.
- `npm run validate:extension` passed. The write evidence gate reports 560 guarded writes and zero unrecorded activations.
- Catalog handler copies are byte-identical.

## Refreshed migration baseline

The offline trace on `bfffd0a08` recorded 1,166 call-making reads across 1,873 handler entries. Joining the call-making read slugs against the packaged readiness report retained all 1,166 as eligible. The SHA-256 of those unique slugs, sorted and newline-terminated, is `6f857e47882107f7afbc8d2338fbc1a2de70c45786f3d752e40fdbafadff44aa`. The 80% migration target is 933 operations. The trace was produced from `.context/api-audit/scripts/trace-compile.mjs` with a recording context and no vendor requests. Its candidate counts do not confer browser evidence.
