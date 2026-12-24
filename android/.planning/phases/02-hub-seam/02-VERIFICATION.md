---
phase: 02-hub-seam
verified: 2026-12-02T03:35:23Z
status: passed
score: 12/12 must-haves verified
overrides_applied: 0
---

# Phase 2: Hub seam Verification Report

The milestone integration audit reopened this phase. This report records the original phase verification. [Milestone audit](../../v1.0-MILESTONE-AUDIT.md)

**Phase Goal:** Vendored fsb-mcp-server 0.11.5 at vendor/fsb/ stays on SDK 1.29.0, accepts an authenticated device socket on loopback only, keeps the queue and ownership rules, fixes the selector and element-cap defects, and proves the server half of QR pairing plus a separate LAN listener.
**Verified:** 2026-12-02T03:35:23Z
**Status:** passed
**Re-verification:** No — initial verification

ROADMAP marks this phase `mode: mvp`, but the goal is outcome-shaped, not `As a …, I want to …, so that …`. `gsd-sdk query user-story.validate` returned `valid: false` (must begin with "As a ", must contain ", I want to ", must contain ", so that "). The plans already say that shape is intentional and restate a coding-agent-author story that does not add a phone app. Verification followed the outcome contract, the five success criteria, and the plan must-haves. A missing phone and a missing Fly deploy are not failures.

## User Flow Coverage

Restated story from the plans, not a ROADMAP rewrite: a coding-agent author authenticates a fake device socket on the vendored loopback hub, so that a later phone can dial the same socket without a second protocol.

| Step | Expected | Evidence | Status |
|------|----------|----------|--------|
| Open the vendored server | `vendor/fsb` is the pinned 0.11.5 tree, private, SDK 1.29.0, no `.git` | `vendor/fsb/UPSTREAM.md` pins `39dc1941b3bfc28ce796c2fc23470765ae4c55e8`. `package.json` is `private: true`, version `0.11.5`, SDK `1.29.0`. Installed SDK is 1.29.0. `vendor/fsb/.git` is absent. | ✓ |
| Dial a fake device socket | Correct secret gets a server-stamped `device`. A client-supplied `device` is ignored | `device-socket.test.ts` passed. `stampDevice` deletes caller `device` before set (`device-session.ts` 39–51). Hub register uses that stamp (`bridge.ts` 1289–1294). | ✓ |
| Try the wrong secret | No `mcp:*`, no snapshot, no other device id | Same suite, "wrong secret receives no forward traffic and no other device id" passed. Unauthenticated sockets stay out of `deviceClients` (`bridge.ts` 1217–1264, 1278–1281). | ✓ |
| Complete the server half of pairing | 60-second single-use QR, 60-day binding, separate listener injects only after auth | `pair-qr.test.ts` and `lan-listener.test.ts` passed. Hub `new WebSocketBridge({ host: '0.0.0.0' })` still throws. | ✓ |
| Outcome | A later phone can use this socket, not a second protocol | Envelope stays `{id, type, payload}` plus server-stamped `device`. No Kotlin app, no Fly route, no second tool namespace. `adb reverse` is not replaced. | ✓ |

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| --- | ------- | ---------- | -------------- |
| 1 | `new WebSocketBridge({ host: '0.0.0.0' })` still throws `BRIDGE_NON_LOOPBACK_BIND`, and no constructor option makes a non-loopback bind succeed. | ✓ VERIFIED | Constructor sets host then throws unless the host is exactly `127.0.0.1`, `localhost`, or `::1` (`bridge.ts` 163–170, 195–196). `connect()` listens on `this.host` (`bridge.ts` 510). `serve-delegation.ts` 574–577 does not pass the HTTP host into the hub. Device-socket and LAN tests both asserted the throw and passed. |
| 2 | A wrong secret receives no forward `mcp:*` traffic, no snapshots, and no relay state that names other devices. A correct socket receives a server-stamped `device`, and a client-supplied `device` is ignored. | ✓ VERIFIED | Device candidates are held silent until `device:auth` (`bridge.ts` 1217–1266). Failure closes with `authentication failed` and does not enter `deviceClients`. `stampDevice` deletes message and payload `device` before setting the server id. Test "wrong secret receives no forward traffic and no other device id" and the stamp assertions passed. |
| 3 | The ten hidden tools and the Phase 4–6 tools are absent from the `--phone` advertisement, not registered as fake successes. | ✓ VERIFIED | `createRuntime({ phone: true })` replaces `server.tool` and skips names `isPhoneAdvertised` rejects (`runtime.ts` 40–45). `index.ts` 396 passes `flags.phone`. Hidden list is hover, drop_file, upload_file, execute_js, set_attribute, fill_sheet, read_sheet, search, go_forward, refresh. `phoneDispatch` returns `{ success: false, errorCode: 'TOOL_ABSENT' }` and never `success: true`. Phone-surface test passed against `_registeredTools`. |
| 4 | `vendor/fsb/` has no `.git`, no upstream remote, no publish workflow, and `private: true`. The SDK pin is still 1.29.0. A repo-root check fails if a plan would push or open a pull request against `fullselfbrowsing/FSB`. | ✓ VERIFIED | `vendor/fsb/.git` absent. No `.github/workflows` outside `node_modules`. Installed SDK 1.29.0. Lockfile pin 1.29.0. No `@modelcontextprotocol/server`, `node`, or `express` dependency. `node scripts/check-repo-boundary.mjs` exited 0. `--self-test` exited 0. An independent fixture plan containing `git push` and `gh pr create --repo fullselfbrowsing/FSB` exited 1 with `affirmative upstream push or pull request`. A prohibition-only fixture exited 0. |
| 5 | The LAN listener is a separate authenticated listener that injects a socket. It is in this phase, not moved to Phase 4. `adb reverse` remains the path Phase 3 must ship. | ✓ VERIFIED | `LanListener` is its own `ws` server (`lan-listener.ts`). It does not subclass `WebSocketBridge` and does not construct one. It calls `attachAuthenticatedDevice` only after `consumePairingToken` or a secret match (`lan-listener.ts` 102–128). `attachAuthenticatedDevice` throws unless `authenticated === true` (`bridge.ts` 380–386). No `adb` spawn under `vendor/fsb/mcp/src`. `android/` does not exist. |
| 6 | `vendor/fsb` contains the pinned mcp tree, `extension/ai/tool-definitions.js`, and `scripts/`, and does not contain `extension/content` or the showcase app. | ✓ VERIFIED | Those three paths exist. `extension/` contains only `ai/`. No `showcase/`, no `extension/content`, no `extension/ws`, no `extension/utils`. `UPSTREAM.md` has the full SHA and "Do not push this tree to fullselfbrowsing/FSB." `mcp/build` is absent, so a stale compile cannot be mistaken for the seam. |
| 7 | The terminal QR expires in 60 seconds, is single-use, a fake socket can complete it, the secret is not logged, and the QR is not an ADB wireless-debugging pairing. A consumed token mints a 60-day binding. | ✓ VERIFIED | `TOKEN_TTL_MS` is 60000. `consumePairingToken` deletes the token and returns failure on a second use or `now > exp` (`pair-qr.ts` 80–99). Binding `expiresAt` is `now + 60 days`. QR payload has `purpose: 'fsb-device-pair'` and no secret. `renderTerminal` uses `qrcode` `toString` with `type: 'terminal'`. `runPair` writes the QR for `ws://127.0.0.1:7225` and returns before any Chrome reset (`index.ts` 444–451). Pair tests passed, including replay failure, the 60000 ms boundary, and console redaction. |
| 8 | `selector: "e5"` resolves as a ref. `get_dom_snapshot` honors the advertised element cap of 2000. No persistent seen-set omits a later snapshot. | ✓ VERIFIED | `normalizeRefSelector` copies `eN` into `ref` and deletes `selector` (`ref-selector.ts` 3–9). Called from `manual.ts` 195 and `read-only.ts` 38 and 42 before send. `buildGetDomPayload` sets omitted `maxElements` and `options.maxElements` to 2000 (`ref-selector.ts` 12–18) and is the `get_dom_snapshot` builder (`read-only.ts` 44–46). Schema description says default 2000 and has no numeric default of 50. Production files do not contain `isFsbElement`. Defects tests passed. |
| 9 | The mutation queue still serializes `click` behind an in-flight mutation, and `get_page_snapshot` still bypasses that queue. The cap stays default 8, range 1–64. The ninth new agent is `AGENT_CAP_REACHED` and is not forwarded. A lowered cap does not evict claimed agents. `visual_reason` and an allowlisted client are still required. A tab shape with `id`, `title`, `isActive`, `domain`, and `windowId` passes through. | ✓ VERIFIED | `TaskQueue.enqueue` bypasses only the read-only set (`queue.ts` 64–66). `complete_task`, `partial_task`, `fail_task`, and `capture_screenshot` stay serialized. `claimAgent` defaults to 8, clamps 1–64, and does not delete existing ids when the cap drops (`ownership-cap.ts` 32–47). `agent-scope.ts` 142–151 calls `claimAgent` before `sendAndWait` when a device is authenticated. Queue-ownership tests passed, including the socket assertion that the ninth `agent:register` is not sent. `visualSessionRejection` returns before send (`manual.ts` 57–71, 88–95). `list_tabs` calls `passThroughTabs`, which returns the array unchanged. |
| 10 | An authenticated device `relay:state` lists `screenshot`, `ime`, and `notifications`, and those values are not stuffed into the `agent-spawn` capabilities array. | ✓ VERIFIED | `BridgeCapability` is only `'agent-spawn'` (`types.ts` 153). Relay hello rejects a capabilities entry other than `agent-spawn` (`bridge.ts` 777–784). Device state adds `deviceCapabilities` as a sibling (`bridge.ts` 1139–1143). Device-socket test asserted that sibling list and that `screenshot` is not in `capabilities`. |
| 11 | An `fsb-device://` origin is accepted. The Chrome slot still exists. `deviceClients` is a map. A second Chrome origin replaces only the Chrome slot. | ✓ VERIFIED | `deviceClients` is `Map<string, WsWebSocket>` (`bridge.ts` 131). Device upgrades return before extension registration (`bridge.ts` 807–809). `_registerExtensionClient` closes only `extensionClient` (`bridge.ts` 873–889). Chrome replacement test passed. A device origin cannot occupy `allowedExtensionOrigin` (`bridge-auth.ts` 296–297). |
| 12 | This phase does not shell out to `adb`, does not create `android/`, and does not import `spike/`. | ✓ VERIFIED | No `adb` string under `vendor/fsb/mcp/src`. `android/` absent. No `spike/` import under `vendor/fsb`. The boundary checker also fails a `spike/` import. |

**Score:** 12/12 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | ----------- | ------ | ------- |
| `vendor/fsb/UPSTREAM.md` | Pinned SHA and the do-not-push sentence | ✓ VERIFIED | 5 lines. SHA `39dc1941b3bfc28ce796c2fc23470765ae4c55e8` and the exact sentence. |
| `vendor/fsb/mcp/src/bridge.ts` | Loopback hub, `deviceClients`, auth before forward | ✓ VERIFIED | Substantive. Throws `BRIDGE_NON_LOOPBACK_BIND`. Wired to `device-session.ts` and `pair-qr.ts`. |
| `vendor/fsb/mcp/src/phone/device-session.ts` | Origin parse, secret compare, server stamp | ✓ VERIFIED | 52 lines. `timingSafeEqual` on equal-length buffers. Unequal length returns false. |
| `vendor/fsb/mcp/test/device-socket.test.ts` | Fake-socket proof | ✓ VERIFIED | Ran. Auth, stamp, wrong secret, Chrome slot, and loopback throw passed. |
| `scripts/check-repo-boundary.mjs` | Fails an affirmative upstream push or PR | ✓ VERIFIED | 235 lines. Live tree exit 0. Self-test exit 0. Independent affirmative fixture exit 1. |
| `vendor/fsb/mcp/src/phone/pair-qr.ts` | 60-second token and terminal QR | ✓ VERIFIED | 104 lines. Imports `qrcode`. `type: 'terminal'`. No canvas import. |
| `vendor/fsb/mcp/src/lan-listener.ts` | Separate inject-after-auth listener | ✓ VERIFIED | 147 lines. Not a `WebSocketBridge` subclass. Wired through `attachAuthenticatedDevice`. |
| `vendor/fsb/mcp/src/phone/tool-surface.ts` | Allowlist and absent-not-fake dispatch | ✓ VERIFIED | 104 lines. Contains `hover`. Wired from `runtime.ts`. |
| `vendor/fsb/mcp/src/phone/ref-selector.ts` | `eN` normalized before send | ✓ VERIFIED | Wired from `manual.ts` and `read-only.ts`. |
| `vendor/fsb/mcp/src/phone/ownership-cap.ts` | Cap default 8, `AGENT_CAP_REACHED` | ✓ VERIFIED | Wired from `agent-scope.ts` before device `sendAndWait`. |
| `vendor/fsb/mcp/package.json` | Private, SDK 1.29.0, qrcode 1.5.4 | ✓ VERIFIED | All three hold. No v2 MCP packages. |

### Key Link Verification

| From | To | Via | Status | Details |
| ---- | --- | --- | ------ | ------- |
| `vendor/fsb/mcp/src/bridge.ts` | `vendor/fsb/mcp/src/phone/device-session.ts` | origin parse and secret compare before any mcp forward | ✓ WIRED | Import at line 24. `parseDeviceOrigin` in the upgrade classifier. `compareSecret` in `_deviceSecretMatches`. `stampDevice` before `agent:register` and in `sendAndWait`. |
| `vendor/fsb/mcp/src/agent-bridge.ts` | `vendor/fsb/mcp/src/bridge.ts` | outbound `device` dropped, then server stamp | ✓ WIRED | `buildAgentPayload` deletes `payload.device` (line 94) and calls `bridge.sendAndWait`. `sendAndWait` deletes payload `device` again and stamps from the server session. |
| `scripts/check-repo-boundary.mjs` | `vendor/fsb` | scan for `.git`, workflow, and upstream push or PR | ✓ WIRED | Checks `vendor/fsb/.git`, git configs, workflows, `private`, SDK pin, and affirmative `git push` / `gh pr create` lines. Ignores prohibition lines and `mcp/package.json` repository metadata. |
| `vendor/fsb/mcp/src/lan-listener.ts` | `vendor/fsb/mcp/src/bridge.ts` | inject only after token or secret check | ✓ WIRED | `attachAuthenticatedDevice` at lines 108 and 127, only on `result.ok` or a matched secret. |
| `vendor/fsb/mcp/src/index.ts` | `vendor/fsb/mcp/src/phone/pair-qr.ts` | `pair --phone` prints the terminal QR | ✓ WIRED | Dynamic import at line 446. Dial is `ws://127.0.0.1:7225`. Token is not written except inside the QR. |
| `vendor/fsb/mcp/src/phone/pair-qr.ts` | `qrcode` | `toString` with `type: 'terminal'` | ✓ WIRED | `pair-qr.ts` 102–103. Package pin 1.5.4. |
| `vendor/fsb/mcp/src/runtime.ts` | `vendor/fsb/mcp/src/phone/tool-surface.ts` | `--phone` registration uses the allowlist | ✓ WIRED | `isPhoneAdvertised` gates `server.tool`. Test read `_registeredTools` and the hidden names were absent. |
| `vendor/fsb/mcp/src/tools/read-only.ts` | `vendor/fsb/mcp/src/phone/ref-selector.ts` | DOM cap and selector normalization before send | ✓ WIRED | `buildGetDomPayload` and `normalizeRefSelector` are the outbound builders. |
| `vendor/fsb/mcp/src/tools/manual.ts` | `vendor/fsb/mcp/src/phone/ownership-cap.ts` | cap enforced before a device register is forwarded | ✓ WIRED | The cap call is in `agent-scope.ts` `ensure()`, which is the path the plan named after correcting the call site. `manual.ts` does not forward `agent:register`. The socket test proved the ninth register is not sent. |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
| -------- | ------------- | ------ | ------------------ | ------ |
| `bridge.ts` device register | `device` | `stampDevice` from the origin id after `compareSecret` against the stored binding | Yes. Test rejected `client-supplied-device` and accepted the server id. | ✓ FLOWING |
| `pair-qr.ts` | pairing token and 60-day secret | `randomBytes`, stored in the 0600 auth file, returned once on `device:paired` | Yes. Replay did not mint a second binding. Secret was absent from console spies and from the QR payload. | ✓ FLOWING |
| `runtime.ts` `--phone` registry | registered tool names | `TOOL_REGISTRY` filtered by `isPhoneAdvertised` | Yes. Test compared filtered `_registeredTools` with the unfiltered registry. | ✓ FLOWING |
| `read-only.ts` `get_dom_snapshot` | `maxElements` | `buildGetDomPayload` | Yes for the outbound builder. Omitted input becomes 2000 in both fields. An explicit finite number is honored. | ✓ FLOWING |
| `read-only.ts` `list_tabs` | `tabs` | extension result passed through `passThroughTabs` | Yes. The helper returns the same array. It does not require a URL or rename `windowId`. | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Fake-socket auth, QR, LAN inject, phone surface, defects, queue | `HOME=$(mktemp -d) node --import tsx --test` on the six phase test files | 24 pass, 0 fail, duration 976 ms | ✓ PASS |
| Repo boundary on this tree | `node scripts/check-repo-boundary.mjs` | exit 0 | ✓ PASS |
| Self-test fails an affirmative push fixture | `node scripts/check-repo-boundary.mjs --self-test` | exit 0, which requires the bad fixture to exit 1 | ✓ PASS |
| Independent affirmative fixture | checker `--root` on a temp plan with `git push` and `gh pr create --repo fullselfbrowsing/FSB` | exit 1, stderr `affirmative upstream push or pull request` | ✓ PASS |
| Prohibition fixture does not false-fail | same checker on a do-not-push sentence plus package repository metadata | exit 0 | ✓ PASS |
| Installed SDK pin | `require` of `vendor/fsb/mcp/node_modules/@modelcontextprotocol/sdk/package.json` | `1.29.0` | ✓ PASS |
| No vendored git dir | `test ! -e vendor/fsb/.git` | absent | ✓ PASS |

### Probe Execution

No phase plan or summary declares `scripts/*/tests/probe-*.sh`. Step 7c skipped. The runnable checks are the `node --test` files above, and those were executed in this process.

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| ----------- | ---------- | ----------- | ------ | -------- |
| TS-BRIDGE | 02-01 | Accept `fsb-device://`, keep the Chrome slot, map `deviceClients`, stamp `device`, authenticate before forward, loopback constructor still throws | ✓ SATISFIED | Truths 1, 2, and 11. Device-socket suite passed. |
| TS-LAN | 02-02 | Separate authenticated listener injects a socket. Hub stays loopback-only | ✓ SATISFIED | Truth 5. LAN suite passed. Listener is not a second hub bind and not a Fly route. |
| TS-SDK-PIN | 02-01 | Stay on SDK 1.29.0. No v1-to-v2 codemod. v2 packages are not in this tree | ✓ SATISFIED | Truth 4. Only `@modelcontextprotocol/sdk` is installed under that scope, at 1.29.0. |
| TS-REPO | 02-01 | No `.git`, no upstream remote, no publish workflow. Check fails a push or PR against `fullselfbrowsing/FSB` | ✓ SATISFIED | Truth 4. Independent fixture exit 1. |
| TS-QUEUE-OWNERSHIP | 02-03 | FIFO queue, read-only bypass, cap 8, visual session gate, tab shape | ✓ SATISFIED | Truth 9. Queue-ownership suite passed, including the socket cap. |
| TS-TOOL-SURFACE | 02-03 | `--phone` advertises FSB names. Hidden and later tools are absent, not fake successes | ✓ SATISFIED | Truth 3. Phone-surface suite passed. |
| TS-DEFECTS | 02-03 | `selector:e5` is a ref. DOM cap honored. No seen-set | ✓ SATISFIED | Truth 8. Defects suite passed. |

No Phase 2 requirement in `REQUIREMENTS.md` is missing from the plans. `TS-QR` and `TS-NEARBY` stay mapped to Phase 3. Their server half is proven here and those IDs are not closed.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| `vendor/fsb/mcp/package.json` | 13–17 | `repository.url` still names `fullselfbrowsing/FSB` | ℹ️ Info | Metadata from the snapshot. There is no `.git` and no remote. The checker skips this file on purpose. |
| `vendor/fsb/mcp/package.json` | 56 | `prepublishOnly` script remains | ℹ️ Info | Not a GitHub publish workflow. `private: true` blocks `npm publish`. |
| `vendor/fsb/mcp/src/lan-listener.ts` | 14 | No CLI caller starts the listener | ℹ️ Info | The class is finished and tested. The plan did not require an index.ts start. Phase 3 still ships `adb reverse`. |
| `vendor/fsb/mcp/src/phone/tool-surface.ts` | 97–101 | `phoneDispatch` returns `TOOL_ABSENT` for every name, including allowlisted names | ℹ️ Info | Safe. It cannot return `success: true`. Advertised tools are the registered handlers, not this function. |
| `vendor/fsb/mcp/src/bridge-auth.ts` | 248–251 | Process-local overlay re-adds a device id missing from a later file read | ℹ️ Info | Does not accept a wrong secret. Same-process revoke is not a Phase 2 must-have. |

No `TBD`, `FIXME`, or `XXX` markers in the phase source. No `android/`. No `spike/` import. No Fly hostname on the QR dial.

### Human Verification Required

None. The phase contract is fake sockets, a loopback throw, and a repo-boundary fixture. Those were executed here. A phone scan and a Fly deploy are later phases and are not verification gaps.

### Disconfirmation

These were checked so a green suite would not hide a hollow path.

- One requirement is only operationally partial: nothing in `index.ts` listens with `LanListener`. The inject path itself is implemented and the LAN test drove it. That is the server half this phase promised.
- One test is narrower than its title: `defects.test.ts` calls `normalizeRefSelector` and `buildGetDomPayload` directly. The live builders in `read-only.ts` and `manual.ts` call those same functions before `sendAndWait`, so the wired path is not a second implementation.
- One error path has code and no dedicated test: `device:auth` rejects a binding whose `expiresAt` is already past (`bridge.ts` 1274). Pairing expiry and replay are tested. A late `device:auth` on an expired 60-day binding is not a separate test. The compare still returns false, so it does not receive forward traffic.

### Gaps Summary

No goal gap. The hub cannot bind off loopback. The SDK pin is 1.29.0 in the manifest, the lockfile, and `node_modules`. `vendor/fsb/.git` does not exist. A wrong secret is closed before it can enter `deviceClients`. The repo-boundary self-test fails an affirmative push fixture, confirmed both by `--self-test` and by an independent fixture run in this process.

---

_Verified: 2026-12-02T03:35:23Z_
_Verifier: the agent (gsd-verifier)_
