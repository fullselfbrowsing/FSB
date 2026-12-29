---
phase: 01-device-test
plan: 01
subsystem: testing
tags: [node, websocket, tls, xcode, xcuitest, swift6, measurement]

requires: []
provides:
  - "A TLS WebSocket server and certificate in plain Node: startServer, checkAddress, selfSigned, pinOf"
  - "The result line: buildLine, buildMacLine, validateLine, counts, appendResult, readResults, inOrder, faultsIn, median, percentile90"
  - "ROWS, COMMANDS (56 names) and P_CHECKS in rows.mjs"
  - "The renderer and spike/MEASUREMENTS.md with seventeen rows, all Not checked"
  - "The import ban, spike/check.mjs"
  - "run.mjs prepare: identity, token and the generated Swift config"
  - "A hand-written Xcode project that builds for the simulator and for a device with signing off, and checks.mjs m3 to m6"
  - "DEVICE-GAP.md with P0 to P18, all open"
affects: [01-02, 01-03, 01-04, 01-05, 01-06, 01-07, 01-08, 01-12]

tech-stack:
  added: []
  patterns:
    - "Every closed list of the wire contract sits in results.mjs or rows.mjs, and validateLine refuses the rest"
    - "MEASUREMENTS.md is written only by the renderer, and --check fails on a hand edit"
    - "A command line runs only when its file is started directly, so tests import the functions"

key-files:
  created:
    - ios/spike/harness/cert.mjs
    - ios/spike/harness/wss.mjs
    - ios/spike/harness/results.mjs
    - ios/spike/harness/rows.mjs
    - ios/spike/harness/run.mjs
    - ios/spike/harness/render.mjs
    - ios/spike/harness/checks.mjs
    - ios/spike/check.mjs
    - ios/spike/MEASUREMENTS.md
    - ios/spike/FSBSpike.xcodeproj/project.pbxproj
    - ios/spike/App/FixtureApp.swift
    - ios/spike/Runner/RunTest.swift
    - ios/spike/Runner/SpikeTry.m
    - ios/DEVICE-GAP.md
  modified:
    - ios/AGENTS.md
    - ios/.planning/phases/01-device-test/SKELETON.md

key-decisions:
  - "An answer of status error or refused meets the counting rule but does not fill a row: the row stays Not checked and the line stands under Taken another way"
  - "Text in a line is one word everywhere, so a line cannot hold a sentence even under an allowed key"
  - "What the runner says about launched_by, install_method, cable, build_variant or sitting is dropped; only the Mac's word is written"

patterns-established:
  - "A later plan enters its parts in ROWS and its cells in render.mjs together, and extends ALLOWED_FIELDS and VALUE_STRING_KEYS in the same change"

requirements-completed: []

duration: 16min
completed: 2026-12-29
---

# Phase 1 Plan 01: Harness, table and project Summary

**The Mac side of the measurement path exists and is tested: a pinned TLS WebSocket server in plain Node, result lines that cannot count unless they were taken the shipped way, a table that still reads "Not checked" seventeen times, and a hand-written Xcode project that builds for the simulator and for a device with signing off.**

No phone was contacted, nothing was signed with a team, nothing was installed with a package manager, and no requirement is answered by this plan.

## Performance

- **Duration:** 16 min
- **Started:** 2026-12-29T17:28:34Z
- **Completed:** 2026-12-29T17:44:52Z
- **Tasks:** 3 of 3
- **Files:** 28 created, 2 changed, all under `ios/`

## Accomplishments

- `node spike/harness/render.mjs` writes `spike/MEASUREMENTS.md` with S1 to S17, each "Not checked", and three open choices for Phase 3.
- `validateLine` and `counts` hold the wire contract and the counting rule. A test changes each condition in turn and sees the line stop counting.
- `spike/check.mjs` fails on an import, a path, a project name or a symbolic link that leads into the spike, and on a team id inside it.
- The project's `testRun` launches the fixture, taps `tapButton` and returns.

## What was measured on this Mac

| Check | Result | Time |
|---|---|---|
| M1 `node spike/check.mjs` | exit 0 | under 1 s |
| M2 `node --test spike/test/*.test.mjs` | 70 passed, 0 failed | about 2 s |
| M3 project, targets, scheme, no team | ok | 1.8 s |
| M4 simulator build | ok | 8.6 s clean, 1.2 to 2.3 s after |
| M5 device build, signing off | ok, no `CodeSign` step in the log | 6.5 s clean, 1.1 to 2.1 s after |
| M6 products: host id ends in `.xctrunner`, bundle 26.0, host 17.0, no `Frameworks` | ok | under 0.1 s |
| M9 `node spike/harness/render.mjs --check` | exit 0 | under 1 s |

The load average was about 15. Node is 24.14.1; nothing here has run on Node 20 (D-50).

Two checks beyond the plan, both from scratch copies that were deleted afterwards:

- **The simulator.** The simulator `FSB Spike` was made (iPhone 17, iOS 27.3), used and shut down, and both apps were uninstalled. `testRun` passed in 5.2 s. A scratch test beside it saw `tapCount` go from 0 to 1, saw `SpikeTry` give only the exception's name, and read host, port, pin and token through `NSClassFromString("SpikeBuildConfig")` and its method `values`. The generated file compiles in Swift 6 mode. None of this is evidence for a row.
- **Planted faults.** 39 faults were planted one at a time in a copy of the harness. The tests noticed 37. One of the other two now has an assertion of its own (file rights after a second `prepare`). The last is the guard against symbolic link loops: without it macOS ends the walk by itself, so the test still passes.

## Task Commits

1. **Task 1: failing tests** - `140979212` (test)
2. **Task 2: harness, renderer, import ban** - `bf3cc0bec` (feat)
3. **Task 3: the Xcode project and checks.mjs** - `2bfc1052f` (feat)
4. **Fix after rereading** - `26dfbc0df` (fix): the runner's own labels are dropped
5. **Contract** - `0dc4b1453` (docs): two rules written into SKELETON.md

## Deviations from Plan

### Auto-fixed issues

**1. [Rule 2 - Security] More addresses are refused than the plan names**
- `startServer` and `prepare` refuse every form of "all addresses" (`::`, `::ffff:0.0.0.0`, an absent host), not only `0.0.0.0`: Node listens everywhere when the host is absent. `validateLine` rejects IPv6 and hardware addresses besides IPv4.
- Committed in `bf3cc0bec`.

**2. [Rule 2 - Security] A stranger's connection is bounded**
- Before the token is checked a connection may send 64 KB at most and has 15 seconds. A failed hello never displaces the runner.
- Committed in `bf3cc0bec`.

**3. [Rule 2 - Correctness] Text in a line is one word**
- The plan limits a string in `value` to 120 characters. A sentence fits in that, and the plan's own truth says that no line can hold one. A space in `value` or in the evidence is now refused.
- Committed in `bf3cc0bec`, and in SKELETON.md in `0dc4b1453`.

**4. [Rule 1 - Bug] The runner could name its own labels**
- `buildLine` took a label from the runner when the harness had none. It is dropped now, and the line is refused as incomplete.
- Committed in `26dfbc0df`.

### Additions

- `spike/test/lines.mjs` holds the sample messages that two test files share. `results.mjs` also exports `inOrder`, `faultsIn` and `holdsIdentifier`; `wss.mjs` also exports `checkAddress`.
- `AGENTS.md` got a line for `checks.mjs m3 m4 m5 m6` as well, because that file asks for each command in the change that makes it work.
- One assertion was added to a Task 1 test in Task 2 (file rights after a second `prepare`). No assertion was changed or removed.
- `check.mjs` also catches `DevelopmentTeam`, the name Xcode writes beside a target when somebody signs in.

**Impact on plan:** no scope was added beyond the three tasks.

## Issues Encountered

- `xcodebuild` makes empty folders under `spike/FSBSpike.xcodeproj/project.xcworkspace/`. Git does not see them.
- `xcodebuild -list` shows a second scheme, `FSBSpike`, that Xcode makes by itself. Only `FSBSpikeRunner` is in the repository.

## What the next plan needs to know

- **The server.** `startServer({ host, port, key, cert, token, onHello, onMessage, onClose })` gives `{ port, send, closeRunner, stop }`. `onHello(hello)` gets `{ cmd, run, rseq, evidence }` without the token. `onClose({ run, replaced })` comes once for each runner, and before the new hello when a newer runner takes the place. The older one is closed with 4001. `send(object)` gives false when no runner is there.
- **Lines.** `buildLine(message, { labels, row, part, source })`, where `labels` must hold all five harness fields. `buildMacLine(entry, { lines, labels, flags })`, where `lines` are those of the file it goes to. `validateLine` gives a list of reasons, empty when the line is sound. `appendResult(file, line, { deviceRoot })` throws on an unsound line or a wrong folder and gives back the written line.
- **What the runner must send.** `os_build` as `24C64`, not the text of `operatingSystemVersionString`. Every flag as true or false. Every number 0 or more.
- **Value keys.** `ALLOWED_FIELDS` holds only `durations_ms`, `gesture`, `landed`, `route`, `target` and `times` so far. Plan 02 adds those of its commands.
- **Parts that are there already.** S1 `start`, `image_mount`, `journal`; S2 `cable`, `app_switch`, `lock`, `low_power`; S8 `early`, `late`, `after_eight_hours`; S15 `remount_no_cable`, `connection`. Plans 06 and 07 list some of these again. A test fails when a part is entered twice in one row.
- **`sim` in `COMMANDS`** is a list of statuses, for example `['value', 'no_call_found']`.
- **Notes.** `notes.json` maps a row id, or `meta`, to a list of `{ "part": <word or null>, "text": <text> }`. The renderer stops on an unknown row id.
- **The simulator `FSB Spike` exists** and is shut down. M7 will find it and need not make it.
- **An exit 0 of `check.mjs` says nothing about a bare team id or an address.** Plan 07 adds that search.

## User Setup Required

None.

## Next Phase Readiness

Ready for plan 02. Nothing blocks it.

## Self-Check: PASSED

All files named above exist, and the five commits are in `git log`. M1 to M6 and M9 were green in one pass after the last code change.

---
*Phase: 01-device-test*
*Completed: 2026-12-29*
