---
phase: 10-one-server
slug: one-server
status: draft
nyquist_compliant: true
wave_0_complete: true
created: 2026-12-11
---

# Phase 10 validation

Tests are written beside the code in each task. There is no TDD gate and no new test framework. The upstream snapshot has no test directory, so "stock browser behaviour unchanged" is shown two ways: byte comparison of upstream files against the snapshot, and `vendor/fsb/mcp/test/hub-stock.test.ts`, a hub test with fake extension sockets that is written in plan 10-01 and must pass unchanged after every later task in plans 10-02 to 10-06.

The phase has six plans in six waves, each depending on the one before: 10-01 (base move), 10-02 (android kind, slot entry, liveness), 10-03 (sends, relay, local phone in every mode), 10-04 (adapter, hook, refusals, red tests), 10-05 (list_browsers, listener start, pair_phone), 10-06 (phone side, relay harness, records, full verification).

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
| Diff gates | `cmp -s` of `tools/manual.ts` and `tools/read-only.ts` against `.context/one-server/upstream-fsb-1a9abc52/mcp/src/`; `diff` line counts for `runtime.ts` (at most 8), `agent-bridge.ts` (at most 16), and upstream lines changed in `bridge.ts` (at most 60); `cmp -s` of `tools/annotations.ts` |

Existing infrastructure covers the phase. No Wave 0 install is needed. Plan 10-01 runs `npm install` in `vendor/fsb/mcp` once, to take upstream's pins.

Feedback time. Every server task's command is a handful of test files and a build. A Gradle run is slower than the 30 second guideline even with `--tests` filters; that is accepted for the one Android task (10-06 Task 1), which runs only the named classes. `:app:lintVitalRelease` runs once, in the final task (10-06 Task 4).

## Sampling

- After every task: that task's `<automated>` command.
- After every server task from 10-01 Task 4 on: `hub-stock.test.ts` is part of the command.
- After every plan: the full run for the side that plan touched. At the end of 10-01 the full vendored run is read against the Red tests list in `10-01-SUMMARY.md`. At the end of 10-02 and 10-03 it is read against the Still red list in that plan's summary. From the end of 10-04 it must be fully green with no skipped test, checked by the count gate. The one red test left after 10-04 is `deploy/fsb-server/test/long-action.test.ts`, which 10-06 closes.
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

## Manual-only checks

| Behavior | Why manual | Steps |
|----------|------------|-------|
| The by-hand check in D-41 | Needs a phone, a running MCP client, and the app; no step in this phase starts them | Point the MCP client at `vendor/fsb/mcp/build/index.js` with no flag, keep Chrome connected, ask the agent to pair, scan the QR shown in chat, see both in `list_browsers`, open Settings on the phone, read a snapshot, list Chrome tabs in the same session |
| The real app answers `mcp:get-diagnostics`, and `press_key` with `recents` opens the recent apps screen | The accessibility service does not run on the JVM test path | Covered by the first check when it runs |
| `stdio --phone` on the real CLI prints its one stderr line | Starting the server binds ports a running FSB install may hold | Run `node vendor/fsb/mcp/build/index.js --phone` from an MCP client and read its stderr |
| A real phone stays attached past 90 seconds on its own ping | Needs a phone | Leave the paired phone idle for two minutes and call `list_browsers` |
| The pairing image renders in the chat client | Depends on the MCP client's image support | Ask the agent to pair and look at the reply; the saved PNG path is the fallback |

These are logged in `android/DEVICE-GAP.md` by plan 10-06 and the phase continues. No device check is needed for `agent:register`: the bridge answers it and the phone is never sent that frame.

## Sign-off

- [x] Every task has an automated verify command.
- [x] No three consecutive tasks lack automated proof.
- [x] No watch-mode flags.
- [x] Existing test infrastructure is enough.
- [x] Every decision D-01 to D-45 appears in a task or a must-have.
- [x] Every threat named for this phase has a row in a plan's register.
- [x] Each plan has at most four tasks, and no plan after 10-01 has more than three server tasks on `bridge.ts`.
