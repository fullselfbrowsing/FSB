---
phase: 10-one-server
plan: 03
subsystem: infra
tags: [fsb-mcp-server, bridge, relay, android, websocket, agent-cap, node-test]
one_liner: A call can now reach an android slot by key. Every frame to a phone is checked against its binding, stamped by the server, and narrowed. The bridge answers agent:register itself and the phone is sent nothing. A relay process lists and reaches a phone at the hub, and a phone on this process's own Wi-Fi listener is listed and reached in every bridge mode.

requires:
  - phase: 10-one-server
    provides: plan 10-02, the android slot, its key, deviceId, link, _deviceBindingLive, _attachDevice, and the phone message filter
  - phase: 08-wi-fi-pairing
    provides: lan-listener.ts and phone/lan-start.ts, unchanged
provides:
  - one preparation step for every frame on its way to a phone (_preparePhoneSend), used by sendAndWait and by the hub's relay handler
  - the bridge's own answer to agent:register for a phone, with the agent cap and the release of claims
  - phone/adapt.ts with phoneWirePayload and isPhoneBrowser
  - the relay path to a phone at the hub, and link on a relay's roster entries
  - a phone held by this process listed and reached as hub, relay, disconnected, before connect resolves, and after a promotion
  - test/phone-relay.test.ts (31 tests), 15 more tests in test/phone-slot.test.ts, lan-listener.test.ts fully green
  - the still-red list on this tree with the plan that closes each entry
affects: [10-04, 10-05, 10-06]

tech-stack:
  added: []
  patterns:
    - "Everything written to a phone goes through one method that returns an outcome (send, registered, cap, unpaired); the local caller and the relay handler each turn that outcome into their own kind of answer"
    - "A phone's answer is accepted only when a route recorded for that frame names that phone, in every mode"
    - "A change of mode is waited for on currentMode with shortened promotion and reconnect options, never with a fixed sleep"
    - "Each guard added to the bridge is shown by breaking it for one run and reading which tests fail"

key-files:
  created:
    - vendor/fsb/mcp/src/phone/adapt.ts
    - vendor/fsb/mcp/test/phone-relay.test.ts
  modified:
    - vendor/fsb/mcp/src/bridge.ts
    - vendor/fsb/mcp/test/phone-slot.test.ts
    - vendor/fsb/mcp/test/lan-listener.test.ts

key-decisions:
  - "The bridge answers agent:register for a phone in every mode and the phone never receives it; an empty-string agentId is treated as absent and a fresh id is minted"
  - "A claim is released when its slot's socket closes unless another attached phone's slot also remembers that agent, because the cap counts agents and not registrations"
  - "A phone's answer is routed only when messageOrigin names that phone for that id, so a phone held by a relay cannot settle the relay's own calls to its hub; a hub frame cannot settle a call to a held phone either"
  - "The relay-side gate skip is kept as the plan asks although this build's relay already counts a phone-only roster as connected; _applyRelayState is not changed"
  - "A failed call to a held phone always takes its route with it (timeout, hub drop, retired hub connection), so isIdle is true afterwards"
  - "OS-SLOT, OS-RELAY, and OS-DIFF are left unchecked; OS-RELAY holds at the bridge level and no tool can drive a phone until plans 10-04 and 10-05"

patterns-established:
  - "A fake hub is a socket server that welcomes one relay with a roster the test chooses, or with none; what the relay wrote to it is read after a ping round trip"
  - "A hub losing its listener is simulated on the hub's own HTTP server: close it and emit the error upstream reacts to"

requirements-completed: []

duration: 46min
completed: 2026-12-11
---

# Phase 10 Plan 03: Sends to a phone, the phone through a relay, and a held phone in every mode Summary

**A call can now reach an android slot by key. Every frame to a phone is checked against its binding, stamped by the server, and narrowed to what the phone's handler reads. The bridge answers `agent:register` itself and the phone is sent nothing. A second server process lists a phone attached at the hub and reaches it through the hub, and a phone on this process's own Wi-Fi listener is listed and reached whatever this bridge is to the hub port. No tool reshapes its arguments for a phone yet: that is plan 10-04.**

## Performance

- **Duration:** about 46 minutes
- **Started:** 2026-12-11T23:09:18Z
- **Completed:** 2026-12-11T23:55:00Z, to the nearest minute
- **Tasks:** 3 of 3, one commit each
- **Files changed:** 5 (2,421 insertions, 50 deletions). 1,505 of the insertions are the new `phone-relay.test.ts` and 516 are in `phone-slot.test.ts`. `bridge.ts` gained 323 lines and lost 17.

## Accomplishments

- A frame sent with `browser` set to a phone's key arrives with `device` equal to the slot's own device id, with no `browser` field, and without any `device` the caller put at the top level or in the payload.
- A binding that has run out or has been removed from `bridge-auth.json` is found before the send. The slot is closed with 1008 "Pairing ended", nothing is written, and the call fails as `BROWSER_NOT_CONNECTED`. This holds for a local call, for a registration, and for a frame a relay forwards.
- `agent:register` addressed to a phone is answered by the bridge. The phone receives no frame, so a phone that answers nothing cannot hold a session up. `AgentScope.forBrowser(key).ensure(bridge)` works against a hub, through a relay, and against a bridge in any other mode that holds the phone.
- The agent cap is enforced where the bridge answers. With a cap of one, a second agent is refused with `AGENT_CAP_REACHED` carrying `cap: 1` and `active: 1`, locally and through a relay.
- A relay process lists a phone attached at the hub with its kind and its link, and reaches it by key with the hub's stamp, cap, and binding check, also when the hub holds a phone and no extension.
- A phone attached through the Wi-Fi listener is listed and reached when this process is the hub, a relay behind any hub, not connected at all, attached before `connect()` resolves, or newly promoted to hub with no extension. It stays when the hub gives up its port and is closed at shutdown.
- `lan-listener.test.ts` passes 14 of 14 with its 14 test names kept. The whole vendored suite now returns without `--test-force-exit`.
- `hub-stock.test.ts` is byte-identical to its state at the end of plan 10-01 and passes 6 of 6. No test that was green at the end of 10-02 is red.

## Task Commits

1. **Task 1: Sends to a phone on the hub, and the register answer** - `64f8826` (feat)
2. **Task 2: The phone through a relay** - `528dfc9` (feat)
3. **Task 3: A phone attached to this process is reachable in every bridge mode** - `214543f` (feat)

No commit carries a Co-Authored-By trailer or a "Generated with" line (`git log --format=%B 9ede202..HEAD | grep -c -i "co-authored-by"` prints 0). Nothing was pushed. No remote was added: the only remote is this repository's own `origin`.

## How the bridge answers agent:register for a phone

The answer is made in `_preparePhoneSend`, the one step every frame to a phone passes. The phone app has no handler for `agent:register` and would answer `not-ready`, so the frame is never sent.

1. **Binding first.** If the slot's device has no unexpired record in `bridge-auth.json`, the slot is closed with 1008 and the registration fails as `BROWSER_NOT_CONNECTED`. Nothing is claimed.
2. **The id.** `payload.agentId` when it is a non-empty string. Otherwise `randomBytes(16).toString('hex')`.
3. **The cap.** `claimAgent(agentId)`. An id that is already claimed claims nothing more, so the same agent registering twice holds one place.
4. **Granted.** The id is remembered on the slot (`slot.agentIds`) and the answer is `{ success: true, agentId, agentIdShort }`, where `agentIdShort` is the first 8 characters of the id.
5. **Refused.** `AGENT_CAP_REACHED` with `cap` and `active`.

How the answer leaves depends on who asked:

| Caller | Granted | Refused by the cap | Binding ended |
|--------|---------|--------------------|---------------|
| This process (`sendAndWait`) | resolves with the answer at once. No pending entry, no timer, no `messageOrigin` entry, so `isIdle()` is true straight after | rejects with `Object.assign(new Error('AGENT_CAP_REACHED'), claim)`: `errorCode`, `cap`, `active` are on the error | rejects with upstream's `BROWSER_NOT_CONNECTED` error for that key |
| A relay, through the hub | `{ id, type: 'mcp:result', payload: { success: true, agentId, agentIdShort } }` on that relay's socket | `{ id, type: 'mcp:error', payload: { success: false, error, errorCode, code: all 'AGENT_CAP_REACHED', cap, active } }` | `{ id, type: 'mcp:error', payload: { success: false, error: 'browser_not_connected', code: 'BROWSER_NOT_CONNECTED', browser, connectedBrowsers } }` |

A relay's `sendAndWait` resolves with whatever payload the hub answered, so a refused registration reaches `AgentScope.ensure` as `success: false` and `ensure` throws an error whose message contains `AGENT_CAP_REACHED`. Tested.

**When claims end.** `releaseAgent` runs for each id a slot remembers when that slot's socket closes (a socket replaced by the same device included), when its binding is found ended, and at `disconnect()`. An id that another attached phone's slot also remembers keeps its place: the cap counts agents, not registrations. The claim registry is one set per process (`phone/ownership-cap.ts`), so the cap counts the agents registered against all the phones one process holds. A registration a relay forwards is claimed in the hub's process, where the phone is.

The same answer is given in every mode for a phone this process holds, because `sendAndWait` runs the same step for a held phone whatever the mode.

## Sends to a phone

`_preparePhoneSend(slot, frame)` returns one of four outcomes: `send` with the frame to write, `registered`, `cap`, or `unpaired`. `sendAndWait` (through `_prepareLocalPhoneSend`) and the hub's relay handler (through `_forwardRelayFrameToPhone`) each turn the outcome into their own kind of answer.

- **Binding.** `_deviceBindingLive(slot.deviceId)` is read before every send. A dead binding releases the slot's claims, sets the slot's close cause to `device_binding_ended`, logs the key (never the device id or the secret), and closes with 1008. A call the phone was still holding is rejected by upstream's close handler with "Extension disconnected" and that reason.
- **Narrow.** `phoneWirePayload(type, payload)` in `phone/adapt.ts`. For a message type served by a `PHONE_TOOLS` entry it keeps only the keys in that entry's `inputSchema.properties`. Any other type passes unchanged. So an `mcp:fill-credential` payload with `credential_id`, `ref`, `agentId`, `recordingCallId`, and `connectionId` arrives with exactly `credential_id` and `ref`, and an `mcp:execute-action` payload keeps `agentId`.
- **Stamp.** `stampDevice(frame, slot.deviceId)` replaces any `device` at the top level and inside the payload. The `browser` field is not on the wire.
- **The error for an ended pairing** lists what a call can still name from here, without the phone being closed: as the hub its own slots, as a relay the hub's browsers beside the phones this process holds.

## The phone through a relay

- **Hub side.** `_handleRelayClientMessage` calls upstream's `_slotForRelayFrame` as before. When the slot is android it hands the frame to `_forwardRelayFrameToPhone`, which runs the preparation step. A frame to forward is recorded in `messageOrigin` as upstream records a browser's and written to the phone stamped, narrowed, and without `browser`. The body of `_slotForRelayFrame` equals the snapshot's.
- **A relay frame that names no browser** keeps using upstream's legacy binding or `_defaultSlot()`, neither of which can be a phone. With only a phone at the hub such a frame is answered `extension_not_connected` and the phone is sent nothing.
- **Roster.** `parseRoster` copies `link` when the entry's kind is android and the value is `usb` or `wifi`. Any other value is dropped, and a browser entry never takes one.
- **Relay side.** `sendAndWait` reads `browser` before the gate. `_hubListsPhone(browser)` is true when the bridge is a relay, the hub connection is open, and `browser` is the key of an android entry in the hub's roster. Such a call skips the not-connected gate. See Deviations, item 8: on this build the relay's `connected` flag is already true whenever that holds, so the skip changes nothing today.

## A phone held by this process, in every mode

A phone that came in through this process's Wi-Fi listener is in `slots` whatever the bridge's mode. From this plan on:

- **The gate.** `sendAndWait` looks the call's `browser` up in `slots` first (`_localPhone`). When it names an android slot the not-connected gate is skipped in every mode, the preparation step runs, the pending entry carries `browser: key` and no `relayBrowser`, `messageOrigin` records `{ origin: 'local', browser: key }`, and the frame is written to that slot's socket. The timeout handler removes the route in any mode.
- **The roster.** `browserRoster` is `_hubRoster()` as the hub. Otherwise it is the hub's roster less any key held here, plus the android slots held here. With no phone held here it is what upstream returns, null included.
- **`isConnected`** is upstream's value, or true when the roster has an android entry. `isConnectedTo` needed no edit.
- **`_closeHubSockets`** takes the Wi-Fi phones out of the map, lets upstream clear and close the rest, and puts them back. A phone on the hub's own port closes with the hub's server. `disconnect()` closes whatever remains.
- **`_registerExtensionClient`.** The two assignments to `connected` and the three to `lastDisconnectReason`, at attach, at replacement, and in the close handler, run only in hub mode. A phone attaching to a relay, or leaving it, changes nothing that bridge knows of its hub. No other assignment to `connected` was added, and nothing recomputes it on promotion.

After a promotion, or after `connect()` resolves as hub with a phone already attached, upstream's `connected` flag is false until a browser or a phone attaches in hub mode. A call that names the phone is not held to that flag. A call that names no browser is refused with upstream's `extension_not_connected` message and the phone is sent nothing. `topology.extensionConnected` reads false in that state while `isConnected` is true.

### Known limits

1. **A call in flight to a held phone is rejected when the hub connection drops or this process leaves hub mode.** Upstream rejects every pending request there ("Lost connection to hub", or "Bridge disconnected" with the reason). The phone itself stays attached, and a call made after that reaches it in every mode, including after this process promotes to hub with no extension attached. Both halves are tested, and the rejected call leaves no route behind.
2. **Behind a hub that sends no roster, the roster is the held phone alone.** That hub's one browser has no key, so it cannot be named while a phone is held here. A call that names no browser still goes to that hub as the frame it has always understood. Tested.
3. **A stock relay attached to our hub does not list the phone.** Upstream's `parseRoster` skips a kind its `isBrowserKind` does not know. It sees its browsers as before. This is from 10-CONTEXT.md and the plan's threat register (T-10-22, accepted); nothing in this plan changes it.

## New members in bridge.ts

All in the section headed "Phones" unless noted.

| Member | What it does |
|--------|--------------|
| `ExtensionSlot.agentIds?` | The agents registered against an android slot |
| `PhoneSend<T>` (type) | The four outcomes of the preparation step |
| `_preparePhoneSend(slot, frame)` | Binding check, the register answer, narrowing, and the stamp |
| `_phoneRegistration(agentId)` | `{ success: true, agentId, agentIdShort }` |
| `_prepareLocalPhoneSend(slot, frame)` | The step for this process's own call: throws a refusal, returns the answer or the frame |
| `_localPhone(browser)` | The android slot a call names, when this process holds it |
| `_withLocalPhones(hubRoster)` | The roster of a bridge that is not the hub |
| `_takeWifiPhones()` | Takes the Wi-Fi phones out of `slots` for `_closeHubSockets` to put back |
| `_closeLocalPhones()` | Closes every slot still held at shutdown and releases its claims |
| `_forwardRelayFrameToPhone(clientId, slot, parsed)` | The hub's handling of a relay's frame for a phone |
| `_hubListsPhone(browser)` | Whether a call names a phone in the roster of the hub this process relays through |
| `_phoneUnpairedError(slot)` | `BROWSER_NOT_CONNECTED` for a phone whose pairing has ended |
| `_closeUnpairedPhone(slot)` | Releases the claims and closes with 1008 |
| `_releasePhoneClaims(slot)` | `releaseAgent` for each remembered id no other slot remembers |

Upstream methods that gained or changed lines in this plan: `sendAndWait`, the `isConnected` and `browserRoster` getters, `disconnect`, `_closeHubSockets`, `_registerExtensionClient`, `_handleRelayClientMessage` (one branch), `parseRoster`, the relay's hub-close handler, `_handleRelayResponse`, and `_forgetRetiredHubConnection` (one statement each). From plan 10-02: `_attachDevice` (the close listener that releases claims) and `_handlePhoneMessage` (the route check).

Not changed: the constructor and its loopback check, `_slotForRelayFrame`, `_applyRelayState`, `_startAsHub`'s listening handler, `_attemptPromotion`, `_abandonHub`, `_takeOverHub`, `lan-listener.ts`, `phone/lan-start.ts`, `agent-scope.ts` (equal to the snapshot).

## Upstream lines changed in bridge.ts

Counted with `diff .context/one-server/upstream-fsb-1a9abc52/mcp/src/bridge.ts vendor/fsb/mcp/src/bridge.ts`. Lines beginning `<` are upstream lines removed or changed, lines beginning `>` are lines we added.

**14 upstream lines changed, 694 lines added.** The plan's limit is 60. At the end of plan 10-02 it was 1 and 375.

| Upstream line | Where | Plan |
|---------------|-------|------|
| `handleProtocols: (protocols) => ...` | `_startAsHub` | 10-02 |
| `const fullMsg: MCPMessage = { id, ...body };` | `sendAndWait` | 10-03 task 1 |
| `if (!this.connected) {` | `sendAndWait` | 10-03 task 2, again in task 3 |
| `let slot: ExtensionSlot \| null = null;` | `sendAndWait` | 10-03 task 3 |
| `if (this.mode === 'hub') {` | `sendAndWait` | 10-03 task 3 |
| `if (this.mode === 'hub') this.messageOrigin.delete(id);` | `sendAndWait`, the timeout handler | 10-03 task 3 |
| `...(this.mode === 'relay' ? { relayBrowser: browser } : {}),` | `sendAndWait` | 10-03 task 3 |
| `return this.topology.extensionConnected;` | `isConnected` | 10-03 task 3 |
| `return this.mode === 'relay' ? this.relayBrowsers : null;` | `browserRoster` | 10-03 task 3 |
| `this.lastDisconnectReason = 'extension_replaced';` | `_registerExtensionClient` | 10-03 task 3 |
| `this.connected = true;` | `_registerExtensionClient` | 10-03 task 3 |
| `this.lastDisconnectReason = null;` | `_registerExtensionClient` | 10-03 task 3 |
| `this.connected = this.slots.size > 0;` | `_registerExtensionClient`, the close handler | 10-03 task 3 |
| `this.lastDisconnectReason = cause;` | `_registerExtensionClient`, the close handler | 10-03 task 3 |

`runtime.ts`, `tools/manual.ts`, and `tools/read-only.ts` are byte-identical to the snapshot. `BRIDGE_NON_LOOPBACK_BIND` occurs twice in our `bridge.ts` and twice in the snapshot's.

## Still red

The whole vendored suite was run at HEAD (`214543f`) with `node --import tsx --test --test-reporter=tap vendor/fsb/mcp/test/*.test.ts`: **156 entries, 150 pass, 6 fail.** Before this plan's first edit it was 110 entries, 98 pass, 12 fail. The 46 added entries are this plan's tests and all pass. The six tests of `lan-listener.test.ts` that were red are green. Every failure below is on the list in the plan's setup block, and no test outside that list fails.

**The suite now returns without `--test-force-exit`.** Run without the flag it finished in about 5 seconds with the same 156, 150, and 6. Run with the flag it gives the same totals.

| File | Test | Fails because | Closed by |
|------|------|---------------|-----------|
| `vendor/fsb/mcp/test/device-socket.test.ts` | authenticated device receives a server-stamped register and a snapshot | the device authenticates and attaches; the test then waits for a connect-time `agent:register`, which this design does not send (`assert.ok(register)`) | 10-04 |
| `vendor/fsb/mcp/test/device-socket.test.ts` | device socket does not replace the chrome slot | `bridge.requirePhoneDevice is not a function` | 10-04 |
| `vendor/fsb/mcp/test/pair-qr.test.ts` | a fake socket completes device:pair once and the secret authenticates a second socket | pairing and the second socket's auth succeed; the test then waits for `agent:register` (`assert.ok(register)`) | 10-04 |
| `vendor/fsb/mcp/test/phone-surface.test.ts` | --phone hides the ten tools and the later tools | `createRuntime({ phone: true })` no longer filters; `hover` is registered | 10-04 |
| `vendor/fsb/mcp/test/phone-surface.test.ts` | nearby phone tools enforce their argument shapes and preserve device refusals | `createRuntime({ phone: true })` registers upstream's `fill_credential` arguments | 10-04 |
| `vendor/fsb/mcp/test/queue-ownership.test.ts` | the file does not load, so none of its five tests run | it imports `dispatchManualAction`, which `tools/manual.ts` no longer exports | 10-04 |

**Turned green by this plan:** all six red tests of `vendor/fsb/mcp/test/lan-listener.test.ts`.

**Green where the plan's list allowed red:** `vendor/fsb/mcp/test/defects.test.ts` passes, as it did at the end of 10-02.

**Not run:** `scripts/check-lan-interop.mjs` still calls `bridge.requirePhoneDevice()` (line 46) and `bridge.hasAuthenticatedDevice()` (line 87). I read it and did not run it. Closed by 10-04.

**Relay harness**, `node --import tsx --test --test-force-exit --test-reporter=tap deploy/fsb-server/test/*.test.ts`, run at HEAD: **34 tests, 33 pass, 1 fail**, the same as at the end of 10-02.

| File | Test | Fails because | Closed by |
|------|------|---------------|-----------|
| `deploy/fsb-server/test/long-action.test.ts` | nearby stdio hides the three tools and the remote list advertises them | `createRuntime({ phone: true })` no longer hides `run_task` | 10-06 |

## Tests written

`vendor/fsb/mcp/test/phone-slot.test.ts`, 15 more tests in a new block "sends to a phone" (44 in the file). The plan's 14 invariants for Task 1, and one more: `phoneWirePayload` and `isPhoneBrowser` tested as pure functions. The claims test also covers the same device replacing its socket and an agent registered against two phones.

`vendor/fsb/mcp/test/phone-relay.test.ts`, new, 31 tests in two blocks. It has its own harness: fake phone, extension, and relay ends that keep every frame they are sent, a hub, a relay of that hub, a Wi-Fi listener per bridge, and a fake hub that welcomes one relay with a roster the test chooses.

- **A phone at the hub, reached through a relay (14 tests).** The plan's ten invariants for Task 2, and four more: `link` is kept only when it is `usb` or `wifi` and never for a browser; a vault fill forwarded for a relay arrives narrowed; a forwarded registration after the binding is removed is refused and claims nothing; the gate skip, shown by forcing the relay's `connected` flag false in the same turn as each call.
- **A phone this process holds itself, in every mode (17 tests).** The plan's twelve invariants for Task 3, and more:
  - a phone held by a relay cannot settle the relay's call to its hub by naming its id;
  - a hub cannot settle a call to a phone its relay holds, and its progress frames reach no listener;
  - the hub's last browser leaving fails no call in flight to the relay's own phone, and the phone coming back on a new socket leaves what the relay was told of its hub as it was;
  - a call to a held phone that is never answered times out and leaves no route behind, as a relay and while disconnected;
  - a call that fails with a retired hub connection leaves no route behind (see Deviations, item 5);
  - a held phone whose binding is removed is closed and sent nothing in relay mode, the error lists the hub's browser, and the hub's extension stays reachable;
  - a shutdown closes every phone a bridge holds and gives back its agents, in every mode.

`vendor/fsb/mcp/test/lan-listener.test.ts`: six tests rewritten only where the removed members forced it. Calls to `requirePhoneDevice` are gone, `hasAuthenticatedDevice` became a check of the `browserRoster` property for an android entry, the phone's key is passed as `browser`, and the waits for a connect-time `agent:register` became a wait for the roster entry followed by a real send whose stamp is read. The 14 names are the ones the file had at 9ede202.

### Checks made by breaking the code

Each row is one change made to `bridge.ts` for one run of the tests named, after which the file was restored and compared byte for byte with a saved copy. Tasks 1 and 2 had nine such runs between them (the stamp, the binding check, the narrowing, the close release, the other-slot check, sending a registration on to the phone, the android branch in the relay handler, copying `link`, and the relay-side gate skip). Each made the tests for that rule fail. Task 3's nineteen:

| Change made for one run | Tests that failed |
|-------------------------|-------------------|
| The gate ignores a held phone | 12, in both files |
| A held phone is used only as the hub | 16, in both files |
| The timeout handler removes the route only in hub mode | the timeout test |
| A call to a held phone carries `relayBrowser` | the hub's-last-browser test |
| `isConnected` ignores a phone | 7 |
| The roster leaves held phones out | 12 |
| Wi-Fi phones are closed with the hub's sockets | the lost-listener test |
| Attach sets `connected` in every mode | 3 |
| Attach clears `lastDisconnectReason` in every mode | the hub's-last-browser test |
| The close handler sets `connected` in every mode | 2 |
| The close handler sets `lastDisconnectReason` in every mode | 2 |
| Replacement sets `lastDisconnectReason` in every mode | the hub's-last-browser test |
| A phone's answer is not held to its route | the phone-forgery test |
| A hub frame may settle a call to a held phone | the hub-forgery test |
| A hub drop leaves the route of a failed call | the hub-drop test |
| A retired hub close leaves the route of a failed call | the retired-connection test |
| Shutdown leaves held phones open | the shutdown test |
| A hub's entry under a held key is kept | the same-key test |
| The ended-pairing error lists only this process's slots | the binding test in relay mode |

## Verify commands and acceptance criteria

Every check was run again at HEAD (`214543f`).

| Task | Check | Result |
|------|-------|--------|
| 1 | Verify command (slot and stock tests, build) | exit 0, 50 of 50 |
| 1 | `bridge.ts` contains `stampDevice`, `claimAgent`, `releaseAgent`, `AGENT_CAP_REACHED`, `agentIdShort`, `phoneWirePayload` | 2, 2, 2, 1, 1, 3 |
| 1 | `phone/adapt.ts` contains both `export function` lines | 2 |
| 1 | `phone-slot.test.ts` contains `agentIdShort`, `AGENT_CAP_REACHED`, `isIdle` | 2, 4, 7 |
| 1 | Replay tool names in `phone/adapt.ts` outside comments | 0 |
| 1 | `grep -v '^ *//' bridge.ts \| grep -c -E "console\.(log\|error)\([^)]*secret"` prints 0 | **prints 1, not 0.** See Deviations, item 6: the one match is an upstream line, identical in the snapshot, which also prints 1. No line this plan added matches |
| 2 | Verify command (relay, slot, and stock tests, build) | exit 0, 81 of 81 |
| 2 | `phone-relay.test.ts` has at least ten tests and contains `AGENT_CAP_REACHED`, `isConnectedTo`, `browserRoster` | 31 tests; 5, 14, 15 |
| 2 | `browserRoster()` outside comments in `phone-relay.test.ts` | 0 |
| 2 | Body of `_slotForRelayFrame` equals the snapshot's | 35 lines each, diff exits 0 |
| 2 | `hub-stock.test.ts` unchanged since plan 10-01 | last commit to touch it is `c226be1` |
| 3 | Verify command (five test files, build, `cmp` of the three files, boundary check) | exit 0, 105 of 105 |
| 3 | Every test in `lan-listener.test.ts` passes | 14 of 14 |
| 3 | `requirePhoneDevice`, `hasAuthenticatedDevice`, `browserRoster()` outside comments in `lan-listener.test.ts` | 0 |
| 3 | The 14 test names of `lan-listener.test.ts` at 9ede202 are all present | `diff` of the two `grep "test('"` outputs is empty |
| 3 | `phone-relay.test.ts` contains `currentMode` and a test whose name contains "promotes" | 14 and 1 |
| 3 | `lan-listener.ts` and `phone/lan-start.ts` unchanged against 9ede202 | exit 0 |
| 3 | Upstream lines changed in `bridge.ts` at most 60 | 14 |
| 3 | The `BRIDGE_NON_LOOPBACK_BIND` case of `hub-stock.test.ts` passes, and the count equals the snapshot's | passes; 2 and 2 |
| 3 | This summary states the known limits and has a section titled Still red | this file |
| 3 | Co-Authored-By count in `9ede202..HEAD` | 0 |
| Plan | `npm run build --prefix vendor/fsb/mcp` | exit 0 |
| Plan | The four test files of the plan's verification block | exit 0, 95 of 95 |
| Plan | Whole vendored suite read against the list | 6 failures, all on the list |
| Plan | `node scripts/check-repo-boundary.mjs` | exit 0 |
| Plan | `cmp` of `runtime.ts`, `tools/manual.ts`, `tools/read-only.ts` against the snapshot | exit 0 for each |
| Rules | `hub-stock.test.ts` byte-identical | sha1 `08e2b8c4272bfd594e204f1d6b8e54e11bd86a9a` |
| Rules | `recording-tools.ts`, `phone-surface.test.ts`, `ai/tool-definitions.cjs` unchanged in this plan | exit 0 |
| Rules | `get_session_replay` or `replay_session` in a line this plan added | none |
| Rules | Files changed since the end of plan 10-02 | the five named under Files, all in `vendor/fsb/mcp`. Nothing in `android/`, `deploy/`, or `scripts/` |
| Rules | Digest of `.context/one-server/` | `781b4314766beb8a6d65a9af98f02ce476fefe39`, 171 files |
| Rules | The constructor's loopback check | untouched; `hub-stock.test.ts` case 6 passes |

## Files Created/Modified

- `vendor/fsb/mcp/src/phone/adapt.ts` - new. `isPhoneBrowser` and `phoneWirePayload`. Plan 10-04 adds the rest.
- `vendor/fsb/mcp/src/bridge.ts` - the preparation step, the register answer, the relay path, a held phone in every mode.
- `vendor/fsb/mcp/test/phone-slot.test.ts` - the block "sends to a phone".
- `vendor/fsb/mcp/test/phone-relay.test.ts` - new.
- `vendor/fsb/mcp/test/lan-listener.test.ts` - six tests moved to the slot path.

## Decisions Made

- One method decides what happens to a frame for a phone and two small callers turn its outcome into an answer. The local path throws or resolves, the relay path writes a frame to the relay. Neither repeats the binding, the cap, the narrowing, or the stamp.
- `link` is copied for android entries only. A browser entry that carries a `link` does not get one.
- The ended-pairing error leaves the closing phone out of `connectedBrowsers`. Its slot is still in the map until the socket has closed, and listing it would point a caller back at a phone that can be sent nothing.
- A dead binding releases the slot's claims at once, not when the close completes, so a registration that follows immediately is not counted against an agent that is already gone.
- `_closeLocalPhones` clears the map before it closes the sockets, as upstream does for the hub's sockets, so each socket's close handler sees a stale slot and leaves the bridge state to `disconnect()`.
- OS-SLOT and OS-DIFF stay unchecked, as in plans 10-01 and 10-02. OS-RELAY is also left unchecked: see Deviations, item 12.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] A phone held by a relay could settle that relay's own calls to its hub**
- **Found during:** Task 3, while reading how a phone's answer is routed outside hub mode
- **Issue:** The phone filter from plan 10-02 handed every `mcp:result`, `mcp:error`, and `mcp:progress` to upstream's `_handleExtensionMessage`. As a hub, upstream holds an answer to the route its request left. A relay's calls to its hub leave no route in the relay, so a phone attached to that relay could have resolved one of them by naming its id, with any payload it liked. Before this plan no phone could be held by a relay and be useful, so this is new surface.
- **Fix:** `_handlePhoneMessage` passes an answer on only when `messageOrigin` holds a route for that id that names this phone's key. Every frame a phone is sent leaves such a route, in every mode.
- **Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/phone-relay.test.ts`
- **Verification:** "a phone a relay holds cannot settle the relay's call to its hub by naming its id". With the check removed the test fails.
- **Committed in:** `214543f`

**2. [Rule 2 - Missing critical] A hub could settle a call to a phone its relay holds**
- **Found during:** Task 3
- **Issue:** `_handleRelayResponse` resolves a pending call for any id the hub names. A call to a held phone is pending in the same map, so a frame from the hub could have answered for the phone.
- **Fix:** `_handleRelayResponse` returns at once when the route for that id is a local one.
- **Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/phone-relay.test.ts`
- **Verification:** "a hub cannot settle a call to a phone its relay holds". With the line removed the test fails.
- **Committed in:** `214543f`

**3. [Rule 1 - Bug] A call to a held phone that failed left its route behind, so isIdle() stayed false**
- **Found during:** Task 3. The hub-drop case is the plan checker's second note; the other two were found beside it.
- **Issue:** A call to a held phone records a route in every mode. Upstream removes routes only as a hub. Three failures left one behind: the timeout outside hub mode, the relay's hub-close handler, and `_forgetRetiredHubConnection`. A process that is never idle cannot step down, uninstall, or hand the hub over.
- **Fix:** One line in each of the three places.
- **Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/phone-relay.test.ts`
- **Verification:** Three tests assert `isIdle()` is true after the failure, and each fails with its line removed.
- **Committed in:** `214543f`

**4. [Rule 1 - Bug] The ended-pairing error listed no browser a relay could still name**
- **Found during:** Task 3, while writing the binding test in relay mode
- **Issue:** `_phoneUnpairedError` built `connectedBrowsers` from this process's own slots. In a relay that holds a phone that list is only the phones held here, so the error said nothing was connected while the hub's browser was reachable.
- **Fix:** The list is the keys of the `browserRoster` property, without the phone being closed. As the hub that is the same list as before.
- **Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/phone-relay.test.ts`
- **Verification:** The binding test in relay mode expects the hub's browser key in the list. With the old line it fails.
- **Committed in:** `214543f`

### Other departures

**5. One test reaches into the bridge.** "a call to a held phone that fails with a retired hub connection leaves no route behind" sets `retiredRequestIds` and calls `_forgetRetiredHubConnection` by hand. The real path is the local service taking the port over from a hub, which needs a running service to answer a health probe. The test says so in a comment. The line it guards is not shown by any test that goes through the real handover.

**6. The Task 1 acceptance check for secrets in log lines prints 1, not 0.** The one line the grep matches is upstream's own `console.error` that says "No bridge pairing secret; staying a relay of hub ...". It prints no secret. It is identical in the snapshot, where the same grep also prints 1, and the diff of the matching lines between the two files is empty. I did not edit an upstream line to make the count 0. No log line this plan added names a secret or a device id: the one new line logs the slot's key.

**7. An empty-string `agentId` is treated as absent.** The plan says to take `payload.agentId` "when it is a string". An empty string would be claimed as an agent with no name and would make `agentIdShort` empty, which `AgentScope.ensure` ignores. A fresh id is minted instead.

**8. The relay-side gate skip does nothing on this build, and `_applyRelayState` was left alone.** The plan says a relay's `connected` flag is false when the hub holds only a phone. Here it is true, because `_applyRelayState` derives it from the roster's length and the roster keeps android entries. The skip is in place as the plan asks and is shown by a test that forces the flag false in the same turn as each call. Per the plan checker's note I did not change `_applyRelayState`: making the flag false there would reject calls in flight to a phone when the hub's last browser leaves. This also answers the first note for plan 10-03 in the 10-02 summary: a relay of a phone-only hub reports `isConnected` true.

**9. The listener-lost path stands in for "a hub that releases its port".** Upstream leaves hub mode through `_abandonHub`, reached from a server error with the listener gone, from a finished handover to the local service, and from a failed handover whose listener could not be reopened. The test closes the hub's HTTP server and emits the error upstream reacts to, which is the first of those. The handover paths call the same method and are not driven by a test. After a finished handover upstream rejoins the new hub as a relay, so a phone kept through it is then a held phone in relay mode.

**10. Tests beyond the plan's lists.** One in `phone-slot.test.ts`, four in the first block of `phone-relay.test.ts`, and the seven named under Tests written in the second block. The plan's twelve Task 3 invariants are spread over ten tests: invariant 5 is in the lost-listener and shutdown tests, 6 is the same-key test, 7 is in the first and the no-roster tests, and 11 is asserted inside the tests for 8, 9, and 10.

**11. The whole vendored suite was run four times, not once.** A baseline before the first edit. Once at HEAD with `--test-force-exit`, once without it to answer whether it returns, and the relay harness once. The outputs are in a scratch directory outside the repository.

**12. No requirement was marked complete.** `requirements.mark-complete` was not run and REQUIREMENTS.md is unchanged. OS-SLOT and OS-DIFF are shared with later plans, as before. OS-RELAY is carried by this plan alone, and at the bridge level it holds: a second bridge lists and reaches the phone through the hub, and a held phone is reached when another process owns the port. Its box is still left unchecked, because what a person would try does not work yet: no tool reshapes a call for a phone until plan 10-04 and `list_browsers` does not show one until plan 10-05. The "stock server owns the port" half is shown against our own hub and against a stand-in hub with and without a roster, not against a running stock 0.95.0 process. No later plan lists OS-RELAY, so it needs checking off when 10-05 lands or at phase verification.

**13. STATE.md and ROADMAP.md were updated by this executor.** The orchestrator ran this plan as a sequential executor and asked for the updates.

---

**Total deviations:** 4 auto-fixed (2 missing critical, 2 bugs), 9 other departures.
**Impact on plan:** The plan's intent holds and every must-have truth is tested. The four fixes are in lines this plan or plan 10-02 added, except three one-line removals of a route beside upstream's own rejections. One acceptance check does not print the number the plan expects, for a reason outside this plan's changes (item 6).

## Known Stubs

Nothing in this plan is a placeholder. What a phone slot still lacks is planned work.

- **Tools (10-04).** A tool call that names a phone reaches it with upstream's arguments, narrowed for the mapped vault tools and otherwise unchanged. The adapter that converts arguments, refuses browser-only tools with `TOOL_NOT_ON_PHONE`, and sets the phone prompt is plan 10-04. `phone/adapt.ts` holds two functions until then.
- **Listing and pairing from chat (10-05).** `list_browsers` does not show a phone as a phone, and the Wi-Fi listener still starts only with the flag.

## Notes for plans 10-04, 10-05, and 10-06

Read from the code. Where a test asserts it, the test is named.

- **`topology.extensionConnected` is false and `isConnected` is true** on a hub whose only slot is a phone that was attached before it became the hub (after a promotion, or attach before `connect()`). A phone that attaches while the bridge is already the hub sets upstream's `connected` flag as any slot does. Tool handlers that gate on `isConnected` see true in both cases. Tested in the promotion test.
- **A call that names no browser is refused in two different ways** depending on that flag: upstream's `extension_not_connected` message when it is false, and `BROWSER_NOT_CONNECTED` with the phone hint from plan 10-02 when it is true. Plan 10-05 may want one sentence for both.
- **A claim made through a relay outlives that relay.** The hub remembers the agent against the phone's slot and releases it when the slot closes, not when the relay process that registered it goes away. Upstream's own agent registry is held the same way, and D-16 asks for release on slot close only. With the default cap of 8 this is unlikely to be felt; a cap of 1 and a crashed second server would hold the place until the phone reconnects.
- **The cap is per process, not per phone.** `phone/ownership-cap.ts` keeps one set of claimed ids.
- **`pending.relayBrowser` is not set for a call to a held phone**, so a roster change at the hub never fails it. Tested.
- **`browserRoster` as a relay puts the hub's entries first and held phones last.** A hub's entry under a key held here is dropped, so each key appears once.
- **The summary of the retired-connection case** in Deviations, item 5: during a handover to the local service, a call in flight to a held phone is failed when the old hub's socket closes, like every other call pending at the takeover. That is the first known limit.

## Issues Encountered

- **A test of mine could have flaked, and was changed before it did.** The gate-skip test first forced the relay's `connected` flag false once. The hub's next state frame sets it true again, so a later call in the same test could have passed for the wrong reason. The flag is now set in the same synchronous turn as each call, since the gate is read before `sendAndWait` first waits.
- **A pre-existing type error in a test file.** `tsc` on `lan-listener.test.ts` reports `Type 'false' is not assignable to type 'true'` at the test that passes `authenticated: false` on purpose. The line is from Phase 8, the build does not compile tests, and `tsx` does not type-check. Not changed.
- The run crossed a context compaction during Task 3, after the bridge edits and before the tests. Every acceptance check was run again at HEAD afterwards rather than carried over.

## User Setup Required

None - no external service configuration required.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: tampering | vendor/fsb/mcp/src/bridge.ts | A phone held by a bridge that is a relay or not connected is a peer of that bridge's own pending calls, a boundary the plan's threat model does not list. Closed in this plan by the route check in `_handlePhoneMessage` and the guard in `_handleRelayResponse` (Deviations, items 1 and 2), each with a test that fails without it |

The register's mitigations and where each is shown:

| Threat | Shown by |
|--------|----------|
| T-10-11, a caller-supplied `device` or `browser` steering a frame | `phone-slot.test.ts`: the stamp test and the caller-supplied device test. `phone-relay.test.ts`: the forwarded call with another device's id at both levels |
| T-10-15, frames still going to a phone whose binding ended | Removed and expired bindings on the hub, a forwarded frame and a forwarded registration through a relay, and a held phone in relay mode. Each asserts the phone received nothing |
| T-10-16, more agents than the cap | A cap of one on the hub and through a relay; release on close, on replacement, when the binding ends, and at shutdown |
| T-10-17, a phone choosing or forging an agent identity | Every registration test asserts the fake phone received no frame, and one uses a phone that answers nothing |
| T-10-18, a secret or a full device id in a log line | The one log line this plan added prints the slot's key. The grep gate is discussed in Deviations, item 6. A roster is asserted to hold no secret |
| T-10-20, a hub bound off loopback | Constructor untouched; `hub-stock.test.ts` case 6 and the first test of `lan-listener.test.ts` |
| T-10-22, a stock relay misreading an android entry | Accepted by the plan. Known limit 3 |

## Next Phase Readiness

- Plan 10-04 can start. A frame sent to a phone's key is stamped, narrowed, and checked, an agent can register against a phone from any process, and `phone/adapt.ts` exists for the adapter to grow in.
- `hub-stock.test.ts` must pass unchanged at the end of every later plan.
- The vendored suite no longer needs `--test-force-exit`.
- Six tests are still red, all closed by plan 10-04, and one in the relay harness by plan 10-06. Plan 10-04's summary re-states which remain.
- OS-RELAY needs its box checked when the tool-level path exists (Deviations, item 12).

## Self-Check: PASSED

- The two created files and the three modified files named above exist on disk, and so does this summary.
- Commits `64f8826`, `528dfc9`, `214543f` exist.
- Key links hold: `bridge.ts` holds `stampDevice`, `claimAgent`, `releaseAgent`, and `phoneWirePayload`; `agent-scope.ts` equals the snapshot and sends `agent:register` with the scope's browser key; `phone-relay.test.ts` holds `currentMode`; `phone-slot.test.ts` holds `AGENT_CAP_REACHED`.
- No TODO, FIXME, or placeholder text in the lines this plan added, and no character outside ASCII in those lines, in the commit messages, or in this file.

---
*Phase: 10-one-server*
*Completed: 2026-12-11*
