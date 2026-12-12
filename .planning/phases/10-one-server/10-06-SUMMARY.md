---
phase: 10-one-server
plan: 06
subsystem: infra
tags: [android, accessibility-service, fsb-mcp-server, diagnostics, relay-harness, records, verification, device-gap]
one_liner: The app answers mcp:get-diagnostics with six fixed keys, takes the recents key, and names the pair command; the relay harness is green on the moved tree; the records describe one server; the full run is green (vendored 281 of 281, relay harness 34 of 34, Gradle 116 of 117 with the one designed skip). OS-BASE and OS-RELAY are left open with the reason, and nothing was run on a phone.

requires:
  - phase: 10-one-server
    provides: plan 10-05, the phone in list_browsers reading mcp:get-diagnostics, pair_phone, the Wi-Fi listener opened by rule, and the ignored --phone flag
  - phase: 10-one-server
    provides: plans 10-01 to 10-04, the tree at upstream 0.95.0, the android slot, sends to a phone in every bridge mode, and the phone adapter
provides:
  - Diagnostics.kt and the diagnostics answer at the head of the phone tool chain in PhoneAccessibilityService.kt
  - the recents and keycode_app_switch key names in PlatformGestureSink.kt, behind the protected-surface guard
  - pairing copy that names fsb-mcp-server pair --phone and asking the agent
  - DiagnosticsTest (6), RecentsKeyTest (4), PairCopyTest (3) on the JVM
  - deploy/fsb-server/test/long-action.test.ts stating the remote surface as it is on the moved tree
  - vendor/fsb/mcp/test/phone-held-tools.test.ts (2 tests), a server that does not own the hub port listing and reaching its own phone through the registered tools
  - docs/android-distribution.md with Pair from chat, The phone as a browser, and Known limits
  - the CLAUDE.md stack rows, PROJECT.md, REQUIREMENTS.md, and ROADMAP.md brought in line with Phase 10
  - the Phase 10 entry in android/DEVICE-GAP.md
affects: [phase-10-code-review, phase-10-verification, 09-session-playback-merge]

tech-stack:
  added: []
  patterns:
    - "What the phone says about itself is one object with six fixed keys built from named arguments, so a test can assert the exact key set and nothing from a window can ride along"
    - "A new request type is answered at the head of the service's phone tool chain, so BridgeClient.kt is not edited"
    - "A final test class that cannot be changed is observed through Kotlin interface delegation in a new test file"
    - "A requirement is ticked only when every sentence of it holds; one left open carries a note under it that names the sentence and the reason"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/Diagnostics.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/DiagnosticsTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/act/RecentsKeyTest.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PairCopyTest.kt
    - vendor/fsb/mcp/test/phone-held-tools.test.ts
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/act/PlatformGestureSink.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt
    - deploy/fsb-server/test/long-action.test.ts
    - docs/android-distribution.md
    - CLAUDE.md
    - .planning/PROJECT.md
    - .planning/REQUIREMENTS.md
    - .planning/ROADMAP.md
    - android/DEVICE-GAP.md
    - .planning/phases/10-one-server/deferred-items.md

key-decisions:
  - "The diagnostics answer is refused with observation_unavailable whenever recording is blocked, and its label passes through the vault redaction, as the app's window list does"
  - "OS-DIFF and OS-PHONE are marked complete. OS-PHONE rests on JVM unit tests and source-text checks, with the device check logged and not run"
  - "OS-BASE is left open: this build's readBridgeAuthState keeps the first session a process reads, which upstream's does not, so stock browser behaviour is not unchanged"
  - "OS-RELAY is left open: its second sentence names a stock FSB server, none was run, and upstream's exact five-key check on the shared state file is a reason not to assume the result"
  - "A tool-level test for a server that does not own the hub port was added outside the plan, so the part of OS-RELAY that can be shown without a stock server is shown through the registered tools"
  - "The roadmap's one emoji is left in place because the workflow tooling reads it as the in-progress marker; no line this plan added has one"

patterns-established:
  - "Records name what was not run beside what was: a real phone, a real MCP client, and a real stock FSB server"

requirements-completed: [OS-DIFF, OS-PHONE]

duration: 43min
completed: 2026-12-12
---

# Phase 10 Plan 06: Phone diagnostics and recents, the relay harness, records, the full run, and the device gap Summary

**The app now answers the server's question about itself with six fixed keys and no screen content, `press_key` takes `recents`, and the pairing screen names the command that pairs. The relay harness passes on the moved tree. The records describe one server. The full run is green: vendored suite 281 of 281, relay harness 34 of 34, Gradle 116 of 117 with the one skip that is by design. Two of the four requirements this plan was to close are left open, OS-BASE and OS-RELAY, each with the sentence that is not shown and why. Nothing in Phase 10 has been run on a phone, from a real MCP client, or beside a real stock FSB server.**

## Performance

- **Duration:** about 43 minutes
- **Started:** 2026-12-12T01:41:19Z
- **Completed:** 2026-12-12T02:24Z, to the nearest minute
- **Tasks:** 4 of 4, plus one test file outside the plan
- **Files changed:** 15 in the task commits (848 insertions, 49 deletions). The closing commit adds this summary, `deferred-items.md`, and the state files

## Accomplishments

- The phone answers `mcp:get-diagnostics` with `kind`, `model`, `appVersion`, `foregroundPackage`, `foregroundLabel`, and `windowCount`. The answer is refused with `observation_unavailable` while the phone is locked, the agent is stopped, the bridge is dropped, one of the app's own screens is open, or a blocked app is in front. `BridgeClient.kt`, `GestureSink.kt`, and the manifest are untouched.
- `press_key` with `recents` or `keycode_app_switch` performs the recent apps action behind the same protected-surface guard as `home`.
- The pairing panel reads `fsb-mcp-server pair --phone`, then "Or ask your agent to pair a phone.", then the expiry line.
- The relay harness test that was red since plan 10-01 states the remote surface as it is now: the six long and outcome tools present, none of the ten browser-only tools, `go_back` present, `back` absent, no duplicate name.
- `docs/android-distribution.md` describes one server with no phone flag, pairing from chat, the phone as a browser, and fourteen known limits.
- `CLAUDE.md`, `PROJECT.md`, `REQUIREMENTS.md`, and `ROADMAP.md` say what Phase 10 changed. The superseded requirements keep their text and carry a note.
- The interop script ran on the one-server build and passed: the phone's Kotlin client on the JVM paired with the real listener over pinned TLS, was held as a browser of kind `android`, and answered a request.

## Task Commits

| Task | Commit | Message |
|------|--------|---------|
| 1 | `56c2adf` | feat(10-06): answer diagnostics on the phone, take the recents key, and name the pair command |
| 2 | `8043296` | test(10-06): state the remote surface as it is on the moved tree |
| outside the plan | `e806bd0` | test(10-06): show a server that does not own the hub port listing and reaching its own phone through the tools |
| outside the plan | `bf15ea1` | test(10-06): say what the held-phone tool test checks and what it does not |
| 3 | `8380ef7` | docs(10-06): bring the records in line with one server and the phone as a browser |
| 4 | `04e804e` | docs(10-06): log the Phase 10 device gap with the by-hand steps and what stands in for them |

The commit that carries this summary, `STATE.md`, `ROADMAP.md`, and `deferred-items.md` follows. No commit carries a Co-Authored-By trailer or a "Generated with" line. Nothing was pushed, and no remote was added.

## The full verification run

Run on 2026-12-12 UTC, command by command in the plan's order at commit `8380ef7`, and again as the plan's single Task 4 verify command with the device-gap text in place, the tree that became `04e804e`. Both runs gave the same counts. The node suites were run with `--test-reporter=tap` into a scratch directory outside the repository.

| Suite | Tests | Pass | Fail | Cancelled | Skipped |
|-------|------:|-----:|-----:|----------:|--------:|
| Vendored, `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` | 281 | 281 | 0 | 0 | 0 |
| Relay harness, `node --import tsx --test deploy/fsb-server/test/*.test.ts` | 34 | 34 | 0 | 0 | 0 |
| Gradle, `:app:testDebugUnitTest` (23 result files, failures 0, errors 0) | 117 | 116 | 0 | not reported | 1 |

The one skipped Gradle test case is `com.fullselfbrowsing.phone.bridge.LanInteropTest.thePhoneClientPairsWithTheRealListenerOverPinnedTls`. It calls `assumeTrue` and runs only when the interop script starts it. No other Gradle test was skipped. `PinnedTlsTest` ran all four of its tests.

The vendored suite was 279 tests at the start of this plan. The two more are the new file `phone-held-tools.test.ts`. The Gradle run was 104 tests before this plan and has 13 more: `DiagnosticsTest` 6, `RecentsKeyTest` 4, `PairCopyTest` 3.

| Command | Exit status |
|---------|------------:|
| `npm run build --prefix vendor/fsb/mcp` | 0 |
| `./gradlew :app:testDebugUnitTest :app:lintVitalRelease` (so `:app:lintVitalRelease`) | 0 |
| `node scripts/check-repo-boundary.mjs` | 0 |
| `node scripts/check-repo-boundary.mjs --self-test` | 0 |
| `node android/check-forbidden.mjs` ("forbidden scan clean (9 needles)") | 0 |
| `node --import tsx scripts/check-lan-interop.mjs` | 0 |
| The Task 4 verify command, as one chain | 0 |

**The interop script** was not skipped. It opened the listener on this computer's private address on a port the system picked and ran `LanInteropTest` under Gradle. Its lines: "ok the phone client answered a request sent over the Wi-Fi listener", "ok the pairing token was spent exactly once", "ok the phone client test ran and passed", "Wi-Fi pairing interop check passed." It shows the Kotlin client refusing a wrong fingerprint, pairing, reconnecting with its stored secret, being held as a browser of kind `android`, and answering an `mcp:ping` the server sent by browser key. The run lasts seconds, so it does not show the client's own 25 second ping keeping its slot alive.

**The diff against the upstream snapshot** (`.context/one-server/upstream-fsb-1a9abc52/mcp/src`):

| File | Result |
|------|--------|
| `tools/manual.ts` | byte-equal (`cmp -s` exit 0) |
| `tools/read-only.ts` | byte-equal (`cmp -s` exit 0) |
| `runtime.ts` | 4 added lines, 0 changed or removed: the two imports and the two calls for `registerPairPhoneTool` and `registerPhonePrompts`. The gate allows 8 |
| `agent-bridge.ts` | 12 added lines, 0 changed or removed. The gate allows 16 |
| `test/hub-stock.test.ts` | unchanged since plan 10-01 (`c226be1`), sha1 `08e2b8c4272bfd594e204f1d6b8e54e11bd86a9a` |

`hub-stock.test.ts`'s case "the hub refuses to bind off loopback", which asserts the code `BRIDGE_NON_LOOPBACK_BIND`, passed in the run (D-45).

Other gates: `git log --format=%B 9ede202..HEAD | grep -c -i "co-authored-by"` prints 0 over the 37 commits to `04e804e`. `git diff --quiet 9ede202 -- vendor/fsb/mcp/src/phone/recording-tools.ts` exits 0. `git diff --name-only --diff-filter=M 9ede202 -- vendor/fsb/mcp/test/phone-surface.test.ts android/app/src/test` prints only `vendor/fsb/mcp/test/phone-surface.test.ts`, which earlier plans of this phase changed and this plan did not. `test ! -e vendor/fsb/.git` exits 0. The only remote is `origin`, this project's own repository, whose name begins with the upstream's; with the boundary check's own pattern no remote line names the upstream repository. `git branch -r --contains HEAD` prints nothing.

## Tests to exist

Each item of 10-CONTEXT.md's list, beside a test that passed in the run above. All files are in `vendor/fsb/mcp/test`.

| Item | File | Test name |
|------|------|-----------|
| One hub, a fake extension and a fake phone: unnamed reaches the extension, `browser: "android"` reaches the phone, later calls stay, a pinned extension attaching does not close the phone | `phone-browser.test.ts` | "an unnamed call reaches the extension and browser android reaches the phone", "later calls in the session stay on the phone", "a pairing-pinned extension attaching does not close the phone" |
| Phone only: an unnamed call fails, sends nothing, and names the phone | `phone-browser.test.ts` | "phone only: an unnamed call fails, sends nothing, and names the phone" |
| A hidden tool on a phone: refused, nothing sent | `phone-browser.test.ts` | "a hidden tool on a phone is refused with TOOL_NOT_ON_PHONE and nothing is sent" |
| Two processes: the relay lists and reaches the phone through the hub | `phone-list-browsers.test.ts` | "a second server on this computer lists the phone through the hub and reaches it" (two servers in one test process, joined by a real loopback socket) |
| A relay-mode bridge with a locally attached phone | `phone-relay.test.ts`, `phone-held-tools.test.ts` | "a relay with a phone of its own lists it beside the hub's browser and sends to each on its own socket"; through the tools, "a relay of another hub lists its own phone beside the hub's browser, and one session works on both" |
| The phone's envelope ping refreshes its heartbeat; a browser's malformed ping is still rejected | `phone-slot.test.ts`, `hub-stock.test.ts` | "the phone's own ping is answered with mcp:pong and counted as a heartbeat", "the phone's envelope ping from an extension socket gets no mcp:pong"; "a well-formed heartbeat is answered and the same frame with one extra key is not" |
| The adapter: each mapped tool takes upstream's names and gives the phone's type and payload | `phone-adapt.test.ts` | "every tool in the phone list is reached by its message type, and its refusal survives the error text", with one test per tool family above it in the file |
| `list_browsers`: the android entry and `otherDevices`, no secret | `phone-list-browsers.test.ts` | "a connected phone is listed with what it says about itself and how to use it", "a paired phone that is away is in otherDevices with the reason and its expiry", "no secret, no whole device id, and no pairing code is in the tool result" |
| `pair_phone`: PNG signature, single use, expiry, file removed, second code voids the first, mode 0600 | `pair-phone.test.ts` | "over the cable it returns an image, four facts, and a text code", "the code works once, and its image goes the moment it is used", "the image goes when the code runs out", "a second call cancels the first code and removes its image", "the image is saved where only its owner can read it, under a name that says nothing" |
| Listener start: a binding opens it, none opens nothing, `--no-lan` keeps it closed, a later Wi-Fi code opens it | `lan-autostart.test.ts` | "an unexpired phone binding at startup opens the listener", "a machine with no phone opens nothing and makes no identity file", "--no-lan keeps the listener closed, with a binding and after a Wi-Fi code", "a Wi-Fi code issued later opens the listener" |
| `stdio --phone` is ignored with one stderr line | `lan-autostart.test.ts` | "--phone on the server is one stderr line and nothing else", "the entry point writes the notice to stderr, starts the listener through the one helper, and passes no phone option" |

## Requirement decisions

The orchestrator asked for each of the four open requirements to be checked sentence by sentence against the evidence, ticked only if every sentence holds, and otherwise left open with the sentence that is not shown.

**OS-DIFF: complete.** `tools/manual.ts` and `tools/read-only.ts` are byte-equal to the snapshot, and `runtime.ts` has four added lines and no changed line.

**OS-PHONE: complete, on JVM evidence only.** The three sentences describe what the app does, and the code that does it is in the app. `DiagnosticsTest` shows the six keys and the reply on the wire. `RecentsKeyTest` shows `recents` passing the executor to the sink and returning success. `PairCopyTest` shows the copy. Two parts are shown by checks on the source text and not by running them, because they need a running accessibility service: the service function that fills the answer, and the platform call in `PlatformGestureSink`. Nothing was run on a phone. The project's rule is to log the device check and continue, and the plan says the same of this requirement. The gap is in `android/DEVICE-GAP.md`.

**OS-BASE: left open.** Its first two sentences hold: the tree, its record in `vendor/fsb/UPSTREAM.md`, and the pins. The third, "Stock browser behaviour is unchanged", has a known counterexample. This build's `readBridgeAuthState()` keeps the first bridge session a process reads. Upstream's returns what the file holds, and upstream's `bridge.ts` reads it again at run time in six places. A scratch run in a temporary home showed it: a process made a session, the file was given another as `pair --reset` does, and the process's next read returned its first session and not the file's. That is Phase 2 code carried through the move in plan 10-01 (deferred item 1), and it is there with or without a phone. `hub-stock.test.ts` passes and does not cover it. A browser-only user also sees additions, which are by design: `pair_phone` and the phone prompt in the lists, optional `ref` arguments on the two vault tools, one sentence in the `list_browsers` description, and in stdio mode a one-second poll of `bridge-auth.json` unless `--no-lan` is given.

**OS-RELAY: left open.** The first sentence, "A second server process lists and reaches the phone through the hub", is shown by `phone-list-browsers.test.ts` through the registered tools, with two servers of this build in one test process joined by a real loopback WebSocket. They are not two operating-system processes. The second sentence, "A phone attached to this process is still reachable when a stock FSB server owns port 7225", is not shown, for two reasons.

1. No stock FSB server was run. The snapshot is read-only and may not be executed, and the ports a stock install may hold on this computer were not to be relied on. What is shown is narrower: a server of this build that does not own the hub port lists and reaches a phone on its own Wi-Fi listener. That was shown at the bridge by plan 10-03 (`phone-relay.test.ts`, with a stand-in hub that records what it is sent). This plan added `phone-held-tools.test.ts` so it is also shown through the registered tools, for a relay of another hub and for a server that never joined one. The hub in that test is this build's.
2. Reading upstream 0.95.0 gives a reason not to assume the rest. Upstream accepts `~/.fsb/bridge-auth.json` only with exactly its five keys (`bridge-auth.ts` lines 56 to 72 of the snapshot). This build writes `devices`, `pairingTokens`, and `fsbAgentCap` into the same file. A stock server then reads the file as null, its extension loses its authority (`bridge.ts` lines 2116 to 2123), and where it rotates the session (`index.ts` line 501, for `serve`) it writes a five-key file with no phone binding. A phone paired by the running process stays known to that process. One paired in an earlier run is lost. So with one home directory the sentence does not hold as written. With a separate home directory for this build it may hold, and that has not been run.

Static evidence in the sentence's favour, for whoever closes it: the set of `relay:` frame types in this build's `bridge.ts` is the same as upstream's, so this build says nothing new to a hub it joins.

The roadmap's success criteria follow from this. Criteria 2, 3, 4, 5, 7, and 8 hold on automated evidence with a fake phone. Criterion 1 holds as it is worded (the tree, the record, and a hub test with a fake extension), with the counterexample above outside what that test covers. Criterion 6 holds for its first half only.

## What the app answers

`Diagnostics.kt` is an object with the request type and one function that builds a six-key map from named arguments. `PhoneAccessibilityService.kt` calls a new private function first in the phone tool chain. It returns null for any other type. For this type it returns `observation_unavailable` when `recordingBlocked()` is true, and otherwise the map: the model from `Build.MODEL`, the app's version name or an empty string, the package and label of the app in front with the label passed through the vault redaction, and the number of app windows. The file's diff against the start of the phase is 21 added lines and 1 removed, the removed line being the old chain line.

`BridgeClient.handle` offers every frame to that chain only after its private-surface, self-disabled, and screen-guard checks, so those refusals come first. The server lists a phone that refuses with its details null (plan 10-05).

## Checks made by breaking the code

Each guard was broken for one run, the failing tests were read, and the file was restored and compared byte for byte with a saved copy.

| Change for one run | Tests that failed |
|--------------------|-------------------|
| A seventh key in the diagnostics map | three in `DiagnosticsTest` |
| Diagnostics after the vault in the chain | `serviceAnswersAtTheHeadOfThePhoneToolChain` |
| No blocked check in the service function | `serviceAnswerRefusesWhenBlockedAndReadsNoScreenContent` |
| The label not redacted | the same test |
| Recents without `!surfaceProtected()` | `platformSinkTakesRecentsBehindTheProtectedSurfaceGuard` |
| The old pairing copy | all three in `PairCopyTest` |
| `back` added to the phone allowlist | the relay harness surface test |
| `hover` added to the phone allowlist | the relay harness surface test |
| `refresh` removed from the hidden list | the relay harness surface test |
| A non-hub bridge leaving its own phones out of its roster | both tests in `phone-held-tools.test.ts` |
| A held phone reachable only in hub mode | both tests in `phone-held-tools.test.ts` |

## Verify commands and acceptance criteria

### Task 1

Verify command: exit 0. The named classes ran 37 tests with 0 failures, 0 errors, and 0 skipped: `DiagnosticsTest` 6, `ActionExecutorTest` 5, `RecentsKeyTest` 4, `BridgeClientTest` 19, `PairCopyTest` 3. `node android/check-forbidden.mjs` exit 0. Only three main files differ from `9ede202`, plus the new `Diagnostics.kt`. The diff of `BridgeClient.kt`, `GestureSink.kt`, and `AndroidManifest.xml` is empty. `GLOBAL_ACTION_RECENTS` appears once in the sink. `fsb-mcp-server pair --phone` appears once in the pairing screen. No Android test file that existed before was modified.

### Task 2

Verify command: exit 0. The relay harness went from 34 tests with 1 failing to 34 of 34. The pin test "the front door is mounted and the clone pin stays 1.32.2" passes, and `wires.test.ts` is unchanged since `b2bde96`. `deploy/fsb-server/package.json`, its lockfile, and `deploy/fsb-server/src` are unchanged. `createRuntime` and `registeredNames` are gone from the file outside comments.

### Task 3

Verify command: exit 0. The document has the seven headings: the four it had and Pair from chat, The phone as a browser, and Known limits. `grep -c "index.js --phone"` prints 0. The old vendored row and "1.29.0 exact" each count 0 in `CLAUDE.md`. `vendor/fsb/mcp/README.md` and `CHANGELOG.md` are byte-equal to the snapshot and were not edited, because the phone surface is not described there. `TS-SDK-PIN`, `TS-TOOL-SURFACE`, and `TOOL-H01` to `TOOL-H10` each keep their original line, followed by a note that names Phase 10. The Phase 9 entry and its two table rows in `ROADMAP.md` are identical to their state at `9ede202`.

One acceptance criterion is not met as literally written: "no emoji in changed documents". The 144 lines this task added to the five documents have none. `ROADMAP.md` has one that was there before the phase, on line 11. See deviation 6.

### Task 4

Verify command: exit 0, with the counts in the table above. The interop script exited 0 and was not skipped. `android/DEVICE-GAP.md` has the section "Phase 10: one server" with the eight steps and the tests that stand in for each. Every test name quoted in that section was checked against the passing lines of the run. The trailer, `recording-tools.ts`, modified-file, remote, and `.git` gates are in the verification section above, each as required.

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/Diagnostics.kt` - new, 24 lines: the request type and the six-key answer
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` - the diagnostics function and its place at the head of the chain
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/PlatformGestureSink.kt` - the recents branch and its guarded action
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt` - the pairing copy
- `android/app/src/test/java/com/fullselfbrowsing/phone/DiagnosticsTest.kt`, `act/RecentsKeyTest.kt`, `shell/PairCopyTest.kt` - new, 13 tests
- `deploy/fsb-server/test/long-action.test.ts` - the surface test on the moved tree
- `vendor/fsb/mcp/test/phone-held-tools.test.ts` - new, 2 tests, outside the plan
- `docs/android-distribution.md` - one server, pairing from chat, the phone as a browser, known limits
- `CLAUDE.md` - eleven lines of the stack block
- `.planning/PROJECT.md`, `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md` - Phase 10 in the records
- `android/DEVICE-GAP.md` - the Phase 10 entry
- `.planning/phases/10-one-server/deferred-items.md` - items 6 to 9

## Decisions Made

- The diagnostics answer uses the same blocked check and the same label redaction as the app's window list, so it can say nothing the window list could not.
- `RecentsKeyTest` wraps the existing recording sink with interface delegation to see the key name, because that class is final, does not record keys, and its file may not be changed.
- The relay harness compares its own literal list of ten names with `HIDDEN_PHONE_TOOLS`, so a change to either is seen.
- The requirement decisions above.
- `docs/android-distribution.md` never tells the reader to pass `--phone` to the server, and says what happens to a client entry that still does.
- `.planning/research/STACK.md` was left as the record of the research. `CLAUDE.md` was corrected in place.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] `DiagnosticsTest` did not compile against the test classpath's `JSONObject`**
- **Found during:** Task 1
- **Issue:** the test called `keySet()`, which the `org.json` on the compile classpath does not have.
- **Fix:** `keys().asSequence().toSet()`.
- **Files modified:** `android/app/src/test/java/com/fullselfbrowsing/phone/DiagnosticsTest.kt`
- **Commit:** `56c2adf`

### Other departures

**2. A test file the plan did not name: `vendor/fsb/mcp/test/phone-held-tools.test.ts`.** The orchestrator pointed out that OS-RELAY's second sentence was shown at the bridge only, and the plan's success criterion asks for every OS requirement to be covered by a passing automated check. Plan 10-05 set the precedent of a tool-level relay test in a commit of its own. The file has two tests, uses the shared test home and system-picked ports, names no replay tool, and changes no source file. It was checked by two mutations of `bridge.ts`. Its header says the hub is this build's and that no stock server is run. Commits `e806bd0` and `bf15ea1`. The vendored suite is 281 tests because of it.

**3. OS-BASE and OS-RELAY are left open.** The plan expected this plan to close all four. The reasons are in Requirement decisions. The plan's success criteria "Roadmap criteria 1 to 8 hold" and "All eleven OS requirements are covered by a passing automated check" are therefore not fully met: criterion 6 holds for its first half, and OS-BASE's third sentence has a counterexample. `ROADMAP.md` says so under the Phase 10 entry.

**4. Notes on more requirements than the plan names.** The plan asks for notes on `TS-SDK-PIN`, `TS-TOOL-SURFACE`, and `TOOL-H01` to `TOOL-H10`. Three more lines describe behaviour Phase 10 changed and would be untrue without a note: `TS-ENVELOPE` (the bridge answers `agent:register` for a phone), `TS-BRIDGE` (the `deviceClients` map is gone), and `TOOL-D17` (the `back` tool is gone). The Out of Scope row that says "Pin 1.29.0" has a note too. Original text is kept in every case.

**5. Two edits beyond the lines the plan lists.** In `CLAUDE.md`, the Stack Patterns line "v1 SDK 1.29.0 is enough" was corrected with the table rows. In `ROADMAP.md`, the Progress table's rows for Phase 8 ("0/3, Planned") and Phase 10 ("0/6, Planned") were stale beside the Coverage table and were corrected, and a "Status after 10-06" paragraph was added to the Phase 10 entry. The phase is not marked complete anywhere.

**6. The roadmap's one emoji was left.** `ROADMAP.md` line 11 carries the in-progress marker the roadmap template wrote before this phase. The workflow tooling finds the milestone in progress by that character (`get-shit-done/bin/lib/core.cjs`, lines 1020 to 1021 and 1699), so removing it could change what the tooling reports. No line this plan added has an emoji. The owner's rule is no emoji anywhere, so this is flagged and not decided here (deferred item 8).

**7. The shared state file paragraph says more than before.** The plan asks for the paragraph to be reworded for one server. It now also says what upstream's code does with the file, with the line numbers in deferred item 6, and that the separate home directory arrangement has not been tested.

**8. `deferred-items.md` gained items 6 to 9.** The file is not in the plan's list. The executor's rules send out-of-scope findings there.

**9. Two things the state handlers wrote were set back by hand.** `roadmap.update-plan-progress 10` ticked the Phase 10 line in the roadmap's phase list, wrote "(completed 2026-12-12)" on it, and set the Coverage row to Complete with a date. `state.advance-plan` and `state.update-progress` set `completed_phases` to 9 and wrote "Phase complete" on the status line. The orchestrator's instruction is not to mark the phase complete, and two of its requirements are open, so the roadmap line and row are back to unticked and In Progress, `completed_phases` is back to 8, and the status line says the plans are executed and the phase is not marked complete. The plan counts (6 of 6, 36 of 36) and `status: verifying` are as the handlers wrote them. A later run of those handlers will write the same values again. `state.record-session` did not change the stopped-at lines, so they were written by hand, as in earlier plans.

**10. The app's two service-level parts are shown by source text.** The plan's tests are JVM unit tests. The service function and the platform call cannot run there, so `DiagnosticsTest` and `RecentsKeyTest` each read the source for them. This is a limit of the evidence and is stated in `REQUIREMENTS.md` under OS-PHONE and in `android/DEVICE-GAP.md`.

## Known limits and open items

Carried by `docs/android-distribution.md` under Known limits, and repeated here for the code review and the verifier.

- **Session write-back.** A running server keeps the first bridge session it reads and writes it back when it stores a code or a binding, so a `pair --reset` made while a server runs can be undone. `pair_phone` is one more way to reach that write. Open for the code review (deferred item 1). It is also the reason OS-BASE is open.
- **`status` and `doctor` with only a phone attached** describe it in an extension's words: `Ext: yes`, `Why: extension_not_connected`, `Browser android-<key>: extension version unknown, paired`. `wait-for-extension` was read and not run (deferred item 2).
- **An orphaned pairing.** A socket that dies between a code being spent and the attach leaves a binding no phone holds, listed under `otherDevices` as `not_connected` for 60 days (deferred item 3).
- **Slots.** A phone holds one of upstream's 16, shared with browsers.
- **Stock builds.** A stock relay on this build's hub does not list the phone. A stock hub on port 7225 refuses a phone's socket, so only the process holding the Wi-Fi listener sees a phone, and pairing over the cable needs this build as the hub.
- **One state file.** `~/.fsb/bridge-auth.json` is shared with a stock install, which rejects it once a phone's keys are in it (deferred item 6).
- **npm advisories on upstream's own pins,** as plan 10-01 reported them on 2026-12-11: four in `vendor/fsb/mcp` (`zod` 3.25.76 high, the SDK 1.32.2 through `@hono/node-server` two moderate, `esbuild` through `tsx` low) and one high in `deploy/fsb-server`. The pins were not changed. They were not checked again in this plan.
- **The split.** The owner-approved plan has four work packages. The phase was planned and run as six plans. The work is the same; the count differs from the approved document.
- **The default target.** The owner has not confirmed "a phone is never the default". The alternative is a one-line change in `pickDefaultBrowser`.
- **The top-level `default`** in `list_browsers` is the phone's key when the session is on the phone (deferred item 4).
- **The text code** in a `pair_phone` result carries terminal colour codes (deferred item 5).
- **`.planning/research/STACK.md`** still has the old pins (deferred item 7), and the design-token rows of `CLAUDE.md` still call PR #173 open (deferred item 9).
- **Not run at all:** a phone, an emulator, the app, adb, a real MCP client, the real CLI with `--phone`, and a real stock FSB server. The signed release candidate from before this phase does not contain the app changes, and no APK was assembled in this plan.

## Known Stubs

None. The diagnostics answer's `appVersion` is an empty string only when the package manager cannot be read, and the server lists that as null.

## Issues Encountered

- The interop script reruns one Gradle test class, which replaces the Gradle result files. The Gradle counts in this summary were read after a full run, before the script and again after the Task 4 verify command, with the same totals.
- A loose check for the upstream repository's name in the git remotes matched this project's own origin, whose name begins with it. The boundary check's own pattern, which excludes that case, matches nothing.

## User Setup Required

None for the automated work. The by-hand check in `android/DEVICE-GAP.md` needs a phone, the app built from this source, and an MCP client pointed at `vendor/fsb/mcp/build/index.js` with no flag. If a stock FSB install runs under the same account, read the state file paragraph in `docs/android-distribution.md` first.

## Threat Flags

None new. The diagnostics answer, the recents action, the pairing copy, the records, and the harness are in the plan's threat register (T-10-36 to T-10-43), and each mitigation is in place: the six fixed keys with the exact-set test, the redacted label, the blocked refusal, the protected-surface guard, the copy test, the allowed-files gate, the unchanged harness pins, the grep gates, the logged by-hand check, and the boundary check with its self-test. The new test file opens no surface. The shared state file with a stock install is older than this plan and is recorded as deferred item 6, not as a surface this plan introduced.

## Next Phase Readiness

- All six plans of Phase 10 are executed. The phase is not marked complete.
- For the code review: the session write-back (deferred item 1), the shared state file (deferred item 6), and the two service-level parts of the app shown by source text.
- For the verifier: OS-BASE and OS-RELAY are open with their reasons in `REQUIREMENTS.md`. Nine of eleven OS requirements are marked complete.
- For the owner: the by-hand check, the default-target decision, the roadmap marker, and whether the phone's pairing state should move to a file of its own.
- Session playback (Phase 9) merges from another workspace. This plan's Android edits are one new file, one function and one chain line in the service, one branch in the sink, and two lines of copy. `BridgeClient.kt` and `recording-tools.ts` were not touched, and nothing new names the two replay tools.

## Self-Check: PASSED

- The five created files, the changed documents, `android/DEVICE-GAP.md`, `deferred-items.md`, and this summary exist on disk.
- The six commits `56c2adf`, `8043296`, `e806bd0`, `bf15ea1`, `8380ef7`, and `04e804e` are in `git log`.
- This summary and `deferred-items.md` contain no emoji.
- Every test name quoted in the tables above and in `android/DEVICE-GAP.md` was matched against a passing line of the run.
