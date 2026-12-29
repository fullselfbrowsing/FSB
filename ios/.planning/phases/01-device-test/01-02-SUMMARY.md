---
phase: 01-device-test
plan: 02
subsystem: testing
tags: [node, swift6, xcuitest, websocket, simulator, script-engine, measurement]

requires:
  - "01-01: the TLS server, the result line, the renderer, prepare and the Xcode project"
provides:
  - "run.mjs serve and stop: a script engine with the steps cmd, wait, tell and goto, strict in the rehearsal and lenient in a sitting"
  - "tells.mjs: the 22 sentences of SKELETON.md"
  - "test/stand-in.mjs: a runner without a phone, for the tests of every later step kind"
  - "The runner: BuildConfig, Wire, Journal, Commands, Evidence, Probes and eleven built commands"
  - "checks.mjs m7 (the command set on the simulator) and m8 (a start without Xcode, from the generated config, to a harness that comes later)"
affects: [01-03, 01-04, 01-05, 01-06, 01-07, 01-08, 01-09, 01-10, 01-11, 01-12]

tech-stack:
  added: []
  patterns:
    - "A step kind is one entry in STEP_KINDS (key, needs, may, run), and each of its keys has a rule in KEYS"
    - "A runner command is one case in Commander.perform and one entry in CommandName.arguments; what is not in that table is refused and not executed"
    - "Every private Apple call goes through probe(), and makeApp() is the only place that makes an app object"
    - "A minimum count is one entry in MINIMUMS of checks.mjs and is no evidence"

key-files:
  created:
    - ios/spike/harness/tells.mjs
    - ios/spike/harness/scripts/smoke.json
    - ios/spike/test/serve.test.mjs
    - ios/spike/test/stand-in.mjs
    - ios/spike/Runner/BuildConfig.swift
    - ios/spike/Runner/Wire.swift
    - ios/spike/Runner/Journal.swift
    - ios/spike/Runner/Commands.swift
    - ios/spike/Runner/Evidence.swift
    - ios/spike/Runner/Probes.swift
  modified:
    - ios/spike/Runner/RunTest.swift
    - ios/spike/harness/run.mjs
    - ios/spike/harness/results.mjs
    - ios/spike/harness/render.mjs
    - ios/spike/harness/checks.mjs
    - ios/spike/test/client.mjs
    - ios/spike/test/render.test.mjs
    - ios/spike/test/results.test.mjs
    - ios/AGENTS.md
    - ios/.planning/phases/01-device-test/SKELETON.md

key-decisions:
  - "A start that comes between the steps is kept for the next step, so a wait right after a tell or a launch is met by the start it asked for"
  - "A line of the runner that no connection took goes out again after the next hello, and the harness writes each run and rseq once"
  - "The runner pings every 25 seconds on the socket's own queue and drops a connection after two pings without an answer"
  - "A runner without a config ends its process with the text no build config, because record(_:) swallows every failure of the test"

requirements-completed: []

duration: 67min
completed: 2026-12-29
---

# Phase 1 Plan 02: The walking skeleton Summary

**One command starts the runner on the simulator. It dials the harness over a pinned TLS WebSocket, says hello with its evidence, reads a tree, presses a button that counts the press itself, survives a failure made on purpose, and stops. A second check does the same with no Xcode attached, from the generated config, to a harness that opens its port 20 seconds later.**

No phone was contacted, nothing was signed with a team, nothing was installed with a package manager, and no requirement is answered by this plan. `spike/MEASUREMENTS.md` still shows seventeen "Not checked" rows.

## Performance

- **Duration:** 67 min, with other work on this Mac at a load average between 200 and 580
- **Started:** 2026-12-29T18:35:34Z
- **Completed:** 2026-12-29T19:42:48Z
- **Tasks:** 3 of 3
- **Files:** 10 created, 10 changed, all under `ios/`

## What was measured on this Mac

| Check | Result | Time |
|---|---|---|
| M1 `node spike/check.mjs` | exit 0 | under 1 s |
| M2 `node --test spike/test/*.test.mjs` | 137 passed, 0 failed, on Node 24 and on Node 20.20.2 | 45 s |
| M3, M4, M5, M6 | ok | 3.8 s, 6.0 s, 3.1 s, 0.1 s |
| M7 `checks.mjs m7`, the smoke script | ok, 12 lines | 104 s, 54 s and 67 s in three runs |
| M8 `checks.mjs m8` | ok, 5 lines | 81 s and 106 s in two runs, 20 s of it the pause before the harness starts |
| M9 `render.mjs --check` | exit 0 | under 1 s |

What the simulator answered. None of it is evidence for a row:

| | M7, started by `xcodebuild` | M8, started by `simctl launch` |
|---|---|---|
| `start_method`, `config_source` | `xcodebuild`, `environment` | `bare`, `generated` |
| Dials until the hello | 1 | 4 |
| `session_identifier_present`, `report_results_to_ide` | true, true | false, false |
| `screen_recording_active` | false | false |
| `interruption_handler_off` | true | true |

In M7 `read_tree` saw 9 nodes down to depth 7, `act_series` landed 1 of 1, `wrong_pin_check` was refused, and after `fail_on_purpose` (2 issues) the runner still answered `sleep` and `stop`. Both recording defaults are set in `class func setUp()`, before the test.

Three checks beyond the plan:

- **A connection that goes silent.** The real runner was put behind a scratch proxy that stopped passing bytes during `sleep` with 60 seconds. The runner pinged while the command ran, gave the connection up after two pings without an answer, and was back on a new one 29 seconds after the silence began. The answer arrived once, and `wire_report` said one reconnect.
- **No config.** A start with neither the environment nor the generated file ends with `no build config` and a failed test.
- **Planted faults.** 41 faults were planted one at a time in a copy of the harness. The tests missed seven of them at first. Four new tests and two sharper assertions close these holes, and all seven were noticed when they were planted again. No fault was found in the engine itself.

## Task Commits

1. **Task 1: the script engine, the stand-in and M7**
   - `252120fe1` (test): failing tests
   - `4cdcf7ae0` (feat): the table leaves out a line that was cut short
   - `d907719ed` (feat): `serve` and `stop`
   - `9c0ee9dff` (feat): M7, which fails until the runner dials
2. **Task 2: the runner** - `2f17978ec` (feat)
3. **Task 3: M8** - `a743e23be` (feat)
4. **Commands in `AGENTS.md`** - `97cbf58d9` (docs)
5. **Holes in the tests** - `d8f61f6dd` (test)

## Deviations from Plan

### Two corrections to SKELETON.md

1. **A start that is quicker than its `wait`.** By the letter of the contract, a start that came while a `tell` or a `mac` `launch` was still running took the lost runner's place, and the `wait` after it then waited in vain. It is now kept for the next step. A `wait` judges it as if it came then. A command or the end of the script goes by the old rule. The text also says that a runner still connected when a `wait` without `allow_running` opens is sent `stop`. This touches plans 07 to 11.
2. **A line that was cut short.** The renderer, `verdict.mjs` and `collect` leave it out, and the head of the table says how many there were and in which file. This touches plans 06, 07 and 12.

### Auto-fixed issues

**1. [Rule 2 - Correctness] Lines are not lost with a connection.** The plan has the runner send each answer once. A line that no connection took now goes out after the next hello, and the harness writes each `run` and `rseq` once.

**2. [Rule 2 - Correctness] A line that the disk does not take is kept.** `serve` tries it again before the next one. What was never written is printed at the end, and the exit code is 1.

**3. [Rule 2 - Correctness] Results of a sitting must lie in `spike/results/`.** The plan refuses only the opposite, a rehearsal among the device results. Both now exit 2.

**4. [Rule 1 - Bug] The ids of commands go on across the folder.** They continue after the highest id in all files beside the results file, because one runner can say hello in two of them.

**5. [Rule 1 - Bug] `no build config` ends the process.** `record(_:)` swallows a failure, so a plain `XCTFail` would have let the test pass.

**6. [Rule 1 - Bug] An interrupted check cleans up.** Ctrl-C during the 20-second pause of M8 was ignored, because no child process ran then. The check now starts nothing more, fails and removes what it made.

### Additions

- `serve` has a sixth option without a flag, `print`, for the tests. The plan names five.
- `run.mjs` exports `GENERATED_FILE`, so that M8 removes the file that `prepare` wrote and no other.
- M7 and M8 also check `start_method`, `config_source` and that no line was sent while XCTest recorded the screen.
- `render.mjs`, `client.mjs`, `render.test.mjs`, `results.test.mjs` and `AGENTS.md` changed although the plan does not list them. The first four carry the rule for lines that were cut short and the longer patience of the test client.

**Impact on plan:** no scope was added beyond the three tasks.

## Issues Encountered

- After M8 the simulator build in the scratch folder still holds the generated config of that run. The environment wins over it, and M7 checks `config_source`. The next M4 builds without it.
- `m7 --script rehearsal` fails until plan 03 writes `scripts/rehearsal.json`.

## What the next plans need to know

**Exports that plans 06 and 07 build on**

- `run.mjs`: `prepare`, `serve(options)` (gives the exit code), `stop({ pidFile })`, `UsageError` (exit 2), `GENERATED_FILE`. The class `Sitting` is not exported. A new step kind (`mac`, `ask`, `observe`) is an entry in `STEP_KINDS` whose `run(sitting, step)` gives a label to go to or nothing, with a rule in `KEYS` for each new key. `COMMON_KEYS` is the place for `only_if`. `sitting.writeMac(entry, labels)` writes a line with no runner behind it, and `sitting.until(isDone, deadline)` is the one way to wait, because `stop` ends it.
- `test/stand-in.mjs`: `startSitting(t, { script, sitting, onSay, ...options })` gives `{ code, options, printed, said, lines(), runner(more), sawHello(runner) }`. `StandIn` has `dial`, `drop`, `send`, `got`, `names`, `received`, `stopped`, `answers`. `optionsFor`, `until` and `pause` are there too.
- `checks.mjs` exports nothing. Its tables are `SCRIPTS`, `MINIMUMS` and `MAY_ANSWER`.

**A new runner command (plans 03 to 06)** needs a case in `Commander.perform`, its arguments in `CommandName.arguments`, its value keys in `ALLOWED_FIELDS`, a rule in `TEXT_RULES` for each key that holds text, and a minimum in `MINIMUMS` where SKELETON.md names one. Every argument in the table must be sent. An optional one needs a change to `Request.checked()`. A command that runs long must look at `wire.isStopWaiting`. The record of the Local Network alert goes into the loop of `testRun` that wakes once a second until the first hello.

**What "gone for 60 seconds" means for a step in hand**

- The 60 seconds of `lostAfterS` count from the drop, not from the last word.
- A runner that closes its connection is lost 60 seconds later. The step in hand then ends with `no_answer`.
- A runner that falls silent, because iOS suspended it, is dropped after 90 seconds without a byte and is lost 60 seconds after that, so after 150 seconds.
- A step with the usual 60 seconds has ended with `no_answer` long before. The steps after it are sent into the dead connection, and each costs its own `timeout_s` until the drop.
- A command that was sent just before a drop is not sent again when the runner is back. It ends with `no_answer` after its `timeout_s`. A repeated press would be worse than a missing line.

**The pid file.** A sitting writes `../.context/ios/spike/harness.pid` and a rehearsal `../.context/tmp/ios/harness.pid`. `run.mjs stop` ends only the first, and only a process whose command line is `run.mjs serve`.

**M8 and the phone half.** M8 refuses to start while `spike/Runner/Generated/` holds a file. After `prepare` for the phone it cannot run until that file is moved away.

## User Setup Required

None.

## Next Phase Readiness

Ready for plan 03. Nothing blocks it.

## Self-Check: PASSED

All files named above exist, and the commits are in `git log`. M3 to M8, then M1, M2 and M9 were green in one pass after the last change to the harness and the runner. Only tests changed after it, and M1, M2 and M9 passed again.

---
*Phase: 01-device-test*
*Completed: 2026-12-29*
