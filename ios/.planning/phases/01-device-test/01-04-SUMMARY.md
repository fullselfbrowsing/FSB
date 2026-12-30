---
phase: 01-device-test
plan: 04
subsystem: testing
tags: [swift6, xcuitest, node, simulator, gestures, keyboard, typing, private-api, measurement]

requires:
  - "01-01: the TLS server, the result line, the renderer, prepare and the Xcode project"
  - "01-02: the script engine, the runner with its probes, and the checks M7 and M8"
  - "01-03: show, bringFixtureForward, isAlertOpen, the two pages for Safari, rehearsal.json and the cells of the renderer"
provides:
  - "The runner commands act_series, multi_point_path and press_key (S7)"
  - "The runner commands type_cell and type_run (S8)"
  - "Fixture screens gestures, fields and nav, and swiftuiRow on the screen tap"
  - "typing.mjs: the four scripts, the marker's text, the checksum and the window rule"
  - "S7_BAR and tapPaths, the tap path of D-21, for plan 07's verdict"
  - "The cells of S7 and S8 in the renderer, and checkTyping in M7"
  - "pressLock() in Acts.swift, for plan 05's lock_now"
affects: [01-05, 01-06, 01-07, 01-08, 01-09, 01-11, 01-12]

tech-stack:
  added: []
  patterns:
    - "An Act says how a gesture is aimed, what proves it, how long the proof may take and when its app is lost. Only the proof makes it count"
    - "A press that only prepares a measurement may be made again. A press that is measured never is"
    - "A part of a row can be filled by another row's lines, with from in rows.mjs"
    - "A command that sends lines of other commands calls answer(Request(...)) with its own id, so each line goes the usual way"
    - "What the runner types stands in the runner and in typing.mjs, and only checksums are compared"

key-files:
  created:
    - ios/spike/App/FieldsScreen.swift
    - ios/spike/App/GestureScreen.swift
    - ios/spike/Runner/Acts.swift
    - ios/spike/Runner/Typing.swift
    - ios/spike/harness/typing.mjs
    - ios/spike/test/typing.test.mjs
  modified:
    - ios/spike/App/FixtureApp.swift
    - ios/spike/Runner/Commands.swift
    - ios/spike/Runner/FrontApp.swift
    - ios/spike/Runner/Probes.swift
    - ios/spike/Runner/Reads.swift
    - ios/spike/Runner/RunTest.swift
    - ios/spike/check.mjs
    - ios/spike/harness/checks.mjs
    - ios/spike/harness/render.mjs
    - ios/spike/harness/results.mjs
    - ios/spike/harness/rows.mjs
    - ios/spike/harness/scripts/rehearsal.json
    - ios/spike/MEASUREMENTS.md
    - ios/spike/test/check.test.mjs
    - ios/spike/test/checks.test.mjs
    - ios/spike/test/render.test.mjs
    - ios/spike/test/results.test.mjs
    - ios/AGENTS.md
    - ios/.planning/phases/01-device-test/SKELETON.md

key-decisions:
  - "A typing cell in which nothing could be typed is an error with its cause. Not exact is only a text that arrived wrong, or a method that could not give it"
  - "The fields are emptied before one gets the focus, because a text left in a field kept the focus there or lay selected"
  - "The app switcher counts as open when its cards are narrower than the screen, because its view is in SpringBoard's tree while an app is in front"
  - "Return is a line feed for typeKey, and Delete is the key on the screen, because XCTest's own names for the two do nothing on iOS"
  - "M7 and M8 keep the simulator's keyboard on the screen, which it hides while the Mac's keyboard counts as attached"
  - "A cell of S8 whose time since the restart was not told stands in a matrix named unknown and in no window"

requirements-completed: []

duration: 150min
completed: 2026-12-30
---

# Phase 1 Plan 04: Gestures, keys and typing Summary

**The runner makes eight gestures twenty times each and counts only those whose effect it reads back, by public calls and by the private touch path. It draws a path through five points, presses fifteen keys with a proof for each, and types four scripts into four kinds of field by four methods, judged by length and checksum. On the simulator all 19 series landed 20 of 20, and every one of the sixteen fields and scripts was exact by some method.**

No phone was contacted, nothing was signed with a team, nothing was installed with a package manager, and no requirement is answered by this plan. `spike/MEASUREMENTS.md` still shows seventeen "Not checked" rows.

## Performance

- **Duration:** about 150 min in two sittings. The first one was cut off in Task 1
- **Completed:** 2026-12-30
- **Tasks:** 3 of 3
- **Files:** 6 created, 19 changed, all under `ios/`

## Checks on this Mac

All of them ran on the final code of the plan. The Swift code did not change between M4, M7 and M8.

| Check | Result | Time |
|---|---|---|
| M1 `node spike/check.mjs` | exit 0 | under 1 s |
| M2 `node --test spike/test/*.test.mjs` | 252 passed, 0 failed, on this Mac's Node and on Node 20.20.2 | about 85 s |
| M3, M4, M5, M6 | ok | under 15 s together |
| M7 `checks.mjs m7 --script rehearsal` | ok, 142 lines: 138 `value`, 3 `not_possible_on_simulator`, 1 `no_call_found` | 1,400 s |
| M8 `checks.mjs m8` | ok | 184 s |
| M9 `render.mjs --check` | exit 0 | under 1 s |

## What the simulator answered

From the one full rehearsal. **None of it is evidence for a row, and the times are not the phone's.** The Mac was under a load average of 60 to 75 meanwhile.

**S7, twenty times each**

| Gesture | Target | Call | Landed | Mean | Slowest proof |
|---|---|---|---|---|---|
| tap_element | uikit_button, swiftui_row, safari_link, keyboard_key | public | 20 of 20 on each | 596, 580, 848, 363 ms | 192 ms |
| tap_point | the same four | public | 20 of 20 on each | 617, 570, 870, 412 ms | 772 ms |
| tap_point | the same four | private | 20 of 20 on each | 285, 282, 284, 285 ms | 179 ms |
| long_press | long_press_target | public, private | 20 of 20 on each | 1,262, 1,221 ms | 112 ms |
| swipe | swipe_target | public | 20 of 20 | 492 ms | 103 ms |
| drag | drop_zone | public | 20 of 20 | 1,269 ms | 137 ms |
| home | springboard | public | 20 of 20 | 468 ms | 51 ms |
| app_switcher | springboard | public | 20 of 20 | 2,277 ms | 281 ms |
| open_link | safari_page | public | 20 of 20 | 159 ms | 3,957 ms |

The path of several points went through 5 of 5 zones. Of the fifteen keys ten landed with their proof. `volume_up`, `volume_down` and `lock` are not possible on the simulator. `camera` is `no_call_found`, because this model of simulator has no such button. `action` was pressed, took 11 to 15 seconds and changed nothing in front, so it reads "not landed, looked for by front_app_changed".

**S8, 65 cells in 517 s.** The first 48 took 336 s, and the slowest cell 28 s.

| Method | Time for its 16 cells | Exact |
|---|---|---|
| xctest_text | 88 s | all but Korean and emoji in the secure field |
| private_text | 95 s | the same |
| paste | 152 s | all sixteen. iOS never asked |
| key_taps | 178 s | ASCII in all four fields. The other scripts have no key on the English keyboard |

On a quieter Mac the same run took 450 s: 67, 66, 113 and 199 s.

### Findings that matter for the phone

1. **The private touch is faster than a public tap,** 0.28 s against 0.36 to 0.87, probably because it does not wait for the app to come to rest. Both landed every time.
2. **The app switcher is always in SpringBoard's tree.** `AppSwitcherContentView` exists while an app is in front. The proof of plan 03's `app_switcher` case was hollow for the same reason. It asked for the view, and now asks for small cards.
3. **`typeKey` with XCTest's `.return` and `.delete` does nothing on iOS.** `typeText` takes both. This matters for TOOL-A03, the product's `press_key`.
4. **A text left in a field gets in the way.** With the three letters "aaa" in the plain field no tap moved the focus to the next one, 24 taps of 24 in two runs. After the focus came back to a field with six or eight letters, the next key replaced all of them.
5. **`typeKey` sends the keyboard below the screen for about a second.** A tap on a key of the screen right behind it fails.

## When a cell is an error, and when it is not exact

S8 is a stop rule, so the two are kept apart. SKELETON.md now says the same.

| What happened | Status | `detail` |
|---|---|---|
| The fields could not be emptied, or the field was not there or took no focus | `error` | `not_cleared`, `no_field`, `not_focused` |
| The keyboard never came up within ten seconds | `error` | `no_keyboard` |
| An alert lay over the fixture before the typing | `error` | `other_alert_open` |
| The fixture left the front, ended, or an alert came in the middle | `error` | `interrupted` |
| Another field had the focus afterwards, and the text was not exact | `error` | `focus_lost` |
| The private call is not there, or it raised | `probe_missing`, `probe_raised` | the name, or the exception |
| The text arrived wrong or not at all within five seconds | `value`, `exact` false | none |
| A character has no key, the menu showed no Paste, the pasteboard took nothing | `value`, `exact` false | `key_not_on_keyboard`, `no_paste_menu`, `pasteboard_not_set` |
| XCTest found an issue in the typing and the text did not arrive | `value`, `exact` false | `xct_issue:<type>` |

An `error` line repeats its field, script and method and holds no `exact`. The renderer counts neither it nor a missing call as a text that arrived wrong.

**Shown by planted faults in a scratch copy:** with the fixture ended, sent behind the Home Screen, or the focus moved right before the typing, eleven of twelve cells by all four methods were `interrupted` or `focus_lost`. The twelfth was a paste, which presses its own field again, and it was exact. The cell after them was exact too. `no_keyboard` came up five times while the simulator hid its keyboard.

## Task Commits

1. **Task 1: S7 by public calls**
   - `081cc9ef0` (test): failing tests
   - `713fcef45` (feat): eight gestures proved by a change read back
   - `2b3d6895b` (fix): the proof of the app switcher, and a lost app is no proof
2. **Task 2: the private touch path, the path and the keys**
   - `f6e18b472` (test): failing tests
   - `8ab40863b` (feat): the private route, the path of five points and the fifteen keys
3. **Task 3: S8**
   - `a51229b1b` (test): failing tests
   - `1f2c9334c` (feat): the cells, the run, the matrices and the emoji check
   - `36de8fc8d` (test): M7 holds every rehearsal to the rules of a typing run
4. **Docs:** `c57eeee3e`, SKELETON.md and AGENTS.md

`713fcef45` was committed at 13:03 by another session on this branch, while the unfinished work of the first sitting was being read. Its text says that the series had not been recorded as run. They have been since.

## Deviations from Plan

### Corrections to SKELETON.md

1. **Typing cells.** The paragraph on presses has one for typing beside it, as in the table above. It also says that a `probe_missing` or `probe_raised` cell is a line by that method that is not exact, which the rule for S8 needs. This touches plans 07, 08, 11 and 12.
2. **The keyboard of the simulator.** M7 and M8 turn off the setting that hides it. This touches plans 05, 06 and 07, whose commands use the keyboard.
3. **Emoji.** The text on `spike/check.mjs` names the new check. This touches plan 07, which extends that file.

### Auto-fixed issues

**1. [Rule 1 - Bug] A gesture counted as landed when its app was lost.** The wait ended on either, and both gave a time. Only the proof ends it now. Commit `2b3d6895b`.

**2. [Rule 1 - Bug] The app switcher was taken for open at any time.** The first series ended as `not_in_front`, because the proof was true before the gesture. `switch_series` of plan 03 used the same sign and now uses the new one. It was right 50 of 50 with it. Commit `2b3d6895b`.

**3. [Rule 1 - Bug] The keyboard stayed below the screen on the simulator.** It came up in some runs only, by chance. Commit `8ab40863b`.

**4. [Rule 1 - Bug] The fixture did not hear of every change of focus.** SwiftUI's `FocusState` does not see a focus that goes to a UIKit field. `focusedField` comes from UIKit's notifications now, and from the web page itself. Commit `8ab40863b`.

### Differences from the text of the plan

- `act_series` also gives `max_proof_ms`, the longest time that a proof took. A press gets five seconds before it counts as missed, `open_link` and the link in Safari ten.
- `S7_BAR` and the lists stand in `rows.mjs` as planned. `KEYS`, `FIELDS` and `METHODS` stand beside them.
- `type_cell` takes an optional `marker`, which it needs for the script `marker` and refuses for every other.
- S8 also names, below the matrices, what kept a method from its text, how often iOS asked before a paste, the time of each run and whether the marker was typed exactly.
- `checks.test.mjs`, `Reads.swift`, `FrontApp.swift`, `AGENTS.md` and SKELETON.md changed although the plan does not list all of them for each task.
- The tests of a matrix split its text wrongly. They were corrected together with the renderer.

**Impact on plan:** no scope was added beyond the three tasks.

## What was not shown

- **The question of iOS before a paste.** The answer to it (`Allow Paste`) is built and was never needed: a paste through the menu raised no question, and a read of the pasteboard by the fixture gave nothing and asked nothing. When the question comes on the phone and the button has another name, the cell is `interrupted`.
- **The keyboard's introduction on a new phone.** The simulator did not show it. The tap on Continue is built and was never made.
- **The keys that only a phone has.** M5 compiles their calls.

## What the next plans need to know

**For every later plan**

- `focus(_:)` in `Acts.swift` empties the four fields, gives one of them the focus and comes back with the keyboard up. `hasFocus(_:)` asks the fixture which field has it.
- `attempt` and `Act` are private to `Acts.swift`. `play(_:_:)` sends any path of the private calls, and `find(_:_:)` in `Probes.swift` looks up a call without making it.
- The rehearsal takes about 25 minutes.

**Plan 05** can call `pressLock()`. Its `lock_now` line of row S10, part `lock`, fills S7's cell for the lock key by itself. Until then that cell reads "Not checked".

**Plan 07**

- The test that every part of `ROWS` has a step must take a part with `from` as covered by the step of the other row.
- S7's verdict takes `S7_BAR` and `tapPaths` and gets `null` when no pair was counted on all targets. An `act_series` line without `landed` is no miss.
- S8's verdict reads lines with status `value` for what arrived. A cell has failed when each of the four methods has a line that is `value` and not exact, `probe_missing` or `probe_raised`. An `error` line is none of these.
- The part `marker_search` by `mac` under S8 is shown below the matrices without a change to the renderer.
- Give a `type_run` a `timeout_s` of 90. The slowest cell took 28 s here. The whole run took nine minutes.

**Plans 08 and 11** list the missing typing cells with a one-liner that looks at `l.value` only. An `error` line repeats its field, script and method, so such a cell would be taken for typed. The one-liners need `l.status==='value'` as well.

**Plan 08**

- The first three methods took 246 to 336 s here, so they fit into the ten minutes after a restart when the run starts within the first four.
- The runner sets the pasteboard from the background. A phone may refuse that. The paste cells then say `pasteboard_not_set`, and Korean and emoji in the secure field have no method.
- The key taps need the English keyboard. The owner removes other keyboards or puts English first.
- `action` with `landed` 0 says only that the same app stayed in front. The owner sees what the button did.

## Known Stubs

None.

## Self-Check: PASSED

The six created files are there, the nine commits are in the log, and every figure above is from the results files or the logs of the runs it names.
