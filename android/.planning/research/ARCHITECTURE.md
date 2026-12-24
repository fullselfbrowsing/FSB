# Architecture Research

**Domain:** Android phone twin of Full Self Browsing — one repo, two topologies, one MCP contract
**Researched:** 2026-12-01
**Confidence:** HIGH

## Standard Architecture

The phone replaces one hop: "extension to page." Everything the agent already speaks — tool names, `{id, type, payload}`, the FIFO queue, ownership tokens, recorder close semantics — stays a contract over "a device that can snapshot and act." The new work is a Kotlin content layer, a file-anchored multi-device seam in a cloned `fsb-mcp-server`, and a terminated MCP relay mounted onto the existing Fly app `fsb-server`. It is not a second agent protocol, not a Chrome-extension port, and not a new Fly app.

Three artifacts, one of which is not the product:

| Artifact | Lives in this repo | Talks to | Must not |
|----------|--------------------|----------|----------|
| Cloned `fsb-mcp-server` | `vendor/fsb/mcp/` | stdio MCP clients; loopback device sockets; optional LAN listener that injects sockets | Bind the hub off loopback. Push or PR to `github.com/fullselfbrowsing/FSB` |
| Kotlin AccessibilityService app | `android/` | The hub (topology C) or the relay (topology B), never both as two protocols | Declare `isAccessibilityTool`. Request `QUERY_ALL_PACKAGES`. Put secrets on the socket |
| Throwaway mirror page | `spike/` | `adb forward` only | Become the install path, the live view product, or a dependency of the Kotlin projector |

The relay is a fourth deployable shape of artifact 1, not a fourth product. It runs the same tools, queue, and ownership on Fly, with an authenticated device hub in place of the loopback bridge. Dumb-pipe E2E is a document, not a component.

### System Overview

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Coding agent (Claude Code, Cursor, Codex, hosted Claude, …)             │
│ Speaks MCP only. Never speaks the bridge envelope. Never sees secrets.  │
└───────────────┬────────────────────────────────────┬─────────────────────┘
                │ stdio (topology C)                 │ HTTPS Streamable HTTP
                │ no OAuth                           │ both wire shapes + OAuth 2.1
                ▼                                    ▼
┌───────────────────────────────┐    ┌─────────────────────────────────────┐
│ Local hub (loopback only)     │    │ Terminated relay on Fly app         │
│ ws://127.0.0.1:7225           │    │ fsb-server (existing, port 3847)    │
│ deviceClients map             │    │ new paths only: /mcp, /device,      │
│ queue + ownership + tool hide │    │ /.well-known/*, /oauth/*, /phone    │
└───────────────┬───────────────┘    └──────────────────┬──────────────────┘
                │ authenticated device socket           │ outbound WSS
                │ adb reverse  OR  LAN inject           │ (not /ws)
                ▼                                       ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Phone, one process: AccessibilityService                                 │
│  BridgeClient → SafetySupervisor → Projector / Executor / Verifier       │
│  Overlay badge, consent, kill switch, Keystore vault (later)             │
│  getWindows() is the DOM. dispatchGesture / actions are the click.       │
└──────────────────────────────────────────────────────────────────────────┘

Spike (not on this path): adb forward → JSON tree → local ARIA page → unmodified FSB.
```

Topology C and topology B share the phone and the envelope. They do not share a socket server class. The loopback hub stays loopback-only. The relay is a different class that imports the same queue and tools.

### Component Responsibilities

| Component | Responsibility | Typical implementation |
|-----------|----------------|------------------------|
| MCP tool surface | Register the existing tool names. Hide the ten tools with no phone meaning when the connected peer advertises `device`. Reword errors per backend. Keep typed codes. | Cloned `mcp/src/tools/*` plus a phone filter. Do not fork schemas. |
| Queue and ownership | Serialize mutations. Read-only bypass. Per-agent ownership, cap 8. `device` on a message is set here from `agent:register` scope, never trusted from the socket. | Existing `queue.ts` / `agent-scope.ts`. Unchanged modulo a device argument. |
| Loopback hub | Accept extension sockets and device sockets on `127.0.0.1:7225` only. Refuse any other bind with `BRIDGE_NON_LOOPBACK_BIND`. | Existing `WebSocketBridge`. Bind check stays in the constructor. |
| Bound-identity store | List of bound device identities with per-identity secrets. 0600 file. One-time QR secret is not the long-lived secret. | Evolve `~/.fsb/bridge-auth.json` from one `allowedExtensionOrigin` slot to a list. Do not break the Chrome slot. |
| Device socket gate | A device socket receives no forward `mcp:*` traffic until it has authenticated. | New path beside `_registerExtensionClient`. Unauthenticated browser-origin forward is a browser bug to not copy. |
| LAN listener | Separate socket. Authenticates a phone, then injects an already-authenticated socket into the hub. | Sibling of the hub, not a `host: '0.0.0.0'` option. |
| `--phone` installer | `adb install`, `adb reverse tcp:7225 tcp:7225`, print a ~60s QR on the terminal and any surface that already exists. | New flag on the existing installer. Does not register the Chrome native host. |
| Phone relay | Terminate MCP for remote clients. Hold the phone's outbound socket. Complete or fail in-flight calls on disconnect. Idempotent retry. No screen persistence. | New class. Imports queue/tools. Does not instantiate `WebSocketBridge` on a public host. |
| OAuth resource server | RFC 9728 metadata, PKCE S256, audience binding, user consent. Sessions are not authentication. | New routes on the existing Fly process. Not the hash-key `/api/auth` used by the showcase. |
| AccessibilityService | The only Android component that may read `getWindows()` and inject input. Hosts the bridge socket in its process. | One service. No `:bridge` process. Never `isAccessibilityTool`. minSdk 30. |
| Projector | Emit FSB's markdown snapshot grammar, hash-stable `eN`, password masking, datamarked tree text. | Kotlin. Grammar locked by the spike table before this is committed as product. |
| Executor | Phone-meaningful tools: click, type, scroll, keys, navigate-as-intent, tab-as-window. Fallback IME when `SET_TEXT` is refused. | Kotlin. Gesture fallback only after the accessibility action fails. |
| Verifier | Pre/post tree diff → `hadEffect` + `change_report`. Bounded idle wait, not a fixed sleep. | Kotlin. Quiet window on `TYPE_WINDOW_CONTENT_CHANGED`. |
| SafetySupervisor | No-go packages, self-disable, pause on touch, on-phone confirmation, kill switch. Sits in front of every read and action. | Kotlin. A disabled phone returns a typed refusal, not an empty snapshot. |
| Overlay and consent | Visible indicator, distinct agent-acting state, consent naming the remote agent. First screens use PR #173 tokens. | Android views/compose themed from vendored tokens. Not Material defaults. |
| Recorder, memory, vault, triggers, capabilities, classifier | Parity contracts. State lives on the phone. The model sees ids and masked metadata only. | Kotlin, same message types the extension answers today. Node tools stay the callers. |
| Spike serializer and mirror page | Measure tokens, fidelity, latency, ref stability. Export fixture trees. Then stop. | `spike/` only. Deleted from the product graph after the table exists. |

### Trust and process boundaries

Five trust zones. Crossing one is a message, never a shared object.

| Zone | Trusted with | Not trusted with |
|------|----------------|------------------|
| Coding agent | Tool results, masked metadata, datamarked tree text | Raw secrets, Keystore keys, the ability to approve a confirmation |
| Local hub | Pairing secrets on disk, agent scope, which device a call targets | The accessibility tree (it forwards; it does not interpret nodes) |
| LAN listener | A one-time token long enough to inject a socket | Tool traffic. It does not speak MCP. |
| Fly relay | In-memory trees and screenshots for the duration of a call. OAuth tokens issued for this resource. | Disk copies of screen content. The phone's Keystore. Using a session id as authentication. |
| Phone | The tree, gestures, Keystore secrets, confirmation taps | A `device` field supplied by the agent. An MCP access token (the phone uses a device credential, not the client's token). |

The phone and the MCP client are different principals. The relay checks that the OAuth token's device claim and the phone's device credential name the same binding before it forwards. Putting the user's MCP access token on the phone, or letting the device credential call `/mcp`, collapses that check.

`device` on `{id, type, payload, device?}` is stamped by the server from `agent:register`. A phone that sends `device` is ignored. A client that sends `device` is ignored.

## Recommended Project Structure

Plain copies. Not a git submodule of `fullselfbrowsing/FSB` (a submodule is a pointer agents can move). Not a clone of the whole monorepo (that invites edits under `extension/` and a PR back). Pin files record the SHAs so the owner can diff later.

```
Full Self Browsing/
├── android/                         # Artifact 2. Gradle project. minSdk 30.
│   └── app/src/main/java/…/fsb/
│       ├── service/                 # AccessibilityService + specialUse foreground entry
│       ├── bridge/                  # Envelope client, ping, backoff, URL switch (hub vs relay)
│       ├── project/                 # Snapshot grammar, ref table, password mask, datamark
│       ├── exec/                    # Actions, gestures, fallback IME
│       ├── verify/                  # Tree diff, bounded idle wait, screenshot trigger
│       ├── safety/                  # No-go, self-disable, pause, gates, kill switch
│       ├── ui/                      # Consent, badge, confirmation. Theme from design/tokens
│       ├── recorder/                # Session close. Drops messaging bodies from day one
│       ├── vault/                   # Keystore. Empty until parity; interface not a fake vault
│       ├── memory/                  # Package-keyed store. Parity phase
│       ├── triggers/                # live-observe. Parity phase
│       ├── capabilities/            # Intents, deep links, RemoteInput. Parity phase
│       └── classifier/              # Hook in nearby; measured classifier in parity
├── vendor/fsb/                      # Artifact 1. Layout preserves mcp's ../ build inputs.
│   ├── UPSTREAM.md                  # Pin: fullselfbrowsing/FSB main @ 39dc1941 (2026-12-02)
│   ├── mcp/                         # fsb-mcp-server. Phone edits live here.
│   │   └── src/
│   │       ├── bridge.ts            # Loopback hub. deviceClients. Auth-before-forward.
│   │       ├── bridge-auth.ts       # Bound-identity list. Chrome slot kept.
│   │       ├── types.ts             # device?: string. Device capability on relay:hello.
│   │       ├── phone/               # Tool filter, wording, adb installer, QR
│   │       ├── lan-listener.ts      # Authenticate, then inject. Own bind.
│   │       └── relay/               # PhoneRelay. Not a WebSocketBridge subclass.
│   ├── extension/ai/tool-definitions.js   # Vocabulary the mcp build already copies
│   └── scripts/                     # Only the verify scripts mcp/package.json already shells out to
├── spike/                           # Artifact 3. Not installed. Not imported by android/ or mcp/.
│   ├── serializer/                  # A11YNode-style JSON over adb forward
│   ├── mirror/                      # Local ARIA page, click forward
│   └── MEASUREMENTS.md              # The exit table. The only spike output that later phases read.
├── design/                          # PR #173 tokens, copied. Android reads these, not the network.
│   ├── UPSTREAM.md                  # Pin: branch while-we-were-here @ ca78f6fb (2026-12-02)
│   └── tokens/                      # product-surface, overlay, typography, fonts
├── deploy/fsb-server/               # Mount notes + local harness. Not a new Fly app.
│   └── MOUNT.md                     # Paths to add on the existing process. What not to touch.
└── docs/
    ├── hardening/dumb-pipe.md       # Documented. Not built.
    └── distribution/                # Country note + Play-SKU decision. Phase 7. Not a module.
```

### Structure Rationale

- **`vendor/fsb/mcp/` plus the two siblings the build already reaches.** `mcp/package.json` on main (`0.11.5`, SDK `@modelcontextprotocol/sdk@1.29.0`) runs `../scripts/verify-*.mjs` and copies `../extension/ai/tool-definitions.js`. A bare `mcp/` directory does not build. Preserve those relative paths inside `vendor/fsb/`. Do not vendor `extension/content`, the showcase Angular app, or native-host call sites the phone never uses. Leave native-host files in the clone untouched so the owner's later migration still applies.
- **`android/` is a sibling, not a folder inside the clone.** The owner lifts `vendor/fsb/mcp` back onto the FSB tree. The app stays in this repo. Mixing them makes that lift a rewrite.
- **`spike/` cannot import product code and product code cannot import `spike/`.** The spike answers a measurement question with unmodified FSB. The product projector emits the grammar directly. Coupling them is how the mirror page becomes the product.
- **`design/tokens/` is a copy, not a submodule and not a CSS runtime dependency.** Android has no CSS variables. The first UI plan maps the copied tokens into `Theme.Fsb` before any screen is drawn.
- **`deploy/fsb-server/` does not contain a second `fly.toml` app name.** The existing app is `fsb-server`, `primary_region = sjc`, `internal_port = 3847`, 256 MB, volume at `/data`, one process. Replacing that process takes down `full-selfbrowsing.com`. The relay is a library the owner mounts beside the existing Express routes after testing. This run does not `fly deploy` and does not edit `github.com/fullselfbrowsing/FSB`.
- **Tests sit beside the code they lock.** Hub tests live under `vendor/fsb/mcp/` so they move with the package. Android tests live under `android/`. Upstream `tests/mcp-bridge-*.test.js` are not in this clone; do not assume they ran.

### What is not in this repo

- The Chrome extension, except `tool-definitions.js` as a build input.
- `showcase/server` as a running copy. Mount notes describe the delta. Cloning the marketing server would freeze a process PR #173 is already retiring (`/dashboard`, hash-key pairing, PhantomStream).
- A Play listing module, an `isAccessibilityTool` manifest flag, a dumb-pipe implementation, an iOS target, AppFunctions execution.
- Any remote that points at `github.com/fullselfbrowsing/FSB` as a push destination.

## Architectural Patterns

### Pattern 1: Last-hop replacement

**What:** The agent, the MCP server, the queue, and the envelope stay. Only the peer that used to be the content script changes.
**When to use:** Every tool call, both topologies.
**Trade-offs:** The phone must lie in the shapes the TypeScript side already understands (`url` as `app://<package>/<activity>`, `tabId` as a window handle, `{id, title, isActive, domain, windowId}` for `list_tabs`). That is cheaper than a second protocol and worse than a phone-native schema. Take the cheaper option. The grammar is reused so prompts and the skill do not fork, not because a different syntax would score better.

**Example:**

```typescript
// Server stamps device. The phone never chooses it.
const outbound = {
  id: requestId,
  type: 'mcp:get-page-snapshot',
  device: agentScope.deviceId,
  payload: { maxChars: 12_000 },
};
deviceClients.get(agentScope.deviceId)?.send(JSON.stringify(outbound));
```

The phone answers `{id, type:'mcp:result', payload:{success, tool:'get_page_snapshot', snapshot, elementCount, url, tabId}}`. Same names the dispatcher already reads.

### Pattern 2: Loopback hub, injected device socket

**What:** `WebSocketBridge` keeps the constructor check. A phone on USB reaches it because `adb reverse tcp:7225 tcp:7225` makes the phone's `127.0.0.1:7225` the laptop's `127.0.0.1:7225`. A cable-free phone reaches a different listener; that listener authenticates, then calls `injectAuthenticatedDevice`. The hub never calls `listen()` on a non-loopback host.
**When to use:** Topology C. Both the ADB path and the LAN path.
**Trade-offs:** Two listeners instead of one bind flag. The split is the point. A bind flag would ship `BRIDGE_NON_LOOPBACK_BIND` as a suggestion.

Verified on main `mcp/src/bridge.ts`: the constructor throws `BRIDGE_NON_LOOPBACK_BIND` unless `host` is `127.0.0.1`, `localhost`, or `::1` (lines 158–162, 188–189). The upgrade Host check allows only those names (lines 565–577). `_parseBrowserOrigin` accepts only `chrome-extension:` (lines 580–612). There is one `extensionClient`; a second browser socket closes the first with `extension_replaced` (lines 797–810). Those three facts are the seam. Do not weaken them to "support a phone."

**Example:**

```typescript
export function injectAuthenticatedDevice(
  hub: WebSocketBridge,
  socket: WebSocket,
  identity: BoundDeviceIdentity,
): void {
  // Called only after the LAN listener has checked the one-time token.
  // The socket is already marked authenticated. The hub does not bind this listener.
  hub.attachDevice(socket, identity);
}

// Illegal. Do not add a flag that makes this pass.
new WebSocketBridge({ host: '0.0.0.0', port: 7225 });
```

Device sockets are a `Map<deviceId, socket>`, not a second `extensionClient`. `relay:state` carries the device list. `relay:hello` gains a `device` capability kind plus a list (`screenshot`, `ime`, `notifications`). Today `BridgeCapability` is only `'agent-spawn'` (`mcp/src/types.ts`). Add the kind. Do not overload `agent-spawn`.

### Pattern 3: Authenticate, then forward

**What:** A device socket that has not presented its pairing secret receives nothing that looks like tool traffic. No snapshots, no actions, no relay state that names other devices.
**When to use:** Every device socket, including ones the LAN listener injects (those arrive pre-authenticated; the hub still refuses to inject a socket without that mark).
**Trade-offs:** Stricter than the browser path. The browser path still forwards `mcp:*` to an origin-bearing socket that has not completed `fsb-auth.*` (`bridge.ts` registers an extension candidate before a separate auth revocation). Do not copy that leniency onto devices. The architecture locks the opposite rule.

Chrome pairing stays a single `allowedExtensionOrigin` plus `fsb-auth.<sessionSecret>` (`bridge-auth.ts`, `EXTENSION_ORIGIN_PATTERN`). Phone identities are additional records, origin `fsb-device://<deviceId>`, each with its own secret. A phone presenting a Chrome origin is rejected. A Chrome extension presenting `fsb-device://` is rejected.

QR contents: a one-time token, an expiry of about 60 seconds, and where to dial (`127.0.0.1:7225` after `adb reverse`, or the LAN listener URL). Not the 60-day secret. The binding created on exchange lasts 60 days, or until revoke, pairing-secret wipe, or local credential-cache clear, whichever comes first. Model the exchange on `showcase/server/src/routes/pair.js` (one-time token, 60-second `expiresAt`, consume-on-use) but store it in the local bridge-auth file. Do not call Fly `/api/pair` for a nearby phone.

### Pattern 4: Terminated relay, mounted, not swapped

**What:** Remote clients hit a public HTTPS MCP endpoint. The relay runs the same Node tool runtime and speaks the bridge envelope to the phone. The operator can see trees and screenshots in memory. Mitigation is no persistence and short retention, stated in tool descriptions. Dumb-pipe is `docs/hardening/dumb-pipe.md` only.
**When to use:** Topology B. Not topology C. Local clients do not go through Fly.
**Trade-offs:** Plaintext at the operator. Accepted. A phone-hosted MCP server on the LAN cannot satisfy hosted Claude (cloud connections, OAuth only to HTTPS or loopback) and must not be built as a substitute.

The Fly process today (`showcase/server/server.js`) is one HTTP server on `PORT` (3847), upgrades **only** `/ws`, and authenticates that upgrade with a hash-key query parameter and a dashboard role. PR #173 (open, branch `while-we-were-here`) retires the Live Dashboard and turns `/ws` into a legacy sink; `/api/pair` is on the way to 410. The phone relay must not revive those paths.

Mount on the existing process, new paths:

| Path | Who | Rule |
|------|-----|------|
| `POST /mcp` and the legacy GET stream | MCP clients | Both wire shapes. Resource server. 401 carries `WWW-Authenticate` with RFC 9728 metadata. |
| `GET /.well-known/oauth-protected-resource` and `/oauth/*` | OAuth clients | Embedded authorization server on this app. Not hash-key `/api/auth`. No `client_credentials`. User consent every connection. |
| WebSocket upgrade `/device` | Phone | Device credential. Reject if the path is `/ws`. Do not share the PhantomStream per-message handler. |
| `GET /phone` | The human | Connected agents and revocation. New page. Not `/dashboard`. |

`/data/fsb-data.db` and the DB-IP files stay the showcase's. The relay does not write snapshots, screenshots, or message bodies there. An in-memory idempotency map, short TTL, is the only retry state.

Do not instantiate `WebSocketBridge` inside the Fly container. Passing `127.0.0.1` would throw nothing and still be unreachable from a phone on cellular. Passing the public address would throw `BRIDGE_NON_LOOPBACK_BIND` if the check survived, or would punch a hole in the check if someone deleted it. A separate `DeviceHub` is the only shape that keeps the constructor check honest.

### Pattern 5: Safety in front of the executor

**What:** `BridgeClient` never calls `dispatchGesture`. It hands every inbound message to `SafetySupervisor`. The supervisor either refuses with a typed error and an on-phone explanation, or passes the call to the projector or the executor.
**When to use:** Every inbound `mcp:*`, both topologies, including reads.
**Trade-offs:** A no-go bank app yields a refusal instead of an empty tree. An empty tree looks like success to a model and is how a safety rail becomes a lie.

Rails that ship with the nearby phone, not later:

- No-go packages by default: banking, payments, authenticators, SMS, email, password managers, health, children's apps.
- Self-disable when Advanced Protection is on, the device is locked, a no-go package is foreground, pairing is lost, or the classifier hook flags the screen.
- Pause on `TYPE_TOUCH_INTERACTION_START`. `dispatchGesture` already cancels an in-progress gesture. Do not auto-resume.
- Confirmation gates for sends, purchases, deletions, account and security changes, installs, and permission grants. The prompt is on the phone. A hijacked model cannot approve it.
- The human types OTPs. Do not request SMS permission. Do not read notification codes.
- Persistent foreground notification, overlay badge while bound, a distinct agent-acting state, kill switch without the screen.
- Tree text datamarked as untrusted. Password nodes masked from the first snapshot.
- Messaging-app message bodies not retained, including by the nearby recorder.

The full injection classifier and replay are parity work. The nearby slice still needs a real hook: a small heuristic that can flag a screen, plus the datamark wrapper. A hook that never flags is the same as no rail.

Confirmation cannot be an unbounded blocking tool call. Codex defaults `tool_timeout_sec` to 60; hosted Claude caps a call around 300 seconds; Claude Code auto-backgrounds after 2 minutes and resets a 5-minute idle timer on progress. Nearby may wait inside the call only while it emits progress. If the human has not answered before the client's budget, return a typed `needs_confirmation` and a handle the client can poll with the existing task-status envelope. Do not invent a third protocol. Remote always uses the handle, because the relay must also survive a dropped phone socket with `device_disconnected` inside the client's timeout.

### Pattern 6: Design tokens before the first screen

**What:** PR #173's designs are the visual source of truth even though the PR is open. The first Android screen is drawn from those tokens. There is no Material skin and no polish phase that "applies the brand later."
**When to use:** The first Android plan, before the projector, before pairing UI is considered done.
**Trade-offs:** Two oranges, on purpose. Using one of them everywhere is the mistake.

| Surface | Palette | Accent | Default theme |
|---------|---------|--------|----------------|
| Consent, pairing, settings, confirmation sheet, later vault screens | Product (`--fsb-*` in `product-surface.css`) | `#ff6b35` | Light (`#fffdfb` page, `#1f1a17` text). Dark is near-black (`#050505` / `#f6efe9`), not a grey Material night theme. |
| Overlay badge while bound, agent-acting state | Overlay (`overlay.css`) | `#ff8c00`, not `#ff6b35` | Dark pill. No theme switch. Max width 248px, matching the status pill. |
| Agent-acting | Overlay acting pair | `#ff6600` → `#ff8c00` | Distinct from the idle bound badge (`#ff8c00` / `#ffa500` watching). |
| Kill-switch notification | Product status | `--fsb-danger` `#dc2626` (light) / `#e57373` (dark) | Persistent. Not a silent foreground service. |

Type: system font for reading (Roboto is the Android system face; do not bundle a body web font). Poppins weights 100 and 900 for the wordmark only. Technical chips (package names, tool names, device ids) use the platform monospace (`Typeface.MONOSPACE`). Space Mono is retired. Do not add it.

Status colours are one hue per role: success `#10b981`, warning `#d97706`, danger `#dc2626`, info `#0891b2`, softer in dark mode. Hairlines are 8% in dark product surfaces. Brand-orange washes are only 8%, 12%, 24%, and 40%. Sentence case. Colour is never the only signal.

The extension vault in PR #173 is a KeePass database. The phone vault is Keystore plus biometric unlock. Copy the vault surface's language and the product palette when that phase starts. Do not port `kdbxweb`.

### Pattern 7: Hash-stable refs, measured

**What:** `eN` is assigned from a per-session table keyed by a locator hash (window id, resource id, class, normalized text or content description). Ancestor path and bounds are tie-breakers only. Chromium or app-supplied `uniqueId` wins when present. A miss returns `refStale: true` after a re-walk. Nodes are `refresh()`ed before acting because delivered `AccessibilityNodeInfo` objects are immutable.
**When to use:** The projector. Not the spike page, except as the thing being measured.
**Trade-offs:** Stability is a measured property. The spike's exit table either shows a scroll-and-return on a RecyclerView keeps the ref, or it documents a grammar change before Kotlin is committed. Do not assume NeuralBridge-style hashes are stable because a vendor said so.

Screenshot fallback is mechanical, not a model courtesy: zero interactive nodes, target text visible but absent from the tree, unchanged tree after an action that should have changed the screen, or an explicit model request. JPEG, about 720 px wide, on demand. Desktop store stays `~/.fsb/screenshots`, mode 0600, 7-day expiry. The relay does not store the file.

## Data Flow

### Topology C — nearby phone

```
Agent
  │  stdio MCP tool call (no OAuth)
  ▼
fsb-mcp-server hub  ── bind is 127.0.0.1:7225, or the process is not the hub
  │  queue if mutation; stamp device from agent scope; hide the ten None tools
  ▼
authenticated device socket
  ├─ path A: phone dials ws://127.0.0.1:7225
  │          adb reverse tcp:7225 tcp:7225 makes that the laptop
  └─ path B: phone dials the LAN listener
             listener checks the one-time token, then injects the socket
  ▼
BridgeClient (AccessibilityService process)
  │  25s mcp:ping, reconnect backoff 2s → 30s
  ▼
SafetySupervisor
  ├─ refuse: typed error + on-phone explanation. Stop.
  └─ allow
        ├─ read  → Projector → markdown / JSON snapshot → mcp:result
        └─ act   → Executor → Verifier (tree diff, bounded idle)
                              → hadEffect + change_report → mcp:result
  ▲
  └── same socket, correlated by id. Hub routes back to the stdio client.
```

Direction is request-down, result-up, one socket. The phone does not open a second channel for screenshots. `capture_screenshot` is a tool result (JPEG bytes) plus, on the laptop only, the existing screenshot store.

`install --phone` is outside this loop. It runs once: `adb install`, `adb reverse`, print QR. Wireless debugging is still this topology after `adb` connects; it is not topology B.

### Topology B — remote phone

```
Hosted or remote MCP client
  │  HTTPS. OAuth access token, audience = this resource.
  │  Legacy session + GET stream, or 2026-07-28 stateless POST.
  ▼
fsb-server process (existing Fly app, new routes)
  │  resource server rejects foreign tokens
  │  device claim on the token must match a live binding
  │  same queue, ownership, tool filter as the local hub
  ▼
DeviceHub  ── not WebSocketBridge
  │  phone holds an outbound WSS to /device inside the accessibility process
  │  device credential ≠ MCP access token
  ▼
SafetySupervisor → Projector / Executor / Verifier
  │
  ▼
mcp:result held in memory, keyed for idempotent retry
  │
  ├─ phone still up → result on the originating SSE stream (progress lives there)
  └─ phone socket dropped → typed device_disconnected within the client timeout
```

Long actions (`run_task`, a confirmation that outlives the client budget) return a handle. `get_task_status` polls. The official MCP tasks extension can layer on later for clients that adopt it. Do not hold a POST open for a human.

`run_task`, `stop_task`, and `get_task_status` are hidden in the nearby tool filter and delivered here, as an on-phone loop with a provider key on the phone. The relay does not call the model.

FCM is a wake hint for this topology only. Check `RemoteMessage.getPriority()` and fall back to a user-visible notification if the system downgraded it. FCM does not carry tool payloads.

### State management

| State | Where it lives | Lifetime |
|-------|----------------|----------|
| Tool schemas, queue, ownership tokens | Node process (hub or relay) | Process |
| Bound device identities | `~/.fsb/bridge-auth.json` (nearby) or relay binding store (remote) | 60 days or until revoke / wipe / cache clear |
| `eN` ref table | Phone memory | Session. Not persisted. |
| Accessibility node objects | Phone, refreshed before each action | One delivery |
| Session recording | Phone. Messaging bodies stripped at write. | Until parity retention rules; nearby already strips bodies |
| Vault secrets | Android Keystore. Biometric unlock. | Until the user deletes them. Never on the socket. |
| Screenshots | Laptop `~/.fsb/screenshots` in topology C. In-memory only on the relay. | 7 days on disk. Call duration on the relay. |
| Idempotency replies | Relay memory | Short TTL. Long enough for one client retry, not for a log. |
| OAuth tokens | Relay, issued for this resource only | Token expiry. Not a session cookie. Not the showcase hash key. |

### Key data flows

1. **Snapshot:** `getWindows()` → projector (role map, region buckets, `## Keyboard` as one line, 12,000-character default budget) → datamark wrapper → `mcp:result`. Password nodes are masked before the wrapper.
2. **Action:** resolve `eN` (generation map, then locator re-walk, else `refStale`) → safety gate → accessibility action, gesture only as fallback → bounded idle wait → tree diff → `change_report`. Foreground package change sets `url` and `cross_origin: true`.
3. **Pairing, nearby:** installer prints a 60-second QR → phone scans → device socket authenticates → hub writes `fsb-device://<id>` into the bound-identity list → only then does forward traffic flow.
4. **Pairing, remote:** human completes OAuth consent on the relay → relay shows a 60-second device-bind QR or code → phone exchanges it for a device credential → outbound `/device` socket. The MCP client never sees the device credential.
5. **Refusal:** supervisor returns a typed error. The overlay shows the same reason. The model does not get a blank snapshot.
6. **Kill switch:** notification action (required) and volume chord (same unbind path, if key events arrive) revoke the session token and disable the service. No screen required for the notification action.

## Suggested build order

Owner slices 0–4 stay one milestone. Standard granularity wants about 5–8 phases with several plans each. Split into seven phases. Do not drop a slice to make a phase smaller. Do not add an eighth phase for design, distribution paperwork, or the dumb-pipe.

Sequential. Each phase's entry gate is the previous phase's exit, plus the rows below.

| Roadmap phase | Owner slice | Outcome | Depends on |
|---------------|-------------|---------|------------|
| 1. Measurement spike | 0 | `spike/MEASUREMENTS.md`: tokens, fidelity, latency per framework, ref stability on a RecyclerView scroll-and-return. Fixtures exported. Spike not on the install path. | Nothing in this repo |
| 2. Hub seam | 1, desktop half | Cloned server. `fsb-device://` origin, bound-identity list, `deviceClients`, `device` field, device capability on `relay:hello`, auth-before-forward, LAN inject, `--phone` tool filter and wording. Loopback constructor check still throws. Fake-socket tests. No phone required. | Phase 1 table, so a grammar change is known before tool-result fixtures freeze. The seam itself does not depend on the grammar. |
| 3. Nearby phone | 1, Android half | Design-first shell, safety rails, QR pairing, projector, executor, verifier, screenshot fallback, `adb install` + `adb reverse`, cross-app task over stdio. | Phase 2 protocol. Phase 1 table before the projector is committed. |
| 4. Remote phone | 2 | Same task from a remote MCP client through `fsb-server`. Both wire shapes. OAuth resource server. `/device` socket. `run_task` handle. `device_disconnected`. No persisted screen content. No new Fly app. | Phase 3 phone, because the relay reuses the bridge client and the safety supervisor. A second phone stack is a fork. |
| 5. Vault, triggers, memory | 3, first half | Keystore vault behind the existing vault message types. `live-observe` triggers. Package-keyed memory and a dozen guides. | Phase 3 envelope. Phase 4 so the same fills and triggers are checked on the relay, not only on loopback. |
| 6. Capabilities, replay, classifier | 3, second half | Intent / deep-link / `RemoteInput` catalog in the existing descriptor shape. Replay with one on-phone approval card. Measured classifier replacing the phase-3 hook. Datamark extended to memory and replay results. | Phase 5 stores (replay reads sessions; classifier reads trees the projector already datamarks). |
| 7. Distribution record | 4 | Signed release APK. `install --phone` documented as the default. Country note. Play-SKU decision written down and not built. | A shippable nearby phone (phase 3) at minimum; the record covers the whole milestone, so it is last. |

### What must be true before each later slice

**Before phase 2 (hub seam)**

- The spike table exists, including whether hashed refs survive a scroll-and-return. If the grammar must change, that change is written in `spike/MEASUREMENTS.md` before any Kotlin projector and before tool-result fixtures claim a snapshot shape.
- The clone pin is `fullselfbrowsing/FSB` `main` at `39dc1941b3bfc28ce796c2fc23470765ae4c55e8` (or a later main the implementer re-pins in `UPSTREAM.md`). SDK stays `1.29.0` in this phase. An SDK 2.0 bump is phase 4 work; nearby clients fall back if the server does not speak 2026-07-28.

**Before phase 3 (nearby phone)**

- A fake device socket can authenticate, receive a stamped `device` field, and be refused all forward traffic when the secret is wrong.
- `new WebSocketBridge({ host: '0.0.0.0' })` still throws `BRIDGE_NON_LOOPBACK_BIND`.
- LAN inject is a separate listener. If it is incomplete, `adb reverse` is still the path phase 3 must ship; the listener is not cut from the milestone, it is finished in this phase or the next plan of phase 2.
- Design tokens are copied from `while-we-were-here` at `ca78f6fba74782114304987cebe52c1cae3b08fd` into `design/tokens/` before the first Activity. The first plan of phase 3 is the theme, consent screen, overlay badge, foreground notification, and kill-switch notification. Projector plans come after that plan, not before.

**Before phase 4 (remote)**

- A coding agent has completed a cross-app task on topology C (launcher → messaging → calendar, or the closest task the available emulator can run). Device-side time is not the story; the round trip is.
- Safety rails refuse a no-go package with a typed error, pause on touch, and mask password nodes. The classifier hook can flag at least one fixture screen.
- The bridge client can be pointed at a URL. Phase 4 changes the URL and the credential, not the dispatcher.
- `deploy/fsb-server/MOUNT.md` names `/mcp`, `/device`, `/.well-known/oauth-protected-resource`, `/oauth/*`, `/phone`, and explicitly forbids `/ws`, `/api/pair`, `/dashboard`, and writes to `/data`.
- A local `fsb-mcp-server relay` harness listens on loopback for tests. That harness is not a Fly app and is not described as one.

**Before phase 5 (vault, triggers, memory)**

- Both topologies can round-trip a snapshot and an action with the same phone build.
- The relay test proves an in-flight call becomes `device_disconnected` when the socket drops, and a retry with the same idempotency handle does not tap twice.
- Tool descriptions state that the relay operator can see trees and screenshots and that nothing is persisted.
- No vault message type is wired to a stub that returns fake credentials. Absent vault is an honest "not unlocked / none saved," not a success with empty secrets.

**Before phase 6 (capabilities, replay, classifier)**

- Vault fills happen on the phone after biometric unlock. A test asserts the socket payload has ids and masked metadata only.
- Triggers fire from `TYPE_WINDOW_CONTENT_CHANGED` in `live-observe` mode. `refresh-poll` is not implemented and not advertised.
- Memory is keyed by package. The web catalog is not copied in as if it were phone capabilities.

**Before phase 7 (distribution)**

- Nearby install path works: signed APK, `install --phone`, QR, service enablement documented, including the Restricted Settings tap where ADB was not used.
- Remote path is either demonstrated or explicitly logged as blocked on a missing Fly credential / physical device, with the mount notes still complete. A missing owner credential does not delete the phase.
- Play-SKU text is a decision record. No Play module, no `isAccessibilityTool`, no scripted-SKU code.

### Plan grain inside the large phases

Phase 3 is the phase most likely to be under-split. Plans, in order, not extra phases:

1. `Theme.Fsb` from product and overlay tokens. Consent screen. Bound badge. Agent-acting state. Persistent notification. Kill-switch action.
2. SafetySupervisor, no-go list, self-disable, pause-on-touch, confirmation sheet, datamark, password mask. Notification kill switch unbinds.
3. BridgeClient against the phase-2 hub. QR scan. Auth-before-any-forward. 25-second ping.
4. Projector, ref table, executor, fallback IME, verifier, mechanical screenshot fallback. Fixtures from `spike/`, not a live dependency on `spike/`.
5. `install --phone` (`adb install`, `adb reverse`, QR on the terminal). Cross-app exit task.

Phase 4 plans, in order:

1. `PhoneRelay` + `DeviceHub` with fake phone sockets. Idempotency. `device_disconnected`. Loopback hub class untouched.
2. Both MCP wire shapes and the OAuth resource server, local harness only.
3. Phone outbound `/device` socket, `specialUse` foreground service in the accessibility process, FCM wake with priority check.
4. `run_task` / `get_task_status` on the phone. Tools unhidden only when the peer is a relay device.
5. `/phone` revocation page, product tokens, and `remotes[]` in `server.json`. Mount notes. No production deploy by this run.

Phase 6 must leave the capability catalog shaped so a later AppFunctions backing can replace intent execution without a new descriptor format. Do not call `EXECUTE_APP_FUNCTIONS`. It is not granted to this app.

## Scaling Considerations

This milestone is one person, one phone, a handful of local MCP clients. Do not design for a million users. Do not add a queue service, a device fleet database, or a second region.

| Scale | Architecture adjustments |
|-------|--------------------------|
| 1 user, 1 phone, stdio clients | In-process maps. Loopback hub. This is the product. |
| Same user, remote, one Fly machine (256 MB, shared CPU) | In-memory relay. JPEG capped near 720 px and well under the showcase per-message cap. No screenshot writes to `/data`. One phone socket. |
| A few bound phones on one hub | `deviceClients` map already. Ownership cap stays 8 agents, not 8 phones. Do not conflate the two. |
| More than that | Out of milestone. The first real limit is the 256 MB Fly machine if someone buffers trees, not connection count. |

### Scaling priorities

1. **First bottleneck:** the accessibility walk and gesture dispatch on the phone's main thread. The projector must not block the binder thread long enough to drop events. Measure in the spike; keep the Kotlin walk off the UI thread if the table shows jank. This is a correctness issue, not a scale issue.
2. **Second bottleneck:** Fly memory if the relay retains screenshots or idempotency bodies. Fix by not retaining them. Do not scale the machine to hide a persistence bug the threat model forbids.
3. **Not a bottleneck:** MCP client count on stdio. The existing hub already relays extra local processes. Leave that topology alone.

## Anti-Patterns

### Anti-Pattern 1: Relax the loopback bind

**What people do:** Pass `0.0.0.0` or a LAN address into `WebSocketBridge` so the phone can connect without `adb reverse`.
**Why it's wrong:** The constructor exists to throw `BRIDGE_NON_LOOPBACK_BIND`. Deleting the check makes every local MCP process a network service. The Host allow-list would have to grow with it, and device sockets would be reachable by anything on the LAN before the auth work is done.
**Do this instead:** `adb reverse` for the cable path. A separate listener that injects an authenticated socket for the LAN path. The hub bind line does not change.

### Anti-Pattern 2: Reuse `/ws`, `/api/pair`, or `/dashboard`

**What people do:** Point the phone at the showcase WebSocket because it already exists on `fsb-server`.
**Why it's wrong:** `/ws` is a hash-key dashboard socket with a PhantomStream handler. PR #173 retires that dashboard and turns `/ws` into a legacy sink. Phone traffic there mixes screen contents into a path that was built for a different product and is being deleted.
**Do this instead:** New paths on the same process. `/device` for the phone. `/mcp` for clients. `/phone` for revocation. No writes to `fsb-data.db`.

### Anti-Pattern 3: Replace the Fly process

**What people do:** Add a `fly.toml` in this repo with `app = 'fsb-android'` or deploy `fsb-mcp-server relay` as the only process of `fsb-server`.
**Why it's wrong:** A new app violates the lock. Replacing the existing process takes down the marketing site, telemetry, and the DB-IP volume mount. The machine is 256 MB and already runs the showcase.
**Do this instead:** A library plus `MOUNT.md`. Local harness on loopback for tests. The owner mounts and deploys after testing. This run does not.

### Anti-Pattern 4: Ship the mirror page

**What people do:** Leave the ARIA mirror in the loop because unmodified FSB already drives it.
**Why it's wrong:** It adds a hop, requires desktop Chrome, and measures the page's MutationObserver rather than the phone. The spike's job is a table, then the Kotlin projector.
**Do this instead:** `spike/` produces `MEASUREMENTS.md` and fixture JSON. `android/` and `vendor/fsb/` do not import it.

### Anti-Pattern 5: A second protocol, or a stub that pretends

**What people do:** Invent phone-specific tool names, or register `hover` / `execute_js` and return a fake success.
**Why it's wrong:** The agent skill and the queue metadata are the contract. A fake success teaches the model to call a tool that cannot work.
**Do this instead:** Hide the ten None tools when the peer advertises `device`. The phone still rejects unknown types. `run_task` stays hidden until phase 4, then it is real.

### Anti-Pattern 6: Secrets, approvals, or empty trees on the wire

**What people do:** Send the Keystore password to the hub "just to fill," let the model pass `confirmed: true`, or return an empty snapshot for a no-go app.
**Why it's wrong:** The vault boundary is "raw secrets never traverse the WebSocket." A model-supplied confirmation is not a human. An empty tree looks like a page with nothing to click.
**Do this instead:** Ids and masked metadata only. On-phone prompts. Typed refusals.

### Anti-Pattern 7: Material first, brand later

**What people do:** Generate a default Compose theme and plan a visual pass at the end.
**Why it's wrong:** The owner locked PR #173 as a constraint on the first screen. A late pass will not match the overlay orange, the 248px pill, or the near-black dark theme, and it will ship.
**Do this instead:** Map tokens in the first Android plan. Overlay accent `#ff8c00`. Product accent `#ff6b35`. They are not interchangeable.

### Anti-Pattern 8: A bridge process beside the accessibility service

**What people do:** Put the WebSocket in `:bridge` so networking crashes do not kill the service, and declare `dataSync` because it is the familiar foreground type.
**Why it's wrong:** The system keeps the accessibility service alive; a side process is what OEMs kill. `dataSync` is capped (6 hours in 24 on Android 15) and cannot be the long-lived socket. `connectedDevice` is the wrong label too: the platform docs require a Bluetooth, NFC, IR, USB, or network-state permission and describe external-device interaction, not a cloud WebSocket.
**Do this instead:** Socket inside the accessibility process. Foreground type `specialUse`, with a manifest property that says the service holds the user-paired agent socket. Persistent notification is the indicator, not a workaround. `connectedDevice` is the locked alternative only if a qualifying permission is honest; do not declare `CHANGE_NETWORK_STATE` as a pretext.

### Anti-Pattern 9: Trust the client to name the device

**What people do:** Let the model pass `device`, or let the phone pick its id on every reconnect without a binding.
**Why it's wrong:** That is how one agent drives another person's phone, and how a retry retargets.
**Do this instead:** Server-stamped `device` from agent scope. Binding created by the QR exchange. Relay checks the OAuth device claim against the phone credential.

## Integration Points

### External services

| Service | Integration pattern | Notes |
|---------|---------------------|-------|
| `adb` | `install --phone` shells out. `adb reverse tcp:7225 tcp:7225`. Wireless debugging is still topology C. | Needs developer options. Document that. Do not require it at runtime after install. |
| Accessibility API | `getWindows()`, `dispatchGesture`, `takeScreenshot`, global actions, optional `FLAG_INPUT_METHOD_EDITOR` on API 33+. | minSdk 30 so `takeScreenshot` exists. Flag the IME editor flag only when the SDK has it. Never `isAccessibilityTool`. |
| Android Keystore / BiometricPrompt | Phase 5. Fill stays on-device. | Replaces the extension's PIN-derived AES-GCM. Not a port of the KDBX file. |
| Fly app `fsb-server` | Mount new routes on the existing process. `fsb-server.fly.dev`, also `full-selfbrowsing.com`. | No new app. No `fly deploy` in this run. Do not touch `/ws`. |
| MCP clients | stdio for nearby. Streamable HTTP, both shapes, for remote. | Nearby: no OAuth. Remote: resource server. SDK 2.0 upgrade waits for phase 4. |
| FCM | Phase 4 wake hint only. | Priority check. Downgrade falls back to a visible notification. Not a tool channel. |
| PR #173 design system | Copy tokens from `while-we-were-here` @ `ca78f6fb`. | Branch is open. Designs are final. Main does not contain `design-system/`. |
| OAuth authorization server | Embedded on the relay. PKCE S256, RFC 9728, RFC 8707 audience. | Not the showcase hash key. CIMD if the AS advertises it, otherwise DCR, plus a pre-registered client as the third path. |

### Internal boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| Agent ↔ hub | stdio MCP | Hub is the only process that knows the phone exists, besides the installer. |
| Hub ↔ phone | `{id, type, payload}` WebSocket, optional `device` stamped by the hub | Auth before any forward. 25s ping. |
| LAN listener ↔ hub | In-process `injectAuthenticatedDevice` | No MCP on the LAN socket. |
| Relay ↔ phone | Same envelope on `/device` | Different credential, different URL, same client class. |
| Relay ↔ MCP client | Streamable HTTP | Both shapes. Progress on the originating stream. |
| BridgeClient ↔ SafetySupervisor | In-process call | The only legal path to the executor. |
| Projector ↔ Executor | Ref table in phone memory | Executor does not re-parse markdown. |
| Node vault tools ↔ phone vault | `mcp:list-credentials`, `mcp:fill-credential`, payment twins | Metadata only on the wire. |
| Spike ↔ product | A markdown table and JSON fixtures | No code import. |
| This repo ↔ `fullselfbrowsing/FSB` | Read-only pin | Owner migrates after testing. No PR from this run. |

## Sources

- `.planning/sources/architecture.md` and `.planning/PROJECT.md` — locked topology, tool split, safety rails, phase intent. HIGH (local spec).
- `mcp/src/bridge.ts` on `main` @ `39dc1941` — loopback constructor, Host allow-list, `chrome-extension:` origin parser, single `extensionClient`, `extension_replaced`. HIGH. https://github.com/fullselfbrowsing/FSB/blob/main/mcp/src/bridge.ts
- `mcp/src/types.ts` on `main` — `MCPMessage` has no `device`; `BridgeCapability` is `'agent-spawn'` only. HIGH. https://github.com/fullselfbrowsing/FSB/blob/main/mcp/src/types.ts
- `mcp/src/bridge-auth.ts` on `main` — single `allowedExtensionOrigin`, `fsb-auth.` subprotocol, 0600 `~/.fsb/bridge-auth.json`. HIGH. https://github.com/fullselfbrowsing/FSB/blob/main/mcp/src/bridge-auth.ts
- `mcp/package.json` on `main` — `fsb-mcp-server@0.11.5`, SDK `1.29.0`, build reaches `../scripts` and `../extension/ai/tool-definitions.js`. HIGH. https://github.com/fullselfbrowsing/FSB/blob/main/mcp/package.json
- `fly.toml` and `showcase/server/server.js` on `main` — app `fsb-server`, port 3847, 256 MB, `/data` volume, upgrade only on `/ws`. HIGH. https://github.com/fullselfbrowsing/FSB/blob/main/fly.toml
- `showcase/server/src/routes/pair.js` on `main` — 60-second one-time token, consume-on-use. Pattern to copy locally, not a path to call. HIGH. https://github.com/fullselfbrowsing/FSB/blob/main/showcase/server/src/routes/pair.js
- PR #173, branch `while-we-were-here` @ `ca78f6fb` — design system, product and overlay tokens, dashboard retirement. HIGH for token values. https://github.com/fullselfbrowsing/FSB/pull/173
- `design-system/tokens/product-surface.css`, `overlay.css`, `foundations/color.md`, `foundations/typography.md` on that branch. HIGH. https://github.com/fullselfbrowsing/FSB/tree/while-we-were-here/design-system
- Android foreground service types — `specialUse` vs `connectedDevice` vs `dataSync`. HIGH that `dataSync` is the wrong type. MEDIUM on preferring `specialUse` over `connectedDevice`; the lock allows either, and the official `connectedDevice` prerequisites do not match a cloud socket. https://developer.android.com/develop/background-work/services/fg-service-types
- Locked architecture note on client timeouts (Codex 60s, hosted Claude ~300s, Claude Code progress resets). MEDIUM as cited from the spec; not re-measured against each client in this pass.

---
*Architecture research for: FSB for Android*
*Researched: 2026-12-01*
