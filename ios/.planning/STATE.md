---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: FSB for iPhone
current_phase: 1
current_phase_name: Device test
status: executing
stopped_at: Plan 01-04 done
last_updated: "2027-01-01T10:51:14.000Z"
last_activity: "2027-01-01 -- Plan 01-04 done: gestures by both routes, a path of five points, fifteen keys, typing in four fields by four methods"
progress:
  total_phases: 14
  completed_phases: 0
  total_plans: 12
  completed_plans: 4
  percent: 0
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-28)

**Core value:** A coding agent completes a real cross-app task on the user's own iPhone over the existing FSB MCP contract, with the same tools, refs and guardrails as on Android.
**Current focus:** Phase 1: Device test

## Current Position

Phase: 1 of 14 (Device test)
Plan: 4 of 12 in current phase
Status: Executing (Mac half)
Last activity: 2027-01-01 -- Plan 01-04 done: gestures by both routes, a path of five points, fifteen keys, typing in four fields by four methods

Progress: [░░░░░░░░░░] 0%

**Current Phase:** 1
**Current Phase Name:** Device test
**Total Phases:** 14

Phase 1 is not started. Nothing has been run on an iPhone, on a simulator or in a build, and no app code exists. Phase 1 ends in the owner's go or no-go. No work on Phases 2 to 14 begins before the owner says go, whatever auto-advance is set to.

## Performance Metrics

**Velocity:**

- Total plans completed: 0
- Average duration: -
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**

- Last 5 plans: none yet
- Trend: none yet

*Updated after each plan completion*

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table. Made so far:

- Owner, 2026-12-28: the plan in `sources/architecture.md` is approved, with fourteen phases whose numbers and names are fixed.
- An XCUITest runner that lives on the phone, beside a normal app. Phase 1 decides whether it stands.
- A second phone kind, `ios`, on the one server. No new protocol and no new tools.
- The runner owns the socket and everything that touches the screen. It dials out and never listens.
- Sideload only, development signing only. The owner's team never signs for the public.
- No outside library is assumed. The owner is asked before one is added or outside code is copied.
- Our own KDBX codec. Logic is ported from Kotlin, and shared JSON vectors keep the two phones in step.
- Deployment target iOS 26.0, checked first on iOS 27. Xcode 27.3, Swift 6 language mode.
- Nothing is used outside tests before Phase 6 is done.
- GSD settings copied from Android: standard granularity, mvp mode, sequential plans, deep code review.
- Roadmap, 2026-12-28: the supervisor, Stop and the standing notification are in Phase 3, with a stub app and a plain QR screen. Own-app refusal and the app list are in Phase 4. Pause, the lease and the reply sentences are in Phase 5. Restart help is in Phase 7. Phase 3 is planned as a Mac half and a phone half. Phone-free plans go between device plans, never beside one.

### Open Questions

- Every device behaviour: S1 to S17, answered by Phase 1 on the owner's iPhone.
- The owner's decisions O1 to O39 in `research/SUMMARY.md`. Due first: O1 to O6 and O9 for Phase 1, with O2 before the phone half starts. ROADMAP.md lists the rest under each phase.
- The research files' disagreements D1 to D17. ROADMAP.md names the phase that settles each.
- Whether Phase 12 is built (DT-S05), and whether Phase 13 gets a go (its own device questions).
- The research recommendations R1 to R41: six are applied only in part (R3, R16, R24, R31, R32, R35), and the owner can decline any of them.
- Nine requirement placements were a judgement and can be moved. They are listed under "Coverage" in ROADMAP.md.

### Pending Todos

None yet.

### Blockers/Concerns

- Phase 1, phone half: it needs the owner's iPhone with its model and iOS version stated, Developer Mode on, and an Apple ID signed in to Xcode on this Mac. The Mac has no code-signing identity today: `security find-identity -v -p codesigning` listed 0 valid identities on 2026-12-28. The one identity the keychain does hold is a device-management certificate, not a signing one. `devicectl` knows no iPhone. Nothing is installed on the phone until the owner says it is ready.
- Phase 1, Mac half: not blocked. An iOS 27.3 simulator runtime is installed, so the download step in the approved plan is not needed.
- `auto_advance` is on in config.json. The end of Phase 1 is a stop for the owner, not a step to advance through.
- Typing through XCTest on iOS 27 has no fix from Apple as of 2026-12-28. It is a stop rule (S8).
- Phases 6, 8, 11 and 13 need research before planning, and Phase 12 does if it is built.

## Deferred Items

Items acknowledged and carried forward from previous milestone close:

| Category | Item | Status | Deferred At |
|----------|------|--------|-------------|
| *(none)* | | | |

## Session Continuity

Last session: 2026-12-29T01:59:25.206Z
Stopped at: Phase 1 context gathered
Resume file: .planning/phases/01-device-test/01-CONTEXT.md
