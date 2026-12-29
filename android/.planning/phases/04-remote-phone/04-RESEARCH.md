# Phase 4: Remote phone - Research

**Researched:** 2026-12-01
**Domain:** Terminated MCP relay mounted on the existing Express 4 process of Fly app `fsb-server`, plus the phone consent and long-action surface
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** The relay is added to the existing Express 4 app that already runs as `fsb-server`. No second `fly.toml` app name. No `fly deploy` in this run. A missing Fly credential is a logged gap.
- **D-02:** The phone still speaks `{id, type, payload}` on an outbound WebSocket. It is not an MCP peer. The MCP client hits HTTPS. One endpoint serves legacy Streamable HTTP and the 2026-07-28 stateless shape, modern-first.
- **D-03:** The relay does not persist trees, screenshots, or message bodies. It does not write screen content to `/data`. Logs from the harness contain no snapshot body and no image bytes.
- **D-04:** OAuth 2.1 resource server on that same process. PKCE S256. Protected-resource metadata. Audience binding. User consent on every connection. No `client_credentials`. Tokens not issued for this server are rejected. A session cookie is not authentication.
- **D-05:** The phone's device credential is not the client's MCP access token. Raw secrets still do not cross the socket.
- **D-06:** `run_task`, `stop_task`, and `get_task_status` are advertised only on the remote surface. Nearby-only stdio keeps them hidden and does not fake them. `run_task` returns a handle. A retry of the same handle returns the stored result and does not gesture twice.
- **D-07:** A dropped phone socket fails the in-flight call with `device_disconnected` inside the client timeout.
- **D-08:** The outbound socket stays in the accessibility-service process. Foreground type stays `connectedDevice`. Never `dataSync`. Never `isAccessibilityTool`.
- **D-09:** The consent screen names the remote agent. It reuses the Phase 3 tokens. Product accent `#ff6b35`. Overlay accent `#ff8c00`. No Material You.
- **D-10:** FCM, if present, checks priority and falls back to a visible notification. It does not carry tool payloads. A missing FCM setup is a logged gap, not a fake wake.

### Claude's Discretion
- How the local relay harness stands in for Fly, as long as it speaks the same envelope and does not deploy.
- The shape of the connected-agents page, as long as it lists bindings and can revoke one, and uses the existing tokens.

### Deferred Ideas (OUT OF SCOPE)
- Keystore vault, live-observe triggers, and package-keyed memory — Phase 5.
- A Play listing, `isAccessibilityTool`, and a new Fly app — out of the milestone.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| RD-REMOTE | Same task through existing `fsb-server`. No new Fly app. No deploy. Missing credential logged. | Mount table and harness. Fly CLI is authenticated here; that is not permission to deploy. `adb` is absent, so a live phone demo is a logged gap. |
| RD-OAUTH | OAuth 2.1 resource server: PKCE S256, PRM, audience, consent every connection, no `client_credentials`. Foreign tokens rejected. | `oidc-provider@9.16.0` on the same Express 4 process. No tree fact blocks it. |
| RD-WIRES | One endpoint, legacy Streamable HTTP and 2026-07-28, modern-first. | `isLegacyRequest` in front of `createMcpHandler({ legacy: 'reject' })`. v2 packages stay out of `vendor/fsb/mcp`. |
| RD-DISCONNECT | Dropped socket fails in-flight call with `device_disconnected` inside the client timeout. | Resolve on socket `close`. Do not reuse the browser autopilot reconnect grace. |
| RD-IDEMPOTENT | Retry of the same handle returns the stored result and does not gesture again. | In-memory map keyed by binding plus handle. Never by arguments. |
| RD-LONGACTION | `run_task` / `stop_task` / `get_task_status` real on the relay, hidden not faked on nearby stdio. | New remote registration. Do not call `registerAutopilotTools`. Nearby filter stays. |
| RD-FGS | Socket in the accessibility process. `connectedDevice`, or `specialUse` only if a device rejects it. Never `dataSync`. | Manifest already correct. Keep it. Do not add `android:process`. |
| RD-FCM | Priority check, visible-notification fallback, no tool payloads. | Unit-test the decision. Missing Firebase setup is a logged gap. |
| RD-DASHBOARD | Connected-agents page lists bindings and can revoke one. QR when that surface exists. | `GET /phone`. Not `/dashboard`. |
| RD-DIRECTORY | `server.json` `remotes[]` plus tool annotations. Acceptance is not an exit. | One `streamable-http` remote. `title` plus `readOnlyHint` or `destructiveHint` on every remote tool. |
| RD-DUMBPIPE-DOC | Dumb-pipe is a short document, not a build. | `docs/hardening/dumb-pipe.md` only. |
| TOOL-A16 | `run_task` starts an on-phone loop and returns a handle. Hidden until this phase. | Immediate handle. Relay does not call a model. |
| TOOL-A17 | `stop_task` stops that loop. Hidden until this phase. | Address the handle. Nearby stays `TOOL_ABSENT`. |
| TOOL-A18 | `get_task_status` reports the handle. Hidden until this phase. | Poll. Do not hold the POST open. |
</phase_requirements>

## Summary

Phase 4 adds a terminated relay beside the Express 4 process that already is `fsb-server`. It does not create an app, does not `fly deploy`, and does not copy `showcase/server` into this repo. The phone remains an `{id, type, payload}` client on an outbound WebSocket. MCP clients hit `POST /mcp` over HTTPS. The local harness is the proof. A live cellular run is a logged gap when `adb` or a phone is absent.

`oidc-provider@9.16.0` can do the locked OAuth job on that same process. The tree has no fact that blocks it. Discovery hardcodes `code_challenge_methods_supported: ["S256"]`. Enabling `features.clientIdMetadataDocument` sets `client_id_metadata_document_supported: true`. The default `clientAuthMethods` already includes `none`. `features.clientCredentials` defaults to disabled. Express mounting at `/oauth` is a documented one-liner. Do not switch to `@modelcontextprotocol/server-legacy`.

The v2 MCP packages are a front door in a separate package. They must not be added to `vendor/fsb/mcp/package.json`, and the stdio clone stays on `@modelcontextprotocol/sdk@1.29.0`. The clone's `startHttpServer` is the wrong door: it refuses a non-loopback bind and any `Origin`.

**Primary recommendation:** Mount new paths on a local Express 4 harness that records the same delta `MOUNT.md` will name for the existing process. Use `oidc-provider@9.16.0` as the authorization server and `@modelcontextprotocol/express@2.0.2` as the resource-server gate. Keep nearby stdio hiding `run_task`, `stop_task`, and `get_task_status`.

## Project Constraints (from CLAUDE.md)

- All code stays in this repository. Do not push or open a PR against `fullselfbrowsing/FSB`.
- Reuse the envelope, tool names, queue, and ownership. Do not invent a second agent protocol.
- The loopback hub stays loopback-only. Do not bind `WebSocketBridge` off loopback for the relay.
- Sideload and ADB only. No Play submission. No `isAccessibilityTool`.
- Raw secrets never cross the WebSocket. The model sees ids and masked metadata only.
- PR #173 tokens are the visual source. Product accent `#ff6b35`. Overlay accent `#ff8c00`. No Material You.
- Relay host is `fsb-server` only. This run does not `fly deploy` and does not create a Fly app.
- Tests sit beside the code. No TDD gate. No Jest or Vitest in the clone.
- No `Co-Authored-By` trailer.
- A missing Pixel, Samsung, logged-in app, or Fly credential is a logged gap, not a deleted requirement.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| MCP tool call from a remote client | API / Backend | — | HTTPS resource server on the existing Node process. The phone is not an MCP peer. |
| OAuth consent and token issue | API / Backend | Browser / Client | Authorization server on the same process. The browser only renders consent. A session cookie does not authenticate `/mcp`. |
| Phone socket and gestures | Browser / Client stand-in: the phone app | API / Backend | The phone holds the outbound socket and performs gestures. The relay forwards and fails the call. It does not gesture. |
| Idempotency and `device_disconnected` | API / Backend | — | The relay owns the in-flight map. The phone must not replay a gesture on reconnect. |
| `run_task` loop | Phone app | API / Backend | The relay returns a handle. The loop, if any, runs on the phone. The relay does not call a model. |
| Connected-agents page | API / Backend | Browser / Client | `GET /phone` on the relay. Not the Android consent screen and not `/dashboard`. |
| Remote-agent consent copy | Phone app | — | Same `ConsentActivity`. Nearby copy stays. |
| `server.json` `remotes[]` | CDN / Static metadata | — | A file in the vendored package. Not a registry submission. |
| Dumb-pipe | — | — | A document only. No tier implements it. |

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `oidc-provider` | 9.16.0 | Authorization server on the existing process | Locked. Published 2026-12-01. Express 4 mount, PKCE S256-only discovery, CIMD, resource indicators. `[VERIFIED: npm registry]` `[CITED: https://oidc-provider.dev/getting-started/mounting/]` |
| `@modelcontextprotocol/server` | 2.4.0 | `createMcpHandler`, `isLegacyRequest` | Current registry version. Front door only. `[VERIFIED: npm registry]` `[CITED: https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients]` |
| `@modelcontextprotocol/node` | 2.1.2 | `toNodeHandler`, `toWebRequest`, `NodeStreamableHTTPServerTransport` | Peer is `server@^2.4.0`. Not version 2.4.0. `[VERIFIED: npm registry]` `[CITED: https://ts.sdk.modelcontextprotocol.io/v2/serving/express.html]` |
| `@modelcontextprotocol/express` | 2.0.2 | `requireBearerAuth`, `mcpAuthMetadataRouter` | Peer allows Express `^4.18 \|\| ^5` and `server@^2.3`. `expectedResource` requires 2.0.2. `[VERIFIED: npm registry]` `[CITED: https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization]` |
| `express` | 4.22.3 | Local harness only | Latest 4.x. The live app is `express@^4.21.0`. Do not install Express 5.3.0. `[VERIFIED: npm registry]` `[CITED: https://github.com/fullselfbrowsing/FSB/blob/39dc1941b3bfc28ce796c2fc23470765ae4c55e8/showcase/server/package.json]` |
| `ws` | 8.19.0 | Device socket in the harness | Matches the live server and the clone. Do not bump the clone. `[VERIFIED: npm registry]` |
| `zod` | 4.6.7 | v2 tool schemas in the relay package only | v2 examples import `zod/v4`. The clone stays on `zod@3.25.76`. `[VERIFIED: npm registry]` `[CITED: https://ts.sdk.modelcontextprotocol.io/v2/servers/tools]` |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@modelcontextprotocol/sdk` | 1.29.0 exact, already in the clone | Nearby stdio and the clone's tool runtime | Do not add it to the relay package. Do not bump it. |
| Vendored product CSS | already in `design/fsb/tokens/product-surface.css` | `/phone` and the OAuth consent page | Do not load Google Fonts. Do not use the library's default interaction HTML. |

### Do not install

| Package | Why |
|---------|-----|
| `@modelcontextprotocol/server-legacy` | npm deprecates it: use Streamable HTTP and a dedicated OAuth server. `[VERIFIED: npm registry]` |
| `jose` as a direct dependency | `oidc-provider` already depends on `jose@^6.2.17`. Issue opaque tokens and look them up in this provider. |
| `firebase-admin` / Play Services FCM as a required dependency | No `google-services.json`. A missing setup is a logged gap. |
| `better-sqlite3` in the harness | Would invite a write to `fsb-data.db`. |
| A second Fly SDK or `fly.toml` | Forbidden. |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `oidc-provider@9.16.0` | `@modelcontextprotocol/server-legacy` auth | Locked out. Deprecated, and the tree has no fact that makes oidc-provider fail. |
| v2 front door in a separate package | Codemod `vendor/fsb/mcp` to SDK 2 | Forbidden. Mixes Zod 4 into the stdio clone. |
| `createMcpHandler` default `legacy: 'stateless'` | Sessionful legacy arm | Default answers legacy GET/DELETE with 405. RD-WIRES needs the session GET stream. Route with `isLegacyRequest`. |
| Opaque tokens from this provider | JWT verified with a second `jose` import | Opaque lookup rejects tokens this server did not issue, which is the requirement. |

**Installation:** only inside `deploy/fsb-server/`. Do not add these to `vendor/fsb/mcp/package.json`. Do not create a root npm workspace that can hoist Zod 4 over the clone.

```bash
npm install express@4.22.3 oidc-provider@9.16.0 @modelcontextprotocol/server@2.4.0 @modelcontextprotocol/node@2.1.2 @modelcontextprotocol/express@2.0.2 ws@8.19.0 zod@4.6.7 --save-exact --ignore-scripts
```

**Version verification:** `npm view` on 2026-12-01. `oidc-provider` 9.16.0 modified `2026-12-01T08:34:34.481Z`. `@modelcontextprotocol/server` 2.4.0, `node` 2.1.2, `express` adapter 2.0.2. `express` latest overall is 5.3.0; 4.22.3 is the 4.x pin. `ws@8.19.0` exists; latest is 8.23.1 and is not the pin. None of these packages reported a `scripts.postinstall`.

## Package Legitimacy Audit

`slopcheck scan --pkg npm` on 2026-12-01. A first `slopcheck install` without `--ecosystem` queried PyPI and falsely marked the npm names `[SLOP]`. That run is void. The npm scan is the one that counts.

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| `oidc-provider` | npm | since 2016-04-27; 9.16.0 on 2026-12-01 | not queried | github.com/panva/node-oidc-provider | OK | Approved |
| `@modelcontextprotocol/server` | npm | current 2.4.0 | not queried | github.com/modelcontextprotocol/typescript-sdk | OK | Approved |
| `@modelcontextprotocol/node` | npm | current 2.1.2 | not queried | github.com/modelcontextprotocol/typescript-sdk | OK | Approved |
| `@modelcontextprotocol/express` | npm | current 2.0.2 | not queried | github.com/modelcontextprotocol/typescript-sdk | OK | Approved |
| `express` | npm | 4.22.3 current 4.x | not queried | github.com/expressjs/express | OK | Approved, pin 4.x |
| `ws` | npm | 8.19.0 exists | not queried | github.com/websockets/ws | OK | Approved at 8.19.0 |
| `zod` | npm | 4.6.7 published 2026-10-12 | not queried | github.com/colinhacks/zod | OK | Approved in the relay package only |

**Packages removed due to slopcheck [SLOP] verdict:** none. The PyPI false positives are not removals.
**Packages flagged as suspicious [SUS]:** none on the npm scan.

## Architecture Patterns

### System Architecture Diagram

```
Remote MCP client
  |  HTTPS POST /mcp
  |  Authorization: Bearer <access token issued for this resource>
  |  no session cookie, no hash key, no device secret
  v
Express 4 process (existing fsb-server, port 3847)
  |  requireBearerAuth -> 401 + WWW-Authenticate resource_metadata
  |  isLegacyRequest?
  |     yes -> sessionful 2025 arm (GET stream included)
  |     no  -> createMcpHandler({ legacy: 'reject' })   // modern-first
  |  audience must be this /mcp URL
  |  device claim must name a live binding
  v
DeviceHub                          (not WebSocketBridge, not /ws)
  |  outbound WSS /device
  |  device credential != MCP access token
  v
AccessibilityService process
  |  SafetySupervisor, then projector / executor
  v
mcp:result held in memory, keyed by handle
  |-- socket still up -> result on the originating response
  \-- socket closed   -> device_disconnected, no reconnect wait

OAuth browser ---- /oauth/* and consent ---- same process
Phone QR scan ---- wss://<allowlisted host>/device
Human -------- GET /phone (list, revoke, QR) ---- not /dashboard
```

### Where it mounts

The live process is `showcase/server/server.js` at `fullselfbrowsing/FSB` `39dc1941`. This run does not edit that file. `deploy/fsb-server/MOUNT.md` records the delta. The harness implements the same paths locally and does not copy the marketing server.

Verified on that file:

- One HTTP server, `PORT` default 3847, `trust proxy` 1, database `DB_PATH` defaulting to `fsb-data.db`, Fly env `DB_PATH=/data/fsb-data.db`.
- Routes already taken: `/api/auth`, `/api/pair`, `/api/telemetry`, `/api/public-stats`, `/api/jev`, marketing pages, client shells `/dashboard`, `/stats`, `/legal`.
- A final HTML 404 handles everything else. New routes mounted after that 404 never run.
- Upgrade accepts only `pathname === '/ws'`, then a hash-key query and a dashboard role. Every other upgrade, including `/device`, is `404` and destroyed.
- WebSocket `maxPayload` is `RELAY_PER_MESSAGE_LIMIT_BYTES + 1024`, and that constant is `1024 * 1024`. That cap belongs to PhantomStream. Do not share `setupWSHandler`.
- The request logger writes method, path, status, and duration. It does not log bodies. Do not extend it.

`fly.toml` at that SHA: `app = 'fsb-server'`, `primary_region = 'sjc'`, `internal_port = 3847`, `force_https = true`, one `app` process, 256 MB, volume `fsb_data` at `/data`. No second app name.

| Path | Who | Rule |
|------|-----|------|
| `POST /mcp`, plus legacy `GET` and `DELETE /mcp` | MCP clients | One endpoint. Modern-first. Bearer only. |
| `GET /.well-known/oauth-protected-resource` and `GET /.well-known/oauth-protected-resource/mcp` | MCP clients | RFC 9728. `resource` equals the MCP URL the client uses, path included. |
| `GET /.well-known/oauth-authorization-server` | Clients that probe the resource origin | Mirror of this issuer's metadata. Must not 404 into the showcase HTML 404. |
| `GET /.well-known/oauth-authorization-server/oauth` | RFC 8414 path insertion | Required because the issuer has a path. Rewrite into the provider. |
| `/oauth/*` | Browser and token client | `expressApp.use('/oauth', provider.callback())` before the 404. |
| WebSocket upgrade `/device` | Phone | Branch before the `/ws`-only reject. Device credential. No hash key. No PhantomStream handler. |
| `GET /phone` | Human | Bindings, revoke, and the 60-second QR when a bind is live. |

Forbidden, and the harness must fail a test if the phone relay is attached to them:

| Path or write | Why |
|---------------|-----|
| `/ws` | Hash-key dashboard socket. PR #173 retires it. Phone frames must not enter `setupWSHandler`. |
| `/api/pair` | Showcase pairing. Nearby pairing already has its own QR. Remote pairing is not this route. |
| `/dashboard` | Angular client shell. The connected-agents page is `/phone`. |
| Any write of a tree, screenshot, message body, or image bytes to `/data` or `fsb-data.db` | Locked. The volume stays the showcase's. |
| A second `fly.toml` `app` name | Locked. |
| `fly deploy`, `fly apps create`, `fly launch` | This run does not deploy. |

Mount order on the real process, when the owner applies `MOUNT.md`: well-known, `/oauth`, `/mcp`, and `/phone` before `express.static` and the HTML 404. The upgrade branch for `/device` is the first check inside the existing `upgrade` listener. Leave the `/ws` hash-key path unchanged after that branch.

Public resource URLs, allowlisted, not taken from an arbitrary `Host`:

- `https://fsb-server.fly.dev/mcp`
- `https://full-selfbrowsing.com/mcp`

Issuer for each is that origin plus `/oauth`. `authorization_servers[0]` is that issuer. Claude uses only the first entry. A local harness issuer is `http://127.0.0.1:<port>/oauth` and is not the `server.json` URL.

`new URL('https://host')` adds a trailing slash when there is no path. Pin the resource string as `https://<host>/mcp` with no extra slash, and compare the way `expectedResource` does: ignore one trailing slash and a fragment. `[CITED: https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization]`

### Recommended project structure

```
deploy/fsb-server/
├── package.json          # private. v2 + oidc-provider + express 4. No fly.toml.
├── MOUNT.md              # paths to add, paths forbidden, no second app name
├── src/harness.ts        # Express 4 stand-in. Binds 127.0.0.1. Does not call fly.
├── src/front-door.ts     # isLegacyRequest + createMcpHandler + requireBearerAuth
├── src/oauth.ts          # Provider, consent, audience, no client_credentials
└── test/                 # node:test. Disconnect, idempotency, 401, forbidden paths.

vendor/fsb/mcp/src/relay/
├── device-hub.ts         # Not a WebSocketBridge subclass. No v2 import.
├── idempotency.ts        # In-memory handle map. No disk.
└── dispatch.ts           # Plain JSON in, plain JSON out. No Zod 4 import.

docs/hardening/dumb-pipe.md   # short. not imported by android/ or vendor/fsb/

android/                      # consent name, relay QR purpose, long-action handlers
vendor/fsb/mcp/server.json    # add remotes[]. do not remove the stdio package entry
```

`vendor/fsb/mcp/src/http.ts` stays the loopback stdio companion. The relay does not call `startHttpServer`.

### Pattern 1: OAuth on the existing process

**What:** `oidc-provider` is the authorization server. `@modelcontextprotocol/express` is the resource server. Same process, different jobs. The phone never presents the access token.

**When to use:** Every remote `/mcp` request. Not topology C. Not the LAN listener.

**Configuration that satisfies D-04.** Defaults that look harmless do not.

| Knob | Set to | Why |
|------|--------|-----|
| `features.clientCredentials.enabled` | `false` | Default is already false. Set it so a later default cannot drift. `[CITED: https://oidc-provider.dev/configuration/features/client-credentials/]` |
| `pkce.required` | `() => true` | 9.16 forces PKCE for public clients only. Confidential clients are not forced. Claude always sends S256. `[CITED: https://oidc-provider.dev/configuration/pkce/]` |
| `code_challenge_methods_supported` | already `['S256']` in discovery | Do not add `plain`. There is no `pkce.methods` knob in 9.16. `[CITED: https://github.com/panva/node-oidc-provider/blob/v9.16.0/lib/actions/discovery.js]` |
| `features.resourceIndicators` | enabled, one resource | `getResourceServerInfo` must be replaced. The default throws `InvalidTarget`. Audience is the MCP URL. `[CITED: https://oidc-provider.dev/configuration/features/resource-indicators/]` |
| `features.userinfo.enabled` | `false` | Stops a token for the userinfo audience when `resource` is omitted. |
| `features.clientIdMetadataDocument` | `enabled: true`, `ack: 'draft-03'` | Discovery then sets `client_id_metadata_document_supported: true`. The ack value is the experiment version in `lib/helpers/features.js`. `[CITED: https://github.com/panva/node-oidc-provider/blob/v9.16.0/lib/helpers/features.js]` |
| `clientAuthMethods` | keep `none` in the list | Default already includes `none`. Claude selects CIMD only when both that flag and `none` are advertised. `[CITED: https://claude.com/docs/connectors/building/authentication]` |
| `features.registration.enabled` | `true` | Fallback if a client does not use CIMD. Not a substitute for consent. |
| `features.devInteractions.enabled` | `false` | Default is `true`, and it accepts any password. Forbidden on the mount the owner copies. |
| `loadExistingGrant` | `async () => undefined` | Default reloads a grant and skips consent. D-04 requires consent on every connection. `[CITED: https://oidc-provider.dev/configuration/interactions/]` |
| `findAccount` | a real function | The default logs that it must be changed. |
| `cookies.keys` | from the environment, not a committed secret | Cookie signing keys are not screen content and are not the MCP token. |
| Token format | opaque, this provider's store | A string this provider did not issue does not resolve. Do not import `jose`. |
| `allowFetch` | reject the issuer, the MCP resource URL, and any non-https URL | The library already rejects its own issuer. Still set the hook. CIMD fetch is an SSRF edge. |

Redirect URIs the authorization server must accept:

- `https://claude.ai/api/mcp/auth_callback` for hosted Claude
- loopback `http://127.0.0.1:<any port>/callback` and `http://localhost:<any port>/callback` for Claude Code, port-agnostic `[CITED: https://claude.com/docs/connectors/building/authentication]`

Consent page: name the client by the hostname of the CIMD `client_id`, not by the document's self-asserted `client_name`. Explicit confirm. Product tokens from `design/fsb/tokens/product-surface.css`. No Google Fonts. The library's default HTML imports Google Fonts; do not use it.

Resource-server gate, on `GET`, `POST`, and `DELETE /mcp`:

```typescript
// Source: https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization
const auth = requireBearerAuth({
  verifier,
  resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpServerUrl),
  expectedResource: mcpServerUrl,
});
```

`verifier` loads the opaque token from this provider. It sets `AuthInfo.resource` from the token's audience, `expiresAt` from `exp`, and `clientId` from the token. A miss, a wrong audience, a missing `exp`, a showcase hash key, a device secret, or a session cookie is `401 invalid_token` with `WWW-Authenticate` pointing at the protected-resource metadata. `expectedResource` is a no-op on `@modelcontextprotocol/express` older than 2.0.2. Pin 2.0.2.

Do not read `_session`, `_interaction`, or `_interaction_resume`. Those cookies authenticate the browser at the authorization server. They are not a Bearer token.

### Pattern 2: Both wire shapes, modern-first, SDK pin untouched

**What:** One `/mcp` route. `isLegacyRequest` is the classifier. Claim-less 2025 traffic, including `initialize` and the GET stream, goes to a sessionful arm. Everything else, including a malformed modern claim, goes to `createMcpHandler(factory, { legacy: 'reject' })`.

**When to use:** The relay front door only.

**Do not:** point the legacy arm at `vendor/fsb/mcp/src/http.ts`. That file calls `validateHttpBindHost` and rejects any `Origin`. Do not import `StreamableHTTPServerTransport` from `@modelcontextprotocol/sdk`. The legacy arm uses `NodeStreamableHTTPServerTransport` from `@modelcontextprotocol/node`, and the same factory as the modern arm, so the tool list cannot drift.

```typescript
// Source: https://github.com/modelcontextprotocol/typescript-sdk/blob/main/examples/legacy-routing/server.ts
const modern = createMcpHandler(factory, { legacy: 'reject' });
const modernNode = toNodeHandler(modern);

app.post('/mcp', auth, async (req, res) => {
  const probe = await toWebRequest(req, req.body);
  if (await isLegacyRequest(probe)) return handleLegacy(req, res);
  return modernNode(req, res, req.body);
});
app.get('/mcp', auth, (req, res) => void handleLegacy(req, res));
app.delete('/mcp', auth, (req, res) => void handleLegacy(req, res));
```

The live server already parses JSON in `createGlobalJsonParser`. Pass `req.body` into `toWebRequest`. Do not add a second parser that logs the body.

`createMcpExpressApp()` builds a new app with localhost DNS-rebinding checks. Do not replace the existing app with it. The public Host is not localhost. The harness uses `express()` 4.22.3 and binds `127.0.0.1`.

The factory registers tools on a v2 `McpServer` and calls `vendor/fsb/mcp/src/relay/dispatch.ts` with plain JSON. That file must not import `@modelcontextprotocol/server` or `zod/v4`. Node resolves the clone's `@modelcontextprotocol/sdk@1.29.0` from `vendor/fsb/mcp/node_modules` because resolution starts at the clone file. A root workspace that hoists Zod 4 breaks that. Do not create one.

### Pattern 3: Two handles, not one

**What:** The success criterion joins a dropped socket and a retry. Those are two keys. Do not collapse them, and do not key on arguments. Pitfall 11 forbids collapsing identical calls inside a time window.

| Handle | Who mints it | What a retry does |
|--------|--------------|-------------------|
| Invocation handle | `Idempotency-Key` header if the client sent one, otherwise the JSON-RPC `id` of that `tools/call` | Same binding + same handle returns the stored result and does not send another `mcp:*` frame. A new id with the same arguments is a new gesture. |
| Task handle | `run_task` returns it in the result, immediately | `get_task_status` and `stop_task` address it. A re-POST of the same invocation handle returns the same task handle and does not start a second loop. |

Store the map in process memory. TTL 5 minutes. Cap it (32 entries, drop oldest). Scope every key by the binding id. The stored value may be the tool result, including a JPEG, for that TTL only. It is never logged, never written to `/data`, and never written to `fsb-data.db`.

`device_disconnected` is the stored result when the phone socket closes before `mcp:result`. Shape:

```json
{ "success": false, "errorCode": "device_disconnected", "mayHaveExecuted": false }
```

`mayHaveExecuted` is true only if the gesture frame was already written to the socket. Either way, the retry of that handle does not write a second frame. Drop a late `mcp:result` whose id is no longer in flight.

Resolve on the socket `close` event. Do not wait for reconnect. Do not copy the 30-second reconnect grace or the `sw_evicted` path in `vendor/fsb/mcp/src/tools/autopilot.ts`. The tightest cited client budget is Codex `tool_timeout_sec` 60. Hosted Claude is about 300 seconds. Claude Code auto-backgrounds after 2 minutes. The test fails if the HTTP response is not finished within 5 seconds of `close`. That is inside every cited budget. Do not implement the wait as a 60-second timer. `[CITED: .planning/sources/architecture.md]`

Do not reuse `extension_not_connected` for this failure. Nearby wording stays. Remote failure is `device_disconnected`.

### Pattern 4: Long-action tools on one surface only

**What:** Nearby stdio keeps the current hide. The remote factory advertises the three tools and they do real work. They are not the browser autopilot.

Current nearby hide, leave it:

- `vendor/fsb/mcp/src/phone/tool-surface.ts` lists the three in `LATER_PHONE_TOOLS`. `isPhoneAdvertised` rejects them.
- `createRuntime({ phone: true })` skips registration. `phone-surface.test.ts` asserts that.
- `BridgeClient.handle` returns `TOOL_ABSENT` for `get_task_status` and for `SafetySupervisor.ABSENT_TOOLS`, which includes the three.
- `registerAutopilotTools` sends `mcp:start-automation` and waits up to 600 seconds for the Chrome extension's model loop. Do not register that function on the relay.

Remote surface:

- Add `isRemoteAdvertised`: phone allowlist plus the three names. Still excludes the ten hidden tools and the Phase 5–6 names.
- New `registerRemoteLongAction`. `run_task` sends one `mcp:start-task` frame and returns `{ handle }` on that response. It does not wait for the loop.
- `stop_task` and `get_task_status` take `handle`. Missing handle is a typed error, not a success.
- `createRuntime({ phone: true })` is unchanged. `createRuntime({ phone: true, remote: true })` is the only registration path for the three.
- Phone: a relay-purpose session may accept the three. A nearby session still returns `TOOL_ABSENT`. Do not weaken `BridgeClientTest` or `SafetySupervisorTest`.
- No provider key on the phone: status is `needs_provider`, the handle still exists, stop still works, and the result does not say the task completed. The relay does not call a model. Log the missing provider. Do not add an API key to the repo.
- Official MCP Tasks extension stays out. Do not advertise a `tasks` capability.

Every remote tool description includes this sentence, so the success criterion is a string check: "The operator of this relay can see trees and screenshots in memory for the duration of the call. Nothing is persisted."

Annotations on every remote tool: `title`, plus `readOnlyHint: true` for reads and `destructiveHint: true` for mutating tools. `get_task_status` is read-only. `run_task` and `stop_task` are not. Directory submission is not an exit. `[CITED: https://claude.com/docs/connectors/building/submission]`

`server.json` keeps the stdio `packages` entry and adds:

```json
"remotes": [
  { "type": "streamable-http", "url": "https://fsb-server.fly.dev/mcp" }
]
```

`[CITED: https://modelcontextprotocol.io/registry/remote-servers]` Do not publish the registry record in this phase.

### Pattern 5: Phone consent, socket, and FCM

**What:** The same consent screen names the remote agent when the bind is a relay bind. The socket stays where Phase 3 put it.

Nearby copy stays `ConsentCopy.agentLabel = "Nearby terminal"`. A relay bind passes the client display name, which is the hostname of the CIMD client id or the pre-registered client name, and the screen shows that name. Product accent stays `#ff6b35`. Overlay accent stays `#ff8c00`. `FsbTokens.dynamicColor` stays false.

`PairingPayload` currently accepts only `ws://127.0.0.1:7225` and `ws://localhost:7225`, purpose `fsb-device-pair`. Add purpose `fsb-device-relay`. Allow `wss://fsb-server.fly.dev/device` and `wss://full-selfbrowsing.com/device`, plus `ws://127.0.0.1:<port>/device` and `ws://localhost:<port>/device` for the harness. Reject cleartext to any other host. Reject a nearby QR on the relay dial and a relay QR on the hub dial. `network_security_config.xml` already allows cleartext only for `127.0.0.1` and `localhost`. Do not add the Fly host.

The QR carries a one-time token, a 60-second expiry, the dial URL, and the agent display name. It does not carry the MCP access token or the 60-day device secret. The secret is issued on exchange and stored in the existing app-private session file. Binding lasts 60 days or until revoke.

`AndroidManifest.xml` already sets `android:foregroundServiceType="connectedDevice"` on `PhoneAccessibilityService` and requests `FOREGROUND_SERVICE_CONNECTED_DEVICE`. There is no `android:process`. Keep that. `specialUse` is only the fallback if a device rejects `connectedDevice`, and it needs `android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE`. Do not add `dataSync`.

FCM: no Firebase config is in the app. Add a pure function the unit test can call: high priority may wake the socket; any other priority, or a missing Firebase app, shows a visible notification and does not pretend the socket was woken. The message carries no tool name, no args, and no snapshot. A missing `google-services.json` is a line in the gap log.

### Pattern 6: Connected-agents page

**What:** `GET /phone` lists bindings: device id, client display name, connected or not, expiry. One control revokes that binding and closes its `/device` socket. When a 60-second bind token is live, the page shows the QR. Product palette, hairline cards, no shadow at rest, sentence case, no emoji, no Material You, no site slate palette.

**When to use:** The human surface on the relay. Not the phone consent screen.

Serve the page from the harness with the vendored CSS. Do not mount it on `/dashboard`. Do not require the showcase Angular build.

### Pattern 7: Dumb-pipe document

**What:** `docs/hardening/dumb-pipe.md` states the alternative and why this phase does not build it. The phone is not the MCP server. Keys do not move to the phone. OAuth stays on the relay. No code imports the document.

### Anti-Patterns to Avoid

- **Reusing `startHttpServer` or `WebSocketBridge` on the public host.** The first rejects non-loopback. The second throws `BRIDGE_NON_LOOPBACK_BIND`, or would punch a hole if the check were deleted.
- **Holding `run_task` open for 600 seconds.** That is the browser autopilot. The client will cut it, and the retry will gesture twice unless the handle map exists.
- **Keying idempotency on tool name plus arguments.** A deliberate second tap is swallowed. A late retry of a different call can collide.
- **Waiting for the phone to reconnect before failing the call.** The 2026-07-28 transport does not redeliver a broken stream. `[CITED: .planning/sources/architecture.md]`
- **Accepting the oidc session cookie, the showcase hash key, or the device secret on `/mcp`.** Three different principals.
- **Logging `req.body`, the envelope payload, or a JPEG.** The existing logger is safe only if it stays path-and-status.
- **`createMcpExpressApp()` as the Fly process.** It is a new app, and its host check is for localhost.
- **`devInteractions`.** Any password works.
- **Default oidc HTML.** It loads Google Fonts, which the design source refuses.
- **Installing v2 packages inside `vendor/fsb/mcp`.** That is the codemod by another name.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| OAuth 2.1 authorization server | Custom `/authorize` and `/token` | `oidc-provider@9.16.0` | PKCE, audience, CIMD, discovery, and consent policy already exist. The tree does not block it. |
| Protected-resource metadata and 401 challenge | A handwritten `WWW-Authenticate` | `mcpAuthMetadataRouter` + `requireBearerAuth` from `@modelcontextprotocol/express@2.0.2` | Path-aware RFC 9728 URL, `expectedResource`, and expiry checks. 2.0.1 ignores `expectedResource`. |
| Dual MCP wire shapes | A classifier written from the changelog | `isLegacyRequest` + `createMcpHandler({ legacy: 'reject' })` | The predicate is the handler's own classifier. A copy will drift. |
| JWT verification library | Direct `jose` dependency | Opaque tokens in this provider | Foreign tokens fail the lookup. A second `jose` fights the provider's dependency. |
| Sessionful 2025 transport | `vendor/fsb/mcp/src/http.ts` | `NodeStreamableHTTPServerTransport` | The clone's HTTP server is loopback-only and SDK 1.29.0. |
| Idempotency by argument hash | A 30-second collapse window | Handle map | Pitfall 11. |
| Browser autopilot as `run_task` | `registerAutopilotTools` | `registerRemoteLongAction` | The browser tool waits 600 seconds and calls the extension's model. |
| Phone wake | A fake FCM success | Priority function plus a logged gap | D-10. |
| Connected-agents UI kit | A new Material theme | Vendored product tokens | D-09. RD-DESIGN already closed. |

**Key insight:** The relay is a mount and a fail-closed map. The protocol pieces already exist. The failures that matter are a second gesture, a stored screen, and a token that was not issued for this resource.

## Common Pitfalls

### Pitfall 1: The upgrade listener never reaches `/device`

**What goes wrong:** The phone connects and gets `404`. The plan then "fixes" it by using `/ws`.
**Why it happens:** `server.js` destroys every upgrade whose path is not `/ws`.
**How to avoid:** Branch on `/device` before that reject. Test that `/ws` still requires the hash key and that a device secret is rejected there.
**Warning signs:** A plan edits `setupWSHandler` or tells the phone to dial `/ws`.

### Pitfall 2: New routes land after the HTML 404

**What goes wrong:** `/mcp` and `/phone` return the showcase 404 page. OAuth discovery falls through to HTML.
**Why it happens:** The 404 middleware is registered before the new routes.
**How to avoid:** `MOUNT.md` names the insertion point: before static and before the 404. The harness has no marketing 404, but a test still asserts `/dashboard`, `/ws`, and `/api/pair` are not the phone relay.
**Warning signs:** A fetch of `/.well-known/oauth-protected-resource` returns `text/html`.

### Pitfall 3: Consent is skipped for a returning session

**What goes wrong:** The second connection issues a token without a prompt. D-04 fails.
**Why it happens:** Default `loadExistingGrant` finds the previous grant. Default consent checks only prompt when scopes are missing.
**How to avoid:** `loadExistingGrant` returns undefined. The consent check prompts unless this interaction already has a confirm result.
**Warning signs:** A test's second authorization request never hits the consent route.

### Pitfall 4: `pkce.required` left at the default

**What goes wrong:** A confidential client, including a DCR client with a secret, can authorize without S256.
**Why it happens:** 9.16's default returns false for non-public clients. Discovery still advertises only S256, which is not the same as requiring it.
**How to avoid:** `pkce.required` always returns true. Reject `code_challenge_method` other than `S256`.
**Warning signs:** A token request without a verifier succeeds.

### Pitfall 5: Audience taken from `Host`

**What goes wrong:** An arbitrary Host becomes `aud`. A token for one hostname is accepted on the other, or an internal `http://` URL is the audience.
**Why it happens:** `trust proxy` is 1, so `req.protocol` follows `X-Forwarded-Proto`. That is correct for Fly and wrong as an allowlist.
**How to avoid:** Allowlist the two public hosts. The harness allowlist is `127.0.0.1` and `localhost` only. Compare the resource URL with one trailing-slash tolerance.
**Warning signs:** `aud` has no path, or it is `http://fsb-server.fly.dev/mcp`.

### Pitfall 6: The retry waits, then taps again

**What goes wrong:** The call hangs until the client times out. The retry clicks a second time. Logs contain the snapshot.
**Why it happens:** The browser disconnect path waits 30 seconds and then asks for a task snapshot. A logger prints `req.body`.
**How to avoid:** Fail on `close` with `device_disconnected`. Store the result under the handle. Log only request id, tool name, package, duration, and error code.
**Warning signs:** The test's deadline is 60 seconds, or the log fixture contains `snapshot` or a JPEG magic byte.

### Pitfall 7: Nearby stdio starts advertising `run_task`

**What goes wrong:** Phase 3's hide regresses. A nearby client gets a fake or a real autopilot.
**Why it happens:** Someone removes the three names from `LATER_PHONE_TOOLS` or points the relay at `registerAutopilotTools`.
**How to avoid:** Keep the nearby test. Add a remote test. Phone `TOOL_ABSENT` stays the default unless the session purpose is `fsb-device-relay`.
**Warning signs:** `phone-surface.test.ts` is edited to expect `run_task` on `--phone`.

### Pitfall 8: v2 packages land in the clone

**What goes wrong:** The owner's migration diff includes a Zod 4 bump and an SDK bump.
**Why it happens:** One `package.json` feels simpler.
**How to avoid:** Relay dependencies live only in `deploy/fsb-server/package.json`. A test reads `vendor/fsb/mcp/package.json` and asserts the SDK pin is still `1.29.0` and that `@modelcontextprotocol/server` is absent.
**Warning signs:** `vendor/fsb/mcp/package-lock.json` changes for a reason other than nothing.

### Pitfall 9: `devInteractions` or default HTML ships

**What goes wrong:** Any username works, and the consent page loads Google Fonts.
**Why it happens:** Both are the library defaults.
**How to avoid:** `devInteractions.enabled: false`. Render consent from the product tokens. A test asserts the consent HTML does not contain `fonts.googleapis.com`.
**Warning signs:** The harness README says to type any password.

### Pitfall 10: Deploy because the credential exists

**What goes wrong:** This run changes the live site or creates an app.
**Why it happens:** `fly auth whoami` succeeds on this machine, so a plan treats deploy as the proof.
**How to avoid:** The proof is the harness. `MOUNT.md` says the owner deploys later. No plan step runs `fly deploy`, `fly apps create`, or `fly launch`.
**Warning signs:** A `fly.toml` appears under `deploy/fsb-server/`.

## Code Examples

### Express mount

```javascript
// Source: https://oidc-provider.dev/getting-started/mounting/
// Issuer is https://<allowlisted-host>/oauth, not the bare origin.
expressApp.use('/oauth', provider.callback());
```

When the issuer has that path, the application must also resolve `/.well-known/oauth-authorization-server/oauth` to the provider. `[CITED: https://oidc-provider.dev/getting-started/mounting/]`

### Modern-first classifier

```typescript
// Source: https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients
const modern = createMcpHandler(buildServer, { legacy: 'reject' });

async function serve(request: Request): Promise<Response> {
  if (await isLegacyRequest(request)) return legacySessionHandler(request);
  return modern.fetch(request);
}
```

Route `false` to the modern handler. A malformed modern claim is `false` and must not be sent to the 2025 arm.

### Resource-server challenge

```http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer resource_metadata="https://fsb-server.fly.dev/.well-known/oauth-protected-resource/mcp",
                         scope="mcp:tools"
```

`[CITED: https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/authorization]`

The protected-resource document's `resource` is `https://fsb-server.fly.dev/mcp`. `authorization_servers[0]` is `https://fsb-server.fly.dev/oauth`.

### Disconnect result

```json
{ "success": false, "errorCode": "device_disconnected", "mayHaveExecuted": true }
```

Returned for the in-flight JSON-RPC id, and again for a retry of that same handle. The second response does not send a frame.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Sessionful Streamable HTTP only, SDK 1.29.0 | One endpoint, `isLegacyRequest` in front of a strict 2026-07-28 handler | SDK v2, protocol 2026-07-28 | Nearby stdio stays on 1.29.0. The relay front door does not. |
| SDK's built-in authorization server | Dedicated AS, resource server only in the MCP adapter | v2 migration guide | `server-legacy` is deprecated. Use `oidc-provider`. |
| DCR as the only dynamic client path | CIMD when both metadata flags are set, DCR otherwise | Claude connector docs, current | 9.16 can advertise both flags. Ack `draft-03`. |
| Hold `run_task` until the extension finishes | Handle plus poll | This phase's locked decisions | Do not reuse the 600-second browser wait. |

**Deprecated/outdated:**

- `@modelcontextprotocol/server-legacy`: frozen v1 auth and SSE. Do not use.
- `pkce.methods` from oidc-provider v8: not in the 9.16 config. Discovery is S256 only. Still set `pkce.required`.
- Express 5.3.0: current npm `latest`, wrong major for this process.
- Official MCP Tasks extension: out of scope. The three tool names are the pattern.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Codex's default tool timeout is still 60 seconds, hosted Claude's call cap is still about 300 seconds, and Claude Code still auto-backgrounds after 2 minutes. | Disconnect deadline | A shorter client budget would need a faster fail. The 5-second close fail is still inside any of those. |
| A2 | Claude's CIMD client id URL and the exact loopback match rules have not changed since the fetched authentication page. | OAuth redirects | A new callback URL would need to be added to the allowlist. The harness does not need Claude's production URL to pass. |
| A3 | `full-selfbrowsing.com` still routes to the same `fsb-server` process as `fsb-server.fly.dev`. | Audience allowlist | If it does not, the second host must be dropped from the allowlist rather than guessed. `server.json` uses `fsb-server.fly.dev` only. |

**If this table is empty:** not empty. The three rows are client-timeout and hostname claims from the architecture source, not re-measured against live clients this session.

## Open Questions

1. **Which hostname will a person paste into Claude?**
   - What we know: both names are in the project constraints. `fly.toml` names the app, not the custom domain.
   - What's unclear: which name is the one operators will type.
   - Recommendation: allowlist both. Put `https://fsb-server.fly.dev/mcp` in `server.json`. Issue `aud` for the allowlisted host the client actually used.

2. **What does the on-phone loop do without a provider key?**
   - What we know: the relay must not call a model. No key is in the repo. The phase exit does not require a completed model loop.
   - What's unclear: which provider, if any, the owner will add later.
   - Recommendation: return a handle, status `needs_provider`, stop works, no gesture, gap logged. Do not fake completion.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Relay harness | ✓ | v24.14.1 | Use it. The image pin `node:24-alpine` / 24.23.0 is a `MOUNT.md` note, not a local blocker. This run does not edit the upstream Dockerfile. |
| npm | Relay package install | ✓ | 11.19.0 | — |
| OpenJDK | Android unit tests | ✓ at `/opt/homebrew/opt/openjdk@21` | 21.0.12.1 | Not on `PATH`. Use `JAVA_HOME=/opt/homebrew/opt/openjdk@21`, the Phase 3 command. |
| `adb` | Live phone demo | ✗ | — | Log the gap. The harness does not need `adb`. |
| Fly CLI | Must not be used to deploy | ✓ | 0.5.2 | Authenticated on this machine. That is not a missing-credential gap, and it is not permission to deploy. |
| `ctx7` | Doc lookup | ✗ | — | Official pages fetched directly. |
| Knowledge graph | Cross-doc query | ✗ | — | Skipped. |

**Missing dependencies with no fallback:** none for the harness.

**Missing dependencies with fallback:**

- `adb` and a phone: log `android/DEVICE-GAP.md` style gap for a cellular demo. Do not skip the harness tests.
- Firebase / FCM config: log the gap. Ship the priority function, not a fake wake.

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | `node:test` built into Node v24.14.1 for the relay. JUnit 4.13.2 via the Android Gradle project for the phone. |
| Config file | none for Node. Android uses the existing `android/` Gradle project. |
| Quick run command | `node --import tsx --test deploy/fsb-server/test/relay.test.ts vendor/fsb/mcp/test/phone-surface.test.ts` |
| Full suite command | `node --import tsx --test deploy/fsb-server/test/*.ts vendor/fsb/mcp/test/phone-surface.test.ts` and `JAVA_HOME=/opt/homebrew/opt/openjdk@21 ./gradlew :app:testDebugUnitTest --offline` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| RD-REMOTE | Harness speaks the envelope. No second `fly.toml`. No deploy command in the tree. | unit | `node --import tsx --test deploy/fsb-server/test/mount.test.ts` | ❌ Wave 0 |
| RD-OAUTH | Foreign token, cookie, hash key, and device secret are 401. S256 required. `client_credentials` rejected. Second connection prompts consent. | unit | `node --import tsx --test deploy/fsb-server/test/oauth.test.ts` | ❌ Wave 0 |
| RD-WIRES | Claim-less `initialize` gets a 2025 session. A modern envelope claim hits the strict handler. One path. | unit | `node --import tsx --test deploy/fsb-server/test/wires.test.ts` | ❌ Wave 0 |
| RD-DISCONNECT | Socket close returns `device_disconnected` within 5 seconds. | unit | `node --import tsx --test deploy/fsb-server/test/disconnect.test.ts` | ❌ Wave 0 |
| RD-IDEMPOTENT | Same handle does not send a second frame. Different id with the same arguments may. | unit | `node --import tsx --test deploy/fsb-server/test/idempotency.test.ts` | ❌ Wave 0 |
| RD-LONGACTION | Remote advertises the three. Nearby does not. Nearby dispatch is `TOOL_ABSENT`. | unit | `node --import tsx --test vendor/fsb/mcp/test/phone-surface.test.ts deploy/fsb-server/test/long-action.test.ts` | ❌ Wave 0 for the remote file. Nearby file exists. |
| RD-FGS | Manifest still has `connectedDevice`, no `dataSync`, no `android:process`. | unit | `JAVA_HOME=/opt/homebrew/opt/openjdk@21 ./gradlew :app:testDebugUnitTest --offline --tests com.fullselfbrowsing.phone.shell.ConsentShellTest` | ✅ extend |
| RD-FCM | High priority may wake. Other priority is a visible notification. No tool payload. | unit | Gradle test for the new wake function | ❌ Wave 0 |
| RD-DASHBOARD | `/phone` lists a binding and revoke closes it. Not served at `/dashboard`. | unit | `node --import tsx --test deploy/fsb-server/test/phone-page.test.ts` | ❌ Wave 0 |
| RD-DIRECTORY | `server.json` has `remotes[0].url` of `https://fsb-server.fly.dev/mcp`. Remote tools have `title` and a hint. | unit | `node --import tsx --test deploy/fsb-server/test/directory.test.ts` | ❌ Wave 0 |
| RD-DUMBPIPE-DOC | `docs/hardening/dumb-pipe.md` exists and `android/` plus `vendor/fsb/` do not import it. | unit | `node --import tsx --test deploy/fsb-server/test/dumb-pipe.test.ts` | ❌ Wave 0 |
| TOOL-A16 | Relay `run_task` returns a handle and does not hold the call. Nearby is absent. | unit | long-action test plus `BridgeClientTest` | ❌ Wave 0 for relay. Nearby assertion exists. |
| TOOL-A17 | `stop_task` stops that handle and does not gesture. | unit | long-action test | ❌ Wave 0 |
| TOOL-A18 | `get_task_status` reports the handle, including `needs_provider`. | unit | long-action test | ❌ Wave 0 |

Log redaction is part of the disconnect test: the harness log fixture must not contain the snapshot string or the JPEG magic bytes `ffd8`. A test writes a fake snapshot through the hub and asserts the log sink and the `/data` directory are clean.

### Sampling Rate

- **Per task commit:** `node --import tsx --test deploy/fsb-server/test/relay.test.ts vendor/fsb/mcp/test/phone-surface.test.ts`
- **Per wave merge:** the full suite command above
- **Phase gate:** Full suite green before `/gsd-verify-work`. A missing phone or a refused deploy is a logged gap, not a failed harness test.

### Wave 0 Gaps

- [ ] `deploy/fsb-server/package.json` — private harness package, no `fly.toml`
- [ ] `deploy/fsb-server/test/oauth.test.ts` — RD-OAUTH
- [ ] `deploy/fsb-server/test/wires.test.ts` — RD-WIRES
- [ ] `deploy/fsb-server/test/disconnect.test.ts` — RD-DISCONNECT and log redaction
- [ ] `deploy/fsb-server/test/idempotency.test.ts` — RD-IDEMPOTENT
- [ ] `deploy/fsb-server/test/long-action.test.ts` — RD-LONGACTION, TOOL-A16, TOOL-A17, TOOL-A18
- [ ] `deploy/fsb-server/test/mount.test.ts` — forbidden paths, no second app name
- [ ] `deploy/fsb-server/test/phone-page.test.ts` — RD-DASHBOARD
- [ ] `deploy/fsb-server/test/directory.test.ts` — RD-DIRECTORY
- [ ] `deploy/fsb-server/test/dumb-pipe.test.ts` — RD-DUMBPIPE-DOC
- [ ] Android tests for relay purpose, remote agent name, and the FCM priority function
- [ ] No new test framework. `node:test` and JUnit are already the project tools.

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | `oidc-provider` authorization-code + PKCE S256. No `client_credentials`. No dev interactions. |
| V3 Session Management | yes | OIDC session cookies are not accepted on `/mcp`. `requireBearerAuth` is the only gate. |
| V4 Access Control | yes | Token audience must be this resource. Token binding must match the live device. Nearby tool filter stays. |
| V5 Input Validation | yes | Zod 4 on the v2 front door. Existing envelope parser on the phone. Reject unknown dial hosts. |
| V6 Cryptography | yes | PKCE S256 and TLS from the library and from Fly. Opaque tokens. No hand-rolled crypto. No direct `jose` add. |

### Known Threat Patterns for this relay

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Foreign token, hash key, device secret, or session cookie accepted as a Bearer token | Spoofing | Lookup in this provider only. `expectedResource`. No cookie fallback. |
| Token for the other public hostname, or for userinfo | Elevation | Allowlisted resource URL. Userinfo disabled. `getResourceServerInfo` throws `InvalidTarget` for anything else. |
| CIMD `client_id` fetch of a private or issuer URL | Spoofing / Information disclosure | `allowFetch` rejects non-https, the issuer, and the resource URL. Library already rejects its own issuer. |
| Retry after `device_disconnected` taps again | Tampering | Handle map. No argument-hash collapse. Phone does not replay on reconnect. |
| Snapshot or JPEG in logs or `/data` | Information disclosure | Log allowlist. No disk write of screen content. In-memory TTL only. |
| Phone dials `/ws` or a client calls `/api/pair` for the relay | Spoofing | Upgrade branch. Tests forbid those paths as the phone relay. |
| Nearby stdio advertises `run_task` | Elevation | `LATER_PHONE_TOOLS` stays. Separate remote registration. |
| `devInteractions` or a consent skip | Spoofing | `devInteractions.enabled: false`. `loadExistingGrant` returns undefined. |
| SSRF or open redirect via an unallowlisted `redirect_uri` | Spoofing | Exact match for the hosted callback. Loopback only for localhost and `127.0.0.1`, any port. |
| Cleartext to the Fly host | Information disclosure | `wss` for public hosts. Cleartext only for the harness loopback, already in the network security config. |

## Sources

### Primary (HIGH confidence)

- `npm view` on 2026-12-01 for `oidc-provider@9.16.0`, `@modelcontextprotocol/server@2.4.0`, `@modelcontextprotocol/node@2.1.2`, `@modelcontextprotocol/express@2.0.2`, `express@4.22.3`, `ws@8.19.0`, `zod@4.6.7`, and the deprecated flag on `@modelcontextprotocol/server-legacy@2.4.0`
- `slopcheck scan --pkg npm` on those packages — status OK
- [oidc-provider mounting](https://oidc-provider.dev/getting-started/mounting/) — Express 4 `use('/oauth', provider.callback())`, well-known rewrite when the issuer has a path
- [oidc-provider PKCE](https://oidc-provider.dev/configuration/pkce/) — `pkce.required` default does not force confidential clients
- [oidc-provider client credentials](https://oidc-provider.dev/configuration/features/client-credentials/) — default `enabled: false`
- [oidc-provider resource indicators](https://oidc-provider.dev/configuration/features/resource-indicators/) — audience, `getResourceServerInfo` must be replaced
- [oidc-provider CIMD](https://oidc-provider.dev/configuration/features/client-id-metadata-document/) — experimental, `ack` required to pin the draft
- [oidc-provider discovery.js at v9.16.0](https://github.com/panva/node-oidc-provider/blob/v9.16.0/lib/actions/discovery.js) — `code_challenge_methods_supported: ['S256']`, CIMD flag when enabled
- [oidc-provider features.js at v9.16.0](https://github.com/panva/node-oidc-provider/blob/v9.16.0/lib/helpers/features.js) — CIMD experiment version `draft-03`
- [MCP legacy clients](https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients) — `isLegacyRequest` in front of `legacy: 'reject'`
- [MCP Express serving](https://ts.sdk.modelcontextprotocol.io/v2/serving/express.html) — `toNodeHandler`, do not replace an existing app blindly
- [MCP authorization serving](https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization) — `requireBearerAuth`, `expectedResource` needs express adapter 2.0.2
- [MCP authorization tutorial, 2026-07-28](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/authorization) — 401 `resource_metadata`, audience, CIMD
- [Claude connector authentication](https://claude.com/docs/connectors/building/authentication) — PKCE S256, no `client_credentials`, both CIMD flags, 10-second discovery budget
- [Claude connector submission](https://claude.com/docs/connectors/building/submission) — `title` plus `readOnlyHint` or `destructiveHint`
- [MCP registry remote servers](https://modelcontextprotocol.io/registry/remote-servers) — `remotes[].type = streamable-http`
- Upstream `showcase/server/server.js`, `package.json`, `fly.toml`, and `src/ws/phantomstream-relay-compat.js` at `39dc1941b3bfc28ce796c2fc23470765ae4c55e8` — route table, `/ws`-only upgrade, 1 MiB cap, Express `^4.21.0`, app name `fsb-server`

### Secondary (MEDIUM confidence)

- `.planning/sources/architecture.md` — client timeout figures and the idempotency sentence. Not re-measured against Claude Code, Codex, or hosted Claude in this session.
- `.planning/research/ARCHITECTURE.md` and `.planning/research/PITFALLS.md` — mount names and the no-persistence rule. Confirmed against the upstream server file this session, except the timeout numbers.

### Tertiary (LOW confidence)

- None that the planner should treat as a locked mechanism. Hostname aliasing of `full-selfbrowsing.com` is an assumption, listed above.

## Metadata

**Confidence breakdown:**

- Standard stack: HIGH — registry versions and official mount docs checked this session. oidc-provider is not blocked by the tree.
- Architecture: HIGH — upstream `server.js` and the local phone hide were read. The harness shape is prescribed, not a new Fly app.
- Pitfalls: HIGH for path, consent, and retry bugs. MEDIUM for the cited client timeout numbers.

**Research date:** 2026-12-01
**Valid until:** 2026-12-08 for the v2 SDK pins, 2026-12-31 for the oidc-provider mount pattern. Re-check `npm view` if planning starts after the SDK date.
