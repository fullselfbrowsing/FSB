---
phase: 01-device-test
plan: 06
subsystem: testing
tags: [swift6, xcuitest, node, simulator, websocket, background, app-group, keychain, loopback, battery, measurement]

requires:
  - "01-01: the result line, the renderer, the journal and the Xcode project"
  - "01-02: the socket, the script engine, M7 and M8"
  - "01-04: the press and alert helpers of a series"
  - "01-05: onPhone, mayAnswer, the handler for the end of the session, read_hangs"
provides:
  - "The runner commands background_survival, pairing_route (S1), alive_sample, storage_sample, call_closed_app, long_run (S2)"
  - "The runner commands share_probe, share_file, share_key, loopback_test (S12)"
  - "The runner commands ping_hold, local_network_alert (S13), battery_sample, loop_ten_minutes (S14)"
  - "A long run beside the command loop that keeps its own schedule and says how it ended"
  - "run.mjs collect, which merges the runner's own file by run and rseq"
  - "mac:connection lines, the Mac's word on each connection that ends during a long run"
  - "The rules that name the sharing design and the pairing-code route, which read Not checked"
  - "The fixture's screen share, and its button Open runner for the link round"
affects: [01-07, 01-08, 01-09, 01-10, 01-11, 01-12]

tech-stack:
  added: []
  patterns:
    - "A sample repeats the arguments of the command that took it, so that collect finds its cell without the step"
    - "One store for file and key, compiled into both targets, so that the two sides differ in their signature only"
    - "A group that is not there is an answer with its cause; a button that nobody could press is an error"

key-files:
  created:
    - ios/spike/Runner/Survival.swift
    - ios/spike/Runner/Sharing.swift
    - ios/spike/App/ShareScreens.swift
    - ios/spike/App/SharedStore.swift
  modified:
    - ios/spike/App/FixtureApp.swift
    - ios/spike/FSBSpike.xcodeproj/project.pbxproj
    - ios/spike/Runner/Commands.swift
    - ios/spike/Runner/RunTest.swift
    - ios/spike/Runner/System.swift
    - ios/spike/Runner/Wire.swift
    - ios/spike/harness/checks.mjs
    - ios/spike/harness/render.mjs
    - ios/spike/harness/results.mjs
    - ios/spike/harness/rows.mjs
    - ios/spike/harness/run.mjs
    - ios/spike/harness/wss.mjs
    - ios/spike/harness/scripts/rehearsal.json
    - ios/spike/MEASUREMENTS.md
    - ios/spike/test/checks.test.mjs
    - ios/spike/test/render.test.mjs
    - ios/spike/test/results.test.mjs
    - ios/spike/test/serve.test.mjs
    - ios/spike/test/wss.test.mjs
    - ios/AGENTS.md
    - ios/.planning/phases/01-device-test/SKELETON.md
    - ios/.planning/phases/01-device-test/01-06-PLAN.md

key-decisions:
  - "The closing line of long_run is its answer. The command loop goes on meanwhile, and stop waits until that line is on its way"
  - "Every sample of a long run carries connected, max_late_ms and session_open, so that a runner without a connection, one that stood still and one that died look different"
  - "The background clock starts at once in a runner that is behind from its first moment, because iOS tells it of no change then"
  - "The fixture and the runner compile one SharedStore.swift instead of two copies"
  - "What the fixture could not write is the cause, and not that the runner found nothing"
  - "A line is written down and queued, and one task hands the queue to the network, so that a connection that takes nothing stops no sample"
  - "A start that takes the place of the runner of a long run ends the step at once, because its process is gone"
  - "The table keeps what an earlier runner said in S2 beside the later one: a runner that ended in a part is not made up for"

requirements-completed: []

duration: 92min
completed: 2027-01-01
---

# Phase 1 Plan 06: Survival, the socket hold, battery and sharing Summary

**The runner can keep itself through a night: it pings, samples and writes on its own schedule beside the command loop, and its lines tell a lost connection from a process that stood still and from one that died. `collect` brings back what the Mac missed, by `run` and `rseq`. A file, a key and a token go between the app and the runner through groups that are derived at run time, or over loopback. The table names the sharing design and the pairing-code route from counting lines only, and both read "Not checked".**

No phone was contacted, nothing was signed with a team, no identifier was registered, nothing was installed with a package manager, and no requirement is answered by this plan. `spike/MEASUREMENTS.md` still shows seventeen "Not checked" rows and three "Not checked" choices.

## Performance

- **Duration:** about 92 min, of which 31 were the last run of M3 to M8. The fixes after the review came on top (see "What the review found")
- **Tasks:** 2 of 2
- **Files:** 4 created, 22 changed, all under `ios/`, the plan itself among them

## Checks on this Mac

M3 to M8 ran in one go on `74eedb1f2`, the last change to the code. After it only text changed.

| Check | Result | Time |
|---|---|---|
| M1 `node spike/check.mjs` | exit 0 | under 1 s |
| M2 `node --test spike/test/*.test.mjs` | 341 passed, 0 failed, on Node 24.14.1 and on Node 20.20.2 | about 84 s each |
| M3, M4, M5, M6 | ok | 8 s together, on top of an earlier build |
| M7 `checks.mjs m7 --script rehearsal` | ok, 215 lines: 187 `value`, 26 `not_possible_on_simulator`, 2 `no_call_found` | 1,511 s |
| M8 `checks.mjs m8` | ok | 281 s |
| M9 `render.mjs --check` | exit 0 | under 1 s |

The 19 series of plan 04 landed 20 of 20 again. `tapButton` lies at 253 points and not at 287 as before, because the first screen has one more row. The limit is 140.

## What the simulator answered

From the full rehearsal on the final code. **None of it is evidence for a row, and neither the times nor the bytes are the phone's.**

| Command | Answer |
|---|---|
| `background_survival`, 20 s | `alive_at_end` true, 4 samples, longest gap 5.04 s |
| `alive_sample`, part `cable` | four lines |
| `call_closed_app` | `runner_alive` true, one issue, `com.apple.dt.xctest.ui-testing.error:10001` |
| `long_run`, 0.02 h | ended by its schedule, 15 of 15 pings answered, longest gap 5.1 s, timers at most 0.1 s late; 2 `storage_sample`, 6 `alive_sample`, 6 `battery_sample` |
| `ping_hold`, 30 s | 6 sent, 6 answered |
| `loop_ten_minutes`, 20 s | 4 rounds, 4 taps landed |
| `loopback_test` | `reached` true after 153 ms, with the runner in the background |
| `pairing_route` `loopback` | `matched` true |
| `battery_sample`, `local_network_alert`, `share_probe`, `share_file`, `share_key`, `pairing_route` `shared` | `not_possible_on_simulator` |

### Findings that matter for the phone

1. **A runner that Xcode starts is in the background from its first moment.** iOS then sends no notice of a change. The plan's stamp from `didEnterBackgroundNotification` alone never came, and `background_survival` ended with `not_in_background`. The clock now starts at once in such a runner. A runner started from its icon was not seen here, and gets the notice if it begins in front.
2. **When the automation session ends, about half a minute is left.** With the session closed on purpose in the middle of a long run, a sample with `session_open` false came at once and three more followed. About 31 s later the connection closed and the process was gone, with no closing line.
3. **A lost connection does not show in the pings.** None goes out while there is no connection, so `sent` and `answered` stay equal. S13 has to be read from `max_gap_ms` and `reconnects`, and its cell shows both.

## The night, and a Mac that does not last it

Tried on the simulator before the review: the Mac went away during a long run, and its results file kept 8 lines. For 75 s nobody was at the port. The runner went on with its samples, with `connected` false. It was back 2.5 s after the port was, and closed by its schedule with a longest gap of 82 s. `collect` then brought 37 lines. A second call brought 0, and none of the 45 was missing or doubled. The same held for a results file whose last line was cut off in the middle. This was not repeated after the fixes. M8 tries the nearest thing to it on the final code: one connection that dies and one that takes nothing. The samples of that time arrive without a hole of 20 s, and every line that came is in the runner's own file.

| What happens | What is lost | What is not |
|---|---|---|
| The Mac sleeps, restarts or runs empty | S13 from that moment: the gap is the Mac's. The harness does not start by itself, so nobody speaks the last sentences | S2, its storage and S14: every sample is in the runner's own file, and `collect` brings them |
| The Wi-Fi goes | Nothing but the gap, which is an answer to S13 | The rest, sent again behind the next hello |
| The iPhone runs empty or restarts | The rest of the run, and perhaps the last lines, because the file is not forced to the disk after each line | All lines before |
| The runner ends and is started again while the Mac listens | The rest of the long run. Its step is `no_answer` at once, and the script goes on with the new runner | All lines before. The new runner's lines have a `run` of their own |
| Somebody picks the phone up | Nothing by itself | `protected_data` and `charging` in each sample show it |

**Nobody may start `serve` with the same script over a runner that is still in its night.** The new harness would send it `stop` at its first `wait`. `fetch` and `collect` first. Plan 10, step 0, says so already.

## Shown by planted code in scratch copies

All of it before the review. None of its fixes touched the code of S12 or of the alert.

| What was tried | What came |
|---|---|
| A system alert before the first hello, which was held back for ten seconds | `seen` true for 9.9 s, 11 looks, `names_local_network` false |
| The phone's code for S12, with a plain folder in the place of the App Group | the file matched in both directions, and so did `pairing_route` `shared` |
| The Keychain in the fixture, which has the entitlement on the simulator | written and read back with the same checksum |
| The Keychain in the runner, which has none there | `matched` false, `runner:keychain:-34018` |
| No App Group on either side | `matched` false, `runner:no_container` and `app:no_container` |
| The listener closed before the app came | `reached` false, `app:posix:61` |
| The button Open runner, with no app for its link | `openRunnerResult` `failed` |

## Task Commits

1. **Task 1: S1, S2, S13 and S14**
   - `8bc58844a` (test): failing tests
   - `a3ccb62e5` (feat): the harness side, `collect` and the cells
   - `f90b6b190` (feat): the runner side
   - `7e3cfb474` (test): M8 takes a long run through a dead connection and a stop
2. **Task 2: S12 and the pairing-code route**
   - `8e9a9ca21` (test): failing tests
   - `feea41f17` (feat): the cells, the two rules and M5
   - `26f4f4c15` (feat): the store, the fixture's screen and the runner's commands
3. **Docs:** `0e9441ce6` and `2318791f6`, SKELETON.md and AGENTS.md
4. **After the review:** the nine commits under "What the review found"

## What the review found

A review after the plan was complete gave nine findings. All of them held, and each was reproduced before it was repaired.

| Finding | Commit |
|---|---|
| The storage sample after the ten-minute loop took the place of the night's before and after in the cell of S2 | `8f4b8a4a5` |
| A runner that ended inside one of the four survival parts was hidden by the next one in the same part | `8ae89a533` |
| No test held `collect` to the `run` beside the `rseq`, or to the labels of each of several runs in one file | `cd2d06b3c` |
| No test kept a start from the icon with the cable in out of the start cells | `c6aeaa917` |
| M7 passed without the samples of `background_survival` or of `loop_ten_minutes` | `3c899aa74` |
| `must_haves` looked for `containerURL` in a file that does not have it | `ab4aab5f8` |
| `long_run` waited out its whole time for a runner whose place another one had taken | `c871bb8f0` |
| `background_survival` went on, and said `alive_at_end`, when the fixture had ended or another app lay over it | `e23dd311d` |
| A connection that took nothing any more stopped the samples of a long run, and the runner never dialled again | `74eedb1f2` |

**The last one would have cost the night.** A line was handed to the network before the next step of its sender, and nothing ended that wait when the harness stopped reading. With the code as it was, the wire on its own on this Mac took no sample after 69 s and had not dialled again after 100 s. With the fix it dialled once, a sample came every 5 s, and none of 3,008 waiting lines was missing afterwards.

**Each fix was held against the old code.** The new tests of the harness fail without theirs. Two findings had no fault in the code: there the tests were missing, and they fail now when that mistake is put in. M8 fails with the old `Survival.swift` ("the fixture was ended, and background_survival says value") and with the old `Wire.swift` ("waited in vain for the hello after a connection that took nothing").

ThreadSanitizer reports races in `Wire`, with the old code and with the new. It reports the same for an actor of a few lines on a `DispatchSerialQueue`, so its word says nothing here in either direction. In 20 runs with random faults no line was missing, and each had one closing line.

## Deviations from Plan

### Corrections to SKELETON.md

1. **`long_run`.** Its lines, the three keys `connected`, `max_late_ms` and `session_open`, the details `dropped:<why>` and `reconnected`, and `already_counting`. This touches plans 07, 10 and 12.
2. **`mac:connection`.** A line of the Mac under the step's `id` for each connection that ends during a `long_run` step. This touches plans 07 and 10.
3. **`collect`.** A line whose step is not in the results file finds its home by the arguments it repeats. This touches plans 07 and 10.
4. **The record of the alert.** Two more keys, `looks` and `names_local_network`, and the error `never_looked`. This touches plans 07 and 08.
5. **Errors and causes of S1, S2 and S12.** This touches plans 07, 08, 11 and 12.
6. **The project, M5, M8, the minimum counts and the time of the rehearsal,** which is about 26 minutes now. This touches plan 07.
7. **After the review.** A start that takes the place of its runner ends `long_run`. A connection that takes nothing stops no sample. M8 tries that, and a fixture that is ended or covered during `background_survival`. The minimum counts want a line for each sample. This touches plans 07 and 10.

### Auto-fixed issues

**1. [Rule 1 - Bug] The background clock never started.** See finding 1. Found by the first short rehearsal, fixed before the commit `f90b6b190`.

**2. [Rule 1 - Bug] The same fault twice would have read as no answer.** The first draft of `share_file` waited for the label to change, so a second `no_container` would have been an error after 15 s. Each transfer now begins on a screen that was just opened. Fixed before the commit `26f4f4c15`.

### Differences from the text of the plan

- **`containerURL` stands in `App/SharedStore.swift` and not in `Runner/Sharing.swift`.** Both targets compile that file, by one exception in the project file. Two copies could have differed, and the simulator can only try the fixture's. `must_haves` of the plan names the file now.
- **`Survival.swift` does not name `Journal`,** which `must_haves` looks for. Its lines go through `Wire.send`, and that writes each into the journal before it sends it, as the plan's action says.
- `System.swift`, `wss.mjs`, `wss.test.mjs`, `serve.test.mjs`, `checks.test.mjs` and the project file changed although the plan does not list them all. `Journal.swift` did not have to change.
- The list on the fixture's first screen has 39 more rows, so that the loop has something to scroll.
- A `resigned` cell names how its lines were taken. A signature that was refused is no line of a runner: it stands under "Taken another way".

### A rule of this work that was broken once

The first build of this session, M4, ran without `sim.lock`. Looked at afterwards: no lock was held, no other `xcodebuild` ran and no simulator was booted, so it met nobody. Every later build and every simulator run held the lock.

**Impact on plan:** no scope was added beyond the two tasks.

## What was not shown

- **Everything that only a phone has:** the Local Network alert itself, a battery, a phone that sleeps, a real lock, eight hours.
- **Any sharing between two signed apps.** The runner's side of the Keychain has only ever failed here, as it must without an entitlement. Its code is the one that worked in the fixture.
- **Loopback on a phone,** where iOS may treat a runner in the background differently.
- **A Mac that really restarts.** Its end was played by closing the port and cutting the file.
- **The free space by four calls.** On the simulator all four gave the same number, the Mac's.

## What the next plans need to know

**Plan 07**

- `long_run` takes `hours` from 0.01 to 24, `ping_s` 5 to 300 and `sample_s` 5 to 3,600. Its `timeout_s` counts from the last line received for it, and a sample comes every `sample_s`. It has to be longer than the whole run all the same, because a Mac without a connection hears nothing.
- **A runner that ended inside a survival part and was started again there is a `fail` of S2,** because the contract says "whatever the cause". The cell shows both runners, and the verdict has to read the same lines. "Only the later run is judged" holds for a sitting that was taken again. The two can be told apart: a sitting taken again goes through its `wait`, `storage_sample`, `battery_sample` and `call_closed_app` first, and nothing of that stands between two runners in one part.
- "`long_run` is never `not_sent`" has to live beside the rule that another runner's start ends it as `no_answer`.
- The verdict of S2 takes the `alive_sample` lines under the `id` of the `long_run` step. `mac:connection` lines have the same `id` and part, and are no samples. The end of the session adds a sample between two turns.
- `share_file` and `share_key` need a step for each `direction`, and `pairing_route` one for each `route`. A cell with one direction says that the other is "Not checked".
- A `mac` step of S12 in the round of the free Apple ID has the part `resigned_free`. The cell shows runner lines only, so a refused signature belongs in the notes as well.
- The owner's parts that exist are `storage_screen` (S2), `alert` (S13) and `heat` (S14). The parts `night`, `ended_by_owner` and `battery`, and the keys `percent_before`, `percent_after`, `used_by_hand`, `looked_alive` and `ended`, are still to be entered.
- `loop_ten_minutes` needs 660 s and `background_survival` 120 s.

**Plan 08**: `local_network_alert` with `seen` true and `names_local_network` false means an alert that is not in English or is another one. The owner's line decides.

**Plan 10**

- Before the owner leaves the phone, the newest sample should have `charging` false, `connected` true and `session_open` true. `session_open` null means that the call to hear of the end is not there on this iOS.
- If the owner starts the runner again in the night, the long run is over at that moment. The script then takes its last samples and its fetch from the new runner, and the harness can be at its end in the morning although no closing line ever came. Task 2, step 5, expects it to be still listening then. `stop` has nothing to end in that case.
- No closing line, and `session_open` false in the last sample: the automation session ended, and the runner with it. That is a `fail` of S2 with its cause. No closing line and `session_open` true: the process ended for another reason, or the phone did.
- A hole in the samples with a large `max_late_ms`: the process stood still. The cell also says for how long the whole phone slept.
- iOS may tell the battery in coarse steps. Over eight hours that is a small error, over the ten minutes of the loop it can be the whole number.

**Plans 10 to 12**: the storage cell of S2 keeps the night's before and after, and a sample of a later runner stands beside it with "after the ten-minute loop" or "in a later start".

**Plan 11**: the button Open runner is the last row of the fixture's first screen. It opens `fsbspikerunner://start`, and the label beside it says `opened` or `failed`.

**Plan 12 and Phase 3**: `link` has its place in the rule of the pairing-code route and no command in this phase, so the route can only be `shared`, `loopback` or "Not checked".

## Known Stubs

None.

## Self-Check: PASSED

The four created files are there, the nine commits of the plan and the nine after the review are in the log, and the figures above are from the results files and logs of the runs they name.
