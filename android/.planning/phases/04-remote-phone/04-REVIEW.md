---
phase: 04-remote-phone
reviewed: 2026-12-02T16:38:35Z
depth: deep
files_reviewed: 28
files_reviewed_list:
  - deploy/fsb-server/package.json
  - deploy/fsb-server/MOUNT.md
  - deploy/fsb-server/src/harness.ts
  - deploy/fsb-server/src/front-door.ts
  - deploy/fsb-server/src/device-socket.ts
  - deploy/fsb-server/src/oauth.ts
  - deploy/fsb-server/src/consent.ts
  - deploy/fsb-server/src/phone-page.ts
  - vendor/fsb/mcp/package.json
  - vendor/fsb/mcp/server.json
  - vendor/fsb/mcp/src/runtime.ts
  - vendor/fsb/mcp/src/relay/device-hub.ts
  - vendor/fsb/mcp/src/relay/dispatch.ts
  - vendor/fsb/mcp/src/relay/idempotency.ts
  - vendor/fsb/mcp/src/relay/long-action.ts
  - vendor/fsb/mcp/src/phone/tool-surface.ts
  - vendor/fsb/mcp/src/phone/ref-selector.ts
  - vendor/fsb/mcp/src/tools/manual.ts
  - vendor/fsb/mcp/src/tools/read-only.ts
  - android/app/src/main/AndroidManifest.xml
  - android/app/src/main/res/xml/accessibility_service_config.xml
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PendingPair.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/TokenStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt
findings:
  critical: 6
  warning: 5
  info: 0
  total: 11
status: issues_found
resolution: addressed after review in the follow-up fix commit
---

# Phase 04-remote-phone: Code Review Report

**Reviewed:** 2026-12-02T16:38:35Z
**Depth:** deep
**Files Reviewed:** 28
**Status:** issues_found

## Summary

The locked negatives are clean: no `fly deploy` script, no second `fly.toml`, vendor SDK pin stays `1.29.0`, v2 packages stay in `deploy/fsb-server`, nearby stdio does not advertise `run_task`, `isAccessibilityTool` is absent, screen bytes are not written to `/data`, `/ws` and `/dashboard` are not the phone relay, an MCP bearer is not accepted as the device credential, and a model `confirmed` argument does not resolve the confirmation gate.

The relay still cannot keep a real phone connected, and most advertised tool calls do not become the frame the phone already executes. Failures from the phone are reported to the MCP client as success. The connected-agents page that `MOUNT.md` tells the operator to add to the public process has no authentication.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: Phone device:auth never matches the relay

**File:** `vendor/fsb/mcp/src/relay/device-hub.ts:155-161`
**Issue:** After `device:paired`, `BridgeClient` closes the pair socket and opens a new one with `authFrame`. That frame puts the device origin only in the HTTP `Origin` header. The JSON payload is `{"secret":"..."}`. The nearby hub authenticates that header. The relay ignores the header and requires `payload.origin === fsb-device://<deviceId>`, so every real reconnect is closed with 1008. The phone has already stored the secret, so it retries forever and never stays bound. Tests stay on the pair socket or reject an MCP token in the query string, so they never send this frame.
**Fix:** Pass the upgrade `Origin` into the hub and accept the same contract the phone already speaks. Do not require `payload.origin`.

```ts
export function bindDeviceSocket(socket: DeviceSocket, originHeader?: string): void {
  // ...
  if (frame?.type === 'device:auth' && typeof frame.payload.secret === 'string') {
    const deviceId = secretToDevice.get(frame.payload.secret);
    const binding = deviceId ? bindings.get(deviceId) : undefined;
    const origin = typeof frame.payload.origin === 'string' ? frame.payload.origin : originHeader;
    if (!binding || origin !== `fsb-device://${binding.deviceId}` || binding.expiresAt <= Date.now()
        || !secretsMatch(binding.secret, frame.payload.secret)) {
      reject();
      return;
    }
    attach(binding, socket);
  }
}
```

`acceptDeviceUpgrade` must pass `req.headers.origin` into that call.

### CR-02: Remote tool calls are not the phone frame

**File:** `vendor/fsb/mcp/src/relay/dispatch.ts:34-38`
**Issue:** Nearby dispatch maps each MCP name through `_contentVerb` / `_cdpVerb` (`type_text` → `type`, `press_enter` → `pressEnter`, `click_at` → `cdpClickAt`, `get_text` → `getText`) and rewrites `selector: "e5"` to `ref`. The relay sends the MCP name as `payload.tool` and nests the raw arguments under `params`. `ActionExecutor` only implements the verb names and looks up `"ref"`, so `type_text`, `double_click`, `press_enter`, `get_text`, and the other camelCase verbs hit `else -> not-ready`. `complete_task` / `partial_task` / `fail_task` are sent as `mcp:execute-action` instead of `mcp:task-status`. A click whose argument is `selector` never becomes a ref, so the gesture does not land on `eN`.
**Fix:** Reuse the existing maps before `dispatchFrame`. Do not invent a second grammar.

```ts
import { normalizeRefSelector } from '../phone/ref-selector.ts';

const verb: Record<string, string> = {
  type_text: 'type',
  press_enter: 'pressEnter',
  double_click: 'doubleClick',
  click_at: 'cdpClickAt',
  get_text: 'getText',
  get_attribute: 'getAttribute',
  // remaining _contentVerb / _cdpVerb entries from tool-definitions
};

const taskTools = new Set(['complete_task', 'partial_task', 'fail_task']);

function frameFor(name: string, args: Record<string, unknown>) {
  const params = normalizeRefSelector(args);
  if (taskTools.has(name)) return { type: 'mcp:task-status', payload: { tool: name, params } };
  const read = reads[name];
  if (read) return { type: read, payload: params };
  return { type: 'mcp:execute-action', payload: { tool: verb[name] ?? name, params } };
}
```

### CR-03: A phone refusal is returned as a successful tool call

**File:** `vendor/fsb/mcp/src/relay/device-hub.ts:114-117`
**Issue:** The phone always replies `type: "mcp:result"` and puts `success: false` plus `errorCode` in the payload. The hub sets `success` from the frame type alone. `dispatch.ts` then returns `{ success: true, payload }` whenever that payload exists, and `front-door.ts` sets `isError` only when the outer `success` is false. A no-go, pause, stale ref, or `not-ready` is therefore an MCP success. Idempotency stores that wrapper, so a retry of the same handle repeats the lie and does not surface the refusal.
**Fix:** Honor the payload the phone already sends, and do not cache a missing error code as success.

```ts
const innerOk = frame.payload.success !== false;
waiter.resolve({
  success: frame.type === 'mcp:result' && innerOk,
  errorCode: typeof frame.payload.errorCode === 'string' ? frame.payload.errorCode : undefined,
  payload: frame.payload,
});
```

`dispatch.ts` must return `success: false` and the phone `errorCode` when `payload.success === false`, and `front-door.ts` must keep `isError` tied to that flag.

### CR-04: A relay QR scanned before the service is up dials the nearby hub

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PendingPair.kt:8-10`
**Issue:** If `PhoneAccessibilityService.active` is null, `PairScanActivity` saves only the token. On connect, `beginPair(pending)` uses the defaults `ws://127.0.0.1:7225` and `fsb-device-pair`. A relay QR is then dialed at the nearby hub, which will not accept it. The consent screen can still show the relay name, so the user thinks the remote bind started.
**Fix:** Persist token, dial, and purpose together, and pass all three into `beginPair`.

```kotlin
fun save(filesDir: File, token: String, dial: String, purpose: String) {
    File(filesDir, FILE).writeText("$token\n$dial\n$purpose\n")
}

// onServiceConnected
val pending = PendingPair.take(filesDir) ?: return
beginPair(pending.token, pending.dial, pending.purpose)
```

### CR-05: The phone consent screen never names the remote agent

**File:** `deploy/fsb-server/src/phone-page.ts:5`
**Issue:** Every pairing QR is minted with the constant `agent.example`. The phone displays that QR name, so a relay bind always says `agent.example` rather than the hostname of the CIMD client id. `ConsentCopy.task` is also unconditional: the Task card still says "A nearby coding agent over stdio." D-09 requires the remote agent to be named, and the name to come from the QR rather than a constant.
**Fix:** Mint the QR with the consented client's hostname, and do not show the nearby task sentence for a relay purpose.

```ts
const name = clientDisplayName(consentedClientId);
if (!livePairingQr(port)) mintPairingToken(Date.now(), name);
```

```kotlin
fun taskFor(purpose: String): String =
    if (purpose == "fsb-device-relay") "A remote coding agent over the relay." else task
```

### CR-06: /phone lists a live pairing token and revokes with no credential

**File:** `deploy/fsb-server/src/phone-page.ts:40-47`
**Issue:** `GET /phone` mints and prints the 60-second pairing token. `POST /phone/revoke` closes that device socket and deletes the binding. Neither handler checks a bearer, a session, or even loopback. `harness.ts` registers a 401 for `/phone` only after `attachPhonePage`, so Express never reaches it. `MOUNT.md` tells the operator to add these routes to the public `fsb-server` process. Anyone who can hit that process can pair their own socket, receive later screen frames, or disconnect the phone.
**Fix:** Require the same resource-server bearer used for `/mcp` before listing, minting, or revoking. Do not register the HTML route ahead of that check. Keep the page off `/dashboard`.

```ts
app.get('/phone', auth, (_req, res) => {
  res.status(200).type('html').send(page(port));
});
app.post('/phone/revoke', auth, expressUrlEncoded, (req, res) => {
  revokeBinding(typeof req.body?.deviceId === 'string' ? req.body.deviceId : '');
  res.redirect(303, '/phone');
});
```

## Warnings

### WR-01: Relay purpose is not restored on reconnect

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/TokenStore.kt:7-11`
**Issue:** `store.write` persists the dial and not the purpose. After a process restart, `onServiceConnected` calls `openAuth` while `sessionPurpose` stays `fsb-device-pair`. `mcp:start-task`, `stop_task`, and `get_task_status` then fall through the nearby absent path instead of the relay handler.
**Fix:** Persist `purpose` next to `dial`, and set `bridge.sessionPurpose` from it before `openAuth`.

### WR-02: An expired device secret is still accepted

**File:** `vendor/fsb/mcp/src/relay/device-hub.ts:155-164`
**Issue:** `device:auth` does not read `binding.expiresAt`. The nearby hub rejects an expired secret. `currentBindingId` skips expired bindings, so dispatch fails closed, but the phone is told it is connected and will keep the socket up past 60 days.
**Fix:** Reject auth when `binding.expiresAt <= Date.now()`, and close an already attached socket when the binding expires.

### WR-03: Every tool call goes to whichever phone was inserted first

**File:** `vendor/fsb/mcp/src/relay/device-hub.ts:173-179`
**Issue:** The page lists and revokes individual bindings, but `currentBindingId` returns the first open socket in map order. A second phone, or an attacker who paired first, receives every later gesture and screenshot. Revoking a row does not select the remaining phone if an earlier socket is still open.
**Fix:** Bind each MCP token to one `deviceId`, and dispatch only to that binding. Do not scan the map.

### WR-04: The mount code advertises loopback as the resource

**File:** `deploy/fsb-server/src/oauth.ts:113-114`
**Issue:** Issuer, protected-resource metadata, and `expectedResource` are `http://127.0.0.1:<port>/...`. `livePairingQr` always dials `ws://127.0.0.1:<port>/device`. That is correct for the harness. Copied onto `fsb-server` as `MOUNT.md` describes, Claude would see a loopback resource and the phone would be told to dial the server's own loopback. Public audiences are in the allow-list, but nothing selects them from a configured issuer.
**Fix:** Take issuer and resource from environment (`https://fsb-server.fly.dev/mcp` and `https://full-selfbrowsing.com/mcp`), and put that same origin's `wss://…/device` in the QR. Do not read them from the `Host` header.

### WR-05: A live socket that never replies hangs the MCP call

**File:** `vendor/fsb/mcp/src/relay/dispatch.ts:39-44`
**Issue:** Close resolves waiters, which covers D-07. A phone that stays open and does not answer never does. `confirmation_pending` with `hold = true` does not send a result until the person taps Allow or Dismiss, and the gate timeout runs only on the next `decide()`. The HTTP request stays open until the client gives up.
**Fix:** Bound `dispatchFrame` with a timer shorter than the client timeout. On expiry resolve `device_disconnected` with `mayHaveExecuted` set from `waiter.wrote`, and drop a late result for that id.

## Resolution

The follow-up accepts the phone's `device:auth` Origin header and also sends `payload.origin`. A pending relay pair keeps its dial and purpose. Tool calls use the existing content and CDP verbs, rewrite `eN` selectors to `ref`, and return the phone's `success: false`. `/phone` requires the same bearer as `/mcp`. The QR name comes from the consented client hostname. Relay purpose is restored on reconnect. An expired secret is rejected. More than one live phone fails closed instead of receiving another phone's gestures.

---

_Reviewed: 2026-12-02T16:38:35Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: deep_
