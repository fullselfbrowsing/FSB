---
phase: 01-device-test
plan: 03
subsystem: testing
tags: [swift6, xcuitest, node, simulator, accessibility-tree, front-app, private-api, measurement]

requires:
  - "01-01: the TLS server, the result line, the renderer, prepare and the Xcode project"
  - "01-02: the script engine, the runner with its probes, and the checks M7 and M8"
provides:
  - "The runner commands read_tree, read_series and screenshot_cost (S4, S9)"
  - "The runner commands web_content and stable_key (S5, S6)"
  - "The runner commands set_apps, front_app, switch_series, launch_app, app_list_probe and probe_cost (S16)"
  - "Fixture screens eager, recycled and web, and the buttons askSystemAlert and shareButton on the screen tap"
  - "key.mjs (the content key, computed on both sides) and pages.mjs (two fixed pages for Safari)"
  - "scripts/rehearsal.json, the script that every later plan of the Mac half extends"
  - "The cells of S4, S5, S6, S9 and S16 in the renderer"
affects: [01-04, 01-05, 01-06, 01-07, 01-08, 01-09, 01-12]

tech-stack:
  added: []
  patterns:
    - "A row whose cells need more than the last line of each part is one entry in CELLS of render.mjs (asks, words, answer, details)"
    - "What another app shows is counted inside the runner: TreeSize and WebContent hold numbers only"
    - "An app has a key everywhere outside the runner. Its bundle id goes in with set_apps and never comes out"
    - "An argument may be optional with a value in its place, and an Answer may be thrown to end a command"
    - "A minimum count is checked by shortfallOf inside checkLines, and a test can call both"
    - "The fixture tells which screen is open by an identifier, and the runner remembers none"
    - "A command that needs the fixture waits for bringFixtureForward or show, and never acts right behind activate()"

key-files:
  created:
    - ios/spike/App/ListScreens.swift
    - ios/spike/App/WebScreens.swift
    - ios/spike/Runner/Reads.swift
    - ios/spike/Runner/FrontApp.swift
    - ios/spike/harness/key.mjs
    - ios/spike/harness/pages.mjs
    - ios/spike/harness/scripts/rehearsal.json
    - ios/spike/test/checks.test.mjs
    - ios/spike/test/key.test.mjs
    - ios/spike/test/pages.test.mjs
  modified:
    - ios/spike/App/FixtureApp.swift
    - ios/spike/Runner/BuildConfig.swift
    - ios/spike/Runner/Commands.swift
    - ios/spike/Runner/Probes.swift
    - ios/spike/Runner/RunTest.swift
    - ios/spike/Runner/Wire.swift
    - ios/spike/harness/checks.mjs
    - ios/spike/harness/render.mjs
    - ios/spike/harness/results.mjs
    - ios/spike/harness/rows.mjs
    - ios/spike/harness/run.mjs
    - ios/spike/harness/scripts/smoke.json
    - ios/spike/MEASUREMENTS.md
    - ios/spike/test/prepare.test.mjs
    - ios/spike/test/render.test.mjs
    - ios/spike/test/results.test.mjs
    - ios/spike/test/serve.test.mjs
    - ios/spike/test/stand-in.mjs
    - ios/AGENTS.md
    - ios/.planning/phases/01-device-test/SKELETON.md

key-decisions:
  - "A switch that did not come about is made again, three times in all, and then ends the series with an error, because it is no wrong answer about the front app"
  - "An app that is not running is started by the private launch call first, because activate() waits more than five minutes for an app that is not installed"
  - "launch_app counts an app as opened when the private front-app call names it, because its public state can be that of an earlier time"
  - "A page that Safari fetched and whose heading never came is a value with the detail no_heading. One that nobody fetched is an error, page_not_fetched, and only the harness can tell the two apart"
  - "The key check of stable_key stands in buildLine, so that lines brought in by collect go through it too"
  - "probe_cost gives the time to make the app objects and the time to scan them apart, because nearly all of the cost is in making them. It also gives how many app objects the process had made before, because the cost grows with them"

requirements-completed: []

duration: 80min
completed: 2026-12-30
---

# Phase 1 Plan 03: Reading the screen and finding the front app Summary

**The runner reads the fixture and any of ten apps by the public call and by the private bounded one, and lets out numbers only. It finds web content in its own web view and in Safari, computes a key that survives scroll-and-return in a recycled list, times a screenshot, and named the right front app in 50 of 50 switches on the simulator. The public scan alone cannot do that last part.**

No phone was contacted, nothing was signed with a team, nothing was installed with a package manager, and no requirement is answered by this plan. `spike/MEASUREMENTS.md` still shows seventeen "Not checked" rows.

## Performance

- **Duration:** about 80 min
- **Started:** 2026-12-30T09:13Z
- **Completed:** 2026-12-30T10:33Z
- **Tasks:** 3 of 3
- **Files:** 10 created, 20 changed, all under `ios/`
- **After the review:** twelve more commits the same day, see "What the review changed", and two after a look at those twelve, see "What the second look changed"

## Checks on this Mac

All of them ran again on the code as it is committed after the second look.

| Check | Result | Time |
|---|---|---|
| M1 `node spike/check.mjs` | exit 0 | under 1 s |
| M2 `node --test spike/test/*.test.mjs` | 208 passed, 0 failed, on this Mac's Node and on Node 20.20.2 | about 83 s |
| M3, M4, M5, M6 | ok | under 10 s each |
| M7 `checks.mjs m7 --script rehearsal` | ok, 38 lines | 305 and 351 s |
| M8 `checks.mjs m8` | ok | 128 and 186 s |
| M9 `render.mjs --check` | exit 0 | under 1 s |

## What the simulator answered

From the first of the two rehearsals on this code. **None of it is evidence for a row.** It shows that the code runs, and what the phone half has to watch.

**S4 and S9, on the fixture's screen of 600 rows (1,215 nodes)**

| Read | Reads | Times |
|---|---|---|
| public | 10 | 683 to 702 ms, 376,430 bytes, projected tokens (estimate) 6,006 |
| private, whole | 5 | 687 to 693 ms, the same tree |
| private, depth 12 | 5 | 687 to 708 ms, the same tree, because it is 9 deep |
| private, depth 4 | 5 | 300 to 304 ms, 4 nodes |

A screenshot of the same screen took about 57 ms as PNG and 74 ms as JPEG by the public call. The private call that lets the system encode the picture took 57 ms as PNG and 12 ms as JPEG. Settings, read from outside, has 165 to 176 nodes and took 49 to 260 ms.

**S5.** The fixture's web view and Safari both show heading, link and texts in the tree, and the known link was found in both. Each page has three nested web-view nodes. Settings has none.

**S6.** Row 250 has the key `cb48d25e31ef77e9` before and after the way to the end of the list and back, in 71 s. Rows 0 and 499 kept their keys too. The tree holds about 150 nodes, so the list does recycle.

**S16.** `switch_series` was right 50 of 50 by the private call, in 159 s. The slowest right answer came 841 ms after its switch, and the screen was left clean. Settings was the one app in front 797 ms after the private launch and 820 ms after `activate()`, while it was running already. `app_list_probe` counted 160 apps by a private call of Launch Services, five of the seven known ones among them. Whether a phone gives that list is open.

| Ids | Made before in this process | Making the app objects | Scanning them |
|---|---|---|---|
| 50 | 17 | 69 ms | 0.04 ms |
| 200 | 67 | 549 ms | 0.04 ms |
| 500 | 267 | 3,097 ms | 0.10 ms |

The cost of one object grows with the number made before: 500 took 2,518 ms as the first call of a process and 7,707 ms after 809 others. A second call with ids that XCTest had met cost a tenth, so the made-up ids are new at every call.

### Six findings that matter for the phone

1. **The public scan cannot pass S16.** With the private call broken on purpose, the series went over to the public scan and was right 10 times of 16. It was wrong every time for the app switcher, the system alert and the app that is in no list. SpringBoard says at any time that it is in the foreground, and the app under an alert or the switcher does too. At best the scan is right in 32 of 50 switches. If the private call is missing on the phone, S16 fails.
2. **`activate()` hangs for an app that is not installed.** After 300 seconds it had still not come back, and nothing can stop it. The runner now asks the private launch call first, which fails within seconds.
3. **After a private launch of an app that was running already, the public state is wrong.** Settings read `runningForeground` while the Home Screen was in front. One such case broke the first version of the `home` switch.
4. **The private call names the old app, or both, for a while after a change.** It took up to 3.4 seconds after the first start of Settings, 2.8 after a private launch of Maps, and up to 0.9 after the switches of the series. `front_app` gives up after three seconds.
5. **An app that was just activated may not have the screen yet.** `activate()` returns before the state says foreground, and the state says so for about 0.8 seconds while the app before it still takes the presses. Before the fix, on a loaded Mac, 4 of 20 series ended as `not_in_front` and 5 lost their first press.
6. **A prompt that nobody answers takes every press.** The location prompt of Maps stays when the fixture comes forward. The fixture then says that it is in the foreground and that its button can be touched, and no press lands. The private call names SpringBoard as long as the prompt is there. One open prompt costs a sitting all of S7 and S16, so the owner opens each app once beforehand.

## Task Commits

1. **Task 1: S4 and S9**
   - `764c9873c` (test): failing tests
   - `bfc0d45ef` (feat): reads, bounded reads and the cost of a screenshot
2. **Task 2: S5 and S6**
   - `f85000be3` (test): failing tests
   - `f33d9c777` (feat): web content and the content key
3. **Task 3: S16**
   - `b25adc1dc` (test): failing tests
   - `ab2b576ba` (feat): the front app, launch by id and the cost of probing

## What the review changed

The review of the six commits named sixteen faults. Each was reproduced or confirmed first, and all sixteen held.

| Commit | What was wrong, and what holds now |
|---|---|
| `2a254e836` | A line of the owner, the Mac or another row's command threw in the renderer or printed nonsense under S5, S6, S9 and S16. It is shown in plain values |
| `45aa104b5` | A runner needed more than two minutes to say hello on a loaded Mac. M7, M8 and the first `wait` of both scripts give it five |
| `061808dc8` | A text that ends in half an emoji made a read an error. The read keeps its size and times, and the fixture's `tap` screen now carries such a text |
| `b4bf7836c` | A page that Safari never fetched counted as a finding about S5. It is `error`, `page_not_fetched`. `serve` takes the port of the pages from `prepare` |
| `1da87e928` | Commands acted before the fixture had the screen, and the runner remembered a screen that a new process no longer showed. They wait, and the fixture tells its screen |
| `a79915ea0` | A runner that took over in the middle of a script had no apps. The harness sends it those of the last `set_apps` |
| `7428d9001` | `launch_app` with route `private` said `opened` when nothing had opened, and gave a missing app as an answer. The private front-app call judges it, and a missing app is an `error` |
| `9917ff583` | One empty answer of the private call turned the rest of `switch_series` over to the public scan. Each switch asks the private call again |
| `f2fb76818` | A second `probe_cost` used ids that XCTest knew and came out ten times too cheap. The ids are new at every call |
| `2ceaf391e` | Twelve steps of the rehearsal left out `row` and `part`. All of them name both |
| `586f19782` | No test noticed when M7 let fewer than 45 of 50 pass. One does |
| `3fcdfe789` | No test held the plan's defaults for `times` and `row`. One does |

## What the second look changed

The twelve commits were read and run as new code. All sixteen faults are closed as they were reported. Two of the fixes had left a hole beside the fault, and both are proven by a run that fails without the change.

| Commit | What was wrong, and what holds now |
|---|---|
| `d43ae787a` | `launch_app` still took an old answer for a launch: with a launch that does nothing and a private call that was four seconds behind, `opened` was true after 3 ms. Nothing is launched while the call names another app than the fixture, and the line is `error`, `not_in_front` |
| `c0cc6e105` | With the prompt of another app over the fixture, `act_series` said `value` with `landed` 0 of 3, which fails S7. It presses nothing and ends as `other_alert_open`, or as `interrupted` when the alert comes in the middle. M8 goes through the first case |

The four seconds were planted. The longest that the simulator needed was 3.4, and `launch_app` waits six. A private call that is further behind than the time between two steps would still be believed.

## Checks beyond the plan

- **The fallback of `switch_series`.** The selector's name was broken in a scratch build. The line then said `route` `public_scan` with the missing name as its detail. Such a series would fail M7. With one planted silence of four seconds, one switch of 16 went to the public scan, `route` stayed `private` and `by_public_scan` was 1.
- **A page that is not there.** With the page server closed, or accepting and never answering, the line was `error` with `page_not_fetched`, after 24 s.
- **A launch that does nothing.** With the private launch call replaced by an empty one, `opened` was false three times of three, and later twelve times of twelve in turn with real launches of Safari and Settings, which were all true.
- **The fixture closed and opened by hand.** The next read of `eager` still found 1,215 nodes.
- **A loaded Mac.** At a load average between 110 and 355, 20 series of presses had no error and no missing press, and `switch_series` was right 8 of 8 twice.
- **Refusals.** An app key outside the list, an id without a dot, an id that is a number or holds a space, a bundle id in place of a key, and an address as target were each `refused`. A key that was not set was `error`, `app_not_set`.
- **Privacy.** The rehearsal's results hold no bundle id and none of six words of the Settings and alert screens that were searched for.

The planted faults stood in scratch copies or were undone, and M3 to M8 ran on the committed code afterwards.

## Deviations from Plan

### Corrections to SKELETON.md

1. **A switch that did not come about.** The contract did not say what happens then. The series now makes it again, three times in all, and ends with `error` and `not_made:<case>`. Such a line neither passes nor fails S16. This touches plans 07, 09 and 12.
2. **An app that is not installed.** The text now says why a command asks the private launch call first, and that `launch_app` with route `public` has no such guard. This touches plans 07, 08 and 09.
3. **Minimum counts.** `left_clean` true stands beside the 45 of 50, and `expected_link_found` is true for both known pages. This touches plan 07, which runs the whole rehearsal.

The review added five more:

4. **The port of the pages.** Without `--pages-port`, `serve` takes the one that `prepare` was told. This touches plan 08.
5. **The apps of a new runner.** The harness sends the last `set_apps` to each new `run`, under an `id` of its own, and the line stands under `meta`. This touches plan 07.
6. **The fallback of `switch_series`.** It is chosen anew at each switch, `by_public_scan` counts it, and `route` is `public_scan` only when the private call answered at no switch. This touches plans 07, 09 and 12.
7. **`page_not_fetched`.** A page that nobody fetched is an `error`. This touches plan 06.
8. **`launch_app` with route `private`.** A failure is an answer only for an app that was running already. `opened` is true when the private call names the app in front. This touches plans 09 and 12.

The second look added two:

9. **An old answer in `launch_app`.** Nothing is launched while the private call names another app than the fixture. This touches plans 09 and 12.
10. **An alert over the fixture.** `act_series` answers `other_alert_open` and presses nothing. This touches plans 04, 05 and 08, whose texts now say so.

### Auto-fixed issues

**1. [Rule 1 - Bug] The `home` switch trusted the public state.** It was judged as not made when that state was wrong (finding 3). It now looks for the icons of the Home Screen, and takes the public state as a second sign.

**2. [Rule 1 - Bug] `left_clean` was false on a clean screen.** The app before the fixture lay over the button for a moment. The runner now waits up to five seconds for a clean screen.

**3. [Rule 2 - Correctness] A command cannot hang on an app that is not installed.** See finding 2. The series does the same for Safari, Settings and Files before its first switch.

**4. [Rule 2 - Correctness] One exception does not change the route for good.** An app that ends while it is asked can make the private call raise. The call counts as failed only when it raises or gives nothing until the three seconds are over, and then for that switch alone.

### Differences from the text of the plan

- A page that Safari fetched and whose heading never came is a value with the detail `no_heading`, and one that nobody fetched is an `error`. The plan does not name these cases.
- `reported_key` can also be `several` or `none`, because the private call can name two apps or no app.
- `app_switcher`, `system_alert` and `share_sheet` bring the fixture forward first, so that each is a real switch and not SpringBoard after SpringBoard.
- `probe_cost` gives `make_ms` and `scan_ms`, and `made_before`. The scan alone would hide the cost.
- `app_list_probe` gives `listed` and `known_listed`, two counts, so that a list with only the runner in it is not taken for a list of apps.
- `Wire.swift` changed, because the address of the socket and that of the pages are now made in one place in `BuildConfig`. M8 ran for this reason.
- `checks.test.mjs`, `stand-in.mjs`, `AGENTS.md` and SKELETON.md changed although the plan does not list them.
- One test for S6 used made-up keys. It was corrected together with the code, because `buildLine` refuses a key that does not fit its inputs.

**Impact on plan:** no scope was added beyond the three tasks.

## Issues Encountered

- Opening Maps on the simulator raises its location prompt, which then lies in SpringBoard's tree, takes every press and makes `left_clean` false. The rehearsal does not open Maps. M8 does.
- Mail is not on the simulator, so the reads of `app:mail` could only be tried for their error. Of the ten apps only Settings, Maps, Photos and Safari were opened.

## What the next plans need to know

**For every later plan**

- A new screen of the fixture is an entry in `screens` of `Commands.swift` and a case in `FixtureApp.swift`. It is then a target of `open_fixture`, `read_tree` and `read_series`, and gets its identifier `screen:<name>` by itself.
- Each step of a sitting script that belongs to a row names `row` and `part`, also where `COMMANDS` has the same part. A test holds the rehearsal to it.
- `Commander` has `named(key)`, `requireInstalled(_:)`, `show(_:)`, `bringFixtureForward()`, `isFixtureInFront()`, `isAlertOpen`, `until(...)`, `checkStop()`, `springboard` and `fixtureID`. `show(_:)` is `async` and comes back with the screen open and in front. An alert can still lie over it, so a command that presses or types asks `isAlertOpen` first. A command that leaves the fixture goes back with `bringFixtureForward()` or `show(_:)`, and not with `activate()` alone.
- Every test and check that starts `serve` passes port 0 for the pages. Without the flag `serve` takes the port that `prepare` was told, 18080 when it was told none.

**Plan 05** can call `closeShareSheet()` in `FrontApp.swift`. It drags, waits, and throws `share_sheet_stays` after three tries. The sign-in alert is known by `example.com` in its label.

**Plan 06**: `buildLine` checks the keys of a `stable_key` line, so `collect` needs nothing for it.

**Plan 07**

- `argsOf` in `run.mjs` adds Apple's seven ids to each `set_apps` step. What the step itself names wins, so `args_from` only has to put the owner's three into `args.apps`. They must be there before the harness keeps the apps for a later runner.
- A dry run sees one more `set_apps` at each new `run` after the first.
- Times on this Mac: `stable_key` 65 to 71 s, and 107 s for row 499, `switch_series` 160 s. The rehearsal gives them 300 s and 900 s.
- Put `launch_app` with route `private` behind `switch_series` and behind every command that uses the public state, and name Settings in it. Put `probe_cost` last.
- `set_apps` must come before `switch_series`, `front_app` with an app key, and each read of an app.

**Plan 08**

- The alert's button is found by the word `Cancel`, so the phone's language must be English for `system_alert`.
- Safari, Settings and Files must be installed. An app of S4 that is missing gives an `error` line.
- The ten apps should have been opened once by hand, so that no first-start prompt lies over a read or over a later switch.

**Plans 09 and 12**

- S16 passes only by the private call. A line whose `route` is `public_scan` says that the call answered at no switch, and its detail names what was missing. With `route` `private`, `by_public_scan` says how many switches the public scan answered.
- `open_ms` of `launch_app` runs until the app is the one in front.
- The figures of `probe_cost` are read together with `made_before`.

## Known Stubs

None.

## Self-Check: PASSED

The ten created files are there, the six commits of the tasks, the twelve after the review and the two after the second look are in the log, and the numbers above are from the results files of those runs, where nothing else is said.
