---
phase: 01-device-test
plan: 05
subsystem: testing
tags: [swift6, xcuitest, node, simulator, notifications, system-ui, automation-session, lock-state, private-api, measurement]

requires:
  - "01-01: the result line, the renderer and the Xcode project"
  - "01-02: makeApp, the probes, the script engine, M7 and M8"
  - "01-03: show, bringFixtureForward, isAlertOpen, closeShareSheet, the sign-in alert and the private call for the front app"
  - "01-04: focus, pressLock, the minimum counts of M7"
provides:
  - "The runner commands notify_authorize, notify_post, notify_wait, notify_timed, notify_own_tree and notify_stale (S11)"
  - "The runner commands surface_read, surface_touch and interruption_auto_press (S17)"
  - "The runner commands session_probe, session_cycle and invalidation_watch (S3)"
  - "The runner commands lock_probe, lock_now, read_while_locked and wake (S10)"
  - "The rule that names the session lifetime in the table, which reads Not checked"
  - "Parts that the owner fills, with seen true or false"
  - "onPhone, which runs what only a phone can answer and compiles it for the simulator too"
  - "Lines with progress before a step that may end the runner, and the renderer's word for a runner that ended there"
affects: [01-06, 01-07, 01-08, 01-09, 01-10, 01-11, 01-12]

tech-stack:
  added: []
  patterns:
    - "A command may answer only with the statuses that rows.mjs gives it for the simulator, and M7 fails on any other"
    - "A surface is raised, read or touched, closed, and then asked whether nothing is left open"
    - "A wait for the phone's state ends as condition_not_met and never as a measured time"
    - "What a system block says goes into an actor, because XCUITest blocks the main actor"

key-files:
  created:
    - ios/spike/Runner/Notes.swift
    - ios/spike/Runner/System.swift
  modified:
    - ios/spike/App/FixtureApp.swift
    - ios/spike/App/GestureScreen.swift
    - ios/spike/FSBSpike.xcodeproj/project.pbxproj
    - ios/spike/Runner/Acts.swift
    - ios/spike/Runner/Commands.swift
    - ios/spike/Runner/FrontApp.swift
    - ios/spike/Runner/Probes.swift
    - ios/spike/Runner/RunTest.swift
    - ios/spike/harness/checks.mjs
    - ios/spike/harness/render.mjs
    - ios/spike/harness/results.mjs
    - ios/spike/harness/rows.mjs
    - ios/spike/harness/scripts/rehearsal.json
    - ios/spike/MEASUREMENTS.md
    - ios/spike/test/checks.test.mjs
    - ios/spike/test/render.test.mjs
    - ios/spike/test/results.test.mjs
    - ios/spike/test/serve.test.mjs
    - ios/AGENTS.md
    - ios/.planning/phases/01-device-test/SKELETON.md
    - ios/.planning/phases/01-device-test/01-09-PLAN.md

key-decisions:
  - "While a banner is on the screen the app under it is the front app. The private call names SpringBoard beside it, and SpringBoard counts only when it is named alone"
  - "session_cycle tries the one call that opens the session while the session is open, and closes nothing when that call raises"
  - "The session lifetime comes from the last try that counts, as every other cell does"
  - "One lock signal that says locked is enough once the lock is proven, by a signal that an open Notification Center does not set or by the press of lock_now. It ends when none says so any more, or when lock_state or protected_data takes it back. All four stand in the line, and unlocked is not believed after the signals missed a lock that the owner was asked for"
  - "Under the prompt of another app the runner leaves its own notification as it is, because that prompt can have a button named Decline too"
  - "A timed approval round on a phone that is not as its condition says is an error and no time. In the hand means that no signal at all says locked"

requirements-completed: []

duration: 175min
completed: 2027-01-01
---

# Phase 1 Plan 05: Approvals, system surfaces, the session and the lock Summary

**The runner posts a notification with Allow and Decline, and hears the answer while another app is in front. It reads and touches six system surfaces and closes each again, says which buttons XCTest presses by itself, and finds no call that reopens the automation session. It has the commands for a locked phone, which the simulator answers with "not possible". The table names the session lifetime from counting lines only, and reads "Not checked".**

No phone was contacted, nothing was signed with a team, nothing was installed with a package manager, and no requirement is answered by this plan. `spike/MEASUREMENTS.md` still shows seventeen "Not checked" rows and three "Not checked" choices.

## Performance

- **Duration:** about 175 min for the three tasks. The fixes after the two reviews came on top (see "What the review found" and "What the second review found")
- **Tasks:** 3 of 3
- **Files:** 2 created, 21 changed, all under `ios/`

## Checks on this Mac

All of them ran on `e453bd3c9`, the last change to the code. After it only text changed.

| Check | Result | Time |
|---|---|---|
| M1 `node spike/check.mjs` | exit 0 | under 1 s |
| M2 `node --test spike/test/*.test.mjs` | 306 passed, 0 failed, on this Mac's Node and on Node 20.20.2 | about 85 s |
| M3, M4, M5, M6 | ok | 7 s together, on top of an earlier build |
| M7 `checks.mjs m7 --script rehearsal` | ok, 173 lines: 161 `value`, 10 `not_possible_on_simulator`, 2 `no_call_found` | 1,397 s |
| M8 `checks.mjs m8` | ok | 217 s |
| M9 `render.mjs --check` | exit 0 | under 1 s |

A first full rehearsal went through all its steps in 1,379 s and then ended with exit 1, for a fault of the check and not of the runner (see "Auto-fixed issues"). The 19 series of plan 04 landed 20 of 20 again, and `switch_series` was right 50 of 50.

## What the simulator answered

From the one full rehearsal that passed on the final code. **None of it is evidence for a row, and the times are not the phone's.**

**S11**

| Command | Answer |
|---|---|
| `notify_authorize` | `authorized`, with alerts, banners, the lock screen and the list on |
| `notify_wait`, Allow | `ALLOW` after 5.3 s, on the main thread, during the XCUITest call |
| `notify_wait`, Decline | `DECLINE` after 5.3 s, the same, under the same number as the round before |
| `notify_own_tree` | element type 83, `NotificationShortLookView`, 1 child, 18 nodes, 1 button |
| `notify_stale` | `ALLOW` after 25.3 s from Notification Center, with the delegate set again before the answer |
| `notify_timed` `in_hand`, `other_app` | `ALLOW` after 5.3 s and `DECLINE` after 5.4 s, with the fixture and with Settings in front |
| `notify_timed` `locked`, `face_down` | `not_possible_on_simulator` |

**S17**

| Surface | Nodes | Buttons | In the tree of | The touch |
|---|---|---|---|---|
| permission_alert | 43 | 4 | SpringBoard | changed it |
| notification_banner | 18 | 1 | SpringBoard | changed it |
| notification_center | 261 | 7 | SpringBoard | changed it, by the View button |
| share_sheet | 54 | 0 | the fixture | changed it |
| control_center | 45 | 3 | SpringBoard | `control_absent` |
| keyboard | 40 | 2 | the fixture | changed it |

All thirteen lines have `closed` true.

`interruption_auto_press`: with its own handler on, XCTest pressed `Continue` on the sign-in alert and "Don't Allow" on the calendar prompt, each time while the runner tapped something else. Nobody had asked for either press.

**S3.** All five calls of the session are there and came back. `session_cycle` is `no_call_found` with `raised:NSInternalInconsistencyException`. `invalidation_watch` and the four commands of S10 are `not_possible_on_simulator`.

### Findings that matter for the phone

1. **The automation session keeps the runner alive behind another app.** When the session was ended on purpose, the simulator stopped the runner's process at once: its processor time stood still for 42 seconds, and it went on when its icon was opened. Then a read hung until the runner ended itself. An FSB that closes the session after each task would lose its runner with it, unless something else keeps the process going. This is a strong hint for "Always open while FSB is on", and the phone has to confirm it.
2. **No call opens the session again.** `+initiateSharedSessionWithCompletion:` raises while the session is open, and it raised too after the session had been closed through its connection. `sharedSession` then stayed the dead object. `+initiateSessionWithCompletion:` gives a second session beside the first, which XCTest's own calls do not use. That is a lead for Phase 3 and nothing more.
3. **A banner made the front app look like two.** The private call names the app and SpringBoard while any banner is on the screen. Before this plan `front_app` gave `several` then, and a switch during a banner could have counted as wrong. S16 is a stop rule. Fixed, with a step of its own in M8.
4. **The answer to a notification arrives on the main thread, and during the tap that gives it.** The runner was in the background each time.
5. **In Notification Center a hold brings up nothing on the simulator.** A swipe to the left and its View button do. The line says so with `by_view_button`.
6. **An open Notification Center looks like a locked phone** to two of the four lock signals, `lock_state` and `cover_sheet`. So neither of them alone proves a lock.
7. **The display did not wake by `simulateUserPresent` on the simulator.** One Home press woke it. With planted code, a locked screen could be read: SpringBoard gave 272 nodes, and the fixture behind it 34.

## Shown by planted code in scratch copies

The simulator never runs the code of S10 and the end of a session by itself. In copies of the spike it did:

| What was tried | What the runner said |
|---|---|
| `lock_now`, then `read_while_locked` and `wake` | locked after 0.48 s, first by `cover_sheet`; both trees read; woken by a Home press |
| `lock_now` on a locked phone | `error`, `already_locked` |
| `read_while_locked` and `wake` on an open phone | `error`, `not_locked` |
| `lock_probe` until `unlocked`, and the phone opened from outside after 4 s | reached after 5.1 s |
| `lock_now`, and the phone opened from outside after 4 s | locked after 0.46 s, with the three signals of that lock |
| `lock_probe` until `locked` with nobody locking it, then `read_while_locked` on the Home Screen | `reached` false, then `lock_signal` `unknown` and the reading taken |
| The same command with Notification Center open at first, closed after 3 s, and the phone locked after 9 s | reached after 10.5 s, and not before |
| `lock_probe`, `read_while_locked` and `wake` under an open Notification Center | `lock_signal` `unknown`; the same, with the reading taken; `error`, `display_on`, but only in a runner that has met a lock before. Otherwise `wake` takes its reading, with `woke_by` `unknown` |
| `lock_probe` until `locked`, and Notification Center open to the end | `reached` false with `lock_signal` `unknown`, and the table says "not sure to be locked" |
| `lock_now`, the phone opened from outside, and Notification Center opened before the next reading | `read_while_locked` with `lock_signal` `unknown`, and `lock_now` locks the phone |
| `lock_now` under an open Notification Center | locked after 0.46 s |
| The sign-in alert over a notification that `surface_read` holds | `error`, `other_alert_open`, and nothing pressed |
| The fixture ended while its permission prompt is open and `surface_touch` is about to press | `error`, `interrupted` |
| The first, the second, or every later tap on the flashlight lost | the light as it was; the same; `light_not_as_it_was` |
| The notification of `notify_stale` gone from Notification Center | `error`, `not_in_list`, with the fixture in front and `lock_signal` `unlocked` |
| `notify_timed` `in_hand` on a locked phone, and `locked` on an open one | `error`, `condition_not_met`, both times |
| `notify_timed` `in_hand` on a phone that is locked and lit, and under an open Notification Center | `error`, `condition_not_met`, both times |
| `notify_post` with the number of the round before, and the fixture not coming to the front | `error`, `not_in_front`, and `notify_wait` then `error`, `not_posted` |
| The permission prompt answered, and Control Center closed, by somebody before the press of `surface_touch` | `error`, `interrupted`, both times |
| The session ended 3 s and 45 s into `invalidation_watch` | `fired` true after 3.05 s and 45.07 s, `can_read_after` false, `read_hangs`, and the process ended |
| `session_cycle` with a call in place of the missing one | three `progress` lines, 3 of 3 |
| A message every 2.5 s during all S17 commands | no false value: each surface was read, touched and closed, and Notification Center was `not_opened` because the banner took the drag |
| The prompt of Maps over the fixture | every S17 command and `notify_wait` said `other_alert_open` |

M8 on a copy without the fix of finding 3 failed at its new step: `front_app` gave `several` in 29 polls.

## Task Commits

1. **Task 1: S11**
   - `2732d9b81` (test): failing tests
   - `253df4496` (feat): the six notification commands
2. **Task 2: S17**
   - `39a0256a2` (test): failing tests
   - `0f312d5ab` (feat): the three surface commands, and the front app under a banner
3. **Task 3: S3 and S10**
   - `7a6d55cfd` (test): failing tests
   - `7752a81d5` (feat): the seven commands, their cells and the session lifetime
   - `7b64d0cc4` (fix): M7 and the camera key
4. **Docs:** `9c7af903e`, SKELETON.md and AGENTS.md, and `d89f03519`, one comment
5. **After the review:** the eleven commits under "What the review found"
6. **After the second review:** the seven commits under "What the second review found"

## What the review found

A review after the plan was complete gave thirteen findings. All of them held. Each was reproduced first, and those of the runner on the simulator with planted code.

| Finding | Commit |
|---|---|
| The runner pressed Decline on the prompt of another app that came over its notification, and called the surface closed | `5d92d9098` |
| An open Notification Center counted as a locked phone in `lock_now`, `read_while_locked`, `wake` and `lock_probe` | `8d305a1f1` |
| `lock_probe` until `locked` could say reached and unlocked in one line, and so could `lock_now` when the phone was opened again | `8d305a1f1` |
| A notification posted again under its number got the answer of the earlier one, with a time below zero | `82459a921` |
| `notify_stale` left Notification Center open after an error | `7b8f2a0fc` |
| A permission prompt that went with its app was `changed` false | `489238546` |
| A lost tap left the flashlight on, and nothing said so | `8f3a4f868` |
| A late answer stood beside "Not checked" for the same part | `dc4e1f9ca` |
| M7 passed with XCTest's own alert handler never switched on | `a96cefecd` |
| A rehearsal without one of the surfaces or rounds failed no test | `78dab5cbf` |
| Two rules that no test held: nine cycles of nine, and a tapped notification | `cadb9ecf7` |
| Four closed lists stood outside `Commands.swift`, against `rows.mjs` | `0670c8ed6` |

The third row stands for two findings with one cause.

## What the second review found

The fixes were then reviewed as new code. Ten of the thirteen findings were closed. Three were closed only in part, and two of the fixes had brought in something wrong. Each was shown before it was repaired, those of the runner on the simulator with planted code and those of the table by rendering the same lines with the old and the new code.

| What was still wrong | Commit |
|---|---|
| A wait for a lock under an open Notification Center read as "not locked", although its signals said locked (from `8d305a1f1`) | `ebe608ebd` |
| `notify_wait` gave the answer of the earlier round when the number could not be posted again | `1c3e33c46` |
| A round `in_hand` or `other_app` counted on a phone that was locked and lit (from `8d305a1f1`) | `7ad486114` |
| A prompt or a Control Center that somebody closed before the press was `control_absent` | `862d20678` |
| A `lock_probe` that only waits for the owner replaced the seconds of the real lock in the table (from `dc4e1f9ca`). The contract gives those steps the row `meta` | `aa5c400d7` |
| Plan 09 did not say what to do about a flashlight that stays on | `4bf7592ff` |
| A phone that was opened with no reading in between counted as locked under Notification Center | `e453bd3c9` |

Only the first of them has a test. Two are text. The harness cannot reach the other four: the simulator answers S10 with "not possible", and in a rehearsal nobody answers in place of the runner.

## Deviations from Plan

### Corrections to SKELETON.md

1. **The front app under a banner.** SpringBoard is the answer only when it is named alone. This touches plans 07 and 09, which judge and take S16.
2. **Errors of S11 and S17.** The details that say a round or a surface could not be measured. This touches plans 07, 09 and 12.
3. **The session and the lock.** The `progress` lines, `read_hangs`, the four signals and when `lock_signal` is `unknown`. This touches plans 07, 09 and 12.
4. **Timeouts.** `wake` needs 120 seconds and `session_cycle` 300. The rule "five times the rehearsal, never under 60" would give both 60, because the rehearsal measures neither. This touches plan 07.
5. **The minimum counts, M8 and the time of the rehearsal.** They name what this plan added. This touches plans 06 and 07.

6. **The lock after the review.** The sentence "`lock_signal` is `locked` when one of them says so" was wrong, because Notification Center sets two of them. Now the lock has to be proven first. This touches plans 07, 09 and 12.
7. **S11 and S17 after the review.** `other_alert_open` for a round, a number that is posted again, Notification Center after `notify_stale`, `interrupted` for a surface that went with its app, and `light_not_as_it_was`. This touches plans 07, 09 and 12.
8. **After the second review.** The phone in the hand, `not_posted`, a surface that somebody closed, when a lock ends, and the row `meta` for a `lock_probe` that only waits. This touches plans 07, 09 and 12.
9. **No time below zero.** A line with one is refused by `results.mjs`. This touches every plan that writes a time.

### Auto-fixed issues

**1. [Rule 1 - Bug] A banner changed the answer of the private call for the front app.** See finding 3. Commit `0f312d5ab`.

**2. [Rule 1 - Bug] M7 failed a rehearsal in which every step had passed.** Task 1 gave each command its own list of statuses, and the camera key answers `no_call_found` here. The first full rehearsal ended with exit 1 for it. The same lines pass the corrected check, and the rehearsal was run again in full. Commit `7b64d0cc4`.

**3. [Rule 2 - Missing] The end of the session would have stopped the runner before it could say so.** See finding 1. The handler now asks iOS for the half minute that every app may have, and a hanging read ends the process after its answer, so that a tap on the icon starts a new runner. Commit `7752a81d5`.

### Differences from the text of the plan

- `lock_now` looks for the signal for 20 seconds and not ten. Protected data is said to go about ten seconds after the lock, so ten could have missed the only published signal by a moment.
- `notify_timed` reads the lock state when the notification is due and holds it as `lock_signal`. A round `locked` with `unknown` counts.
- `fixture_state` also gives `button_top`, and M7 fails when `tapButton` lies above 140 points. It lies at 287.
- M7 takes back the fixture's permissions before it starts, because iOS asks for each once per install. On the phone a second `surface_read` of `permission_alert` is `refused`, `already_asked`.
- `surface_touch` on `control_center` is `control_absent` on the simulator, which has no flashlight there.
- `Acts.swift`, `GestureScreen.swift` and `serve.test.mjs` changed although the plan does not list them.

**Impact on plan:** no scope was added beyond the three tasks.

## What was not shown

- **Everything that only a phone has:** the four signals on a real lock with a passcode, the volume buttons, the owner's four timings, the flashlight, a notification on a locked screen.
- **The two darwin states on a phone.** iOS may keep them from an app. Then they read `unlocked` for ever, and the other two signals have to do. `lock_probe` until `locked` then waits for `protected_data`, about ten seconds, because `cover_sheet` alone is no proof. `lock_now` does not wait for it.
- **One way in which an open phone still counts as locked.** After a proven lock the phone is opened with no reading in between, Notification Center is open at the next one, and it sets `lock_state` too. This follows from the code. It was not met on the simulator.
- **The prompt of another app over Notification Center.** The fix for it was shown over a banner only.
- **A cycle that really closes and reopens the session.** No call for it was found, so the loop ran only with a stand-in.

## What the next plans need to know

**Plan 06**: `onPhone { }` in `System.swift` is the branch for a command that the simulator cannot answer. `mayAnswer` in `checks.mjs` takes the statuses from `sim` in `rows.mjs`. New commands join the minimums and the rehearsal before `session_probe`, so that the two commands that may end a runner stay last.

**Plan 07**

- Give `wake` 120 and `session_cycle` 300 seconds.
- The parts of S3 are `probe`, `cycle` and `volume_buttons`, and the owner's `banner` and `by_hand`. Those of S10 are `signal`, `lock`, `read_locked` and `wake`, and the owner's `display_woke`.
- A `lock_probe` that only waits for the owner has the row `meta`: the two after the rounds `locked` and `face_down`, and the one at the start of `second-a.json`. Without it the last one replaces the reading of S10 in the table.
- `surface_read` comes before `surface_touch`, and each `permission_alert` command works once per install.
- All closed lists of arguments stand in `Commands.swift`, also those of this plan.
- A command of S3, S7, S10, S11 or S17 that fills one part only names it in `COMMANDS`, so a line that came without its step finds its cell.
- A step may post a notification under a number that was used before.
- After `invalidation_watch` the runner may have ended itself. `evidence` and `stop` behind it are then `not_sent`, as the contract has it.
- S16's verdict reads `switch_series` as before. Banners no longer change it.

**Plan 09**

- A Focus must be off, or no banner comes and the rounds are `no_banner`. The checklist of plan 08 says so already.
- `lock_probe` until `locked` with `reached` false means that the signals are silent or the phone was not locked. The Mac's `lock-state` line beside it tells which.
- For `locked` the owner locks the phone and leaves it. When it is opened before the notification is due, the line is `condition_not_met`, and the round can be made again.
- `lock_signal` `unknown` with `cover_sheet` `locked`, with or without `lock_state`, means that Notification Center was open, or that the lock was not proven yet. Close it and take the step again. A round `in_hand` or `other_app` is `condition_not_met` then.
- `light_not_as_it_was` beside `control_center` means that the flashlight is on. The owner turns it off, as step 1 of the plan says.
- `other_alert_open` on a surface line means that a prompt of another app is still open. Nobody but the owner answers it.
- When the volume buttons end the session, the line comes within about 15 seconds, and the runner is gone. That is an answer.

**Plan 12 and Phase 3**: read finding 1 beside the session lifetime, also if the phone should survive ten cycles.

## Known Stubs

None.

## Self-Check: PASSED

The two created files are there, the nine commits of the plan, the eleven after the review and the seven after the second one are in the log, and the figures above are from the results file and the logs of the runs they name.
