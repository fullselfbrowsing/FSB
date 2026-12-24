---
phase: 10-one-server
plan: 07
subsystem: infra
tags: [fsb-mcp-server, phone-state, bridge-auth, migration, upstream-parity, records, verification, gap-closure]
one_liner: Phone bindings, pairing codes, and the agent cap live in ~/.fsb/phone-auth.json through one module; bridge-auth.ts and the native-host bootstrap are upstream 0.95.0 bytes again; a one-time move runs at the start of every command; the full run is green (vendored 321 of 321, relay harness 34 of 34, interop script exit 0). OS-BASE and OS-RELAY are ticked by the stated evidence rule. No real stock FSB server, phone, emulator, or MCP client was run.

requires:
  - phase: 10-one-server
    provides: plans 10-01 to 10-06, the tree at upstream 0.95.0, the android slot, the phone adapter, the phone in list_browsers, pair_phone, and the records that left OS-BASE and OS-RELAY open
  - phase: 10-one-server
    provides: 10-CONTEXT.md decisions D-46 to D-50 and deferred-items.md items 1 and 6, the two gaps this plan closes
provides:
  - vendor/fsb/mcp/src/phone/phone-auth.ts, the one module that reads and writes ~/.fsb/phone-auth.json, with the one-time move out of the shared file
  - bridge-auth.ts and native-host/bootstrap.ts byte-equal to the upstream 0.95.0 snapshot
  - the start call in main() of index.ts, directly after parseArgs and before the command dispatch
  - pair-qr.ts, ownership-cap.ts, lan-start.ts, lan-listener.ts, browser-entry.ts, and bridge.ts reading phone state from the phone file only
  - vendor/fsb/mcp/test/phone-state.ts, the one helper every test seeds and reads phone state through
  - phone-auth.test.ts (25 tests) and shared-file.test.ts (14 tests), and one added test in lan-autostart.test.ts
  - docs/android-distribution.md, REQUIREMENTS.md, PROJECT.md, ROADMAP.md, deferred-items.md, and android/DEVICE-GAP.md brought in line
affects: [phase-10-code-review, phase-10-verification, 09-session-playback-merge]

tech-stack:
  added: []
  patterns:
    - "State that upstream does not know about lives in a file upstream does not read, so the upstream file keeps upstream's exact shape and the upstream module keeps upstream's exact bytes"
    - "A one-time move writes the new file first, reads the old file again, and rewrites it only if its text is what was read at the start; its result is counts and nothing else"
    - "The move is called once at the top of main(), and again lazily before the first phone-state read in a process that does not start in main()"
    - "A guard is shown to guard by breaking the source it protects and naming the test that fails, then restoring the source byte for byte"
    - "A test that needs a second process gives the child the redirected home three ways: the preload, FSB_TEST_PAIRING_DIRECTORY, and HOME and USERPROFILE"

key-files:
  created:
    - vendor/fsb/mcp/src/phone/phone-auth.ts
    - vendor/fsb/mcp/test/phone-auth.test.ts
    - vendor/fsb/mcp/test/phone-state.ts
    - vendor/fsb/mcp/test/shared-file.test.ts
  modified:
    - vendor/fsb/mcp/src/bridge-auth.ts
    - vendor/fsb/mcp/src/native-host/bootstrap.ts
    - vendor/fsb/mcp/src/bridge.ts
    - vendor/fsb/mcp/src/index.ts
    - vendor/fsb/mcp/src/lan-listener.ts
    - vendor/fsb/mcp/src/phone/pair-qr.ts
    - vendor/fsb/mcp/src/phone/ownership-cap.ts
    - vendor/fsb/mcp/src/phone/lan-start.ts
    - vendor/fsb/mcp/src/phone/browser-entry.ts
    - vendor/fsb/mcp/test/phone-list-browsers.test.ts
    - vendor/fsb/mcp/test/lan-autostart.test.ts
    - vendor/fsb/mcp/test/pair-phone.test.ts
    - scripts/check-lan-interop.mjs
    - docs/android-distribution.md
    - android/DEVICE-GAP.md
    - .planning/REQUIREMENTS.md
    - .planning/PROJECT.md
    - .planning/ROADMAP.md
    - .planning/phases/10-one-server/deferred-items.md

key-decisions:
  - "Phone bindings, pairing codes, and the agent cap live in ~/.fsb/phone-auth.json, owner-only, through phone/phone-auth.ts alone. No phone path writes ~/.fsb/bridge-auth.json"
  - "bridge-auth.ts and native-host/bootstrap.ts are upstream 0.95.0 bytes again. The session a process kept, its write-back, and memoryTokens are gone; none of this build's own refusals of a device origin was kept, because upstream's text already refuses it"
  - "The one-time move runs in main() directly after parseArgs and before the command dispatch, so a serve or http start reads a five-key file and does not replace the browser session; it runs again lazily before the first phone-state read"
  - "OS-BASE and OS-RELAY are ticked by the evidence rule in the plan. The OS-RELAY tick covers a phone on this process's Wi-Fi listener; a stock hub is represented by a stand-in hub and by upstream's own state functions, and no real stock FSB server was run"
  - "A phone file that cannot be written at start is a known limit and not a refusal to start: the move stops with the shared file untouched, and a serve or http start then writes a new session as upstream does"

patterns-established:
  - "A requirement tick states its reach in the note under it, and the by-hand step it does not cover is logged in android/DEVICE-GAP.md"
  - "A point-in-time gate in a task's verify command is reported as holding at that task's commit, not re-claimed at the end"

requirements-completed: [OS-BASE, OS-RELAY]

duration: 66min
completed: 2026-12-12
---

# Phase 10 Plan 07: Phone state in its own file Summary

**Phone bindings, pairing codes, and the agent cap moved out of the shared `~/.fsb/bridge-auth.json` into `~/.fsb/phone-auth.json`, read and written by one module. `bridge-auth.ts` and `native-host/bootstrap.ts` are byte-equal to upstream 0.95.0 again. A one-time move runs at the start of every command and lazily before the first phone-state read. The full run is green: vendored suite 321 of 321, relay harness 34 of 34, the interop script exit 0. OS-BASE and OS-RELAY are ticked by the plan's evidence rule, each with what was not run under it. No real stock FSB server, phone, emulator, or MCP client was run, and nothing was read from or written to the real home directory.**

## Performance

- **Duration:** about 66 minutes, from the start to the closing commit
- **Started:** 2026-12-12T04:02:28Z (2026-12-11 local time, the date the record files carry)
- **Completed:** 2026-12-12T05:08Z, the time of the closing commit to the nearest minute
- **Tasks:** 4 of 4, plus one comment-only commit
- **Files changed:** 32 in the five commits (3389 insertions, 443 deletions). The closing commit adds this summary and the state files

## Accomplishments

- `vendor/fsb/mcp/src/phone/phone-auth.ts` (560 lines) is the only code that reads or writes `~/.fsb/phone-auth.json`. The directory is made 0700 and the file 0600. A write goes to a temporary file opened with `O_EXCL | O_NOFOLLOW` and is renamed into place. A symlink or a non-file at the path is refused on read and on write and left where it is.
- `bridge-auth.ts` and `native-host/bootstrap.ts` were copied back from the snapshot and are byte-equal to upstream 0.95.0. The session a process used to keep, the write-back of that session, and `memoryTokens` no longer exist.
- The one-time move (`migratePhoneStateFromBridgeAuth`) takes the three phone keys out of a shared file that holds them, stores them in the phone file first, and then rewrites the shared file with upstream's five keys, the same values, in upstream's order. Its result is counts. It never creates the shared file.
- `main()` in `index.ts` calls `migratePhoneStateAtStart()` directly after `parseArgs` and before `switch (command)`. Every exported phone-state read and write runs the move lazily first, once per process, for a process that does not start in `main()`.
- Every consumer moved: `pair-qr.ts`, `ownership-cap.ts`, `lan-start.ts`, `lan-listener.ts`, `browser-entry.ts`, and `_deviceBinding` in `bridge.ts`. The stdio server now watches the phone file, not the browser pairing file.
- Tests: `phone-auth.test.ts` (25), `shared-file.test.ts` (14), one added test in `lan-autostart.test.ts`, and the helper `test/phone-state.ts` that every existing test now seeds and reads phone state through.
- Records: `docs/android-distribution.md`, `REQUIREMENTS.md`, `PROJECT.md`, `ROADMAP.md`, `deferred-items.md` (items 1 and 6 marked resolved), and `android/DEVICE-GAP.md`.

## Task Commits

1. **Task 1: the phone state file and the one-time move** - `19e360a` (feat)
2. **Task 2: seed and read phone state through one helper** - `4f99dd0` (test)
3. **Task 3: read and write phone state in the phone file only** - `e0682da` (feat)
4. **Task 4: records, the full run, and the two requirement decisions** - `fa92a2c` (docs)
5. **Comment correction in phone-auth.ts** - `40dfc32` (docs, comment only; see Deviations)

None of the five carries a Co-Authored-By trailer or a "Generated with" line (`git log --format=%B a7005d6..HEAD` searched for both: 0 lines each). Nothing was pushed. The only remote is `origin`, and no branch on a remote contains HEAD.

## The full verification run

Run in the plan's order at `fa92a2c`, and again at the final commit `40dfc32`. The numbers are the same both times. The table is for `40dfc32`.

| Check | Tests | Pass | Fail | Cancelled | Skipped | Notes |
|-------|-------|------|------|-----------|---------|-------|
| Vendored suite, `node --import tsx --test --test-reporter=tap vendor/fsb/mcp/test/*.test.ts` | 321 | 321 | 0 | 0 | 0 | 30 suites, 0 todo, runner exit 0 |
| Relay harness, `deploy/fsb-server/test/*.test.ts` | 34 | 34 | 0 | 0 | 0 | 9 suites, 0 todo, runner exit 0 |
| Gradle unit tests | not re-run | | | | | No file under `android/app` changed (`git diff --quiet 8e41ee0 -- android/app` exit 0; the only Android path this plan touched is `android/DEVICE-GAP.md`). The counts from plan 10-06 stand: 117 tests, 116 pass, 1 skipped by design (LanInteropTest) |
| `node --import tsx scripts/check-lan-interop.mjs` | | | | | | Exit 0, not skipped. It ran the one Kotlin client test class through Gradle on the JVM against the real listener on a private address and a port the system picked, in the temporary home |

The interop script printed: "ok the phone client answered a request sent over the Wi-Fi listener", "ok the pairing token was spent exactly once", "ok the phone client test ran and passed", and "Wi-Fi pairing interop check passed."

| Command | Exit |
|---------|------|
| `npm run build --prefix vendor/fsb/mcp` | 0 (verify-agent-provider-flags PASS, verify-native-host-boundary PASS on source and on compiled output) |
| `node scripts/check-repo-boundary.mjs` | 0 |
| `node scripts/check-repo-boundary.mjs --self-test` | 0 |
| `node android/check-forbidden.mjs` | 0 ("forbidden scan clean (9 needles)") |

Suite sizes along the way: 281 at the start, 306 after Task 2 (25 new in `phone-auth.test.ts`), 321 after Task 3 (14 in `shared-file.test.ts`, 1 in `lan-autostart.test.ts`). Between the source edits of Task 3 and its test edits the suite was 306 tests, 305 pass, 1 fail, and the one failure was the test the plan names as changing.

## Byte and diff gates

All against the read-only snapshot at `.context/one-server/upstream-fsb-1a9abc52/mcp/src`, at `40dfc32`.

| Gate | Result |
|------|--------|
| `cmp -s` `bridge-auth.ts` | exit 0 |
| `cmp -s` `native-host/bootstrap.ts` | exit 0 |
| `cmp -s` `tools/manual.ts` | exit 0 |
| `cmp -s` `tools/read-only.ts` | exit 0 |
| `cmp -s` `tools/annotations.ts` | exit 0 |
| `bridge.ts`, changed upstream lines | 14 (the limit is 14; it was 14 at 8e41ee0). 694 added lines |
| `runtime.ts`, diff lines | 4, all added, 0 removed |
| `index.ts` against 8e41ee0 | 5 added, 0 removed: the import, three comment lines, the call |
| `agent-bridge.ts` against the snapshot | 12 added, 0 removed, as after plan 10-04 |
| `hub-stock.test.ts`, `phone-surface.test.ts`, `phone/recording-tools.ts` since 8e41ee0 | unchanged (`git diff --quiet` exit 0) |
| `agent-bridge.ts`, `agent-providers`, `diagnostics.ts`, `install.ts`, `native-host/entry.ts`, `native-host/index.ts`, `native-host/daemon.ts`, `tools`, `phone/pair-tool.ts`, `phone/install-phone.ts`, `package.json`, `package-lock.json`, `deploy/fsb-server`, `android/app` since 8e41ee0 | unchanged (exit 0) |
| The name gate: every test and describe line at 8e41ee0 is still in its file verbatim | exit 0 |
| `grep -c bridge-auth` in `pair-qr.ts`, `ownership-cap.ts`, `lan-start.ts`, `lan-listener.ts` | 0 in each |
| Old names under `src` (`saveBridgeAuthState`, `rememberLocalDevice`, `rememberLocalToken`, `forgetLocalToken`, `localDevices`, `localTokens`, `localSession`, `pinSession`, `memoryTokens`) | no file |
| The two session-playback tool names the standing rules keep out of new text, in any line this plan added | 0 |
| skip, todo, or only markers added to tests | 0 |
| Files under `.context/one-server` changed since the plan started | 0 |

## Verify commands

Each task's verify command was run as the plan writes it.

- **Task 1:** exit 0 at `19e360a`. Run again at `40dfc32` it exits 1, on one part only: the gate that nothing else under `src` and `test` differs from 8e41ee0. That gate is about the moment of Task 1. It holds at the Task 1 commit (`git diff --quiet 8e41ee0 19e360a` over the same paths, exit 0) and stops holding by design when Tasks 2 and 3 land, with 23 files now in its view. Its other parts at `40dfc32`: `phone-auth.test.ts` 25 of 25, build exit 0, `hub-stock.test.ts` 6 of 6, `console.` and `process.stdout` in `phone-auth.ts` 0, `process.stderr` 1.
- **Task 2:** exit 0 at `4f99dd0`, and exit 0 again at `40dfc32`.
- **Task 3:** exit 0 at `e0682da`, and exit 0 again at `40dfc32`.
- **Task 4:** exit 0 at `fa92a2c`, and exit 0 again at `40dfc32`.

## Checks made by breaking the code

A scratch script outside the repository applied one change to a source file, ran the named test files, listed the failing tests, and restored the file byte for byte, comparing afterwards.

- **Task 1, `phone-auth.ts`:** 47 changes. The first run left 2 uncaught. Tests were added and the second run caught 47 of 47.
- **Task 3, nine files** (`index.ts`, `bridge.ts`, `bridge-auth.ts`, `native-host/bootstrap.ts`, `phone-auth.ts`, `pair-qr.ts`, `ownership-cap.ts`, `lan-listener.ts`, `lan-start.ts`): 22 changes. The first run caught 21. The one left was "a five-key shared file is rewritten": `shared-file.test.ts` alone did not see it, because the lazy move had already settled in that process. Both byte tests now make the start call first and assert it writes no line and changes nothing; the re-run caught it, and `phone-auth.test.ts` catches the same change with 4 failing tests. 22 of 22.
- What some of the changes fail: removing the start call fails the `index.ts` order test and the `pair --phone` test that runs the built CLI in a temporary home; a session kept in `readBridgeAuthState` fails 6 tests; a binding remembered in the bridge fails "the binding check before a send reads the phone file"; a `--no-lan` start that reads phone state fails the `--no-lan` test; a watch on the browser pairing file fails 6 tests in `lan-autostart.test.ts`, the new one among them.
- After the last run `cmp -s` of `bridge-auth.ts` and `native-host/bootstrap.ts` against the snapshot was exit 0, and the tree was clean at every commit.

## Requirement decisions

Both boxes are ticked. Every test named below passes in the vendored run at `40dfc32`, none is skipped, and none was weakened.

### OS-BASE

| Sentence | Decision | Evidence |
|----------|----------|----------|
| "vendor/fsb/mcp is upstream fsb-mcp-server 0.95.0 at commit 1a9abc52..., recorded in vendor/fsb/UPSTREAM.md, plus the phone work." | Holds | `package.json` version 0.95.0; `vendor/fsb/UPSTREAM.md` records the commit; unchanged by this plan |
| "Pins follow upstream: @modelcontextprotocol/sdk 1.32.2, ws 8.23.0, zod 3.25.76." | Holds | `package.json` and `package-lock.json` unchanged since 8e41ee0; the boundary check enforces the SDK pin and exits 0 |
| "Stock browser behaviour is unchanged." | Holds on the accepted evidence | `cmp -s` exit 0 for `bridge-auth.ts`, `native-host/bootstrap.ts`, `tools/manual.ts`, `tools/read-only.ts`, `tools/annotations.ts`; `hub-stock.test.ts` unchanged since 8e41ee0 and 6 of 6; the five shared-file tests the rule names ('with no browser pairing file, pairing a phone creates none', 'with a browser pairing file in place, pairing a phone leaves it byte for byte as it was', 'a session another process stores later is the one the running hub sees, and phone pairing leaves it in the file', 'a serve start on a browser pairing file that holds phone keys keeps the session and the bindings', 'in index.ts the migration is called before the command dispatch and before anything reads the browser pairing file'); the whole suite at fail 0, cancelled 0, skipped 0 |

What a browser-only user still sees that upstream does not have is listed in the note under the requirement, as additions by design: `pair_phone` and the phone prompt in the lists, optional ref arguments on the two vault tools, one sentence in the `list_browsers` description, in stdio mode a one-second stat poll of `phone-auth.json` unless `--no-lan` is given, one read of `bridge-auth.json` at the start of every command, and one rewrite of that file to its five keys with unchanged values when it holds phone keys from an earlier build. Not run: a real stock FSB server, a browser, or a browser extension.

### OS-RELAY

| Sentence | Decision | Evidence |
|----------|----------|----------|
| "A second server process lists and reaches the phone through the hub." | Holds | `phone-list-browsers.test.ts` 'a second server on this computer lists the phone through the hub and reaches it' |
| "A phone attached to this process is still reachable when a stock FSB server owns port 7225." | Holds on the accepted evidence, with a stated reach | Both tests in `phone-held-tools.test.ts` and `phone-relay.test.ts` 'a relay with a phone of its own lists it beside the hub's browser and sends to each on its own socket' (a server of this build that does not own the hub port, behind this build's hub and behind a stand-in hub); the two shared-file byte tests, so the file a stock server validates keeps its exact shape and bytes; 'a held phone outlives the writes a stock server makes to the browser pairing file', in which upstream's own byte-equal functions rotate, reset, and bind the session while a phone is held |

The note under the requirement carries the reach word for word: "The tick covers a phone on this process's Wi-Fi listener. A phone on the cable cannot attach while a stock server owns port 7225, because a stock hub refuses its socket. No real stock FSB server was run." A stock hub is represented by a stand-in hub and by upstream's own state functions. The run with a real stock server owning port 7225 under the same home directory, with a browser extension paired to it, is logged as a by-hand step in `android/DEVICE-GAP.md`.

## Where upstream's text refuses a device origin

This build's own refusal lines in `bridge-auth.ts` went when the file became upstream's bytes. None was kept or re-added elsewhere. A device origin still cannot become the extension origin, because upstream's text refuses it in four places:

- `bridge-auth.ts`, `bindAllowedExtensionOrigin`: the origin must pass `isExactExtensionOrigin`, a `chrome-extension://` pattern.
- `bridge-auth.ts`, `isBridgeAuthState`: a stored file whose `allowedExtensionOrigin` is neither null nor a match for that pattern does not validate, so it reads as no session.
- `native-host/bootstrap.ts`: its own stricter extension-origin pattern is applied to the stored origin and to the caller's origin.
- `bridge.ts`, `_parseBrowserOrigin`: an Origin header whose scheme is not `chrome-extension:` or `safari-web-extension:` is refused.

Beside those, the branch this build added to `_classifyUpgrade` in plan 10-02 returns a device socket with `browserOrigin: null` and `extAuthorized: false` before the browser parser is asked. `shared-file.test.ts` 'a device origin cannot become the extension origin' exercises each, a phone that offers the extension subprotocol and the session's code included.

## Why memoryTokens was removed

`memoryTokens` in `pair-qr.ts` held the last list of codes this process wrote, and `loadTokens` fell back to it when the file held none. Its one purpose was to keep a code this process issued redeemable after a stock server rewrote the shared file without the list. Nothing but this build writes `phone-auth.json`, so that case is gone and the fallback had nothing left to cover. It was removed, not moved (D-47). `loadTokens` is `readPairingTokens()`, and a write of the code list is one `updatePhoneAuthState` that keeps every other field. A code whose file is lost is then gone, which the existing test 'a code is cancelled when the pairing file is lost, and the file is not made again' states; only its comment changed. The session the old code kept for its write-back went with it.

## Start paths on a shared file that still holds phone keys

With `bridge-auth.ts` upstream's text, `readBridgeAuthState` returns null for a shared file that holds phone keys, as it does for any file that is not exactly the five keys. What each start path would do on that null read, from the code:

| Start path | On a null read |
|------------|----------------|
| `serve` and `http` | `prepareBridgeAuth` reads and then calls `rotateBridgeSessionSecret`: a new five-key session with a null origin is written. This is the one start path that writes. Without the start call it would replace the browser session and drop the phone keys |
| `stdio`, with or without `--no-lan` | Writes nothing. The hub accepts the extension without authority until the file validates |
| `pair` and `pair --reset` | Prints "No current bridge session", exit code 1, before it reaches the reset. Writes nothing |
| `status` and `doctor` | Read only |
| `wait-for-extension` | Times out with the extension unauthorized. Writes nothing |
| `setup`, `help`, `install`, `uninstall`, `install --native-host --ensure --quiet` | None reads the shared file |
| The browser helper (`build/native-host/index.js`) | Does not start in `main()`. It only reads, and answers `bridge_session_unavailable` for a file it does not accept. Its import graph is closed, so it is given no migration call |

The start call sits in `main()` of `index.ts` at line 719, the statement directly after `const { command, flags } = parseArgs(process.argv.slice(2));` and before `switch (command)`. Every command above except the browser helper starts there, so each reads a five-key file. `shared-file.test.ts` asserts that position as source text, and shows the serve case with its control: the two `prepareBridgeAuth` calls alone replace the session; with the start call first, the session is the one the file held and the device, the code, and the cap are in the phone file.

One correction to the plan's wording: its sentence that every file named in this list except `index.ts` is byte-equal to the snapshot is loose. `bridge.ts` and `pair-qr.ts` are named there and are not byte-equal. The `cmp` gates above are the rule.

## The one existing assertion whose expected value changed

`phone-list-browsers.test.ts`, 'listing the browsers leaves the process free to see an extension pairing replaced later', its control half. Before: a child process that read the browser pairing state first (mode `pin-first`) kept that first session, so the test asserted it did not see the new secret and its origin was null. Now: `bridge-auth.ts` is upstream's and keeps nothing, so the same child (mode `read-first`) sees what the file holds. The test asserts `seesTheNewSecret` is true and the origin is the new one. The test's name and its first half are unchanged. No other expectation in an existing test changed; the rest of the edits to existing tests are how they seed and read phone state.

## Files Created/Modified

Created:
- `vendor/fsb/mcp/src/phone/phone-auth.ts` - the phone state module and the one-time move
- `vendor/fsb/mcp/test/phone-auth.test.ts` - 25 tests of the file, its modes, its refusals, and each migration case
- `vendor/fsb/mcp/test/phone-state.ts` - the test helper: seed, read, and the shared-file snapshot
- `vendor/fsb/mcp/test/shared-file.test.ts` - 14 tests of the browser pairing file beside a phone

Modified, source:
- `vendor/fsb/mcp/src/bridge-auth.ts`, `vendor/fsb/mcp/src/native-host/bootstrap.ts` - copied back from the snapshot
- `vendor/fsb/mcp/src/index.ts` - the import and the start call
- `vendor/fsb/mcp/src/bridge.ts` - `_deviceBinding` returns `findDevice(deviceId)`; the import from `bridge-auth.js` is upstream's text
- `vendor/fsb/mcp/src/lan-listener.ts`, `vendor/fsb/mcp/src/phone/pair-qr.ts`, `vendor/fsb/mcp/src/phone/ownership-cap.ts`, `vendor/fsb/mcp/src/phone/lan-start.ts`, `vendor/fsb/mcp/src/phone/browser-entry.ts` - phone state from `phone-auth.ts`

Modified, tests and scripts:
- `vendor/fsb/mcp/test/phone-list-browsers.test.ts`, `lan-autostart.test.ts`, `pair-phone.test.ts`, `device-socket.test.ts`, `install-phone.test.ts`, `lan-listener.test.ts`, `pair-qr.test.ts`, `phone-browser.test.ts`, `phone-held-tools.test.ts`, `phone-relay.test.ts`, `phone-slot.test.ts`, `queue-ownership.test.ts` - seed and read through the helper
- `scripts/check-lan-interop.mjs` - reads stored devices and codes through the helper (3 lines)

Modified, records:
- `docs/android-distribution.md`, `android/DEVICE-GAP.md`, `.planning/REQUIREMENTS.md`, `.planning/PROJECT.md`, `.planning/ROADMAP.md`, `.planning/phases/10-one-server/deferred-items.md`

## Decisions Made

- Phone state has one home, `~/.fsb/phone-auth.json`, and one module that touches it.
- The shared file is written by this build in exactly one case: the one-time rewrite to its five keys, with unchanged values, of a file that held phone keys.
- The move is at the top of `main()` for every command, help and setup included, and lazy as a second line for a process that does not start there.
- Both requirements are ticked on evidence that needs no stock server, with the reach stated and the by-hand run logged.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug in a new test] The session test attached a second extension beside the first**
- **Found during:** Task 3
- **Issue:** As first written, the test for a session stored by another process attached a second extension while the first was attached. Upstream refuses that (`another_extension_attached`), so the socket never answered.
- **Fix:** In the test only. The first extension attaches authorized and leaves; after the other process's write the same extension returns with the old code and is accepted without authority; the other extension with the new code is authorized and bound. The test's name and what it shows are the plan's.
- **Files modified:** `vendor/fsb/mcp/test/shared-file.test.ts`
- **Commit:** `e0682da`

**2. [Rule 1 - Bug in a new test] A source-text count matched a prefix**
- **Found during:** Task 3
- **Issue:** `bridge-auth.js` is a prefix of `bridge-auth.json`, which `phone-auth.ts` names in a string, so the count of importing files was 2 where 1 was meant.
- **Fix:** The match includes the closing quote of the import.
- **Files modified:** `vendor/fsb/mcp/test/shared-file.test.ts`
- **Commit:** `e0682da`

**3. [Rule 2 - Missing guard] Three tests beyond the 22 the plan lists for the phone file**
- **Found during:** Task 1
- **Issue:** A run that broke the source left 2 of 47 changes uncaught, and the must-exist form of the shared-file rewrite could not be reached through the seam the plan gives.
- **Fix:** Three tests were added: 'a write that fails leaves the old file as it was and no temporary file behind', 'a move that gave way to another writer is tried again at the next phone-state read, and a settled one is not', and 'the rewrite of the shared file cannot make a file that has gone'. `phone-auth.test.ts` has 25 tests, so the suite is 306 after Task 2 and 321 at the end.
- **Files modified:** `vendor/fsb/mcp/test/phone-auth.test.ts`
- **Commit:** `19e360a`

**4. [Rule 2 - Missing guard] Both byte tests make the start call first**
- **Found during:** Task 3
- **Issue:** A change that rewrote a five-key shared file was not seen by `shared-file.test.ts`, because the lazy move had settled earlier in the process.
- **Fix:** Both byte tests call `migratePhoneStateAtStart()` first and assert no stderr line and no change.
- **Files modified:** `vendor/fsb/mcp/test/shared-file.test.ts`
- **Commit:** `e0682da`

**5. [Rule 3 - Blocking] Type errors in a test helper**
- **Found during:** Task 3
- **Issue:** Counting looks at the phone file replaces `lstatSync` on the fs default export, which the types mark read-only.
- **Fix:** A mutable cast in the test. The type check over the five changed test files then emitted nothing.
- **Files modified:** `vendor/fsb/mcp/test/shared-file.test.ts`
- **Commit:** `e0682da`

### Other departures

In `phone-auth.ts`:
- The temporary file's name is built from the target's base name, because one private writer serves both the phone file and, in its must-exist form, the shared file.
- The check before a read or a write is an `lstat`, so a dangling symlink is refused as a symlink.
- A shared file whose JSON parses to something that is not an object is `shared-file-invalid`.
- The stderr line reads "1 phones" for one phone. The plan gives the line as literal text with two counts, and no singular form was added.

In the test helper and the tests:
- In Task 2 the helper's `rewriteDevices` threw when no state was stored; with Task 3's body it does not.
- `sharedFileSnapshot()` returns a fourth field, `ino`, beside the three the plan lists, so a replace by rename with the same bytes is also seen.
- The `--no-lan` test has a control half and counts the looks at the phone file. The test of the helper's reader has a positive control.
- The held-phone test uses a stand-in hub, a socket server that welcomes one relay and knows nothing of phones.
- The serve-start test does not start a server. It asserts the text of the two `prepareBridgeAuth` lines in `index.ts` and makes those two calls.
- Child processes are given `HOME` and `USERPROFILE` as well as `FSB_TEST_PAIRING_DIRECTORY` and the preload.
- The added test in `lan-autostart.test.ts` also asserts the phone file is untouched.

In the source comments and the records:
- Comments in `lan-start.ts` and `browser-entry.ts` say "phone pairing file" where they said the pairing file.
- A fifth commit, `40dfc32`, changes one comment in `phone-auth.ts` so that it says a serve or http start writes a new session and a stdio start writes nothing. It is comment only; the build, the suite, and the gates were run again after it.
- The plan checker's four corrections: the helper's-copy limit is written as "install leaves an intact helper at the same version as it is" (confirmed against `planEnsure` in `src/native-host-install/index.ts`, which rebuilds the copy at the same version only for a launcher integrity failure or a missing pinned Node); the stock-server limit says serve and http rotate and stdio writes nothing; the loose byte-equal sentence is noted above; and the unwritable-phone-file edge is a fourth known-limit item where the plan asks for three.
- Records corrected so they stay true: the outcome cell of the 0.95.0 row in `PROJECT.md`, one sentence in `ROADMAP.md` that said the plan was not executed, the two traceability rows and the footer in `REQUIREMENTS.md`, one sentence in `android/DEVICE-GAP.md` that the interop script was run again, and "the phone pairing file" in the `--no-lan` option of the docs.

No acceptance criterion or verify command was skipped. The one verify command that does not exit 0 at the end is Task 1's, for the reason given under Verify commands.

## Known limits and open items

- **No real stock FSB server was run.** Stock `fsb-mcp-server` processes from a global install were running on this machine throughout; they were not stopped, not contacted, and their ports were not used. Tests use port 0.
- **A phone on the cable cannot attach while a stock server owns port 7225.** A stock hub refuses its socket. The OS-RELAY tick covers a phone on this process's Wi-Fi listener.
- **A stock server that starts while the shared file still holds phone keys.** This can only be before this build has run once after this change. A stock `serve` or `http` start does not accept the file and writes a new session with a null origin and no phone keys: the browser pairing is replaced and the phones must be paired again. A stock `stdio` start writes nothing. That is upstream's behaviour for a file it does not accept, and it was so before this plan.
- **A server process from a build of this repository before this change** still keeps phone state in the shared file. This build moves what it finds at its next start. Until that old process is stopped, a pairing code this build issues is unknown to it, so a cable pairing through a hub of the old build is refused.
- **The browser helper's own installed copy.** The helper starts `serve` from its own copy of the package. Install leaves an intact helper at the same version as it is, and this build carries upstream's version number, so a helper set up by a stock install or an earlier build keeps its copy, and the two items above apply to it. The helper itself only reads the shared file.
- **A phone file that cannot be written at start,** for example a directory or a symlink at `~/.fsb/phone-auth.json`. The move stops with the shared file untouched. A `serve` or `http` start then writes a new session as upstream does: the browser pairing is replaced and the phones must be paired again. `stdio`, `pair`, `status`, and `doctor` write nothing to that file. This edge is not in the plan's threat register; see Threat Flags.
- **Two processes writing a state file at the same instant** (T-10-52, accepted). Both files are replaced by rename, so a reader never sees a partial file. A lost update is possible in a window of well under a millisecond, as it was for the shared file before this plan. A lost code shows as a failed pairing and a new code fixes it.
- **A phone file that is present and not the strict shape** (T-10-54, accepted) reads as nothing stored and the next write replaces it.
- **Nothing in Phase 10 has been run on a phone, from a real MCP client, or beside a real stock FSB server.** The by-hand steps are in `android/DEVICE-GAP.md`.

## Known Stubs

None. The new and changed files were searched for TODO, FIXME, and placeholder text, and for hardcoded empty values that reach output; nothing was found.

## Issues Encountered

- The plan file was cut short on the first read and was read again in full.
- A loose search for the upstream repository's name among the remotes matched this project's own origin. A strict pattern shows no remote that names the upstream repository.
- Two test files were missing an import of the new helper after the first pass of Task 2, and were fixed before the Task 2 run.

## User Setup Required

None.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: availability at start | `vendor/fsb/mcp/src/phone/phone-auth.ts` | When the phone file cannot be written at start, the move stops and leaves the shared file wide. A `serve` or `http` start then rotates the session as upstream does. Placing a directory or a symlink at that path needs the owner's account. Not in the plan's threat register; recorded in Known limits in the docs and here |

No new network endpoint, auth path, or tool was added. The new file at a trust boundary, `~/.fsb/phone-auth.json`, is in the plan's register (T-10-44).

## What was not run

No real stock FSB server, no phone, no emulator, and no MCP client was run. The Android app was not installed or launched and `adb` was not run against a device. The MCP server was not started in stdio, serve, or http mode outside the tests. The built CLI was run only by tests, in a temporary home. Nothing was read from or written to the real `~/.fsb`. Nothing was pushed, no pull request was opened, and no remote was added.

## State files

- `STATE.md`: the plan metric, seven decisions, and the session line were recorded through the state handlers. The two concerns about the shared file and the kept session now say plan 10-07 resolved them, and the concern about the two open requirements says they are ticked and with what reach.
- `ROADMAP.md`: plan progress is 7/7, and the 10-07 plan line is ticked.
- The handlers also marked the phase itself complete, because all seven plans have summaries: `state.update-progress` raised `completed_phases` from 8 to 9 and the percent from 80 to 90 and wrote "Phase complete" as the status, and `roadmap.update-plan-progress` ticked the Phase 10 line with a completion date and set its row in the first table to Complete. Each was set back by hand: `completed_phases` is 8, the percent is 80, the Phase 10 line is unticked with no date, and both table rows read 7/7 and In Progress. The orchestrator marks the phase after the code review and the verification.
- `state.advance-plan` reported the last plan and advanced nothing; the position line was set to plan 7 of 7 by hand.
- `requirements.mark-complete` reported OS-BASE and OS-RELAY as already complete; Task 4 had ticked them with their notes.

## Next Phase Readiness

- All seven plans of Phase 10 are executed. The phase is not marked complete: the code review and the phase verification come next.
- Inputs for the review: `phone-auth.ts` and its move, the start call in `index.ts`, the consumers in `pair-qr.ts`, `ownership-cap.ts`, `lan-start.ts`, `lan-listener.ts`, and `bridge.ts`, and the known limits above.
- The by-hand run with a real stock server and a paired browser extension is still open in `android/DEVICE-GAP.md`.

## Self-Check: PASSED

- Created files exist: `vendor/fsb/mcp/src/phone/phone-auth.ts`, `vendor/fsb/mcp/test/phone-auth.test.ts`, `vendor/fsb/mcp/test/phone-state.ts`, `vendor/fsb/mcp/test/shared-file.test.ts`, and this summary.
- Commits exist in `git log`: `19e360a`, `4f99dd0`, `e0682da`, `fa92a2c`, `40dfc32`.
- Every file listed as modified differs between `a7005d6` and `40dfc32`.
- This summary holds no non-ASCII byte, no secret, no pairing code, and no whole device id.
