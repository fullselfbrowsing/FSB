---
phase: 01-device-test
plan: 01
subsystem: testing
tags: [node, websocket, tls, xcode, xcuitest, swift6, measurement]

requires: []
provides:
  - "A TLS WebSocket server and certificate in plain Node: startServer, checkAddress, selfSigned, pinOf"
  - "The result line: buildLine, buildMacLine, validateLine, counts, appendResult, readResults, inOrder, faultsIn, median, percentile90, LABELS"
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
  - "Each text key of value has a rule of its own in TEXT_RULES, so a line cannot hold a sentence even under an allowed key; only the fixture text of stable_key may hold a space"
  - "The runner pings every 25 seconds whenever it is connected, and the harness takes one that is silent for 90 seconds for gone, as the product's server does"
  - "What the runner says about launched_by, install_method, cable, build_variant or sitting is dropped; only the Mac's word is written"

patterns-established:
  - "A later plan enters its parts in ROWS and its cells in render.mjs together, and extends ALLOWED_FIELDS and TEXT_RULES in the same change"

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
| M2 `node --test spike/test/*.test.mjs` | 83 passed, 0 failed | about 8 s, 6 of them for the silent runner |
| M3 project, targets, scheme, no team | ok | 1.8 s |
| M4 simulator build | ok | 8.6 s clean, 1.2 to 7.2 s after |
| M5 device build, signing off | ok, no `CodeSign` step in the log | 6.5 s clean, 1.1 to 4.3 s after |
| M6 products: host id ends in `.xctrunner`, bundle 26.0, host 17.0, no `Frameworks` | ok | under 0.1 s |
| M9 `node spike/harness/render.mjs --check` | exit 0 | under 1 s |

The load average was about 15 at first and about 50 after the review. Node is 24.14.1. M1, M2 and M9 also passed on Node 20.19.0, and M2 on 20.20.2, from copies that were on this Mac already. Phase 3's CI job is still to come (D-50).

Two checks beyond the plan, both from scratch copies that were deleted afterwards:

- **The simulator.** The simulator `FSB Spike` was made (iPhone 17, iOS 27.3), used and shut down, and both apps were uninstalled. `testRun` passed in 5.2 s. A scratch test beside it saw `tapCount` go from 0 to 1, saw `SpikeTry` give only the exception's name, and read host, port, pin and token through `NSClassFromString("SpikeBuildConfig")` and its method `values`. The generated file compiles in Swift 6 mode. None of this is evidence for a row.
- **Planted faults.** 39 faults were planted one at a time in a copy of the harness. The tests noticed 37. One of the other two now has an assertion of its own (file rights after a second `prepare`). The last is the guard against symbolic link loops: without it macOS ends the walk by itself, so the test still passes. After the review 54 more were planted against its findings. Three were not noticed: two got an assertion, and the third showed a step that did nothing and is gone.

## Task Commits

1. **Task 1: failing tests** - `140979212` (test)
2. **Task 2: harness, renderer, import ban** - `bf3cc0bec` (feat)
3. **Task 3: the Xcode project and checks.mjs** - `2bfc1052f` (feat)
4. **Fix after rereading** - `26dfbc0df` (fix): the runner's own labels are dropped
5. **Contract** - `0dc4b1453` (docs): two rules written into SKELETON.md

After the review of this plan:

6. `9e0b1b598` (fix): identifiers inside longer words, a rule for each text key, no number that is not finite
7. `4d1c27c03` (fix): a line that was cut short, and two writers on one results file
8. `005d7d35b` (fix): "debugger not told", and no failed or simulated Mac step as an answer
9. `9ea735c4a` (fix): more ways to name the spike are caught
10. `3c8bf5717` (fix): strangers are bounded, a silent runner is noticed, every spelling of "all addresses" is refused
11. `26ea6739f` (fix): `prepare` repairs a key and a certificate that do not fit
12. `dfb61d3d9`, `c2945b43d` (test): the closed lists, the counting rule and the catalogue are pinned word for word
13. `96351736a` (refactor): one step less in `checkAddress`

## Deviations from Plan

### Auto-fixed issues

**1. [Rule 2 - Security] More addresses are refused than the plan names**
- `startServer` and `prepare` refuse every form of "all addresses" (`::`, `::ffff:0.0.0.0`, an absent host), not only `0.0.0.0`: Node listens everywhere when the host is absent. `validateLine` rejects IPv6 and hardware addresses besides IPv4.
- Committed in `bf3cc0bec`.

**2. [Rule 2 - Security] A stranger's connection is bounded**
- Before the token is checked a connection may send 64 KB in all and has 15 seconds. A failed hello never displaces the runner.
- Committed in `bf3cc0bec`. That version counted only the payload of data frames, so pings and empty fragments were free. Since `3c8bf5717` every byte counts.

**3. [Rule 2 - Correctness] Text in a line follows a rule for its key**
- The plan limits a string in `value` to 120 characters. A sentence fits in that, and the plan's own truth says that no line can hold one. The evidence holds single words, and a key of `value` holds a name unless it has a rule of its own.
- The first version (`bf3cc0bec`, and SKELETON.md in `0dc4b1453`) refused every space. Plan 03's `stable_key` sends `Row 250`, so its line could never have been written. SKELETON.md now names `inputs_before` and `inputs_after` as the exception (`9e0b1b598`).

**4. [Rule 1 - Bug] The runner could name its own labels**
- `buildLine` took a label from the runner when the harness had none. It is dropped now, and the line is refused as incomplete.
- Committed in `26dfbc0df`.

**5. [Rule 2 - Correctness] A runner that falls silent is gone**
- The rule "gone for 60 seconds" in SKELETON.md could not hold for a runner that iOS suspends, because its connection stays open. SKELETON.md now says that the runner pings every 25 seconds while it is connected, and that the harness drops a connection after 90 seconds without a byte.
- Committed in `3c8bf5717`.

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
- **The server, continued.** The runner must ping every 25 seconds for as long as it is connected, also while a long command runs. After 90 seconds without a byte `onClose` comes; a test sets another time with `silentAfterMs`. A handler must catch its own errors, a full disk in `appendResult` among them. `stop()` takes about two seconds at most.
- **A results file with a line that was cut short.** `appendResult` goes on after it. `readResults(file)` throws at it, and so does the table until somebody takes the line out by hand. `serve` and `collect` need `readResults(file, { skipBroken: true })`, or one torn line ends a sitting.
- **Labels.** `LABELS` in `results.mjs` holds the closed list of each harness field, for the check of a `wait` and of the flags.
- **Lines.** `buildLine(message, { labels, row, part, source })`, where `labels` must hold all five harness fields. `buildMacLine(entry, { lines, labels, flags })`, where `lines` are those of the file it goes to. `validateLine` gives a list of reasons, empty when the line is sound. `appendResult(file, line, { deviceRoot })` throws on an unsound line or a wrong folder and gives back the written line.
- **What the runner must send.** `os_build` as `24C64`, not the text of `operatingSystemVersionString`. Every flag as true or false. Every number 0 or more.
- **Value keys.** `ALLOWED_FIELDS` holds only `durations_ms`, `gesture`, `landed`, `route`, `target`, `times`, and `inputs_before` and `inputs_after` for plan 03. Plan 02 adds those of its commands. A key that holds text goes into `TEXT_RULES` with what it may hold, and `VALUE_STRING_KEYS` follows from that. The rule `NAME` takes small letters, digits, `_` and `:`. It does not fit `ALLOW`, `17.0`, a checksum or an error domain, so those keys need a rule of their own.
- **`prepare`** also gives `replaced`: true when an earlier certificate or token could not be kept. The command line then says that the runner must be built and installed again.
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

All files named above exist, and the commits are in `git log`. M1 to M6 and M9 were green in one pass after the last code change.

---
*Phase: 01-device-test*
*Completed: 2026-12-29*
