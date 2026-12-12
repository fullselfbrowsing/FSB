---
phase: 10-one-server
slug: one-server
status: draft
nyquist_compliant: true
wave_0_complete: true
created: 2026-12-11
---

# Phase 10 validation

Tests are written beside the code in each task. There is no TDD gate and no new test framework. The upstream snapshot has no test directory, so "stock browser behaviour unchanged" is shown two ways: byte comparison of upstream files against the snapshot, and `vendor/fsb/mcp/test/hub-stock.test.ts`, a hub test with fake extension sockets that is written in plan 10-01 and must pass unchanged after every later task in plans 10-02 to 10-07.

The phase has six plans in six waves, each depending on the one before: 10-01 (base move), 10-02 (android kind, slot entry, liveness), 10-03 (sends, relay, local phone in every mode), 10-04 (adapter, hook, refusals, red tests), 10-05 (list_browsers, listener start, pair_phone), 10-06 (phone side, relay harness, records, full verification). A seventh plan, 10-07 in wave 7 and depending on 10-06, is gap closure for OS-BASE and OS-RELAY: phone state moves out of the shared `~/.fsb/bridge-auth.json` into `~/.fsb/phone-auth.json` (D-46 to D-50).

## Test infrastructure

| Property | Value |
|----------|-------|
| Server framework | `node --test` with `tsx`, already used by `vendor/fsb/mcp/test/` |
| Relay harness framework | `node --test` with `tsx`, already used by `deploy/fsb-server/test/` |
| Phone framework | JUnit 4.13.2 JVM tests, already used by `android/app/src/test/` |
| Quick server run | `node --import tsx --test vendor/fsb/mcp/test/hub-stock.test.ts vendor/fsb/mcp/test/phone-routing.test.ts vendor/fsb/mcp/test/phone-slot.test.ts vendor/fsb/mcp/test/phone-adapt.test.ts` |
| Quick phone run | `cd android && ./gradlew :app:testDebugUnitTest --tests '*DiagnosticsTest' --tests '*RecentsKeyTest' --tests '*PairCopyTest'` |
| Full run | `npm run build --prefix vendor/fsb/mcp`, `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`, `node --import tsx --test deploy/fsb-server/test/*.test.ts`, and `cd android && ./gradlew :app:testDebugUnitTest :app:lintVitalRelease` |
| Count gate | The two node suites run with `--test-reporter=tap`; the output must hold the exact lines `# fail 0`, `# cancelled 0`, and `# skipped 0`. Gradle counts are summed from `android/app/build/test-results/testDebugUnitTest/TEST-*.xml` |
| Repository gates | `node scripts/check-repo-boundary.mjs`, `node scripts/check-repo-boundary.mjs --self-test`, `node android/check-forbidden.mjs` |
| Diff gates | `cmp -s` of `tools/manual.ts` and `tools/read-only.ts` against `.context/one-server/upstream-fsb-1a9abc52/mcp/src/`; `diff` line counts for `runtime.ts` (at most 8), `agent-bridge.ts` (at most 16), and upstream lines changed in `bridge.ts` (at most 60); `cmp -s` of `tools/annotations.ts`. From 10-07 Task 3 on: `cmp -s` of `bridge-auth.ts` and `native-host/bootstrap.ts`, `runtime.ts` at exactly its four added lines, upstream lines changed in `bridge.ts` at most 14, and `index.ts` with added lines only against `8e41ee0` (no line changed or removed). After the code review (D-56): `agent-bridge.ts` is upstream plus 24 added and 2 changed lines, upstream lines changed in `bridge.ts` are 15, and the `index.ts` lines changed since `8e41ee0` are this repository's own phone lines, none of upstream's |
| Name gate (10-07) | Every line that starts a `test(` or a `describe(` in a test file at `8e41ee0` is still in that file verbatim. The command is in the interfaces block of `10-07-PLAN.md` |

Existing infrastructure covers the phase. No Wave 0 install is needed. Plan 10-01 runs `npm install` in `vendor/fsb/mcp` once, to take upstream's pins. Plan 10-07 installs nothing.

Feedback time. Every server task's command is a handful of test files and a build. A Gradle run is slower than the 30 second guideline even with `--tests` filters; that is accepted for the one Android task (10-06 Task 1), which runs only the named classes. `:app:lintVitalRelease` runs once, in the final task (10-06 Task 4). Tasks 2, 3, and 4 of plan 10-07 run the whole vendored suite, which is longer than a handful of files; that is accepted because each of those tasks changes where every phone test finds its state. Plan 10-07 changes no Android source file, so it does not run Gradle except through `scripts/check-lan-interop.mjs`, which runs one Kotlin class on the JVM.

## Sampling

- After every task: that task's `<automated>` command.
- After every server task from 10-01 Task 4 on: `hub-stock.test.ts` is part of the command.
- After every plan: the full run for the side that plan touched. At the end of 10-01 the full vendored run is read against the Red tests list in `10-01-SUMMARY.md`. At the end of 10-02 and 10-03 it is read against the Still red list in that plan's summary. From the end of 10-04 it must be fully green with no skipped test, checked by the count gate. The one red test left after 10-04 is `deploy/fsb-server/test/long-action.test.ts`, which 10-06 closes.
- In plan 10-07 no test is red at the end of any task: Task 1 adds a module nothing imports yet, Task 2 moves the tests' seeding with no source change, and Task 3 moves the source. The name gate runs in Tasks 2, 3, and 4.
- Before verification: every command in the Full run row, the count gate, the repository gates, the diff gates, and `node --import tsx scripts/check-lan-interop.mjs`.

## Red tests by plan

| Red after 10-01 | Closed by |
|-----------------|-----------|
| `vendor/fsb/mcp/test/lan-listener.test.ts` | 10-03 |
| `vendor/fsb/mcp/test/device-socket.test.ts`, `pair-qr.test.ts`, `queue-ownership.test.ts`, `phone-surface.test.ts`, `defects.test.ts` | 10-04 |
| `scripts/check-lan-interop.mjs` (a script, not a suite member) | 10-04 repairs it, 10-06 runs it |
| `deploy/fsb-server/test/long-action.test.ts` | 10-06 |

`deploy/fsb-server/test/wires.test.ts` is not on this list: its SDK pin assertion moves to 1.32.2 in 10-01 Task 1, beside the boundary check's pin.

## Per-task map

| Task | Decisions | Threats | Proof | Command |
|------|-----------|---------|-------|---------|
| 10-01-1 | D-01, D-02, D-04 | T-10-SC, T-10-04, T-10-05 | Manifest equals upstream plus qrcode and private; lockfile integrity equals the snapshot's; boundary check and the relay harness pin test on 1.32.2 | The task's verify command |
| 10-01-2 | D-02, D-03 | T-10-01, T-10-02 | Only the files the build reads exist under `vendor/fsb/skills/fsb/`; UPSTREAM.md names the pin; boundary check after the fetch | The task's verify command |
| 10-01-3 | D-05, D-06, D-07, D-44, D-45 | T-10-03, T-10-07 | Build passes; five files byte-equal to upstream; no removed upstream line in `bridge.ts`; the stand-in closes the socket | `npm run build --prefix vendor/fsb/mcp` and the `cmp` chain in the task |
| 10-01-4 | D-07, D-42, D-43, D-45 | T-10-06, T-10-07 | Fake extension attaches by state frame, a second install of one extension is a second entry, routing by key, answer origin, heartbeat, loopback bind; red tests named | `node --import tsx --test vendor/fsb/mcp/test/hub-stock.test.ts` plus the no-phone test files |
| 10-02-1 | D-08, D-09, D-10, D-18, D-21 | T-10-13 | Pure routing table: the guard and the list both accept android, kind match, never default, sticky session, phone-only refusal, key shape | `node --import tsx --test vendor/fsb/mcp/test/phone-routing.test.ts` |
| 10-02-2 | D-10, D-11, D-12, D-18, D-45 | T-10-08, T-10-20 | Three ways in, 1008 on every failure, roster entry fields, key collision, two phones | `node --import tsx --test vendor/fsb/mcp/test/phone-slot.test.ts` |
| 10-02-3 | D-07, D-12, D-13, D-17 | T-10-09, T-10-10, T-10-12, T-10-21 | Envelope ping and pong, strict browser ping unchanged, dropped frames, pin in both directions, `_attachExtension` unedited | `node --import tsx --test vendor/fsb/mcp/test/phone-slot.test.ts vendor/fsb/mcp/test/hub-stock.test.ts` |
| 10-03-1 | D-14, D-15, D-16 | T-10-11, T-10-15, T-10-16, T-10-17, T-10-18 | Stamp, binding re-check, the bridge answers the register and the phone receives no frame, cap refusal sends nothing, repeat ensure does not grow claims, claims empty after close, payload narrowing | `node --import tsx --test vendor/fsb/mcp/test/phone-slot.test.ts` |
| 10-03-2 | D-18, D-19 | T-10-11, T-10-15, T-10-16, T-10-22 | Relay lists and reaches the phone, hub answers a forwarded register, ensure resolves from a relay, reach with a phone and no extension at the hub | `node --import tsx --test vendor/fsb/mcp/test/phone-relay.test.ts` |
| 10-03-3 | D-20, D-07 | T-10-20 | Local phone listed and reachable while disconnected, in relay mode, after the hub port is released, after promotion to hub with no extension, and when attached before connect resolves; `lan-listener.test.ts` green | `node --import tsx --test vendor/fsb/mcp/test/phone-relay.test.ts vendor/fsb/mcp/test/lan-listener.test.ts` |
| 10-04-1 | D-22 to D-26, D-28, D-44 | T-10-14, T-10-19, T-10-11 | Ten refusals with hints, general refusal, each mapped tool with upstream argument names, list-driven mapping, the hook strips phone-only vault keys for a browser, hook-only diff | `node --import tsx --test vendor/fsb/mcp/test/phone-adapt.test.ts` and the diff gates in the task |
| 10-04-2 | D-27 | T-10-14, T-10-19 | One hub, a fake extension, and a fake phone through the registered tools; a browser's `fill_credential` payload keys are upstream's; the phone is never sent a registration | `node --import tsx --test vendor/fsb/mcp/test/phone-browser.test.ts` |
| 10-04-3 | D-07, D-42 to D-45 | T-10-20 | Remaining red tests rewritten and green; whole vendored suite with fail 0 and skipped 0 | The count gate on `vendor/fsb/mcp/test/*.test.ts` |
| 10-05-1 | D-29, D-30 | T-10-23, T-10-24, T-10-25, T-10-34 | Android entry fields, null details, otherDevices reasons, no secret or id in the result, browser entry unchanged | `node --import tsx --test vendor/fsb/mcp/test/phone-list-browsers.test.ts` |
| 10-05-2 | D-34, D-35, D-45 | T-10-30, T-10-32, T-10-33, T-10-35 | Binding opens it, no binding opens nothing, `--no-lan` keeps it closed, a later Wi-Fi code opens it, the flag notice | `node --import tsx --test vendor/fsb/mcp/test/lan-autostart.test.ts` |
| 10-05-3 | D-31, D-32, D-33, D-36 | T-10-26, T-10-27, T-10-28, T-10-29, T-10-31 | PNG signature, modes 0600 and 0700, single use, expiry, second code voids the first, runtime diff, `pair_phone` advertised with its own annotations and no stderr annotation line | `node --import tsx --test vendor/fsb/mcp/test/pair-phone.test.ts` and the runtime diff gate |
| 10-06-1 | D-37, D-38 | T-10-36 to T-10-39 | Six-key payload, recents reaches the sink, pairing copy, only three main files and one new file changed | `cd android && ./gradlew :app:testDebugUnitTest --tests '*DiagnosticsTest' --tests '*RecentsKeyTest' --tests '*PairCopyTest'` (no lint here) |
| 10-06-2 | D-39 | T-10-40 | Harness tests pass on the moved tree with unchanged pins | `node --import tsx --test deploy/fsb-server/test/*.test.ts` |
| 10-06-3 | D-40 | T-10-41 | Headings, pins, and notes present; old instructions absent | `grep` and `cmp` checks in the task |
| 10-06-4 | D-41 to D-45 | T-10-42, T-10-43 | Every command in the Full run row, the count gate with numbers recorded, lint, the repository gates, and the device-gap entry | The task's verify command |
| 10-07-1 | D-46, D-48 | T-10-44, T-10-45, T-10-46, T-10-49, T-10-50, T-10-53, T-10-54, T-10-SC | Directory 0700 and file 0600, replace by rename, strict shape, symlink and non-file refused, reading creates nothing, no credential in `readPhonePairings`; the migration: three keys moved and five left in upstream's order with unchanged values, phone file first, union by device id and token, an invalid shared file byte-identical, nothing to move, no shared file, a file changed mid-run, a file removed mid-run and not made again, the first read in a fresh process; the start-of-process call: one stderr line only when it moved something, never throws, tries again | `node --import tsx --test vendor/fsb/mcp/test/phone-auth.test.ts`, the build, `hub-stock.test.ts`, and the no-other-change gate |
| 10-07-2 | D-49, D-42 to D-45 | T-10-50 | Every existing test seeds and reads phone state through `test/phone-state.ts`; no source file changes; no test is added or removed; no test file from `8e41ee0` names `getBridgeAuthPath` afterwards, except the probe in `phone-list-browsers.test.ts` | The count gate on `vendor/fsb/mcp/test/*.test.ts` and the name gate |
| 10-07-3 | D-47, D-48, D-49 | T-10-45, T-10-46, T-10-47, T-10-48, T-10-49, T-10-50, T-10-52 | `bridge-auth.ts` and `native-host/bootstrap.ts` byte-equal to the snapshot; no kept session and no shared-file writer under `src`; the shared file absent before and after, and byte-identical before and after, across every phone write; a session stored later is seen; a device origin is refused; the watch, the list, the re-check before a send, and the Wi-Fi listener read the phone file; `index.ts` runs the migration before the command dispatch, with added lines only, and a serve start on a shared file that holds phone keys keeps the session and the bindings | The `cmp` and `diff` gates, the count gate on the whole vendored suite, and the name gate |
| 10-07-4 | D-50, D-41 to D-45 | T-10-51, T-10-55 | The build, both node suites under the count gate with numbers recorded, the relay harness at 34 of 34, the repository gates, the diff gates, the interop script, the records, and the device-gap step. Gradle is not re-run: no Android source file changes | The task's verify command |

## Tests to exist, and where

| Item from 10-CONTEXT.md | Test file | Plan |
|-------------------------|-----------|------|
| One hub with a fake extension and a fake phone: unnamed call, `browser: "android"`, sticky session, pinned extension does not close the phone | `phone-browser.test.ts` | 10-04 |
| Phone only: an unnamed call fails, sends nothing, names the phone | `phone-browser.test.ts`, `phone-routing.test.ts` | 10-04, 10-02 |
| A hidden tool on a phone is refused with `TOOL_NOT_ON_PHONE`, nothing sent | `phone-browser.test.ts`, `phone-adapt.test.ts` | 10-04 |
| Two processes: the relay lists and reaches the phone through the hub | `phone-relay.test.ts` | 10-03 |
| A relay-mode bridge with a local phone | `phone-relay.test.ts`, `lan-listener.test.ts` | 10-03 |
| The envelope ping refreshes the heartbeat; a browser's malformed ping is rejected | `phone-slot.test.ts`, `hub-stock.test.ts` | 10-02, 10-01 |
| The adapter accepts upstream's argument names per mapped tool | `phone-adapt.test.ts` | 10-04 |
| `list_browsers`: the android entry and `otherDevices`, no secret | `phone-list-browsers.test.ts` | 10-05 |
| `pair_phone`: PNG signature, single use, expiry, file removed, second code voids the first, mode 0600 | `pair-phone.test.ts` | 10-05 |
| Listener start: binding, no binding, `--no-lan`, a later Wi-Fi code | `lan-autostart.test.ts` | 10-05 |
| `stdio --phone` is ignored with one stderr line | `lan-autostart.test.ts` (the notice function and the read of `index.ts`) | 10-05 |

Invariants added by the plan check, beyond the list in 10-CONTEXT.md:

| Invariant | Test file | Plan |
|-----------|-----------|------|
| A relay with a local Wi-Fi phone promotes to hub with no extension, and the phone is still listed and reachable | `phone-relay.test.ts` | 10-03 |
| A phone attached before `connect()` resolves is listed and reachable, as hub and as relay | `phone-relay.test.ts` | 10-03 |
| A register addressed to a phone resolves and the phone receives no frame; the cap refusal sends nothing; repeat `ensure()` does not grow the claims; `ensure()` resolves from a relay; claims are empty after the slot closes | `phone-slot.test.ts`, `phone-relay.test.ts` | 10-03 |
| `fill_credential` with `ref` on a browser session sends exactly upstream's payload keys | `phone-adapt.test.ts`, `phone-browser.test.ts` | 10-04 |
| `pair_phone` is advertised with its own annotations in `tools/list` | `pair-phone.test.ts` | 10-05 |
| A second install of one extension is a second roster entry; a second Chromium origin with no pin is not asserted to attach | `hub-stock.test.ts` | 10-01 |

## Gap closure tests (10-07)

The two gaps are deferred-items.md item 1 (a running server wrote back the session it read first) and item 6 (a stock server rejects a shared file that holds phone keys). These are the tests that show them closed. All are new in plan 10-07 unless marked.

| What is shown | Test name | Test file |
|---------------|-----------|-----------|
| No phone write creates the shared file | 'with no browser pairing file, pairing a phone creates none' | `shared-file.test.ts` |
| No phone write changes the shared file | 'with a browser pairing file in place, pairing a phone leaves it byte for byte as it was' | `shared-file.test.ts` |
| A running hub sees a session stored later, and phone pairing leaves it in the file | 'a session another process stores later is the one the running hub sees, and phone pairing leaves it in the file' | `shared-file.test.ts` |
| A read of the whole pairing state keeps no session | 'listing the browsers leaves the process free to see an extension pairing replaced later' (existing; its control half now expects the new session) | `phone-list-browsers.test.ts` |
| A device origin is never bound as the extension origin | 'a device origin cannot become the extension origin' | `shared-file.test.ts` |
| The listener-start watch is on the phone file | 'a change to the browser pairing file alone opens nothing, and the watch is on the phone file', beside the existing listener-start cases | `lan-autostart.test.ts` |
| `list_browsers` otherDevices reads the phone file | 'with no browser pairing file, list_browsers lists a paired phone that is away' | `shared-file.test.ts` |
| The binding re-check before a send reads the phone file | 'the binding check before a send reads the phone file' | `shared-file.test.ts` |
| The Wi-Fi listener's secret check reads the phone file | 'the Wi-Fi listener checks a secret against the phone file' | `shared-file.test.ts` |
| A held phone is unaffected by a stock server's own writes | 'a held phone outlives the writes a stock server makes to the browser pairing file' | `shared-file.test.ts` |
| The migration, case by case (D-48) | The eleven migration tests, from 'the migration moves the three phone keys and leaves the five session keys as they were, in upstream order' to 'a migration result carries counts and nothing else', among them 'a shared file removed while the migration runs is not made again', and the two start-of-process tests after them | `phone-auth.test.ts` |
| The migration runs from the CLI and from a server start | 'pair --phone on a machine whose browser pairing file holds phone keys moves them and leaves the session as it was', 'a server that starts on a machine whose browser pairing file holds a phone binding moves it and opens the listener' | `shared-file.test.ts` |
| A serve or http start on a shared file that holds phone keys does not replace the session | 'a serve start on a browser pairing file that holds phone keys keeps the session and the bindings', with its control | `shared-file.test.ts` |
| The migration is first in `main()` | 'in index.ts the migration is called before the command dispatch and before anything reads the browser pairing file' | `shared-file.test.ts` |
| A stdio start with `--no-lan` has migrated before its bridge exists | 'a stdio start with --no-lan has migrated before its bridge exists, so the extension is authorized at once' | `shared-file.test.ts` |
| No writer is left on the phone path | 'no source file on the phone path can write the browser pairing file' | `shared-file.test.ts` |

What these tests do not show: a real stock `fsb-mcp-server` process with a browser extension paired to it. A stock hub is represented by a stand-in hub and by upstream's own byte-equal state functions. Nor is `serve`, `http`, or stdio started: a serve start is shown by the start call followed by upstream's own two prepare lines, and by the order of calls in `index.ts`. The real run is the last row of the next table.

## Manual-only checks

| Behavior | Why manual | Steps |
|----------|------------|-------|
| The by-hand check in D-41 | Needs a phone, a running MCP client, and the app; no step in this phase starts them | Point the MCP client at `vendor/fsb/mcp/build/index.js` with no flag, keep Chrome connected, ask the agent to pair, scan the QR shown in chat, see both in `list_browsers`, open Settings on the phone, read a snapshot, list Chrome tabs in the same session |
| The real app answers `mcp:get-diagnostics`, and `press_key` with `recents` opens the recent apps screen | The accessibility service does not run on the JVM test path | Covered by the first check when it runs |
| `stdio --phone` on the real CLI prints its one stderr line | Starting the server binds ports a running FSB install may hold | Run `node vendor/fsb/mcp/build/index.js --phone` from an MCP client and read its stderr |
| A real phone stays attached past 90 seconds on its own ping | Needs a phone | Leave the paired phone idle for two minutes and call `list_browsers` |
| The pairing image renders in the chat client | Depends on the MCP client's image support | Ask the agent to pair and look at the reply; the saved PNG path is the fallback |
| This build beside a real stock FSB server under one account | No step starts a stock FSB server, and no test reads or writes the real `~/.fsb` | With a stock server running and its extension paired, note a checksum of `~/.fsb/bridge-auth.json`. Start this build from an MCP client and pair a phone. Take the checksum again: it is the same, or it changed once to the five keys with the same values if the file held phone keys from an earlier build of this repository. Confirm the stock server still reports its extension paired and this build lists the phone |

These are logged in `android/DEVICE-GAP.md` by plan 10-06 and the phase continues. The last row is logged there by plan 10-07. No device check is needed for `agent:register`: the bridge answers it and the phone is never sent that frame.

## Sign-off

- [x] Every task has an automated verify command.
- [x] No three consecutive tasks lack automated proof.
- [x] No watch-mode flags.
- [x] Existing test infrastructure is enough.
- [x] Every decision D-01 to D-45 appears in a task or a must-have.
- [x] Every threat named for this phase has a row in a plan's register.
- [x] Each plan has at most four tasks, and no plan after 10-01 has more than three server tasks on `bridge.ts`.
- [x] Every decision D-46 to D-50 appears in a task and in a must-have of plan 10-07, and threats T-10-44 to T-10-55 each have a row in its register.
