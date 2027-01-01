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
    - ios/.planning/phases/01-device-test/01-04-PLAN.md
    - ios/.planning/phases/01-device-test/01-06-PLAN.md

key-decisions:
  - "A start that comes between the steps is kept for the next step, so a wait right after a tell or a launch is met by the start it asked for"
  - "A line of the runner goes out again behind the next hello until a pong has confirmed it, and the harness writes each run and rseq once"
  - "The harness sends the step in hand again under its id when the same run is back and no line of it has come. The runner executes an id once, and no harness ever gives an id again"
  - "The runner ends when a pong has confirmed its answer to stop or the harness has closed, and not when a connection has taken the answer"
  - "A series whose presses cannot be made any more ends with an error, because a press that missed counts against the stop rule S7"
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

- **Duration:** 67 min, with other work on this Mac at a load average between 200 and 580. The two rounds of fixes after the reviews are not in it
- **Started:** 2026-12-29T18:35:34Z
- **Completed:** 2026-12-29T19:42:48Z
- **Tasks:** 3 of 3
- **Files:** 10 created, 12 changed, all under `ios/`

## What was measured on this Mac

The numbers are those of the code after the last fix.

| Check | Result | Time |
|---|---|---|
| M1 `node spike/check.mjs` | exit 0 | under 1 s |
| M2 `node --test spike/test/*.test.mjs` | 154 passed, 0 failed, on Node 24 and on Node 20.20.2 | 70 s, 24 s of it two tests of long silences |
| M3, M4, M5, M6 | ok | 0.8 s, 2.5 s, 5.6 s, under 0.1 s |
| M7 `checks.mjs m7`, the smoke script | ok, 12 lines | 38 s, and up to 104 s when other work loads this Mac |
| M8 `checks.mjs m8` | ok, 5 lines, and the six faults below | 117 s and 120 s in two runs, 20 s of it the pause before the harness starts |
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

Three checks beyond the plan, made before the reviews:

- **A connection that goes silent.** The real runner was put behind a scratch proxy that stopped passing bytes during `sleep` with 60 seconds. The runner pinged while the command ran, gave the connection up after two pings without an answer, and was back on a new one 29 seconds after the silence began. The answer arrived once, and `wire_report` said one reconnect. M8 tests this now.
- **No config.** A start with neither the environment nor the generated file ends with `no build config` and a failed test.
- **Planted faults.** 41 faults were planted one at a time in a copy of the harness. The tests missed seven of them at first. Four new tests and two sharper assertions close these holes, and all seven were noticed when they were planted again. They found no fault in the engine itself. The reviews did.

## What the reviews found and what changed

Two rounds of review followed. Most of what they found rests on one fact: **a dead connection takes lines and commands for half a minute before anybody notices.** With the times of the runner it is back about 37 seconds after the silence began.

| Was | Is | Commit |
|---|---|---|
| A harness that was stopped or killed left no line for the step in hand, so the next one gave its `id` to another step and filed the old answer there | Ids go on from the clock in milliseconds. A stop leaves a `no_answer` line for the command that was sent | `98d6f6eee` |
| Lines right behind a hello that came between the steps were dropped | They stand with their hello and are written with it | `4ce41799b` |
| An answer or a command that a dead connection had taken was lost | The runner sends each line again until a pong confirms it. The harness sends the step in hand again under its `id`, and the runner executes an `id` once. Lines and ids of the other files in the folder are known too | `4379926fa` |
| `last_close_code` held two letters of the reason, and `wrong_pin_check` took a closed port for a refused certificate | The code is read where Network puts it. `refused` is true only when the certificate was seen and refused. Without one the answer is `error` `no_state` | `e86e224ec` |
| The next line in the runner's own file hung on one that was cut short | It starts a new line. A line that the disk did not take is tried again | `ea3b7aa69` |
| `act_series` counted a press at a dead fixture, or at one behind another app, as one that missed | The series ends with `error` and `interrupted`, or `xct_issue:<type>` | `bbd3e5928` |
| A script that never waits could not be stopped | Each step gives the event loop a turn. A `goto` that comes round to itself with no `wait` on the way exits 2 before the port is open | `bb9827e2b` |
| Holes in the tests of the engine | Closed. M8 puts the real runner through the faults that no script can ask for | `2687e211a`, `be31648df` |
| Network can give the close and the error of a connection at once, and the close was thrown away: 10 of 120 codes were lost when the harness closed while the runner was sending | The close is taken. 120 of 120 codes were read | `252533421` |
| The runner ended when a connection had taken its last answers, also a dead one | It ends when a pong has confirmed them or the harness has closed, and otherwise after half a minute. In 51 runs without a dead connection it was gone within 150 ms of its answer to `stop` | `b39f8d8f5` |
| A step that was sent again kept the clock of the sending that was lost | Its time starts again | `8d852162f` |
| The contract, plan 04 and plan 06 held none of this | They do, and both plans run M8 last | `5f6a8885d`, `93a2d15d8` |

The six faults of M8: a connection that dies under an answer and later under the answer to `stop`, a command that comes twice, a close with 4001, a closed port during `wrong_pin_check`, a fixture that is ended in the middle of a series, and a torn line in the runner's own file. With the old end of the runner M8 fails with "waited in vain for the answer to stop", and with the old series it read a dead fixture as presses that missed.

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
6. **After the reviews** - the commits in the table above, and `1eb72a0b8` (style), which puts `testRun` on one line as the plan names it

## Deviations from Plan

### Three corrections to SKELETON.md

1. **A start that is quicker than its `wait`.** By the letter of the contract, a start that came while a `tell` or a `mac` `launch` was still running took the lost runner's place, and the `wait` after it then waited in vain. It is now kept for the next step. A `wait` judges it as if it came then. A command or the end of the script goes by the old rule. The text also says that a runner still connected when a `wait` without `allow_running` opens is sent `stop`. This touches plans 07 to 11.
2. **A line that was cut short.** The renderer, `verdict.mjs` and `collect` leave it out, and the head of the table says how many there were and in which file. This touches plans 06, 07 and 12.
3. **The rules that the fixes rest on.** What is sent again and what is not, the time of a step, the end of a runner, a `goto` that goes round, a harness that is stopped, a series that cannot go on, and what M8 tests. This touches plans 03 to 07.

### Auto-fixed issues

**1. [Rule 2 - Correctness] Lines are not lost with a connection.** The plan has the runner send each answer once. Every line without a pong now goes out again behind the next hello, and the harness writes each `run` and `rseq` once.

**2. [Rule 2 - Correctness] A line that the disk does not take is kept.** `serve` tries it again before the next one. What was never written is printed at the end, and the exit code is 1.

**3. [Rule 2 - Correctness] Results of a sitting must lie in `spike/results/`.** The plan refuses only the opposite, a rehearsal among the device results. Both now exit 2.

**4. [Rule 1 - Bug] The ids of commands are never given twice.** They start at the clock in milliseconds, or after the highest id in all files beside the results file when that is above it. One runner can say hello in two of these files, and a harness that was killed leaves no trace of its last id in any.

**5. [Rule 1 - Bug] `no build config` ends the process.** `record(_:)` swallows a failure, so a plain `XCTFail` would have let the test pass.

**6. [Rule 1 - Bug] An interrupted check cleans up.** Ctrl-C during the 20-second pause of M8 was ignored, because no child process ran then. The check now starts nothing more, fails and removes what it made.

### Additions

- `serve` has a sixth option without a flag, `print`, for the tests. The plan names five.
- `run.mjs` exports `GENERATED_FILE`, so that M8 removes the file that `prepare` wrote and no other, and `DEFAULTS` and `pidFileOf`, so that a test holds them against SKELETON.md.
- M7 and M8 also check `start_method`, `config_source` and that no line was sent while XCTest recorded the screen.
- `render.mjs`, `client.mjs`, `render.test.mjs`, `results.test.mjs` and `AGENTS.md` changed although the plan does not list them. The first four carry the rule for lines that were cut short and the longer patience of the test client.

**Impact on plan:** no scope was added beyond the three tasks.

## Issues Encountered

- After M8 the simulator build in the scratch folder still holds the generated config of that run. The environment wins over it, and M7 checks `config_source`. The next M4 builds without it.
- `m7 --script rehearsal` fails until plan 03 writes `scripts/rehearsal.json`.

## What the next plans need to know

**Exports that plans 06 and 07 build on**

- `run.mjs`: `prepare`, `serve(options)` (gives the exit code), `stop({ pidFile })`, `UsageError` (exit 2), `GENERATED_FILE`, `DEFAULTS` (`commandTimeoutS`, `lostAfterS`, `returnAfterS`) and `pidFileOf(sitting)`. The class `Sitting` is not exported. A new step kind (`mac`, `ask`, `observe`) is an entry in `STEP_KINDS` whose `run(sitting, step)` gives a label to go to or nothing, with a rule in `KEYS` for each new key. `COMMON_KEYS` is the place for `only_if`. `sitting.writeMac(entry, labels)` writes a line with no runner behind it, and `sitting.until(isDone, deadline)` is the one way to wait, because `stop` ends it. `isEndless` in the check of a script follows `goto` only: a new way back needs a `max_rounds`, or it must be followed there too.
- `test/stand-in.mjs`: `startSitting(t, { script, sitting, onSay, ...options })` gives `{ code, options, printed, said, lines(), runner(more), takes(runner), sawHello(runner) }`. `takes` lets a runner of an earlier harness dial this one. `StandIn` has `dial`, `drop`, `send`, `sent`, `got`, `names`, `received`, `stopped`, `answers`, and like the runner it does nothing twice for one `id`. `standInFor(port, more)` makes one for a harness in a process of its own. `optionsFor`, `until` and `pause` are there too.
- `checks.mjs` exports nothing. Its tables are `SCRIPTS`, `MINIMUMS` and `MAY_ANSWER`.

**A new runner command (plans 03 to 06)** needs a case in `Commander.perform`, its arguments in `CommandName.arguments`, its value keys in `ALLOWED_FIELDS`, a rule in `TEXT_RULES` for each key that holds text, and a minimum in `MINIMUMS` where SKELETON.md names one. Every argument in the table must be sent. An optional one needs a change to `Request.checked()`. A command that runs long must look at `wire.isStopWaiting`. Its last line must go out before the answer to `stop`: `Commander.answer` hands that one to `wire.finish(with:)`, which ends the socket, and what comes later stands in the runner's own file only. The record of the Local Network alert goes into the loop of `testRun` that wakes once a second until the first hello.

**Which command is sent again**

The rule is in SKELETON.md, "What is sent again". It holds for every command, and a new one needs no code for it:

- The harness sends the step in hand again when the same `run` says hello again and no line of its `id` has come. It uses the same `id`, and the runner executes an `id` once, so nothing is pressed or typed twice.
- A step that ended, with an answer or with `no_answer`, is never sent again. A late answer is written under the step it belongs to.
- Never repeat a command under a new `id` to make up for one without an answer. The runner would do it again.
- A turn of `every_s` has an `id` of its own. A turn whose successor is due is over, and its `no_answer` line is part of the measurement.
- A new process of the runner gets nothing of what the old one had. The step in hand belongs to the old one and ends with it.
- A line needs no repeat by the command: `Wire.send` keeps it until a pong confirms it. `collect` brings what never got through.

**How long a step in hand lives when the runner is gone**

- The time of a step counts from its last line, or from its last sending while none has come.
- A connection that dies without a word costs about 37 seconds: up to 25 until the next ping, 10 for two pings without an answer, and 2 until the new dial. The step in hand is then sent again if it needs to be, and its time starts again.
- A step whose `timeout_s` is shorter than that ends with `no_answer` first. SKELETON.md gives none under 60 seconds.
- A runner that closes its connection and is not back within the 60 seconds of `lostAfterS` is lost, and the step in hand ends with `no_answer`. `long_run` does not end by this.
- A runner that iOS suspends sends nothing at all. The harness drops it after 90 seconds without a byte and it is lost 60 seconds after that. A step with the usual 60 seconds has ended with `no_answer` long before, and each step after it costs its own `timeout_s` until the drop.

**`act_series` (plan 04) and the verdict on S7 (plan 07).** A press that could not be made is no press that missed. The series then ends with `error` and `interrupted` or `xct_issue:<type>`, without `landed`, and such a line neither passes nor fails S7. Plan 04 rewrites the loop and must keep this. Only M8 tests it.

**The pid file.** A sitting writes `../.context/ios/spike/harness.pid` and a rehearsal `../.context/tmp/ios/harness.pid`. `run.mjs stop` ends only the first, and only a process whose command line is `run.mjs serve`.

**M8 and the phone half.** M8 refuses to start while `spike/Runner/Generated/` holds a file. After `prepare` for the phone it cannot run until that file is moved away. Run it after every change to `Wire.swift`, `Journal.swift`, the loop of `testRun` or `act_series`: M7 has a sound connection and a living fixture, and sees none of the faults.

## User Setup Required

None.

## Next Phase Readiness

Ready for plan 03. Nothing blocks it.

## Self-Check: PASSED

All files named above exist, and the commits are in `git log`. M1 to M9 were green after the last change to the code and again on the commit that holds this text.

---
*Phase: 01-device-test*
*Completed: 2026-12-29, brought up to date after the reviews on 2026-12-30*
