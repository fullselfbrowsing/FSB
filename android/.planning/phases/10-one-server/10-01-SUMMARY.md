---
phase: 10-one-server
plan: 01
subsystem: infra
tags: [fsb-mcp-server, vendoring, three-way-merge, modelcontextprotocol-sdk, ws, node-test]
one_liner: The vendored server is upstream fsb-mcp-server 0.95.0 at 1a9abc52 with our small edits merged back, the SDK pin check on 1.32.2, and a six-case hub test with a fake extension. The phone path is absent until 10-02 to 10-04.

requires:
  - phase: 08-wi-fi-pairing
    provides: lan-listener.ts, phone/lan-start.ts, pair --phone, and install --phone, all kept as they were
provides:
  - vendor/fsb/mcp on fsb-mcp-server 0.95.0 with upstream's per-session browser routing (browser-routing.ts, slots in bridge.ts)
  - upstream pins (SDK 1.32.2, ws 8.23.0, zod 3.25.76) with qrcode 1.5.4 and private true on top
  - boundary check and relay harness pin test on 1.32.2
  - bridge.ts stand-ins listeningPort and attachAuthenticatedDevice for plan 10-02 to replace
  - test/hub-stock.test.ts, which must pass unchanged at the end of plans 10-02 to 10-06
  - the red test list with the plan that closes each entry
affects: [10-02, 10-03, 10-04, 10-05, 10-06]

tech-stack:
  added: []
  patterns:
    - "Three-way merge per file with git merge-file: base 49d2421, ours 9ede202, theirs the read-only snapshot"
    - "Hub tests use a fake extension socket that sends mcp:extension-state as its first frame"

key-files:
  created:
    - vendor/fsb/mcp/test/hub-stock.test.ts
    - vendor/fsb/mcp/src/browser-routing.ts
    - vendor/fsb/skills/fsb/SKILL.md
    - vendor/fsb/scripts/stage-claude-skill.mjs
  modified:
    - vendor/fsb/mcp/package.json
    - vendor/fsb/mcp/package-lock.json
    - vendor/fsb/mcp/src/bridge.ts
    - vendor/fsb/mcp/src/index.ts
    - vendor/fsb/mcp/src/types.ts
    - vendor/fsb/mcp/src/bridge-auth.ts
    - vendor/fsb/mcp/src/phone/wording.ts
    - vendor/fsb/mcp/test/device-socket.test.ts
    - vendor/fsb/UPSTREAM.md
    - scripts/check-repo-boundary.mjs
    - deploy/fsb-server/test/wires.test.ts

key-decisions:
  - "runStdioServer keeps its flags parameter: the kept Wi-Fi listener block reads flags.phone and flags['no-lan'], and upstream's signature has no parameter"
  - "OS-BASE and OS-DIFF stay open: later plans share both, and OS-BASE includes the phone work"
  - "Until plan 10-03, run the whole vendored suite with --test-force-exit: a red test in lan-listener.test.ts leaves a hub open and the runner otherwise never returns"
  - "device-socket.test.ts turns the identify wait off, because 0.95.0 holds an extension socket until its first state frame"

patterns-established:
  - "A fake extension is a ws client with Origin chrome-extension://<32 letters a to p>, subprotocol fsb-ext-v1, and a state frame as its first frame"
  - "An ordering proof in hub tests is one ping and pong round trip on the socket, not a sleep"

requirements-completed: []

duration: 30min
completed: 2026-12-11
---

# Phase 10 Plan 01: Move the vendored server to 0.95.0 Summary

**The vendored server is upstream fsb-mcp-server 0.95.0 at 1a9abc52 with our small edits merged back, the SDK pin check on 1.32.2, and a six-case hub test with a fake extension. No phone can attach on this tree until plans 10-02 to 10-04 land.**

## Performance

- **Duration:** about 30 minutes of work. Wall clock was 3h 25m, because the run stopped on a usage limit for about three hours in the middle of Task 4, and ten minutes were spent waiting on a test process that never exited (see Red tests).
- **Started:** 2026-12-11T19:02:11Z
- **Completed:** 2026-12-11T22:27:41Z
- **Tasks:** 4 of 4
- **Files changed:** 108 (17,516 insertions, 3,433 deletions), almost all of it upstream text copied from the snapshot

## Accomplishments

- `vendor/fsb/mcp`, `vendor/fsb/scripts`, and `vendor/fsb/extension/ai/tool-definitions.js` are the snapshot's 0.95.0 files. `src/phone/`, `src/relay/`, `src/lan-listener.ts`, and `test/` were kept.
- `package.json` is upstream's text plus `"private": true` and `qrcode` 1.5.4. `package-lock.json` is upstream's lockfile plus the 29 entries of the qrcode tree, each at the version and integrity it had at 9ede202.
- Seven files merged with no conflict. `types.ts`, `index.ts`, and `package.json` were resolved as the plan states. `runtime.ts`, `agent-scope.ts`, `errors.ts`, `tools/manual.ts`, and `tools/read-only.ts` equal upstream byte for byte. `bridge.ts` is upstream plus 19 added lines.
- `skills/fsb/` was fetched read-only at the pinned commit, so the build script stays upstream text.
- `npm run build --prefix vendor/fsb/mcp` exits 0. No file under `src/phone` or `src/relay` needed a compile fix.
- `test/hub-stock.test.ts` shows stock hub behaviour with fake extension sockets: 6 of 6 pass, five repeat runs clean.

## Task Commits

1. **Task 1: Replace the vendored tree and take upstream's pins** - `b2bde96` (chore)
2. **Task 2: Fetch skills/fsb at the pinned commit and record the pin** - `3777cc7` (chore)
3. **Task 3: Re-apply the small edits and make the tree compile** - `1132dc7` (feat)
4. **Task 4: Stock hub test, the red list, and the plan gate** - `c226be1` (test)

No commit carries a Co-Authored-By trailer (`git log --format=%B 9ede202..HEAD | grep -c -i "co-authored-by"` prints 0). Nothing was pushed. No remote was added.

## Merge sides

- BASE is 49d2421. OURS is 9ede202: `git diff --quiet 9ede202 HEAD -- vendor/fsb scripts deploy android` exited 0 before the first edit, so no substitute commit was needed. THEIRS is `.context/one-server/upstream-fsb-1a9abc52/`.
- Conflict counts from `git merge-file` matched the plan's measurement exactly: none in `bridge-auth.ts`, `native-host/bootstrap.ts`, `screenshot-store.ts`, `errors.ts`, `queue.ts`, `tools/screenshots.ts`, `server.json`, `agent-bridge.ts`; one each in `index.ts`, `agent-scope.ts`, `tools/manual.ts`, `tools/read-only.ts`, `package.json`; two in `types.ts`; three in `runtime.ts`; six in `bridge.ts`.
- `package.json`: the merge dropped `"private": true`, because the base had it and upstream does not. It was put back by hand, as the plan states.
- `types.ts`: only `device?: string` on `MCPMessage` is ours. `DeviceCapability`, `DEVICE_CAPABILITIES`, and the `deviceCapabilities` field on `RelayHello` merged outside the conflict hunks and were removed by hand, as the plan states. `diff` against the snapshot shows one added line.
- `index.ts`: one conflict, in `runStdioServer`. Upstream's body was taken (`createRuntime` with a `WebSocketBridge` that has `daemonHealthPort`, `BrowserStdioTransport`). Our Wi-Fi listener block, its close in `shutdown`, `runPhonePair`, the async `runPair`, the `install --phone` branch, and the help lines came through the merge.

## Lockfile comparison

Output of the node one-liner that compares `node_modules/NAME` in our lockfile with the snapshot's, for each dependency in the snapshot's `package.json`:

```
SAME @modelcontextprotocol/sdk 1.32.2 sha512-SWsVtH/0vULSQStoZ6xxH2K09Li8fXYTMC64ZeogCdpZ3XSi1eCPOByV1OpuJxuI3OcmHhosDWYyii07tpPsLw==
SAME smol-toml 1.9.1 sha512-j7WyPdf0CJoutMzMoPLF/bVXHtKZIT9Rb4eGeEbWw8X2t5oirjPgpL+OpaENZrILYaXqYwnVH+qgUwVbl+pUJQ==
SAME strip-json-comments 5.0.3 sha512-1tB5mhVo7U+ETBKNf92xT4hrQa3pm0MZ0PQvuDnWgAAGHDsfp4lPSpiS6psrSiet87wyGPh9ft6wmhOMQ0hDiw==
SAME ws 8.23.0 sha512-wCkmX8QMOrKjgO8HW2WyDbTSGeqkocxgDzS9iR79rEAexty6/2qzilx3Ag8Tqf9ykop3irLKle0MtVn5qjVnoQ==
SAME yaml 2.8.3 sha512-AvbaCLOO2Otw/lW5bmh9d/WEdcDFdQp2Z2ZUH3pX9U2ihyUY0nvLv7J6TrWowklRGPYbB/IuIMfYgxaCPg5Bpg==
SAME zod 3.25.76 sha512-gzUt/qt81nXsFGKIFcC3YnfEAx5NkunCfnDlvuBSSFS02bcXu4Lmea0AFIUwbLWxWPx3d9p8S5QoaujKcNQxcQ==
upstream dependencies compared: 6, mismatches: 0
lock entries: ours 160, snapshot 131
added (29): node_modules/ansi-regex, node_modules/ansi-styles, node_modules/camelcase, node_modules/cliui, node_modules/color-convert, node_modules/color-name, node_modules/decamelize, node_modules/dijkstrajs, node_modules/emoji-regex, node_modules/find-up, node_modules/get-caller-file, node_modules/is-fullwidth-code-point, node_modules/locate-path, node_modules/p-limit, node_modules/p-locate, node_modules/p-try, node_modules/path-exists, node_modules/pngjs, node_modules/qrcode, node_modules/require-directory, node_modules/require-main-filename, node_modules/set-blocking, node_modules/string-width, node_modules/strip-ansi, node_modules/which-module, node_modules/wrap-ansi, node_modules/y18n, node_modules/yargs, node_modules/yargs-parser
removed (0):
changed version or integrity (0):
```

The install started from the snapshot's lockfile. No entry upstream locked changed. All 29 added entries have the version and integrity they had in the lockfile at 9ede202. The only package name typed by hand was `qrcode`.

## Outcome of the skills/fsb fetch

The fetch worked and the D-03 fallback was not used. The build script equals the snapshot's.

- Three GET listings with `gh api` on the contents API, each with `?ref=1a9abc52db57d1365b9d6318aa908f20d24afc82`: `skills/fsb`, `skills/fsb/.claude-plugin`, `skills/fsb/references`.
- Eleven GET downloads with `Accept: application/vnd.github.raw` and the same ref: `SKILL.md`, `USAGE.md`, `.mcp.json`, `.claude-plugin/plugin.json`, and seven files under `references/` (`capabilities-and-watchers.md`, `errors.md`, `multi-agent-contract.md`, `setup.md`, `site-traps.md`, `tools.md`, `vault-boundary.md`).
- Each name from a listing was rejected if it held a slash, a backslash, or began with two dots, each entry had to be of type file, and each write was checked to resolve inside `vendor/fsb/skills/fsb/`. None was rejected.
- The git blob hash of every downloaded file was computed locally and equals the hash in the listing.
- `find vendor/fsb/skills -type f` lists those eleven files and nothing else. `node scripts/check-repo-boundary.mjs` exits 0 with them in place.
- No clone, no remote, no other upstream path.

## Stock hub test

`vendor/fsb/mcp/test/hub-stock.test.ts` starts a hub with `new WebSocketBridge({ port: 0 })` and uses fake extension sockets only.

1. One extension attaches as one roster entry of kind chrome, with a key that matches `BROWSER_KEY_PATTERN` and the install id its state frame reported.
2. `mcp:get-tabs` with no browser reaches that socket with exactly the keys `id`, `type`, `payload` (no `browser`, no `device`), and a reply with the same id resolves the call.
3. A second socket with the same Origin and another install id is a second entry with another key, and a call that names that key reaches only the second socket.
4. A reply for that id from the first socket does not resolve the call. The second socket's reply does. The hub logs "Dropped a response from a browser that was not asked" once in this case.
5. A heartbeat `{type, ts}` is answered with `{type: 'mcp:pong', ts}`, one with a nonce is answered with the nonce, and the same frame with one extra key gets no answer.
6. `new WebSocketBridge({ host: '0.0.0.0' })` throws with code `BRIDGE_NON_LOOPBACK_BIND`.

"Reaches only" and "gets no answer" are shown without a sleep: the hub reads and writes each socket in order, so a ping and pong round trip on a socket proves that nothing else was written to it first.

## Red tests

The whole vendored suite was run once on the Task 3 tree, as the plan says, and did not return. `lan-listener.test.ts` finished its tests in 4.8 seconds and its process then stayed alive, so the runner waited on it. I stopped that one process by hand after ten minutes and the runner completed: 71 entries, 57 pass, 14 fail. The cause is the last red test in that file: `relay.requirePhoneDevice()` throws after a hub and a relay are connected and before the `try` that disconnects them. It is part of the red list, not a second problem.

**Until plan 10-03 lands, `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` does not return on this tree. Add `--test-force-exit`.** With that flag the suite returns in 5.4 seconds.

One of the 14 failures was outside the two D-07 classes and is fixed (see Deviations, item 2). The suite was then run a second time with `--test-force-exit`: **71 entries, 58 pass, 13 fail.** The 13 are below. Every one fails because it needs the phone path in `bridge.ts` (class A) or the removed `--phone` runtime (class B).

| File | Test | Fails because | Class | Closed by |
|------|------|---------------|-------|-----------|
| `vendor/fsb/mcp/test/lan-listener.test.ts` | a checked token is injected and a wrong token learns no other device id | the stand-in closes the socket, so no `agent:register` arrives | A | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | pair and auth complete over wss and the client sees the identity fingerprint | the stand-in closes the socket before `device:paired` | A | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | after a server restart the phone reconnects with its secret to the same certificate | same | A | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | a cable code is refused over the Wi-Fi listener and stays valid for the cable | `hub.hasAuthenticatedDevice` is gone | A | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | a bridge that never became the hub still delivers to a phone attached through the listener | `bridge.requirePhoneDevice` is gone | A | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | a bridge in relay mode delivers to its own phone and not to the hub | `relay.requirePhoneDevice` is gone. This is the test that leaves the hub open | A | 10-03 |
| `vendor/fsb/mcp/test/device-socket.test.ts` | authenticated device receives a server-stamped register and a snapshot | upstream's origin parser refuses `fsb-device://` at the upgrade | A | 10-04 |
| `vendor/fsb/mcp/test/device-socket.test.ts` | wrong secret receives no forward traffic and no other device id | same | A | 10-04 |
| `vendor/fsb/mcp/test/device-socket.test.ts` | device socket does not replace the chrome slot | `bridge.requirePhoneDevice` is gone | A | 10-04 |
| `vendor/fsb/mcp/test/pair-qr.test.ts` | a fake socket completes device:pair once and the secret authenticates a second socket | an Origin-less `device:pair` on the hub port is closed as a failed relay handshake | A | 10-04 |
| `vendor/fsb/mcp/test/phone-surface.test.ts` | --phone hides the ten tools and the later tools | `createRuntime({ phone: true })` no longer filters; `hover` is registered | B | 10-04 |
| `vendor/fsb/mcp/test/phone-surface.test.ts` | nearby phone tools enforce their argument shapes and preserve device refusals | `createRuntime({ phone: true })` registers upstream's `fill_credential` (`domain`, `tab_id`) | B | 10-04 |
| `vendor/fsb/mcp/test/queue-ownership.test.ts` | the file does not load, so none of its five tests run | it imports `dispatchManualAction`, our phone helper in `tools/manual.ts`, which D-06 returns to upstream text | B | 10-04 |

The five tests in `queue-ownership.test.ts` that did not run: "a mutation waits while get_page_snapshot does not", "a missing visual_reason or a bad client does not send", "the ninth claim is AGENT_CAP_REACHED and a lowered cap does not evict", "the ninth device register is not sent on the socket", "a window-handle tab shape passes through unchanged". I class the file under B because the missing export was a phone edit in a tool file. The plan's wording for class B is "the removed --phone runtime", so this is a judgement the verifier may want to check.

Relay harness, `node --import tsx --test deploy/fsb-server/test/*.test.ts`, run once after `npm ci --prefix deploy/fsb-server` (which changed no tracked file): **34 tests, 33 pass, 1 fail.**

| File | Test | Fails because | Class | Closed by |
|------|------|---------------|-------|-----------|
| `deploy/fsb-server/test/long-action.test.ts` | nearby stdio hides the three tools and the remote list advertises them | `createRuntime({ phone: true })` no longer hides `run_task` | B | 10-06 |

`the front door is mounted and the clone pin stays 1.32.2` in `wires.test.ts` passes in that run, and `wires.test.ts` loads on the moved tree.

Also broken until 10-04: `scripts/check-lan-interop.mjs`. It calls `bridge.requirePhoneDevice()` (line 46) and `bridge.hasAuthenticatedDevice()` (line 87). I read it and did not run it.

Green where the plan allowed red: `vendor/fsb/mcp/test/defects.test.ts` passes, 3 of 3.

## Verify commands and acceptance criteria

All were run again at HEAD (`c226be1`) after the last change.

| Task | Check | Result |
|------|-------|--------|
| 1 | Verify command | exit 0 |
| 1 | Kept paths unchanged against 9ede202 at the end of Task 1 (`b2bde96`) | exit 0. They changed later, by plan: Task 3 deleted `back-tool.ts` and its test and edited `wording.ts`; Task 4 added `hub-stock.test.ts` and edited `device-socket.test.ts` |
| 1 | `package.json` holds the five named strings | each found once |
| 1 | Lockfile version and integrity for upstream's six dependencies | 6 compared, 0 mismatches |
| 1 | `check-repo-boundary.mjs` has 1.32.2 and not 1.29.0 | 3 and 0 |
| 1 | `wires.test.ts`: 1.32.2 twice, 1.29.0 never, two changed lines | 2, 0, numstat 2 and 2 |
| 1 | No `vendor/fsb/.git`, no remote naming the upstream repository | exit 0, 0 lines |
| 1 | `browser-routing.ts` equals the snapshot's | exit 0 |
| 2 | Verify command | exit 0 |
| 2 | Skill files present and build script equals the snapshot's | 4 of 4 named files, 7 reference files, equal |
| 2 | No file outside `vendor/fsb/skills/fsb/` or beyond the named ones | 0 unexpected, 11 total |
| 2 | `UPSTREAM.md` has 0.95.0 and the previous pin | both found |
| 3 | Verify command, including the build | exit 0 |
| 3 | `bridge.ts` against the snapshot | 19 added lines, 0 removed or changed |
| 3 | Old phone names in `bridge.ts` outside comments | 0 |
| 3 | `bridge.ts` holds the four named strings | found |
| 3 | `setPhoneWording` or `phoneWordingEnabled` in `wording.ts`, `errors.ts`, `runtime.ts` | 0 |
| 3 | `types.ts`: `device?: string`, `browser?: string`, no `deviceCapabilities` | 1, 2, 0 |
| 3 | No change to `src/relay`, `lan-listener.ts`, `recording-tools.ts`, `phone-surface.test.ts` since 9ede202 | prints nothing |
| 3 | `HOME=$(mktemp -d) node vendor/fsb/mcp/build/index.js pair --phone --usb` | exit 0, 51 QR rows, "expires in 60 seconds" once, nothing on stderr |
| 4 | Verify command | exit 0: build, 31 of 31 tests in the five named files, boundary check, self-test |
| 4 | `hub-stock.test.ts` has six tests and the four named strings | 6, found |
| 4 | `browserRoster()` outside comments | 0 |
| 4 | `fsb-device`, `android`, or `phone` outside comments | 0 |
| 4 | Pin test passes in the harness run | passes |
| 4 | Red tests section names each failing test and its closing plan | this file |
| 4 | Digest of `.context/one-server/` | `781b4314766beb8a6d65a9af98f02ce476fefe39` before the first edit and after the last, 171 files |
| 4 | Co-Authored-By count in `9ede202..HEAD` | 0 |
| Plan | `cmp` of `runtime.ts`, `tools/manual.ts`, `tools/read-only.ts` against the snapshot | exit 0 for each |

## Files Created/Modified

- `vendor/fsb/mcp/**` (outside `src/phone`, `src/relay`, `src/lan-listener.ts`, `test`) and `vendor/fsb/scripts/**` - the snapshot's files. Two files upstream no longer has were deleted: `mcp/assets/fsb_logo_dark.png` and `scripts/parse-research-logs.js`.
- `vendor/fsb/mcp/package.json`, `package-lock.json` - upstream's pins, qrcode 1.5.4, private true.
- `vendor/fsb/mcp/src/bridge.ts` - upstream plus `listeningPort()` and the `attachAuthenticatedDevice()` stand-in.
- `vendor/fsb/mcp/src/index.ts`, `types.ts` - merged and resolved.
- `vendor/fsb/mcp/src/bridge-auth.ts`, `native-host/bootstrap.ts`, `screenshot-store.ts`, `queue.ts`, `tools/screenshots.ts`, `agent-bridge.ts`, `server.json` - merged with no conflict.
- `vendor/fsb/mcp/src/phone/wording.ts` - the global toggle is gone; `phoneDisconnectedWording` stays.
- `vendor/fsb/mcp/src/phone/back-tool.ts`, `test/back-tool.test.ts` - deleted.
- `vendor/fsb/mcp/test/hub-stock.test.ts` - new.
- `vendor/fsb/mcp/test/device-socket.test.ts` - one bridge option (Deviations, item 2).
- `vendor/fsb/skills/fsb/` - eleven fetched files.
- `vendor/fsb/UPSTREAM.md` - the new pin, the previous pin, the skills note, and the rule against pushing the tree upstream.
- `scripts/check-repo-boundary.mjs` - the SDK pin, its message, and the self-test fixture read 1.32.2.
- `deploy/fsb-server/test/wires.test.ts` - the pin test's name and its one assertion read 1.32.2.

## Decisions Made

- `listeningPort()` reads the hub's HTTP server and returns 0 when it is not listening, as the plan's interface states. Upstream's private `_activePort()` returns the configured port in that case and is untouched.
- The stand-in takes the socket type `bridge.ts` already uses for server-side sockets (`WsWebSocket`, the `ws` class).
- OS-BASE and OS-DIFF are left open and `requirements-completed` is empty, following 08-01. Both are shared with later plans, OS-BASE's text includes the phone work, and OS-DIFF is about the tree at the end of the phase.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `runStdioServer` keeps its `flags` parameter**
- **Found during:** Task 3
- **Issue:** The plan says to take upstream's signature and body and also to keep the Wi-Fi listener block under `flags.phone === true && flags['no-lan'] !== true`. Upstream's signature is `runStdioServer()`, so that block would not compile, and `main` passes `flags`.
- **Fix:** The signature is ours, `runStdioServer(flags: Record<string, FlagValue> = {})`. The body is upstream's, with `createRuntime` called with upstream's arguments and no phone option.
- **Files modified:** `vendor/fsb/mcp/src/index.ts`
- **Verification:** The build passes. `help` and `pair --phone --usb` on the built CLI behave as before.
- **Committed in:** `1132dc7`

**2. [Rule 1 - Bug] A browser test failed for a reason outside the two red classes**
- **Found during:** Task 4, in the whole-suite run
- **Issue:** `device-socket.test.ts`, "chrome socket uses the extension slot and a second chrome socket replaces only that slot", failed at `extensionConnected` straight after the socket opened. 0.95.0 holds an extension socket until its first `mcp:extension-state` frame or a 4 second timer; 0.11.5 attached it at once. The sockets in that file send no state frame. This is neither the phone path nor the `--phone` runtime, so the plan requires a fix here.
- **Fix:** That file's `withBridge` passes `extensionIdentifyTimeoutMs: 0`, upstream's own option for attaching at once. Three lines, one of them code. The test's assertions are unchanged.
- **Files modified:** `vendor/fsb/mcp/test/device-socket.test.ts`. The file is not in the plan's `files_modified`. Plan 10-04 rewrites it.
- **Verification:** The test passes. The file's other three passing tests still pass and its three red tests fail for the same reasons as before.
- **Committed in:** `c226be1`

### Other departures

**3. The whole vendored suite was run twice, not once.** The first run hung as described under Red tests and one process was stopped by hand. The second run, with `--test-force-exit`, was made after the fix in item 2 so the red list describes the committed tree. `lan-listener.test.ts` and `device-socket.test.ts` were also each run once alone to confirm the cause and the fix. Both whole-suite outputs and the harness output are saved in a scratch directory outside the repository.

**4. Requirements were not marked complete.** `execute-plan.md` says to mark the plan's requirements. OS-BASE and OS-DIFF are not finished by this plan, so `requirements.mark-complete` was not run and REQUIREMENTS.md is unchanged.

**5. STATE.md and ROADMAP.md were updated by this executor.** `execute-plan.md` skips those steps when `.git` is a file, which it is in this workspace. The orchestrator ran this plan as a sequential executor and asked for the updates.

**6. Task 1 staged 94 paths from a list.** The paths came from `git status --porcelain`, were checked to lie under `vendor/fsb/`, `scripts/check-repo-boundary.mjs`, or `deploy/fsb-server/test/wires.test.ts`, and were passed to `git add --pathspec-from-file`. No `git add -A` and no `git add .` was used.

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 bug), 4 other departures.
**Impact on plan:** The plan's intent holds. Stock upstream source is untouched outside the stated edits. One test file outside `files_modified` changed by one option.

## Known Stubs

- `vendor/fsb/mcp/src/bridge.ts`, `attachAuthenticatedDevice`: the D-07 stand-in. It throws unless the identity is authenticated, otherwise closes the socket with 1013 and the reason "phone slot not available". It sends nothing and registers nothing. Plan 10-02 replaces it.
- What that means on this tree, between this plan and 10-02 to 10-04:
  - Over Wi-Fi, `lan-listener.ts` still spends a scanned code and writes a binding to `bridge-auth.json` before it calls the stand-in. The socket is then closed and no `device:paired` frame is sent, so the phone never gets its secret. Each attempt leaves a binding no phone holds.
  - Over USB, a socket with Origin `fsb-device://...` is refused at the upgrade with 403, and an Origin-less `device:pair` is closed with 1008.
  - `--phone` on the running server only opens the Wi-Fi listener. The tool list is upstream's whole list. The help text still describes phone mode; plan 10-05 changes it.

## Issues Encountered

- `npm install --prefix vendor/fsb/mcp` reports four advisories on upstream's own pins: `zod` 3.25.76 (high), `@modelcontextprotocol/sdk` 1.32.2 through `@hono/node-server` (two, moderate), and `esbuild` through the dev dependency `tsx` (low). `npm ci --prefix deploy/fsb-server` reports one (high). Nothing was changed: D-04 fixes the vendored pins at upstream's, and the harness's pins are not this plan's to move. The owner may want to look at the zod advisory.
- The root `node_modules/` holds one symlink, `tsx`, pointing into `vendor/fsb/mcp/node_modules`. It predates this plan and is why `node --import tsx` works from the repository root once the vendored install exists.

## User Setup Required

None - no external service configuration required.

## Threat Flags

None beyond what upstream 0.95.0 itself brings. The fetched `.mcp.json` and `plugin.json` are data the build copies into `build/skills/fsb/`; nothing in this repository reads them as configuration.

## Next Phase Readiness

- Plan 10-02 can start: `browser-routing.ts` and upstream's slot code are in place, and the two stand-ins mark where the phone slot goes.
- `hub-stock.test.ts` must pass unchanged at the end of every later plan.
- Run the vendored suite with `--test-force-exit` until 10-03.
- Plans 10-02 and 10-03 re-state in their summaries which of the red tests are still red.

## Self-Check: PASSED

- Created and modified files named above exist on disk (13 checked).
- Commits `b2bde96`, `3777cc7`, `1132dc7`, `c226be1` exist.
- Key links hold: `lan-listener.ts` calls `attachAuthenticatedDevice`, `check-repo-boundary.mjs` holds 1.32.2, `package.json` names `stage-claude-skill`, `browser-routing.ts` holds `pickDefaultBrowser`.

---
*Phase: 10-one-server*
*Completed: 2026-12-11*
