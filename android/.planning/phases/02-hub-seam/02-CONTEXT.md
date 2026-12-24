# Phase 2: Hub seam - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

Vendor `fsb-mcp-server` 0.11.5 into `vendor/fsb/` and teach the loopback hub to accept an authenticated phone socket. This phase does not build the Kotlin app, does not deploy to Fly, and does not open a pull request against `fullselfbrowsing/FSB`.

</domain>

<decisions>
## Implementation Decisions

### Clone
- **D-01:** Copy `main` at `39dc1941b3bfc28ce796c2fc23470765ae4c55e8` into `vendor/fsb/`. Preserve `mcp/`, `extension/ai/tool-definitions.js`, and `scripts/` so the clone's relative paths still resolve. Do not vendor `extension/content` or the showcase app.
- **D-02:** After the copy, delete `vendor/fsb/.git`, set `"private": true`, strip npm-publish workflows, and write `vendor/fsb/UPSTREAM.md` with the SHA and the sentence "Do not push this tree to fullselfbrowsing/FSB." Leave no remote pointing at that repo.
- **D-03:** Stay on `@modelcontextprotocol/sdk@1.29.0`. Do not run the v1-to-v2 codemod. v2 packages are a later relay front door, not this phase.

### Hub seam
- **D-04:** The hub constructor still throws `BRIDGE_NON_LOOPBACK_BIND` for any non-loopback bind. Do not add a `host: '0.0.0.0'` option.
- **D-05:** Accept an `fsb-device://<deviceId>` origin. Keep the Chrome slot. `deviceClients` is a map. The server stamps `device` at `agent:register`. A client-supplied or phone-supplied `device` is ignored.
- **D-06:** A device socket authenticates before any forward `mcp:*` traffic. A wrong secret receives no snapshots and no relay state that names other devices.
- **D-07:** The cable-free path is a separate authenticated listener that injects an already-authenticated socket. It is not a second bind of the hub and not the Fly relay. Finish it in this phase.

### Phone surface
- **D-08:** `--phone` hides the ten tools with no phone meaning and does not advertise Phase 4–6 tools. Hidden means absent, not a fake success. `selector: "e5"` resolves as a ref. `get_dom_snapshot` honors its advertised element cap.
- **D-09:** The terminal QR expires in 60 seconds and is single-use. A fake socket can complete the exchange in a test. Do not log the secret. Do not conflate this QR with ADB wireless-debugging pairing.

### Claude's Discretion
- Exact file split inside `vendor/fsb/mcp/src/` for the listener and the device map, as long as the loopback constructor still throws.
- How the QR is rendered, as long as `qrcode` terminal mode is used and no native canvas dependency is added.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

- `.planning/ROADMAP.md` — Phase 2 goal and success criteria
- `.planning/REQUIREMENTS.md` — TS-BRIDGE, TS-LAN, TS-SDK-PIN, TS-REPO, TS-QUEUE-OWNERSHIP, TS-TOOL-SURFACE, TS-DEFECTS
- `.planning/PROJECT.md` — repo boundary and hub lock
- `.planning/research/SUMMARY.md` — Phase 2 exit criteria
- `.planning/sources/architecture.md` — the file-anchored bridge seam table

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `spike/` is a measurement harness. Do not import it from `vendor/fsb/`.

### Established Patterns
- Node built-ins and `node --test` for new tests. No Jest. No npm install of a second test runner.
- A missing device is a log, not a blocker. This phase's tests are fake sockets and must not need a phone.

### Integration Points
- The phone app in Phase 3 will dial `ws://127.0.0.1:7225` through `adb reverse`. This phase proves that socket with a fake client.

</code_context>

<specifics>
## Specific Ideas

No specific requirements beyond the locked seam. Do not create a new Fly app. Do not push to `fullselfbrowsing/FSB`.

</specifics>

<deferred>
## Deferred Ideas

- Kotlin AccessibilityService, projector, and safety rails — Phase 3.
- OAuth, both wire shapes, and `fsb-server` mount — Phase 4.
- PR #173 visual language — Phase 3, with the first real screen.

</deferred>

---
*Phase: 02-hub-seam*
*Context gathered: 2026-12-02*
