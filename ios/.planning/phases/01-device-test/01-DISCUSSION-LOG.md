# Phase 1: Device test - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md. This log preserves the alternatives considered.

**Date:** 2026-12-28
**Phase:** 1-Device test
**Mode:** auto. No question was put to the owner. Every choice below is the recommended option, taken from the approved plan, the requirements and the research of the same day.
**Areas discussed:** What the spike is made of; How it is driven; What counts as evidence; Public and private calls; The sharpened rows; The pairing-code route; How the phone half is run; Where the Mac half ends; The go or no-go

**Deviation from the workflow:** advisor mode was on (a profile file exists), which asks for one research agent per area. None was started. The profile is an unscored stub with no messages analysed, and the project research written the same day already compares the options for every area here (R1 to R12, D1, D7). A second pass would repeat it.

---

## What the spike is made of

| Option | Description | Selected |
|--------|-------------|----------|
| A hand-written Xcode project with a fixture app and a UI-test bundle | No generator, no library. The fixture app gives known targets and checks its own secure field | yes |
| A project made by a generator | Faster to write, but a new tool needs the owner's approval | |
| A UI-test bundle alone, driving only other people's apps | Less to build, but no exact read-back for typing and no known list for the ref check | |

**Choice:** the first. `[auto] Spike shape -> hand-written project, fixture app plus runner (recommended default)`
**Notes:** the fixture app's own check of the secure field replaces the research's "sign-in to a test account", which would have needed an outside account.

## How it is driven

| Option | Description | Selected |
|--------|-------------|----------|
| The runner dials a Node harness on the Mac over a pinned TLS WebSocket, and also logs to its own container | The product's direction and socket type, so S13 measures the real thing | yes |
| Results only in a file, fetched by `devicectl` | No network code in the spike, but S13 would go unmeasured and nothing could be commanded live | |
| Run from Xcode and read the test log | Easiest, but it is not the shipped shape: a cable and a debugger are attached | |

**Choice:** the first, with the file as the fallback for long rows. `[auto] Driving the spike -> dial-out harness (recommended default)`

## What counts as evidence

| Option | Description | Selected |
|--------|-------------|----------|
| Only the shipped-shape build, started from its icon with no cable, on the owner's iPhone; every row carries its evidence fields | The research's rule (R10) | yes |
| Any run on the phone | Simpler, but a runner that works from Xcode can exit from its icon | |
| Simulator rows where the phone is not to hand | This is what the Android spike did, and its phases later failed on a real phone | |

**Choice:** the first. `[auto] Evidence -> shipped shape only, simulator labelled not evidence (recommended default)`

## Public and private calls

| Option | Description | Selected |
|--------|-------------|----------|
| Public first; private only where a row asks or the public call fails; each behind a probe; written from Apple's headers | Follows `ios/AGENTS.md` | yes |
| Copy iCTRL's private paths | Fastest, but a copy needs the owner's approval (O10) | |
| Public only | Leaves S4's private read and S16 unanswered | |

**Choice:** the first. `[auto] Private calls -> probe-gated, own code (recommended default)`

## The sharpened rows

| Option | Description | Selected |
|--------|-------------|----------|
| Take R1 to R12 as the roadmap applied them | S17 added; S7 a stop with a 20 of 20 bar; S8 at two fixed times plus a third as a note; S1 in five starts; S11, S12 and S16 extended | yes |
| The approved plan's sixteen rows as first written | Less to measure, but it leaves out acting, system surfaces and the typing fault's timing | |

**Choice:** the first. `[auto] Rows -> as sharpened by research (recommended default)`
**Notes:** S7's bar and the approval-channel stop are proposals the owner accepts or declines (O2).

## The pairing-code route

| Option | Description | Selected |
|--------|-------------|----------|
| Phase 1 picks and tries the route: shared state, then a one-time-token link, then loopback | The approved plan's route (the Mac passes the code at launch) is the one reported to fail on iOS 27 | yes |
| Leave it to Phase 3 | Phase 3 would start with its first design choice unmade | |

**Choice:** the first. `[auto] Pairing-code route -> chosen and tried in Phase 1 (recommended default)`

## How the phone half is run

| Option | Description | Selected |
|--------|-------------|----------|
| Two attended sittings around one unattended eight-hour run, starting from a restart | Uses the owner's time once where it can, and puts S8's first run inside ten minutes of a restart | yes |
| One long sitting | Cannot hold the eight-hour row or the late typing run | |
| Rows as they come | Risks repeating restarts and prompts | |

**Choice:** the first. `[auto] Sittings -> attended, unattended, attended (recommended default)`

## Where the Mac half ends

| Option | Description | Selected |
|--------|-------------|----------|
| Builds for simulator and device (signing off), a full simulator run labelled not evidence, tooling tested, a runbook for the owner, then stop | Nothing touches the phone or the owner's Apple account | yes |
| Also register the App IDs and sign, ready to install | Saves a step later, but acts on the owner's account before the owner has agreed the ids | |

**Choice:** the first. `[auto] Mac half exit -> stop before any signing (recommended default)`

## The go or no-go

| Option | Description | Selected |
|--------|-------------|----------|
| DT-GO's five stop rules, unchanged; a failed S11 moves approvals into the app | As the requirements state | yes |
| Add "no approval channel works" as a sixth stop | The research's proposal; it changes a requirement, so it is the owner's (O2) | |

**Choice:** the first. `[auto] Stop rules -> DT-GO as written (recommended default)`

---

## Claude's Discretion

- Project and file layout, command names, the result JSON shape.
- The fixture app's screens, beyond the targets D-05 lists.
- How private selectors are found and probed.
- The measurement table's columns.
- A hand-written WebSocket server, or `ws` borrowed by path from `mcp/`.

## Deferred Ideas

- Pinning against the real server listener: Phase 3.
- The projector and refs in Swift: Phase 4.
- On-phone disk image mount: Phase 13.
- An iOS CI job: Phase 3.
- Pausing when the owner uses the phone: Phase 5's discussion.
