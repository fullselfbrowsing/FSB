---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: Whole architecture
current_phase: 10
current_phase_name: One server
status: executing
stopped_at: Completed 10-02-PLAN.md
last_updated: "2026-12-11T23:07:38.025Z"
last_activity: 2026-12-11 -- Completed 10-02-PLAN.md
progress:
  total_phases: 10
  completed_phases: 8
  total_plans: 36
  completed_plans: 32
  percent: 80
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-01)

**Core value:** A coding agent completes a real cross-app task on the user's own Android phone over the existing FSB MCP contract, with the accessibility tree as the snapshot and the agent's round trip as the slow part.
**Current focus:** Phase 10 — One server

## Current Position

Phase: 10 (One server) — EXECUTING
Plan: 3 of 6
Status: Ready to execute
Last activity: 2026-12-11 -- Completed 10-02-PLAN.md
Progress: [█████████░] 89%

**Current Phase:** 10
**Current Phase Name:** One server
**Total Phases:** 10

## Performance Metrics

**Velocity:**

- Total plans completed: 30
- Average duration: —
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| — | — | — | — |
| 1 | 1 | - | - |
| 2 | 3 | - | - |
| 3 | 10 | - | - |
| 4 | 7 | - | - |
| 5 | 2 | - | - |
| 6 | 2 | - | - |
| 7 | 2 | - | - |
| 8 | 3 | - | - |

**Recent Trend:**

- Last 5 plans: —
- Trend: —

| Phase 08 P01 | 13min | 3 tasks | 12 files |
| Phase 08 P02 | 10min | 3 tasks | 14 files |
| Phase 08 P03 | 9min | 3 tasks | 7 files |
| Phase 10 P01 | 30min | 4 tasks | 108 files |
| Phase 10 P02 | 37min | 3 tasks | 6 files |

## Accumulated Context

### Decisions

- Milestone v1.0 covers the whole architecture. There is no v2. Do not drop the remote phone, parity, or distribution.
- Mode is YOLO. Do not stop for grey areas, plan approval, or checks only the owner can perform. Take the recommended decision.
- Log device gaps (Pixel, Samsung, a logged-in third-party app) and Fly-credential gaps, then continue. Do not delete the requirement.
- Do not push or open a pull request to fullselfbrowsing/FSB. All code stays in this repository.
- Design source is FSB PR #173, "While We Were Here." Tokens only. Not that PR's product behavior.
- Relay is the existing Fly app fsb-server. Do not create a Fly app. This run does not fly deploy.
- [Phase 10]: Plan 10-01: the vendored server is fsb-mcp-server 0.95.0 at 1a9abc52. The SDK pin the boundary check and the relay harness enforce is 1.32.2. bridge.ts is upstream text plus two stand-ins, and no phone can attach until plans 10-02 to 10-04 land.
- [Phase 10]: Until plan 10-03 lands, run the vendored suite with --test-force-exit. A red test in lan-listener.test.ts leaves a hub open and the runner otherwise never returns. The red tests are listed by name in 10-01-SUMMARY.md.
- [Phase 10]: OS-BASE and OS-DIFF stay open after plan 10-01. Later plans share both, and they are closed at the end of the phase.
- [Phase 10]: Plan 10-02: an authenticated phone socket is a slot of kind android in upstream's slots map, created only by _attachDevice in bridge.ts. It is never the default target, may send only answers and its own ping, and sits outside the extension pin. Sending to it is plan 10-03.
- [Phase 10]: A phone holds one of upstream's 16 browser slots. A phone that holds no slot is turned away with 1013 when slots plus extensions not yet named reach 16, the count the extension gate uses, so the hub never holds more browsers than a relay's roster lists.
- [Phase 10]: After plan 10-02 the vendored suite is 110 entries, 98 pass, 12 fail, all on the planned red list in 10-02-SUMMARY.md. It still needs --test-force-exit until plan 10-03. OS-SLOT and OS-DIFF stay open: plans 10-03 to 10-06 share them.

### Roadmap Evolution

- Phase 8 added: Wi-Fi pairing. Closes TS-LAN with a TLS listener the phone pins by certificate fingerprint, a Wi-Fi QR from pair --phone, and the Android allowlist for a private wss:// dial.
- Phase 8 decisions (2026-12-11): the Wi-Fi listener is on port 7227, because 7226 is the server's own HTTP and native host port. The certificate comes from an encoder in the vendored server, with no new dependency. When the computer's address changes the phone asks for a fresh code; there is no discovery.
- Phase 9 is session playback. It is built in another workspace (bilbao) and is a placeholder in this branch's roadmap. Do not plan or execute it here.
- Phase 10 added: One server. The vendored server moves to upstream 0.95.0, a paired phone becomes a third browser kind (android) chosen with the browser argument, the running server takes no phone flag, and pair_phone shows the pairing QR as an image in chat.

### Pending Todos

None yet.

### Blockers/Concerns

The v1.0 audit's open items are provider-backed task execution and FCM wiring. Production LAN closed in Phase 8 on automated and desktop interop evidence; on-device acceptance is open. Device and Fly account gaps are recorded separately. See .planning/v1.0-MILESTONE-AUDIT.md.

Phone state and a browser FSB install share ~/.fsb/bridge-auth.json, and an installed browser FSB server reads the file as invalid once the phone server has written to it. Present since Phase 2, found in Phase 8. The phone state needs its own file.

The signed release candidate in .context/release/ predates Phase 8 and needs a rebuild to carry Wi-Fi pairing.

## Deferred Items

| Category | Item | Status | Deferred At |
|----------|------|--------|-------------|
| *(none)* | | | |

## Session Continuity

Last session: 2026-12-11T23:07:38.020Z
Stopped at: Completed 10-02-PLAN.md
Resume file: None
