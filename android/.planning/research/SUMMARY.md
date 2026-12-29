# Project Research Summary

**Project:** FSB for Android
**Domain:** Sideloaded Android AccessibilityService phone twin of Full Self Browsing, plus a vendored Node MCP server and a terminated relay on the existing Fly app `fsb-server`
**Researched:** 2026-12-01
**Confidence:** HIGH

## Executive Summary

FSB for Android is not a new agent protocol, not a Chrome-extension port, and not a generic accessibility clicker. It is the phone twin of Full Self Browsing: a coding agent that already speaks FSB's MCP contract drives the user's own Android phone the way it drives a browser tab. The phone replaces only the last hop, "extension to page." Experts who have made tree-first phone agents work (Mobilerun, Minitap, and the locked architecture) project `AccessibilityService.getWindows()` into the existing markdown snapshot grammar, act through accessibility actions with `dispatchGesture` only as a fallback, and take screenshots only when the tree is missing or stale. Play will not carry the autonomous agent. Distribution is a signed GitHub Release APK plus `install --phone` over ADB. iOS is out.

Build the whole architecture in one milestone as seven roadmap phases. Those seven phases split owner slices 0–4. They do not drop the remote phone, parity, or distribution. Vendor `fsb-mcp-server` 0.11.5 (`main` @ `39dc1941`) into this repo at `vendor/fsb/` and leave it on `@modelcontextprotocol/sdk@1.29.0`. Draw every user-visible surface from PR #173 (`while-we-were-here` @ `ca78f6fb`) in the phase that builds it. Mount the remote path on the existing Fly app `fsb-server` as a terminated relay: new paths only, v2 MCP packages as an HTTP front door, no new Fly app, no persistence of trees or screenshots. The hub stays loopback-only. The nearby phone reaches it through `adb reverse`.

The milestone fails if the nearby-phone release ships without on-device rails. In the seven-phase numbering below, that release is Roadmap Phase 3, not a later parity phase. A confirmation the model can approve, a password value in the first snapshot, a ref miss that taps the nearest node, `isAccessibilityTool`, a non-loopback hub, or a relay that stores screens are phase-exit failures, not follow-ups. Device gaps (Pixel, Samsung, a logged-in third-party app, a Fly credential) are logged and the milestone continues. This run does not `fly deploy` and does not open a pull request against `github.com/fullselfbrowsing/FSB`.

## Key Findings

### Recommended Stack

Three runtimes. Do not collapse them into one framework. The phone is a Kotlin accessibility service. The nearby path is a vendored copy of `fsb-mcp-server`. The remote path is that same server's tool runtime, mounted into the existing `fsb-server` process behind a v2 HTTP front door. The phone never speaks MCP. It speaks `{id, type, payload}` over OkHttp.

**Core technologies:**

- Kotlin 2.2.10, AGP 9.5.3, Gradle 9.6.0, JDK 17, compileSdk/targetSdk 36, minSdk 30 — the accessibility service, `takeScreenshot`, and a reproducible build. Do not use the Android 17 preview platform (API 37) or AGP 9.6 alphas.
- Jetpack Compose BOM 2026.11.01, Compose plugin 2.2.10 — consent, pairing, settings, and confirmation screens only. Overlay badge is a `TYPE_ACCESSIBILITY_OVERLAY` `View`, not Compose-in-a-window. `dynamicColor = false`. Colors come from `FsbTokens`, not Material You.
- OkHttp 5.5.1 — the phone's one outbound WebSocket. Not Ktor, not a Kotlin MCP SDK.
- CameraX 1.7.0 + bundled ML Kit barcode-scanning 17.3.0 — the phone scans a terminal QR. Not the Play Services ML Kit variant (fails on emulators and GMS-less sideloads). Not ZXing.
- Vendored `fsb-mcp-server` 0.11.5 at `39dc1941b3bfc28ce796c2fc23470765ae4c55e8`, Node 24.23.0, `@modelcontextprotocol/sdk@1.29.0` exact, `ws@8.19.0` exact, `zod@3.25.76` exact, TypeScript ^5.9.3, `qrcode@1.5.4` — the server we change. Do not bump the SDK. Do not run `npx @modelcontextprotocol/codemod v1-to-v2`.
- Existing Fly app `fsb-server` (Express ^4.21, port 3847, `min_machines_running = 1`) — the relay host. Change the server image stage from `node:20-alpine` to `node:24-alpine`. Do not upgrade Express to 5. Do not create a new Fly app.
- Relay front door only, installed on the existing server package, not in the stdio clone: `@modelcontextprotocol/server@2.4.0`, `@modelcontextprotocol/node@2.1.2`, `@modelcontextprotocol/express@2.0.2`, `oidc-provider@9.16.0`. Adapter versions are not 2.4.0. Pin each one. Call tool handlers with plain JSON. Zod 3 objects must not flow into Zod 4 code.
- AndroidX biometric 1.1.0 and platform `AndroidKeyStore` AES/GCM — vault phase only. Not `androidx.security:security-crypto`. Not a PIN/PBKDF2 port. Not 1Password or KeePass.
- Tests beside the code: JUnit 4.13.2 on Android, `node --test` in the clone. No Jest, no Vitest, no TDD gate.
- Signing: `apksigner` from build-tools 36.0.0, v2+v3. Keystore stays out of git. `adb` on `PATH`, not a vendored private adb, not `adbkit`.

`applicationId`: `com.fullselfbrowsing.phone`. One app module. No dynamic feature modules. Foreground service type is `connectedDevice`, hosting the socket inside the accessibility-service process. If a device build rejects that for an outbound socket, switch to `specialUse` and set `android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE` in the same change. Never `dataSync`. Never `android:process`.

**Where the clone lives.** Use `vendor/fsb/`, not a bare `mcp/` at the repo root. The clone's `package.json` reaches `../scripts/verify-*.mjs` and copies `../extension/ai/tool-definitions.js`. Preserve those two siblings inside `vendor/fsb/`. Do not delete the verify scripts. Do not vendor `extension/content`, the showcase app, or a submodule. After the copy: delete the clone's `.git`, set `"private": true`, keep the package name `fsb-mcp-server` so the owner's later migration is a directory diff, strip npm-publish workflows, and write `vendor/fsb/UPSTREAM.md` with the SHA and the sentence "Do not push this tree to fullselfbrowsing/FSB." Leave no remote pointing at that repo.

**Design tokens.** Snapshot PR #173, branch `while-we-were-here`, head `ca78f6fba74782114304987cebe52c1cae3b08fd`, into `design/fsb/`: `DESIGN.md`, `design-system/tokens/` (product-surface, overlay, typography, spacing, effects, fonts), and decisions 0002, 0003, 0008, 0011, 0012, 0014, 0015, 0018. Do not snapshot the whole PR (597 files, an unpublished MCP bump, a vault rewrite, a dashboard sunset). Translate CSS into one Kotlin object, `FsbTokens`, and test that the hex values still match. Do not load CSS at runtime.

| Surface | Palette | Accent |
|---------|---------|--------|
| Consent, pairing, settings, confirmation, later vault | Product. Light `#fffdfb` / `#1f1a17`. Dark `#050505` / `#f6efe9`. | `#ff6b35` |
| Overlay badge and agent-acting state | Overlay. Dark pill, max width 248 px. | `#ff8c00`, never `#ff6b35`. Acting `#ff6600`, done `#34d399`, guarded `#f5a524`. |

Status hues on product surfaces: success `#10b981`, warning `#d97706`, danger `#dc2626`, info `#0891b2`. Radii 8/12/18/24, pill 999. Motion 150/250/400 ms. No bounce. System sans for body. `Typeface.MONOSPACE` for technical text. Poppins 100 and 900 for the wordmark only. No Space Mono, no Google Fonts at runtime, no Font Awesome, no emoji, sentence case, flat cards at rest.

**Do not use:**

- A fork, submodule, subtree-with-upstream, `npm link` into a checkout of `fullselfbrowsing/FSB`, or any PR against that repo.
- The `while-we-were-here` branch as the server base. Tokens only. Server base is `main` @ `39dc1941`.
- `@modelcontextprotocol/sdk@1.32.2` as a drive-by bump. `@modelcontextprotocol/server-legacy`. A Kotlin MCP SDK. MCP WebSocket transport on the phone.
- WebRTC, mediasoup, LiveKit, a new Fly app, Bun, Deno, Hono/Fastify as a replatform of `fsb-server`.
- `isAccessibilityTool`, `QUERY_ALL_PACKAGES`, `READ_SMS`, `RECEIVE_SMS`, `BIND_NOTIFICATION_LISTENER_SERVICE`, `BIND_DEVICE_ADMIN`, `FLAG_REQUEST_FILTER_KEY_EVENTS`.
- Material3 dynamic color, the site palette, `#ff6b35` on the overlay, the shipped extension's older UI where it conflicts with PR #173.
- Appium, UI Automator, scrcpy, STF, Shizuku, `adbkit`, Playwright Android, or the mirror page as the product.
- Room, SQLDelight, or SQLCipher before the parity phase shows a schema that needs them. Platform `SQLiteDatabase` until then.
- FCM as a nearby-phone dependency. It is a remote-phase wake hint only.
- Node 20 (EOL), Node 26 (do not jump the live site), Jest, Vitest, `jarsigner`, Play App Signing.

### Expected Features

Requirements IDs below are the slugs in `FEATURES.md` (`TS-*`, `RD-*`, `AF-*`, `TOOL-*`). Mint `REQ-` + slug. Do not re-bucket. "Differentiator" does not mean optional, polish, or later. There is no v1.x cut and no v2 backlog inside this milestone.

**Must have (table stakes) — without these the phone twin is not FSB:**

- Existing envelope and tool names (`TS-ENVELOPE`, `TS-TOOL-SURFACE`, `TS-QUEUE-OWNERSHIP`, `TS-PING`). Same `{id, type, payload}`. FIFO queue, read-only bypass, ownership cap 8. 25 s ping, reconnect backoff 2 s to 30 s. Hide the ten tools with no phone meaning. Do not advertise Phase 4–6 tools until those phases land. A call that still arrives must not return a fake success.
- Exact markdown snapshot grammar (`TS-GRAMMAR`, `TS-DISPATCH-FIELDS`). Header is app identity, not a URL. Region order kept, plus one `## Keyboard` line. Budgets stay 12,000 characters default (32,000 max) and 80 elements default (250 max). `url` is `app://<package>/<activity>`. `tabId` is a window handle.
- Hash-stable `eN` refs and `refStale` (`TS-REFS`). Primary hash: window id, resource id, class, normalized text or content description. Ancestor path and bounds are tie-breakers only. `uniqueId` wins when present. First-seen numbers persist for the session. `refresh()` before acting. A miss does not tap the nearest node. Do not store `AccessibilityNodeInfo` in the ref table.
- Structural verification and mechanical stuck detection (`TS-VERIFY`, `TS-STUCK`). `hadEffect` plus `change_report` from a pre/post tree diff. Settled means a bounded idle wait on `TYPE_WINDOW_CONTENT_CHANGED` (start at 500 ms max, 100 ms quiet), not a fixed sleep. Identical snapshot hash three times stops; force stop at five. No reflective retry.
- Password masking from the first projector commit, and the four browser defects not copied (`TS-PASSWORD-MASK`, `TS-DEFECTS`). `selector: "e5"` resolves or is normalized to `ref` before send. One honest `get_dom_snapshot` element cap. No persistent "already snapshotted" mark.
- Mandatory mechanical screenshot fallback (`TS-SCREENSHOT`). Fire only on zero interactive nodes, target text expected but absent, unchanged tree after an action that should have changed the screen, or an explicit `capture_screenshot`. JPEG, about 720 px wide, on demand. Not attached to every snapshot. Back off on `ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT` and retry once. Do not hardcode 333 ms (API 30 may be 1000 ms). A near-black or secure-window result is a typed error. No-go packages are not screenshotted. Desktop store stays `~/.fsb/screenshots`, mode 0600, 7 days. The relay does not store the file.
- Multi-device hub seam and nearby topology (`TS-BRIDGE`, `TS-NEARBY`, `TS-QR`, `TS-LAN`). `fsb-device://<deviceId>`. Bound-identity list in `~/.fsb/bridge-auth.json`, Chrome slot kept. `deviceClients` map. Server-stamped `device`. Authenticate before any forward `mcp:*`. Hub bind stays loopback-only. `adb reverse tcp:7225 tcp:7225` is the default nearby path. A separate authenticated LAN listener injects sockets; it is not a second bind and not topology B. QR in the terminal and on any surface that already exists. QR about 60 seconds, single-use. Binding 60 days or until revoke, wipe, or cache clear. Do not log the secret. Do not conflate this QR with ADB's wireless-debugging QR.
- Kotlin AccessibilityService (`TS-SERVICE`, `TS-NOT-TOOL`, `TS-VISIBILITY`). Flags: `canRetrieveWindowContent`, `canPerformGestures`, `canTakeScreenshot`, `FLAG_RETRIEVE_INTERACTIVE_WINDOWS`, `FLAG_REPORT_VIEW_IDS`, and `FLAG_INPUT_METHOD_EDITOR` only on API 33+. Never `isAccessibilityTool`. `queryIntentActivities(MAIN/LAUNCHER)` plus `<queries>`. Never `QUERY_ALL_PACKAGES`. Project `getWindows()`, not the active root alone. Exclude own package and `TYPE_ACCESSIBILITY_OVERLAY` on every snapshot. Summarize the IME to one line. `type_text` tries `ACTION_SET_TEXT`, then the service `InputConnection` on API 33+; on API 30–32 a failure is a typed error, not a per-key tap and not a fake success.
- Recorder write path (`TS-RECORDER`, `TS-NORETAIN`). `complete_task` / `partial_task` / `fail_task` close sessions in the nearby release. Message bodies from messaging apps are not retained. Read and replay tools wait for Roadmap Phase 6 and are not dropped.
- Safety rails, on the device, in the nearby-phone release (`TS-NOGO`, `TS-SELF-DISABLE`, `TS-PAUSE`, `TS-GATES`, `TS-OTP`, `TS-INDICATOR`, `TS-KILL`, `TS-CONSENT`, `TS-DATAMARK`). Default no-go: banking, payments, authenticators, SMS, email, password managers, health, children's apps, plus Settings grant pages, the permission controller, and the package installer. Self-disable when Advanced Protection is on (API 36+ `AdvancedProtectionManager`, fail closed, no-op only when the class is absent), the device is locked, a no-go package is foreground, pairing is lost, or the classifier hook flags the screen. Pause on `TYPE_TOUCH_INTERACTION_START` and do not auto-resume. Confirmation gates for sends, purchases, deletions, account and security changes, installs, and permission grants are on-phone prompts a hijacked model cannot approve. While a gate is open, every action is refused, including `click_at`, `press_enter`, `navigate`, global actions, and IME commits. The human enters OTPs. No SMS permission, no notification listener, no clipboard tool. Persistent foreground notification, overlay badge while bound, distinct agent-acting state, kill switch without the screen (volume chord and notification action). Tree text is datamarked untrusted content. A refusal is a typed error plus an on-phone explanation, never an empty snapshot.
- Repo boundary (`TS-REPO`). All code stays in this repository. No commit, push, or PR against `github.com/fullselfbrowsing/FSB`.

Phase 1 tool surface (implemented in Roadmap Phase 3, filtered in Roadmap Phase 2): 26 direct tools (`TOOL-D01`–`D21`, `D23`–`D25`, `D33`–`D34`) and 15 adaptations (`TOOL-A01`–`A15`), including `drag_variable_speed`, `drag_drop`, `press_key`, `select_option`, and `right_click`. `close_tab` is `GLOBAL_ACTION_HOME` and must not claim a force-stop. `start_visual_session` and `end_visual_session` stay the `TOOL_REMOVED` stubs they are today.

**Required differentiators (still this milestone — not competitive extras):**

- Mirror-page measurement spike (`RD-SPIKE`). Throwaway. Not the product. Exit is a table of tokens, fidelity, latency, and RecyclerView ref stability, or a logged device gap. Grammar changes only if that table records a measured reason before the Kotlin projector is committed.
- PR #173 visual language on every user-visible surface (`RD-DESIGN`). Ships with the surface. Not a polish phase. Do not import that PR's product behavior (1Password, KeePass, `settings` tool, native-messaging helper, dashboard sunset, PhantomStream).
- Topology B on existing `fsb-server` (`RD-REMOTE`, `RD-OAUTH`, `RD-WIRES`, `RD-DISCONNECT`, `RD-IDEMPOTENT`, `RD-LONGACTION`, `RD-FGS`, `RD-FCM`, `RD-DASHBOARD`, `RD-DIRECTORY`, `RD-DUMBPIPE-DOC`). OAuth 2.1 resource server, both MCP wire shapes on one endpoint, typed `device_disconnected`, idempotent retry keyed at least by MCP request id, `run_task` / `stop_task` / `get_task_status` as the long-action pattern, foreground service in the accessibility process, FCM wake with priority check and a visible-notification fallback, connected-agents page with revocation, `remotes[]` readiness. Dumb-pipe is a document, not a build. This run does not deploy.
- Parity (`RD-VAULT`, `RD-TRIGGERS`, `RD-MEMORY`, `RD-CATALOG`, `RD-REPLAY`, `RD-CLASSIFIER`, `RD-DATAMARK`). Keystore vault, biometric unlock, fill on the phone, model sees ids and masked metadata only. `live-observe` triggers; `refresh-poll` is rejected, not faked. Package-keyed memory and a dozen app guides. Intent / deep-link / `RemoteInput` catalog in the existing descriptor shape, shaped so AppFunctions can swap in later. Replay with one on-phone approval card. A real injection classifier wired to the Phase 3 self-disable hook. Datamark extended to logs, replay, and capability echoes.
- Distribution (`RD-RELEASE`, `RD-ADB-DEFAULT`, `RD-LIMITED`, `RD-PILOT-NOTE`, `RD-PLAY-DECISION`). Signed GitHub Release under a verified developer account. ADB installer documented as the default. Limited-distribution path for first testers. Pilot-country note. Play-SKU decision written down and not built.

**Defer (v2+):**

None. Do not invent a v1.x cut. Do not move the remote phone, parity, or distribution to "after validation." Documented hardening that must not be scheduled as implementation either: dumb-pipe build, AppFunctions grant, Play scripted SKU, official MCP Tasks extension.

**Anti-features (do not build, and do not file as deferred work):**

| ID | Do not build | Do instead |
|----|----------------|------------|
| `AF-IOS` | iOS in any form, including a tethered lab phone or OCR "poor man's DOM" | Nothing |
| `AF-PLAY-LISTING` | Google Play listing of the autonomous agent | Sideload and ADB |
| `AF-A11Y-TOOL` | `isAccessibilityTool` | Leave the flag unset. CI grep fails the build if it appears |
| `AF-NEW-FLY` | A new Fly app | `fsb-server` only |
| `AF-UPSTREAM-PR` | Any write or PR to `github.com/fullselfbrowsing/FSB` | Vendor into this repo |
| `AF-DUMB-PIPE` | End-to-end encrypted dumb-pipe relay, and the stdio-shim E2E variant | `RD-DUMBPIPE-DOC` only |
| `AF-APPFUNCTIONS` | `EXECUTE_APP_FUNCTIONS` | Keep the descriptor shape (`RD-CATALOG`) |
| `AF-PLAY-SKU` | Play-compliant scripted SKU | `RD-PLAY-DECISION` only |
| `AF-FAKE-TOOLS` | The ten tools with no phone meaning: `hover`, `drop_file`, `upload_file`, `execute_js`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward`, `refresh` | Hide them (`TOOL-H01`–`H10`). Drive a file picker as ordinary UI if a task needs a file |
| `AF-WEBRTC` | WebRTC as control or "just for preview" | WebSocket. On-demand JPEG |
| `AF-MIRROR-PRODUCT` | Shipping the mirror page as the product | Spike only, then the Kotlin projector |
| `AF-HTML-GRAMMAR` | Replacing the snapshot grammar with HTML | Keep FSB's grammar unless the spike table says otherwise |
| `AF-QUERY-ALL` | `QUERY_ALL_PACKAGES` | `<queries>` plus `MAIN`/`LAUNCHER` |
| `AF-DATASYNC` | `dataSync` foreground service | `connectedDevice`, or `specialUse` if a device rejects it |
| `AF-REFRESH-POLL` | Faking `refresh-poll` | `live-observe` only |
| `AF-TASKS-EXT` | Official MCP Tasks extension | `run_task` / `stop_task` / `get_task_status` |
| `AF-CLOUD-DEVICE` | A cloud phone as the product | The user's phone. An emulator is a check, not the product |
| `AF-PHONE-OAUTH` | Phone-hosted MCP server using OAuth on the LAN | Stdio hub, or the public `fsb-server` resource server |
| `AF-SELF-REFLECT` | Reflective stuck detection | Identical-hash stop |
| `AF-SECRETS-ON-WIRE` | Raw secrets on the WebSocket, or a PIN/PBKDF2 vault port | Keystore. Ids and masked metadata only |
| `AF-PR173-PRODUCT` | Importing PR #173's product changes | Design tokens only. Tool count stays 72, not that branch's 70 |
| `AF-PERSIST-SCREEN` | Persisting trees or screenshots on the relay | No persistence. State that in tool descriptions |
| `AF-AGENT-OTP` | Agent reads or fills OTPs | Human types the code |
| `AF-PROMPT-SAFETY` | Safety as prompt text only | On-device rails |
| `AF-SECURE-BYPASS` | A second capture path around `FLAG_SECURE` | Return the platform error |
| `AF-SHIZUKU` | Shizuku or shell persistence as the install product | `install --phone`. Document the reboot limitation |
| `AF-FORCE-STOP` | `close_tab` force-stopping another app | `GLOBAL_ACTION_HOME`, and say so |
| `AF-HOLD-OPEN` | Holding long remote calls open until the phone finishes | Handle plus poll, plus idempotent retry |
| `AF-COVERT` | Hidden remote access, silent icon, no acting state | Indicator, kill switch, consent |
| `AF-SECOND-PROTOCOL` | Phone-specific tool names or a second envelope | Existing names, existing envelope |

### Architecture Approach

Five trust zones. Crossing one is a message, never a shared object. The coding agent sees tool results, masked metadata, and datamarked tree text. It never sees raw secrets and it cannot approve a confirmation. The local hub forwards; it does not interpret nodes. The LAN listener authenticates a phone and injects a socket; it does not speak MCP. The Fly relay may hold trees and screenshots in memory for the duration of a call and must not write them to disk. The phone holds the tree, gestures, and Keystore secrets. It does not hold the client's MCP access token, and it does not choose `device`. The server stamps `device` from `agent:register`. A client-supplied or phone-supplied `device` is ignored.

**Major components:**

1. **Vendored hub** (`vendor/fsb/mcp/`) — loopback `WebSocketBridge` on `127.0.0.1:7225`, `deviceClients`, bound-identity list, auth-before-forward, tool filter, queue, ownership. The constructor must still throw `BRIDGE_NON_LOOPBACK_BIND` for any other bind. Do not instantiate this class on Fly.
2. **LAN listener** (`vendor/fsb/mcp/src/lan-listener.ts`) — separate socket. Checks the one-time token, then `injectAuthenticatedDevice`. Not a `host: '0.0.0.0'` option.
3. **`--phone` installer** — `adb install`, `adb reverse tcp:7225 tcp:7225`, terminal QR. Explicit serial or fail closed when more than one device is listed. Does not register the Chrome native host.
4. **Kotlin app** (`android/`, sibling of the clone, not inside it) — one AccessibilityService process. `BridgeClient` never calls `dispatchGesture`. Every inbound message goes through `SafetySupervisor`, which either returns a typed refusal or passes the call to the projector, executor, or verifier. Overlay, consent, and kill switch are themed from `design/fsb/` before the first screen is considered done. Recorder, vault, memory, triggers, capabilities, and classifier are packages with honest empty states until their phases. No fake vault that returns empty secrets as success.
5. **Terminated relay** (`vendor/fsb/mcp/src/relay/`, mounted via `deploy/fsb-server/MOUNT.md`) — `PhoneRelay` plus `DeviceHub`. Not a `WebSocketBridge` subclass. New paths on the existing process: `POST /mcp`, `GET /.well-known/oauth-protected-resource`, `/oauth/*`, WebSocket `/device`, `GET /phone`. Forbidden: `/ws`, `/api/pair`, `/dashboard`, and any write of screen content to `/data/fsb-data.db`. Local loopback harness for tests. This run does not `fly deploy`.
6. **Spike** (`spike/`) — A11YNode-style JSON over `adb forward`, local ARIA page, unmodified FSB. Produces `spike/MEASUREMENTS.md` and fixture JSON. `android/` and `vendor/fsb/` must not import it. Delete it from the release path at phase exit. It may be ugly. It must not set the visual language.

```
android/                         # app stays here when the owner lifts the server
vendor/fsb/                      # clone. UPSTREAM.md. mcp/ + extension/ai/tool-definitions.js + scripts/
spike/                           # not on the install path
design/fsb/                      # PR #173 snapshot. Provenance SHA in a note
deploy/fsb-server/MOUNT.md       # paths to add. What not to touch. No second fly.toml app name
docs/hardening/dumb-pipe.md      # documented, not built
docs/distribution/               # country note and Play-SKU decision. Last phase
```

### Critical Pitfalls

`PITFALLS.md` numbers its phases the way the architecture source does (0–4). In this summary, "Phase 1" in that file means the nearby-phone release, which is **Roadmap Phase 3** (Android half) plus **Roadmap Phase 2** (hub half). Do not read it as "the spike," and do not schedule those rows into Roadmap Phases 5–6.

1. **Deferring the rails, or promoting the mirror page (Pitfall 17).** The architecture source titles a later slice "parity and rails." `PROJECT.md` wins: no-go, self-disable, pause on touch, on-phone confirmation, human OTPs, visible indicator, kill switch, and datamarked tree text are nearby-phone exit criteria. A phase whose job is "add the safety rails" is a roadmap error. The mirror page is a measurement harness. If the devices are missing, log the gap and still build the Kotlin projector. Do not keep the spike on the release path.
2. **A confirmation the model can approve (Pitfall 7).** No `confirmed` argument. No tool-name denylist. While a gate is open, the executor refuses node actions, `dispatchGesture`, coordinate tools, global actions, IME commits, and intents. Own package and overlay windows are excluded from every snapshot, not only during a gate. Process death fails the in-flight action; it does not resume it. A JVM test enumerates the phone tool surface and asserts zero gestures and zero intents. This is a Roadmap Phase 3 exit criterion.
3. **`isAccessibilityTool`, or any Play submission (Pitfall 1).** The flag is absent from the manifest and the service XML. A CI grep fails the build if that string, `QUERY_ALL_PACKAGES`, SMS permissions, notification-listener, device-admin, or key-filter flags appear. Vault fill must not "fix" hidden fields by adding the flag. No roadmap phase submits to Play or builds the scripted SKU.
4. **Password echo and a missing screenshot fallback (Pitfalls 4 and 5).** Mask `isPassword`, password input types, and any value `type_text` or the vault just wrote, from the first projector commit. Mask the value, not the existence of the field. Do not attach a screenshot to `get_page_snapshot` by default. Do not OCR a secure window. Do not request SMS or notification-listener permissions so the agent can "finish login."
5. **A ref miss that clicks the nearest node (Pitfall 3).** `refStale: true` and no gesture. Bounds are not the primary hash. Do not adopt NeuralBridge's scheme to make the spike table look good. Stability is measured, or the device gap is logged. The hash scheme does not change without a new measurement.
6. **A relay that remembers screens, and a retry that taps twice (Pitfall 11).** Roadmap Phase 4 exit. Structured logs may include request id, tool name, package, duration, and error code. Nothing else. A retry of the same handle returns the cached result and does not gesture. A dropped socket returns typed `device_disconnected` inside the client timeout. The phone must not replay a gesture on reconnect (that half is Roadmap Phase 3).

## Implications for Roadmap

### Numbering

Use these seven phases. Do not collapse back to the architecture source's five headings, and do not add an eighth phase for design, distribution paperwork, safety, or the dumb-pipe.

| Roadmap phase | Owner slice | What `FEATURES.md` / `PITFALLS.md` call it |
|---------------|-------------|--------------------------------------------|
| 1. Measurement spike | 0 | Phase 0 |
| 2. Hub seam | 1, desktop half | Phase 1, server half |
| 3. Nearby phone | 1, Android half | Phase 1, phone half. **This is the safety-rail release.** |
| 4. Remote phone | 2 | Phase 2 |
| 5. Vault, triggers, memory | 3, first half | Phase 3 parity. Not the rails. |
| 6. Capabilities, replay, classifier | 3, second half | Phase 3 parity. Classifier depth only. |
| 7. Distribution record | 4 | Phase 4 |

Owner slices 0–4 are all in this milestone. Splitting slice 1 into Phases 2 and 3, and slice 3 into Phases 5 and 6, is granularity. It is not a scope cut.

### Roadmap rules (not phases)

- Sequential execution. No wave contains two plans that invoke Gradle, adb, or an emulator. A single plan may use Gradle's own parallel tasks. Do not carve out a "unit tests can be a parallel wave" exception.
- Tests beside the code. Every phase's definition of done includes JVM or `node --test` checks that do not need a device. Pixel, Samsung, logged-in third-party, and Fly-credential gaps are log lines, not milestone blockers. An emulator pass is not evidence about Play Protect, Restricted Settings, OEM killing, or `accessibilityDataSensitive` on a real bank app.
- Deep review after each phase, with fixes applied. Agents inherit the session model. Neither is a phase.
- Design is a constraint on the first screen of whatever phase draws it. There is no polish phase.
- This run does not `fly deploy`, does not write to `github.com/fullselfbrowsing/FSB`, and does not stop for a check only the owner, a physical device, or an account this run cannot create can perform.

### Phase 1: Measurement spike

**Rationale:** The projector must not be committed against an unmeasured grammar, and the mirror page must not be allowed to become the product because it demos first. This phase answers token cost, fidelity, latency, and ref stability. It does not install anything.
**Delivers:** `spike/MEASUREMENTS.md` with tokens per screen, ref stability under a RecyclerView scroll-and-return, fidelity for Views, Compose with and without `testTagsAsResourceId`, Flutter, WebView, and one game, plus read latency on a Pixel and one Samsung if those devices exist. Fixture JSON the later projector can read. If the devices are absent, a written gap log, and the phase still exits.
**Addresses:** `RD-SPIKE`. Gates `TS-GRAMMAR`: keep FSB's grammar, or write the measured reason it must change, before any Kotlin projector or tool-result fixture claims a snapshot shape.
**Avoids:** Pitfall 17 (mirror page becomes the product), Pitfall 3 (adopting a vendor hash to make the table look good), Pitfall 14 (the spike setting a visual language), Pitfall 15 (parallel emulator plans), Pitfall 16 (a missing Pixel blocking the milestone).
**Exit criteria:**
- The table exists, or the gap is logged. Either way the spike is not on the install path and is not imported by `android/` or `vendor/fsb/`.
- A grammar change, if any, is written in `MEASUREMENTS.md` before Phase 2 freezes tool-result fixtures and before Phase 3 commits the projector.
- No `isAccessibilityTool`. No product UI. The page may be ugly.

### Phase 2: Hub seam

**Rationale:** The phone cannot connect until the hub accepts a device socket, and that seam can be proven with fake sockets. Doing it before the app exists means a wrong bind or a missing auth check fails in `node --test`, not on a device. The clone pin and the repo boundary have to be true before any server edit is committed.
**Delivers:** Vendored server at `vendor/fsb/`. `fsb-device://` origin, bound-identity list with the Chrome slot kept, `deviceClients`, server-stamped `device`, device capability on `relay:hello` (`screenshot`, `ime`, `notifications` — do not overload `agent-spawn`), auth-before-forward, LAN listener that injects an already-authenticated socket, `--phone` tool filter and per-backend wording. QR printer (`qrcode` terminal mode) that a fake socket can complete. Loopback constructor check still throws.
**Uses:** Node 24.23.0, SDK 1.29.0, `ws` 8.19.0, zod 3.25.76, `qrcode` 1.5.4. Not the v2 packages. Not OAuth.
**Implements:** Loopback hub, bound-identity store, device socket gate, LAN listener, phone tool filter.
**Addresses:** `TS-REPO`, `TS-BRIDGE`, `TS-TOOL-SURFACE`, `TS-QUEUE-OWNERSHIP`, `TS-LAN`, the server half of `TS-QR` and `TS-NEARBY`, `TS-DEFECTS` (server-side `selector`/`ref` normalization and one honest `maxElements` default).
**Avoids:** Pitfall 10 (hub bound off loopback, phone OAuth, unauthenticated forward), Pitfall 13 (clone still pointing at upstream, publish workflow left on), Pitfall 12 (copying the four browser defects into the server), Anti-pattern 1 and 9.
**Exit criteria:**
- `new WebSocketBridge({ host: '0.0.0.0' })` still throws `BRIDGE_NON_LOOPBACK_BIND`.
- A fake device socket with the wrong secret receives no forward `mcp:*` traffic, no snapshots, and no relay state that names other devices.
- A correct socket receives a server-stamped `device`. A client-supplied `device` is ignored.
- The ten hidden tools and the Phase 4–6 tools are absent from the `--phone` advertisement, not registered as fake successes.
- `vendor/fsb/` has no `.git`, no upstream remote, no publish workflow, and `"private": true`. A repo-root check fails if a remote, workflow, or plan would push or open a PR against `fullselfbrowsing/FSB`.
- SDK pin is still 1.29.0. Claude Code's fallback is the nearby compatibility story. Do not codemod.
- LAN listener is a separate listener. If a plan inside this phase is incomplete, finish it here. Do not cut it, and do not move it to Phase 4. `adb reverse` remains the path Phase 3 must ship even if the listener lands late inside Phase 2.

### Phase 3: Nearby phone

**Rationale:** This is the release FSB's existing audience can use: a terminal, stdio, a phone on the desk. It is also the release that is dangerous if the rails slip. The architecture source's later "rails" heading does not apply. Safety, masking, the ref scheme, the design tokens, and the four-defect tests are this phase's exit, not Phase 5's.
**Delivers:** A design-first shell, the safety supervisor, QR scan and pairing, projector, executor, verifier, mechanical screenshot fallback, `install --phone` (`adb install`, `adb reverse`, terminal QR), and a cross-app task over stdio. Socket already lives in the accessibility-service process, so Phase 4 does not get to choose a process.
**Uses:** Kotlin 2.2.10, AGP 9.5.3, minSdk 30, compileSdk 36, Compose BOM 2026.11.01 for in-app screens, a `View` overlay, OkHttp 5.5.1, CameraX 1.7.0, bundled ML Kit 17.3.0, `FsbTokens` from `design/fsb/`.
**Implements:** AccessibilityService, projector, executor, verifier, SafetySupervisor, overlay and consent, BridgeClient, recorder write path.
**Addresses:** `TS-SERVICE`, `TS-GRAMMAR`, `TS-REFS`, `TS-VERIFY`, `TS-STUCK`, `TS-PASSWORD-MASK`, `TS-SCREENSHOT`, `TS-NEARBY`, `TS-QR`, `TS-PING`, `TS-RECORDER`, `TS-NOGO`, `TS-SELF-DISABLE`, `TS-PAUSE`, `TS-GATES`, `TS-OTP`, `TS-INDICATOR`, `TS-KILL`, `TS-CONSENT`, `TS-DATAMARK`, `TS-NORETAIN`, `TS-NOT-TOOL`, `TS-VISIBILITY`, `RD-DESIGN` on every Phase 3 surface, `TOOL-D01`–`D21`, `D23`–`D25`, `D33`–`D34`, `TOOL-A01`–`A15`. Hidden: `TOOL-H01`–`H10` and `TOOL-A16`–`A18`.
**Avoids:** Pitfalls 1, 2, 3, 4, 5, 6, 7, 8, 12, 14, 18, and the phone half of 9, 10, and 11. Anti-patterns 5, 6, 7, and 8.
**Plans, in order, not extra phases:**
1. `Theme.Fsb` from product and overlay tokens. Consent screen. Bound badge. Agent-acting state. Persistent notification. Kill-switch notification. Insets, because targetSdk 36 turns edge-to-edge on.
2. SafetySupervisor, no-go list, self-disable, pause-on-touch, confirmation sheet, datamark, password mask. Notification kill switch unbinds. Classifier hook can flag at least one fixture screen. A hook that can never flag does not satisfy Phase 6.
3. BridgeClient against the Phase 2 hub. QR scan. Auth before any forward. 25-second ping. Reconnect does not replay the last gesture.
4. Projector, ref table, executor, fallback IME, verifier, mechanical screenshot fallback. Fixtures from `spike/`, not a live dependency on `spike/`.
5. `install --phone`. Cross-app exit task.

**Exit criteria (these are the nearby-phone release gates):**
- Manifest and service XML do not contain `isAccessibilityTool`. CI grep also covers `QUERY_ALL_PACKAGES`, SMS, notification listener, device admin, `dataSync`, `android:process`, and `FLAG_REQUEST_FILTER_KEY_EVENTS`.
- Password nodes are masked in the first snapshot, in DOM JSON, and in anything the recorder writes. A filled value does not reappear.
- A ref miss returns `refStale` and performs no gesture. `refresh()` failure is a miss. Bounds are not the primary hash.
- Screenshot fallback predicates are unit-tested. The default snapshot has no image. Interval error retries once. A no-go package is not screenshotted. A near-black result is an error.
- No-go check runs at execution time, including permission-controller and package-installer packages. Unsure means confirm. Advanced Protection on API 36+ refuses every action; a thrown query fails closed; there is no `Settings.Secure` write to turn the service back on.
- Pause on `TYPE_TOUCH_INTERACTION_START` cancels the in-flight gesture and does not retry it.
- No `confirmed` parameter. While a gate is open, `click`, `click_at`, `press_enter`, `press_key`, `navigate`, global actions, and IME commits perform nothing. Confirmation UI is absent from the snapshot. Process death does not resume the action.
- Tree-derived strings in tool results go through a datamark wrapper with a JVM test. Recorder schema has no message-body column. Notification bodies are dropped. There is no OTP tool.
- Own package and overlay windows are excluded every snapshot. `getWindows()` is used with the interactive-window flag. Keyboard bucket is one line. Dialogs appear in fixtures.
- `selector: "e5"` is tested. `get_dom_snapshot` default matches the schema. No persistent seen-set.
- `install --phone` uses ADB and an explicit serial. It prints a QR and does not log the payload. It does not claim ADB skips Restricted Settings. The in-app explanation of the App info tap exists. QR expiry under test is 60 seconds, not multi-minute.
- Surfaces use vendored PR #173 tokens. Overlay accent is `#ff8c00`. Product accent is `#ff6b35`. They are not swapped. No Material default as the product skin.
- JVM tests for grammar, hash, envelope, tool classification, and the safety rules above exist and do not need a device. The cross-app demo (launcher → messaging → calendar) runs if an emulator can run it; otherwise it is logged. Device-side time is not the success story. The model round trip is.
- `run_task`, `stop_task`, and `get_task_status` are not advertised and not faked.

### Phase 4: Remote phone

**Rationale:** Hosted Claude's connections come from Anthropic's cloud. Topology C cannot serve them. The phone and the safety supervisor already exist; this phase changes the URL and the credential, not the dispatcher. A second phone stack would be a fork.
**Delivers:** The same cross-app task from a remote MCP client through the existing `fsb-server` process. Both wire shapes. OAuth 2.1 resource server. `/device` socket. `run_task` / `stop_task` / `get_task_status`. `device_disconnected`. Idempotent retry. No persisted screen content. No new Fly app. No production deploy by this run.
**Uses:** Existing Express 4 app, `@modelcontextprotocol/express@2.0.2`, `@modelcontextprotocol/server@2.4.0`, `@modelcontextprotocol/node@2.1.2`, `oidc-provider@9.16.0`, `node:24-alpine` in the existing Dockerfile server stage. v2 packages are not added to the stdio clone.
**Implements:** `PhoneRelay`, `DeviceHub`, OAuth resource server, phone outbound `/device` client, FCM wake hint, `/phone` revocation page, `deploy/fsb-server/MOUNT.md`.
**Addresses:** `RD-REMOTE`, `RD-OAUTH`, `RD-WIRES`, `RD-DISCONNECT`, `RD-IDEMPOTENT`, `RD-LONGACTION`, `RD-FGS`, `RD-FCM`, `RD-DASHBOARD`, `RD-DIRECTORY`, `RD-DUMBPIPE-DOC`, `TOOL-A16`–`A18`, `TS-CONSENT` naming the remote agent, `RD-DESIGN` on the dashboard and remote consent.
**Avoids:** Pitfall 9 (dataSync, side process, WebRTC), Pitfall 11 (persistence, double-tap), Anti-patterns 2 and 3 (reusing `/ws` or replacing the Fly process), `AF-NEW-FLY`, `AF-DUMB-PIPE`, `AF-HOLD-OPEN`, `AF-TASKS-EXT`.
**Plans, in order, not extra phases:**
1. `PhoneRelay` + `DeviceHub` with fake phone sockets. Idempotency. `device_disconnected`. Loopback hub class untouched.
2. Both MCP wire shapes and the OAuth resource server, local harness only. `isLegacyRequest` in front of `createMcpHandler`. No `client_credentials`. PKCE S256. User consent on every connection.
3. Phone outbound `/device` socket. Foreground type `connectedDevice` (or `specialUse` with the subtype property if start fails). FCM wake checks `RemoteMessage.getPriority()` and falls back to a visible notification. FCM does not carry tool payloads.
4. `run_task` / `stop_task` / `get_task_status` on the phone. Unhidden only when the peer is a relay device. Screenshots on this path stay JPEG, about 720 px and under about 90 KB.
5. `/phone` revocation page in product tokens. `remotes[]` in `server.json`. Mount notes. Dumb-pipe document. No production deploy.

**Exit criteria:**
- A local relay harness proves an in-flight call becomes `device_disconnected` when the socket drops, inside the client timeout, and a retry with the same handle does not gesture twice.
- Logs from that harness contain no snapshot body and no image bytes. The relay does not write screen content to `/data`.
- Tool descriptions state that the operator can see trees and screenshots and that nothing is persisted.
- `MOUNT.md` names `/mcp`, `/device`, `/.well-known/oauth-protected-resource`, `/oauth/*`, and `/phone`, and forbids `/ws`, `/api/pair`, `/dashboard`, and screen writes to `/data`. There is no second `fly.toml` app name.
- OAuth tokens not issued for this server are rejected. Sessions are not authentication. The phone's device credential is not the client's MCP access token. The relay checks that the token's device claim and the phone credential name the same binding.
- Manifest test forbids `dataSync`. If `specialUse` is chosen, the subtype property is in the same change. No WebRTC.
- Cellular demo is run if a phone and a Fly credential exist. If they do not, log the gap. Do not delete the phase. Do not deploy to paper over the gap.
- Confirm `oidc-provider` 9.16 advertises `client_id_metadata_document_supported` before treating CIMD as done. If it does not, add that one advertisement and the metadata fetch. DCR and a pre-registered client are the fallbacks. Do not block Phase 3 on this.

### Phase 5: Vault, triggers, memory

**Rationale:** Both topologies can now round-trip a snapshot and an action with the same phone build. Parity that sits on the envelope should be checked on the relay as well as on loopback, so this phase follows Phase 4. It reuses the Phase 3 gate. It does not add the rails.
**Delivers:** Keystore vault behind the existing vault message types. `live-observe` triggers with the condition engine ported as-is, including text caps and the regex backtracking guard. Package-keyed memory (500 entries, 8 MB, keyword plus recency) and guides for a dozen apps. `get_site_guide` keyed by package.
**Uses:** Platform `AndroidKeyStore` AES/GCM, `BiometricPrompt`, biometric 1.1.0. Platform `SQLiteDatabase` unless the schema actually needs Room. Not `kdbxweb`. Not EncryptedSharedPreferences.
**Implements:** `android/.../vault`, `triggers`, `memory`. Node vault tools stay the callers.
**Addresses:** `RD-VAULT`, `RD-TRIGGERS`, `RD-MEMORY`, `TOOL-A19`–`A26`, `TOOL-D22`, `TOOL-D31`, `TOOL-D32`. `RD-DESIGN` on vault surfaces.
**Avoids:** Pitfall 5 (echoing the filled secret, adding `isAccessibilityTool` when the node is hidden, OCR), `AF-SECRETS-ON-WIRE`, `AF-REFRESH-POLL`, `AF-PR173-PRODUCT`.
**Exit criteria:**
- A test asserts the socket payload for a fill has ids and masked metadata only. `fill_credential` has no `password` or `otp` field.
- If the node is sensitivity-hidden and the action is denied, the phone stops and hands over to the human. It does not OCR and it does not add `isAccessibilityTool`.
- Absent vault is an honest "not unlocked / none saved," not a success with empty secrets.
- `refresh-poll` is not implemented and not advertised.
- Memory is keyed by package. The web catalog of 2,320 descriptors is not copied in as phone capabilities.
- The dozen guide packages are chosen in planning from what the owner actually asks for. Picking the list is a requirements question. Dropping the row is not allowed.
- Phase 3 masking, datamark, and confirmation freeze still pass. This phase must not weaken them.

### Phase 6: Capabilities, replay, classifier

**Rationale:** Replay reads sessions the Phase 3 recorder already writes. The classifier replaces the Phase 3 hook and reads trees the projector already datamarks. Capabilities are effects, so they must call the same confirmation classifier. Splitting them from Phase 5 keeps the vault and the trigger engine from waiting on catalog and classifier research.
**Delivers:** Intent, deep-link, app-shortcut, and notification `RemoteInput` catalog in the existing descriptor shape. Session read tools and a signed `fsb-lattice-replay/v1` replay with one on-phone approval card. A measured injection classifier that can actually flag, wired to self-disable. Datamark extended to logs, replay, and capability echoes.
**Implements:** `android/.../capabilities`, replay reader, classifier. Descriptor format unchanged so a later AppFunctions backing can replace intent execution without a new schema.
**Addresses:** `RD-CATALOG`, `RD-REPLAY`, `RD-CLASSIFIER`, `RD-DATAMARK`, `TOOL-A27`, `TOOL-A28`, `TOOL-D26`–`D30`. `RD-DESIGN` on the replay approval card.
**Avoids:** Pitfall 7's side door (`RemoteInput` is a send), Pitfall 1 (flag added so the classifier or vault can "see more"), `AF-APPFUNCTIONS`, `AF-AGENT-OTP`.
**Exit criteria:**
- `invoke_capability` resolves the package, then classifies, immediately before launch. A `RemoteInput` reply is a send and hits the Phase 3 gate. No side door.
- `EXECUTE_APP_FUNCTIONS` is not called and not requested.
- Replay of a messaging step stores "opened chat, tapped Send," not the text. One approval card, styled as an approval surface, not a new visual language. The card is excluded from the snapshot.
- The classifier flags at least one fixture the Phase 3 hook was built to accept. On a flag, the service unbinds and explains. If unsure, self-disable. The model does not decide that the screen is safe.
- Datamark coverage on logs, replay, and capability results does not regress Phase 3 tool-result marking.
- Grep for `isAccessibilityTool` is re-run. This phase must not add it.

### Phase 7: Distribution record

**Rationale:** The APK has to exist before the release record means anything, and the record has to cover the whole milestone, so it is last. It is not a Play phase and not a visual pass.
**Delivers:** A signed release APK. `install --phone` documented as the default, including the optional shell enable of the accessibility service and the reboot limitation. Country note for the Play Protect pilot markets. Verification timeline. Play-SKU decision written down and not built. Limited-distribution path documented for the first testers.
**Addresses:** `RD-RELEASE`, `RD-ADB-DEFAULT`, `RD-LIMITED`, `RD-PILOT-NOTE`, `RD-PLAY-DECISION`.
**Avoids:** Pitfall 1 (a Play phase appears), Pitfall 2 (docs that tell ADB users to pass the 24-hour advanced flow, or that hardcode the architecture's stale "20 device" cap), Pitfall 17 (a phase inserted to hold deferred rails or out-of-scope work).
**Exit criteria:**
- Signed APK, `apksigner`, v2+v3. Keystore not in git. No Play App Signing, no Play listing, no Accessibility declaration workflow.
- Docs name the Restricted Settings tap. They do not claim ADB skips it unless this run observed that, which is a log, not a blocker. They do not tell ADB users to complete the advanced flow.
- Pilot markets named from the architecture, re-checked rather than baked into code: Singapore, Brazil, Hong Kong, India, Kenya, Nigeria, the Philippines, South Africa, Thailand, Vietnam. Verification countries are a different list (Brazil, Indonesia, Singapore, Thailand, then global in 2027). ADB installs are not subject to developer verification.
- Limited-distribution device cap is re-read from the official FAQ at planning time. Do not hardcode 20. The FAQ fetched 2026-12-01 said 50.
- Play-SKU text is a decision record. No scripted-SKU code. No `isAccessibilityTool`.
- If the verified-developer account cannot be created in this run, log it and continue. Do not delete the requirement.
- Repo-boundary check from Phase 2 still passes.

### Phase Ordering Rationale

- The spike is first because a grammar change has to be written before tool-result fixtures and the Kotlin projector freeze. It is not first because the mirror page is a product.
- The hub seam is next because every later phone test depends on auth-before-forward and a loopback bind that still throws, and those can be proven without a device. Vendoring the server is the moment the repo boundary is easiest to violate, so the boundary check is an exit of that phase and a re-check of every later phase.
- The nearby phone is the first shippable slice and the safety release. Remote, parity, and distribution all sit on a phone that already speaks the envelope and already refuses. Building the relay before the phone would fork the bridge client. Building parity before the rails would ship an unguarded agent as the thing the audience installs.
- Remote comes before vault and replay so fills, triggers, and session reads are checked on both topologies, and so `device_disconnected` and idempotency exist before a capability can send twice.
- Vault, triggers, and memory come before capabilities, replay, and the classifier because replay reads the recorder, the classifier replaces a hook that must already exist, and capabilities must call a gate that must already freeze the executor.
- Distribution is last because it records the thing the earlier phases built. It does not invent a store path.

### Research Flags

Phases that need `/gsd-plan-phase --research-phase` during planning:

- **Phase 4:** OAuth 2.1 on the existing Express 4 process. `oidc-provider` 9.16 CIMD advertisement is MEDIUM confidence and must be confirmed before the plan treats Client ID Metadata Documents as done. Dual wire shapes (`isLegacyRequest` plus `createMcpHandler`), idempotency handle shape, and the Fly mount that must not take down `full-selfbrowsing.com` are the other open mechanisms. Do not research a new Fly app.
- **Phase 6:** The injection classifier's model, threshold, and dataset are unspecified. That gap does not move the feature out of the milestone. Planning needs a concrete, testable classifier, not a prompt line. Capability descriptor examples (intents, deep links, `RemoteInput`) are specified enough that the research pass should stay on the classifier.
- **Phase 3, targeted only:** The confirmation control the frozen executor cannot reach, and the API 30–32 path when `ACTION_SET_TEXT` fails. Pitfalls already forbid the wrong answers (no `confirmed`, no `click_at` on the dialog, no keylogger IME, no shell `input tap`). Research the mechanism. Do not re-research whether the rails exist.

Phases with standard patterns (skip research-phase):

- **Phase 1:** The spike is the research. `adb forward`, a local page, a table. Do not research a product architecture for it.
- **Phase 2:** File-anchored. `bridge.ts` on `main` already throws on a non-loopback bind, accepts only `chrome-extension:`, and keeps one `extensionClient`. The seam is specified.
- **Phase 5:** Keystore plus `BiometricPrompt`, and a condition engine that already exists in TypeScript, are standard. The dozen guide packages are a requirements pick, not a research project.
- **Phase 7:** Documentation and a FAQ re-check. Not a research phase. Re-read the limited-distribution cap and the pilot-country list at planning time.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Versions checked against Google Maven, Maven Central, npm, and the FSB `main` pin on 2026-12-01. MEDIUM only on `oidc-provider` CIMD advertisement and on preferring `connectedDevice` over `specialUse`. |
| Features | HIGH | Categorization is against the locked architecture and `PROJECT.md`. The Play policy page and PR #173 tokens were fetched this session. A handful of phase placements were judgments; this summary resolves them below. |
| Architecture | HIGH | Component boundaries are file-anchored in `bridge.ts`, `bridge-auth.ts`, `types.ts`, `fly.toml`, and the architecture spec. MEDIUM on client timeout numbers, which are cited from the spec and not re-measured per client. |
| Pitfalls | HIGH | Policy, `dataSync` cap, Claude Code's localhost-only OAuth rule, `dispatchGesture` cancellation, and the `selector`/`ref` defect were fetched this session. MEDIUM on the exact API 30 screenshot interval, OEM kill mechanisms, and the Android 17 accessibility-revocation wording. The preventions do not depend on those being exact. |

**Overall confidence:** HIGH

### Gaps to Address

These do not remove a feature. Planning settles them. None of them reopens a locked decision.

- **Which twelve packages get guides.** Phase 5 planning picks the list. Do not substitute the browser catalog. Do not drop the row.
- **Classifier model, threshold, and dataset.** Phase 6 research. The requirement is a flag that self-disables the service and is testable on a fixture. Unsure means self-disable.
- **Idempotency handle shape.** Minimum bar is the MCP request id, plus tool and target. Do not collapse "same tool within 30 seconds" into one action. Exact header can be settled in Phase 4 planning.
- **Non-screen operational log retention.** Screen content is no persistence, locked. Do not invent a retention window that stores trees or screenshots. How long request-id logs live can be settled in Phase 4 without storing bodies.
- **Idle-wait constants.** Start at 500 ms maximum and 100 ms quiet. Not a locked constant. Not a second research project.
- **LAN listener crypto.** Recommendation: the same 60-second QR exchange, token-gated, TLS on the listener. The requirement that must not be dropped is "authenticated, and the hub stays loopback-only."
- **Screenshot size.** About 720 px in Phase 3. Under about 90 KB as well on the remote path. Phase 1 of the roadmap measures whether 720 px is readable for fallback cases. If it is not, that is a documented tool note, not a silent 1080 PNG.
- **`oidc-provider` CIMD.** Confirm before Phase 4 treats it as done. DCR and a pre-registered client are already the fallbacks.
- **API 30 screenshot interval.** May be 1000 ms, not 333 ms. Back off on the error code. Do not hardcode 333.
- **Limited-distribution cap.** Architecture source says 20. FAQ fetched 2026-12-01 says 50. Re-read at Phase 7. Do not hardcode either number into the installer.
- **Hardware and credentials.** Pixel, Samsung, a logged-in messaging app, and a Fly credential may be absent. Log and continue. Do not delete the spike, the nearby exit task, or the remote phase.
- **Directory submission acceptance** is external. Phase 4 builds the readiness artifacts only.

### Conflicts resolved

Lock wins. These are noted so a later planner does not relitigate them.

- FEATURES.md places an MCP SDK 2.0 stdio negotiation in the nearby-phone slice. STACK.md and ARCHITECTURE.md keep the clone on SDK 1.29.0 and put v2 packages only on the relay front door. No lock requires the bump. The capability stays (Claude Code connects via fallback; remote serves both wire shapes in Phase 4). The codemod does not.
- ARCHITECTURE.md prefers `specialUse` and calls `CHANGE_NETWORK_STATE` a pretext. STACK.md recommends `connectedDevice` because the current platform doc includes a network connection. The lock allows either and forbids `dataSync`. Use `connectedDevice` first; switch to `specialUse` with the subtype property if a device rejects it.
- STACK.md copies the server to `mcp/` and deletes the verify scripts. ARCHITECTURE.md uses `vendor/fsb/` so `../scripts` and `../extension/ai/tool-definitions.js` still resolve. Use `vendor/fsb/`. Do not delete those scripts. Both agree on `"private": true`, no `.git`, and no upstream remote.
- The architecture source says a limited-distribution cap of 20 devices. PITFALLS.md re-read the FAQ on 2026-12-01 and found 50. Not a lock. Do not hardcode 20. Re-check at Phase 7.
- The architecture source titles a later slice "parity and rails." `PROJECT.md` locks the rails into the nearby-phone release. Lock wins. Those rails are Roadmap Phase 3 exit criteria, not Phases 5–6.

## Sources

### Primary (HIGH confidence)

- `.planning/PROJECT.md` — locked scope, safety timing, pairing, design, repo boundary.
- `.planning/sources/architecture.md` — tool split (34/28/10), topologies, bridge seam, distribution table. Where it disagrees with `PROJECT.md` on safety timing, `PROJECT.md` wins.
- `.planning/research/STACK.md`, `FEATURES.md`, `ARCHITECTURE.md`, `PITFALLS.md` — this synthesis. Phase numbers in FEATURES and PITFALLS are owner-slice numbers; this file translates them.
- `fullselfbrowsing/FSB` `mcp/package.json`, `mcp/src/bridge.ts`, `mcp/src/bridge-auth.ts`, `mcp/src/types.ts` on `main` @ `39dc1941` — clone pin, loopback constructor, single `extensionClient`, SDK 1.29.0.
- [Play AccessibilityService policy](https://support.google.com/googleplay/android-developer/answer/10964491) — fetched 2026-12-01. Autonomous plan-and-execute use is prohibited for non-tools.
- [Android developer blog, 11 December 2025](https://android-developers.googleblog.com/2025/12/enhancing-android-security-stop-malware.html) — false `isAccessibilityTool` is a Play Protect trigger. `accessibilityDataSensitive` hides views from non-tool services.
- [FSB PR #173](https://github.com/fullselfbrowsing/FSB/pull/173), branch `while-we-were-here` @ `ca78f6fb` — design source. Designs are final. Product behavior on that branch is not in scope.
- [Android developer verification FAQ](https://developer.android.com/developer-verification/guides/faq) — ADB installs are exempt. Limited-distribution cap in the FAQ updated 30 November 2026 is 50, not 20.
- [Claude Code MCP docs](https://code.claude.com/docs/en/mcp) — OAuth credentials only to HTTPS or localhost. Nearby must not be phone-hosted OAuth.
- [Android 15 behavior changes](https://developer.android.com/about/versions/15/behavior-changes-15) — `dataSync` 6 hours in 24, `BOOT_COMPLETED` cannot start it.
- Google Maven and npm registry metadata cited in `STACK.md` — AGP 9.5.3, Kotlin 2.2.10, Compose BOM 2026.11.01, OkHttp 5.5.1, MCP package versions.

### Secondary (MEDIUM confidence)

- `oidc-provider` 9.16 as a production authorization server that may need a one-line CIMD advertisement. Confirm in Phase 4 planning.
- API 30 screenshot interval of 1000 ms versus 333 ms on current AOSP. Prevention is backoff on the error, not the constant.
- Android 17 Advanced Protection accessibility revocation. Press-confirmed, not in the `AdvancedProtectionManager` javadoc. Self-disable anyway. Do not declare the tool flag to survive it.
- OEM kill behavior (dontkillmyapp, Oppo screen-off, HyperOS). The process-model prevention does not depend on which report is universal.
- Client timeout figures (Codex 60 s, hosted Claude about 300 s, Claude Code backgrounding after 2 minutes). Cited from the architecture spec, not re-measured this session.

### Tertiary (LOW confidence)

- NeuralBridge hash stability. Vendor-reported only. Not evidence. Do not cite it as a reason to skip the spike measurement.
- Community reports that an ADB session install skips Restricted Settings. Unverified. Document the App info tap. Do not state the skip as fact.

---

*Research completed: 2026-12-01*
*Ready for roadmap: yes*
