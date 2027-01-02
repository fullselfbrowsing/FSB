# Verified App APIs research summary

**Milestone** v1.4.0

**Audit date** 2026-12-01

**Planning baseline** `origin/main` at `1a9abc52d`

## Findings relevant to the roadmap

- The audit covered 129 services. Offline trace compilation produced 675 schema-valid candidates from 1,166 call-making reads. Those counts describe the December 1 snapshot. Phase 72 refreshes and pins the eligible baseline before any migration.
- The public smoke recorded 41 successes in 61 cases using Node with real handlers and a simulated fetch context. The hotfix also exercised the real fetch primitive against public Hacker News and Wikipedia endpoints in Node. Browser execution, CORS, and account-backed behavior need their own evidence.
- The original smoke mirrored an earlier response-size limit and collapsed multiple failure modes. The Chrome harness should call the same production path as MCP and record enough context to distinguish authentication, vendor conditions, routing, and parsing failures.
- Handler presence and compilation can both preserve mistakes. The audit found advertised reads that never call an endpoint, unverified endpoints with incorrect provenance, and login pages reported as empty successes. Search and readiness need one source of truth with policy precedence.
- The repository already has a versioned schema, bundled interpreter, fetch primitive, capability router, and code-path guard. Extend those components while keeping the existing recipe versions and handler rollback available.
- The current base includes the revised search snapshot loader from the v0.9.99 release. Test readiness labels against that implementation and regenerate or invalidate stale snapshots when the index shape changes.

## Phase 72 handoff

The A–K hotfix is available on the local branch `LakshmanTurlapati/fsb-api-hotfix-batch` at `b3785ba99`. Its quick-task summary is `.planning/quick/261201-jq6-fsb-api-hotfix-batch-items-a-k-from-cont/261201-jq6-SUMMARY.md` on that branch.

Review the commits separately from the milestone planning changes. On the hotfix branch, Stack Overflow's opt-in redirect follows the chain before validating the response origin. Enforce the restriction before redirected requests are sent or keep the operation unavailable. Confirm the hotfix in the installed extension. Use public reads to pin the baseline and authorized sessions for account-backed checks.

## Independent Phase 75 audit repairs

- Word and PowerPoint's recent and shared-file reads report `RECIPE_ENDPOINT_RETIRED` before executing any request. Fixtures confirm search readiness cannot advertise those operations as directly invocable. [Recent files](https://learn.microsoft.com/en-us/onedrive/developer/rest-api/api/drive_recent?view=odsp-graph-online) · [Shared files](https://learn.microsoft.com/en-us/graph/api/drive-sharedwithme?view=graph-rest-1.0)
- The retired Cloudflare firewall rules list has the same typed outcome. The existing ruleset capabilities remain available. [Cloudflare firewall rules upgrade](https://developers.cloudflare.com/waf/reference/legacy/firewall-rules-upgrade/)
- New Relic's current-user, organization, and account queries now declare the operation names the request selects. The handler suite checks the outgoing documents. Live New Relic verification remains pending.

## Source material

The workspace audit is under `.context/api-audit/`. Start with `MILESTONE-BRIEF-v2.md`, `REPORT.md` for the P0 list, and `REPORT-APPS.md` for the per-app smoke input candidates. The supporting research includes `research/PROPOSAL.md`, `PUBLIC-SMOKE.md`, `SPEC-CONFORMANCE.md`, and the draft schema and compiler output. Those are local research inputs. The tracked roadmap and requirements contain the scope and verification gates.
