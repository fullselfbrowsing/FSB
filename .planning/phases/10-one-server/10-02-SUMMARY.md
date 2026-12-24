---
phase: 10-one-server
plan: 02
subsystem: infra
tags: [fsb-mcp-server, bridge, browser-routing, android, websocket, pairing, node-test]
one_liner: An authenticated phone socket is a slot of kind android in upstream's own slots map. It enters by device:auth, device:pair, or the Wi-Fi listener, stays alive on its own ping, may send only answers, sits outside the extension pin, and is never the default target. Sending to it is plan 10-03.

requires:
  - phase: 10-one-server
    provides: plan 10-01, the vendored server on 0.95.0 with browser-routing.ts, upstream's slot code, listeningPort, and hub-stock.test.ts
  - phase: 08-wi-fi-pairing
    provides: lan-listener.ts, which calls attachAuthenticatedDevice, unchanged
provides:
  - BrowserKind android, and link on BrowserRosterEntry
  - pickDefaultBrowser that never returns a phone, and a phone-only roster that refuses an unnamed call and names browser "android"
  - bridge.ts slot entry for a phone on the hub port (device:auth, device:pair) and from the Wi-Fi listener (attachAuthenticatedDevice)
  - the phone message filter (_handlePhoneMessage) and the pin exemption
  - test/phone-routing.test.ts (10 tests) and test/phone-slot.test.ts (29 tests)
  - the still-red list on this tree with the plan that closes each entry
affects: [10-03, 10-04, 10-05, 10-06]

tech-stack:
  added: []
  patterns:
    - "A phone reaches upstream's _registerExtensionClient through one private method, _attachDevice, and nothing else creates an android slot"
    - "Fields a slot needs before the roster is broadcast ride in on the named object, because the registration broadcasts inside itself"
    - "A hub test waits for a close with a time limit, so a missing close is a failure and not a hang"

key-files:
  created:
    - vendor/fsb/mcp/test/phone-routing.test.ts
    - vendor/fsb/mcp/test/phone-slot.test.ts
  modified:
    - vendor/fsb/mcp/src/types.ts
    - vendor/fsb/mcp/src/browser-routing.ts
    - vendor/fsb/mcp/src/errors.ts
    - vendor/fsb/mcp/src/bridge.ts

key-decisions:
  - "A phone that holds no slot is turned away when slots plus extensions not yet named reach 16, the count the extension gate uses, not slots alone as the plan worded it: otherwise the hub can hold 17 browsers and a relay's roster lists 16"
  - "A new pairing is asked for a free slot before its code is spent, so a full hub answers 1013 and the code stays good"
  - "deviceId and link reach the slot through the named object given to _registerExtensionClient, because the roster is broadcast inside that call"
  - "PHONE_ONLY_HINT and onlyPhonesConnected are exported from browser-routing.ts and used by errors.ts, so the refusal and the tool error say one sentence"
  - "A malformed fsb-device Origin is not a device candidate: it falls to upstream's browser Origin parser, which refuses the upgrade"
  - "OS-SLOT and OS-DIFF stay open: plans 10-03 to 10-06 share them"

patterns-established:
  - "A fake phone is a ws client with Origin fsb-device://<22 base64url characters> and device:auth as its first frame, or no Origin and device:pair"
  - "A rule that must hold in both directions (the pin, the stranger rule) is shown by running the same steps on a hub with a phone and a hub without one and comparing"

requirements-completed: []

duration: 37min
completed: 2026-12-11
---

# Phase 10 Plan 02: A phone socket as an android slot Summary

**An authenticated phone socket is now a slot of kind android in upstream's own slots map. It enters by device:auth, device:pair, or the Wi-Fi listener, stays alive on its own ping, may send only answers, sits outside the extension pin, and is never the default target. Nothing can be sent to it usefully until plan 10-03, and no tool knows about it until plans 10-04 and 10-05.**

## Performance

- **Duration:** about 37 minutes
- **Started:** 2026-12-11T22:31:48Z
- **Completed:** 2026-12-11T23:08:00Z, to the nearest minute
- **Tasks:** 3 of 3, plus two follow-up commits (one test, one fix)
- **Files changed:** 6 (1,809 insertions, 11 deletions). 1,395 of the insertions are the two new test files.

## Accomplishments

- `BrowserKind` is `'chrome' | 'safari' | 'android'`. The name `android` resolves by kind, an exact `android-...` key resolves, and a session already on a phone keeps that phone.
- `pickDefaultBrowser` leaves phones out. With only phones attached, a call that names no browser is refused with `BROWSER_NOT_CONNECTED`, lists the phone's key, and says to pass `browser: "android"`. Nothing is sent.
- A socket becomes an android slot only after `device:auth` with the stored secret, `device:pair` with a live code, or `attachAuthenticatedDevice` from the Wi-Fi listener. Every failure is closed with 1008 and sent nothing.
- The slot is created by upstream's `_registerExtensionClient`. The key is `android-` plus the first 8 characters of the compacted device id, longer only when another device holds the shorter key.
- The phone's own envelope ping refreshes its slot's heartbeat and is answered with `mcp:pong`. From a phone only `mcp:result`, `mcp:error`, `mcp:progress`, and that ping are accepted. An `ext:` frame and a state frame are dropped.
- A pinned extension attaching does not close a phone, and a phone neither closes nor blocks a browser.
- `hub-stock.test.ts` is byte-identical to its state at the end of plan 10-01 and passes 6 of 6. No test that was green at the end of 10-01 is red.

## Task Commits

1. **Task 1: The android kind and the never-default rule** - `36dc998` (feat)
2. **Task 2: A phone socket becomes a slot after it authenticates** - `c1456a7` (feat)
3. **Task 3: Liveness, accepted frames, and the pin exemption** - `834914a` (feat)
4. **After Task 3: a test for malformed device Origins at the upgrade** - `9f4f9eb` (test)
5. **After Task 3: the slot count a phone is held to** - `e89b499` (fix)

No commit carries a Co-Authored-By trailer or a "Generated with" line (`git log --format=%B 9ede202..HEAD | grep -c -i "co-authored-by"` prints 0). Nothing was pushed. No remote was added: the only remote is this repository's own `origin`.

## What a phone is on the hub now

- **Upgrade.** `_classifyUpgrade` asks `_deviceIdOfUpgrade` before upstream's `_parseBrowserOrigin`. A well-formed `fsb-device://<deviceId>` Origin is accepted for upgrade with metadata that carries the device id, `browserOrigin: null`, and `extAuthorized: false`. The extension-origin pin check comes after this branch and reads browser origins only. `handleProtocols` echoes the phone's first offered subprotocol for such a socket when it did not offer `fsb-ext-v1`, as at 9ede202, and is upstream's answer otherwise.
- **device:auth.** `_handleNewConnection` hands a socket whose metadata has a device id to `_holdDeviceCandidate`. Its first frame must be `device:auth` with the stored secret of the device its Origin names. The comparison is `compareSecret`, done even when no binding exists, and the binding's expiry is checked. A socket that sends nothing is closed when the handshake time (upstream's `handshakeTimeoutMs`, 2 seconds) is up.
- **device:pair.** An Origin-less socket whose first frame is `device:pair` goes to `_acceptDevicePair` before upstream's relay hello parsing. A live code is spent with `consumePairingToken`, the socket is attached, and `device:paired {deviceId, secret, expiresAt}` is sent on that socket only. An Origin-less `relay:hello` is upstream's path, unchanged.
- **Wi-Fi.** `attachAuthenticatedDevice(socket, { authenticated: true, deviceId })` throws `identity is not authenticated` unless `authenticated === true` and the device id has the shape `parseDeviceOrigin` accepts, and otherwise attaches with link `wifi`. It writes the socket's entry in `acceptedSocketMetadata` itself.
- **One way in.** All three end in `_attachDevice(ws, deviceId, link)`. It takes the identity from `_identityOf('android', origin, compactInstallId(deviceId))`, the key from `_keyFor('android', origin, identity, installId)`, and calls `_registerExtensionClient`. `extensionIdOfOrigin` returns null for a device origin, so the key candidates are the ones `browserKeyCandidates('android', null, deviceId)` gives. The same device coming back goes through the same method, and upstream's replacement path closes the old socket and keeps the key.
- **Roster.** `_hubRoster` reports an android slot with kind `android`, `installInstanceId` the device id, `extensionId`, `extensionVersion`, `windows`, and `focusedAt` null, `authorized` true, and `link` `usb` or `wifi`.

## New members in bridge.ts

Plan 10-03 builds on these. All are in one section headed "Phones", placed before `_registerRelayClient`, except where noted.

| Member | What it does |
|--------|--------------|
| `DEVICE_ORIGIN_PREFIX` (constant) | `'fsb-device://'` |
| `NO_DEVICE_SECRET` (constant) | A 43-character stand-in compared when a device has no binding, so an unknown device costs the same comparison as a known one |
| `ExtensionSlot.deviceId?`, `ExtensionSlot.link?` | Set on an android slot only |
| `AcceptedSocketMetadata.deviceId?` | Set on a device socket only |
| `attachAuthenticatedDevice(socket, identity)` (public) | The Wi-Fi listener's entry. Replaces the plan 10-01 stand-in. Beside `listeningPort()`, which is unchanged |
| `_phoneRosterFields(slot)` | The android fields of a roster entry. Beside `_hubRoster`, which spreads it into upstream's object |
| `_deviceIdOfUpgrade(req)` | The device id a socket's Origin names, or null when the Origin is absent, sent twice, or not a well-formed device origin |
| `_holdDeviceCandidate(ws, originDeviceId)` | Holds a device-origin socket until its first frame or the handshake time |
| `_authenticateDevice(ws, originDeviceId, raw)` | Checks that first frame and attaches with link `usb` |
| `_deviceBinding(deviceId)` | The stored `DeviceRecord`, or null |
| `_deviceBindingLive(deviceId, record?)` | Whether a binding exists and has not run out. Plan 10-03's binding re-check before a send can call this |
| `_deviceSecretMatches(deviceId, secret)` | `compareSecret` against the stored secret, and the binding is live |
| `_closeDeviceUnauthenticated(ws, reason?)` | Closes with 1008 and sends nothing. Every failed pairing or authentication ends here |
| `_isDevicePairFrame(raw)` | Whether an Origin-less first frame is `device:pair` |
| `_acceptDevicePair(ws, raw)` | Spends the code, attaches with link `usb`, sends `device:paired` |
| `_noFreeBrowserSlot()` | Whether a phone that holds no slot would be one browser too many |
| `_attachDevice(ws, deviceId, link)` | The one method that makes an android slot. Returns whether the socket now holds the slot |
| `_handlePhoneMessage(ws, raw)` | The phone-only filter in front of `_handleExtensionMessage` |

Upstream methods that gained lines: `_startAsHub` (`handleProtocols`), `_classifyUpgrade`, `_handleNewConnection` (two branches), `_hubRoster` (one line), `_closeSlotsOutsidePin` (one line). Not changed, as the plan requires: the constructor, `sendAndWait`, `_handleRelayClientMessage`, `_closeHubSockets`, the getters, `parseRoster`, `_parseHeartbeatPing`, `_attachExtension`, `_acceptExtensionSocket`, `_registerExtensionClient`.

Not brought back from 9ede202: `deviceClients`, `pendingTargets`, `deviceClaims`, `phoneDeviceOnly`, `requirePhoneDevice`, `_soleOpenDevice`, `hasAuthenticatedDevice`, `_registerDeviceClient`, `_handleDeviceMessage`, `_settleLocalResponse`, the connect-time `agent:register`, and the `relay:state` with `deviceCapabilities`. The grep for those names outside comments prints 0.

## Upstream lines changed so far

Counted with `diff <snapshot file> <our file>`: lines beginning `<` are upstream lines removed or changed, lines beginning `>` are lines we added.

| File | Upstream lines changed | Lines added | Note |
|------|------------------------|-------------|------|
| `vendor/fsb/mcp/src/bridge.ts` | 1 | 375 | The one changed line is `handleProtocols` in `_startAsHub`. The added lines include plan 10-01's `listeningPort` |
| `vendor/fsb/mcp/src/browser-routing.ts` | 4 | 37 | `BROWSER_KINDS`, the body of `isBrowserKind`, the by-kind line of `matchBrowser`, the last line of `resolveBrowser`. The plan's limit was 12 |
| `vendor/fsb/mcp/src/types.ts` | 1 | 7 | The `BrowserKind` line. One of the added lines is plan 10-01's `device?: string` |
| `vendor/fsb/mcp/src/errors.ts` | 0 | 10 | |
| `runtime.ts`, `tools/manual.ts`, `tools/read-only.ts` | 0 | 0 | `cmp` against the snapshot exits 0 for each |

## The shared 16-slot limit

A phone holds one of upstream's 16 browser slots (`MAX_BROWSER_SLOTS`). There is no separate limit for phones: 16 is the total of browsers and phones on one hub.

- A device that holds no slot is closed with code 1013 and the reason "Too many browsers attached" when slots plus extensions that have upgraded but are not yet named reach 16. Nothing is registered and nothing is sent.
- A device that already holds a slot takes its own slot over and needs no free one, also on a full hub.
- A `device:pair` on a full hub is closed with 1013 before its code is spent, so the code is still good for a later try within its 60 seconds.
- `_keyFor` returning null also closes with 1013 ("No browser key available"). That happens when every key candidate is held or 256 identities are remembered (`MAX_REMEMBERED_IDENTITIES`). A phone's identity is remembered for the life of the process and counts toward that 256, shared with browsers.
- A relay's `parseRoster` reads at most 16 roster entries (`MAX_ROSTER_ENTRIES`). That is why the count in the first item includes extensions not yet named: see Deviations, item 1.

## Still red

The whole vendored suite was run at HEAD (`e89b499`) with `node --import tsx --test --test-force-exit --test-reporter=tap vendor/fsb/mcp/test/*.test.ts`: **110 entries, 98 pass, 12 fail.** At the end of plan 10-01 it was 71 entries, 58 pass, 13 fail. The 39 added entries are this plan's tests and all pass. Every failure below is on the list in the plan's setup block. No test outside that list fails.

**The suite still needs `--test-force-exit` until plan 10-03 lands.** The last red test in `lan-listener.test.ts` still leaves a hub open.

| File | Test | Fails because | Closed by |
|------|------|---------------|-----------|
| `vendor/fsb/mcp/test/lan-listener.test.ts` | a checked token is injected and a wrong token learns no other device id | waits for a connect-time `agent:register`, which this design does not send (`assert.ok(register)`) | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | pair and auth complete over wss and the client sees the identity fingerprint | waits for the same `agent:register` after a successful pair and auth (`false !== true`) | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | after a server restart the phone reconnects with its secret to the same certificate | `bridge.requirePhoneDevice is not a function` | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | a cable code is refused over the Wi-Fi listener and stays valid for the cable | `hub.hasAuthenticatedDevice is not a function` | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | a bridge that never became the hub still delivers to a phone attached through the listener | `bridge.requirePhoneDevice is not a function` | 10-03 |
| `vendor/fsb/mcp/test/lan-listener.test.ts` | a bridge in relay mode delivers to its own phone and not to the hub | `relay.requirePhoneDevice is not a function`. This is the test that leaves the hub open | 10-03 |
| `vendor/fsb/mcp/test/device-socket.test.ts` | authenticated device receives a server-stamped register and a snapshot | the device now authenticates and attaches; the test then waits for a connect-time `agent:register` (`assert.ok(register)`) | 10-04 |
| `vendor/fsb/mcp/test/device-socket.test.ts` | device socket does not replace the chrome slot | `bridge.requirePhoneDevice is not a function` | 10-04 |
| `vendor/fsb/mcp/test/pair-qr.test.ts` | a fake socket completes device:pair once and the secret authenticates a second socket | pairing and the second socket's auth now succeed; the test then waits for `agent:register` (`assert.ok(register)`) | 10-04 |
| `vendor/fsb/mcp/test/phone-surface.test.ts` | --phone hides the ten tools and the later tools | `createRuntime({ phone: true })` no longer filters; `hover` is registered | 10-04 |
| `vendor/fsb/mcp/test/phone-surface.test.ts` | nearby phone tools enforce their argument shapes and preserve device refusals | `createRuntime({ phone: true })` registers upstream's `fill_credential` arguments | 10-04 |
| `vendor/fsb/mcp/test/queue-ownership.test.ts` | the file does not load, so none of its five tests run | it imports `dispatchManualAction`, which `tools/manual.ts` no longer exports | 10-04 |

**Turned green by this plan:** `device-socket.test.ts`, "wrong secret receives no forward traffic and no other device id". It was red at the end of 10-01 because the upgrade refused every `fsb-device://` Origin.

**Green where the plan's list allowed red:** `vendor/fsb/mcp/test/defects.test.ts` passes.

**Not run:** `scripts/check-lan-interop.mjs` still calls `bridge.requirePhoneDevice()` (line 46) and `bridge.hasAuthenticatedDevice()` (line 87). I read it and did not run it. Closed by 10-04.

**Relay harness**, `node --import tsx --test --test-force-exit deploy/fsb-server/test/*.test.ts`, run at HEAD: **34 tests, 33 pass, 1 fail**, the same as at the end of 10-01.

| File | Test | Fails because | Closed by |
|------|------|---------------|-----------|
| `deploy/fsb-server/test/long-action.test.ts` | nearby stdio hides the three tools and the remote list advertises them | `createRuntime({ phone: true })` no longer hides `run_task` | 10-06 |

## Tests written

`vendor/fsb/mcp/test/phone-routing.test.ts`, 10 pure tests: the kind guard; the key `android-abcdefgh` and a longer later candidate; a phone is never the default (chrome plus phone, phone only, empty); the name `android` and an exact key; a session on phone A keeps A when it names the kind with A and B attached; a phone-only roster refuses with `BROWSER_NOT_CONNECTED`, lists the key, and both `browserRouteFailure` and `mapFSBError` say `browser: "android"`; an unnamed call with chrome plus phone goes to chrome; a session on a phone stays there; an empty roster returns exactly what upstream returns; the hint is absent when a browser is named or attached.

`vendor/fsb/mcp/test/phone-slot.test.ts`, 29 tests against a hub on port 0 with fake phone and extension sockets.

- **Entry (17 tests).** The plan's ten invariants for Task 2, and seven more: an expired code; a silent device-origin socket closed at the handshake time; thirteen malformed device Origins refused at the upgrade and listed nowhere; pair then auth through a real `LanListener` making a `wifi` entry; the first roster a relay is sent carrying the device id and link and no secret; the 16-slot limit; an extension not yet named keeping its place against a phone.
- **Frames, liveness, and the pin (12 tests).** The plan's ten invariants for Task 3, and two more: only the phone that was asked can answer, with progress and then a result (the positive side of D-17); the hub's own `sendAndWait` refuses an unnamed call on a phone-only hub and sends nothing.

Three checks were made by changing the code under test for one run and restoring it. Each time the grep for the marker afterwards printed 0.

| Change made for one run | Tests that failed | Meaning |
|-------------------------|-------------------|---------|
| `_deviceSecretMatches` returns true | the wrong-secret test and the expired-binding test, in about 2 seconds each | A missing close is caught, and it fails instead of hanging |
| The phone filter passes every frame to `_handleExtensionMessage` | the `ext:` test, the state-frame test, the ping test | The filter is what keeps those frames out |
| `_noFreeBrowserSlot` counts slots alone | the pending-extension test | The count of extensions not yet named is what holds the hub to 16 |

The second check first showed a gap: the state-frame test passed with the filter removed, because the roster hides those fields for a phone whatever the slot holds. The test now also reads the slot itself (`attachment` and `focusedAt` are null).

## Verify commands and acceptance criteria

Every check was run again at HEAD (`e89b499`) after the last change. The Task 2 verify command is the first part of the Task 3 command, so the two were run as one.

| Task | Check | Result |
|------|-------|--------|
| 1 | Verify command (routing and stock tests, build) | exit 0, 16 of 16 |
| 1 | `types.ts` has `'chrome' \| 'safari' \| 'android'` and `link?: 'usb' \| 'wifi'` | 1 and 1 |
| 1 | `BROWSER_KINDS` line and the body of `isBrowserKind` both contain `'android'` | lines 18 and 28 |
| 1 | `browser-routing.ts` against the snapshot: at most 12 changed upstream lines | 4 |
| 1 | `phone-routing.test.ts` contains `android-abcdefgh` and `BROWSER_NOT_CONNECTED` | 4 and 4 |
| 1 | `hub-stock.test.ts` unchanged since plan 10-01 | `git diff --quiet 6a2cde4` exits 0 |
| 2 | Verify command (slot, routing, and stock tests, build) | exit 0, 45 of 45 at HEAD |
| 2 | Old phone names in `bridge.ts` outside comments | 0 |
| 2 | `bridge.ts` contains `kind: 'android'`, `parseDeviceOrigin`, `consumePairingToken`, `compareSecret`, `BRIDGE_NON_LOOPBACK_BIND` | 2, 3, 2, 2, 2 |
| 2 | `phone-slot.test.ts` contains `1008`, `device:paired`, `identity is not authenticated` | 15, 4, 3 |
| 2 | `browserRoster()` outside comments in `phone-slot.test.ts` | 0 |
| 2 | `lan-listener.ts` unchanged against 9ede202 | exit 0 |
| 3 | Verify command (the Task 2 set, then `cmp` of the three files, then the boundary check) | exit 0 |
| 3 | Body of `_parseHeartbeatPing` equals the snapshot's | 29 lines each, diff exits 0 |
| 3 | Body of `_attachExtension` equals the snapshot's | 52 lines each, diff exits 0 |
| 3 | `bridge.ts` contains `mcp:pong` | 3 |
| 3 | `phone-slot.test.ts` contains `mcp:pong`, `ext:`, `mcp:browser-state` | 7, 6, 2 |
| 3 | Lines matching `30_?000\|90_?000` equal the snapshot's | 5 lines, diff prints nothing |
| 3 | `hub-stock.test.ts` byte-identical to the end of plan 10-01 | sha1 `08e2b8c4272bfd594e204f1d6b8e54e11bd86a9a` before the first edit and at HEAD |
| 3 | Still red section names each failing test with its closing plan and nothing off the list | this file |
| 3 | Co-Authored-By count in `9ede202..HEAD` | 0 |
| Plan | `npm run build --prefix vendor/fsb/mcp` | exit 0 |
| Plan | `node scripts/check-repo-boundary.mjs` | exit 0 |
| Plan | `cmp` of `runtime.ts`, `tools/manual.ts`, `tools/read-only.ts` against the snapshot | exit 0 for each |
| Plan | Whole vendored suite read against the list | 12 failures, all on the list |
| Rules | `recording-tools.ts` and `phone-surface.test.ts` unchanged against 9ede202 | exit 0 |
| Rules | `get_session_replay` or `replay_session` in a file this plan touched | none |
| Rules | `android/`, `deploy/`, `scripts/` unchanged since the end of plan 10-01 | exit 0 |
| Rules | Digest of `.context/one-server/` | `781b4314766beb8a6d65a9af98f02ce476fefe39`, 171 files, before the first edit and at HEAD |
| Rules | The constructor's loopback check | untouched; `hub-stock.test.ts` case 6 passes |

## Files Created/Modified

- `vendor/fsb/mcp/src/types.ts` - `BrowserKind` gains `android`; `BrowserRosterEntry` gains `link`.
- `vendor/fsb/mcp/src/browser-routing.ts` - `android` in `BROWSER_KINDS` and in `isBrowserKind`; upstream's pick moved unchanged into an internal `pickAmong`; `pickDefaultBrowser` filters phones out; `matchBrowser` picks by kind with `pickAmong`; `resolveBrowser` refuses a phone-only roster; `browserRouteFailure` adds the hint; `PHONE_ONLY_HINT` and `onlyPhonesConnected` exported.
- `vendor/fsb/mcp/src/errors.ts` - the `BROWSER_NOT_CONNECTED` case of `buildLayeredDetail` says the same sentence when no browser was named and only phones are connected.
- `vendor/fsb/mcp/src/bridge.ts` - slot entry, the phone filter, the roster fields, the pin exemption.
- `vendor/fsb/mcp/test/phone-routing.test.ts` - new.
- `vendor/fsb/mcp/test/phone-slot.test.ts` - new.

## Decisions Made

- The four sites the plan asked me to read need no edit beyond the guard and the list: `currentOfKind` and the configured start browser branch use `isBrowserKind`, `matchBrowser` tests `BROWSER_KINDS.includes(name)`, and `parseRoster` in `bridge.ts` uses the guard, so from Task 1 on a relay built from this tree keeps android entries a hub sends.
- A socket whose Origin is a well-formed device origin is held as a device candidate even when a pin is bound. The pin belongs to extensions.
- `_acceptDevicePair` sends `device:paired` after the attach, so a phone that could not be given a slot is not told a secret for a socket that is already closed.
- The phone filter answers a ping from a socket that was just replaced but does not refresh the slot its successor holds, as upstream does for a browser.
- OS-SLOT and OS-DIFF are left open and `requirements-completed` is empty, as plan 10-01 did for shared requirements. OS-SLOT's text includes routing a session to the phone, which needs plans 10-03 and 10-04. OS-DIFF is about the tree at the end of the phase.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A phone could take the place of an extension that was still identifying, leaving the hub with 17 browsers**
- **Found during:** the review before writing this summary, after Task 3 was committed
- **Issue:** The plan says a phone that holds no slot is turned away when `slots.size` is already 16. Upstream's extension gate counts `slots.size + pendingExtensions.size`, because an extension holds its place from the upgrade until its first state frame. With 15 slots and one extension in that state, a phone attached as the 16th, the extension then attached as the 17th with no further check, and a relay's `parseRoster` reads 16 entries. A phone would have hidden a browser from a relay, which D-12 forbids.
- **Fix:** `_noFreeBrowserSlot()` counts as the extension gate counts, and both `_attachDevice` and `_acceptDevicePair` ask it. `_acceptExtensionSocket` is untouched and its body equals the snapshot's.
- **Files modified:** `vendor/fsb/mcp/src/bridge.ts`, `vendor/fsb/mcp/test/phone-slot.test.ts`
- **Verification:** A new test fills 15 slots with phones, leaves an extension unnamed, and shows the 16th phone and a new pairing closed with 1013, the code unspent, and the extension then attaching as the 16th of 16. With the old count the test fails.
- **Committed in:** `e89b499`

**2. [Rule 2 - Missing critical] A new pairing on a full hub would have spent its code and stored a binding for a phone that was then turned away**
- **Found during:** Task 2
- **Issue:** As ported from 9ede202, `_acceptDevicePair` spends the code first. On a full hub the attach would then fail, leaving a binding no phone holds and a spent code.
- **Fix:** The free-slot question is asked before `consumePairingToken`. A full hub answers 1013 and the code stays good.
- **Files modified:** `vendor/fsb/mcp/src/bridge.ts`
- **Verification:** The 16-slot test pairs on a full hub, gets 1013 and no frame, and then spends the same code successfully.
- **Committed in:** `c1456a7`

**3. [Rule 1 - Bug] deviceId and link are on the slot before the roster is broadcast**
- **Found during:** Task 2
- **Issue:** The plan says the attach method calls `_registerExtensionClient` and "then records deviceId and link on the slot". Upstream broadcasts the roster to relays inside that call, so the first roster a relay received for a phone would have had `installInstanceId: null` and no link.
- **Fix:** `deviceId` and `link` are fields of the `named` object. Upstream builds the slot with `...named`, so they are there when the broadcast runs. `_registerExtensionClient` is not edited.
- **Files modified:** `vendor/fsb/mcp/src/bridge.ts`
- **Verification:** The test "the first roster a relay is sent with a phone in it carries the device and its link, and no secret".
- **Committed in:** `c1456a7`

### Other departures

**4. Names differ from the list of helpers to port.** The plan leaves private names to the executor. `_deviceIdOfUpgrade` replaces the three-valued `_parseDeviceOriginHeader` of 9ede202: a malformed `fsb-device` Origin is not a device candidate and falls to upstream's `_parseBrowserOrigin`, which refuses the upgrade. `_rejectUnknownDevicePair` is folded into `_closeDeviceUnauthenticated(ws, reason)`. `_deviceBinding`, `_noFreeBrowserSlot`, and `_phoneRosterFields` are new small helpers. `attachAuthenticatedDevice` also checks the shape of the device id, which the plan does not ask for.

**5. Two exports the plan does not name.** `PHONE_ONLY_HINT` and `onlyPhonesConnected` are exported from `browser-routing.ts` so `errors.ts` uses the same sentence and the same condition. The plan says "the same sentence"; this keeps it the same by construction.

**6. Two commits after Task 3.** `9f4f9eb` adds the malformed-Origin test. `e89b499` is the fix in item 1. The plan has three tasks and three task commits; these two are separate so each task commit stays what it was.

**7. The whole vendored suite was run four times, not once.** A baseline before the first edit, so "no green test turned red" could be read from two outputs. Once after Task 3, as the plan says. Once after each of the two later commits, so the Still red list describes HEAD. The relay harness was run twice (after Task 3 and at HEAD). `device-socket.test.ts`, `pair-qr.test.ts`, and `lan-listener.test.ts` were also run once together after Task 2. All outputs are saved in a scratch directory outside the repository.

**8. Ten tests beyond the plan's lists.** Nine in `phone-slot.test.ts` beyond the plan's two lists of ten invariants, and one in `phone-routing.test.ts` (the phone sentence is absent when a browser is named or attached). Listed under Tests written.

**9. Requirements were not marked complete.** `requirements.mark-complete` was not run for OS-SLOT or OS-DIFF and REQUIREMENTS.md is unchanged, as in plan 10-01.

**10. STATE.md and ROADMAP.md were updated by this executor.** `execute-plan.md` skips those steps when `.git` is a file, which it is in this workspace. The orchestrator ran this plan as a sequential executor and asked for the updates.

---

**Total deviations:** 3 auto-fixed (2 bugs, 1 missing critical), 7 other departures.
**Impact on plan:** The plan's intent holds. Item 1 is stricter than the plan's wording by the number of extensions not yet named, which is zero except in the seconds after an extension connects. No upstream method body changed beyond the lines the plan names.

## Known Stubs

Nothing in this plan is a placeholder, but a phone slot is not yet usable. What is missing is planned work, not an oversight.

- **Sends (10-03).** `sendAndWait` to an android key already delivers the frame and the phone's reply settles it, because the slot is in upstream's map. It does so with no device stamp, no binding re-check, no `agent:register` answer, and no narrowing of the payload. The phone app answers a frame it does not know with `not-ready`.
- **Tools (10-04, 10-05).** No tool names a phone. `list_browsers` on a phone-only roster prints upstream's hint that the session belongs to a browser, because `resolveBrowser` now refuses there.

## Notes for plans 10-03 and 10-05

These were read from the code. No test in this plan asserts them.

- **`isConnected` is true on a hub that holds only a phone.** `topology.extensionConnected` on a hub is `this.connected`, which `_registerExtensionClient` sets for any slot. The single-extension views (`extensionClient`, `extensionAttachment`) and `_relayView` use `_defaultSlot()`, which is null there, so a relay of that hub sees `extensionConnected: false` and its own `isConnected` is false. Plan 10-03 handles the phone through a relay and should decide what a relay's `isConnected` means when the hub holds only a phone.
- **A phone attached to a bridge that is not the hub.** `attachAuthenticatedDevice` registers the slot whatever the bridge's mode, as the Wi-Fi listener needs. The `browserRoster` getter returns the relay's roster or null in those modes, so the phone is in `slots` and not in the roster, `connected` is set, and the slot's close sets `connected = slots.size > 0`. This is D-20 and belongs to 10-03.
- **`_closeHubSockets` closes every slot, Wi-Fi phones included.** A phone that arrived through the listener is closed when this bridge stops being the hub. 10-03 owns that method.
- **The app's ping needs a string `id` and an object `payload`** to count as a heartbeat. The strict extension form `{type, ts, nonce?}` from a phone is not a heartbeat and is dropped.
- **Pairing over Wi-Fi now completes.** The orphan-binding effect described under Known Stubs in the 10-01 summary is gone: the listener's `device:paired` reaches the phone and the socket becomes a `wifi` slot.

## Issues Encountered

- **A pairing can still be orphaned if the socket dies between the code being spent and the attach.** `_acceptDevicePair` spends the code, and `_attachDevice` returns false when the socket is no longer open, or when `_keyFor` has no key to give. The binding is then stored and `device:paired` is never sent. The phone has no secret and pairs again with a new code; the unused binding stays in `bridge-auth.json` until it expires or is removed. 9ede202 behaved the same way for a socket that closed. Not fixed here: undoing a stored binding is `pair-qr.ts` work.
- **A test case of mine was wrong, not the bridge.** The malformed-Origin test first listed a device Origin with a trailing space. A header value is trimmed on the way in, so that Origin arrives well formed and is rightly a candidate. The entry is now an Origin with a space inside it, and a comment says why.
- The run crossed a context compaction between Task 3 and this summary. The acceptance checks were all run again afterwards at HEAD rather than carried over.

## User Setup Required

None - no external service configuration required.

## Threat Flags

No surface beyond the plan's threat model. The register's mitigations and where each is shown:

| Threat | Shown by |
|--------|----------|
| T-10-08, an unauthenticated socket reaching forward traffic | Entry tests: wrong secret, unpaired device, expired binding, wrong first frame, silent socket, unknown code, expired code, spent code, `authenticated: false`, malformed Origins |
| T-10-09, a phone gaining extension authority | The `ext:` test (also with the `fsb-ext-v1` subprotocol and a pairing code offered) and the state-frame test |
| T-10-10, the pin and a phone | Four pin tests, one comparing a hub with a phone against a hub without |
| T-10-12, a phone answering for a browser or for another phone | Two reply tests |
| T-10-13, a phone as the default | `phone-routing.test.ts`, and the hub's own refusal in `phone-slot.test.ts` |
| T-10-20, a hub bound off loopback | Constructor untouched; `hub-stock.test.ts` case 6 |
| T-10-21, flooding and filling the 16 slots | Accepted by the plan. The limit is tested |

One thing a reviewer may want to know, which is the same shape as upstream's own Origin-less candidates: a socket with a well-formed device Origin is held for up to the handshake time (2 seconds) before it authenticates, and held sockets are not counted against any limit. Only a process on this machine, or a phone through `adb reverse`, can open one.

The pairing secret appears in one frame, `device:paired`, on the socket that paired. It is in no log line, and the relay-roster test asserts it is in no roster.

## Next Phase Readiness

- Plan 10-03 can start. The slot, its key, `deviceId`, `link`, and `_deviceBindingLive` are in place, and `sendAndWait`, `_handleRelayClientMessage`, `_closeHubSockets`, and the getters are as upstream wrote them.
- `hub-stock.test.ts` must pass unchanged at the end of every later plan.
- Run the vendored suite with `--test-force-exit` until 10-03.
- Plan 10-03's summary re-states which of the tests above are still red.

## Self-Check: PASSED

- The two created files and the four modified files named above exist on disk, and so does this summary.
- Commits `36dc998`, `c1456a7`, `834914a`, `9f4f9eb`, `e89b499` exist.
- Key links hold: `lan-listener.ts` calls `attachAuthenticatedDevice`; `bridge.ts` holds `compareSecret`, `consumePairingToken`, `pickDefaultBrowser`, and `kind: 'android'`; `browser-routing.ts` holds `'android'`; `phone-routing.test.ts` holds `android-abcdefgh`; `phone-slot.test.ts` holds `mcp:pong`.
- No TODO, FIXME, or placeholder text in the lines this plan added.

---
*Phase: 10-one-server*
*Completed: 2026-12-11*
