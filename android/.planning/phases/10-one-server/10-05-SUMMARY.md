---
phase: 10-one-server
plan: 05
subsystem: infra
tags: [fsb-mcp-server, android, list-browsers, pair-phone, qr, wifi-listener, mcp-tools, node-test]
one_liner: A paired phone is listed by list_browsers with what it says about itself, an agent can pair one from chat with pair_phone, the Wi-Fi listener opens with no flag when this machine has a phone, and --phone on the server is one stderr line. runtime.ts differs from upstream by four added lines. The whole vendored suite is green.

requires:
  - phase: 10-one-server
    provides: plan 10-04, every tool call to a phone shaped or refused, the phone prompt, and a vendored suite with no failing test
  - phase: 10-one-server
    provides: plans 10-02 and 10-03, a phone as a roster entry of kind android with its device id and link, reachable by key in every bridge mode
  - phase: 08-wi-fi-pairing
    provides: the Wi-Fi listener, its identity file, pickLanAddress, and the Wi-Fi pairing code
provides:
  - phoneBrowserEntry, otherPhoneDevices, and phoneOnlyRosterHint in phone/browser-entry.ts, and the phone's entry and otherDevices in list_browsers
  - readPhonePairings in bridge-auth.ts, a read of the pairing file that keeps no session and returns no credential
  - startPhoneLanWhenNeeded, phoneLanFor, phoneFlagNotice, and waitForListener in phone/lan-start.ts
  - a stdio server that opens the Wi-Fi listener by rule, ignores --phone with one stderr line, and help text that says so
  - voidPairingToken, onPairingTokenConsumed, and pairingQrText in phone/pair-qr.ts, and an exported defaultAdb
  - the pair_phone tool in phone/pair-tool.ts, registered in runtime.ts before upstream's annotation wrapper
  - test/phone-list-browsers.test.ts (18 tests), test/lan-autostart.test.ts (19 tests), test/pair-phone.test.ts (35 tests)
  - .planning/phases/10-one-server/deferred-items.md
affects: [10-06]

tech-stack:
  added: []
  patterns:
    - "A phone's list entry is built from a fixed set of keys; five fields are copied from the phone's diagnostics reply after a type check, a length cap, and control characters removed, and anything else is null"
    - "Code that only needs to know which phones are paired reads the pairing file through readPhonePairings, which keeps nothing for the process and hands out no credential"
    - "The listener rule is one helper: open for a pairing that has not run out or a Wi-Fi code that is still good, otherwise watch the pairing file with a stat poll that does not keep the process alive"
    - "A tool that upstream's annotation table has no entry for registers before the wrapper is installed and then updates its own handle, so tools/annotations.ts stays upstream's text"
    - "A chat-issued code is one live record in the process: token, image path, timer. Every call retires it first, and calls take turns"
    - "Each guard is shown by breaking it for one run and reading which tests fail"

key-files:
  created:
    - vendor/fsb/mcp/src/phone/browser-entry.ts
    - vendor/fsb/mcp/src/phone/pair-tool.ts
    - vendor/fsb/mcp/test/phone-list-browsers.test.ts
    - vendor/fsb/mcp/test/lan-autostart.test.ts
    - vendor/fsb/mcp/test/pair-phone.test.ts
    - .planning/phases/10-one-server/deferred-items.md
  modified:
    - vendor/fsb/mcp/src/tools/browsers.ts
    - vendor/fsb/mcp/src/bridge-auth.ts
    - vendor/fsb/mcp/src/phone/lan-start.ts
    - vendor/fsb/mcp/src/index.ts
    - vendor/fsb/mcp/src/phone/install-phone.ts
    - vendor/fsb/mcp/src/phone/pair-qr.ts
    - vendor/fsb/mcp/src/runtime.ts
    - vendor/fsb/mcp/test/install-phone.test.ts

key-decisions:
  - "list_browsers and the listener rule read the pairing file through readPhonePairings, which keeps no session and returns no credential, because readBridgeAuthState makes a process keep the first session it reads"
  - "The phone-only hint is given only when the session is in no browser; a session tied to a browser that is away keeps upstream's sentence"
  - "The pairing file is watched with fs.watchFile at one second with persistent false, plus one recheck that does not hold the process, and the watch ends when the listener starts"
  - "pair_phone learns its code was used through onPairingTokenConsumed in the same process; a timer one second after the code runs out removes the image when the code was used through another process"
  - "pair_phone is registered before annotateTools and updates its own handle after registering, so tools/annotations.ts stays upstream's text and no stderr line is written"
  - "pair_phone calls take turns and adb is given 15 seconds, so two calls cannot both leave a code live and an adb that hangs cannot hold later calls"
  - "OS-LIST, OS-PAIR, OS-LAN-START, and OS-NOFLAG are marked complete; OS-DIFF stays unchecked for plan 10-06 and OS-RELAY stays unchecked because its second sentence is shown at the bridge level only"

patterns-established:
  - "A test that needs a process which has read nothing yet runs a short script in a child process with a home of its own"
  - "A mutation run uses --test-force-exit and a time limit, because a broken guard can leave a listener open or a call waiting"

requirements-completed: [OS-LIST, OS-PAIR, OS-LAN-START, OS-NOFLAG]

duration: 65min
completed: 2026-12-12
---

# Phase 10 Plan 05: The phone in list_browsers, pair_phone from chat, and the listener with no flag Summary

**A paired phone is listed by `list_browsers` with what it says about itself, an agent can pair one from chat with `pair_phone`, the Wi-Fi listener opens with no flag when this machine has a phone, and `--phone` on the server is one stderr line. `runtime.ts` differs from upstream by four added lines. The whole vendored suite is green: 279 tests, 279 pass, 0 fail, 0 cancelled, 0 skipped.**

## Performance

- **Duration:** about 65 minutes
- **Started:** 2026-12-12T00:34:52Z
- **Completed:** 2026-12-12T01:40:00Z, to the nearest minute
- **Tasks:** 3 of 3. Five commits: one per task, one fix inside Task 1, and one test added after Task 3
- **Files changed:** 13 under `vendor/fsb/mcp` (3,359 insertions, 23 deletions). 2,505 of the lines are the three new test files.

## Accomplishments

- `list_browsers` lists a connected phone with its key, kind `android`, device name, app version, foreground app, window count, link, binding expiry, connection time, and a usage note. A paired phone that is away is in `otherDevices` with a reason. No secret, pairing code, or full device id is in the result.
- A machine with no phone gets the result upstream returns, key for key. The browser's entry in a hub with a phone deep-equals the same entry before the phone attached.
- The stdio server opens the Wi-Fi listener by itself when the pairing file holds a phone pairing that has not run out, or when a Wi-Fi code is written later by this process or another. A machine with no phone opens nothing and makes no identity file. `--no-lan` keeps it closed and watches nothing.
- `--phone` on the server is accepted and ignored with one line on stderr. `pair --phone` and `install --phone` keep their flags, output, and exit codes. The help text says so.
- `pair_phone` returns the pairing code as a PNG image block, a JSON block with exactly `expiresAt`, `mode`, `address`, and `path`, and a half-height text code. It works with no browser and no phone attached.
- A second server on the same computer lists the phone through the hub exactly as the hub does, and a tool call from it reaches the phone.

## Task Commits

| Task | Commit | Message |
|------|--------|---------|
| 1 | `6bd1331` | feat(10-05): list a paired phone in list_browsers |
| 1 | `c6b58c2` | fix(10-05): read phone pairings for list_browsers without adopting the session |
| 2 | `d02642a` | feat(10-05): open the Wi-Fi listener with no flag and ignore --phone on the server |
| 3 | `bee8316` | feat(10-05): pair a phone from chat with the pair_phone tool |
| after 3 | `5f04f51` | test(10-05): show a second server listing and reaching the phone through the hub |

No commit carries a Co-Authored-By trailer. Nothing was pushed.

## Where the Wi-Fi listener starts

It starts in the stdio server process only.

`startPhoneLanWhenNeeded` has one call site, in `runStdioServer` in `index.ts`, after the transport is connected. That is the only place the listener is opened at startup and the only place the pairing file is watched. The controller is closed in that function's shutdown.

The HTTP mode (`serve`) does not open the listener at startup and does not watch the file. One thing can open it there: a `pair_phone` call for Wi-Fi made through that process. `phoneLanFor(bridge)` finds no controller registered for the bridge and makes one with default options, as the plan's interface states. Nothing closes that controller when the HTTP server stops. The listener's socket is released when the process ends.

The CLI commands `pair --phone` and `install --phone` never open the listener. They write a Wi-Fi code to the pairing file, and a running stdio server sees it within about a second and opens the listener. Both commands now wait up to three seconds for port 7227 to answer before they print that nothing is listening.

The rule, in `phoneCouldDial`: open when any stored phone pairing has no expiry or an expiry later than now, or when any stored pairing code has a dial that starts with `wss://` and has not run out. A cable code opens nothing.

## How pair_phone learns its code was used

Two ways, and the second is the backstop for the first.

1. **In this process, at once.** `consumePairingToken` in `pair-qr.ts` calls the listeners of `onPairingTokenConsumed` after it takes a code out of the stored list, whether the code paired a phone or was tried after it ran out. `pair-tool.ts` adds one listener the first time it is called. When the code it is holding is reported, it cancels the timer and deletes the image. A test pairs a fake phone through a real hub in the same process with the code `pair_phone` issued, and the image is gone when `device:paired` arrives.
2. **In another process, within 61 seconds.** A code used through another server on the same computer (a hub this process is a relay of, or a listener another process holds) is not reported here. A timer set for one second after the code runs out deletes the image and clears the live record. The timer does not keep the process alive.

The image is also deleted by the next `pair_phone` call, by a process exit listener, and by a sweep at the start of every call of any `pair-*.png` in the directory older than two minutes, which covers a process that was killed.

## The call order that gives pair_phone its own annotations

**In `createRuntime`:** the bridge, the queue, and the server are made, then `registerPairPhoneTool(server, bridge)` is called on the line straight after `const server = createServer();`, then upstream's `annotateTools(server)`, then upstream's registrations. At the moment `pair_phone` is registered the server still has the SDK's own registration methods, so upstream's wrapper never sees it.

**Inside `registerPairPhoneTool`:** the tool is registered with `server.tool`, the method `tools/browsers.ts` uses, with the title `Pair phone` and the four hints false. The handle the registration returns is kept, and `handle.update` is then called with the same title and hints. The update runs after the registration has returned, so it also runs after the wrapper when a wrapper is installed.

**The stderr line does not appear.** With stderr collected during `createRuntime`, no line contains `pair_phone: no annotation entry`. The test that shows this also registers the tool on a bare server after `annotateTools`, where the wrapper does write its line once and does apply its destructive defaults, and the client is still shown the tool's own four hints. So the collection is known to catch the line, and the update is known to win.

What a client is shown by `tools/list` on a runtime made by `createRuntime`:

| Tool | title | readOnlyHint | destructiveHint | idempotentHint | openWorldHint |
|------|-------|--------------|-----------------|----------------|---------------|
| `pair_phone` | Pair phone | false | false | false | false |
| `list_browsers` | List Browsers | true | false | true | false |
| `click` | Click Element | false | true | false | true |

The last two rows are upstream's table, unchanged. `tools/annotations.ts` is byte-equal to the snapshot.

## runtime.ts against upstream

The whole diff of `vendor/fsb/mcp/src/runtime.ts` against `.context/one-server/upstream-fsb-1a9abc52/mcp/src/runtime.ts`:

```
18a19,20
> import { registerPairPhoneTool } from './phone/pair-tool.js';
> import { registerPhonePrompts } from './phone/phone-prompts.js';
38a41
>   registerPairPhoneTool(server, bridge);
59a63
>   registerPhonePrompts(server);
```

Four added lines, no removed line, no changed line. The two `registerPhonePrompts` lines are from plan 10-04. `registerPairPhoneTool` is on line 41 and `annotateTools(server)` on line 42.

`tools/manual.ts`, `tools/read-only.ts`, and `tools/annotations.ts` are byte-equal to the snapshot (`cmp -s` exits 0 for each). `tools/browsers.ts` differs by 21 lines against a limit of 40.

## The phone in list_browsers

A connected phone's entry has exactly these keys: `browser`, `kind`, `deviceName`, `appVersion`, `foregroundApp`, `windows`, `link`, `bindingExpiresAt`, `connectedAt`, `current`, `default`, `usage`.

- The phone is asked once, with `mcp:get-diagnostics`, under the limit upstream uses for a browser's details. The reply is used only when `success` is true and `kind` is `android`.
- Five fields are copied and nothing else: model (at most 64 characters), app version (32), foreground package (255, and it must look like an Android package name), foreground label (80), and window count (an integer from 0 to 64). Control characters and direction marks are removed. A field that fails is null. A reply with an extra key such as `screenText` leaves nothing of it in the result.
- A phone that answers `not-ready`, or never answers, is still listed, with those fields null.
- `default` is always false for a phone. `current` is true when the session is on it.
- `otherDevices` is added only when a paired phone is away. Each item is `browser`, `kind`, `reason` (`not_connected` or `binding_expired`), and `bindingExpiresAt`.
- With only a phone attached and the session in no browser, the hint says so and names `browser: "android"`.

Until plan 10-06 lands the app's answer to `mcp:get-diagnostics`, a real phone is listed with the five detail fields null. The tests use a fake phone for both answers.

## pair_phone

- **Mode.** The one asked for; otherwise Wi-Fi when this computer has an address on the local network, and the cable when it has none.
- **Wi-Fi.** The listener is asked for through the bridge's controller, the first attempt to listen is waited for, and port 7227 must answer within two seconds. A listener another FSB process on this computer holds counts. Then the code is issued with the dial `wss://<address>:7227` and the listener's fingerprint.
- **Cable.** `adb reverse tcp:7225 tcp:7225` is run through `defaultAdb`, with three fixed strings and no shell, and then the code is issued with the dial `ws://127.0.0.1:7225`.
- **The image.** `~/.fsb/pairing/pair-<16 random hex>.png`, directory 0700, file 0600, created with the exclusive flag. The name says nothing about the code.
- **The result.** An image block (`image/png`), a JSON text block with `expiresAt`, `mode`, `address`, and `path`, and the half-height text code. The image and the text encode the same string `pair --phone` encodes.
- **Refusals, each an error result with no code issued:** Wi-Fi asked for with no local address; the listener turned off with `--no-lan` (the text names `--no-lan` and offers mode `usb`); nothing answering on port 7227; the identity file unreadable; adb failing (adb's message on one line, cut to 200 characters) or not answering within 15 seconds; the image directory being a file or a link.
- `pair-tool.ts` reads no device record. It reaches the pairing file only through `pair-qr.ts`.

## The whole vendored run

`node --import tsx --test --test-reporter=tap vendor/fsb/mcp/test/*.test.ts`, on the final tree:

| | |
|---|---|
| tests | 279 |
| suites | 27 |
| pass | 279 |
| fail | 0 |
| cancelled | 0 |
| skipped | 0 |
| todo | 0 |

The run ends by itself, with no forced exit. The count at each step: 207 at the start, 223 after Task 1, 243 after Task 2, 278 after Task 3, 279 after the relay test.

`vendor/fsb/mcp/test/hub-stock.test.ts` is unchanged (sha1 `08e2b8c4272bfd594e204f1d6b8e54e11bd86a9a`, the same before and after) and passed after every task: 6 tests, 6 pass.

## Tests written

| File | Tests | What it shows |
|------|-------|---------------|
| `test/phone-list-browsers.test.ts` | 18 | The plan's 12 invariants for the list, and: answers that are not a phone's, each field's check, nothing connected, the choice hint, that listing does not make the process keep a session (a child process, with a control that does keep one), and a second server listing and reaching the phone through the hub |
| `test/lan-autostart.test.ts` | 19 | The plan's 10 invariants for the listener rule, and: a machine with no `~/.fsb` at all, a pairing written later, that `--no-lan` sets no watch and a started listener removes its watch, `waitForListener`, and that the watch does not keep a process alive (a child process) |
| `test/pair-phone.test.ts` | 35 | The plan's 19 invariants for `pair_phone`, and: two calls at once, mode `usb` with Wi-Fi available, an adb that never answers, nothing answering on the port, a real listener opened by the call, a fake phone pairing through a real hub, the sweep, the image directory being a file or a link, the timer the tool sets by itself, a child process that ends with its image gone, and seven tests of the three `pair-qr.ts` additions |

`test/install-phone.test.ts` had one assertion changed to the reworded sentence.

No test starts the stdio or HTTP server. No test runs the real adb: every `pairPhone` call in the tests is given a stand-in. No test opens or asks about the real port 7227: the listener is on a system-picked port on loopback, or a stand-in, and a test that does not expect the listener is given a controller that throws if it is asked for. Every test uses the redirected home.

### Checks made by breaking the code

Each guard was broken for one run and the failing tests were read.

- **Task 1:** 9 changes to `browser-entry.ts` and `tools/browsers.ts`. Each failed the tests expected.
- **Task 2:** 12 changes to `lan-start.ts` and `index.ts`. The first set of tests did not catch `--no-lan` still setting a watch. A test that logs the watch calls was added, and it catches that and a watch left in place after the listener starts.
- **Task 3:** 41 changes to `pair-tool.ts`, `pair-qr.ts`, and `runtime.ts`. 40 failed one or more tests. The 41st, removing the time limit on adb, makes the run hang on the test for it, which then stops under that test's own 10 second limit and the harness's limit.

Among the Task 3 changes: no update after the registration, the registration moved after the wrapper, file mode 0644, directory mode 0755, the previous code not cancelled, the previous image not removed, no listener on consumption, a timer that does nothing, a timer that holds the process, no exit cleanup, the code in the JSON block, calls not taking turns, the probe ignored, the adb failure ignored, and the Wi-Fi code without its fingerprint.

## Verify commands and acceptance criteria

All were run again on the final tree. Results are what was printed.

### Task 1

| Check | Result |
|-------|--------|
| Verify command (two test files, build, `browsers.ts` diff at most 40 lines) | exit 0. 24 tests, 24 pass. Diff is 21 lines |
| `browser-entry.ts` contains `export async function phoneBrowserEntry(` and `export function otherPhoneDevices(` | 1 and 1 |
| `grep -v '^ *//' ... browser-entry.ts \| grep -c -E "\.secret\|installInstanceId:"` | 0 |
| `tools/browsers.ts` contains `phoneBrowserEntry` and `otherDevices` | 2 and 5 |
| The test contains `binding_expired`, `not_connected`, `screenText` | 2, 5, 6 |

### Task 2

| Check | Result |
|-------|--------|
| Verify command (five test files, build, help contains "accepted and ignored") | exit 0. 53 tests, 53 pass |
| `lan-start.ts` contains the three exports, `watchFile`, `persistent: false` | 1, 1, 1, 3, 1 |
| `lan-start.ts` does not contain `process.stdout` or `console.log` | 0 and 0 |
| `index.ts` outside comments: `startPhoneLanWhenNeeded(` count, `flags.phone === true &&` count | 1 and 0 |
| `index.ts` and `install-phone.ts` outside comments: "with --phone before scanning" | 0 |
| `help` in a temporary HOME has `pair --phone`, `install --phone`, `--no-lan` lines and no line that starts the server for a phone | 3, 3, 1, and 0 |
| `pair --phone --usb` in a temporary HOME prints a QR and `expires in 60 seconds` | exit 0, the text once, 51 lines of QR. It wrote one file, `HOME/.fsb/bridge-auth.json` |
| `pair --phone --host 8.8.8.8` in a temporary HOME exits 1 and creates no file | exit 1, 0 files. It leaves two empty directories, `HOME/.fsb` and `HOME/.fsb/screenshots`, which the CLI makes when it loads |

### Task 3

| Check | Result |
|-------|--------|
| Verify command (three test files, build, whole suite, `runtime.ts` diff at most 8 lines, boundary check) | exit 0. 65 tests, 65 pass in the three files; whole suite 278 of 278 at that commit; diff is 4 lines |
| Every line the `runtime.ts` diff adds contains `registerPairPhoneTool` or `registerPhonePrompts` | 4 added lines, 0 without either name, 0 removed lines |
| `pair-tool.ts` contains `0o600`, `0o700`, `'wx'`, `image/png`, `voidPairingToken`, `unref`, `destructiveHint: false`, `.update(` | 1, 1, 1, 2, 3, 1, 2, 1 |
| `registerPairPhoneTool` is called on a lower line than `annotateTools(server)` | lines 41 and 42 |
| The test contains `destructiveHint`, `openWorldHint`, `no annotation entry` | 5, 5, 2 |
| `grep -v '^ *//' ... pair-tool.ts \| grep -c -E "\.secret\|isConnected"` | 0 |
| `install-phone.ts` contains `export function defaultAdb(` | line 162 |
| `git diff --stat HEAD -- vendor/fsb/mcp/package.json` | prints nothing |
| `cmp -s` against the snapshot for `tools/manual.ts`, `tools/read-only.ts`, `tools/annotations.ts` | exit 0, 0, 0 |
| `git diff --quiet 9ede202 -- .../phone/recording-tools.ts`, and `phone-surface.test.ts` unchanged since plan 10-04 | exit 0, and exit 0 against `90ae9cb` |
| `git log --format=%B 9ede202..HEAD \| grep -c -i "co-authored-by"` | 0 |

### Plan level

| Check | Result |
|-------|--------|
| `npm run build --prefix vendor/fsb/mcp` | exit 0 |
| Whole vendored suite | 279 tests, 279 pass, 0 fail, 0 cancelled, 0 skipped |
| `node scripts/check-repo-boundary.mjs` | exit 0 |
| `runtime.ts` diff is the `pair_phone` and prompt registrations only | yes, shown above |
| `cmp` of `tools/manual.ts` and `tools/read-only.ts` | exit 0 and 0 |
| `HOME=$(mktemp -d) node vendor/fsb/mcp/build/index.js help` shows the new flag sentence | yes: "The server needs no phone flag: --phone on the server is accepted and ignored, and a paired phone appears in list_browsers." |
| `.context/one-server/` untouched | `git status` shows nothing under it |

## Files Created/Modified

- `vendor/fsb/mcp/src/phone/browser-entry.ts` - new. The phone's list entry, the list of phones that are away, the phone-only hint, and the usage note.
- `vendor/fsb/mcp/src/tools/browsers.ts` - 21 diff lines against upstream: the import, one clause in the description, the phone branch, `otherDevices`, and the hint.
- `vendor/fsb/mcp/src/bridge-auth.ts` - `PhonePairings` and `readPhonePairings`.
- `vendor/fsb/mcp/src/phone/lan-start.ts` - `waitForListener`, `phoneFlagNotice`, `startPhoneLanWhenNeeded`, `phoneLanFor`. `startPhoneLan` and `probeListener` are unchanged.
- `vendor/fsb/mcp/src/index.ts` - the stderr notice, the one listener call and its close, the help text, and the reworded sentence with the three second wait.
- `vendor/fsb/mcp/src/phone/install-phone.ts` - the same reworded sentence and wait, and `defaultAdb` exported.
- `vendor/fsb/mcp/src/phone/pair-qr.ts` - `onPairingTokenConsumed`, `voidPairingToken`, `pairingQrText`. `consumePairingToken` accepts and refuses as before.
- `vendor/fsb/mcp/src/phone/pair-tool.ts` - new. `pairPhone`, `registerPairPhoneTool`, and the tool's description.
- `vendor/fsb/mcp/src/runtime.ts` - one import and one call.
- `vendor/fsb/mcp/test/phone-list-browsers.test.ts`, `lan-autostart.test.ts`, `pair-phone.test.ts` - new.
- `vendor/fsb/mcp/test/install-phone.test.ts` - one assertion.
- `.planning/phases/10-one-server/deferred-items.md` - new. Five items, listed under Open items below.

## Decisions Made

- **A read that keeps nothing.** `readBridgeAuthState` makes a process keep the first session it reads. `list_browsers` and the listener rule run on stock paths, so they read through `readPhonePairings`, which returns device ids, expiries, dials, and code expiries only.
- **The hint.** The phone-only sentence is given when the session is in no browser. A session tied to a browser that is away keeps upstream's sentence.
- **The watch.** `fs.watchFile` at one second, `persistent: false`, with one recheck after the first interval. It ends when the listener starts and in `close()`.
- **Learning that a code was used.** The in-process listener, with the expiry timer as the backstop.
- **The annotations.** Register before the wrapper, then update the handle.
- **Turns and a limit.** `pair_phone` calls run one after another, and adb is given 15 seconds.
- **Requirements.** OS-LIST, OS-PAIR, OS-LAN-START, and OS-NOFLAG are marked complete. OS-DIFF holds as of this plan and is left unchecked because plan 10-06 carries it too and does the full verification. OS-RELAY is left unchecked: see Notes for plan 10-06.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Listing the browsers made the process keep a session**
- **Found during:** Task 1, after its first commit
- **Issue:** the plan has `bindingExpiresAt` and `otherPhoneDevices` read `readBridgeAuthState()`. That function keeps the first session a process reads. On a server that had not read the file yet, `list_browsers` would have fixed the session for the life of the process, which changes stock behaviour.
- **Fix:** `readPhonePairings()` in `bridge-auth.ts`, used by `browser-entry.ts` and later by `lan-start.ts`. A child-process test shows that listing does not keep a session, with a control that does.
- **Files modified:** `vendor/fsb/mcp/src/bridge-auth.ts` (not in the plan's file list), `vendor/fsb/mcp/src/phone/browser-entry.ts`, `vendor/fsb/mcp/test/phone-list-browsers.test.ts`
- **Commit:** `c6b58c2`

**2. [Rule 2 - Missing critical] Two pair_phone calls at once could both leave a code live**
- **Found during:** Task 3
- **Issue:** the call waits on adb, the listener, and the image rendering. Two calls that overlap would each find nothing to cancel and each issue a code, which is the case threat T-10-28 is about.
- **Fix:** calls take turns through one promise chain in `pair-tool.ts`. Because a turn can now wait behind another, adb is given 15 seconds, after which the call is refused.
- **Files modified:** `vendor/fsb/mcp/src/phone/pair-tool.ts`, `vendor/fsb/mcp/test/pair-phone.test.ts`
- **Commit:** `bee8316`

**3. [Rule 2 - Missing critical] The image directory was not checked before writing**
- **Found during:** Task 3
- **Issue:** with `~/.fsb/pairing` a link to another directory, the image of a live code would be written wherever the link points.
- **Fix:** the directory is checked with `lstat` after it is made, as `bridge-auth.ts` and `lan-identity.ts` check theirs. A file or a link there is refused before a code is issued.
- **Files modified:** `vendor/fsb/mcp/src/phone/pair-tool.ts`, `vendor/fsb/mcp/test/pair-phone.test.ts`
- **Commit:** `bee8316`

### Other departures

**4. The hint condition is narrower than the plan's wording.** The plan gives the phone-only hint whenever the session's route fails and every connected key is a phone. It is given only when the session is in no browser as well. A session tied to a phone that is away would otherwise be told to name `android` and be refused again.

**5. `otherDevices` is also added to the two results `list_browsers` returns when there is no roster.** A phone that is away is then reported whether or not anything is connected.

**6. `phoneBrowserEntry` accepts `now` and does not use it.** The plan's signature has it. The expiry is returned as stored and is not compared with the time.

**7. `waitForListener` was added, and `runPhonePair` and `defaultProbe` use it.** The plan describes the three second wait in words. It is one helper so the two commands and `pair_phone` wait the same way. `pair_phone` uses it with a two second limit.

**8. One recheck after the first interval.** `fs.watchFile` reports changes from its own first look at the file, which comes a moment after the call. A code written in between would be missed, so the rule is run once more after one interval.

**9. `ensure()` returns null after `close()`.** The plan says null for `--no-lan`. A closed controller must not start a listener either.

**10. `lan-start.test.ts` and `pair-qr.test.ts` were not changed in Task 2.** The plan lists them in case they quote a reworded sentence. Neither does. Both pass.

**11. `consumePairingToken` reports a code that was tried after it ran out, as well as one that paired a phone.** In both cases the code is out of the stored list and its image is of no use. A code that is not stored, or is offered to the wrong transport, is not reported.

**12. `voidPairingToken` writes nothing when the code is not stored.** A lost pairing file is not made again by a cancellation.

**13. `registerPairPhoneTool` takes an optional third argument.** It carries the same stand-ins `pairPhone` accepts, so a test can call the registered handler through an MCP client without running adb. `runtime.ts` passes two arguments, as the plan states.

**14. `pairPhone` has two seams the plan does not name: `probe` and `adbTimeoutMs`.** Tests must not ask about the real port 7227, and the adb limit has to be short in a test. `schedule` is the plan's "ttl handling".

**15. The sweep compares an image's time with the system clock, not the injected one.** The file system stamped the image, so that is the clock that says how old it is.

**16. Tests beyond the plan's lists.** Listed under Tests written. One of them was added in its own commit after Task 3 (`5f04f51`), to the Task 1 test file: a second server listing and reaching the phone through the hub.

**17. The `pair --phone --host 8.8.8.8` criterion is met for files and not for directories.** No file is created. Two empty directories are, `HOME/.fsb` and `HOME/.fsb/screenshots`. The CLI makes them when it loads, before it looks at the command. Whether it also did so before this plan was not checked.

**18. The stdio server now loads `phone/lan-start.js` on every start.** Before, it was loaded only with `--phone`. It is loaded after the transport is connected. With `pair-tool.ts` imported by `runtime.ts`, the same module is also loaded with the runtime in every mode. It has no effect when loaded.

**19. STATE.md and ROADMAP.md were updated by this executor.** The orchestrator ran this plan as a sequential executor and asked for the updates. `requirements.mark-complete` was run for OS-LIST, OS-PAIR, OS-LAN-START, and OS-NOFLAG. After the handlers ran, three things were put right by hand, as in plan 10-04: the spacing of the Phase 10 row in the roadmap's progress table, the "Completed 10-05-PLAN.md" note on the last-activity and stopped-at lines of STATE.md, and the new concern in STATE.md written as a paragraph like the ones above it. `state.record-metric` and `state.add-blocker` needed named arguments.

## Open items

These are recorded in `.planning/phases/10-one-server/deferred-items.md` with how each was checked. None was changed.

**1. `status` and `doctor` with only a phone attached (handed forward from 10-04).** Exact text from a scratch run in a temporary home: `Mode: relay`, `Ext: yes`, `Hub: yes`, `Layer: config`, `Detected: Configuration`, `Why: extension_not_connected`, `Next action: Open the FSB extension settings, choose a provider and model, then rerun doctor.`, and `Browser android-<key>: extension version unknown, paired`. With `--browser android` the Why line is `config probe failed`. The words come from `bridge.ts` and `diagnostics.ts`, which are upstream text, so nothing was changed. Read from the code and not run: `wait-for-extension` would print `FSB extension connected.` with only a phone attached.

**2. The phone-only hint in `list_browsers` (handed forward).** Done in Task 1, with the narrower condition in Deviation 4.

**3. A pairing stored with no phone holding it (handed forward).** If the socket dies between a code being spent and the phone attaching, the binding is stored and `device:paired` is never sent. `voidPairingToken` and `onPairingTokenConsumed` did not change this: neither touches a binding. What did change is that such a binding is now visible, in `otherDevices` with reason `not_connected`.

**4. A running server keeps the first session it reads and writes it back.** This is this repository's code from Phase 2. Checked in a scratch run: a process that has a session, whose file is then given another session as `pair --reset` does, writes its own session back when it calls `issuePairingToken`. Before this plan only a phone finishing a pairing through a running server did that. `pair_phone` issues and cancels codes in the running server, so an agent's call is one more way to reach it. The effect is that a `pair --reset` made while a server runs can be undone. The fix is a decision about the bridge session and was not made here. See Threat Flags.

**5. The top-level `default` when the session is on the phone.** It is the phone's key, by upstream's rule that the session's browser is where an unnamed call goes. The phone's own entry says `default: false`, as D-29 requires.

**6. The text code carries terminal colour codes.** It is the half-height rendering `renderTerminal` returns, as the plan states. Whether a given MCP client shows it as a code or as characters is not known. The image block and the saved file do not depend on it.

## Known Stubs

None. No placeholder value, empty default, or unwired path was added. The five detail fields of a phone's entry are null on a real phone until plan 10-06 lands the app's answer, and that is the plan's stated order, not a stub.

## Notes for plan 10-06

- The app's answer to `mcp:get-diagnostics` must have `success: true` and `kind: 'android'`, or the server ignores it. The caps are 64, 32, 255, and 80 characters, and 0 to 64 windows.
- OS-RELAY is unchecked. Its first sentence is now shown with the tools: a second server lists the phone through the hub and `list_tabs` from it reaches the phone. Its second sentence, a phone attached to this process while a stock server owns port 7225, is shown at the bridge level in `phone-relay.test.ts` and not with the tools. No plan left in the phase lists OS-RELAY, so the box needs a decision.
- OS-DIFF holds: four added lines in `runtime.ts`, and `tools/manual.ts` and `tools/read-only.ts` byte-equal.
- The pairing screen can now name asking the agent to pair: the tool is `pair_phone`.
- `scripts/check-lan-interop.mjs` has still not been run.

## Issues Encountered

- An editor step turned some `\u` escapes in a regular expression into the characters themselves, which did not compile. The two files were rewritten with every such character escaped, and each new file was checked for bytes outside plain ASCII afterwards.
- Two mutation runs left a test process behind, one in Task 2 and one in Task 3, because the broken guard left a listener open or a call waiting. Only those processes were stopped, the source files were restored from the saved copies and compared, and later runs used a forced exit and a time limit.
- The two `fsb-mcp-server` processes from the global install were left running and their ports were not used.

## User Setup Required

None.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: session write-back | `vendor/fsb/mcp/src/phone/pair-qr.ts` (`persist`), reached from `vendor/fsb/mcp/src/phone/pair-tool.ts` | `pair_phone` writes pairing codes from inside a running server. That write goes through `persist`, which writes back the session the process has kept. A `pair --reset` made in another terminal while the server runs can be undone by it. The mechanism is older than this plan; the new part is that a tool call reaches it. Not in the plan's threat model. Open item 4. |

The plan's threats, and where each is closed:

| Threat | Where it is closed | Shown by |
|--------|--------------------|----------|
| T-10-23, a secret, code, or full device id in a list result | entries are built from fixed keys; `readPhonePairings` returns no credential | the test that searches the serialized result for every stored secret, device id, and code |
| T-10-24, screen content in the diagnostics reply | five named fields are copied after checks | the `screenText` test |
| T-10-25, phone text steering the agent | caps, control characters removed, the package pattern | the per-field tests |
| T-10-26, the image readable by others or outliving its code | 0700 and 0600, exclusive create, random name; deleted on use, on expiry, on the next call, at exit, and by the sweep | the mode, use, expiry, replacement, sweep, and child-process tests |
| T-10-27, a secret or device id in the path, the JSON block, or a log | 16 random hex characters; four fixed keys; no device record is read | the result search, the source check, and the grep gate |
| T-10-28, a second code leaving the first live | every call cancels the one before, and calls take turns | the replacement test and the two-calls-at-once test |
| T-10-30, the listener opening on a machine with no phone | the rule in `phoneCouldDial`; nothing under `--no-lan` | the no-record, expired-record, cable-code, and `--no-lan` tests; no identity file is made |
| T-10-31, caller text reaching adb | three fixed strings, no shell, `mode` an enum | the test that reads what adb was given, and the refused mode |
| T-10-32, notices on the MCP channel | the notice goes to stderr; `lan-start.ts` and `pair-tool.ts` have no stdout write | the grep gate and the source check |
| T-10-33, the watch holding the process or leaking | `persistent: false`; removed when the listener starts and in `close()` | the watch-log test and the child-process test |
| T-10-34, the list or the tool widening stock entries | browser entries take upstream's path | the deep comparison of the browser's entry, and no `otherDevices` key with no phone |
| T-10-35, the hub off loopback | no host is passed to `WebSocketBridge` | `hub-stock.test.ts`, unchanged and passing |

T-10-29 is accepted in the plan and unchanged.

## Next Phase Readiness

- Plan 10-06 can land the app's diagnostics answer against a server that already reads it, and can name `pair_phone` on the pairing screen.
- The vendored suite is a clean gate: 279 of 279.
- Still open for the phase: the app side (10-06), the interop script run, the on-device checks, the bridge session write-back for the code review, and the OS-RELAY box.

## Self-Check: PASSED

- `vendor/fsb/mcp/src/phone/browser-entry.ts`: FOUND
- `vendor/fsb/mcp/src/phone/pair-tool.ts`: FOUND
- `vendor/fsb/mcp/test/phone-list-browsers.test.ts`: FOUND
- `vendor/fsb/mcp/test/lan-autostart.test.ts`: FOUND
- `vendor/fsb/mcp/test/pair-phone.test.ts`: FOUND
- `.planning/phases/10-one-server/deferred-items.md`: FOUND
- `.planning/phases/10-one-server/10-05-SUMMARY.md`: FOUND
- Commit `6bd1331`: FOUND
- Commit `c6b58c2`: FOUND
- Commit `d02642a`: FOUND
- Commit `bee8316`: FOUND
- Commit `5f04f51`: FOUND
