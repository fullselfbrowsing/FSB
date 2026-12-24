---
phase: 02-hub-seam
reviewed: 2026-12-02T03:45:50Z
depth: deep
files_reviewed: 22
files_reviewed_list:
  - vendor/fsb/mcp/src/bridge.ts
  - vendor/fsb/mcp/src/bridge-auth.ts
  - vendor/fsb/mcp/src/lan-listener.ts
  - vendor/fsb/mcp/src/agent-scope.ts
  - vendor/fsb/mcp/src/agent-bridge.ts
  - vendor/fsb/mcp/src/runtime.ts
  - vendor/fsb/mcp/src/index.ts
  - vendor/fsb/mcp/src/errors.ts
  - vendor/fsb/mcp/src/phone/device-session.ts
  - vendor/fsb/mcp/src/phone/pair-qr.ts
  - vendor/fsb/mcp/src/phone/ownership-cap.ts
  - vendor/fsb/mcp/src/phone/ref-selector.ts
  - vendor/fsb/mcp/src/phone/tool-surface.ts
  - vendor/fsb/mcp/src/phone/wording.ts
  - vendor/fsb/mcp/src/tools/manual.ts
  - vendor/fsb/mcp/src/tools/read-only.ts
  - vendor/fsb/mcp/src/tools/screenshots.ts
  - vendor/fsb/mcp/src/resources/index.ts
  - vendor/fsb/mcp/src/prompts/index.ts
  - vendor/fsb/mcp/src/native-host/bootstrap.ts
  - vendor/fsb/mcp/package.json
  - scripts/check-repo-boundary.mjs
findings:
  critical: 3
  warning: 6
  info: 1
  total: 10
status: issues_found
---

# Phase 2: Code Review Report

**Reviewed:** 2026-12-02T03:45:50Z
**Depth:** deep
**Files Reviewed:** 22
**Status:** issues_found

## Summary

Reviewed the phase 2 hub seam: device-socket auth, QR pairing, the LAN inject listener, the `--phone` tool filter, the `eN` selector rewrite, the DOM element cap, and the agent cap. The loopback constructor still throws `BRIDGE_NON_LOOPBACK_BIND`. A wrong secret or unknown pairing token is closed before any `mcp:*` or `relay:state` frame. The SDK pin is still `1.29.0`. This checkout's origin is `fullselfbrowsing/FSB-for-Android`, `vendor/fsb/.git` is absent, and no reviewed source executes `git push` or `gh pr create` against `fullselfbrowsing/FSB`. Pairing tokens and 60-day secrets are not written to `console.log` or `console.error`.

Those checks passing do not make the seam usable. An authenticated phone is invisible to every tool handler, a paired phone can forge Chrome tool results, and the process-local auth overlay undoes a wipe of the binding. The agent-cap test stops the ninth `AgentScope.ensure()` call, but the cap is not on the socket send, so the ninth `agent:register` frame is still delivered.

## Critical Issues

### CR-01: Authenticated phone is not a connected tool target

**File:** `vendor/fsb/mcp/src/bridge.ts:341-343`
**Issue:** `isConnected` is only `topology.extensionConnected`. Device registration never sets `this.connected`. After a successful `device:auth`, `hasAuthenticatedDevice()` is true and `isConnected` is false. Every tool and resource handler returns before `sendAndWait`:

- `vendor/fsb/mcp/src/tools/manual.ts:183-186`
- `vendor/fsb/mcp/src/tools/read-only.ts:133-135`
- `vendor/fsb/mcp/src/tools/screenshots.ts:65-67`
- `vendor/fsb/mcp/src/resources/index.ts:45-49`

`sendAndWait` would forward to the sole open device (`bridge.ts:279-332`). The MCP tool path never calls it. A live `--phone` click returns `extension_not_connected` and the text "The phone socket is not connected." while the socket is open. The only frames on that socket are the connect-time `agent:register` and `relay:state`. The selector rewrite and the DOM cap sit after this gate, so they never reach the phone either. The device-socket test hides this by calling `sendAndWait` directly.

**Fix:** Treat a sole open device as connected, and keep the existing device target in `sendAndWait`.

```typescript
get isConnected(): boolean {
  return this.topology.extensionConnected || this._soleOpenDevice() !== null;
}
```

Do not special-case only `get_page_snapshot`. Manual, read-only, screenshot, and resource handlers all use this flag.

### CR-02: A paired phone can forge Chrome tool results

**File:** `vendor/fsb/mcp/src/bridge.ts:1309-1332`
**Issue:** `_handleDeviceMessage` settles any local pending id. It does not check that the request was sent to that socket. With Chrome and a phone both connected, `sendAndWait` delivers `mcp:get-page-snapshot` to the extension (`sentToChrome: true`, `sentToDevice: false`). The phone then sends `mcp:result` for that id and the hub resolves the tool call with the phone's payload (`snapshot: "forged-by-device"`). Message ids are `mcp_<instanceId>_<counter>_<time>`, and the phone already sees `instanceId` on its own handshake frame, so the next id is predictable. First response wins. A phone-supplied `device` field on that result is also returned to the caller; inbound frames are not passed through `stampDevice`.

**Fix:** Record the socket each outbound id was sent to, and ignore a device result for any other socket.

```typescript
private pendingTargets = new Map<string, WsWebSocket>();

// when sending fullMsg to a socket:
this.pendingTargets.set(id, targetSocket);

private _handleDeviceMessage(ws: WsWebSocket, raw: string): void {
  const parsed = parseObject(raw);
  if (!parsed) return;
  if (parsed.type !== 'mcp:result' && parsed.type !== 'mcp:error' && parsed.type !== 'mcp:progress') return;
  if (this.pendingTargets.get(String(parsed.id)) !== ws) return;
  this._settleLocalResponse(parsed as MCPResponse);
}
```

Delete `pendingTargets` in `_settleLocalResponse` and on socket close. Apply the same target check to extension responses so a replaced extension cannot answer the phone's requests.

### CR-03: Process-local auth overlay undoes wipe and writes the secret back

**File:** `vendor/fsb/mcp/src/bridge-auth.ts:238-260`
**Issue:** `withLocalRecords` merges `localDevices` and `localTokens` into every successful file read, and `saveBridgeAuthState` persists that merge. `consumePairingToken` calls `rememberLocalDevice` before the write (`pair-qr.ts:95-98`). After a binding is minted, clearing `devices` in `~/.fsb/bridge-auth.json` does not revoke it: the next read still returns the secret, `device:auth` still receives `agent:register`, and the next `saveBridgeAuthState` writes the wiped device back to disk. The same merge consumes a pairing token that was deleted from `pairingTokens` and then mints a new 60-day binding. `pinSession` also forces this process's Chrome `sessionSecret` over the file, so a later save can roll back a rotation performed by another process. The overlay was added so parallel tests could share `HOME`. It is production auth behavior.

**Fix:** Make a present file array authoritative. Do not resurrect a device or token the file dropped, and do not pin an older session secret over a newer file.

```typescript
function withLocalRecords(state: BridgeAuthState): BridgeAuthState {
  const devices = Array.isArray(state.devices)
    ? state.devices.filter((entry) => localDevices.some((local) => local.deviceId === entry.deviceId) || true)
    : [...localDevices];
  const pairingTokens = Array.isArray(state.pairingTokens)
    ? state.pairingTokens
    : [...localTokens];
  if (Array.isArray(state.devices)) {
    for (const local of [...localDevices]) {
      if (!state.devices.some((entry) => entry.deviceId === local.deviceId)) {
        localDevices.splice(localDevices.indexOf(local), 1);
      }
    }
  }
  return { ...state, ...(devices.length > 0 ? { devices } : {}), ...(pairingTokens.length > 0 ? { pairingTokens } : {}) };
}
```

Drop `pinSession` from the read path. Give each `node --test` file its own `HOME` instead of a process-global secret cache. A revoke or wipe must stick without restarting the server.

## Warnings

### WR-01: Agent cap does not stop the ninth `agent:register` on the socket

**File:** `vendor/fsb/mcp/src/agent-scope.ts:142-155`
**Issue:** `claimAgent` runs only inside `ensure()`, and only when `hasAuthenticatedDevice()` is true. It claims `randomUUID()`, not the agent id the phone mints, and nothing releases the claim on failure or disconnect. `_registerDeviceClient` sends `agent:register` with no claim (`bridge.ts:1289-1294`). Observed on one authenticated device: 1 handshake register + 8 `ensure()` registers = 9 `agent:register` frames, then the 9th `ensure()` throws `AGENT_CAP_REACHED`. After that, `bridge.sendAndWait({ type: 'agent:register' })` still delivered another register. Relay-mode `ensure()` skips the claim because the relay bridge has no `deviceClients`, and `_handleRelayClientMessage` (`bridge.ts:1699-1715`) forwards only to `extensionClient`, so the cap is not what would stop a ninth relay register if that path is pointed at the phone.

**Fix:** Enforce the cap in the hub send path for every device-targeted `agent:register`, including the connect-time frame if that frame is an agent claim. Do not claim a throwaway UUID.

```typescript
if (targetDeviceId && msg.type === 'agent:register') {
  const claim = claimAgent(typeof payload.agentId === 'string' ? payload.agentId : deviceScopedKey);
  if (!claim.ok) throw Object.assign(new Error('AGENT_CAP_REACHED'), claim);
}
```

Release the claim when that agent scope resets or its socket closes. On a relay, either forward to the device and claim there, or reject before send. Do not rely on the caller remembering to call `claimAgent`.

### WR-02: Attested `upload_file` throws away the `eN` rewrite

**File:** `vendor/fsb/mcp/src/tools/manual.ts:195-207`
**Issue:** `normalizeRefSelector` runs, then a successful managed-path attestation replaces `outboundParams` with the original `params`. `selector: "e5"` is forwarded as a selector again on that branch, which is the defect this phase was meant to close.

**Fix:**

```typescript
outboundParams = { ...outboundParams, file_path: canonicalPath };
```

### WR-03: The other `mcp:get-dom` sender still omits `options.maxElements`

**File:** `vendor/fsb/mcp/src/resources/index.ts:51-53`
**Issue:** `buildGetDomPayload` sets 2000 on both `maxElements` and `options.maxElements`. The registered `browser://dom/snapshot` resource still sends `{ maxElements: 2000, prioritizeViewport: true }` and is still registered in `--phone`. If the extension reads `options.maxElements` and defaults a missing value to 50, this path keeps the defect.

**Fix:** Build that payload with `buildGetDomPayload({ maxElements: 2000 })` and add `prioritizeViewport` beside it. Skip the resource in `--phone` until a phone handler exists.

### WR-04: A second device, or a live Chrome client, steals the phone route

**File:** `vendor/fsb/mcp/src/bridge.ts:292-331` and `vendor/fsb/mcp/src/bridge.ts:1146-1150`
**Issue:** `_soleOpenDevice` returns null unless `deviceClients.size === 1`. A second authenticated phone disables device forwarding entirely. When the extension socket is open, `sendAndWait` always targets Chrome, and `hasAuthenticatedDevice()` is false, so the agent cap is skipped too. `--phone` does not change either choice. Pairing a phone while the extension is connected never drives the phone.

**Fix:** In phone mode, target the device whose id was stamped for the call, not "the only socket" and not Chrome. If two devices are connected and the caller did not name one, return a typed error instead of silently dropping both.

### WR-05: A 60-day binding stays authorized for the life of the socket

**File:** `vendor/fsb/mcp/src/bridge.ts:1269-1275`
**Issue:** `expiresAt` is checked only in `_deviceSecretMatches`, which runs on the handshake. `sendAndWait` does not look at it. A socket that authenticated at day 59 still receives `mcp:*` after the binding expires, until the TCP session drops.

**Fix:** Re-check `expiresAt` in the device send path and close the socket when the binding has lapsed. Do the same in `LanListener._deviceIdForSecret` before inject, which already checks, and on the hub for sockets already in `deviceClients`.

### WR-06: Repo-boundary checker ignores an affirmative push that also says "do not"

**File:** `scripts/check-repo-boundary.mjs:34-44`
**Issue:** `isProhibition` skips any line that contains `do not`, `must not`, or `does not` anywhere. `git push origin fullselfbrowsing/FSB # do not forget` is treated as a prohibition. The current tree has no executable push, and the self-test fixture is a clean affirmative line, so this checkout still passes. The control the phase added can be evaded by one comment on the same line. It also only scans `*-PLAN.md` under `.planning/`, not other planning docs.

**Fix:** Treat a line as a prohibition only when the prohibition scopes the push, for example the push regex itself is inside a "do not" clause. Scan every text file under `.planning/` except the checker's own fixture writer, or at least `*-SUMMARY.md` and `*-CONTEXT.md`.

## Info

### IN-01: `phoneDispatch` cannot dispatch an advertised tool

**File:** `vendor/fsb/mcp/src/phone/tool-surface.ts:97-102`
**Issue:** Both branches return `{ success: false, errorCode: 'TOOL_ABSENT' }`. Hidden calls are absent, which is what the test checks, but the helper is not a dispatcher. Nothing in `runtime.ts` calls it; absence depends entirely on the `server.tool` wrapper.

**Fix:** Delete the dead branch, or make the advertised branch throw so a future caller cannot treat it as a successful no-op.

---

_Reviewed: 2026-12-02T03:45:50Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: deep_
