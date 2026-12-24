---
quick_id: 261216-0kd
status: complete
date: 2026-12-16
commits:
  - 9c9191b
  - 28a8391
device_check: not-run
---

# Quick Task 261216-0kd: Make a phone on this Mac reachable from every agent

## What changed

- **`vendor/fsb/mcp/src/types.ts`**
  - `BridgeCapability` gains `'phone-wifi'` and `'phone-cable'`.
  - New types `PhoneListenerKind` and `PhoneListenerRole`.
  - New bridge option `phoneListenerWaitMs`.
- **`vendor/fsb/mcp/src/bridge.ts`**
  - The hub records the listeners it serves (`offerPhoneListener`) and names them in the `capabilities` of `relay:welcome` and `relay:state`. A hub that serves none sends the same frame as before.
  - A relay reads only those two names (`_applyRelayState`).
  - `phoneListenerRole(listener)` says what this process does with a listener:
    - `serve`: the hub, a process that is not connected, or a relay of a hub that does not serve it;
    - `leave`: a relay of a hub that serves it;
    - `wait`: a relay that lost its hub, for up to 15 s.
  - `onPhoneListenerRole` tells the listener controllers when the role may have changed.
  - `releaseListenerPhones(listener)` hands a relay's phones to the hub:
    - they are no longer listed, and a new call to one gets `BROWSER_NOT_CONNECTED` until the hub lists it;
    - their calls in flight end on their own;
    - then their cap places are given back and their sockets are closed with 1012.
  - While a handed-over phone's socket is still closing, its slot no longer hides the hub's entry for it.
- **`vendor/fsb/mcp/src/phone/lan-start.ts`**
  - The listener controller follows the role:
    - it opens on its own only when the role is `serve`;
    - when the role is `leave`, it hands its phones over and then closes.
  - A `pair_phone` claim still opens the listener whatever the role. The new phone moves to the hub once the claim is given back.
  - Each controller offers its listener while it runs, so a hub started with `--no-lan` offers the cable only.
- **`vendor/fsb/mcp/test/phone-hub-listener.test.ts`** (new): eight tests.
- **`.planning/REQUIREMENTS.md`**: a dated note under OS-RELAY.

## Deviations from the approved plan

- **No startup wait.** The plan had a `roleSettled` promise the controllers would wait on before their first open.
  - `startPhoneListeners` runs before `bridge.connect()` in `index.ts`, and 13 existing controller tests use bridges that never connect. A wait would have broken them.
  - A process that is not connected serves instead. A new relay therefore tries the port first.
  - If its hub already serves the listener, the hub holds the port. The relay's attempt waits on EADDRINUSE until the welcome arrives, and is then closed with no phone taken.
- **Wait after a lost hub.** Not in the plan. A relay that loses its hub keeps what it has and opens nothing until the next hub is found, or 15 s pass with none. Without it, every relay would grab the free listener at once, and the phone could move twice.
- **One method per listener.** The hub's offer is set per listener by each controller (`offerPhoneListener(listener, offered)`), not by one call from `startPhoneListeners`. A controller that closes withdraws its own.

## Verification

- `npx tsc --noEmit -p .` in `vendor/fsb/mcp`: clean.
- `npm run build` in `vendor/fsb/mcp`: passes, including `verify-native-host-boundary`.
- `node --import tsx --test --test-reporter=tap vendor/fsb/mcp/test/*.test.ts`: 445 tests, 445 pass, 0 fail, 0 cancelled, 0 skipped.
- The new file passed 5 runs in a row.
- **Mutation check:** with the `leave` rule removed (a relay always serves), 6 of the 8 new tests fail. The two that still pass:
  - the welcome-frame test;
  - the hub-goes-away test, where the relay serves anyway once it is the hub.

## Not checked on a device

The fix only takes effect where the hub runs this build. On the owner's Mac the hub is the Claude desktop app's server, started on 2026-12-15 at 16:57 from an older global build. The relay holding the phone started at 22:33.

To see it on the phone:
1. Refresh the global install: `npm pack` in `vendor/fsb/mcp`, then `npm install -g` the tarball.
2. Restart the apps that run FSB servers.
3. The hub's pid should then hold 7227. `list_browsers` in every session should list the phone with link `wifi`.

A relay still running old code holds the listener until its app restarts. Meanwhile the hub retries the port every 5 s.
