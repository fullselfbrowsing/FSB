---
phase: 10-one-server
verified: 2026-12-12T14:50:00Z
status: human_needed
score: 8/8 roadmap success criteria verified (in process, with fake phones, fake extensions and stand-in hubs); 11/11 requirements satisfied
overrides_applied: 0
human_verification:
  - test: "By-hand end-to-end check (D-41). Point a real MCP client at node /absolute/path/to/vendor/fsb/mcp/build/index.js with no flag, keep Chrome connected with the FSB extension, ask the agent to pair a phone, scan the QR shown in chat with an FSB for Android build made from this source, choose Allow pairing, call list_browsers, open_tab with browser android and app://com.android.settings, get_page_snapshot, then list_tabs with browser chrome in the same session."
    expected: "list_browsers shows the chrome entry and an android entry with deviceName, appVersion, foregroundApp, windows, link, bindingExpiresAt and default false. Settings opens on the phone, the snapshot reads, and Chrome's tabs list in the same session. press_key with recents opens the recent apps screen."
    why_human: "Needs a phone, the app built from this source, and a real MCP client. D-42 forbids starting them in this phase, and every server-side step was shown only against scripted fake sockets."
  - test: "This build beside a real stock FSB server under one account. With a stock fsb-mcp-server 0.95.0 holding port 7225 and its extension paired, take shasum -a 256 of ~/.fsb/bridge-auth.json, start this build from an MCP client, pair a phone over Wi-Fi and over the cable, take the checksum again, and call list_browsers and list_tabs with browser android from this build."
    expected: "The checksum is unchanged (or changed exactly once to the same five keys if the file held phone keys from an earlier build). The stock server still reports its extension paired. This build lists the phone and reaches it, over Wi-Fi and over the cable listener on port 7228."
    why_human: "Success criterion 6, second clause, and the last sentence of OS-BASE rest on a stand-in hub (a bare WebSocketServer that sends relay:welcome) and on upstream's byte-equal bridge-auth.ts functions. No real stock server was run, and the cable case beside a stock server has not been run at all."
  - test: "Cable link after CR-02 (D-51 to D-55). With the phone plugged in and paired over the cable, run adb reverse --list; from a terminal app on the phone open ws://127.0.0.1:7225 with no Origin and send {\"type\":\"relay:hello\",\"instanceId\":\"check\"}."
    expected: "adb reverse --list shows tcp:7225 tcp:7228 and no tcp:7225 tcp:7225. The relay:hello socket is closed with 1008, nothing is sent back, and list_browsers is unchanged. The phone stays listed with link usb."
    why_human: "Tests use a cable listener on a system-picked port and a fake adb; what adb and the phone's own network stack do is not shown."
  - test: "Upgrade from an earlier build (WR-102). Leave a phone plugged in with the old tcp:7225 tcp:7225 mapping, start this build, let the phone sign in, then run pair_phone with mode usb or install --phone."
    expected: "One stderr line per process says a phone came in on the hub port through an earlier build's cable mapping, with no secret, code or device id. After pair_phone usb or install --phone, adb reverse --list shows tcp:7225 tcp:7228 only."
    why_human: "Needs adb and a phone carrying a mapping from an earlier build."
  - test: "Run node vendor/fsb/mcp/build/index.js --phone from a real MCP client config and read its stderr."
    expected: "Exactly one line: [FSB MCP] --phone is no longer needed on the server and is ignored. A paired phone appears in list_browsers. The server otherwise behaves as with no flag."
    why_human: "Starting the server binds ports a running FSB install on this computer holds. Covered only by a unit test of phoneFlagNotice and a source-structure test of index.ts."
  - test: "Leave a real paired phone idle for two minutes, then call list_browsers."
    expected: "The phone is still listed; its own 25 s envelope ping keeps the slot past the 90 s heartbeat timeout."
    why_human: "Needs a phone; the JVM and fake-socket tests do not run long enough to show the app's own interval keeping the slot."
  - test: "Call pair_phone from a real chat client."
    expected: "The PNG image block renders and scans; if the client shows no image, the saved path in the JSON block opens a 0600 PNG under ~/.fsb/pairing; the block-character text code lines up in the client's font."
    why_human: "Image and monospace rendering depend on the MCP client."
  - test: "Recent apps screen and blocked apps (IN-64). Open an app the control panel lists as blocked, then another app, then press_key recents, get_page_snapshot and capture_screenshot on the phone."
    expected: "No title or thumbnail of a blocked app appears in the snapshot or screenshot. If one does, the recents screen must be treated as protected."
    why_human: "What the launcher draws on the recents screen is the phone's own; nothing on the JVM stands in for it."
---

# Phase 10: One server Verification Report

**Phase Goal:** One MCP server. The vendored server moves to upstream 0.95.0, a paired phone is a third browser kind (android) beside chrome and safari, the agent picks it with the same browser argument, and an agent can pair a phone from chat by showing the QR as an image. The --phone flag is only for install and pairing.
**Verified:** 2026-12-12T14:50:00Z, at HEAD ccc8ea0
**Status:** human_needed
**Re-verification:** No, initial verification (no earlier 10-VERIFICATION.md)

## Mode note

ROADMAP marks this phase `mode: mvp`, but the goal is outcome-shaped. `gsd-sdk query user-story.validate` returned `valid: false` (must begin with "As a ", must contain ", I want to ", must contain ", so that "). As in the 01 to 08 verifications, the check followed the roadmap's eight success criteria, the eleven OS requirements and the plan must-haves. The user flow below is derived from the goal, not from a validated story: "As a coding-agent user with a browser and a phone, I want to pair the phone from chat and pick it with the same browser argument on one server, so that one agent session drives both."

## User Flow Coverage

| Step | Expected | Evidence in the codebase | Status |
|---|---|---|---|
| 1. Agent is asked to pair | `pair_phone` returns a PNG image block, a JSON block (expiresAt, mode, address, path), and a text QR; works with nothing attached | `src/phone/pair-tool.ts` `issueCode` (lines 356 to 431); registered in `runtime.ts`; `pair-phone.test.ts` "over the cable it returns an image, four facts, and a text code", "the handler returns a code with no browser and no phone attached" | VERIFIED |
| 2. Phone scans and pairs | Code spent once, binding stored in `~/.fsb/phone-auth.json`, socket becomes an `android` slot | `pair-qr.ts` `consumePairingToken`; `bridge.ts` `_acceptDevicePair`, `_attachDevice`; `lan-listener.ts` hands sockets to `attachAuthenticatedDevice`; `pair-phone.test.ts` "a phone that pairs through this server with the code removes the image at once" | VERIFIED (fake phone) |
| 3. Agent lists browsers | Chrome and the phone listed; phone has kind android, default false | `tools/browsers.ts` plus `phone/browser-entry.ts`; `phone-list-browsers.test.ts` "a connected phone is listed with what it says about itself and how to use it" | VERIFIED |
| 4. Agent names the phone | `browser: "android"` or the key routes to the phone; frame carries the server's device stamp, no browser field | `browser-routing.ts` `isBrowserKind`, `matchBrowser` via `pickAmong`; `agent-bridge.ts` `phoneHook`; `bridge.ts` `_preparePhoneSend`; `phone-browser.test.ts` "an unnamed call reaches the extension and browser android reaches the phone" | VERIFIED |
| 5. Later calls stay | Unnamed calls in that session go to the phone | Upstream sticky rule; `phone-browser.test.ts` "later calls in the session stay on the phone" | VERIFIED |
| 6. Browser-only tool | Refused with TOOL_NOT_ON_PHONE and a hint, nothing sent | `phone/adapt.ts` `adaptForPhone`; bridge allowlist `phoneFrameRefusal`; `phone-adapt.test.ts` (all ten), `phone-browser.test.ts` | VERIFIED |
| 7. Same session, the browser | `list_tabs` with `browser: "chrome"` reaches Chrome | `phone-held-tools.test.ts` "a relay of another hub lists its own phone beside the hub's browser, and one session works on both" | VERIFIED |
| Outcome | One server, no phone flag, drives both | `runtime.ts` has no phone option; `index.ts` only prints a notice for `--phone` on stdio | VERIFIED in process; device and client run is human item 1 |

## Goal Achievement

### Observable Truths (roadmap success criteria, the contract)

| # | Truth | Status | Evidence |
|---|---|---|---|
| 1 | vendor/fsb/mcp is upstream 0.95.0 at 1a9abc52, recorded in vendor/fsb/UPSTREAM.md, plus the phone work, and a hub test with a fake extension shows stock browser behaviour unchanged | VERIFIED | `diff -rq` against `.context/one-server/upstream-fsb-1a9abc52/mcp` (excluding node_modules, build): no upstream file missing; only additions are `src/phone/`, `src/relay/`, `src/lan-listener.ts`, `test/`. `ai/`, `scripts/` and `extension/ai/tool-definitions.js` equal the snapshot. `cmp -s` equal: `bridge-auth.ts`, `native-host/bootstrap.ts`, `tools/manual.ts`, `tools/read-only.ts`, `tools/annotations.ts`, `agent-scope.ts`. `package.json` is upstream plus `"private": true` and `qrcode` 1.5.4; installed and locked SDK 1.32.2, ws 8.23.0, zod 3.25.76. `UPSTREAM.md` names the commit and "Do not push this tree". `hub-stock.test.ts` is unchanged since c226be1 (10-01) and its six tests pass. Each changed upstream line was read (see Stock behaviour below): with no phone attached and no phone file every changed branch takes upstream's path. |
| 2 | The running server takes no phone flag; stdio --phone accepted and ignored with one stderr line; install --phone and pair --phone still work | VERIFIED | `runtime.ts` takes no phone option; `grep` finds no `requirePhoneDevice`, `phoneDeviceOnly`, `_soleOpenDevice`, `deviceClients`, `pendingTargets`, `setPhoneWording`, `back-tool` under `src/`. `index.ts` writes `phoneFlagNotice(flags)` to stderr once in `runStdioServer`; `--phone` is read only on `pair` and `install`. `lan-autostart.test.ts` "--phone on the server is one stderr line and nothing else", "the entry point writes the notice to stderr ..."; `install-phone.test.ts` (17 tests, fake adb); `pair-qr.test.ts` runs `src/index.ts pair --phone --usb` and `--host` under the home guard. The CLI itself was not started (human item 5). |
| 3 | An authenticated phone socket is a slot of kind android; list_browsers lists it; browser android or its key routes a session; later calls stay; a phone is never the default | VERIFIED | `bridge.ts` `_attachDevice` registers kind `android` through upstream's `_registerExtensionClient` after `device:auth`, `device:pair`, or `attachAuthenticatedDevice`. `browser-routing.ts` `pickDefaultBrowser` filters android out; `matchBrowser` for a named kind uses `pickAmong`. Spot check run here: `pickDefaultBrowser([phone])` is null, with chrome it is chrome; `resolveBrowser` unnamed with only a phone is `BROWSER_NOT_CONNECTED` naming `android-abcdefgh`; named `android` and sticky current both resolve to the phone. `listedDefault` never names a phone. Tests in `phone-routing.test.ts`, `phone-slot.test.ts`, `phone-browser.test.ts`, `phone-list-browsers.test.ts`. |
| 4 | A browser-only tool on a phone is refused with TOOL_NOT_ON_PHONE and nothing is sent; the extra back tool is gone | VERIFIED | `HIDDEN_PHONE_TOOLS` lists the ten; `adaptForPhone` refuses each with its own hint; `phoneHook` runs right after `routeBrowserCall` in both routed senders and before any `agent:register`; the bridge also refuses any frame type a phone is never sent (`phoneFrameRefusal`). `createRuntime()` here: 72 tools, `pair_phone` present, `back` absent, `go_back` present. `phone-adapt.test.ts` "each of the ten hidden tools ...", "back is not offered, and go_back is"; `phone-browser.test.ts` "a hidden tool on a phone is refused ... and nothing is sent" asserts zero frames to phone and extension. |
| 5 | pair_phone returns a PNG image block, the path of a saved PNG, and a text QR; the code works once, lasts 60 s, and a second code voids the first | VERIFIED | `pair-tool.ts` returns `{type:'image', mimeType:'image/png'}`, JSON `{expiresAt, mode, address, path}`, and the utf8 block QR; image saved 0600 in a 0700 `~/.fsb/pairing`; `retireLiveCode` voids the previous code; `pair-qr.ts` `TOKEN_TTL_MS = 60_000`, `consumePairingToken` removes the token in the same locked write. `pair-phone.test.ts`: PNG signature, mode 0600 and 0700, "the code works once, and its image goes the moment it is used", "the image goes when the code runs out" (61 000 ms timer), "a second call cancels the first code and removes its image", "two calls that arrive together leave one code live". One live code is per process, as `docs/android-distribution.md` line 93 states. |
| 6 | A second server process lists and reaches the phone through the hub, and a phone attached to this process is still reachable when a stock FSB server owns port 7225 | VERIFIED (in process) | Clause 1: `phone-list-browsers.test.ts` "a second server on this computer lists the phone through the hub and reaches it" (second bridge on the hub port joins as relay, calls tools through an MCP client). Clause 2: `shared-file.test.ts` "a held phone outlives the writes a stock server makes to the browser pairing file" (a bare `WebSocketServer` stand-in sends `relay:welcome`, this build relays, its Wi-Fi-listener phone is listed and reached, the hub is sent nothing, and upstream's own `rotateBridgeSessionSecret`, `resetBridgePairing`, `bindAllowedExtensionOrigin` leave the phone file untouched); `phone-held-tools.test.ts` and `phone-relay.test.ts` "a relay with a phone of its own lists it beside the hub's browser ...". Phone state is in `phone-auth.json`; no source on the phone path writes `bridge-auth.json` (`shared-file.test.ts` "no source file on the phone path can write the browser pairing file"). A real stock server was not run: human item 2. |
| 7 | runtime.ts, tools/manual.ts and tools/read-only.ts differ from upstream by a few lines at most | VERIFIED | `diff -u` of `runtime.ts`: four added lines (two imports, `registerPairPhoneTool(server, bridge)`, `registerPhonePrompts(server)`), none changed. `tools/manual.ts` and `tools/read-only.ts`: `cmp -s` equal. |
| 8 | If no phone is available for the by-hand check, the gap is logged in android/DEVICE-GAP.md and the automated checks still pass | VERIFIED | `android/DEVICE-GAP.md` "## Phase 10: one server" logs the D-41 steps, the CR-02 cable check, the WR-102 upgrade check, the IN-64 recents check, and the stock-server check, each with the tests that stand in. Automated checks re-run here all pass (see Behavioral Spot-Checks). |

**Score:** 8/8 roadmap success criteria verified. Each rests on in-process tests with scripted peers; the by-hand runs are the human items above.

### Stock behaviour (OS-BASE third sentence), read line by line

Upstream lines changed outside pure additions, and why each is inert with no phone:

| File | Change | With no phone attached and no phone file |
|---|---|---|
| `browser-routing.ts` | `BROWSER_KINDS` and `isBrowserKind` gain android; `pickDefaultBrowser` filters android first; `resolveBrowser` step 5 refuses when the pick is null | Filter removes nothing; step 5 is reached only with a non-empty roster, where upstream's pick is never null |
| `bridge.ts` (15 upstream lines) | `sendAndWait` gate and slot choice consult `_localPhone`/`_hubListsPhone`; `isConnected` adds an android test; `browserRoster` wraps in `_withLocalPhones`; `topology.extensionConnected` is `_defaultSlot() !== null` in hub mode; `handleProtocols` answers a device Origin; `connected`/`lastDisconnectReason` writes guarded by hub mode; `ws.on('error')` on a refused socket | Phone lookups return null or false; `_withLocalPhones(x)` returns x; a hub's default slot exists exactly when it holds a slot; browsers have no device Origin; browsers attach only in hub mode; the error listener only stops a crash |
| `agent-bridge.ts` | `rosterForCall` replaces `rosterOf`; `lastFocusedBrowser` gets the roster less android | `rosterForCall` returns the roster unchanged unless it is non-null while `hubTakesNoBrowser` is true, which needs a locally held phone; the filter removes nothing |
| `diagnostics.ts` | `waitForExtension` reads `topology.extensionConnected` | Equal to `isConnected` with no phone |
| `client-inventory.ts` | phone keys removed from the push list | Nothing removed |
| `tools/browsers.ts` | phone entries, `otherDevices`, `listedDefault`, two sentences in the description | No android entry, no stored binding, `listedDefault` returns the route's browser |
| `tools/screenshots.ts` | phone shape read only when `routedBrowser` is a phone key | Browser path uses upstream's expressions |
| `tools/vault.ts` | optional `ref`, `username_ref` | `phoneHook` strips them for a browser; `phone-adapt.test.ts` "a vault fill routed to a browser loses the phone-only arguments and nothing else" |
| `index.ts` | migration call and start refusal first in `main()`; phone flag reader; phone listeners in stdio and serve | Migration reads `bridge-auth.json` and writes nothing when it has no phone key; refusal only with phone keys left; listeners open nothing with no binding or code (`lan-autostart.test.ts` "a machine with no phone opens nothing and makes no identity file") |

Additions a browser-only user sees, by design (recorded in the OS-BASE note): `pair_phone` and the phone prompt in the lists, the two optional vault arguments, the description sentences, a one-second stat poll of `phone-auth.json` in server modes, and one read of `bridge-auth.json` at each command start.

### Departures from plan must-haves at HEAD, judged against the decision record

| Plan must-have (as written) | At HEAD | Record | Judgment |
|---|---|---|---|
| 10-05 D-31: usb runs `adb reverse tcp:7225 tcp:7225` | `adb reverse tcp:7225 tcp:7228` to a loopback cable listener that takes only `device:pair`/`device:auth` (`lan-address.ts` `CABLE_REVERSE`, `lan-listener.ts` `CABLE_LOOPBACK_ONLY`) | D-51 to D-55 in 10-CONTEXT.md (CR-02) | Accepted by decision. No `tcp:7225 tcp:7225` remains in `src/` except the notice text. |
| 10-05 D-34 / 10-03 D-14: watch and binding re-check on `bridge-auth.json` | On `phone-auth.json` | D-46 to D-49 (10-07) | Accepted by decision. |
| 10-01 D-02, D-06: `relay/`, `lan-listener.ts`, `errors.ts`, `bridge.ts` at their 10-01 state | Changed by 10-02, 10-03, 10-07 and the review | Later plans' own files_modified | End-of-10-01 states, superseded as planned. |
| 10-04 D-22: `agent-bridge.ts` differs by the two hook calls and the import only; 10-VALIDATION gate "agent-bridge.ts at most 16" | +54 / -2: `namesPhone`, `rosterForCall` (WR-01) and the `lastFocusedBrowser` filter (WR-07) | 10-REVIEW-FIX.md WR-01 ("One upstream line in agent-bridge.ts changed") and line 294 | WARNING. Recorded in the fix report only, not as a CONTEXT decision. Stock behaviour is unchanged (table above), and OS-DIFF and criterion 7 do not cover this file. Owner decision requested (human item 9). |
| 10-VALIDATION gate: upstream lines changed in `bridge.ts` at most 14 | 15 (the `topology` expression, WR-05) | 10-REVIEW-FIX.md line 294 | WARNING, same as above. |
| 10-06 D-38 and OS-PHONE: the pairing screen names `fsb-mcp-server pair --phone` | `PairScanActivity.kt` shows "Ask your agent to pair a phone." then `node vendor/fsb/mcp/build/index.js pair --phone` | 10-REVIEW.md IN-58: the stock `fsb-mcp-server` on PATH ignores `--phone` and prints the browser code | WARNING. Intent met, and the change avoids a real defect; requirement text and D-38 not updated. Owner decision requested. |
| 10-06 D-38: only four Android main files change | `bridge/BridgeClient.kt` also changed (+8) | 10-REVIEW-FIX.md CR-52 | Accepted: a critical review fix, diagnostics answered before the screen guard. |
| 10-05: `pair_phone` openWorldHint false | true | 10-REVIEW-FIX.md IN-56 | Accepted: the tool opens a network listener and runs adb. |
| 10-05 D-30: one clause about phones in the `list_browsers` description | Two sentences | 10-REVIEW-FIX.md WR-59 | Accepted: wording. |
| 10-07: every test name at 8e41ee0 still present verbatim | Five renamed: install "reverses tcp:7225 ..." (7c3907d, CR-02), `phoneLanFor` "makes one ..." (0909c27, CR-51), "a token is spent only on a transport ..." (1d3e1f8, WR-54), two relay in-flight tests (a3f0b53, WR-02) | Each rename comes with the behaviour change its fix made | Accepted: the names describe behaviour the review changed on purpose. |

### Required Artifacts

| Artifact | Expected | Status | Details |
|---|---|---|---|
| `vendor/fsb/mcp/package.json` | 0.95.0, upstream pins, qrcode, private | VERIFIED | Diff vs snapshot is the two added lines |
| `vendor/fsb/UPSTREAM.md` | commit and no-push rule | VERIFIED | Names 1a9abc52 and 0.95.0, previous pin, "Do not push" |
| `vendor/fsb/mcp/test/hub-stock.test.ts` | fake-extension hub test | VERIFIED | Six tests, unchanged since c226be1, pass |
| `vendor/fsb/mcp/src/browser-routing.ts` | android kind, never default | VERIFIED | Read above; spot check run |
| `vendor/fsb/mcp/src/bridge.ts` | android slots in upstream's slot map, stamp, cap, binding check | VERIFIED | `_attachDevice`, `_handlePhoneMessage`, `_preparePhoneSend`, `_localPhone`, `_withLocalPhones` substantive and called |
| `vendor/fsb/mcp/src/phone/adapt.ts` | `adaptForPhone`, `phoneHook`, `phoneWirePayload`, TOOL_NOT_ON_PHONE | VERIFIED | Imported by `agent-bridge.ts`, `bridge.ts`, `client-inventory.ts`, `tools/screenshots.ts`, `browser-entry.ts` |
| `vendor/fsb/mcp/src/phone/browser-entry.ts` | phone entry and `otherDevices` | VERIFIED | Imported and used by `tools/browsers.ts` |
| `vendor/fsb/mcp/src/phone/pair-tool.ts` | `registerPairPhoneTool`, `pairPhone` | VERIFIED | Registered in `runtime.ts` |
| `vendor/fsb/mcp/src/phone/lan-start.ts` | listener start with no flag, notice | VERIFIED | `startPhoneListeners` called from stdio and serve/http |
| `vendor/fsb/mcp/src/phone/phone-auth.ts` | phone state file, migration | VERIFIED | Used by `bridge.ts`, `pair-qr.ts`, `lan-listener.ts`, `lan-start.ts`, `ownership-cap.ts`, `index.ts` |
| `vendor/fsb/mcp/src/errors.ts` | TOOL_NOT_ON_PHONE | VERIFIED | Lines 131 and 415 |
| `android/.../Diagnostics.kt` | six-key answer | VERIFIED | `kind`, `model`, `appVersion`, `foregroundPackage`, `foregroundLabel` (injection-checked), `windowCount`; wired from `PhoneAccessibilityService.diagnostics` |
| `android/.../act/PlatformGestureSink.kt` | recents | VERIFIED | `"recents", "keycode_app_switch" -> recents()` with `GLOBAL_ACTION_RECENTS` and the protected-surface check |
| `android/.../shell/PairScanActivity.kt` | asks the agent, names pair --phone | VERIFIED with departure | See Departures |
| `docs/android-distribution.md` | no server flag, pairing from chat, phone file, known limits | VERIFIED | Cable on 7228, upgrade paragraph, per-process code, limits |
| `android/DEVICE-GAP.md` | Phase 10 entry | VERIFIED | Section present with stand-in tests named |

### Key Link Verification

| From | To | Via | Status |
|---|---|---|---|
| `agent-bridge.ts` | `phone/adapt.ts` | `phoneHook` after `routeBrowserCall` in `sendBrowserMessage` and `sendAgentScopedBridgeMessage` | WIRED |
| `runtime.ts` | `phone/pair-tool.ts`, `phone/phone-prompts.ts` | `registerPairPhoneTool`, `registerPhonePrompts` | WIRED |
| `index.ts` | `phone/lan-start.ts` | `startPhoneListeners(runtime.bridge, readPhoneFlags('stdio', flags))` and the serve/http equivalent | WIRED |
| `index.ts` | `phone/phone-auth.ts` | `migratePhoneStateAtStart()` first in `main()` | WIRED |
| `tools/browsers.ts` | `phone/browser-entry.ts` | `phoneBrowserEntry`, `otherPhoneDevices`, `listedDefault` | WIRED |
| `bridge.ts` | `phone/phone-auth.ts` | `findDevice`, `lookupDevice`, `updatePhoneAuthState` | WIRED |
| `bridge.ts` | `phone/pair-qr.ts` | `consumePairingToken({ transport: 'hub' })` | WIRED |
| `bridge.ts` | `phone/device-session.ts`, `phone/ownership-cap.ts` | `parseDeviceOrigin`, `compareSecret`, `stampDevice`, `claimAgent`, `releaseAgent` | WIRED |
| `lan-listener.ts` | `bridge.ts` | `attachAuthenticatedDevice` (Wi-Fi `link: 'wifi'`, cable `link: 'usb'`) | WIRED |
| `pair-tool.ts` | `pair-qr.ts`, `install-phone.ts` | `issuePairingToken`, `voidPairingToken`, `onPairingTokenConsumed`, `defaultAdb` with `CABLE_REVERSE` | WIRED |
| `phone/browser-entry.ts` | `Diagnostics.kt` | `mcp:get-diagnostics` reply fields | WIRED (shown with a fake phone and on the JVM) |
| `deploy/fsb-server/src/front-door.ts` | `relay/long-action.ts` | `registerRemoteLongAction` over `PHONE_ALLOWLIST` | WIRED; harness 34/34 |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|---|---|---|---|---|
| `list_browsers` phone entry | deviceName, appVersion, foregroundApp, windows | `bridge.sendAndWait({type:'mcp:get-diagnostics', browser})` answered by the phone; each field checked and copied | Yes (fake phone in tests; `Diagnostics.payload` on the app) | FLOWING |
| `list_browsers` binding and `otherDevices` | bindingExpiresAt, reason | `readPhonePairings()` of `~/.fsb/phone-auth.json` | Yes | FLOWING |
| `pair_phone` image and text | QR of the code | `issuePairingToken` then `QRCode.toBuffer` and `toString` of the same payload | Yes; test compares bytes | FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|---|---|---|---|
| Build | `npm run build --prefix vendor/fsb/mcp` | exit 0; tsc, both native-host boundary checks PASS, skill staged; no tracked file changed | PASS |
| Vendored suite | `node --import tsx --test --test-reporter=tap vendor/fsb/mcp/test/*.test.ts` (Node v25.9.0) | tests 431, suites 43, pass 431, fail 0, cancelled 0, skipped 0, todo 0 | PASS |
| Relay harness | `node --import tsx --test --test-reporter=tap deploy/fsb-server/test/*.test.ts` | tests 34, pass 34, fail 0, skipped 0 | PASS |
| Repository boundary | `node scripts/check-repo-boundary.mjs` and `--self-test` | exit 0, exit 0 | PASS |
| Forbidden scan | `node android/check-forbidden.mjs` | "forbidden scan clean (9 needles)", exit 0 | PASS |
| Registered tools and routing | `createRuntime()` and `resolveBrowser` under the test home guard | 72 tools, pair_phone yes, back no; phone never default; phone-only unnamed refused; named and sticky reach the phone | PASS |
| Upstream byte equality | `cmp -s` of six files against the snapshot | all equal | PASS |
| Gradle unit tests and lint | not run here (forbidden); orchestrator ran `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintVitalRelease --rerun-tasks --offline` at HEAD | Result files on disk dated after HEAD: 23 files, 120 tests, 0 failures, 0 errors, 1 skipped (LanInteropTest) | PASS (corroborated) |
| Kotlin client against the real Wi-Fi listener | `scripts/check-lan-interop.mjs` not run here | Orchestrator: exit 0 at a49dcf4; no Android or listener code changed since apart from docs and 8cae9fc..cca1983 | SKIP (orchestrator evidence) |

Three test files do not load `bridge-test-home.ts` (`defects`, `phone-surface`, `screenshot-jpeg`). They were read before running: none connects a bridge, opens a port, or reads the home directory.

### Probe Execution

No `scripts/*/tests/probe-*.sh` exists and no plan declares a probe. Step 7c: not applicable.

### Requirements Coverage

| Requirement | Source plans | Description (short) | Status | Evidence |
|---|---|---|---|---|
| OS-BASE | 10-01, 10-06, 10-07 | 0.95.0 at 1a9abc52, pins, stock behaviour unchanged | SATISFIED | Criterion 1; Stock behaviour table; real stock server is human item 2 |
| OS-NOFLAG | 10-05 | no server flag; install and pair --phone stay; stdio --phone one stderr line | SATISFIED | Criterion 2 |
| OS-SLOT | 10-02, 10-03, 10-04 | android slot, key android-8, routing, sticky, never default, phone-only refusal names the phone | SATISFIED | Criterion 3; key shape in `phone-routing.test.ts` "a phone key is android- and the first 8 compacted characters of its device id" |
| OS-LIST | 10-05 | entry fields, usage, otherDevices with reason | SATISFIED | `browser-entry.ts`; detail limit 2 500 ms |
| OS-REFUSE | 10-04 | ten tools refused with hint, nothing sent; back gone | SATISFIED | Criterion 4 |
| OS-ADAPT | 10-04 | upstream argument names on a phone; conversion in the adapter; tool-definitions.cjs not edited | SATISFIED | `phone-adapt.test.ts` per-tool cases; `vendor/fsb/mcp/ai` equals the snapshot |
| OS-PAIR | 10-05 | PNG block, JSON, text QR, once, 60 s, one live code, 0600, removed, no secret | SATISFIED | Criterion 5; "nothing a paired phone holds is in the result" |
| OS-LAN-START | 10-05 | listener with no flag on a binding or Wi-Fi code; --no-lan off; no phone opens nothing | SATISFIED | `lan-autostart.test.ts` 20 cases incl. every server mode |
| OS-RELAY | 10-03, 10-07 | second process through the hub; held phone reachable beside a stock hub | SATISFIED (in process) | Criterion 6; human item 2 |
| OS-DIFF | 10-01 to 10-06 | runtime, manual, read-only a few lines at most | SATISFIED | Criterion 7 |
| OS-PHONE | 10-06 | diagnostics answer, recents, pairing copy | SATISFIED with wording departure | Kotlin code read; Gradle 120/0 failures; screen names the vendored command, not `fsb-mcp-server` (Departures) |

All eleven IDs appear in plan frontmatter, and REQUIREMENTS.md maps exactly these eleven to Phase 10. No orphaned requirement.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|---|---|---|---|---|
| (110 phase-modified files) | - | TBD, FIXME, XXX, TODO, HACK, placeholder | none found | - |
| Phase files and commit messages since 9ede202 | - | emoji, Co-Authored-By, non-ASCII in messages | none found | - |
| `.planning/REQUIREMENTS.md` | 84 | OS-RELAY note says "A phone on the cable cannot attach while a stock server owns port 7225" and cites a 321-test suite | WARNING | Stale since D-51: the cable now ends at this build's listener on 7228. `docs/android-distribution.md` line 147 and `android/DEVICE-GAP.md` line 90 are correct |
| `.planning/ROADMAP.md` | 357 | "Status after 10-07" repeats the same cable sentence and 321 tests | INFO | Historical paragraph; a status after the review would help |
| `.planning/phases/10-one-server/deferred-items.md` | items 2 to 5 | Not marked resolved, though WR-05, WR-03, WR-59 and WR-60 fixed them | INFO | Record drift |
| `vendor/fsb/mcp/src/screenshot-store.ts` | 100-133 | Accepts JPEG bytes and names the file `.jpg` (a pre-phase edit carried by the three-way merge) | INFO | A browser answer whose bytes are JPEG is stored where upstream would refuse it; no phase-10 regression |

Left by the review with a reason, not gaps: IN-05 and IN-59 (a phone's whole device id is in the roster's `installInstanceId`, so `status --json`, `doctor --json` and `/health` print it; no tool result carries it), IN-07, IN-62, IN-64 (human item 8), part of WR-58 (bindings that never connected are not pruned), IN-04 in part (16 MiB first-frame limit).

### Human Verification Required

1. **End-to-end with a phone and Chrome (D-41).** Real client, no flag, pair from chat, list both, open Settings, read a snapshot, list Chrome tabs in the same session, press_key recents. Expected: as in the frontmatter. Why: needs a phone, the app from this source, and a client.
2. **Beside a real stock FSB server.** Checksum of `~/.fsb/bridge-auth.json` before and after pairing over Wi-Fi and over the cable; stock extension still paired; this build lists and reaches the phone. Why: only a stand-in hub and upstream's own file functions were used.
3. **Cable link (CR-02).** `adb reverse --list` shows `tcp:7225 tcp:7228`; a `relay:hello` from the phone is closed with 1008. Why: adb and the phone's network stack.
4. **Upgrade from an earlier build (WR-102).** Old mapping gives one stderr line; `pair_phone` usb replaces it. Why: adb and a phone with the old mapping.
5. **`--phone` on the real CLI.** One stderr line. Why: starting the server binds ports a running install holds.
6. **Idle phone past 90 s.** Still listed. Why: needs the app's own ping over time.
7. **Pairing image in a chat client.** Renders and scans; path fallback; block text aligns. Why: client-dependent.
8. **Recents and blocked apps (IN-64).** No blocked app title or thumbnail. Why: the launcher's own drawing.
9. **Owner decision on the recorded departures.** Accept with overrides or update D-22, OS-PHONE/D-38 and the OS-RELAY note. Why: owner's call; none weakens a success criterion.

If the owner accepts the departures, these entries can be added to this file's frontmatter:

```yaml
overrides:
  - must_have: "D-22: agent-bridge.ts differs from upstream by one hook call in sendBrowserMessage and one in sendAgentScopedBridgeMessage, plus the import"
    reason: "WR-01 and WR-07 review fixes add rosterForCall and a phone filter on lastFocusedBrowser; both are inert with no phone held, and criterion 7 does not cover this file"
    accepted_by: "{owner}"
    accepted_at: "{ISO timestamp}"
  - must_have: "The pairing screen names fsb-mcp-server pair --phone and asking the agent to pair"
    reason: "IN-58: the stock fsb-mcp-server on PATH ignores --phone; the screen leads with asking the agent and shows the vendored command as the docs write it"
    accepted_by: "{owner}"
    accepted_at: "{ISO timestamp}"
```

### Gaps Summary

No goal-blocking gap. All eight roadmap success criteria and all eleven OS requirements hold in the code at HEAD ccc8ea0, shown by 431 vendored tests, 34 relay harness tests, 120 Gradle tests, the build, the boundary and forbidden checks, the upstream byte comparisons, and a line-by-line read of every upstream line this build changed. The review fixes moved several plan-level details (the cable tunnel to port 7228, the agent-bridge diff, the pairing screen command, five test names). The cable change is backed by decisions D-51 to D-55. The others are recorded only in 10-REVIEW-FIX.md and need the owner's acceptance or a record update. What no automated check here can show is any run on a phone, from a real MCP client, or beside a real stock FSB server. Those are the human items above, already logged in `android/DEVICE-GAP.md`.


### Resolution of the departures (orchestrator, after verification)

Human item 9 asked for a decision on three departures. Under the run's standing instruction (take the recommended decision and keep going, stop only for what breaks a rule or contradicts the approved plan) they were settled as follows, and item 9 is taken out of the human list. The owner can still reverse any of them.

1. **`agent-bridge.ts` (D-22) and the `bridge.ts` line count.** Recorded as D-56 in 10-CONTEXT.md. `rosterForCall` and its helper moved, unchanged, to `src/phone/call-roster.ts` (commit `a403c34`), so `agent-bridge.ts` is now upstream plus 24 added and 2 changed lines: the import, the two hook calls, and the two one-line fixes for WR-01 and WR-07. `bridge.ts` keeps 15 changed upstream lines (WR-05). The validation gate row in 10-VALIDATION.md notes both.
2. **The pairing screen copy (D-38, OS-PHONE).** The approved plan names the copy itself ("`PairScanActivity` copy reads `fsb-mcp-server pair --phone`, or ask your agent to pair"), so IN-58's change contradicted the approved plan and was reverted (commit `1c303e4`), recorded as D-57. The screen and `PairCopyTest` are back to the plan's copy, and `docs/android-distribution.md` says to run the command from this repository as `node vendor/fsb/mcp/build/index.js pair --phone` until the phone work is in the published package. Android unit tests after the revert: 120, 0 failures, 1 skipped by design; lint passes.
3. **The OS-RELAY note and the roadmap status.** Rewritten: since D-51 a cable phone attaches through this build's cable listener whatever owns port 7225, with the cable-listener tests that show it; the suite count is 431. `deferred-items.md` items 2 to 5 are marked resolved with their review commits.

After these changes the vendored suite is 431 tests, 431 pass, and the build and boundary check pass.

---

_Verified: 2026-12-12T14:50:00Z_
_Verifier: Claude (gsd-verifier)_
