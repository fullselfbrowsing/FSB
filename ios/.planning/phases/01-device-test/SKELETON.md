# Walking Skeleton - FSB for iPhone

**Phase:** 1
**Generated:** 2026-12-28

This file is the contract for the Phase 1 spike. It is not the product's architecture. The product never imports anything from `spike/`, and nothing here binds Phases 2 to 14 except the three choices that `spike/MEASUREMENTS.md` will name (sharing design, pairing-code route, session lifetime). Paths are relative to `ios/`. The repository root is one level up, and the scratch folder `.context/` lives there.

## How the template's web-app terms map onto this spike

| Template term | Here |
|---|---|
| Framework and project scaffold | A hand-written Xcode project (`spike/FSBSpike.xcodeproj`, `objectVersion = 77`, two synchronized folders) and plain Node scripts. No generator, no package |
| Routing: one real route | One command name routed from the harness to the runner's command loop and back (`read_tree`) |
| Database: one read and one write | There is no database. The write is one JSON line appended to a results file; the read is the renderer turning that file into `spike/MEASUREMENTS.md` |
| UI wired to the API | The fixture app's UIKit button `tapButton`, pressed by the runner on a `tap_element` command, with the fixture's counter `tapCount` read back |
| Auth | The runner checks the harness by the SHA-256 of its leaf certificate; the harness checks the runner by a build-time token in the first frame |
| Deployment | None. A documented local run: `node spike/harness/checks.mjs m7` builds, boots the iOS 27.3 simulator, runs the runner against the harness and asserts the results |

## Capability Proven End-to-End

The hand-written project builds, the runner starts on the iOS 27.3 simulator, dials the harness over the pinned TLS WebSocket, answers one read command and one tap command against the fixture app, the two answers land as JSON lines with every evidence field, and the renderer prints a table in which all seventeen rows still read "Not checked", because a simulator row is not evidence.

## Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Project | `spike/FSBSpike.xcodeproj`, written by hand, one configuration (Debug), targets `FSBSpike` (fixture app, folder `spike/App`) and `FSBSpikeRunner` (UI-test bundle, folder `spike/Runner`), shared scheme `FSBSpikeRunner`. `App/SharedStore.swift` is compiled into both targets, so that the two sides of S12 differ in their signature only | D-01, D-02, D-51; research Q1 |
| Bundle ids | Project-level setting `SPIKE_BUNDLE_PREFIX = com.fullselfbrowsing.phone.spike`; app id `$(SPIKE_BUNDLE_PREFIX)`, runner id `$(SPIKE_BUNDLE_PREFIX).runner`, host app `$(SPIKE_BUNDLE_PREFIX).runner.xctrunner`. No `DEVELOPMENT_TEAM` in the file | O9: the owner can change the prefix on the command line; nothing is registered on a team in the Mac half |
| Swift | Language mode 6. Runner target `SWIFT_DEFAULT_ACTOR_ISOLATION = nonisolated`; app target `MainActor`. Deployment target 26.0 | D-03, D-04, D-45 |
| The test | `RunTest.testRun`, `@MainActor` and async, a loop that only takes a command, makes the XCUITest calls and returns the answer | D-03; research Pattern 2 |
| The first minute | Until the first hello has been sent, `testRun` looks once a second for an alert in SpringBoard's tree and keeps `seen`, `seconds_visible`, `wire_state` when it last saw one, `looks`, and `names_local_network`, which says whether the alert names the local network in English and is null without an alert. It presses nothing and stores no text. `local_network_alert` returns that record, or `error`, `never_looked` | D-30; the command cannot arrive while the alert blocks the socket |
| XCTest's own alert handler | Off in the one helper that makes an `XCUIApplication` (`setDoesNotHandleUIInterruptions:` through a probe), and on only inside `interruption_auto_press`. When the probe reports it missing, `start_report` says so | D-26, D-41 |
| The socket | `actor Wire` on its own `DispatchSerialQueue`: `NWConnection` with `NWProtocolWebSocket`, TLS, leaf SHA-256 pin, pings, reconnect. A connection that reaches `.waiting` is cancelled and has sent nothing. The runner dials again after 2, 5, then every 10 seconds for as long as the test runs, on the first dial as well as after a drop, because the first dial waits behind the Local Network alert. Only `wrong_pin_check` takes `.waiting` as its final answer. The runner pings every 25 seconds for as long as it is connected, also while a command runs, and at the interval of a `long_run` or a `ping_hold` while that has its pings counted. The harness drops a connection on which nothing came for 90 seconds, as the product's server does, and the runner counts as gone from then on | D-08, D-40; research Q5 |
| Private calls | One Objective-C file (`SpikeTry`) with a try and catch. Every private call is a probe with three outcomes, a call inside the shim, and a public fallback | D-16, D-17, D-18, D-40, D-41 |
| Harness | Plain Node, no dependency, Node 20 API surface. WebSocket server by hand on `node:tls`; certificate by `node:crypto`. Port 18443, bound to one address, never `0.0.0.0`, never 7225, 7226 or 7227 | D-07, D-39, D-50 |
| Build-time config | `spike/Runner/Generated/SpikeBuildConfig.generated.swift`, written by `node spike/harness/run.mjs prepare`, ignored by git. The runner reads the environment first (`SPIKE_HOST`, `SPIKE_PORT`, `SPIKE_PAGES_PORT`, `SPIKE_PIN`, `SPIKE_TOKEN`), then the generated class found by name, so the project builds with the file absent | D-28 stand-in, D-48 |
| Results | One JSON line per answer. Device lines in `spike/results/*.jsonl` (tracked). Simulator lines in `../.context/tmp/ios/spike-results/` (never tracked). The runner also appends every answer to `Documents/results.jsonl` in its container | D-07, D-09, D-49 |
| The table | `spike/MEASUREMENTS.md` is written only by `node spike/harness/render.mjs`. Hand-written notes come from `spike/results/notes.json` and sit in their own column. A line that was cut short is left out by the renderer, by `verdict.mjs` and by `collect`, and the head of the table says how many there were and in which file, so nobody edits a results file by hand | D-11 |
| Import ban | `spike/check.mjs`, modelled on `../android/spike/check.mjs`. Not in the root `npm test` chain in this phase | D-33 |
| Design | The fixture app is ugly on purpose and follows no tokens | D-06 |

## The wire contract

Harness to runner: `{"id": <integer>, "cmd": "<name>", "args": {...}}`.
Runner to harness: `{"id": <integer>, "run": "<8 hex digits>", "cmd": "<name>", "status": "<status>", "value": {...}, "detail": "<word>", "duration_ms": <number>, "rseq": <integer>, "evidence": {...}}`.
First frame from the runner: `{"cmd": "hello", "token": "<token>", "run": "<8 hex digits>", "rseq": 0, "evidence": {...}}`. `hello` is a frame and not a command, so it is not in `COMMANDS`. The harness closes with code 1008 and writes nothing when the token is wrong.

`run` is made once per runner process (8 random hex digits, not a UUID). It is in the hello, in every answer and in every journal line. `rseq` counts up from 0 inside one `run` and is not reset by a reconnect: the hello of a reconnect carries the next number. A line is identified by `run` and `rseq` together, never by `rseq` alone. Whoever reads the lines of a `run` orders them by `rseq`, because a line that `collect` brings in later stands at the end of the file with a later `at`.

An `id` is given once, also across harnesses, because one runner can meet several of them. A harness counts on from its clock in milliseconds, or from the highest `id` in the folder of its results file when that is above it.

**What is sent again.** A dead connection takes lines and commands for half a minute before anybody notices. The runner keeps each line until a pong shows that the harness has it, and sends the others again behind its next hello; the harness writes each `run` and `rseq` once. The harness sends the step in hand again, under the same `id`, when the same `run` is back and no line of that `id` has come. The runner executes an `id` once, whatever the command, so no press is made twice. No step is ever sent again under a new `id`: a step that ended with `no_answer` is over, and so is a turn of `every_s` once the next one is due. A late answer to either is still written. Only the apps of `set_apps` go to a new `run` as well, as told under "Which hello belongs to which `wait`". The answer to `stop` is the last answer of a `run`. The runner ends when a pong has confirmed it or the harness has closed, and otherwise after half a minute. What the harness has not got by then is in the runner's own file, for `collect`.

`status` is one of: `value`, `not_possible_on_simulator`, `probe_missing`, `probe_raised`, `no_call_found`, `refused`, `error`. An unknown command, or an argument outside its closed list, is answered `refused` by name and not executed.

`detail` is one word of letters, digits, `_`, `:`, `+` and `-`, 80 characters at most, or an Apple or XCTest error domain followed by `:` and a number. No sentence, no exception reason and no `compactDescription` goes there, because those list the labels on screen.

Each answer repeats its accepted arguments in `value` under the same names, except the ids given to `set_apps`. A plan that adds a key adds it to the lists in `spike/harness/results.mjs` in the same change.

A step ends with the first line of its `id` whose `cmd` is the step's `cmd`. Lines of the same `id` with another `cmd` (the `type_cell` lines of a `type_run`, the samples of a `long_run`, the `evidence` lines with `progress` of a `session_cycle` or an `invalidation_watch`) are written and do not end the step. A step's `timeout_s` counts from the last line received for it, and while none has come from the last time it was sent.

A result line is the runner's answer plus what only the Mac knows: `seq`, `at` (ISO time), `row` (`S1` to `S17` or `meta`), `part`, `source` (`socket`, `journal`, `owner`, `mac`), and inside `evidence` the fields `launched_by`, `install_method`, `cable`, `build_variant`, `sitting`. The hello is written as a line too: `cmd` `hello`, row S1, part `start` for a start, and row `meta`, part `reconnect` for a reconnect; its `id` and `duration_ms` are null, because a hello has neither. An answer that `validateLine` rejects is replaced by a line with status `error` and detail `line_rejected`, and the script goes on by the rules of its mode. The Mac counts two answers again: a `stable_key` whose keys do not come from its inputs is written as `error`, `key_mismatch`, and a `type_cell` whose checksums are not those of its text, or whose `exact` says something else than they do, as `error`, `checksum_mismatch`.

Evidence fields (D-12, D-46, D-51). From the runner: `environment` (`simulator` or `device`), `model`, `os_build`, `runner_build`, `configuration`, `start_method` (`xcodebuild` or `bare`), `debugger`, `process_age_s`, `minutes_since_restart`, `screen_recording_active`, `frameworks_embedded`, `config_source`, `low_power`. From the harness: `launched_by` (`xcodebuild-test`, `simctl-launch`, `devicectl-launch`, `icon`, `icon-xcode-installed`, `link`), `install_method` (`simctl-install`, `xcodebuild`, `devicectl-install`), `cable` (`attached`, `detached`, `not_applicable`), `build_variant` (`default`, `embedded`, `resigned`, `resigned_free`, `link`), `sitting` (`rehearsal`, `first`, `unattended`, `second`).

**The counting rule (D-13).** A line counts only when its `source` is `socket` or `journal`, `environment` is `device`, `launched_by` is `icon`, `install_method` is `devicectl-install`, `cable` is `detached`, `debugger` is false, `start_method` is `bare`, and `build_variant` is the counted one. The counted variant is `default`. It becomes `embedded` only when plan 08 finds that the default build does not start from its icon and the embedded one does; plan 08 then writes `counted_variant` into `spike/results/owner-choices.json`. Any other device line is kept and shown with how it was taken. A simulator line never fills a row (D-14).

**Lines with no runner behind them.** The harness writes `no_hello` (`cmd` `hello`, row S1, part `start`), `no_answer` and `not_sent` lines with `source` `mac`; a `mac` step writes `cmd` `mac:<verb>`; a connection that ends during a `long_run` step is a line `mac:connection` under that step's `id`, with the detail `closed`, `silent` (nothing came for 90 seconds) or `replaced`; `observe` writes `cmd` `observe`. All of them copy the evidence of the last hello or `no_hello` line in their file, whichever is later, or hold null for the runner's fields with `environment` `device` when there is none yet. The harness's fields come from the last `wait` or hello, then from the flags; where neither gives one they are null too. `validateLine` accepts those nulls only for lines of `source` `mac` or `owner`. In any other line null is allowed only for `model`, `debugger`, `minutes_since_restart` and `screen_recording_active`, and a null never counts.

An `owner` line fills only cells that say "the owner saw". One with `seen` says yes or no there. A `mac` line fills only S1's `image_mount` and `journal`, S12's signing part, S8's marker search and S15's remount and connection type, and the cell says "read on the Mac". Neither ever counts for a stop rule, except S1's `fail` below.

**Cells that a line may fill without counting.** S1's other starts and the runner's own record of the Local Network alert (S13), and S12's parts `resigned` and `resigned_free`: any device line with the right labels fills them, the cell names the labels, and no stop rule reads them.

No line may hold a field outside the allowed list in `spike/harness/results.mjs`, a device identifier, a team id, an address, or text read from an app other than the fixture. Text under a key of `value` is 120 characters at most and follows the rule of its key in `TEXT_RULES` there: a name of small letters, digits, `_` and `:`, unless a key needs another shape, and then the narrowest that fits. Only `inputs_before` and `inputs_after` of `stable_key` may hold a space, because they are text of the fixture: four parts joined by a vertical bar. Every number is finite, no time is below zero, and no list holds a null. Text in the evidence is one word of letters, digits, `.`, `,`, `_` and `-`, 40 characters at most: `os_build` is `24C64` and not the sentence that iOS gives.

## The script engine

`spike/harness/run.mjs serve` runs one script: a JSON array of steps, each `{"cmd": ...}`, `{"wait": "hello", ...}`, `{"tell": "<key>"}`, `{"mac": "<verb>", ...}`, `{"guard": ...}` or `{"goto": "<label>"}`. Flags: `--script`, `--results`, `--sitting`, `--install-method`, `--build-variant` (default `default`), `--bind`, `--port`, `--pages-port`, `--state`, `--from <label>`. Without `--pages-port` the pages stand on the port that `prepare` was told, because the runner looks for them there. It writes `../.context/ios/spike/harness.pid` itself (the rehearsal writes its own under `../.context/tmp/ios/`) and deletes it on exit. `run.mjs stop` reads that file, signals the process only when `ps -o command= -p <pid>` holds `run.mjs serve`, and deletes the file. Nothing else stops a harness, and nothing is ever stopped by name.

| Step | Keys | What it does |
|---|---|---|
| `cmd` | `args`, `args_from`, `row`, `part`, `timeout_s`, `expect`, `every_s`, `for_s` | Sends the command. With `every_s` and `for_s` the harness sends it again and again on its own schedule, each with a new `id`, and an unanswered one is a line; a late answer is kept as well. `args_from` takes the ids of the owner's apps from the untracked `owner.json`; the line holds a count only |
| `wait` | `launched_by`, `install_method`, `cable`, `build_variant`, `timeout_s`, `on_timeout`, `else_goto`, `max_rounds`, `allow_running` | Waits for a hello. `on_timeout` `record` writes a `no_hello` line with these labels |
| `tell` | `key` | Prints the sentence of the key on the Mac and speaks it with `/usr/bin/say` |
| `mac` | `verb`, `args`, `row`, `part`, `timeout_s`, `repeat_s`, `after_unreachable`, `background`, `else_goto` | Runs a verb of `device.mjs`. With `repeat_s` it is tried until it succeeds or times out. Without `timeout_s` it runs until the verb ends. With `after_unreachable` a success counts only after an earlier success and then a failure since the step began, so that a phone that was never restarted is not taken for one that came back; when no such change was seen the line's detail is `restart_not_seen`, and the renderer reads that as "Not checked" |
| `guard` | `minutes_since_restart_under`, `tell`, `back_to`, `max_rounds` | Goes back to a label when the reading is over the value |
| `goto` | `label` | Goes to a label |

`--from <label>` starts at that step. When the first step there is a `cmd`, the last `wait` before the label is done first, with `allow_running` and, when no runner answers in 60 seconds, a tell `tap_icon`.

Any step may carry `label`, and `only_if` with a key of `owner-choices.json` that must be true. `max_rounds` is 1 when it is absent.

A `goto` that comes round to itself with no `wait` on the way is refused with exit 2 before the port is open, like every other fault of a script. A harness that is stopped while a command has no answer yet writes the `no_answer` line for it, so that the next harness knows where a late answer belongs, and exits 1.

**Timeouts.** A `cmd` has 60 seconds when nothing else is said. In a sitting script it has five times what the rehearsal measured, scaled to the sitting's counts, and never under 60 seconds. A command that waits for a person or for a time of its own has that time plus 60 seconds: `notify_authorize` 180, `notify_timed` 400, `invalidation_watch` with `seconds` 120 has 180, `type_run` 120 because it waits up to 60 for the answer to a prompt, `lock_probe` with `until` has its own `timeout_s` argument plus 60, `wake` 120 because it waits up to 60 for the display to go dark, `session_cycle` 300. Every `lock_probe` until `unlocked` waits up to 30 minutes, and until `locked` up to 10.

**Which hello belongs to which `wait`.** The first hello of a `run` is a start; a later hello of the same `run` is a reconnect, keeps the labels of its start and never satisfies a `wait`, except where the step says `allow_running`. While any other `wait` is open, a reconnect is sent `stop`. A start satisfies a `wait` only when its process began after the `wait` before it ended (from `process_age_s`) and its `start_method` fits the label: `xcodebuild` for `xcodebuild-test`, `bare` for every other. A start that does not fit is written under the labels of the earlier `wait` it belongs to, is sent `stop`, and the present `wait` goes on. At the first `wait` of a script the process must have begun after the harness opened its port; an older one is sent `stop` and not written. A start that comes while a command is in hand takes the place of the lost runner under the last `wait`'s labels, or, when that `wait` timed out, is written and sent `stop`. One that comes between the steps, because the person or `mac` `launch` was quicker than the script, is kept for the next step: a `wait` judges it as if it came then, and a command or the end of the script goes by the sentence before. A runner that is still connected when a `wait` without `allow_running` opens is sent `stop` too. The apps of `set_apps` end with the process that had them, so a runner that has not had those of the script's last `set_apps` is sent them before its next step, under an `id` of their own, and that line stands under `meta`.

**Two modes.** With `--sitting rehearsal` the rule is strict (D-43): a step with no answer in time, or answered `refused` or `error` without that status in `expect`, ends the run with exit 1 and names the command. With any other sitting nothing ends the run early:

1. A step answered `refused` or `error`, or not answered in its `timeout_s`, or a `mac` verb that fails, is written as a line (`detail` `no_answer` when silent) and the script goes on.
2. After a `wait` that timed out, `cmd` steps are written as status `error`, detail `not_sent`, up to the next `wait`. When the runner has been gone for 60 seconds the step in hand ends, and the next `cmd` step waits up to five more minutes for the same `run`; when it is back the script goes on there, and when it is not, `cmd` steps are `not_sent` up to the next `wait`. There is no such wait after `session_cycle` and `invalidation_watch`, which may end the runner. `tell`, `mac`, `guard` and `goto` steps still run. A step with `every_s` keeps its schedule meanwhile, one line for each turn. `long_run` has a `timeout_s` longer than the whole run, is never `not_sent`, and a dropped socket does not end it. A start that takes the place of its runner does, because the process of the run is gone then: the step is `no_answer` at once, and the script goes on with the new runner.
3. The harness listens to the end of the script and exits non-zero only then, when a line is `no_answer` or `not_sent`.
4. A step whose app or key is in `left_out` of `owner-choices.json` is not sent, and the renderer prints "left out by the owner".

## What the Mac says and the phone shows

One closed list, `spike/harness/tells.mjs`. Where a script gives both for one key, `show_status` runs first and the `tell` follows, so that the phone is free when the Mac has spoken. A `tell` step prints and speaks the sentence. The command `show_status` with the same key shows it in capitals on the fixture's screen `status`. The owner's instructions in plans 08 to 11 and in the runbook quote these sentences and no others. The runner presses buttons by their English labels, so the phone is set to English for the sittings.

| Key | Sentence |
|---|---|
| `connect_cable` | Put the cable in |
| `tap_icon_cable_in` | Keep the cable in, and tap the runner icon |
| `pull_cable_tap_icon` | Pull the cable, then tap the runner icon |
| `tap_icon` | Tap the runner icon |
| `restart_cable_in` | Restart the phone with the cable in, then unlock it |
| `restart_cable_out` | Restart the phone with the cable out, then unlock it |
| `use_by_hand` | Use the phone by hand for one minute |
| `lock_the_phone` | Lock the phone if it is not locked |
| `unlock_the_phone` | Unlock the phone |
| `condition_in_hand` | Hold the phone in your hand |
| `condition_other_app` | Open another app |
| `condition_locked` | Lock the phone |
| `condition_face_down` | Lay the phone face down |
| `survive_cable` | Plug the cable in, wait ten seconds, and pull it out |
| `survive_apps` | Open two other apps |
| `survive_lock` | Lock the phone, wait half a minute, and unlock it |
| `survive_low_power` | Turn Low Power Mode on, wait half a minute, and turn it off |
| `lock_and_leave` | Lock the phone and leave it alone |
| `hold_volume_buttons` | Hold both volume buttons until something changes |
| `open_runner_link` | Open the test app and tap Open runner |
| `segment_done` | Segment done |
| `sound_check` | The Mac can speak |

`serve` speaks `sound_check` once when it starts in any sitting other than the rehearsal.

## The scripts

Six sitting scripts and two for the Mac (`smoke.json`, `rehearsal.json`), all under `spike/harness/scripts/`. Every icon `wait` carries `on_timeout` `record`. Every `type_run` step has a `marker` of eight hex digits, a different one in each step. The results files have the names of the scripts, under `spike/results/`. A `cmd` step in quotes below is sent once unless a count is given.

**`first-a.json`** (plan 08; the owner sits by the phone, cable in, developer trusted)

1. mac `ddi`; mac `launch`; wait (`devicectl-launch`, `attached`, 180 s, `record`); `evidence`, `start_report`, `local_network_alert`, `notify_authorize`, `stop`; mac `terminate`.
2. tell `tap_icon_cable_in`; wait (`icon`, `attached`, 300 s, `record`); `start_report`, `local_network_alert`, `notify_authorize`, `stop`. The prompts that come once are answered here, before the early typing window.
3. label `restart`: tell `restart_cable_in`; mac `ddi` (`after_unreachable`, `repeat_s` 2, 600 s); tell `pull_cable_tap_icon`; wait (`icon`, `detached`, 600 s, `record`, `else_goto` `no_start`); guard (5 minutes, tell `connect_cable`, `back_to` `restart`, `max_rounds` 3).
4. `evidence`, `type_run` part `early` with a marker, `start_report`, `background_survival`, `wire_report`, `wrong_pin_check`, `share_probe`, `share_file` and `share_key` both ways, `loopback_test`, `pairing_route` for `shared` and then `loopback`, `storage_sample`; goto `end`.
5. label `no_start`: tell `connect_cable`; goto `restart`, one round only, then on to `end`.
6. label `end`: mac `fetch`, `show_status` `segment_done`, `stop`, tell `segment_done`.

When the icon start fails twice, plan 08 builds and installs the `embedded` variant and runs the whole script again with `--build-variant embedded`: the default build never ran, so iOS has not asked its one-time questions yet.

**`first-b.json`** (plan 09; cable out; each numbered step carries the label `b1` to `b12`, so that `--from` can take up a broken run)

1. wait (`icon`, `detached`, 12 hours, `record`); `evidence`.
2. `set_apps`; `read_series` for each app: 20 `public`, 20 `private` unbounded, 5 `private` at 4 and 5 at 12. Then `open_fixture` `eager`, `read_series` on `fixture:eager`: 10 `public`, 5 `private` each at 4, 12 and unbounded, and `screenshot_cost` for both encodings on that same screen. `web_content` for the fixture's web view and Safari, `stable_key`.
3. Every `act_series` gesture, target and route, `multi_point_path`, and `press_key` for every key except `lock`, `action` and `camera`. S7's lock cell is filled from `lock_now`, which makes the same call.
4. `set_apps` again, for a run taken up here. Every S16 command. Every S17 command. `session_probe`.
5. `show_status` and tell `use_by_hand`, `sleep` 60.
6. `lock_probe`, `lock_now`, tell `lock_the_phone`, `lock_probe` until `locked`, mac `lock-state`, `read_while_locked`, `wake`, tell `unlock_the_phone`, `lock_probe` until `unlocked`.
7. The S11 commands, then the four `notify_timed`, each after a `show_status` and a tell of its condition; after `locked` and `face_down` a tell `unlock_the_phone` and `lock_probe` until `unlocked`, which has the row `meta` here: it only waits for the owner, and under S10 it would take the place of the reading of step 6.
8. `press_key` `action`, `home`, `camera`, `home`, each unless left out. mac `fetch`.
9. `session_cycle`, `stop`, tell `tap_icon`, wait (`icon`, `detached`, 600 s, `record`).
10. `show_status` and tell `hold_volume_buttons`, `invalidation_watch`, `evidence`, `stop`, tell `tap_icon`, wait (`icon`, `detached`, 600 s, `record`), `evidence`, `stop`.
11. The start from the Mac over Wi-Fi: mac `launch`, wait (`devicectl-launch`, `detached`, 180 s, `record`), `evidence`.
12. mac `fetch`, `show_status` `segment_done`, `stop`, tell `segment_done`.

**`unattended.json`** (plan 10; cable out)

1. wait (`icon`, `detached`, 12 hours, `record`); `storage_sample`, `battery_sample`, `call_closed_app`.
2. Four times a `show_status` and a tell, then `alive_sample` with `every_s` 5: `survive_cable` (part `cable`, 60 s), `survive_apps` (part `app_switch`, 60 s), `survive_lock` (part `lock`, 90 s), `survive_low_power` (part `low_power`, 90 s).
3. tell `lock_and_leave`; `long_run` with `hours` 8.25; `storage_sample`, `battery_sample`; mac `fetch`. No `stop`: the next script's first row needs this runner alive.

**`second-a.json`** (plan 11; the harness starts only after the owner has typed "ready")

1. wait (`icon`, `detached`, 120 s, `allow_running`, `else_goto` `late`; when the night's runner is gone no line is written, because nobody was asked to tap); tell `unlock_the_phone`; `lock_probe` until `unlocked`, with the row `meta` as in `first-b.json`; `type_run` part `after_eight_hours`; `stop`; then label `late`: tell `tap_icon`; wait (`icon`, `detached`, 600 s, `record`).
2. `type_run` part `late`, `loop_ten_minutes`, `storage_sample`.
3. tell `restart_cable_out`; mac `ddi` (`after_unreachable`, `repeat_s` 5, 600 s, row S15, part `remount_no_cable`, `else_goto` `cable_needed`); tell `tap_icon`; wait (`icon`, `detached`, 300 s, `record`, `else_goto` `cable_needed`); goto `back`.
4. label `cable_needed`: tell `connect_cable`; mac `ddi` (`repeat_s` 2, 600 s); tell `pull_cable_tap_icon`; wait (`icon`, `detached`, 600 s, `record`).
5. label `back`: `start_report`; mac `details` (row S15, part `connection`); mac `fetch`; `show_status` `segment_done`; `stop`; tell `segment_done`.

**`second-b.json`** (plan 11; other builds, each round labelled and started by a tell `connect_cable` and mac `cabled` with `repeat_s` 2 and 600 s)

- `resigned`: mac `build`, `entitlements`, `install`; tell `pull_cable_tap_icon`; wait (`icon`, `detached`, `resigned`, 600 s, `record`); the S12 commands; mac `fetch`; `stop`.
- `xcode`: mac `xcodebuild-test` (`background`); wait (`xcodebuild-test`, `xcodebuild`, `attached`, 300 s, `record`); `evidence`, `stop`; mac `xcodebuild-wait`; tell `pull_cable_tap_icon`; wait (`icon-xcode-installed`, `xcodebuild`, `detached`, 600 s, `record`); `evidence`, `stop`.
- `embedded`: mac `build`, `install`; tell; wait (`icon`, `detached`, `embedded`, 600 s, `record`); `start_report`, `stop`.
- `link` (`only_if` `link_start`): mac `link-variant`, `install`; tell `pull_cable_tap_icon`; wait (`icon`, `detached`, `link`, 600 s, `record`); `stop`; only then tell `open_runner_link`; wait (`link`, `detached`, `link`, 600 s, `record`); `start_report`, `stop`.
- Each round ends with tell `segment_done`. A `build`, `link-variant` or `install` that fails goes with `else_goto` to that tell, so that the build before it is never measured under the new label. Each of these steps has a row and part (S12 `resigned`, S1 `start`, S12 `resigned_free`).
- `resigned`, `resigned_free` and `link` follow the counted build: they carry the test frameworks when `counted_variant` is `embedded`, and get the second signature of `resign-entitled` when plan 08 needed it. The `embedded` round is skipped when that build is already the counted one.

**`second-free.json`** (plan 11, `only_if` `free_apple_id`): the `resigned` round with `--prefix <prefix>.free`, `--team free` and `build_variant` `resigned_free`. The first pair of apps is uninstalled before it, because two runner icons would have the same name.

## Files that are not in git, and the owner's answers

| File | Holds |
|---|---|
| `../.context/ios/spike/owner-ready.json` | Written by `device.mjs ready --confirmed-by owner` after the owner's gate, deleted in plan 12. Every other device verb exits 2 with the words "the owner has not said the phone is ready" while it is absent, except with `--print` |
| `../.context/ios/spike/owner.json` | `device_id` (written by `find` when it lists exactly one iPhone), `team_id`, `free_team_id`, `bundle_prefix`, `apps` (the three bundle ids by key) |
| `../.context/ios/spike/identity/` | The certificate, key, token and `prepare.json` (address, port, page port) of `prepare` |
| `../.context/ios/spike/devicectl/` | The JSON output of each verb and everything the tool printed, build logs included |
| `../.context/ios/spike/journal.jsonl` | The runner's file, as `fetch` brought it. A phone with no such file yet is a successful `fetch` with `runs` 0 and `unknown_runs` 0 |
| `../.context/ios/spike/marker.logarchive` | The device log the owner collected with one Terminal command, deleted by `marker-search` |
| `spike/results/owner-choices.json` (tracked) | `model`, `ios_version`, `s7_bar` (`landed`, `times`, `targets`), `s8_left_out` (list of `field/script`), `approval_stop`, `free_apple_id`, `link_start`, `left_out` (keys of apps and of `press_key`), `counted_variant`. No name or id of the owner's apps, no team id, no device id |

`run.mjs observe --results <file> [--row <row>] --part <part> [--source owner|mac] [--run <run>] [--value <json>] [--note <text>]` appends one line. The row is `meta` when it is absent, and a call with only a note is accepted. The line holds the value only; the note goes under the row in `spike/results/notes.json`. A correction of the cable state is `--part cable_correction --run <run> --value '{"cable":"attached"}'`: it changes whether the lines of that `run` in the same results file count, and rewrites nothing. `run.mjs collect --journal <file> --results <file>` appends the journal lines that no file in the folder of `--results` holds, matched on `run` and `rseq`: the runner of the night says hello in two files, and its lines belong to the first. It takes only runs whose hello is in the results file, copies the Mac-side evidence from that hello, and takes `row` and `part` from a line with the same `run` and `id`, else from `COMMANDS`. A sample repeats the arguments of the command that took it, and by them it belongs to that command there. The hello of a reconnect goes under row `meta`, part `reconnect`.

`spike/check.mjs` fails when an id or name in `owner.json`, or the address given to `prepare`, is in a tracked or trackable file under `spike/`, in `DEVICE-GAP.md` or in `.planning/phases/01-device-test/`, and on an emoji in a `.mjs`, `.swift`, `.json` or `.md` file under `spike/`. The project's own bundle prefix is not such an id; `bundle_prefix` is in `owner.json` only when the owner changed it. The team id that `AGENTS.md` already holds is allowed in `.planning/` only. A summary writes `<device>`, `<team>` and `<the Mac's address>`, and "given, kept untracked" for an answer that names an app, a person or an account.

## The stop rules, as `spike/harness/verdict.mjs` reads them

Each rule is `pass`, `fail` or `not checked`, from counting lines, with the lines it used.

| Rule | `pass` | `fail` |
|---|---|---|
| S1 | A counting start from the icon said hello | A `no_hello` line exists for an icon start with the cable out after a confirmed image mount, an `owner` line under S1 says the icon was tapped, no counting start exists in any results file for the default or the embedded build, and the last `mac` line of row S1, part `journal` (written by `fetch`) says `unknown_runs` 0 |
| S2 | The four parts `cable`, `app_switch`, `lock` and `low_power` were answered, and the last counting sample of `long_run` is eight hours or more after its first with no gap over two sample intervals, both taken from `process_age_s` and never from `at` | The runner died or a gap is longer, whatever the cause; the cause is printed beside it. When the owner ended the run early it is `not checked` |
| S7 | One pair of gesture and route has a counting line at `landed` of `times` on every target of `s7_bar` (20 of 20 on `uikit_button`, `swiftui_row`, `safari_link`, `keyboard_key` unless the owner changed it) | Every pair with lines on all targets misses the bar |
| S8 | Every field and script not in `s8_left_out` has an exact counting cell by some method in the late window | One such cell has lines by all four methods and none is exact. `secure/korean` and `secure/emoji` are printed on their own line, because iOS drops typed Hangul and emoji in a secure field and only a paste delivers them |
| S16 | `switch_series` is right 50 times of 50 | It is not |

A rule with no counting line for its answer is `not checked`. `verdict.mjs` reads tracked files only. When a sitting was taken twice, S2 and S16 are judged on the latest counting `run` that holds the command, and hours and gaps are never taken across two runs. S11 is not judged here even when the owner made it a stop: plan 12 quotes its cells. The early typing window and the run after eight hours are printed beside S8 and do not decide it. A line of part `after_eight_hours` belongs there only when its `process_age_s` is 28,800 or more.

## Command catalogue

Every name below is in `COMMANDS` in `spike/harness/rows.mjs`. "Sim" says what the simulator must answer (D-43). Used in the rehearsal only: `fail_on_purpose`, `fixture_state`, `read_tree`, `type_cell`, `ping_hold`. A test proves that the sitting scripts use every other command, and that every part of every row in `ROWS` has a step with that `row` and `part` or is marked owner, mac or conditional.

| Row | Commands | Sim |
|---|---|---|
| meta | `evidence`, `set_apps`, `open_fixture`, `fixture_state`, `show_status`, `fail_on_purpose`, `sleep`, `stop` | value |
| S1 | `start_report`, `background_survival`, `pairing_route` | value; `pairing_route` with route `shared` is not possible |
| S2 | `alive_sample`, `storage_sample`, `call_closed_app`, `long_run` | value |
| S3 | `session_probe`, `session_cycle`, `invalidation_watch` | value or `no_call_found`; the volume-button part is not possible |
| S4 | `read_tree`, `read_series` | value |
| S5 | `web_content` | value |
| S6 | `stable_key` | value |
| S7 | `act_series`, `multi_point_path`, `press_key` | value; volume and lock keys are not possible |
| S8 | `type_cell`, `type_run` | value |
| S9 | `screenshot_cost` | value |
| S10 | `lock_probe`, `lock_now`, `read_while_locked`, `wake` | not possible |
| S11 | `notify_authorize`, `notify_post`, `notify_wait`, `notify_own_tree`, `notify_stale`, `notify_timed` | value; the locked and face-down conditions are not possible |
| S12 | `share_probe`, `share_file`, `share_key`, `loopback_test` | not possible, except `loopback_test` |
| S13 | `wire_report`, `ping_hold`, `wrong_pin_check`, `local_network_alert` | value; the alert is not possible |
| S14 | `battery_sample`, `loop_ten_minutes` | battery not possible; the loop runs shortened |
| S15 | none in the runner beyond the start after a restart. Mac side: `spike/harness/device.mjs` (`ddi`, `details`) | n/a |
| S16 | `front_app`, `switch_series`, `launch_app`, `app_list_probe`, `probe_cost` | value or `no_call_found` |
| S17 | `surface_read`, `surface_touch`, `interruption_auto_press` | value |

A press that could not be made is no press that missed. When the app of the target leaves the front in the middle of an `act_series`, or its proof cannot be read any more, the series ends with status `error` and detail `interrupted`. When XCTest finds an issue in it, the detail is `xct_issue:<type>`. When the target cannot be touched within five seconds, it is `not_in_front`. When the system shows an alert over the fixture, such as a prompt that another app raised, nothing is pressed and the detail is `other_alert_open`. An alert that comes in the middle ends the series as `interrupted` at the first press that does not land. Such a line holds no `landed` and neither passes nor fails S7.

The same holds for typing. A cell whose field never took the focus (`not_cleared`, `no_field`, `not_focused`, `focus_lost`), whose keyboard never came up (`no_keyboard`), or whose fixture was covered or left (`other_alert_open`, `not_in_front`, `interrupted`) is a line with status `error`. It repeats its field, script and method, holds no `exact`, and is no line by that method for S8. `key_taps` looks for an alert before each key and `paste` before each hold, because one that is answered before the cell ends leaves nothing behind but a text that is too short. `exact` false says that the text arrived wrong, or that the method itself could not give it, with the reason in `detail`: `key_not_on_keyboard`, `no_paste_menu`, `pasteboard_not_set`, `xct_issue:<type>`, or for a private call that is there and failed the error it gave, as `<domain>:<number>`, or `not_played` or `no_path` when it gave none. A `probe_missing` or `probe_raised` cell is a line by that method that is not exact.

A `type_run` goes on after a cell that ended with an error. When the fields cannot be emptied or one is not there, the runner starts the fixture anew once, before anything is typed. When an alert lies over the screen before a cell, the run waits up to 60 seconds for the person at the phone to answer it. When nobody does, it ends with status `error` and detail `other_alert_open`, and the cells that are left have no line.

A switch that did not come about is no wrong answer about the front app. `switch_series` makes it again, three times in all, and then ends with status `error` and detail `not_made:<case>`. Such a line holds no `right` and neither passes nor fails S16. A switch at which the private call raises or gives nothing for three seconds is asked by the public scan, and the next one by the private call again: `by_public_scan` counts them, and `detail` says what the call did. `route` is `public_scan` only when the private call answered at no switch.

The banner of a message is not the front app. While one is on the screen the private call (seen on the simulator) names SpringBoard beside the app, and SpringBoard alone when something of the system covers the whole app: a prompt, Notification Center, Control Center, the lock screen or the Home Screen. So SpringBoard is the answer only when it is named alone.

A notification that could not be answered is no answer that failed to come. A round of S11 is a line with status `error` when iOS shows no notifications of the runner (`not_authorized`), when the banner never came (`no_banner`), when a hold brought up no actions (`no_actions`), when an alert lay over the screen before a press (`other_alert_open`), when somebody else answered or something else took the press (`interrupted`), when the phone was not where its condition says at the time the notification was due (`condition_not_met`: another app than the fixture in front for `other_app`, a phone of which no signal says that it is locked for `in_hand` and `other_app`, and one that is not open for sure for `locked`), or when the notification was not in Notification Center (`not_in_list`). `action` `none` says that the time was over. A detail of `by_view_button` says that the actions came by the View button beside the row, because a hold did nothing. A number that is posted again is a new notification, and an answer to the earlier one is none to it. When the new one could not be posted, `notify_wait` for that number is `not_posted`. `notify_stale` leaves Notification Center however it ends, unless the prompt of another app lies over it.

Every S17 command begins and ends on the screen `tap`. `closed` says whether nothing was left open. What could not be closed goes with a new start of the fixture, and under the prompt of another app the line is `error`, `other_alert_open`. A notification is then left as it is and not closed, because that prompt can have a button of the same name. A surface that never came up is `not_raised` or `not_opened`. One that went before the touch had worked, because its app ended or somebody else answered or closed it, is `interrupted`. `control_absent` stands beside `changed` false when the named control is not there, and then nothing was pressed. `light_not_as_it_was` says that the flashlight did not go back after a third tap.

On the simulator the session is what keeps the runner going behind another app: when it ended, iOS stopped the process where it stood. So the runner then asks for the half minute that every app may have. A read without a session can hang for good: after 15 seconds the command is answered with the detail `read_hangs`, and the process ends, so that the icon starts a new one. `session_cycle` and `invalidation_watch` send a line with `progress` before each step that may end the runner. The renderer shows such a line only when no later line of its `run` and `id` came, and then it says that the runner ended in that step. The session lifetime is named from the last counting line of `session_cycle`, or from the cycle that ended the runner when there is none. `no_call_found` has the name of what the call that was tried came to in its detail.

A locked phone is told by four signals: `lock_state` and `blanked_screen`, which SpringBoard gives to every process, `protected_data`, which iOS publishes and which is said to follow about ten seconds after the lock, and `cover_sheet`, a window in SpringBoard's tree. `signals` holds them all. One is enough for `lock_signal` `locked`, but an open Notification Center reads as locked by the first and the last (seen on the simulator). So the first to say it has to be `blanked_screen` or `protected_data`, or one that turned after the press of `lock_now`, and from then on any of them will do, until none says it any more or `lock_state` or `protected_data` takes it back. Without that `lock_signal` is `unknown`. On the simulator `protected_data` never changed, because it has no passcode. `lock_now` and `lock_probe` with `until` therefore look up to 20 seconds longer for the signals that come late. What they report is one reading, so `lock_signal` is the wanted state whenever `reached` is true: when the phone is opened again in those seconds, `lock_now` ends with the fullest reading before that, and `lock_probe` goes on waiting. A signal can be there and say nothing: when a wait for `locked` ended and the phone never read as locked in it, "unlocked" is not believed any more unless an app is in front, and `lock_signal` is `unknown` then too. With `unknown`, `read_while_locked` and `wake` take their reading all the same, a round `locked` of `notify_timed` counts, and the Mac's `lock-state` line is the witness. On an open phone the two readings are `error`, `not_locked`. `lock_now` on a locked phone is `already_locked`, and `wake` with a display that does not go dark is `display_on`.

`long_run` is answered by its closing line, and the commands after it are answered while it runs. All its lines have its `id`: a `storage_sample` at the start, each hour and the end, an `alive_sample` and a `battery_sample` at each interval and at the end, and a `wire_report` with the detail `dropped:<no_pong|closed|broken>` or `reconnected` for each connection that ended and each that came back. Beside `sent`, `answered`, `max_gap_ms` and `reconnects` so far, its `alive_sample` lines and its closing line hold `connected`, `max_late_ms` (how late a timer of the runner came at most) and `session_open` (null when nobody can tell). No ping goes out while there is no connection, so a connection that was away shows in `max_gap_ms` and `reconnects`, and not in `answered`. They tell the ends of a run apart. A runner without a connection, or with one that takes nothing any more, goes on with its samples in its own file. One that stood still has a hole in its samples and a large `max_late_ms`. One that died has no line after that and no closing line, and the Mac's `mac:connection` says `closed`. When the automation session ends, a sample with `session_open` false comes at once, and on the simulator the process was gone half a minute later. A second run, or a `ping_hold` beside one, is `error`, `already_counting`.

What could not be tried is no failed answer here either. `background_survival` is `error` when the fixture does not stay in front (`not_in_background`, `interrupted`), and `call_closed_app` when the fixture does not end (`not_closed`) or is opened by somebody (`interrupted`). `share_file` and `share_key` give `matched` false with the side and the cause in the detail, such as `runner:no_container` or `app:keychain:<number>`, and are `error` when nobody could press (`other_alert_open`, `interrupted`, `no_result`) or the Keychain was shut because the phone is locked (`locked`). `loopback_test` and `pairing_route` give what the app said in the same way, and are `error`, `no_listener` or `listener_stays`, when the runner's own side failed.

A page that Safari never fetched says nothing about its tree. When `web_content` on `safari` comes back with the detail `no_heading` and nobody asked the page server for `/a` since the step was sent, the harness writes the line as status `error`, detail `page_not_fetched`. With a request it stays a value, because content that is missing from the tree is an answer to S5.

`activate()` waits more than five minutes for an app that is not installed, and nothing stops it. A command that opens an app of `set_apps` which is not running therefore asks the private launch call first, and ends with `error` within seconds when the app is not there. `launch_app` with route `public` measures `activate()` itself and has no such guard, so a script names only an app that is surely installed. With route `private` the launch call is the thing measured, and its failure is an answer (`opened` false) only for an app that was running already: of any other the runner cannot tell a call that fails from an app that is not there. `opened` is true when the private call names the app as the one in front. An old answer must not stand for a launch: while that call names another app than the fixture nothing is launched, and the line is `error`, `not_in_front`. Where the call fails, the public state has to do.

## Checks on the Mac

`node spike/harness/checks.mjs <names>` runs M3 to M8 by number, writes full logs under `../.context/tmp/ios/spike-logs/`, and prints one line per check. The commands, from `ios/`:

| # | Command |
|---|---|
| M1 | `node spike/check.mjs` |
| M2 | `node --test spike/test/*.test.mjs` |
| M3 | `plutil -lint spike/FSBSpike.xcodeproj/project.pbxproj`, `xcodebuild -list -project spike/FSBSpike.xcodeproj`, and a search that fails on `DEVELOPMENT_TEAM` |
| M4 | `xcodebuild build-for-testing -project spike/FSBSpike.xcodeproj -scheme FSBSpikeRunner -destination 'generic/platform=iOS Simulator' -derivedDataPath ../.context/tmp/ios/spike-dd-sim` |
| M5 | the same with `-destination 'generic/platform=iOS'`, `-derivedDataPath ../.context/tmp/ios/spike-dd-dev` and `CODE_SIGNING_ALLOWED=NO`. Then `xcodebuild -showBuildSettings` has to name an entitlements file for each target, `plutil -lint` has to take it, and it has to name one App Group and one Keychain group. Whether a team grants them, no check on this Mac can tell |
| M6 | `plutil -p` on the host's and the bundle's `Info.plist`; `Frameworks/` absent |
| M7 | boot the simulator named `FSB Spike` (made once from the iPhone 17 type and the iOS 27.3 runtime, found by that exact name, never another session's), start the harness, `xcodebuild test-without-building` with `TEST_RUNNER_SPIKE_*`, then a Node assertion over the results file, with the minimum counts below. M7 and M8 keep the simulator's own keyboard on the screen, which it hides while the Mac's keyboard counts as attached. With `--script rehearsal` it takes about 26 minutes, and longer on a busy Mac: run it, and `checks.mjs all`, in the background and wait for the exit |
| M8 | `xcrun simctl install` twice, `xcrun simctl launch` with the two `SIMCTL_CHILD_DYLD_*` paths and the generated config, then a Node assertion that a line with `start_method` `bare` arrived. A second start goes through what no script can ask for: a connection that dies under an answer and under the answer to `stop`, a command that comes twice under one `id`, a close with 4001, a port where nobody listens during `wrong_pin_check`, a fixture that is ended in the middle of an `act_series`, one that is ended or covered by another app in the middle of a `background_survival`, banners of messages during a series of long presses, `front_app` under such a banner, the location prompt of Maps over the fixture, under which a series and a `type_run` must press nothing, a `long_run` whose connection dies, which goes on with its samples while more lines wait than a connection takes that nobody reads, and which `stop` ends, with its closing line before the answer to `stop`, and a torn line in the runner's own file. Run it after every change to `Wire.swift`, `Journal.swift`, the loop of `testRun`, `act_series` or the private call for the front app |
| M9 | `node spike/harness/render.mjs --check` |

The rehearsal's minimum counts are bug checks and not evidence. They are what this simulator did every time: `landed` 18 of 20 or more for every gesture on every target by every route; `landed` 1 for the ten keys other than `volume_up`, `volume_down`, `lock`, `action` and `camera`; `zonesVisited` 5; `exact` true for `ascii` by all four methods and for `paste` with all four scripts, each in all four fields, and a rehearsal without one of the four lines for `ascii` by `xctest_text` fails; status `value`, and neither `probe_missing` nor `probe_raised`, for the private taps, the private long press, the path and `private_text`; `right` 45 of 50 or more in `switch_series`, with `left_clean` true; `expected_link_found` true for both known pages of `web_content`; `button_top` 140 or more in `fixture_state`, because the banner of a message takes what is pressed above it; the action that was pressed in `notify_wait`, `notify_stale` and the two timed rounds that the simulator can make, with the thread it came back on; `authorized`, and the runner's own notification in the tree; `closed` true for every S17 line, `present` true for every `surface_read`, and `changed` true for every `surface_touch` but the one on `control_center`, where the simulator has no flashlight; `continue` and `deny` for the two alerts of `interruption_auto_press`, with `alert_dismissed_unasked` true, because a handler that was never switched on gives `none` for both; `returned` for all five calls of `session_probe`; and for `session_cycle` a read after every cycle, or `no_call_found` with what became of the call that was tried; `alive_at_end` true in `background_survival`, with a line for each sample that it counts and no gap over ten seconds; an error and `runner_alive` true in `call_closed_app`; every ping of `ping_hold` answered, and nine of ten in a `long_run` that its schedule ended, with two `storage_sample`, three `alive_sample` and three `battery_sample` or more; nine taps of ten in `loop_ten_minutes`, with a battery and a storage sample before and after; `reached` true with the runner in the background in `loopback_test`; and `matched` true in `pairing_route` by `loopback`.

No M check closes a P row, and no plan before 12 marks a requirement complete. P0 to P18 in `DEVICE-GAP.md` are closed only by lines taken on the owner's iPhone.

## Stack Touched in Phase 1

- [ ] Project scaffold: the hand-written project and its shared scheme build for the simulator and for a device with signing off
- [ ] One command routed end to end: `read_tree` on the fixture app
- [ ] One write and one read of the results file: a line appended, the table rendered
- [ ] One interactive element wired through: `tap_element` on `tapButton`, counter read back
- [ ] A documented local full-stack run: `node spike/harness/checks.mjs m7`
- [ ] A database: none, by design
- [ ] A deployment: none, by design. Nothing is signed, installed or started on a phone until the owner says it is ready

## Out of Scope (Deferred to Later Slices)

- Pinning against the real `fsb-mcp-server` listener and the real pairing frames: Phase 3.
- The projector, refs and the snapshot grammar in Swift: Phase 4. The spike measures raw reads and a stated size estimate.
- A mount of the developer disk image from the phone, and on-phone pairing as a feature: Phase 13. S15 only records what exists.
- An iOS job in CI, and the first real Node 20 run of these scripts: Phase 3.
- Any server code, `FSBPhoneCore`, the shipped app, design, App Store or TestFlight builds, and any outside library.

## Subsequent Slice Plan

Plans 03 to 07 of this phase add rows to the same path without changing the decisions above. Plans 08 to 12 run the same code on the owner's iPhone and end in the owner's go or no-go.

- Phase 2: the server learns a phone of kind `ios`. It starts only on the owner's written go, and imports nothing from `spike/`.
- Phase 3: FSB Runner and the bridge, built on the three choices `spike/MEASUREMENTS.md` names.
- Phases 4 to 14: as `ROADMAP.md` lists them. None extends the spike into the product.
