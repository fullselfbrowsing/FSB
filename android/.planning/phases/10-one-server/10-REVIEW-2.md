---
phase: 10-one-server
iteration: 2
reviewed: 2026-12-12T14:17:39Z
depth: deep
scope: fix delta 422a7e7..a561d08
files_reviewed: 53
files_reviewed_list:
  - android/DEVICE-GAP.md
  - android/app/src/main/java/com/fullselfbrowsing/phone/Diagnostics.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/PlatformGestureSink.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/DiagnosticsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/RecentsKeyTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/bridge/LanInteropTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/PairCopyTest.kt
  - docs/android-distribution.md
  - scripts/check-lan-interop.mjs
  - vendor/fsb/mcp/src/agent-bridge.ts
  - vendor/fsb/mcp/src/bridge.ts
  - vendor/fsb/mcp/src/client-inventory.ts
  - vendor/fsb/mcp/src/diagnostics.ts
  - vendor/fsb/mcp/src/index.ts
  - vendor/fsb/mcp/src/lan-listener.ts
  - vendor/fsb/mcp/src/phone/adapt.ts
  - vendor/fsb/mcp/src/phone/browser-entry.ts
  - vendor/fsb/mcp/src/phone/cli-flags.ts
  - vendor/fsb/mcp/src/phone/forget-phone.ts
  - vendor/fsb/mcp/src/phone/install-phone.ts
  - vendor/fsb/mcp/src/phone/lan-address.ts
  - vendor/fsb/mcp/src/phone/lan-start.ts
  - vendor/fsb/mcp/src/phone/ownership-cap.ts
  - vendor/fsb/mcp/src/phone/pair-qr.ts
  - vendor/fsb/mcp/src/phone/pair-tool.ts
  - vendor/fsb/mcp/src/phone/phone-auth.ts
  - vendor/fsb/mcp/src/relay/device-hub.ts
  - vendor/fsb/mcp/src/tools/browsers.ts
  - vendor/fsb/mcp/src/tools/screenshots.ts
  - vendor/fsb/mcp/src/types.ts
  - vendor/fsb/mcp/test/bridge-test-home.ts
  - vendor/fsb/mcp/test/cable-listener.test.ts
  - vendor/fsb/mcp/test/forget-phone.test.ts
  - vendor/fsb/mcp/test/install-phone.test.ts
  - vendor/fsb/mcp/test/lan-autostart.test.ts
  - vendor/fsb/mcp/test/lan-listener.test.ts
  - vendor/fsb/mcp/test/listener-idle.test.ts
  - vendor/fsb/mcp/test/pair-phone.test.ts
  - vendor/fsb/mcp/test/pair-qr.test.ts
  - vendor/fsb/mcp/test/phone-adapt.test.ts
  - vendor/fsb/mcp/test/phone-auth.test.ts
  - vendor/fsb/mcp/test/phone-browser.test.ts
  - vendor/fsb/mcp/test/phone-held-tools.test.ts
  - vendor/fsb/mcp/test/phone-list-browsers.test.ts
  - vendor/fsb/mcp/test/phone-relay.test.ts
  - vendor/fsb/mcp/test/phone-routing.test.ts
  - vendor/fsb/mcp/test/phone-slot.test.ts
  - vendor/fsb/mcp/test/port-guard.test.ts
  - vendor/fsb/mcp/test/protocol-error.test.ts
  - vendor/fsb/mcp/test/shared-file.test.ts
findings:
  critical: 0
  warning: 2
  info: 3
  total: 5
status: issues_found
---

# Phase 10: Code Review Report, iteration 2 (fix delta)

**Reviewed:** 2026-12-12T14:17:39Z
**Depth:** deep
**Scope:** `git diff 422a7e7..a561d08 -- . ':!.planning'`, 53 files
**Status:** issues_found

## Summary

This pass re-reviewed every fix made for the 48 first-review findings, plus the orchestrator's fixes X-03 and a49dcf4. The pristine upstream 0.95.0 tree under `.context/one-server/upstream-fsb-1a9abc52/mcp/src/` was used, read only, as the reference for the no-phone paths.

No critical defects were found. Most of the fixes hold. The cable listener (CR-02) accepts only a phone. With no phone attached and no phone file, the server matches upstream. Socket and timer callbacks raise no new uncaught throws. The Android diagnostics change (CR-52) is small and reads no screen content.

Two fixes are incomplete:

- **CR-03 agent cap rework (WR-101).** The rework added a lockout. When a phone reconnects while its old socket is half open, the agents on it are refused `AGENT_CAP_REACHED` for up to 30 s by their own stale places under the cap. This was reproduced by running a scratch test.
- **CR-02 cable listener (WR-102).** The fix closes the hub exposure only for tunnels this build creates. A `tcp:7225 tcp:7225` tunnel left by an earlier build keeps working without any warning, and the hub's `relay:hello` stays reachable from any app on the phone until the user happens to re-run the installer or `pair_phone` in usb mode.

There are also three Info items about edge cases in the lock, the listener idle check and the start refusal.

The full mcp test suite passes: 422 of 422 tests.

## Warnings

### WR-101: A reconnecting phone's agents are refused AGENT_CAP_REACHED by their own stale places (CR-03 fix regression)

**File:** `vendor/fsb/mcp/src/bridge.ts:1879`, `vendor/fsb/mcp/src/bridge.ts:2371-2373`, `vendor/fsb/mcp/src/bridge.ts:2775-2808`, `vendor/fsb/mcp/src/phone/ownership-cap.ts:38-45`

**How verified:** Reproduced by running. A scratch test in a `mktemp -d` directory (now removed) loaded `test/bridge-test-home.ts` first and used a hub on 127.0.0.1 port 0. It called `setAgentCap(1)` and stored one phone binding. One phone socket sent `device:auth` and answered `mcp:get-tabs`. An `AgentScope` made one call through `sendAgentScopedBridgeMessage` to that phone, which gave `{"success":true,"tabs":[]}` with 1 claimed. The test then paused the first socket's underlying TCP stream so it never answered the hub's close frame, attached the same device on a second socket, and sent the same scope's next call. Output: `[FSB AgentScope] mint failed: AGENT_CAP_REACHED`, then `threw AGENT_CAP_REACHED {"ok":false,"errorCode":"AGENT_CAP_REACHED","cap":1,"active":1}`, with 1 still claimed. The only active place under the cap was the agent's own earlier id. ws 8.23.0 sets `closeTimeout` to 30000 ms (`node_modules/ws/lib/websocket.js`), so the window lasts up to 30 s for each reconnect.

**Issue:** When the same device attaches again, `_registerExtensionClient` replaces the slot and only calls `previous.socket.close()` (line 1879), which is a graceful close. The old slot's agent places are released only from that socket's `'close'` handler (lines 2371-2373). The new slot starts with an empty `agentIds`, so the agent's next frame is answered `AGENT_NOT_REGISTERED`. `sendAgentScopedBridgeMessage` then resets the scope and registers again, and the bridge mints a new id. `claimAgent` (ownership-cap.ts:40-42) counts the old id, which is still in the module-global `claimed` set. The recovery pass cannot free it either: `_dropPhoneClaims` (lines 2775-2789), and with it `_releaseIdlePhoneClaims`, walks only `this.slots`, and the replaced slot is no longer in it. It would also not count as idle, because it was used moments earlier. Before the CR-03 rework there was no cap refusal on this path.

**Failure scenario:** The common reason a phone reconnects is that it lost its network or the server's socket for it went half open. Examples are a Wi-Fi roam, the phone sleeping, or a cable re-plug through `adb reverse`. That is exactly when the old socket never answers the close. With the default cap of 8 and five or more agents on the phone, the old and new ids together exceed the cap. The last agents to register again get `AGENT_CAP_REACHED` for up to 30 s, and the model is told the phone is full when the only users are the agents themselves. With a cap of 1, the single agent is locked out of its own phone.

**Fix:** Release the replaced phone slot's places when it is replaced, not when its socket finishes closing. Either of these works:
```ts
// in _registerExtensionClient, inside `if (previous) { ... }`, before previous.socket.close():
if (previous.kind === 'android') this._releasePhoneClaims(previous);
```
Or carry the old slot's places across, so the agent is not asked to register again:
```ts
// in _attachDevice, after _registerExtensionClient returns the new slot:
if (previousSlot?.agentIds) for (const [id, place] of previousSlot.agentIds) slot.agentIds?.set(id, place);
```
The second option keeps the agent's id, so no `AGENT_NOT_REGISTERED` round trip happens on a reconnect. `_releasePhoneClaims` already skips ids that another slot still holds, so the later `'close'` of the old socket stays harmless. Also add a test that replaces a phone socket whose peer never answers the close, at the cap, and checks that the next call succeeds.

### WR-102: A `tcp:7225 tcp:7225` tunnel from an earlier build keeps the hub exposed with no warning (CR-02 fix incomplete for upgraders)

**File:** `vendor/fsb/mcp/src/bridge.ts:2150-2173`, `vendor/fsb/mcp/src/bridge.ts:1686-1700`, `docs/android-distribution.md:24-26`

**How verified:** Read only. Traced the hub-port classification (lines 1686-1700), `_authenticateDevice` (lines 2150-2173), `dialServedBy` (`pair-qr.ts:56-61`, where a cable code is accepted on `'hub'`), and every call site of `adb reverse` in `src`. None of them still writes `tcp:7225 tcp:7225`.

**Issue:** Every earlier build of this repository ran `adb reverse tcp:7225 tcp:7225`. That mapping persists for as long as the phone stays plugged in and the adb server keeps running. Under D-55 this build keeps the hub port's own `device:auth` and `device:pair` paths. A phone on the old tunnel therefore keeps attaching through the hub port (`cameIn` `'hub-port'`, `link` `'usb'`). Everything works, so the user has no reason to re-run `install --phone` or `pair_phone` in usb mode, which are the only things that rewrite the mapping. `pair --phone --usb` only prints the new mapping. Its cable code is accepted on the hub port too (D-53), so that path also succeeds over the old tunnel. Meanwhile any app on the phone can dial its own 127.0.0.1:7225, send `relay:hello`, read the roster and drive the phone and the browser through the hub. That is the exact CR-02 exposure. Nothing in the server logs that a phone came in through the hub port. The doc's "Check the mapping with `adb reverse --list`" sits inside a "do not run this by hand" paragraph and does not say that an older install already has the bad mapping.

**Failure scenario:** A user who installed with the previous build upgrades the server and keeps the phone plugged in. Pairing, `list_browsers` and phone tools all keep working, and the hub stays reachable by any app on the phone for as long as that tunnel lives. The CR-02 fix has no effect for that user until the tunnel is torn down by accident.

**Fix:** Without changing D-55, make the server say so. On the first phone a process attaches through the hub port, write one stderr line:
```ts
// in _authenticateDevice, after a successful _attachDevice, and in _acceptDevicePair on success:
if (!this.warnedHubPortPhone) {
  this.warnedHubPortPhone = true;
  console.error('[FSB Bridge] A phone came in on the hub port 7225. Replace the cable mapping: adb reverse tcp:7225 tcp:7228');
}
```
Also add an upgrade sentence to `docs/android-distribution.md` next to line 24: "If you installed with an earlier build, `adb reverse --list` may still show `tcp:7225 tcp:7225`; run `adb reverse tcp:7225 tcp:7228` to replace it." `install --phone` could also check `adb reverse --list` and remove a `tcp:7225 tcp:7225` entry it finds, since it already runs adb.

## Info

### IN-101: Stale lock takeover in withPhoneFileLock is not ownership-checked

**File:** `vendor/fsb/mcp/src/phone/phone-auth.ts:370-384`, `vendor/fsb/mcp/src/phone/phone-auth.ts:417-426`

**How verified:** Read only.

**Issue:** `clearStaleLock` calls `lstat` and then `unlink` with no check that the file is still the one it judged stale. Suppose waiter A sees a stale lock, and waiter B removes it and creates a fresh one. A then unlinks B's fresh lock, creates its own, and both run their step at once. Likewise, a holder whose step runs past `LOCK_STALE_MS` (5 s) has its lock taken over, and its `finally` unconditionally unlinks the successor's lock.

**Failure scenario:** This needs a stale lock from a process that was killed while holding it, and two server processes waiting on it at the same moment. In that case the two read-modify-write steps on `~/.fsb/phone-auth.json` overlap, and the later write drops the earlier one's change, such as a newly stored binding or a spent code. This is rare.

**Fix:** Write a random token into the lock when it is created. In `finally`, unlink only when the file still holds that token. For a stale takeover, `rename` the stale lock to a unique name and then `unlink` the renamed file, so that only one waiter can win the removal.

### IN-102: LanListener.holdsSockets counts sockets that have proved nothing, so a LAN stranger keeps 7227 open

**File:** `vendor/fsb/mcp/src/lan-listener.ts:172-174`, `vendor/fsb/mcp/src/lan-listener.ts:362-366`, `vendor/fsb/mcp/src/phone/lan-start.ts:378`

**How verified:** Read only.

**Issue:** `holdsSockets()` returns `wss.clients.size > 0`. That count includes sockets still in `waiting` and sockets closing after `_reject`, which uses a graceful `close(1008)` and so waits up to ws's 30 s close timeout. The idle check in lan-start (line 378) treats any such socket as a reason to keep the listener open.

**Failure scenario:** All Wi-Fi bindings have run out or been forgotten, and there is no live code. A host on the LAN with no credential opens a TLS socket to 0.0.0.0:7227 every few seconds, or every 30 s if it ignores close frames. The WR-56 idle check then never closes the network listener, even though no phone could use it. The listener still refuses everything, so this keeps a port open rather than granting access.

**Fix:** Count only the sockets that were handed to the hub. For example, track them in a set filled in `_handleFirst` on a successful attach, or use `[...wss.clients].some((ws) => !this.waiting.has(ws) && ws.readyState === WebSocket.OPEN && this.attached.has(ws))`. Alternatively, make `_reject` call `terminate()` after the close frame so that rejected sockets drop out at once.

### IN-103: A serve or http start refused for phone keys names the wrong remedy when the cause is a corrupt file

**File:** `vendor/fsb/mcp/src/phone/phone-auth.ts:827-829`, `vendor/fsb/mcp/src/phone/phone-auth.ts:868-886`, `vendor/fsb/mcp/src/phone/phone-auth.ts:670-702`

**How verified:** Read only.

**Issue:** `phoneStateRefusesStart` refuses serve and http whenever `bridge-auth.json` still holds a phone key. The move leaves keys there for several reasons: `shared-file-invalid` (the shared file fails the wide shape), `phone-file-unreadable` (phone-auth.json is corrupt), `phone-file-unwritable` and `phone-file-busy`. The single line printed, `PHONE_KEYS_REMAIN_LINE`, always says "Check that ~/.fsb/phone-auth.json can be written". The `result.reason` is computed but never printed.

**Failure scenario:** The phone file is truncated by a crash, or `bridge-auth.json` holds a malformed `devices` entry. Every `serve` and `http` start then exits 1 with advice that does not apply, and no number of restarts fixes it. Upstream would have started and rewritten the shared file.

**Fix:** Choose the line from `result?.reason`. For example, `phone-file-unreadable` would say "~/.fsb/phone-auth.json could not be read; move it aside and start again", and `shared-file-invalid` would say "the phone keys in ~/.fsb/bridge-auth.json are not in a shape this build reads". Neither line may print a value from either file.

## Checked and found sound

- **CR-02 cable listener.** The cable `LanListener` refuses to start on a non-loopback host or with TLS (`CABLE_LOOPBACK_ONLY`), and it accepts loopback peers only. The first frame must be `device:pair` or `device:auth`. `relay:hello` and any other frame are closed, so nothing arriving through `adb reverse tcp:7225 tcp:7228` can become a relay or read the roster. A cable code is refused on the Wi-Fi listener. A Wi-Fi code is refused on the cable listener and on the hub port (`dialServedBy`). No `tcp:7225 tcp:7225` remains in `src`.
- **`cameIn`.** It is used everywhere "held outside the hub's socket server" is meant: `_takeListenerPhones`, `_onlyListenerPhonesLeft`, `_closeHubSockets`, `attachAuthenticatedDevice`, and the handover's early finish. Shutdown closes every local phone. After `_closeHubSockets`, `_setAsideHeldPhoneCalls` sees only listener phones. `_takeOverHub` takes held calls out of `retiredRequestIds`.
- **No phone attached and no phone file.** `topology.extensionConnected` matches upstream in hub mode (`_defaultSlot() !== null` exactly when slots are non-empty) and in relay mode. `isConnected` and `waitForExtensionConnection` are unchanged. `listedDefault` gives upstream's `default`. The browser path of `tools/screenshots.ts` uses the same expressions as upstream. Client inventory is unchanged. No listener is opened, no port is probed and no lock file is made. The only activity is the designed `watchFile` stat poll.
- **Agent cap retry.** It terminates: `sendAgentScopedBridgeMessage` retries `AGENT_NOT_REGISTERED` once. An agent that is merely quiet keeps its place while there is room. Relay places are released when the relay goes.
- **Phone state file.** `readPhone*` never throws. Error messages carry no secret and no full device id. `--forget` prints only the name and refuses an ambiguous match. A lock is removed in `finally` after a throw. Dead records are pruned only on write.
- **Listener lifecycle.** The idle check does not close a listener while a claim, a socket, a live code or a live binding exists. `pair_phone` releases its claim in `finally`. All interval and watch timers are `unref`'d. The fail-closed `NOT_STARTED` controller issues no code.
- **New error paths.** The ws `'error'` listener is installed first in `LanListener._hold` and on the hub's Origin-less branch, and `device-hub` has one too. `consumePairingToken` and `_forgetUnheldBinding` are wrapped. `compareSecret` checks length. The `withLimit` abort rejection is handled. No uncaught throw from a socket or timer callback was found.
- **WR-06 allowlist and a49dcf4.** The allowlist covers `mcp:get-diagnostics`, the `PHONE_TOOLS` types and the advertised tools. Refusals are answered at once: `TOOL_NOT_ON_PHONE` to a local caller and `mcp:error` to a relay, so there is no timeout. Only the doctor's `mcp:get-config` probe and the inventory are refused, and nothing sends `mcp:ping` to a phone. `check-lan-interop.mjs` and `LanInteropTest.kt` now round-trip a message a phone is really sent.
- **CR-52 Android.** The diagnostics branch runs after the `privateSurfaceVisible` and `selfDisabled` checks and before `screenGuard`. `recordingBlocked` keeps the locked, dropped, device-UI and no-go checks. `foregroundInfo` reads only the root package, the class and the PackageManager label, and the label goes through `InjectionHook.classify`. `DiagnosticsTest` drives `handle()` with a `screenGuard` that throws, so it would fail without the fix. `PlatformGestureSink` behaves the same.
- **Startup.** `serve` and `http` start the phone listeners, and serve-delegation's signal handlers still exit.

## What was run

- `node --import tsx --test vendor/fsb/mcp/test/*.test.ts` on Node v25.9.0: 422 tests in 42 suites, 422 passed, 0 failed, exit 0, about 10.9 s.
- One scratch reproduction for WR-101 in a `mktemp -d` directory outside the repository. It imported `test/bridge-test-home.ts` first and used 127.0.0.1 port 0. It was run from `vendor/fsb/mcp` and then removed.
- Nothing touched the real `~/.fsb` or ports 7225 to 7228. The built CLI, adb, Gradle and any emulator were not run.

---

_Reviewed: 2026-12-12T14:17:39Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
