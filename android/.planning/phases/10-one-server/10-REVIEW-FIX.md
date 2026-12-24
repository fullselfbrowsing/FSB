---
phase: 10-one-server
fixed_at: 2026-12-12T15:10:00Z
review_path: .planning/phases/10-one-server/10-REVIEW.md
iteration: 1
fix_passes: 3
findings_in_scope: 51
fixed: 46
skipped: 5
status: partial
---

# Phase 10: Code Review Fix Report

**Fixed at:** 2026-12-12
**Source review:** .planning/phases/10-one-server/10-REVIEW.md
**Iteration:** 1, in three fix passes

## Summary

Every critical and warning finding of the review is fixed: 5 of 5 critical, 22 of 22 warnings. Of the 21 info items, 16 are fixed (IN-04 only in part) and 5 are left with a reason. Three items found during the fixes are fixed as well: X-01 and X-02 (sockets held with no error listener, found by pass 1) and X-03 (a test that made the built CLI probe the real port 7227, found by pass 3 and fixed by the orchestrator). The fixes ran as three fixer passes on separate files, one after another, on this branch, with no worktree. The second pass stopped at a usage limit and a new fixer finished it from the commits and working-tree edits it left.

CR-02 was the one finding the reviewer left to the owner. Under the run's standing instruction the recommended fix was taken and recorded as decisions D-51 to D-55 in 10-CONTEXT.md: the cable link no longer tunnels the hub port. `adb reverse tcp:7225 tcp:7228` points the phone at a loopback listener that takes only a phone, so no app on the phone can reach the hub's relay role. This departs from the approved plan's `adb reverse tcp:7225 tcp:7225`.

| Finding | Severity | Status | Commits |
|---|---|---|---|
| CR-01 | critical | fixed | d484051 |
| CR-02 | critical | fixed (D-51 to D-55) | 28c3905, e732131, 7c3907d |
| CR-03 | critical | fixed | 47b6a0d |
| CR-51 | critical | fixed | 0909c27 |
| CR-52 | critical | fixed | 0adfe8e |
| WR-01 | warning | fixed | 37ddc77 |
| WR-02 | warning | fixed | a3f0b53 |
| WR-03 | warning | fixed | 398c6b1 |
| WR-04 | warning | fixed | 187b137 |
| WR-05 | warning | fixed | 84c3b0a |
| WR-06 | warning | fixed | 33d8ff7, a49dcf4 |
| WR-07 | warning | fixed | 322692a |
| WR-08 | warning | fixed (test only) | 0de1026 |
| WR-51 | warning | fixed | 40e4e8a |
| WR-52 | warning | fixed | a8974b7 |
| WR-53 | warning | fixed | 7e2f170 |
| WR-54 | warning | fixed | 1d3e1f8 |
| WR-55 | warning | fixed | 2ece005 |
| WR-56 | warning | fixed | 11e26a8 |
| WR-57 | warning | fixed | d764f5f |
| WR-58 | warning | fixed, one part left (see pass 3) | 1bf7271 |
| WR-59 | warning | fixed | 954d2a6 |
| WR-60 | warning | fixed | f8f6aa1 |
| WR-61 | warning | fixed | 0adfe8e, e1fc330 |
| WR-62 | warning | fixed | 2b9be42 |
| WR-63 | warning | fixed | f072ac6 |
| WR-64 | warning | fixed (docs) | 4a54f6f |
| IN-01 | info | fixed | 2add154 |
| IN-02 | info | fixed | b797d19 |
| IN-03 | info | fixed | b067bea |
| IN-04 | info | partly fixed: log line only, 16 MiB first-frame limit unchanged | f89a182 |
| IN-05 | info | left: decision D-18; with CR-02 fixed no app on the phone can read the roster | - |
| IN-06 | info | fixed | df1f95a |
| IN-07 | info | left: the fix edits test/phone-surface.test.ts, owned by the session playback workspace | - |
| IN-51 | info | fixed | 43400d3 |
| IN-52 | info | fixed | c69eea4 |
| IN-53 | info | fixed | 97fb01a |
| IN-54 | info | fixed | f1d8d71 |
| IN-55 | info | fixed | 2fa6b14 |
| IN-56 | info | fixed | e37fd4d |
| IN-57 | info | fixed | 35c2f7c |
| IN-58 | info | fixed, then reverted to the approved plan's copy (D-57) | 3ee9a28, 1c303e4 |
| IN-59 | info | left: same as IN-05 | - |
| IN-60 | info | fixed | 281affe |
| IN-61 | info | fixed | 5aa8dff |
| IN-62 | info | left: server.json remote predates this phase | - |
| IN-63 | info | fixed | 5ee419e |
| IN-64 | info | left for a device: by-hand check added to DEVICE-GAP.md | 9c7c17c |
| X-01 | found in pass 1 | fixed | c47d16b |
| X-02 | found in pass 1 | fixed | d0c7f0e |
| X-03 | found by the orchestrator | fixed | b148ca7 |

## Orchestrator fixes after the three passes

- **X-03, `b148ca7`.** The pairing CLI test in `pair-qr.test.ts` starts the CLI, which looked for the Wi-Fi listener on `127.0.0.1:7227` about a dozen times per run. The shared helper `test/bridge-test-home.ts`, which every test and every CLI child a test starts loads first, now refuses a dial to ports 7225 to 7228 at once and fails a listen on one as a port in use. New test `test/port-guard.test.ts` (3 tests) keeps the guard honest, including that a system-picked port still works.
- **WR-06 follow-up, `a49dcf4`.** `scripts/check-lan-interop.mjs` checked the Wi-Fi round trip with `mcp:ping`, which upstream never sends to a browser and which pass 1's WR-06 allowlist now refuses to write to a phone, so the check failed. It now asks `mcp:get-diagnostics`, the question `list_browsers` asks a phone, and the JVM `LanInteropTest` answers it through a stand-in diagnostics handler. The allowlist stays as pass 1 made it.

- **After verification, `a403c34` and `1c303e4`.** Verification named three departures recorded only in this report. `rosterForCall` moved from `agent-bridge.ts` to `src/phone/call-roster.ts` (D-56), and IN-58's copy change was reverted because the approved plan names the pairing screen's copy (D-57). See 10-VERIFICATION.md, "Resolution of the departures".

## Final results (run by the orchestrator at `a49dcf4`)

| Check | Result |
|---|---|
| `npm run build --prefix vendor/fsb/mcp` | exit 0 |
| `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` | 422 tests, 42 suites, 422 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo; exits by itself in about 11 s |
| `node --import tsx --test deploy/fsb-server/test/*.test.ts` | 34 tests, 34 pass, 0 fail, 0 skipped |
| `node scripts/check-repo-boundary.mjs` and `--self-test` | exit 0, exit 0 |
| `node android/check-forbidden.mjs` | exit 0 |
| `./gradlew :app:testDebugUnitTest :app:lintVitalRelease` | exit 0; 23 result files, 120 tests, 0 failures, 0 errors, 1 skipped (LanInteropTest, which runs only under the interop script) |
| `node --import tsx scripts/check-lan-interop.mjs` | exit 0: the Kotlin client refused a wrong fingerprint, paired with the real TLS listener on this computer's private address at a system-picked port, reconnected with its stored secret and answered a request; the code was spent once |
| `cmp` against the upstream snapshot | `bridge-auth.ts`, `native-host/bootstrap.ts`, `tools/manual.ts`, `tools/read-only.ts`, `tools/annotations.ts` byte-equal; `runtime.ts` upstream plus 4 added lines |
| Protected files | `phone/recording-tools.ts`, `test/phone-surface.test.ts`, `test/hub-stock.test.ts` unchanged |
| Commit messages since the review | no Co-Authored-By or Generated-with line, no non-ASCII character |
| Real `~/.fsb` | not written: `bridge-auth.json` keeps its Dec 11 03:02 time, and there is no `phone-auth.json` or `phone-auth.lock` |

Not run: no MCP server, Android app, emulator or adb was started, and no real stock FSB server was run beside this build. The by-hand checks are in `android/DEVICE-GAP.md`.

## Fix pass 1 of 3, as its fixer reported it

### Phase 10: Code Review Fix Report, part 1 of 3

**Fixed at:** 2026-12-12T06:43:05Z
**Source review:** .planning/phases/10-one-server/10-REVIEW.md
**Iteration:** 1
**Pass:** 1 of 3. This pass covers CR-01, CR-03 and WR-01 to WR-08. CR-02 and every finding numbered 51 or higher belong to passes 2 and 3 and were not touched.

**Summary:**
- Findings in scope: 10
- Fixed: 10
- Skipped: 0
- Optional findings: IN-04 fixed in part, IN-01 and IN-06 not done (reasons below)

**How the work was done:**
- In place on branch `LakshmanTurlapati/lakshmanturlapati/one-server-phone-as-browser`, on top of `422a7e7`. No worktree, no new branch, no merge, nothing pushed.
- One commit per finding, eleven commits, `d484051` to `f89a182`. No commit carries a `Co-Authored-By` trailer or a "Generated with" line.
- Each fix has a test that was run against the code with the fix taken out and failed there. The method was to reverse the uncommitted source change with `git apply -R`, run the test, and apply the change again. Where a test is a guard that passes either way, this report says so.
- "Fixed: requires human verification" marks a fix that changes a condition or how state is kept. The syntax and the tests pass; the judgment in it should be read by a person.

#### Fixed Issues

##### CR-01: An unauthenticated peer on the Wi-Fi listener can end the server process with one frame

**Status:** fixed
**Commit:** d484051
**Files modified:** `vendor/fsb/mcp/src/lan-listener.ts`, `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/protocol-error.test.ts` (new file)
**Applied fix:** `LanListener._hold` now registers an `error` listener as its first statement and terminates the socket. In `bridge.ts`, the Origin-less branch of `_handleNewConnection` registers an `error` listener before anything else and terminates the socket unless it has since become a registered relay, which has its own listener.
**Covering test:** `protocol-error.test.ts`, suite "a frame that breaks the protocol", four tests. Each sends an unmasked client frame over a raw TCP socket to a listener on port 0 of 127.0.0.1. Without the fix three of the four fail with `RangeError: Invalid WebSocket frame: MASK must be set` as an uncaught exception: the Wi-Fi listener before any proof, the Wi-Fi listener after a refused pairing code, and the hub port with no Origin. The fourth, a phone that paired on the hub port, passes either way and is a guard for the listener `_attachDevice` already had.
**Different from the review:** nothing.

**Survey of every other place a `ws` socket is held without an `error` listener.** This was asked for with the finding.

In `bridge.ts` after this fix:
- `_holdDeviceCandidate` has one.
- `_attachDevice` adds one if the socket has none.
- `_registerRelayClient` adds one after the hello.
- The relay's own `hubConnection` has one.
- Two spots are upstream's text, are the same in the upstream snapshot, and were left as they are. Both were read and not run.
  - `_handleNewConnection` closes with 1008 when a socket has no recorded metadata. Every accepted socket has metadata, so this is a guard that should not be reached.
  - `_acceptExtensionSocket` calls `_refuseExtension` and returns when all 16 browser slots are taken (attached or waiting to be named), before its `error` listener is attached. A socket that is closing still raises `error` for a frame that breaks the protocol; the second CR-01 test shows that for the Wi-Fi listener. So a socket with an Origin the upgrade accepted, refused at the slot limit, can still end the process with one such frame. It is reachable on loopback only, which includes apps on a phone through `adb reverse` (CR-02). A phone takes a slot, so this phase makes the limit one step easier to reach, but the defect is upstream's and is there with no phone attached. One added line at the top of `_acceptExtensionSocket` would close it. It was not added because the brief for CR-01 asked for the survey to be reported, and the line changes what upstream does at its own limit.

Outside this phase's change and outside this pass, found by reading and not fixed and not run:
- `vendor/fsb/mcp/src/relay/device-hub.ts`, `bindDeviceSocket` (line 137) and `attach` (line 110), register `message` and `close` listeners and no `error` listener.
- `deploy/fsb-server/src/device-socket.ts` hands `bindDeviceSocket` a raw socket from `new WebSocketServer({ noServer: true })`.
- A search of `vendor/fsb/mcp/src/relay` and `deploy/fsb-server/src` finds no `error` listener on a device socket. The only match is `server.once('error', reject)` in `harness.ts`, which is the HTTP server.
- This is the same class of defect as CR-01, on the relay that faces the internet. It was last changed in Phase 4 (`82cc12a`). It needs its own finding.

##### CR-03: The agent cap does not hold across a phone reconnect, and places claimed by sessions that end are never given back

**Status:** fixed: requires human verification
**Commit:** 47b6a0d
**Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/src/phone/ownership-cap.ts`, `vendor/fsb/mcp/src/types.ts`, `vendor/fsb/mcp/test/phone-relay.test.ts`, `vendor/fsb/mcp/test/phone-slot.test.ts`
**Applied fix:** both halves.
- A frame for a phone whose `payload.agentId` holds no place against that phone's slot is answered `AGENT_NOT_REGISTERED` and nothing is written to the phone. The hub's own caller gets it as a result (`{ success: false, error, errorCode, code }`), a relay gets it as `mcp:error`. The existing single retry in `sendAgentScopedBridgeMessage` then registers again, under the cap. `agent-bridge.ts` was not changed for this.
- `ExtensionSlot.agentIds` is now a `Map<string, AgentPlace>` that records who registered each agent (`'local'` or the relay's id) and when it last sent a frame.
- When a relay disconnects, and when the hub closes its sockets, the places that relay's sessions held are given back. The phone stays attached.
- When a registration would be refused by the cap, places whose agents have sent nothing for the idle time are given back first and the claim is tried once more. The idle time is `AGENT_IDLE_RELEASE_MS`, ten minutes, in `ownership-cap.ts`, and can be set with the new `BridgeOptions.phoneAgentIdleMs`. An agent that is quiet keeps its place while the cap has room. The one call that can run for ten minutes, `run_task`, is not offered on a phone, so the idle time does not catch a call in flight.
**Covering test:** `phone-relay.test.ts`, suite "an agent's place against a phone", six tests. Five fail without the fix. The sixth, "an agent that is quiet keeps its place while the cap has room", is a guard.
**Existing tests changed, and why:** three tests sent a frame with `agentId: 'agent-1'` that had never been registered, which is the defect itself. They now register an agent first and send that id. No assertion was removed or weakened. They are "a vault fill reaches the phone with the tool's own arguments and nothing the server added" and "an action keeps the agent it was sent for" in `phone-slot.test.ts`, and "a vault fill forwarded for a relay reaches the phone with the tool's own arguments only" in `phone-relay.test.ts`.
**Different from the review:** nothing in substance. Two limits to know:
- A place is found by its id alone. Which connection registered it decides only when it is given back. If a relay registers an id a local session already holds, the place becomes that relay's and goes when the relay goes; the local session is then told `AGENT_NOT_REGISTERED` once and registers again.
- The idle release runs only when the cap is reached, not on a timer.

##### WR-01: Behind a hub that sends no roster, a phone attaching to this process makes that hub's browser unreachable

**Status:** fixed: requires human verification
**Commit:** 37ddc77
**Files modified:** `vendor/fsb/mcp/src/agent-bridge.ts`, `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/phone-relay.test.ts`
**Applied fix:** the bridge has a new getter, `hubTakesNoBrowser`, true when this process relays through a connected hub that sent no roster. `agent-bridge.ts` has a new `rosterForCall`, used where `routeBrowserCall` read the roster. Behind such a hub a call is resolved against the phones only when it is tied to one: by the name it gives, by its tab, by where the session is, or by where the client was configured to start. Any other call is resolved with no roster, which is upstream's branch for a hub from before the roster, so the hub's browser takes the unnamed frame as it always has. If that hub says it has no browser, the phones are all there is and the call is told so.
**Covering test:** `phone-relay.test.ts`, "behind a hub that sends no roster a session with a phone of its own still reaches that hub's browser, and the phone when the call is tied to it" fails without the fix with the symptom the review describes. "behind a hub that sends no roster and says it has no browser, a call that names none is told only the phone is there" is a guard.
**Different from the review, and why:** the review's fix keeps `browserRoster` null behind such a hub. That was not done. `agent-scope.ts` registers an agent by name only when `browserRoster` is not null; with a null roster it would register unnamed at the old hub, and after CR-03 every call to the phone would then be answered `AGENT_NOT_REGISTERED`. A null roster would also hide the phone from `isConnectedTo` and from `tools/browsers.ts`, which this pass may not edit. So the roster still lists the phone, and the choice is made per call. One upstream line in `agent-bridge.ts` changed: `const roster = rosterOf(bridge);` became the call to `rosterForCall`.
**Left as it is:** `list_browsers` behind such a hub still lists only the phone. `bridge.hubTakesNoBrowser` is there for a later pass to use in `tools/browsers.ts`.

##### WR-02: A call in flight to a phone this process holds is failed when the hub connection changes, though the phone's socket is untouched

**Status:** fixed: requires human verification
**Commit:** a3f0b53
**Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/phone-relay.test.ts`
**Applied fix:** a new `_setAsideHeldPhoneCalls` takes the calls in flight to a phone this process holds out of `pendingRequests`, `progressListeners` and `messageOrigin`, and returns the step that puts them back. It is used around upstream's reject-all code in `_abandonHub` and in the relay's handler for a lost hub connection, so upstream's lines there are unchanged and only the calls the hub was carrying are failed. In `_takeOverHub` the held ids are removed from `retiredRequestIds`, so the phone's answer is not thrown away as belonging to the old hub.
**Covering test:** four tests in `phone-relay.test.ts`, all of which fail without the fix:
- "a hub that loses its listener keeps a phone on the Wi-Fi listener..." (body changed)
- "a call in flight to the relay's own phone goes on when the hub connection drops, and the phone's answer settles it" (renamed)
- "a call in flight to a held phone goes on when this process takes the hub port over, and the old hub going does not fail it" (replaces a white-box test)
- "when the hub is lost a relay fails the call the hub was carrying and keeps the one to its own phone" (new)
**Existing tests changed, and why:** three tests asserted the defect. The first asserted the held call was rejected; it now asserts that call resolves and that the calls to the cable phone and to the browser are rejected. The second was named "...is rejected when the hub connection drops, leaves nothing behind, and the next call resolves". The third, "a call to a held phone that fails with a retired hub connection leaves no route behind", tested the cleanup after a rejection that no longer happens.
**Different from the review:** nothing.

##### WR-03: A pairing is stored with no phone holding it; on the Wi-Fi listener a full hub makes this certain

**Status:** fixed
**Commit:** 398c6b1
**Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/src/lan-listener.ts`, `vendor/fsb/mcp/test/phone-slot.test.ts`
**Applied fix:**
- The bridge has a new public `hasRoomForNewDevice()`. The Wi-Fi listener asks it before `consumePairingToken` and closes with 1013 when the hub is full, so the code is not spent.
- `attachAuthenticatedDevice` now returns whether it attached. Its `{ authenticated: true, deviceId }` argument is unchanged.
- On both paths (`_acceptDevicePair` on the hub port, `LanListener._handleFirst`), the binding just made is removed when the attach fails, when the socket is no longer open, or when the `device:paired` send reports an error. The removal goes through `updatePhoneAuthState`, does nothing if the binding is not stored, and never throws.
**Covering test:** three tests in `phone-slot.test.ts`, all of which fail without the fix: "a full hub turns a new pairing on the Wi-Fi listener away with 1013, with its code unspent and no binding stored", and one each for the Wi-Fi listener and the hub port, "a pairing ... whose socket ... is turned away, or that dies before it is told its secret, leaves no binding". The last two replace the attach step on the instance to force the failure.
**Different from the review:** the removal helper `_forgetUnheldBinding` exists twice, once in `bridge.ts` and once in `lan-listener.ts`, each private. A shared copy belongs in `phone/phone-auth.ts`, which this pass may not edit. `phone/pair-qr.ts` was not needed and was not edited.

##### WR-04: A failed write of the phone pairing file during pairing is an uncaught exception

**Status:** fixed
**Commit:** 187b137
**Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/src/lan-listener.ts`, `vendor/fsb/mcp/test/phone-slot.test.ts`
**Applied fix:** both calls to `consumePairingToken` are inside a try. On a throw the socket is closed with 1011 "Pairing could not be stored" and one line is logged with the same words. The line names no code and no device.
**Covering test:** `phone-slot.test.ts`, "a pairing whose binding cannot be written closes that socket with 1011, on the hub port and on the Wi-Fi listener, and the server goes on". The test makes the write fail by replacing `fs.openSync` for the pairing file's temporary name, because the writer sets the directory's mode itself and a read-only directory does not stop it. Without the fix the test fails with an uncaught `ENOSPC`.
**Different from the review:** nothing.

##### WR-05: With only a phone attached the hub reports an extension as connected

**Status:** fixed: requires human verification
**Commit:** 84c3b0a
**Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/src/diagnostics.ts`, `vendor/fsb/mcp/test/phone-relay.test.ts`
**Applied fix:** `topology.extensionConnected` in hub mode is now whether a default slot exists, which is the same answer the hub already gives its relays. `waitForExtensionConnection` in `diagnostics.ts` reads `bridge.topology.extensionConnected` in place of `bridge.isConnected`. `isConnected` itself is unchanged and still counts a phone, so a call that names a phone is still taken.
**With no phone attached:** a hub's flag was true exactly when it held a slot, and a hub that holds a slot and no phone has a default slot, so the answer is upstream's. `hub-stock.test.ts` passes unchanged.
**Covering test:** `phone-relay.test.ts`, "a phone is not reported as an extension: the hub and its relay both say none is connected until a browser attaches". It fails with the whole fix reversed and also with only the `diagnostics.ts` change reversed. No existing test asserted the defect.
**Different from the review, and why:**
- The review's fix covers hub mode. The relay-mode half is added here: a relay's flag is also false when its hub's roster lists phones and nothing else. The CLI commands in the review's own scenario usually run as relays of a hub that is already there, so without this half they would still report an extension.
- `diagnostics.ts` was byte-equal to upstream before this pass and now differs by two expressions and a comment. It is not on the list of files that must stay byte-equal.

##### WR-06: Which message types a phone may be sent is enforced only in `agent-bridge.ts`

**Status:** fixed
**Commit:** 33d8ff7
**Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/src/phone/adapt.ts`, `vendor/fsb/mcp/src/client-inventory.ts`, `vendor/fsb/mcp/test/phone-relay.test.ts`, `vendor/fsb/mcp/test/phone-adapt.test.ts`
**Applied fix:**
- `phone/adapt.ts` exports a new `phoneFrameRefusal(type, payload)`. It returns null for `mcp:get-diagnostics`, for a type in `PHONE_TOOLS`, and for a type whose tool the adapter advertises on a phone. For anything else it returns the adapter's own `TOOL_NOT_ON_PHONE` refusal.
- `_preparePhoneSend`, the one gate every frame to a phone goes through, asks it. A refused frame is answered as a result to the hub's own caller and as `mcp:error` to a relay, and nothing is written to the phone.
- `client-inventory.ts` takes phone keys out of the list it pushes to and pushes to no one when none is left. Lines were added and none of upstream's were changed.
**Covering test:** `phone-relay.test.ts`, suite "what a phone may be sent, whoever sends it", two tests, and `phone-adapt.test.ts`, "the answer the bridge asks for each frame is the adapter's own...". All three fail without the fix. The inventory test also fails with only the `client-inventory.ts` change reversed. It injects a fake `execFile` and a fake platform resolver through the module's own test hook, so it runs no program and examines no file. No existing test asserted the defect.
**Different from the review:** nothing. Three effects to know:
- `client-inventory.ts` was byte-equal to upstream and now has eight added lines.
- A `doctor --browser android` probe of a type outside the allowlist, such as `mcp:get-config`, is now answered `TOOL_NOT_ON_PHONE` by the bridge.
- A relay built from another version can still register an agent before it sends a frame that is then refused. That place is given back when the relay closes or goes idle (CR-03).

##### WR-07: With a phone attached, no browser is ever marked as last focused

**Status:** fixed
**Commit:** 322692a
**Files modified:** `vendor/fsb/mcp/src/agent-bridge.ts`, `vendor/fsb/mcp/test/phone-routing.test.ts`
**Applied fix:** the roster handed to `lastFocusedBrowser` leaves out entries of kind `android`. One upstream line changed. With no phone in the roster the filter removes nothing.
**Covering test:** `phone-routing.test.ts`, "a phone in the roster does not hide which browser was focused last". It fails without the fix.
**Different from the review:** nothing.

##### WR-08: No test protects "a refused tool sends nothing to the phone, not even agent:register"

**Status:** fixed (test only)
**Commit:** 0de1026
**Files modified:** `vendor/fsb/mcp/test/phone-browser.test.ts`
**Applied fix:** a new test, "a session whose first call on the phone is refused registers nobody: no place under the agent cap, and not one frame". The fixture's `openAgent` takes an optional value for `FSB_BROWSER`.
**Covering test:** the test is the fix. To show it protects the rule, `agent-bridge.ts` was changed for a moment to register before the refusal. Of the 51 tests in `phone-browser.test.ts`, `phone-held-tools.test.ts` and `phone-adapt.test.ts`, this was the only one that failed. The change was then removed.
**Different from the review, and why:** the review's sketch calls `execute_js` with a `browser` argument. That tool takes none; only `open_tab`, `list_tabs` and `run_task` do. A new session reaches a phone with another tool first only when it is configured to start there. So the test's sessions start on the phone through `FSB_BROWSER`, and one also calls `run_task` naming the phone.

#### Optional findings

##### IN-04: The Wi-Fi listener drops later server errors without a line

**Status:** fixed in part
**Commit:** f89a182
**Files modified:** `vendor/fsb/mcp/src/lan-listener.ts`, `vendor/fsb/mcp/test/lan-listener.test.ts`
**Applied fix:** the first error on the listening server after start is logged once, with its code: "Wi-Fi listener error (CODE). It may have stopped accepting phones."
**Covering test:** `lan-listener.test.ts`, "an error on the listening server after start is said once, with its code, and the listener goes on". It fails without the fix.
**Not done:** the other half of the finding, the 16 MiB limit on a stranger's first frame. It is a change to how the listener's server is built and not a few lines.

##### IN-01: A socket waiting to identify itself loses its deadline when the hub closes its sockets

**Status:** not done
**Reason:** the review's full fix also closes sockets waiting to say they are relays, which changes upstream's behaviour with no phone attached. The half that concerns only device sockets sits on the hub-port cable path, which the CR-02 work in pass 2 is expected to rework. It is better done there.

##### IN-06: A pairing file that cannot be read for a moment closes every attached phone

**Status:** not done
**Reason:** the fix is in `phone/phone-auth.ts`, which this pass may not edit.

#### Skipped Issues

None. Every finding in scope was fixed.

#### Notes for the later passes

Things that now behave differently, or that a later pass will meet:

- **Not fixed, needs a finding:** `relay/device-hub.ts` holds device sockets with no `error` listener (see the survey under CR-01).
- **Not fixed, upstream's text:** an extension socket refused at the 16-slot limit has no `error` listener (see the survey under CR-01).
- **`attachAuthenticatedDevice`** returns a boolean. Its argument is unchanged, as asked, so pass 2 can add to it.
- **New on the bridge:** public `hasRoomForNewDevice()`, getter `hubTakesNoBrowser`, option `phoneAgentIdleMs`. New export `phoneFrameRefusal` in `phone/adapt.ts`.
- **`ExtensionSlot.agentIds`** is a `Map` of places, not a set of ids.
- **A phone call with an agent id that holds no place** is answered `AGENT_NOT_REGISTERED`. A caller that puts an `agentId` in a payload for a phone must have registered it against that phone since the phone last attached.
- **Close codes on a pairing socket** now include 1011 (the binding could not be written) and 1013 on the Wi-Fi listener (the hub is full, code not spent). How the Android app treats those two codes was not checked in this pass.
- **`topology.extensionConnected`** no longer counts a phone, in hub mode or relay mode. `isConnected` still does.
- **Files that were byte-equal to upstream and no longer are:** `diagnostics.ts` and `client-inventory.ts`. Two upstream lines changed in `agent-bridge.ts` (WR-01, WR-07) and one expression in `bridge.ts` (the `topology` getter). No record in the repository lists which vendored files differ from upstream, so none was updated.
- **`_forgetUnheldBinding`** is duplicated (WR-03). A pass that may edit `phone/phone-auth.ts` can fold the two into one.
- **`list_browsers` behind a hub with no roster** still lists only the phone (WR-01).
- **Tests are not type-checked by the build**; the `tsconfig` includes `src` only. The new and changed test code was checked by hand with `tsc --noEmit`. Type errors that were there before this pass remain in `phone-slot.test.ts` (properties on `never`), `phone-browser.test.ts` (two lines) and `lan-listener.test.ts` (one line).

#### Rules

No rule in the brief was broken.

- No worktree, branch, merge, stash, push or `--no-verify`.
- Nothing under the real home's `.fsb` was read or written. The built CLI was not run. No server, app, emulator or adb was started, and no process was stopped. Every listener a test opens is on port 0 of 127.0.0.1.
- `protocol-error.test.ts`, the one new test file, imports `./bridge-test-home.js` first.
- None of these was edited: `phone/pair-tool.ts`, `phone/lan-start.ts`, `phone/install-phone.ts`, `phone/phone-auth.ts`, `phone/browser-entry.ts`, `phone/pair-qr.ts`, `phone/recording-tools.ts`, `index.ts`, `tools/browsers.ts`, `test/hub-stock.test.ts`, `test/phone-surface.test.ts`, anything under `android/`, `docs/`, `.context/`, or any planning file other than this report.

#### Command results

All run at `f89a182` after the last commit, with Node v25.9.0.

| Command | Result |
|---------|--------|
| `npm run build --prefix vendor/fsb/mcp` | exit 0. `verify-native-host-boundary: PASS (compiled)`. |
| `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` | exit 0. 345 tests, 33 suites, 345 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo. About 9 seconds, and it exits by itself. Before this pass: 321 pass, 0 fail. |
| `node --import tsx --test deploy/fsb-server/test/*.test.ts` | exit 0. 34 tests, 9 suites, 34 pass, 0 fail. |
| `node scripts/check-repo-boundary.mjs` | exit 0, no output. |
| `cmp` against `.context/one-server/upstream-fsb-1a9abc52/mcp/src/` | `bridge-auth.ts`, `native-host/bootstrap.ts`, `tools/manual.ts`, `tools/read-only.ts`, `tools/annotations.ts`: all byte-equal. `runtime.ts`: four added lines, none removed. |
| `git diff --stat 422a7e7..HEAD -- vendor/fsb/mcp/test/hub-stock.test.ts vendor/fsb/mcp/test/phone-surface.test.ts vendor/fsb/mcp/src/phone/recording-tools.ts` | empty. |
| `git status --short` | empty before this report was written. This report is the only untracked file. |
| `git log --format=%B 422a7e7..HEAD \| grep -ci co-authored-by` | 0. The same count for "generated with" is 0. |
| `git diff --stat 422a7e7..HEAD` | 15 files changed, 1816 insertions, 103 deletions. |

Commits, oldest first:

| Commit | Finding |
|--------|---------|
| d484051 | CR-01 drop a socket whose frame breaks the protocol |
| 47b6a0d | CR-03 hold the agent cap across a phone's reconnect and give places back |
| 37ddc77 | WR-01 keep a roster-less hub's browser reachable while a phone is held here |
| a3f0b53 | WR-02 keep a call to a held phone in flight across a change of hub |
| 398c6b1 | WR-03 store no pairing that no phone holds |
| 187b137 | WR-04 keep the server up when a pairing cannot be written |
| 84c3b0a | WR-05 do not report a phone as a connected extension |
| 33d8ff7 | WR-06 refuse in the bridge any frame a phone is never sent |
| 322692a | WR-07 mark the last focused browser with a phone attached |
| 0de1026 | WR-08 test that a refused call registers nobody on the phone |
| f89a182 | IN-04 say once when the Wi-Fi listener's server reports an error |

---

_Fixed: 2026-12-12T06:43:05Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_

## Fix pass 2 of 3, as its fixer reported it

### Phase 10: Code Review Fix Report, pass 2 of 3

**Fixed at:** 2026-12-12T12:54:34Z
**Source review:** .planning/phases/10-one-server/10-REVIEW.md
**Iteration:** 1
**Base:** f89a182 (end of pass 1). Fifteen commits on `LakshmanTurlapati/lakshmanturlapati/one-server-phone-as-browser`, none pushed.

**Summary:**
- Findings in scope: 11 (CR-02, CR-51, WR-51, WR-54, WR-55, WR-56, WR-57, WR-60, WR-63, X-01, X-02)
- Fixed: 11
- Skipped: 0
- Optional info items: IN-56 and IN-54 fixed. IN-55 and IN-01 were left (reasons below).

A previous fixer began this pass and stopped at a usage limit. Its seven commits (c47d16b through e732131) were read again, one by one. No defect was found in any of them, so none needed a correcting commit. Its uncommitted work in `index.ts`, `install-phone.ts` and `pair-tool.ts` was kept and finished, and was committed as 7c3907d (CR-02) and d764f5f (WR-57).

Work was done in place on the current branch, as the brief asked. There was no worktree, no new branch, no sentinel, no merge, no stash and no push. Each commit staged its files by name. No commit carries a Co-Authored-By or Generated-with line.

#### Fixed Issues

##### X-01: The relay device hub held sockets with no error listener

**Status:** fixed
**Commit:** c47d16b (previous fixer; re-read, sound)
**Files modified:** `vendor/fsb/mcp/src/relay/device-hub.ts`, `vendor/fsb/mcp/test/protocol-error.test.ts`
**Applied fix:** `bindDeviceSocket` attaches an error listener that terminates the socket, or closes it when terminate is missing. `DeviceSocket` gains an optional `terminate` and an `on('error')` overload.
**Covering test:** `protocol-error.test.ts`, "from a peer that has proved nothing, and from a device that has paired, closes that socket and the relay goes on".

##### X-02: An extension refused at the 16-slot limit had no error listener yet

**Status:** fixed
**Commit:** d0c7f0e (previous fixer; re-read, sound)
**Files modified:** `vendor/fsb/mcp/src/bridge.ts` (one added line, upstream text untouched), `vendor/fsb/mcp/test/protocol-error.test.ts`
**Applied fix:** In `_acceptExtensionSocket`, at the slot limit, `ws.on('error', () => ws.terminate())` is attached before `_refuseExtension`.
**Covering test:** `protocol-error.test.ts`, "from an extension socket the hub refused because every slot is taken, closes that socket and the hub goes on". The test fills 16 slots with phones, has an extension refused, then sends it an unmasked frame.

##### WR-54: The loopback hub accepted a code issued for Wi-Fi

**Status:** fixed: requires human verification
**Commit:** 1d3e1f8 (previous fixer; re-read, sound)
**Files modified:** `src/phone/pair-qr.ts`, `src/bridge.ts`, `src/lan-listener.ts`, and the tests `pair-qr`, `phone-slot`, `lan-listener`, `lan-autostart`, `pair-phone` and `protocol-error`
**Applied fix:** `consumePairingToken({ token, now, transport })` takes a required `PairingTransport` (`'hub' | 'cable' | 'wifi'`). `dialServedBy` decides which way in serves which code: a `ws://` loopback dial is served by the hub and the cable listener, and a `wss://` dial by the Wi-Fi listener only (D-53). A code that is refused is left unspent.
**Covering tests:**
- `pair-qr.test.ts`: "a token is spent only on the way in that serves its dial" and "a cable code is a dial of this computer's loopback and nothing else".
- `phone-slot.test.ts`: "a code is good for one way in: ...".
- `cable-listener.test.ts`: "it refuses a Wi-Fi code and leaves it unspent, and the Wi-Fi listener refuses a cable code".

Several existing call sites were changed to pass a transport, because the parameter has no default. These are call-signature changes only; no assertion was weakened.

##### CR-02: The `adb reverse` tunnel gave every app on the phone the hub's relay role

**Status:** fixed: requires human verification
**Commits:**
- 28c3905 (previous fixer): the cable listener.
- e732131 (previous fixer): the listener opens in every server mode.
- 7c3907d (this fixer): `pair_phone`, `install --phone` and `pair --phone --usb` point the tunnel at the listener, and the records are updated.

**Files modified:**
- `src/lan-listener.ts`, `src/bridge.ts`, `src/types.ts`
- `src/phone/lan-address.ts`, `src/phone/lan-start.ts`, `src/phone/pair-tool.ts`, `src/phone/install-phone.ts`
- `src/index.ts`
- `test/cable-listener.test.ts` (new), `test/lan-autostart.test.ts`, `test/pair-phone.test.ts`, `test/install-phone.test.ts`, `test/shared-file.test.ts`
- `docs/android-distribution.md`, `android/DEVICE-GAP.md`

**Applied fix (D-51 to D-55):**
- **The listener.** A cable listener (`LanListener` with `cable: true`) on `127.0.0.1:7228` only. It has no TLS, takes only loopback peers and cable codes, and attaches phones with link `usb`.
- **The tunnel.** Nothing this build runs points a tunnel at 7225 any more. `CABLE_REVERSE` is the frozen `['reverse','tcp:7225','tcp:7228']`, used by both `install --phone` and `pair_phone` usb mode. The phone still dials `ws://127.0.0.1:7225`, so the app and the QR are unchanged.
- **How a slot came in.** Slots record `cameIn: 'hub-port' | 'listener'`. A phone that came in through either listener stays when the hub's sockets close (D-54).
- **When it opens.** `startPhoneCableWhenNeeded` opens the listener in stdio, `serve` and `http` when a pairing has not run out or a cable code is good, or when `pair_phone` usb asks for it. `--no-lan` does not close it (D-52).
- **pair_phone usb.** It asks the cable controller first and refuses when this server set none up. Only then does it run the reverse.
- **install --phone.** After a cable code it probes 7228 and prints a line when nothing answers. The code is still printed.
- **pair --phone --usb.** It prints the reverse command and the cable listener line, and does not probe.
- **Records (D-55).** The docs move every reverse to tcp:7228 and warn against `adb reverse tcp:7225 tcp:7225` by hand, with the reason. They describe when the listener opens and closes, and list 7228 among four ports. Two known limits are rewritten: the stock-server cable case (not verified by a run), and that a phone on the cable belongs to the process holding 7228, the same as Wi-Fi. `DEVICE-GAP.md` gains the by-hand check: `adb reverse --list` shows `tcp:7225 tcp:7228`, a `relay:hello` socket from the phone to 7225 is closed with 1008, and the phone is still listed with link usb.

**Covering tests:**
- `cable-listener.test.ts`: 15 tests across 28c3905 and e732131. They cover the port and fixed command, loopback-only with no TLS, pairing then auth with link usb, refusing a Wi-Fi code, closing `relay:hello`, `mcp:`, `ext:` and non-frame first frames, staying across a hub-socket close and through a promotion, opening from a pairing or a cable code but not a Wi-Fi code, and `--no-lan` leaving it on.
- `pair-phone.test.ts`: "over the cable the tunnel ends at the cable listener, which is asked for first, and nothing the caller sends reaches adb"; "in a server that set up no cable listener, usb runs no adb and issues nothing"; "a usb call opens the cable listener of its own server".
- `install-phone.test.ts`: "the tunnel is one fixed command to the cable listener, and none points at the hub port"; "after a cable code the cable port is asked about, and a silent one is called out".
- With the 7c3907d source reversed, 12 tests failed.

**Existing tests that pinned the defect, changed:**
- `pair-phone.test.ts`: `ADB_REVERSE` is now `tcp:7225 tcp:7228`.
- `install-phone.test.ts`: `reversed()` and the "one device installs, reverses tcp:7225 to tcp:7228" test.
- `shared-file.test.ts`: the reverse it pins.

**Departures:**
- The hub port's own `device:pair` and `device:auth` remain, as D-55 says.
- The cable controller is built whether or not `--no-lan` is given, as D-52 says. A stdio server with no phone file therefore stats `~/.fsb/phone-auth.json` at start and watches it. With no phone file it opens no listener and probes no port.
- `pair --phone --usb` does not probe 7228. It is a one-shot CLI, and a probe there would make its test touch a real port.

##### WR-51: `--no-lan`, `--phone` and `--usb` counted only as bare flags

**Status:** fixed
**Commit:** 40e4e8a (previous fixer; re-read, sound)
**Files modified:** `src/phone/cli-flags.ts` (new), `src/index.ts`, `test/lan-autostart.test.ts`
**Applied fix:** `readPhoneFlags(command, flags)` returns `{ noLan, phone, usb, usage }`. A flag counts when written, whatever the parser stored as its value. A flag that swallowed the command word, or `--phone <value>`, gives a usage line and exit 2.
**Covering test:** `lan-autostart.test.ts`, "--no-lan, --phone and --usb count when they are written, whatever the parser gave them as a value".

##### CR-51: `serve` and `http` ignored `--no-lan`, and `pair_phone` opened the Wi-Fi listener anyway

**Status:** fixed
**Commit:** 0909c27 (previous fixer; re-read, sound)
**Files modified:** `src/index.ts`, `src/phone/lan-start.ts`, `src/phone/pair-tool.ts`, `test/lan-autostart.test.ts`, `test/pair-phone.test.ts`, `docs/android-distribution.md`
**Applied fix:** `runHttpMode` calls `startPhoneListeners(lifecycle.bridge, readPhoneFlags('serve', flags))` and closes the listeners on SIGTERM and SIGINT through `process.once`. Upstream's `serve-delegation.ts` installs its own handlers for both signals; the added ones close only the phone listeners and do not stop upstream's shutdown. `phoneLanFor` fails closed with a controller that never opens, and `pair_phone` gives the not-started text.
**Covering tests:**
- `lan-autostart.test.ts`: "phoneLanFor returns the controller registered for a bridge, and for a bridge that has none one that never opens anything"; "every server mode sets the listener up from its own --no-lan flag, and a tool call cannot open it against the flag".
- `pair-phone.test.ts`: "in a server that set up no Wi-Fi controller, or was started with --no-lan, the tool opens no listener and issues nothing".

##### WR-57: USB mode issued a code without checking that anything was there

**Status:** fixed: requires human verification
**Commit:** d764f5f
**Files modified:** `src/phone/pair-tool.ts`, `test/pair-phone.test.ts`, `docs/android-distribution.md`
**Applied fix:** After the adb reverse, the usb route probes `127.0.0.1:7228` through the new `listenerAnswers` helper. The Wi-Fi route shares that helper for 7227. When nothing answers, the tool says "Nothing is listening on port 7228 on this computer, so a phone on the cable could not reach it. No code was issued." The QR dial stays `ws://127.0.0.1:7225`. The doc's refusal list gains this case.
**Covering tests:**
- "over the cable, when nothing answers on the cable port, it issues nothing". This one checks the order: adb first, then the probe of 7228.
- "over the cable the code is issued when the cable port answers, and only that port is asked about".
- "a cable listener another server on this computer holds serves the code". This is a guard and passes either way.
- Without the fix, 2 tests failed.

**Departure from the review:** The review asked for a probe of 7225, or for `hubConnected`, plus a check of the hub's version. Since CR-02 the cable no longer reaches the hub, so the port that must answer is 7228 (D-52), and no version check applies. The probe runs after the reverse, as the brief asked. A refused call has therefore already set up a reverse to 7228, which is harmless.

The test rig gained a recording probe that defaults to true, so no test asks about a real port.

##### WR-55: The image sweep ran before the directory was checked, and matched too much

**Status:** fixed
**Commit:** 2ece005
**Files modified:** `src/phone/pair-tool.ts`, `test/pair-phone.test.ts`
**Applied fix:**
- `directoryAt()` uses `lstat` and creates nothing. It returns `absent`, `directory`, or `refused` (for a link, a non-directory, or any error other than ENOENT).
- A refused directory gives "The pairing image could not be saved under ~/.fsb/pairing. No code was issued." This happens before any sweep, listener, adb run or probe.
- The sweep runs only on a real directory.
- The name pattern is now `/^pair-[0-9a-f]{16}\.png$/`.

**Covering tests:**
- "the sweep takes only names this tool writes".
- "a link in place of the image directory is refused before anything is swept, and nothing is removed through it". This one asserts no adb call and no probe.
- Without the fix, both failed.

The sweep test avoids an upper-case-hex name, because on the case-insensitive macOS file system that would be the same file as the lower-case name.

##### WR-56: The listener opened before a code existed and never closed again

**Status:** fixed: requires human verification
**Commit:** 11e26a8
**Files modified:** `src/phone/lan-start.ts`, `src/phone/pair-tool.ts`, `test/listener-idle.test.ts` (new), `test/pair-phone.test.ts`, `test/shared-file.test.ts`, `docs/android-distribution.md`
**Applied fix:**
- **The idle check.** Both controllers (Wi-Fi and cable) now return a `PhoneListenerController` with `claim()` and `closeIfUnneeded()`. While a listener is open, an unref'd idle check runs every 5 s (`IDLE_CHECK_MS`). The listener is needed while any of these holds:
  - a call holds a claim on it;
  - a phone is attached through it (`holdsSockets()`);
  - `phoneCouldDial(now, transport)` is true. An error in that check counts as needed.
- **On close.** When nothing needs the listener, it closes and the file watch starts again.
- **Reopening.** A listener opened while the previous one is still closing waits for it (`after`).
- **pair_phone.** It claims in its route and releases every claim in a `finally`. A call that opened the listener and then refused leaves it to close at the next check. A call that issued a code leaves it held by that code until the code runs out.
- **Docs.** Both listener paragraphs now say when the listener closes.

**Covering test:** `listener-idle.test.ts`, 13 tests, run for both cable and Wi-Fi, with a fake clock and port 0 on 127.0.0.1:
- "a code that runs out unscanned closes the listener it opened, and the next code opens it again".
- "the look runs by itself every few seconds while the listener is open".
- "a stored pairing keeps it open until it runs out".
- "a pair_phone call that opened it and then refused closes it again".
- "a refusal leaves open a listener a stored pairing needs". This is a guard.
- "while a call works the listener it claimed stays open, and the code it issued keeps it open after".
- "a phone attached through a listener keeps it open after its pairing has run out by the listener's clock, until the phone goes".
- Without the fix, 11 failed; the 2 guards passed.

**Existing tests changed:** In `pair-phone.test.ts`, three tests gave the controller the clock `Number.MAX_SAFE_INTEGER`. They are "a Wi-Fi call opens the listener of its own server", "a usb call opens the cable listener of its own server" and "a cable listener another server on this computer holds serves the code". Under that clock the code just issued already counted as expired, so with the fix the listener correctly closes after the call. They now use the rig clock with a seeded empty phone file. All their assertions are kept.

**Departure from the review:** The review asked to close the listener when a code expires or is cancelled. A periodic check covers that, and also a pairing that runs out or a phone that leaves, which no single event marks. While a listener is open, the check reads the phone file every 5 seconds.

A bare `ensure()` with no claim, which only tests make, can now be closed by the check when nothing needs the listener.

##### WR-60: The text QR carried terminal escape codes

**Status:** fixed
**Commit:** f8f6aa1
**Files modified:** `src/phone/pair-tool.ts`, `test/pair-phone.test.ts`, `docs/android-distribution.md`, `android/DEVICE-GAP.md`
**Applied fix:**
- The tool's text block is now `QRCode.toString(pairingQrText(payload), { type: 'utf8', errorCorrectionLevel: 'M' })`. It is block characters with no escapes, and its payload string is the same one the PNG encodes.
- `pair --phone` and `install --phone` in a terminal keep `renderTerminal`.
- The doc line that said the text block carries colour codes is replaced. The new line says dark modules are the drawn blocks, so the block scans as printed on a light background.
- The DEVICE-GAP "Also not run" line now says that no chat client has been tried showing the block.

**Covering test:** "the usb text code holds no escape or other control byte, only line feeds" and the same for wifi. Each asserts:
- zero ESC bytes;
- no byte below 0x20 other than LF, and no DEL;
- no `[` character;
- rows of equal width, made only of space and U+2580, U+2584 and U+2588.

With the source reversed, 4 tests failed.

**Existing tests that pinned the defect, changed:** "over the cable it returns an image, four facts, and a text code" and "with an address on the local network and no mode, it pairs over Wi-Fi". Both compared the text with the terminal `small: true` rendering. They now compare with the utf8 rendering, and the first also asserts that the text differs from both terminal renderings.

##### WR-63: `install --phone` overwrote the tracked gap record and exited 0

**Status:** fixed
**Commit:** f072ac6
**Files modified:** `src/phone/install-phone.ts`, `test/install-phone.test.ts`, `docs/android-distribution.md`
**Applied fix:**
- `defaultGap` is removed, along with its `resolve` and `fileURLToPath` imports.
- When `adb devices` lists no device in state `device` and `gapPath` is not passed:
  - nothing is written;
  - stderr says "adb devices lists no emulator or device in state device, so nothing was installed.";
  - a serial listed as `unauthorized` is named, with "unlock the phone, accept its Allow USB debugging dialog, and run this again". Otherwise stderr says to plug in with USB debugging on and that an unauthorized phone needs the dialog accepted;
  - it returns 1.
- With an explicit `gapPath` it writes the record and returns 0, as before.
- The doc gains a paragraph on this.

**Covering tests:**
- "zero devices and no gap path writes nothing, says so on stderr, and exits 1".
- "a phone listed as unauthorized is named, with the dialog to accept, and nothing is written".
- Both assert that the only adb call is `devices` and that `android/DEVICE-GAP.md` is byte-equal before and after.
- The existing "zero devices writes a gap and exits 0" test passes `gapPath` and is unchanged.

**How the failing run was made:** The old installer would overwrite the tracked `android/DEVICE-GAP.md`, so it was not run against this repository. Instead, `src`, `test`, `package.json` and `tsconfig.json` were copied into a `mktemp -d` directory with a stand-in `android/DEVICE-GAP.md` and `HOME` set to a fresh temporary directory. The old `install-phone.ts` was put in that copy, and the 2 new tests failed. The old code had replaced the stand-in with the eight-line stub, which shows the defect itself. The fixed file in the same copy passed 16/16 and left the stand-in as it was.

#### Optional info items

##### IN-56: `pair_phone` declared `openWorldHint: false`

**Status:** fixed
**Commit:** e37fd4d
**Files modified:** `src/phone/pair-tool.ts`, `test/pair-phone.test.ts`
**Applied fix:** `openWorldHint: true` in both places (the registration and the `update`). Upstream's `annotations.ts` is untouched.
**Covering test:** The `OWN_HINTS` constant pinned the defect and now says `openWorldHint: true`. With the source reversed, "a client is shown pair_phone with its own annotations, ..." and "its own annotations win when it is registered after upstream's wrapper" fail. The second still tells ours apart from upstream's defaults, because those defaults have `destructiveHint: true`.

##### IN-54: The adb child outlived the time limit

**Status:** fixed
**Commit:** f1d8d71
**Files modified:** `src/phone/pair-tool.ts`, `src/phone/install-phone.ts`, `test/pair-phone.test.ts`
**Applied fix:**
- `AdbRunner` takes an optional `{ signal }`.
- `withLimit` now takes the work as a function of an `AbortSignal` and aborts it when the limit passes.
- `defaultAdb` passes the signal to `spawn`, which kills the child on abort.

**Covering test:** "an adb run that outlives the time limit is told to stop, and one that answers in time is not". It fails without the fix. The `spawn` half in `defaultAdb` was checked by reading only, because a test of it would have to start adb.

**Departure:** The review also said the timer is not unref'd, and it was left referenced on purpose. The timer only exists while a tool call is waiting on it. Unref'ing it would let a test process, or a short-lived host, drain its event loop with the call still pending.

##### IN-55: Two loose ends on the `pair_phone` error path

**Status:** left for pass 3
**Reason:** Neither failure can be produced in a test without adding injection seams to `pair-tool.ts`:
- a render or save that fails while `voidPairingToken` also throws;
- a `chmodSync` that fails after the write.

`prepareDirectory` resets the directory to 0700 on every call, so a test cannot make the save fail from outside. The brief requires a test that fails without each fix, and adding seams goes beyond a few lines with no risk.

##### IN-01 (device-only half): A device candidate kept its socket when the hub closed its sockets

**Status:** left for pass 3
**Reason:** The fix belongs in `bridge.ts`, which this part of the pass does not otherwise edit. It is an upstream file, so lines must be added rather than rewritten. It needs a record of which handshake timers belong to device candidates, so that only those are closed and the relay half stays upstream's. It also needs a test that gives up the hub while a candidate is held. That is more than a few lines in a file already being edited.

#### Other notes for the orchestrator

- **One real-port connect probe.** During the first test run of the inherited uncommitted state, the install test "one device installs, ..." had no injected probe and fell through to `waitForListener(7228)`. That made a connect attempt, not a listen, to 127.0.0.1:7228 for about 3 seconds. Nothing was listening and nothing changed. The test now injects its probe (7c3907d), and the pairing rig records probes instead of making them (d764f5f). No later run made a real probe. Nothing run in this pass listened on 7225 to 7228.
- **Left for pass 3 (WR-64).** The Known limits line "A call in flight to a phone is rejected when this process loses its connection to the hub" has been untrue since pass 1's WR-02. It is not edited here.
- **Node version.** The local Node is v25.9.0, not the 24.23.0 the project names. All counts below are from v25.9.0.
- **Scratch work.** Everything ran in one `mktemp -d` directory outside the repository: patches for the reversed-source runs, a type-check tsconfig for the tests, and the WR-63 copy, run with `HOME` set to a fresh temporary directory. The directory is removed at the end. Nothing under the real `~/.fsb` was read or written. The built CLI, the MCP server, adb, the app and the emulator were not started.

#### Command results

| Command | Result |
|---------|--------|
| `npm run build --prefix vendor/fsb/mcp` | exit 0 (including `verify-native-host-boundary: PASS (compiled)`) |
| `npx tsc --noEmit -p tsconfig.json` in `vendor/fsb/mcp` | exit 0. A temporary tsconfig over src plus the changed tests (pair-phone, install-phone, shared-file, listener-idle) also exit 0 |
| `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` | 395 tests, 395 pass, 0 fail, 0 skipped, 0 cancelled, 40 suites. It exits by itself (exit 0, about 11 s) without `--test-force-exit`. A second run gave the same counts. At the end of pass 1 the count was 345/345 |
| `node --import tsx --test deploy/fsb-server/test/*.test.ts` | 34 tests, 34 pass, 0 fail, 0 skipped |
| `node scripts/check-repo-boundary.mjs` | exit 0 |
| `node scripts/check-repo-boundary.mjs --self-test` | exit 0 |
| `scripts/check-lan-interop.mjs` | Not run; see below |
| `cmp` against `.context/one-server/upstream-fsb-1a9abc52/mcp/src/` | `bridge-auth.ts`, `native-host/bootstrap.ts`, `tools/manual.ts`, `tools/read-only.ts`, `tools/annotations.ts`: all byte-equal |
| `diff` of `runtime.ts` against the snapshot | Exactly the four added lines: two imports, `registerPairPhoneTool(server, bridge);`, `registerPhonePrompts(server);` |
| `git diff --stat f89a182..HEAD -- vendor/fsb/mcp/test/hub-stock.test.ts vendor/fsb/mcp/test/phone-surface.test.ts vendor/fsb/mcp/src/phone/recording-tools.ts android/app` | Empty |
| `git status --short` | Only `?? .planning/phases/10-one-server/10-REVIEW-FIX-part1.md`, which was there before this pass, plus this report |
| `git log --format=%B f89a182..HEAD \| grep -ci "co-authored-by\|generated with"` | 0 |

**Why `check-lan-interop.mjs` was not run.** The script was read. It opens `startPhoneLan(bridge, { port: 0, host: <this computer's private LAN address> })`, which is a TLS listener off loopback. The brief allows a listener only on port 0 of 127.0.0.1. The script also runs Gradle `:app:testDebugUnitTest --tests *LanInteropTest` against the Android project.

Pass 2 touched its path in three places:
- WR-54: the listener passes `'wifi'` as the transport.
- CR-02: the listener's link identity.
- WR-56: the controller, though the script calls `startPhoneLan` directly and does not use the controller.

Those parts are covered by `lan-listener.test.ts`, `cable-listener.test.ts`, `lan-start.test.ts` and `listener-idle.test.ts`, all on 127.0.0.1 port 0. The owner should run the script again by hand to confirm the Kotlin client still pairs over Wi-Fi.

#### Commits in this pass

```
c47d16b fix(10): X-01 drop a relay device socket whose frame breaks the protocol
d0c7f0e fix(10): X-02 drop an extension socket refused at the slot limit when its frame breaks the protocol
1d3e1f8 fix(10): WR-54 take a pairing code only on the way in it was issued for
28c3905 fix(10): CR-02 give the cable link a listener that takes only a phone
40e4e8a fix(10): WR-51 count --no-lan, --phone and --usb when they are written
0909c27 fix(10): CR-51 keep the Wi-Fi listener closed under --no-lan in serve and http
e732131 fix(10): CR-02 open the cable listener from every server mode
7c3907d fix(10): CR-02 point the cable tunnel at the cable listener from pair_phone, install and pair
d764f5f fix(10): WR-57 issue no cable code unless something answers on the cable port
2ece005 fix(10): WR-55 look at the image directory before the sweep, and sweep only this tool's names
11e26a8 fix(10): WR-56 close a phone listener when nothing needs it, and after a refused pair_phone call
f8f6aa1 fix(10): WR-60 draw the pair_phone text code in block characters with no colour codes
f072ac6 fix(10): WR-63 write no gap file by default when install --phone finds no device, and exit 1 with the reason on stderr
e37fd4d fix(10): IN-56 declare pair_phone open-world
f1d8d71 fix(10): IN-54 stop the adb run when the pair_phone time limit passes
```

---

_Fixed: 2026-12-12T12:54:34Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1 (fix pass 2 of 3)_

## Fix pass 3 of 3, as its fixer reported it

### Phase 10: Code Review Fix Report, pass 3 of 3

**Fixed at:** 2026-12-12T13:54:50Z
**Source review:** .planning/phases/10-one-server/10-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 26.
  - Required: CR-52, WR-52, WR-53, WR-58, WR-59, WR-61, WR-62, WR-64.
  - Info: IN-01, IN-02, IN-03, IN-06, IN-51, IN-52, IN-53, IN-55, IN-57, IN-58, IN-60, IN-61, IN-63.
  - Left by decision: IN-05, IN-07, IN-59, IN-62, IN-64.
- Fixed: 21 (all 8 required and all 13 Info items).
- Skipped: 5.
  - IN-05, IN-07, IN-59 and IN-62 were left as the brief decided.
  - IN-64 needs a device. No code was changed for it; its by-hand check was added to `android/DEVICE-GAP.md`.
- Part of WR-58 was left on purpose: removing bindings that never connected. See WR-58 below.

**How the work was done:**
- In place on `LakshmanTurlapati/lakshmanturlapati/one-server-phone-as-browser`. No worktree, branch, sentinel, merge, stash or push.
- 22 commits, `0adfe8e` through `4a54f6f`. Each one stages its files by name. None carries a Co-Authored-By or Generated-with line.
- Each code fix was checked by a red run. The fix was taken out with `git apply -R` of its own saved diff, the covering test was run, and the fix was put back with `git apply`. A `cmp` against the saved diff confirmed each restore. `git checkout --` was never used.
- Node tests ran with `HOME` set to a fresh temporary directory, under a preload that refuses any connect or listen on ports 7225 to 7228 and logs each refusal. The scratch directories were removed at the end.

#### Fixed Issues

##### CR-52: The diagnostics question went through the screen guard, which could stop the agent

**Status:** fixed: requires human verification
**Commit:** 0adfe8e
**Files modified:** `android/.../bridge/BridgeClient.kt`, `android/.../Diagnostics.kt`, `android/.../PhoneAccessibilityService.kt`, `android/app/src/test/.../DiagnosticsTest.kt`

**Applied fix:**
- `BridgeClient` gains `diagnosticsHandler`.
- In `handle()`, `mcp:get-diagnostics` is answered after the `privateSurfaceVisible()` and `selfDisabled` checks and before `screenGuard()`. With no handler or no session the answer is `not-ready`.
- The service sets `client.diagnosticsHandler` and takes diagnostics out of the `phoneToolHandler` chain.

**Covering tests:** `DiagnosticsTest`:
- "theQuestionIsAnsweredBeforeTheScreenGuardAndNeverStopsTheAgent"
- "serviceHandsTheAnswerToTheBridgeAndNotToThePhoneToolChain"
- "aLabelThatReadsAsInstructionsToAnAgentIsSentEmpty"

Without the fix, 1 of 8 failed.

**Existing tests changed:** "serviceAnswersAtTheHeadOfThePhoneToolChain" pinned the defect, because it asserted the answer sat in the phone tool chain behind the guard. It was replaced by "serviceHandsTheAnswerToTheBridgeAndNotToThePhoneToolChain". "serviceAnswerRefusesWhenBlockedAndReadsNoScreenContent" was renamed to "serviceAnswerBodyRefusesWhenBlockedAndCallsNoScreenReader", and its assertions were kept.

**Departure:** this commit also carries the phone half of WR-61. `Diagnostics.label()` sends the front app's label as empty text when `InjectionHook.classify` does not find it clear.

##### WR-52: An update over a phone file this build could not read replaced it

**Status:** fixed
**Commit:** a8974b7
**Files modified:** `vendor/fsb/mcp/src/phone/phone-auth.ts`, `vendor/fsb/mcp/test/phone-auth.test.ts`

**Applied fix:**
- New constant `PHONE_FILE_UNREADABLE`.
- The phone file read is now `absent`, `state`, or `unusable` (with `notAFile`). Save and update refuse over an unusable file and leave it byte for byte. A link or a directory keeps the old "Pairing state target is unavailable" message.
- The start-of-process move returns `phone-file-unreadable` for such a file, or `phone-file-unwritable` when it is not a file.

**Covering tests:** `phone-auth.test.ts`:
- "a write over a file this build cannot read refuses, names the file, and leaves it byte for byte" (cases include mode 000).
- "the move leaves both files as they were when the phone file is one this build cannot read".

Without the fix, 3 failed.

**Existing test changed:** the assertion "A file that is not the shape is replaced by the next write" pinned the defect. It now expects the refusal, and the file left as it was.

##### WR-53: Two writers of the phone file could lose each other's changes

**Status:** fixed: requires human verification
**Commit:** 7e2f170
**Files modified:** `src/phone/phone-auth.ts`, `src/phone/pair-qr.ts`, `test/phone-auth.test.ts`, `test/pair-qr.test.ts`

**Applied fix:**
- Every read-change-write of the phone file holds `~/.fsb/phone-auth.lock`.
  - The lock is created with `O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW`, mode 0600, after checking that the directory is not a link.
  - A writer waits up to 500 ms, retrying every 10 ms.
  - A lock older than 5 s is removed as stale.
  - When the wait runs out the write is refused with `PHONE_FILE_BUSY`.
- `updatePhoneAuthState(change)` takes a change that may return null, in which case nothing is written.
- `pair-qr.ts` issues, consumes and voids codes inside the update callback. Consume and void check outside the lock first, so an unknown code writes nothing.
- The move's phone step holds the lock too. A busy lock gives the new reason `phone-file-busy`, which does not settle the move.

**Covering tests:**
- `phone-auth.test.ts`: "two writers: one that starts while another is between its read and its write is refused, and no change that returned is lost".
- `phone-auth.test.ts`: "a lock another process holds is waited on and then refused; one left by a process that stopped is removed".
- `pair-qr.test.ts`: "a code issued while another code is spent or cancelled is kept, and the one spent does not come back".

Red runs: with the pair-qr change taken out, 1 failed. With the lock taken out, 2 failed.

**Note:** this adds a new file on disk, `~/.fsb/phone-auth.lock`, which exists only while a write is in progress.

##### WR-58: Stale pairings were never removed, and there was no way to remove one

**Status:** fixed: requires human verification (one part left, see below)
**Commit:** 1bf7271
**Files modified:**
- `src/phone/phone-auth.ts`
- `src/phone/pair-qr.ts`
- `src/phone/forget-phone.ts` (new)
- `src/phone/browser-entry.ts`
- `src/index.ts`
- `test/forget-phone.test.ts` (new)
- `test/phone-auth.test.ts`
- `test/phone-list-browsers.test.ts`
- `test/shared-file.test.ts`

**Applied fix:**
- Every write drops bindings that ran out more than a day before (`EXPIRED_BINDING_GRACE_MS`, 24 h).
- New command `pair --phone --forget <name>` (`runForgetPhone`, `forgetPairedPhone`). It removes the one binding stored under the `list_browsers` name, matched by `browserKeyStems` inside the locked update.
  - It refuses a name that two bindings share, and something that is not a name (status 2, not echoed).
  - It refuses over an unreadable file.
  - It prints one line, without the secret or the whole id.
- The help gains one line for the command.
- Each `otherDevices` entry gains a `usage` note. The note says how the phone comes back, or that it must pair again, and names the `--forget` command.

**Covering tests:**
- The four tests in `forget-phone.test.ts`.
- `phone-auth.test.ts`: "every write drops a binding that ran out more than a day ago, and keeps one that ran out since".

Without the fix, 5 failed.

**Existing tests changed:** `phone-list-browsers.test.ts` and `shared-file.test.ts` compared whole `otherDevices` entries, so they now expect the added `usage` field. No assertion was dropped.

**Left on purpose:** the review also suggests removing older bindings that never connected. Nothing records whether a binding ever connected, so no rule can tell such a binding from one in use. Those bindings stay until `--forget` removes them, or until they run out and the grace day passes.

##### WR-59: `list_browsers` named the phone as `default`

**Status:** fixed: requires human verification
**Commit:** 954d2a6
**Files modified:** `src/phone/browser-entry.ts`, `src/tools/browsers.ts`, `test/phone-list-browsers.test.ts`

**Applied fix:**
- New `listedDefault(roster, route, configured)`. It returns the route's browser when that is not a phone. Otherwise it returns the browser `resolveBrowser` picks for a session in no browser, when that is not a phone, and null otherwise.
- Each entry's own `default` is compared with this value, so the list and its entries agree.
- New `phoneSessionHint`. With two or more entries and the session on a phone, the hint says the session stays on the phone and that a phone is never `default`.
- The tool description now says a phone is never the default and that a session that named it stays on it.

**Covering test:** `phone-list-browsers.test.ts`: "`default` is the route's browser when that is not a phone, and otherwise the browser the rule picks, never a phone", plus a description assertion. Without the fix, 2 failed.

**Existing test changed:** "the phone is the current browser after list_tabs" pinned `default === <phone key>`. It now expects chrome as `default`, `chrome.default` true, and the new hint.

**Departures:**
- The upstream line `const defaultBrowser = route?.ok ? route.browser : null;` in `tools/browsers.ts` was replaced by a call to `listedDefault`. It is one line, and with no phone attached it gives the same value.
- The hint branch goes beyond the stated decision. Without it, the general hint ("a call that names none goes to `default`") would be false for a session on a phone.

##### WR-61: Text a phone sends could carry hidden characters, and the app label read as content from the model's side

**Status:** fixed
**Commits:**
- e1fc330 (server half).
- 0adfe8e (phone half, in the CR-52 commit).

**Files modified:** `src/phone/browser-entry.ts`, `test/phone-list-browsers.test.ts`, `test/phone-held-tools.test.ts`, plus `Diagnostics.kt` and `DiagnosticsTest.kt` in 0adfe8e.

**Applied fix:**
- `shortText` strips Unicode format characters (`\p{Cf}`) and the tag block (U+E0000 to U+E007F).
- `appLabel` applies the 80 character cap, then wraps the label in `<<untrusted-content>>` markers. A closing marker inside the label is broken up the way the phone breaks it up.

**Covering tests:** new cases in the existing label tests of `phone-list-browsers.test.ts` (`MARKED_SETTINGS`). Without the fix, 4 failed.

**Existing test changed:** the `phone-held-tools.test.ts` label expectation now expects the marked label.

##### WR-62: A failed move at start was silent, and a serve start then replaced the file

**Status:** fixed: requires human verification
**Commit:** 2b9be42
**Files modified:** `src/phone/phone-auth.ts`, `src/index.ts`, `test/phone-auth.test.ts`, `test/shared-file.test.ts`

**Applied fix:**
- `migratePhoneStateAtStart()` returns `{ result, phoneKeysRemain }`.
- It prints `PHONE_KEYS_REMAIN_LINE` when phone keys are still in `bridge-auth.json` after the move. The line names the two files and no value.
- `phoneStateRefusesStart(command, state)` is true for `serve` and `http` while keys remain. `index.ts` then sets `process.exitCode = 1` and returns before the command switch.
- `stdio`, `pair`, `status` and `doctor` still start.

**Covering test:** `phone-auth.test.ts`: "with the phone path blocked, serve and http do not start, every other command does, and the shared file is left as it was". It also covers a busy lock and the no-keys cases. Without the fix, 5 failed.

**Existing tests changed:** these pinned the old silence or the old return value.
- `phone-auth.test.ts`:
  - the start call asserted it returned `undefined`;
  - it asserted silence for an invalid shared file holding phone keys, for an unwritable phone file, after three give-way runs, and for a gap that throws;
  - the "gives-way" probe expected `lines: 0` and now expects 1;
  - the start-call test was renamed to "...says when phone keys stay behind, and is silent otherwise".
- `shared-file.test.ts`: the regex and import count in the `index.ts` placement test.

**Behaviour change for the orchestrator:** `serve` and `http` now refuse to start, exiting 1, while phone keys remain in `~/.fsb/bridge-auth.json`.

##### WR-64: Sentences in `docs/android-distribution.md` that were false or claimed too much

**Status:** fixed (docs only, no test)
**Commit:** 4a54f6f
**Files modified:** `docs/android-distribution.md`

The whole document was read against the code as it stands after passes 1, 2 and 3. Sentences changed:

1. **Options, `--no-lan`.** It now says the listener stays closed in every server mode (stdio, `serve`, `http`) and however the flag is written. This was true after CR-51 and WR-51 but not stated.
2. **Phone state paragraph.** Added: a symbolic link at `~/.fsb` or at the file is not followed, and nothing is read or written through it (IN-53).
3. **The one-time move:**
   - "after the phone keys have been stored" became "after the phone bindings have been stored".
   - Added: codes are carried only when `phone-auth.json` did not exist yet, and only live ones (IN-52).
   - Added: a command that finds phone keys left behind says so on stderr (WR-62).
   - "reads it once" became "reads it", since the start now reads the file a second time to check for keys left behind.
4. **New paragraph on the lock** (WR-53): `~/.fsb/phone-auth.lock`, the half-second wait, the refusal, the five-second stale lock. It also covers the prune at every write (WR-58, IN-51).
5. **New paragraph on an unreadable phone file** (WR-52, IN-06): it is never replaced, no phone can pair or sign in, no code is issued, and a call to an attached phone is refused with `PHONE_PAIRING_UNREADABLE` while the phone stays attached.
6. **The text QR.** "`fsb-mcp-server pair --phone` in a terminal" became "`node vendor/fsb/mcp/build/index.js pair --phone` in a terminal".
7. **"One code issued from chat is live at a time"** became "Within one server process one code issued from chat is live at a time", followed by a sentence that two clients, or a client and `pair --phone`, can each hold one.
8. **`pair_phone` refusals.** Added the image failure after the code was stored: the code is cancelled, or the tool says the cancellation could not be written and the code runs out within a minute (IN-55).
9. **Entry table:**
   - `foregroundApp` now describes the label stripping, the marking, and the app's empty label (WR-61).
   - `bindingExpiresAt` gains when it is null.
   - New row `bindingStored` (IN-61).
10. **`otherDevices`.** Added the `usage` note, the `--forget` command, closing a connected phone at its next call, the prune of expired bindings, and that a binding that never ran out stays until removed (WR-58).
11. **Default target.** Added "and `default` in `list_browsers` never names one" (WR-59). The `list_tabs` sentence was replaced with the review's text: it "reads the phone's open apps and moves the session to the phone, as `open_tab` does".
12. **New paragraph on `capture_screenshot`** on a phone (IN-60).
13. **Diagnostics paragraph** (the former line 134, CR-52):
    - A current build answers without reading the screen, never trips the guard, and never stops the agent.
    - "while the agent is stopped" was removed. Such a phone has closed its connection and is under `otherDevices` as `not_connected`.
    - Added the busy states (a capability, a recording, an approved action).
    - Added that the app stops the agent itself when a blocked app comes to the front.
14. **Known limits, stock server item.** "This can only happen before this build has run once after this change" overclaimed once a move can fail. It now says it can happen only while the file still holds phone keys.
15. **Known limits, failed move** (WR-62). Rewritten. Previously a `serve`/`http` start replaced the browser pairing and lost the phone keys. Now it does not start and exits 1, and the other commands go on.
16. **Known limits, call in flight** (untrue since pass 1's WR-02). Now:
    - a call to a phone held on this process's own listener goes on across a lost hub, a lost hub role, or a handover;
    - a call to a phone another process holds is rejected when the hub connection is lost;
    - a phone on the hub port is closed with its calls when its process stops being the hub.
17. **Known limits, a hub that sends no roster.** "still reaches it" now carries the exceptions from pass 1's WR-01: a session on the phone, or a client set up to start there. It also says such a call is told that only the phone is there when the hub reports no browser.
18. **Known limits, `status` and `doctor`.** "print `Ext: yes`, `Why: extension_not_connected`" was false after pass 1's WR-05, and there is no `Why` field. Now: they say `Ext: no`, still list the phone in extension words, and `wait-for-extension` does not count a phone.
19. **Known limits, orphaned binding.** The binding is now removed again when the socket is turned away or closes before the secret is sent. One the phone did not keep stays until `--forget`, or the prune after it runs out.
20. **Known limits, `default`** (WR-59). `default` still names a browser, or is null, while the session is on the phone. The top-level `current`, the phone's `current: true`, and the hint say where the session is.

**Also corrected:** `android/DEVICE-GAP.md`, in the IN-63 commit. One sentence said the platform call for `recents` was checked by source text only. It now names the new JVM test, and says the platform's own global action is still not run on the JVM.

##### IN-01: A device socket waiting to authenticate kept its socket, with no deadline, when the hub closed its sockets

**Status:** fixed: requires human verification
**Commit:** 2add154
**Files modified:** `src/bridge.ts`, `test/phone-slot.test.ts`

**Applied fix:** lines were added only. The upstream relay-candidate loop is unchanged.
- New map `deviceCandidates` from socket to the step that ends its wait. `_holdDeviceCandidate` fills it, and its `finish()` empties it.
- `_closeHubSockets` ends each device candidate's wait and closes it with 1001, "Hub closed", before upstream's handshake-timer loop.
- The sockets whose handshake timers are cleared there go into a `WeakSet`, `releasedCandidates`. An Origin-less candidate is still left as upstream leaves a relay candidate. If its first frame turns out to be `device:pair`, it is closed with 1001 and the code is left unspent. So a phone cannot pair into a process that has given up the hub.

**Covering test:** `phone-slot.test.ts`: "a phone still waiting to authenticate or to pair when the hub loses its port is closed, attaches nowhere, and spends no code". Without the fix it failed with "the socket was not closed".

**Departure:** the review's sketch closes every socket in `handshakeTimers`. Per the brief, relay candidates stay upstream's, so only device candidates are closed. The pairing half is handled at the `device:pair` frame.

##### IN-02: `attachAuthenticatedDevice` took the caller's word for the binding

**Status:** fixed
**Commit:** b797d19
**Files modified:** `src/bridge.ts`, `test/phone-slot.test.ts`

**Applied fix:**
- When `_deviceBindingLive(identity.deviceId)` is false, the method closes the socket with 1008 through `_closeDeviceUnauthenticated` and returns false.
- This covers a device that was never paired, a binding that ran out, and one removed since. The docstring names both close codes.
- The method already returned a boolean since an earlier pass.

**Covering test:** `phone-slot.test.ts`: "attachAuthenticatedDevice refuses a device with no live binding: closed with 1008, false, sent nothing, and not listed". Without the fix, 1 failed.

##### IN-03: A hub handover's drain waited for its deadline while a phone on this process's listener was held

**Status:** fixed: requires human verification
**Commit:** b067bea
**Files modified:** `src/bridge.ts`, `test/phone-relay.test.ts`

**Applied fix:**
- A check was added at the head of `_advanceHubHandoff`; upstream's own condition is untouched. While draining, if `_onlyListenerPhonesLeft()` holds, the handover finishes at once.
- `_onlyListenerPhonesLeft()` is true when there is at least one slot, every slot is `kind === 'android' && cameIn === 'listener'`, and no relay route in `messageOrigin` points at one of them.
- A call of this process's own to such a phone outlives the handover, through `_setAsideHeldPhoneCalls`.

**Covering test:** `phone-relay.test.ts`: "a hub handing over its port ends the drain at once when only a phone on its listener is left, unless a relay still waits on that phone".
- Without the fix, 1 failed.
- With the relay-route check alone taken out, the relay half of the same test failed.

**Departures:**
- The test is from `cameIn === 'listener'`, not `link === 'wifi'`, so a phone on the cable listener counts too. The brief allowed either.
- The drain also keeps waiting while a relay's call to such a phone is in flight. Finishing at once would close that relay's socket under a call the phone may carry out, which is the problem WR-02 fixed for local calls.

##### IN-06: An unreadable pairing file closed the phone as unpaired

**Status:** fixed: requires human verification
**Commit:** df1f95a
**Files modified:** `src/phone/phone-auth.ts`, `src/bridge.ts`, `test/phone-slot.test.ts`, `test/phone-relay.test.ts`

**Applied fix:**
- New `lookupDevice(deviceId)`, which returns found, none, or unreadable.
- `_preparePhoneSend` gains the outcome `unreadable`. It refuses that one send and does not close the slot.
- The local caller gets `{ success: false, errorCode/code: 'PHONE_PAIRING_UNREADABLE' }` with a sentence naming the file. A relay gets the same as `mcp:error`.

**Covering tests:**
- `phone-slot.test.ts`: "a pairing file that cannot be read refuses that one send, sends the phone nothing, and keeps it attached".
- `phone-relay.test.ts`: "a forwarded frame while the pairing file cannot be read is refused to the relay alone, and the phone stays at the hub".

Without the fix, 2 failed.

##### IN-51: Pairing codes that had run out stayed in the file

**Status:** fixed
**Commit:** 43400d3
**Files modified:** `src/phone/phone-auth.ts`, `test/phone-auth.test.ts`, `test/pair-qr.test.ts`

**Applied fix:** every write drops codes with `exp < now`.

**Covering test:** "every write drops a pairing code that has run out, and keeps one that has not". Without the fix, 1 failed.

**Test adjusted:** the WR-53 `pair-qr` test added earlier in this pass used a fixed clock in 2023, so it now bases its codes on the real clock. This was a test added in this same pass, not an existing one.

##### IN-52: The move could carry a spent or expired code into a phone file that already had state

**Status:** fixed: requires human verification
**Commit:** c69eea4
**Files modified:** `src/phone/phone-auth.ts`, `test/phone-auth.test.ts`

**Applied fix:**
- Codes are carried only when the phone file is absent, and only those with `exp >= now`.
- The code count in the line is the number of shared codes present in the phone file when the run ends.
- If rewriting the shared file fails, the move reads it again. If it is unchanged, the reason is the new `shared-file-unwritable`, which settles. If it changed, the reason is `changed`.

**Covering tests:**
- "a run stopped between its two writes cannot bring a spent code back, and a code that ran out is not carried".
- "a shared file that is as it was read and cannot be rewritten is answered once, and the move is not tried again".

Without the fix, 3 failed.

**Existing test changed:** the merge test pinned merging codes into an existing phone file. It now expects `[codeInBoth]` and a count of 1. It was renamed to "records already in the phone file are kept, the shared file adds only phones and a cap that are new, and no code".

##### IN-53: The pairing files were read by path, through links

**Status:** fixed
**Commit:** 97fb01a
**Files modified:** `src/phone/phone-auth.ts`, `test/phone-auth.test.ts`

**Applied fix:** `readRegularFile` now works in this order:
1. With `privateDirectory`, it lstats the directory and refuses a link or a non-directory.
2. It lstats the file. This is kept because `shared-file.test.ts` counts these looks.
3. It opens with `O_RDONLY|O_NOFOLLOW|O_NONBLOCK`. ELOOP means "not a file".
4. It fstats the descriptor and reads from it.

The phone file is read with `privateDirectory`.

**Covering test:** "a file swapped for a link after it is looked at is not followed, and ~/.fsb as a link is not read through". Without the fix, 2 failed.

**Existing test changed:** "the rewrite of the shared file cannot make a file that has gone" moved its seam from `readFileSync` to `openSync`. Its assertions are the same.

**Behaviour change:** a phone file read through a linked `~/.fsb` now reads as nothing stored.

##### IN-55: `pair_phone` did not say when a code could not be cancelled, and left an image whose mode was not set

**Status:** fixed
**Commit:** 2fa6b14
**Files modified:** `src/phone/pair-tool.ts`, `test/pair-phone.test.ts`

**Applied fix:**
- `saveImage` removes the file when `chmodSync` throws.
- The render-failure result says either "The code was cancelled." or "The code could not be cancelled, and runs out within a minute."

**Covering test:** "an image whose mode cannot be set is removed, and the result says whether the code was cancelled". Without the fix, 1 failed.

##### IN-57: The diagnostics answer read the front app twice

**Status:** fixed
**Commit:** 35c2f7c
**Files modified:** `PhoneAccessibilityService.kt`, `DiagnosticsTest.kt`

**Applied fix:** `recordingBlocked` takes the foreground package as a parameter, which defaults to a fresh read. `diagnostics()` reads `foregroundInfo()` once and uses that value both for the blocked check and for the name it reports.

**Covering test:** the `DiagnosticsTest` source check of the answer body was updated to require the single read. Without the fix, 1 failed.

##### IN-58: The pairing screen led with the command and named `fsb-mcp-server`

**Status:** fixed
**Commit:** 3ee9a28
**Files modified:** `PairScanActivity.kt`, `PairCopyTest.kt`, `docs/android-distribution.md`

**Applied fix:** the panel reads:
- "Ask your agent to pair a phone."
- "OR IN YOUR TERMINAL"
- "node vendor/fsb/mcp/build/index.js pair --phone"
- "The code expires in about 60 seconds."

The doc's description of the screen was updated to match.

**Covering tests:**
- "pairingPanelLeadsWithAskingTheAgentAndNamesTheCommandAsTheDocsWriteIt"
- "theAgentLeadsAndTheCommandFollowsInOnePanel"

These replace the two tests that pinned the old order and command. Without the fix, 2 of 3 failed.

##### IN-60: A browser's screenshot could be read in the phone's shape

**Status:** fixed
**Commit:** 281affe
**Files modified:** `src/tools/screenshots.ts`, `test/phone-held-tools.test.ts`

**Applied fix:**
- The phone's shape (`image` with `mimeType` JPEG or PNG) is read only when the call was routed to a phone (`onBrowser`, `isPhoneBrowser`).
- The first bytes are checked against the named type. A phone answer without a matching image is `SCREENSHOT_CAPTURE_FAILED`, "The phone returned no image payload."
- A browser's answer is read with upstream's own two expressions and upstream's error text.

**Covering test:** "a screenshot is read in a phone's shape only when it comes from a phone, and a browser's as upstream reads it". Without the fix, 1 failed.

**Departure:** upstream's options line, `{ timeout: 45_000, targetTabId, readsOnly: ... }`, gained `onBrowser`. It is still one line.

##### IN-61: The phone entry took an unused clock, and did not say whether its pairing was stored

**Status:** fixed
**Commit:** 5aa8dff
**Files modified:** `src/phone/browser-entry.ts`, `src/tools/browsers.ts`, `test/phone-list-browsers.test.ts`

**Applied fix:**
- `phoneBrowserEntry` options are now `{ current, timeoutMs }`.
- New field `bindingStored`, which is false when the file does not hold the phone's pairing, or could not be read.

**Covering test:** "a pairing with no end and a pairing the file does not hold are told apart". Without the fix, 5 failed.

**Existing test changed:** `PHONE_ENTRY_KEYS` gains `bindingStored`.

##### IN-63: Paths with no test

**Status:** fixed
**Commit:** 5ee419e, for the one test this pass had not yet added.
**Files modified:** `PlatformGestureSink.kt`, `RecentsKeyTest.kt`, `android/DEVICE-GAP.md`

**Where each named path is now covered:**
- **WR-54, a Wi-Fi code on the hub** (pass 2, 1d3e1f8): `phone-slot.test.ts` "a code is good for one way in: ...", and `cable-listener.test.ts` "it refuses a Wi-Fi code and leaves it unspent, and the Wi-Fi listener refuses a cable code".
- **CR-51, `pair_phone` under `serve` with and without `--no-lan`** (pass 2, 0909c27): `lan-autostart.test.ts` "every server mode sets the listener up from its own --no-lan flag, and a tool call cannot open it against the flag", and `pair-phone.test.ts` "in a server that set up no Wi-Fi controller, or was started with --no-lan, the tool opens no listener and issues nothing".
- **WR-52, an update over an unreadable phone file** (this pass, a8974b7): "a write over a file this build cannot read refuses, names the file, and leaves it byte for byte".
- **WR-55, the sweep through a link** (pass 2, 2ece005): `pair-phone.test.ts` "a link in place of the image directory is refused before anything is swept, and nothing is removed through it".
- **CR-52, the diagnostics question while the screen guard would refuse** (this pass, 0adfe8e): `DiagnosticsTest` "theQuestionIsAnsweredBeforeTheScreenGuardAndNeverStopsTheAgent".
- **The recents mapping** (this commit):
  - `PlatformGestureSink` gains a seam, `var globalAction: (Int) -> Boolean = { action -> service.performGlobalAction(action) }`, like its existing `surfaceProtected`, `performOn` and `boundsOf` seams. Back, Home and Recents call it.
  - New test `RecentsKeyTest.platformSinkMapsEachKeyNameToItsOwnGlobalAction`. It builds the real sink on the JVM over a stub service. It checks that `recents`, `RECENTS`, `keycode_app_switch` and `KEYCODE_APP_SWITCH` ask for `GLOBAL_ACTION_RECENTS` (3), that `home` and `back` ask for their own actions, and that nothing is asked over a protected surface.
  - Red run: with the recents branch pointed at `GLOBAL_ACTION_HOME`, this test and the existing source-text test both failed.

**Behaviour:** the Android change is behaviour-identical. The same platform call is made through a function value.

#### Skipped Issues

##### IN-05 and IN-59: The device id in the roster

**File:** `vendor/fsb/mcp/src/bridge.ts`
**Reason:** left by decision. D-18 puts the device id in the roster, and since CR-02 nothing on the phone can read the roster.

##### IN-07

**File:** `vendor/fsb/mcp/test/phone-surface.test.ts`
**Reason:** left by decision. The fix edits `test/phone-surface.test.ts`, which another workspace owns and this pass must not edit.

##### IN-62

**File:** `vendor/fsb/mcp/server.json`
**Reason:** left by decision. The remote entry in `server.json` predates this phase.

##### IN-64: The recents screen may show what a blocked app would not

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/PlatformGestureSink.kt:188-190`
**Reason:** needs a device. No code was changed.
**What was done:** commit 9c7c17c adds a by-hand check to the Phase 10 entry of `android/DEVICE-GAP.md`, under "Also not run":
1. Open a blocked app (one the control panel lists under "Show blocked packages"), then an app that is not blocked.
2. Call `press_key` with `recents`, then `get_page_snapshot` and `capture_screenshot`.
3. Look for the blocked app's title or thumbnail.

The entry also says what to do if either shows it.

#### Existing tests changed because they pinned a defect

Each of these is described under its finding above. No other existing assertion was weakened or deleted.

- **CR-52:** `DiagnosticsTest` "serviceAnswersAtTheHeadOfThePhoneToolChain" was replaced, and one test was renamed.
- **IN-58:** the two `PairCopyTest` tests were replaced.
- **WR-52:** the `phone-auth.test.ts` assertion that a file not in the shape is replaced by the next write.
- **WR-58 and IN-61:** whole-entry comparisons in `phone-list-browsers.test.ts` and `shared-file.test.ts` gained the `usage` field. `PHONE_ENTRY_KEYS` gained `bindingStored`.
- **IN-52:** the merge test in `phone-auth.test.ts`.
- **IN-53:** the shared-rewrite test's seam moved from `readFileSync` to `openSync`, with the same assertions.
- **WR-62:**
  - the start-call tests in `phone-auth.test.ts` that asserted silence or `undefined`;
  - the give-way probe's line count;
  - the `index.ts` placement regex and import count in `shared-file.test.ts`.
- **WR-61:** the label expectation in `phone-held-tools.test.ts`.
- **WR-59:** "the phone is the current browser after list_tabs" in `phone-list-browsers.test.ts`.

#### Command results

All of these were run at the end of the pass, from the checkout path.

- `npm run build --prefix vendor/fsb/mcp`: exit 0.
- `node --import tsx --test vendor/fsb/mcp/test/*.test.ts`:
  - 419 tests in 41 suites; 419 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo.
  - Exit 0 in about 11 s. It exited by itself, with no `--test-force-exit`.
  - Pass 2 ended at 395; this pass added 24.
  - Run under the port guard with `HOME` set to a temporary directory. The guard refused 12 connects to 127.0.0.1:7227, all from one existing test (see below).
- `node --import tsx --test deploy/fsb-server/test/*.test.ts`: 34 pass, 0 fail, exit 0. No guarded port was touched.
- `node scripts/check-repo-boundary.mjs`: exit 0. With `--self-test`: exit 0.
- `node android/check-forbidden.mjs`: "forbidden scan clean (9 needles)", exit 0.
- From `android/`, `./gradlew :app:testDebugUnitTest :app:lintVitalRelease`:
  - BUILD SUCCESSFUL, exit 0.
  - The result XML files, cleared before the run, total 120 tests in 23 files: 0 failures, 0 errors, 1 skipped (the skip is by design).
  - Before this phase's review the count was 117. This pass added 2 in `DiagnosticsTest` and 1 in `RecentsKeyTest`.
- `cmp` against `.context/one-server/upstream-fsb-1a9abc52/mcp/src/`: `bridge-auth.ts`, `native-host/bootstrap.ts`, `tools/manual.ts`, `tools/read-only.ts` and `tools/annotations.ts` are all byte-equal.
- `diff` of `runtime.ts` against the snapshot: 4 lines added (the two imports and the two register calls), 0 removed.
- `git diff --stat f1d8d71..HEAD -- vendor/fsb/mcp/test/hub-stock.test.ts vendor/fsb/mcp/test/phone-surface.test.ts vendor/fsb/mcp/src/phone/recording-tools.ts`: empty.
- `git status --short`: clean apart from the untracked report files, `10-REVIEW-FIX-part1.md`, `10-REVIEW-FIX-part2.md`, and this file.
- `git log --format=%B f1d8d71..HEAD | grep -ci "co-authored-by\|generated with"`: 0.

#### For the orchestrator

- **A pre-existing test reaches for a real port.** `pair-qr.test.ts`, "pair --phone --host prints a Wi-Fi code for that address and creates the identity file", spawns the CLI through tsx. The CLI's `waitForListener(7227)` then probes 127.0.0.1:7227 about 12 times. Under this pass's guard every probe was refused and the test still passed. Run without a guard, it would connect to the owner's real port 7227. Fixing it needs a probe seam in the CLI, or a guard preload in that test's `runCli`. Neither is in this pass's findings, so it was left.
- **Upstream lines that changed** (no byte-equal file was touched):
  - `tools/browsers.ts`: `const defaultBrowser = ...` now calls `listedDefault` (WR-59).
  - `tools/screenshots.ts`: the options line gained `onBrowser` (IN-60), and the two image lines are upstream's expressions behind `phoneShot?.x ??`.
  - `bridge.ts`: lines were added only for IN-01, IN-02 and IN-03.
- **New move reasons:** `phone-file-busy` (does not settle), `shared-file-unwritable` (settles), and `phone-file-unreadable`.
- **New file on disk:** `~/.fsb/phone-auth.lock`, present only while a write holds it.
- **Server behaviour changes beyond the findings' own text:**
  - `serve` and `http` refuse to start while phone keys remain in `bridge-auth.json` (WR-62).
  - A phone file read through a linked `~/.fsb` reads as nothing stored (IN-53).
  - `list_browsers` gains a session hint when the session is on a phone (WR-59).
  - A drain also waits on a relay's call to a held phone (IN-03).
- **Android changes:**
  - The diagnostics path (CR-52, IN-57, and the WR-61 label check).
  - The pairing-screen copy (IN-58).
  - The behaviour-identical `globalAction` seam in `PlatformGestureSink` (IN-63).
  - Nothing else in the app changed.

---

_Fixed: 2026-12-12T13:54:50Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_

---

_Fixed: 2026-12-12_
_Fixer: Claude (gsd-code-fixer), three passes, with two orchestrator fixes_
_Iteration: 1_
