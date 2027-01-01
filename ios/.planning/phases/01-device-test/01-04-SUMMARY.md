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
  - "Minimum counts in M7 for every gesture, ten keys, the private calls and the typing methods, and checkWhole for the whole rehearsal"
  - "textFits in typing.mjs, by which buildLine and M7 count each typing cell again"
affects: [01-05, 01-06, 01-07, 01-08, 01-09, 01-11, 01-12]

tech-stack:
  added: []
  patterns:
    - "An Act says how a gesture is aimed, what proves it, how long the proof may take and when its app is lost. Only the proof makes it count"
    - "A press that only prepares a measurement may be made again. A press that is measured never is"
    - "A part of a row can be filled by another row's lines, with from in rows.mjs"
    - "A command that sends lines of other commands calls answer(Request(...)) with its own id, so each line goes the usual way"
    - "What the runner types stands in the runner and in typing.mjs, and only checksums are compared"
    - "An answer that the Mac can count again is counted again in buildLine (COUNTED_AGAIN), and one that does not hold is an error"
    - "A proof never waits for the network"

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
    - ios/spike/harness/pages.mjs
    - ios/spike/harness/render.mjs
    - ios/spike/harness/results.mjs
    - ios/spike/harness/rows.mjs
    - ios/spike/harness/scripts/rehearsal.json
    - ios/spike/MEASUREMENTS.md
    - ios/spike/test/check.test.mjs
    - ios/spike/test/checks.test.mjs
    - ios/spike/test/pages.test.mjs
    - ios/spike/test/render.test.mjs
    - ios/spike/test/results.test.mjs
    - ios/spike/test/serve.test.mjs
    - ios/AGENTS.md
    - ios/.planning/phases/01-device-test/SKELETON.md
    - ios/.planning/phases/01-device-test/01-07-PLAN.md
    - ios/.planning/phases/01-device-test/01-08-PLAN.md
    - ios/.planning/phases/01-device-test/01-11-PLAN.md

key-decisions:
  - "A typing cell in which nothing could be typed is an error with its cause. Not exact is only a text that arrived wrong, or a method that could not give it"
  - "The fields are emptied before one gets the focus, because a text left in a field kept the focus there or lay selected"
  - "The app switcher counts as open when its cards are narrower than the screen, because its view is in SpringBoard's tree while an app is in front"
  - "Return is a line feed for typeKey, and Delete is the key on the screen, because XCTest's own names for the two do nothing on iOS"
  - "M7 and M8 keep the simulator's keyboard on the screen, which it hides while the Mac's keyboard counts as attached"
  - "A cell of S8 whose time since the restart was not told stands in a matrix named unknown and in no window"
  - "A private typing call that is there and gives an error is a method that could not give the text, so the cell is not exact and not an error"
  - "A typing run waits up to a minute for somebody to answer a prompt, and then ends as other_alert_open"
  - "Both pages for Safari are in one document, and a tap on the link asks for nothing"

requirements-completed: []

duration: 150min, without the review and the two looks after it
completed: 2027-01-01
---

# Phase 1 Plan 04: Gestures, keys and typing Summary

**The runner makes eight gestures twenty times each and counts only those whose effect it reads back, by public calls and by the private touch path. It draws a path through five points, presses fifteen keys with a proof for each, and types four scripts into four kinds of field by four methods, judged by length and checksum. On the simulator all 19 series landed 20 of 20, and every one of the sixteen fields and scripts was exact by some method.**

No phone was contacted, nothing was signed with a team, nothing was installed with a package manager, and no requirement is answered by this plan. `spike/MEASUREMENTS.md` still shows seventeen "Not checked" rows.

## Performance

- **Duration:** about 150 min in two sittings. The first one was cut off in Task 1. The review and what it changed came on top
- **Completed:** the tasks on 2026-12-30, what the review found on 2026-12-31, the last run of all checks on 2027-01-01
- **Tasks:** 3 of 3
- **Files:** 6 created, 25 changed, all under `ios/`

## Checks on this Mac

M3 to M8 ran on `38f9711a4`, the last commit that changed anything but text, with the same Swift code in all of them. M1, M2 and M9 ran again on the commit of this summary.

| Check | Result | Time |
|---|---|---|
| M1 `node spike/check.mjs` | exit 0 | under 1 s |
| M2 `node --test spike/test/*.test.mjs` | 270 passed, 0 failed, on this Mac's Node and on Node 20.20.2 | about 85 s |
| M3, M4, M5, M6 | ok | 6 s together, on top of an earlier build |
| M7 `checks.mjs m7 --script rehearsal` | ok, 142 lines: 138 `value`, 3 `not_possible_on_simulator`, 1 `no_call_found` | 1,118 s |
| M8 `checks.mjs m8` | ok | 217 s |
| M9 `render.mjs --check` | exit 0 | under 1 s |

## What the simulator answered

From the one full rehearsal on the final code. **None of it is evidence for a row, and the times are not the phone's.** The load average of the Mac was between 3 and 36 whenever it was read.

**S7, twenty times each**

| Gesture | Target | Call | Landed | Mean | Slowest proof |
|---|---|---|---|---|---|
| tap_element | uikit_button, swiftui_row, safari_link, keyboard_key | public | 20 of 20 on each | 577, 552, 328, 312 ms | 53 ms |
| tap_point | the same four | public | 20 of 20 on each | 587, 559, 340, 355 ms | 67 ms |
| tap_point | the same four | private | 20 of 20 on each | 284, 285, 284, 285 ms | 73 ms |
| long_press | long_press_target | public, private | 20 of 20 on each | 1,244, 1,219 ms | 33 ms |
| swipe | swipe_target | public | 20 of 20 | 447 ms | 16 ms |
| drag | drop_zone | public | 20 of 20 | 1,205 ms | 16 ms |
| home | springboard | public | 20 of 20 | 469 ms | 36 ms |
| app_switcher | springboard | public | 20 of 20 | 2,214 ms | 85 ms |
| open_link | safari_page | public | 20 of 20 | 105 ms | 2,221 ms |

The path of several points went through 5 of 5 zones. Of the fifteen keys ten landed with their proof. `volume_up`, `volume_down` and `lock` are not possible on the simulator. `camera` is `no_call_found`, because this model of simulator has no such button. `action` was pressed, took 14 seconds and changed nothing in front, so it reads "not landed, looked for by front_app_changed".

**S8, 65 cells in 383 s.** The first 48 took 240 s, and the slowest cell 22 s.

| Method | Time for its 16 cells | Exact |
|---|---|---|
| xctest_text | 64 s | all but Korean and emoji in the secure field |
| private_text | 64 s | the same |
| paste | 112 s | all sixteen. iOS never asked |
| key_taps | 141 s | ASCII in all four fields. The other scripts have no key on the English keyboard |

The rehearsal before the review came to the same counts under a load average of 60 to 75. Its 65 cells took 517 s: 88, 95, 152 and 178 s for the methods, and 28 s for the slowest cell.

### Findings that matter for the phone

1. **The private touch is faster than a public tap,** 0.28 s against 0.31 to 0.59, probably because it does not wait for the app to come to rest. Both landed every time.
2. **The app switcher is always in SpringBoard's tree.** `AppSwitcherContentView` exists while an app is in front. The proof of plan 03's `app_switcher` case was hollow for the same reason. It asked for the view, and now asks for small cards.
3. **`typeKey` with XCTest's `.return` and `.delete` does nothing on iOS.** `typeText` takes both. This matters for TOOL-A03, the product's `press_key`.
4. **A text left in a field gets in the way.** With the three letters "aaa" in the plain field no tap moved the focus to the next one, 24 taps of 24 in two runs. After the focus came back to a field with six or eight letters, the next key replaced all of them.
5. **`typeKey` sends the keyboard below the screen for about a second.** A tap on a key of the screen right behind it fails.
6. **Typed text passes under an alert, and taps do not.** With the prompt of Maps over the fixture `xctest_text` was exact, and every key tap was lost.
7. **A fixture that loses the front in the middle of a key press can hold XCTest up.** Maps was opened between two key taps and the fixture brought back under its prompt. From then on XCTest waited 60 s for the fixture to come to rest, twice for each tap. A question that came up over the fixture with no change of app did not do this.

## When a cell is an error, and when it is not exact

S8 is a stop rule, so the two are kept apart. SKELETON.md now says the same.

| What happened | Status | `detail` |
|---|---|---|
| The fields could not be emptied or the field was not there, also after one new start of the fixture, or the field took no focus | `error` | `not_cleared`, `no_field`, `not_focused` |
| The keyboard never came up within ten seconds | `error` | `no_keyboard` |
| An alert lay over the fixture before the typing, or came while the field got the focus | `error` | `other_alert_open` |
| The fixture left the front or ended, or an alert came in the middle, also one that somebody answered before the cell was over | `error` | `interrupted` |
| Another field had the focus afterwards, or none because iOS ended the process of the web page, and the text was not exact | `error` | `focus_lost` |
| The checksums are not those of the text, or `exact` says something else than they do. The Mac finds this, and the line keeps its value | `error` | `checksum_mismatch` |
| The private call is not there, or it raised | `probe_missing`, `probe_raised` | the name, or the exception |
| The text arrived wrong or not at all within five seconds | `value`, `exact` false | none |
| A character has no key, the menu showed no Paste, the pasteboard took nothing | `value`, `exact` false | `key_not_on_keyboard`, `no_paste_menu`, `pasteboard_not_set` |
| XCTest found an issue in the typing and the text did not arrive | `value`, `exact` false | `xct_issue:<type>` |
| The private call is there and gave an error | `value`, `exact` false | `<domain>:<number>`, `not_played`, `no_path` |

An `error` line of the runner repeats its field, script and method and holds no `exact`. The renderer counts neither it nor a missing call as a text that arrived wrong.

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
5. **After the review:** ten commits, `463374c8b` to `a81df9dce`, and three after a second look, `0dce04db2`, `a0d0e3b95` and `38f9711a4`

`713fcef45` was committed at 13:03 by another session on this branch, while the unfinished work of the first sitting was being read. Its text says that the series had not been recorded as run. They have been since.

## What the review found

Two reviews of the finished plan found ten faults. All ten are closed, shown by runs before and after or by a test.

| Commit | What was wrong, and what holds now |
|---|---|
| `463374c8b` | The Mac took the runner's `exact` as it came. `buildLine` and M7 count it again from the checksums, and a cell that does not hold is `error`, `checksum_mismatch` |
| `8800c9088` | A run that was cut short after four cells read "4 of 16 exact". S8 now adds "12 Not checked", in its cell and below the matrix |
| `4d70bf567` | The type run of the rehearsal, the eighth hour to the second and S7's `lock` cell had no test that noticed a fault. They have one. M7 also fails on a rehearsal that lacks one of the four exact ASCII lines |
| `f4b57c0d1` | M7 passed when most gestures, every key, every private call and three of the four methods did nothing. Each has a minimum now, but for the five keys that do nothing one could see on the simulator |
| `db735c154` | Plans 08 and 11 took a cell that was never typed for a typed one, and plan 07 would have looked for a marker that was never typed. They take answered lines only |
| `cc52a62a3` | The proof of a tap on the link in Safari was a page from the network, and a page that came 14 s late turned a tap that landed into a miss. Both pages are in one document now, and a link shows the other one without a request |
| `84ae35477` | A private typing call that gave an error was an `error` line, which is no line by that method. S8 could never have read `fail` on a phone where that call always fails. The cell is not exact now, with the error as its detail |
| `af82f41df` | When iOS ended the process of the fixture's web page, 13 of 17 cells were lost. The page loads again, and a fixture whose fields cannot be emptied is started anew once. Without the reload, which was taken out for the test, the new start alone saved every cell but the one in hand |
| `b488e737b` | A typing run under the prompt of another app used up its cells at three seconds each and closed as a whole run. It waits up to a minute for an answer and then ends as `other_alert_open` |
| `a81df9dce` | The banner of a message took long presses: with messages of two lines 1 of 20 landed by the private call. The screens `gestures` and `nav` begin 100 points lower, and with banners all the time 20 of 20 landed by both calls. An alert that comes while a field gets the focus is named |

## What the second look changed

The ten commits were read and run as new code. One of them had opened a new hole, and two sentences for the owner's sittings had been left behind.

| Commit | What was wrong, and what holds now |
|---|---|
| `38f9711a4` | Since `b488e737b` the owner is told to answer a question that covers the screen. Such a question at the tenth key, answered before the last, gave `exact` false with 30 of 40 characters and no reason. A paste said `no_paste_menu`. Now `key_taps` looks for an alert before each key and `paste` before each hold, and the cell is `interrupted`. In a run with a question in nine cells all nine said so, and the others were what they are without one |
| `a0d0e3b95` | A run that ends under a prompt leaves cells without a line. Plan 08 would have noted them as "outside ten minutes". Plans 08 and 11 now give the detail of the run |
| `0dce04db2` | No test noticed when a cell without a checksum of what arrived passed. One does |

**Run on the final code, with planted faults in scratch copies where the simulator does not give them by itself:**

- A prompt that nobody answers, raised while the fifth cell got its focus: that cell was `other_alert_open`, the run ended 60 s later with the same detail, and the other twelve cells have no line.
- A prompt that lay over the fixture while `xctest_text` typed: the text was exact all the same. When the run waited, `stop` ended it in under a second.
- 41 banners during a typing run, and banners during taps, drags, swipes and the path: everything landed, and every cell was what it is without them.
- An odd number of taps on the link leaves page B in Safari. Every command that came next began on page A, and all of them landed.
- M8 on a copy without the 100 points failed at its new step, with 0 of 10.

## Deviations from Plan

### Corrections to SKELETON.md

1. **Typing cells.** The paragraph on presses has one for typing beside it, as in the table above. It also says that a `probe_missing` or `probe_raised` cell is a line by that method that is not exact, which the rule for S8 needs. This touches plans 07, 08, 11 and 12.
2. **The keyboard of the simulator.** M7 and M8 turn off the setting that hides it. This touches plans 05, 06 and 07, whose commands use the keyboard.
3. **Emoji.** The text on `spike/check.mjs` names the new check. This touches plan 07, which extends that file.

The review added five more:

4. **`checksum_mismatch`.** The Mac counts a typing cell again, as it does a `stable_key`. This touches plans 06 and 07.
5. **The minimum counts.** They name what the simulator did every time, for every gesture, ten keys, the private calls and the methods. This touches plans 05, 06 and 07, which change the same files.
6. **A private call that gives an error.** The text on typing names the details of such a cell. This touches plan 07.
7. **A prompt during a `type_run`.** The run waits up to a minute, and its step has a `timeout_s` of 120. This touches plans 07, 08 and 11.
8. **M8.** It sends banners during a series of long presses, and a `type_run` under the prompt of Maps.

The second look added one:

9. **An alert in the middle of a cell.** `key_taps` looks for one before each key and `paste` before each hold. This touches nothing in the later plans.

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
- The `type_run` of the rehearsal has a `timeout_s` of 120 and not 90.
- The pages of plan 03 are one document at `/a`. `/b` is 404.
- `checks.test.mjs`, `pages.mjs`, `Reads.swift`, `FrontApp.swift`, `AGENTS.md` and SKELETON.md changed although the plan does not list all of them for each task.
- The tests of a matrix split its text wrongly. They were corrected together with the renderer.

**Impact on plan:** no scope was added beyond the three tasks.

## What was not shown

- **The question of iOS before a paste.** The answer to it (`Allow Paste`) is built and was never needed: a paste through the menu raised no question, and a read of the pasteboard by the fixture gave nothing and asked nothing. When the question comes on the phone and the button has another name, the cell is `interrupted`, and the run waits a minute for the owner to answer.
- **The keyboard's introduction on a new phone.** The simulator did not show it. The tap on Continue is built and was never made.
- **The keys that only a phone has.** M5 compiles their calls.
- **A test for three of the fixes.** What a dead web page, an error of the private typing call and a question that is answered in the middle of a cell come to was shown in scratch copies only. Neither M7 nor M8 would notice if one of them came back.

## What the next plans need to know

**For every later plan**

- `focus(_:)` in `Acts.swift` empties the four fields, gives one of them the focus and comes back with the keyboard up. When the fields cannot be emptied or one is not there, it starts the fixture anew once. `hasFocus(_:)` asks the fixture which field has it.
- `attempt` and `Act` are private to `Acts.swift`. `play(_:_:)` sends any path of the private calls, and `find(_:_:)` in `Probes.swift` looks up a call without making it.
- The rehearsal takes 19 minutes on a quiet Mac and 25 on a busy one, and M8 about four.
- M7 fails when a gesture lands fewer than 18 of 20, when one of the ten keys does not land, when a private call is missing, and when ASCII by any method or any script by `paste` is not exact. A plan that moves something on the screens `tap`, `gestures`, `fields` or `nav` sees it there.
- The banner of a message takes what is pressed under it, in the top 140 points of the screen: one with two lines ends at 138. `gestures` and `nav` begin below it. What is pressed on `tap` and `fields` lies below it too, because of where those screens are, and nothing holds it there.

**Plan 05** adds six views to the screen `tap`, which stands in the middle of the screen and grows both ways. `tapButton` must stay below the banner. The plan can call `pressLock()`. Its `lock_now` line of row S10, part `lock`, fills S7's cell for the lock key by itself. Until then that cell reads "Not checked".

**Plan 06**: `buildLine` counts a `type_cell` line again, so `collect` needs nothing for it when it builds its lines there.

**Plan 07**

- The test that every part of `ROWS` has a step must take a part with `from` as covered by the step of the other row.
- S7's verdict takes `S7_BAR` and `tapPaths` and gets `null` when no pair was counted on all targets. An `act_series` line without `landed` is no miss.
- S8's verdict reads lines with status `value` for what arrived. A cell has failed when each of the four methods has a line that is `value` and not exact, `probe_missing` or `probe_raised`. An `error` line is none of these.
- The part `marker_search` by `mac` under S8 is shown below the matrices without a change to the renderer.
- Give a `type_run` a `timeout_s` of 120: a minute for the answer to a prompt and a minute for a cell. The slowest cell took 22 to 28 s here, and the whole run six to nine minutes.
- A `type_run` line with status `error` is a run that ended early. The cells after its last line have no line.

**Plans 08 and 11** list the missing typing cells with a one-liner that takes answered lines only. It was run on ten made-up files, among them one with nothing but errors, one cut short after four cells and one with the cable in. Plan 11 offers the late run again only when all 48 cells are missing. One that ended under a prompt after a few cells leaves S8 at `not checked`, although the late run can be repeated. Whoever runs that plan may want to offer it then as well.

**Plan 08**

- The first three methods took 240 to 336 s here, so they fit into the ten minutes after a restart when the run starts within the first four.
- The runner sets the pasteboard from the background. A phone may refuse that. The paste cells then say `pasteboard_not_set`, and Korean and emoji in the secure field have no method.
- The key taps need the English keyboard. The owner removes other keyboards or puts English first.
- `action` with `landed` 0 says only that the same app stayed in front. The owner sees what the button did.

## Known Stubs

None.

## Self-Check: PASSED

The six created files are there, the nine commits of the plan, the ten after the review and the three after the second look are in the log, and the figures above are from the results files or the logs of the runs they name.
