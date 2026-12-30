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
    - "A minimum count is checked by shortfallOf, which a test can call"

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
  - "A page whose heading never came is a value with the detail no_heading and not an error, because content that is missing from the tree looks the same"
  - "The key check of stable_key stands in buildLine, so that lines brought in by collect go through it too"
  - "probe_cost gives the time to make the app objects and the time to scan them apart, because nearly all of the cost is in making them"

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
- **Files:** 10 created, 19 changed, all under `ios/`

## Checks on this Mac

M4 to M8 ran on the code as it is committed.

| Check | Result | Time |
|---|---|---|
| M1 `node spike/check.mjs` | exit 0 | under 1 s |
| M2 `node --test spike/test/*.test.mjs` | 195 passed, 0 failed, on this Mac's Node and on Node 20.20.2 | 72 s |
| M3, M4, M5, M6 | ok | 1.5 s, 4.5 s, 6.2 s, 0.1 s |
| M7 `checks.mjs m7 --script rehearsal` | ok, 36 lines | 355 s |
| M8 `checks.mjs m8` | ok | 140 s |
| M9 `render.mjs --check` | exit 0 | under 1 s |

## What the simulator answered

From the last rehearsal. **None of it is evidence for a row.** It shows that the code runs, and what the phone half has to watch.

**S4 and S9, on the fixture's screen of 600 rows (1,215 nodes)**

| Read | Reads | Times |
|---|---|---|
| public | 10 | 836 to 892 ms, 373,988 bytes, projected tokens (estimate) 6,002 |
| private, whole | 5 | 849 to 902 ms, the same tree |
| private, depth 12 | 5 | 854 to 883 ms, the same tree, because it is 9 deep |
| private, depth 4 | 5 | 371 to 396 ms, 4 nodes |

A screenshot of the same screen took about 74 ms as PNG and 94 ms as JPEG by the public call. The private call that lets the system encode the picture took 74 ms as PNG and 14 ms as JPEG. Settings, read from outside, has 165 nodes and took 60 to 180 ms.

**S5.** The fixture's web view and Safari both show heading, link and texts in the tree, and the known link was found in both. Each page has three nested web-view nodes. Settings has none.

**S6.** Row 250 has the key `cb48d25e31ef77e9` before and after the way to the end of the list and back, in 68 s. Rows 0 and 499 kept their keys too. The tree holds about 150 nodes, so the list does recycle.

**S16.** `switch_series` was right 50 of 50 by the private call, in 164 s. The slowest right answer came 815 ms after its switch, and the screen was left clean. The private launch opened Settings in 812 ms while it was running already. `app_list_probe` counted 162 apps by a private call of Launch Services, five of the seven known ones among them. Whether a phone gives that list is open.

| Ids | Making the app objects | Scanning them |
|---|---|---|
| 50 | 131 ms | 0.05 ms |
| 200 | 877 ms | 0.04 ms |
| 500 | 4,179 ms | 0.12 ms |

### Four findings that matter for the phone

1. **The public scan cannot pass S16.** With the private call broken on purpose, the series went over to the public scan and was right 10 times of 16. It was wrong every time for the app switcher, the system alert and the app that is in no list. SpringBoard says at any time that it is in the foreground, and the app under an alert or the switcher does too. At best the scan is right in 32 of 50 switches. If the private call is missing on the phone, S16 fails.
2. **`activate()` hangs for an app that is not installed.** After 300 seconds it had still not come back, and nothing can stop it. The runner now asks the private launch call first, which fails within seconds.
3. **After a private launch of an app that was running already, the public state is wrong.** Settings read `runningForeground` while the Home Screen was in front. One such case broke the first version of the `home` switch.
4. **The private call names the old app, or both, for a while after a change.** It took up to 2.8 seconds after a private launch of Maps, and up to 0.9 seconds after the switches of the series. `front_app` gives up after three seconds.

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

## Checks beyond the plan

- **The fallback of `switch_series`.** The selector's name was broken in a scratch build. The line then said `route` `public_scan` with the missing name as its detail. Such a series would fail M7.
- **A page that is not there.** With a wrong path Safari showed the 404 text, and the answer was a value with `expected_link_found` false and the detail `no_heading`, after 24 s.
- **Refusals.** An app key outside the list, an id without a dot, an id that is a number or holds a space, a bundle id in place of a key, and an address as target were each `refused`. A key that was not set was `error`, `app_not_set`.
- **Privacy.** The rehearsal's results hold no bundle id and none of six words of the Settings and alert screens that were searched for.

The two scratch builds were undone, and M3 to M6 ran again afterwards.

## Deviations from Plan

### Corrections to SKELETON.md

1. **A switch that did not come about.** The contract did not say what happens then. The series now makes it again, three times in all, and ends with `error` and `not_made:<case>`. Such a line neither passes nor fails S16. This touches plans 07, 09 and 12.
2. **An app that is not installed.** The text now says why a command asks the private launch call first, and that `launch_app` with route `public` has no such guard. This touches plans 07, 08 and 09.
3. **Minimum counts.** `left_clean` true stands beside the 45 of 50, and `expected_link_found` is true for both known pages. This touches plan 07, which runs the whole rehearsal.

### Auto-fixed issues

**1. [Rule 1 - Bug] The `home` switch trusted the public state.** It was judged as not made when that state was wrong (finding 3). It now looks for the icons of the Home Screen, and takes the public state as a second sign.

**2. [Rule 1 - Bug] `left_clean` was false on a clean screen.** The app before the fixture lay over the button for a moment. The runner now waits up to five seconds for a clean screen.

**3. [Rule 2 - Correctness] A command cannot hang on an app that is not installed.** See finding 2. The series does the same for Safari, Settings and Files before its first switch.

**4. [Rule 2 - Correctness] One exception does not change the route for good.** An app that ends while it is asked can make the private call raise. The call counts as failed only when it raises until the three seconds are over.

### Differences from the text of the plan

- A page whose heading never came is a value with the detail `no_heading`. The plan does not name this case.
- `reported_key` can also be `several` or `none`, because the private call can name two apps or no app.
- `app_switcher`, `system_alert` and `share_sheet` bring the fixture forward first, so that each is a real switch and not SpringBoard after SpringBoard.
- `probe_cost` gives `make_ms` and `scan_ms`. The scan alone would hide the cost.
- `app_list_probe` gives `listed` and `known_listed`, two counts, so that a list with only the runner in it is not taken for a list of apps.
- `Wire.swift` changed, because the address of the socket and that of the pages are now made in one place in `BuildConfig`. M8 ran for this reason.
- `checks.test.mjs`, `stand-in.mjs`, `AGENTS.md` and SKELETON.md changed although the plan does not list them.
- One test for S6 used made-up keys. It was corrected together with the code, because `buildLine` refuses a key that does not fit its inputs.

**Impact on plan:** no scope was added beyond the three tasks.

## Issues Encountered

- Opening Maps on the simulator raises its location prompt, which then lies in SpringBoard's tree and makes `left_clean` false. The rehearsal does not open Maps.
- Mail is not on the simulator, so the reads of `app:mail` could only be tried for their error. Of the ten apps only Settings, Maps and Safari were opened.

## What the next plans need to know

**For every later plan**

- A new screen of the fixture is an entry in `screens` of `Commands.swift` and a case in `FixtureApp.swift`. It is then a target of `open_fixture`, `read_tree` and `read_series`.
- A command that fills one part only has that part in `COMMANDS`, so its step needs no `row` and no `part`. `web_content`, `read_tree` and `read_series` need both.
- `Commander` has `named(key)`, `requireInstalled(_:)`, `show(_:)`, `checkStop()`, `springboard` and `fixtureID`.
- Every test and check that starts `serve` passes port 0 for the pages. The default 18080 is for the phone half.

**Plan 05** can call `closeShareSheet()` in `FrontApp.swift`. It drags, waits, and throws `share_sheet_stays` after three tries. The sign-in alert is known by `example.com` in its label.

**Plan 06**: `buildLine` checks the keys of a `stable_key` line, so `collect` needs nothing for it.

**Plan 07**

- `argsOf` in `run.mjs` adds Apple's seven ids to each `set_apps` step. What the step itself names wins, so `args_from` only has to put the owner's three into `args.apps`.
- Times on this Mac: `stable_key` 68 s and 107 s for row 499, `switch_series` 164 s. The rehearsal gives them 300 s and 900 s.
- Put `launch_app` with route `private` behind `switch_series` and behind every command that uses the public state, and name Settings in it. Put `probe_cost` last.
- `set_apps` must come before `switch_series`, `front_app` with an app key, and each read of an app.

**Plan 08**

- The alert's button is found by the word `Cancel`, so the phone's language must be English for `system_alert`.
- Safari, Settings and Files must be installed. An app of S4 that is missing gives an `error` line.
- The ten apps should have been opened once by hand, so that no first-start prompt lies over a read or over a later switch.

**Plans 09 and 12**: S16 passes only by the private call. A line whose `route` is `public_scan` says that the call failed on the phone, and its detail names what was missing.

## Known Stubs

None.

## Self-Check: PASSED

The ten created files are there, the six commits are in the log, and the numbers above are from the results files of the last runs.
