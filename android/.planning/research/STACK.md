# Stack Research

**Domain:** Android AccessibilityService phone twin of FSB, plus a cloned Node MCP server and a protocol-terminating relay on the existing Fly app
**Researched:** 2026-12-01
**Confidence:** HIGH

This is three runtimes that must not be collapsed into one framework. The phone is a Kotlin accessibility service. The nearby agent path is a vendored copy of `fsb-mcp-server` 0.11.5. The remote path is that same server's relay mode, mounted into the existing `fsb-server` Fly app. The phone never speaks MCP. It speaks the existing `{id, type, payload}` envelope.

Locked decisions are not relitigated below. Minimum SDK 30, never `isAccessibilityTool`, sideload and ADB only, no new Fly app, no fork of `fullselfbrowsing/FSB` as the product, no WebRTC control channel, no Play submission.

## Recommended Stack

### Core Technologies

#### Android app

| Technology | Version | Purpose | Why Recommended | Confidence |
|------------|---------|---------|-----------------|------------|
| Kotlin | 2.2.10 | App language | AGP 9.0–9.5's default and minimum Kotlin Gradle plugin. A newer stable Kotlin exists (2.4.21) but is not the version this AGP ships. | HIGH |
| Android Gradle Plugin | 9.5.3 | Build | Latest stable on Google Maven as of 2026-11-27. 9.6.0 is alpha07 only. | HIGH |
| Gradle | 9.6.0 | Build runtime | AGP 9.5.3's minimum and default. Do not use 9.8.x; that is the AGP 9.6 alpha line. | HIGH |
| JDK | 17 | Compile toolchain | AGP 9.5's documented minimum and default. | HIGH |
| compileSdk / targetSdk | 36 | Platform | Stable platform. AGP 9.5's default build-tools is 36.0.0. Android 17 is API 37, but the setup doc still calls that SDK "Cinnamon Bun Preview". | MEDIUM |
| minSdk | 30 | Floor | Locked. `AccessibilityService.takeScreenshot` exists from API 30. | HIGH |
| Jetpack Compose BOM | 2026.11.01 | In-app screens | Current Compose bill of materials (Google Maven, 2026-11-19). Use it for consent, pairing, settings, and confirmation screens only. | HIGH |
| Kotlin Compose plugin | 2.2.10 | Compose compiler | Must match the Kotlin version exactly. Do not pin a separate Compose compiler artifact. | HIGH |
| OkHttp | 5.5.1 | Device WebSocket | Current stable (Maven Central, 2026-10-22). The phone holds one outbound socket and speaks the FSB envelope, not MCP. | HIGH |
| CameraX | 1.7.0 | QR scan camera | Current stable (Google Maven, 2026-11-18). Pairing is a camera scan of a terminal QR, not a network fetch of an image. | HIGH |
| ML Kit barcode scanning (bundled) | 17.3.0 | QR decode | `com.google.mlkit:barcode-scanning`, not the Play Services variant. Last published 2024-08-07; there is no newer artifact. Bundled so an emulator or a GMS-less sideload can still pair. | HIGH |
| AndroidX biometric | 1.1.0 | Vault unlock | Latest stable. 1.4.0-rc01 exists and is not a release. Vault work is later, but the library choice should not drift. | HIGH |
| AndroidX core-ktx | 1.19.1 | Android KTX | Latest stable. 1.20.0 is alpha01. | HIGH |
| kotpass | 0.13.0 | Phone vault KDBX read and write | `app.keemobile:kotpass`, MIT. Owner-approved on 2026-12-16 outside the pinned stack. Verified against FSB's engine both ways: it opens FSB's own export, and FSB's engine opens a file it wrote. | HIGH |
| LiteRT | 1.4.2 | Runs the voice lock's speaker model | `com.google.ai.edge.litert:litert`, Apache 2.0. Owner-approved on 2026-12-30 (issue 250). 2.5.0 is built with Kotlin 2.4, which the app's Kotlin 2.2.10 cannot read. The model gives the same signatures as PyTorch on LiteRT 1.2.0 and 1.3.0 on a Mac; 1.4.2 has no working Mac wheel. It ran on the owner's Galaxy S24 Ultra on 2026-12-30 and answered in time in every check (`15-HUMAN-UAT.md`). | MEDIUM |
| JUnit | 4.13.2 | Unit tests beside the code | Still the release on Maven Central. AGP's default unit-test runner. No TDD gate; tests live in `src/test` next to the code that lands. | HIGH |

The accessibility service itself is platform API, not a library: `AccessibilityService.getWindows()`, `dispatchGesture`, `takeScreenshot`, `GLOBAL_ACTION_*`, and `FLAG_INPUT_METHOD_EDITOR` on API 33+. Do not wrap it in Appium, UI Automator, Shizuku, or a Kotlin MCP SDK.

In-app screens use Compose. The overlay badge does not. An accessibility overlay is a `TYPE_ACCESSIBILITY_OVERLAY` window with a small custom `View`, colored from the overlay tokens. Compose-in-a-window is extra weight and a known leak source for a badge that must survive OEM killing.

Foreground service type is `connectedDevice`. The current platform doc defines that type as interaction with an external device over Bluetooth, NFC, IR, USB, **or a network connection**, and one valid prerequisite is declaring `CHANGE_NETWORK_STATE` (a normal permission, not a runtime prompt). Host that service in the accessibility-service process. `specialUse` is the fallback only if a device build rejects `connectedDevice` for an outbound socket; it needs `android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE` in the manifest. `dataSync` is forbidden: Android 15 caps it at 6 hours in 24 and blocks a `BOOT_COMPLETED` start.

`applicationId`: `com.fullselfbrowsing.phone`. One app module. No dynamic feature modules.

#### Node MCP clone

| Technology | Version | Purpose | Why Recommended | Confidence |
|------------|---------|---------|-----------------|------------|
| Node.js | 24.23.0 | Runtime | Active LTS (Krypton, published 2026-11-30). The FSB Angular image stage is already `node:24-alpine`. PR #173's own notes say local runs are Node 24. | HIGH |
| Vendored `fsb-mcp-server` | 0.11.5 at `39dc1941b3bfc28ce796c2fc23470765ae4c55e8` | The server we change | Published npm `latest` and `main` of `fullselfbrowsing/FSB` on 2026-12-02. This is the tree the owner can later diff back. | HIGH |
| `@modelcontextprotocol/sdk` | 1.29.0 exact | Existing tool, queue, and stdio server | The pin in that package.json. Do not bump it. Nearby-phone stdio works on this SDK because Claude Code falls back when 2026-07-28 is absent. | HIGH |
| `ws` | 8.19.0 exact | Loopback hub | Already the hub transport. The phone hop stays on this library. v2 of the MCP SDK removed its WebSocket transport; that removal does not apply to this envelope. | HIGH |
| `zod` | 3.25.76 exact | Existing tool schemas | The clone's pin. v2 SDK wants Zod 4. Do not let those objects cross. | HIGH |
| TypeScript | ^5.9.3 | The clone's compiler | Already in the package. `tsconfig` target is ES2022, `module` ESNext. Keep it. | HIGH |
| `tsx` | ^4.19.0 in the clone; 4.23.15 is current | `npm run dev` | Keep the clone's range. Do not add a second runner. | HIGH |
| `qrcode` | 1.5.4 | Terminal QR | `toString(text, { type: 'terminal' })` prints the pairing QR on any TTY. No native canvas dependency for that mode. | HIGH |

Other exact pins that travel with the clone and should not be edited unless a phone change requires it: `smol-toml` 1.6.1, `strip-json-comments` 5.0.3, `yaml` 2.8.3. Dev pins: `@types/node` ^22, `@types/ws` ^8.18.1.

The clone's `engines` field says `node >= 18.20.0`. Ignore that as a target. Develop and test on Node 24 so the relay process and the laptop process match.

#### Relay on the existing Fly app

| Technology | Version | Purpose | Why Recommended | Confidence |
|------------|---------|---------|-----------------|------------|
| Existing app | `fsb-server` | Host | `fly.toml` at the FSB repo root: `app = 'fsb-server'`, `fsb-server.fly.dev`, also `full-selfbrowsing.com`. Internal port 3847. One process, `min_machines_running = 1`. | HIGH |
| Existing HTTP server | Express ^4.21.0, `ws` ^8.19.0, `better-sqlite3` ^11, `cors` ^2.8.5, `dotenv` ^16.4.0, `express-rate-limit` ^8.3.0 | What already runs there | Do not rewrite it. Do not upgrade Express to 5 as part of this work. The phone relay is added beside these routes. | HIGH |
| Image runtime | `node:24-alpine` | Replace the server stage's `node:20-alpine` | Node 20 reached EOL on 2026-04-30. The Angular build stage is already Node 24. This is a line change in the existing Dockerfile, not a new app. | HIGH |
| `@modelcontextprotocol/server` | 2.4.0 | Public MCP front door | Current server package. `createMcpHandler` plus `isLegacyRequest` is how one endpoint serves 2025-era session HTTP and 2026-07-28 stateless POST. | HIGH |
| `@modelcontextprotocol/node` | 2.1.2 | Node streamable-HTTP adapter | Current release. Peer is `@modelcontextprotocol/server@^2.4.0`. It is not version 2.4.0; the "all v2 packages share a version" line in the migration guide is stale. | HIGH |
| `@modelcontextprotocol/express` | 2.0.2 | Mount that front door on the existing Express 4 app | Peer allows `express ^4.18 \|\| ^5` and `server ^2.3`. This is the resource-server bearer and protected-resource metadata helper. | HIGH |
| `oidc-provider` | 9.16.0 | Authorization server | Certified Node OAuth 2.1 / OIDC server (PKCE, dynamic registration, pre-registered clients). The SDK's own AS package is deprecated for production. | MEDIUM |

"Terminated relay" means the relay parses MCP and speaks the bridge envelope to the phone, so the operator can see trees and screenshots. It does not mean the Fly machine should scale to zero. Keep `min_machines_running = 1`. The existing `auto_stop_machines = 'stop'` is already constrained by that minimum. Do not persist screen content in `/data/fsb-data.db`. The volume stays for the server that already uses it.

The v2 packages are a front door only. Tool handlers, the queue, and ownership stay in the v1 clone and are called with plain JSON. Zod 3 objects must not flow into Zod 4 code. Do not run `npx @modelcontextprotocol/codemod v1-to-v2` across `mcp/src`.

OAuth is relay-only. Nearby-phone stdio does not use it; the spec says stdio servers take credentials from the environment. The resource server is the Express adapter (401 `WWW-Authenticate`, RFC 9728 metadata, audience check). Token issuance is `oidc-provider`, not a hand-rolled JWT signer and not a hosted IdP. Client ID Metadata Documents are MCP-specific; confirm `oidc-provider` 9.16 advertises `client_id_metadata_document_supported` before treating CIMD as done. If it does not, add that one advertisement and the metadata fetch in front of it. DCR and a pre-registered client are the fallbacks the architecture already names. Do not block the nearby-phone slice on this.

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `com.google.mlkit:barcode-scanning` | 17.3.0 | Decode the pairing QR | Phone app only. Bundled model. |
| `androidx.camera:camera-camera2` / `camera-lifecycle` / `camera-view` | 1.7.0 | Camera preview for that scan | Phone app only. Same version as `camera-core`. |
| `androidx.biometric:biometric` | 1.1.0 | Biometric unlock of a Keystore key | Vault phase, not the first slice. |
| Android Keystore (`AndroidKeyStore`, AES/GCM, `setUserAuthenticationRequired`) | platform | Vault key | Vault phase. Raw secrets never go on the socket. |
| `qrcode` | 1.5.4 | Print the pairing QR | MCP clone, `install --phone` and first pair. |
| `node:test` | built into Node 24 | Tests for the phone backend | New tests only. Do not import the FSB root test chain. |
| `apksigner` | build-tools 36.0.0 | Sign the sideload APK | Release. v2+v3 signatures. Keystore stays out of git. |
| `adb` | platform-tools on `PATH` | `install -r` and `reverse tcp:7225 tcp:7225` | Installer. Do not vendor a private adb. |

Not in the first slice, and not chosen yet as a dependency: Room. Package-keyed memory can use the platform `SQLiteDatabase` until the parity phase shows a schema worth a library. Do not add Room, SQLDelight, or SQLCipher speculatively.

Do not add a Kotlin MCP SDK, Ktor, Retrofit, Coil, Glide, ZXing, or an Android QR-generator. The phone scans; it does not display the pairing QR. The terminal does.

### Development Tools

| Tool | Purpose | Notes |
|------|---------|-------|
| Android Studio current stable, or the command-line SDK | Compile and install | Toolchain pins above matter more than the IDE version. Install platform 36 and build-tools 36.0.0. Do not require the Android 17 preview platform. |
| `adb` | Install, reverse, and the device checks an emulator can run | Wireless debugging is a later convenience. USB `adb reverse` is the nearby-phone path. |
| Node 24.23.0 | MCP clone and relay | `.nvmrc` or `engines` should say `24`. The clone's inherited `>=18.20.0` is not the target. |
| `node --test` | Phone-backend tests | Written with the code. No TDD gate, no Vitest, no Jest. |
| `tsx` | `npm run dev` inside the clone | Already the package's dev runner. |

### Design-token source

Visual source of truth is not Material, and it is not the shipped extension when the two disagree.

| Item | Value |
|------|-------|
| PR | [fullselfbrowsing/FSB#173](https://github.com/fullselfbrowsing/FSB/pull/173), open, title "v0.9.99 — While We Were Here" |
| Branch | `while-we-were-here` |
| Head at research time | `ca78f6fba74782114304987cebe52c1cae3b08fd` |
| Contract | `DESIGN.md` on that branch. Front matter is the [design.md](https://github.com/google-labs-code/design.md) key-value block. `scripts/verify-design-system.mjs` fails if it drifts from the token files. |
| Product tokens | `design-system/tokens/product-surface.css`. Mirrors `extension/shared/fsb-ui-core.css`. This is the phone app's chrome. |
| Overlay tokens | `design-system/tokens/overlay.css`. Mirrors shadow-root styles in `extension/content/visual-feedback.js`. This is the on-phone "agent acting" badge. |
| Also copy, read-only | `design-system/tokens/typography.css`, `spacing.css`, `effects.css`, `fonts.css`, and decisions 0002, 0003, 0008, 0011, 0012, 0014, 0015, 0018 |

Snapshot those files into this repo as `design/fsb/`, with a provenance note of the SHA. Do not snapshot the whole PR. It is 597 files and includes an unpublished MCP 0.95.0 bump, a vault rewrite, and a dashboard sunset that are not this product's server base.

Translate the CSS into one Kotlin object, `FsbTokens`, by hand or by a tiny generator. Add a test that the hex values in that object still match the vendored CSS. Do not load the CSS at runtime. Do not depend on the other repo.

Which palette goes where:

| Phone surface | Palette | Why |
|---------------|---------|-----|
| Consent, pairing, settings, confirmation | Product. Light first (`#fffdfb` / `#1f1a17`), dark is near-black (`#050505` / `#f6efe9`). Accent `#ff6b35`, hover `#e55a2b`. | These are the side panel and control panel, not the marketing site. Decision 0002. |
| Overlay badge and agent-acting state | Overlay. Accent `#ff8c00`, not `#ff6b35`. Pill surface `#000000`, text `#f1f5f9`. Acting `#ff6600`, done `#34d399`, guarded `#f5a524`. | Decision 0003. `#ff6b35` inside an overlay is explicitly forbidden. |
| Site palette (`#000000` / slate `#f1f5f9`) | Do not use for the app | That palette is the showcase. |

Other rules that bind the Android UI:

- One brand orange, four appearances only: flat, 135° gradient to `#ff8c42`, and the four washes at 8 / 12 / 24 / 40%. Decision 0018.
- Status hues on product surfaces: success `#10b981`, warning `#d97706`, danger `#dc2626`, info `#0891b2`. Dark mode softens them to `#81c784`, `#e6b844`, `#e57373`, `#4dd0e1`. Decisions 0014 and 0015.
- Radii 8 / 12 / 18 / 24 px, pill 999 px. Spacing on a 4 px grid. Motion 150 / 250 / 400 ms, eased. No bounce, spring, or scale-in. Honor reduced motion.
- The agent overlay copies the extension's overlay motion 1:1, its pop, overshoot and scale-in included (owner, 2026-12-16). The no-bounce rule covers the app's own screens.
- The launch splash copies the showcase's Home brand fold 1:1 (decision 0023): its S overshoot and scale-in, and its own 22–330 ms timings and curves, included (owner, 2026-12-16). Every other app screen keeps the no-bounce rule.
- Body is the system sans. Technical text is the platform monospace (`Typeface.MONOSPACE`). Decision 0012 retired Space Mono. Do not bundle it.
- Poppins 100 and 900 are the wordmark only. Vendor those two weights (OFL). Do not load Google Fonts at runtime. Do not add Font Awesome; the phone UI is not the showcase's icon set.
- Cards are flat at rest, hairline border, no shadow until hover. Sentence case. No emoji.
- Compose Material3 is allowed as click and layout behavior only. `dynamicColor` is false. Colors, type, shape, and elevation come from `FsbTokens`. There is no Material You theme to invent.

### How to clone `fsb-mcp-server` without forking the product

Do not fork `fullselfbrowsing/FSB`. Do not add it as a push remote. Do not use a submodule, a subtree with an upstream remote, or `npm link` into a checkout of that repo. A nested git repo would make this repository look like a second product.

Read-only snapshot, then delete the temp checkout:

```bash
git clone --depth 1 https://github.com/fullselfbrowsing/FSB.git /tmp/fsb-snapshot
git -C /tmp/fsb-snapshot fetch --depth 1 origin 39dc1941b3bfc28ce796c2fc23470765ae4c55e8
git -C /tmp/fsb-snapshot checkout 39dc1941b3bfc28ce796c2fc23470765ae4c55e8
mkdir -p mcp design/fsb
cp -R /tmp/fsb-snapshot/mcp/. mcp/
cp /tmp/fsb-snapshot/extension/ai/tool-definitions.js mcp/vendor/tool-definitions.js
# design tokens come from the other branch, not from this snapshot
git clone --depth 1 --branch while-we-were-here https://github.com/fullselfbrowsing/FSB.git /tmp/fsb-design
# confirm HEAD is ca78f6fba74782114304987cebe52c1cae3b08fd before copying
cp /tmp/fsb-design/DESIGN.md design/fsb/DESIGN.md
cp -R /tmp/fsb-design/design-system/tokens design/fsb/tokens
# copy the decision files named above into design/fsb/decisions/
rm -rf /tmp/fsb-snapshot /tmp/fsb-design
```

`git archive --remote` against GitHub does not work; do not depend on it.

After the copy:

1. Write `mcp/UPSTREAM.md` with the SHA, package version 0.11.5, the date, and the sentence "Do not push this tree to fullselfbrowsing/FSB."
2. Set `"private": true` in the cloned `package.json` immediately. The package name stays `fsb-mcp-server` so the owner's later migration is a directory diff. This repo must not be able to publish over the real npm package.
3. Point the build's `cp ../extension/ai/tool-definitions.js` at `mcp/vendor/tool-definitions.js`. That file is the shared vocabulary. It is the one extension file the clone needs.
4. Delete the `prebuild` calls to `../scripts/verify-agent-provider-flags.mjs` and `../scripts/verify-native-host-boundary.mjs`. Those scripts guard the Chrome native-host boundary of the other repo. Record the deletion in `UPSTREAM.md`. Do not vendor the Chrome extension to satisfy them.
5. Do not copy `mcp/build/`. It is generated. Do not copy `.planning/` from the other repo.
6. Do not snapshot `while-we-were-here` as the server. That branch is unmerged and its MCP version (0.95.0) has not been published. Taking it would import an unfinished vault rewrite and a dashboard sunset, and the owner's later PR would be against the wrong base.
7. Leave no remote named `origin` pointing at `fullselfbrowsing/FSB`.

The phone changes belong in the clone: origin scheme, bound-identity list, `deviceClients`, optional `device` field, authenticated device sockets, `--phone`, `install --phone`. They do not belong in a second protocol.

## Installation

Android, from the app module. Versions belong in the version catalog, not as floating `+`.

```bash
# Gradle wrapper
# gradle-9.6.0, AGP 9.5.3, Kotlin 2.2.10, JDK 17
# minSdk 30, compileSdk 36, targetSdk 36

# Compose (BOM-managed; do not pin individual Compose artifacts)
# implementation(platform("androidx.compose:compose-bom:2026.11.01"))
# implementation("androidx.compose.ui:ui")
# implementation("androidx.compose.material3:material3")
# implementation("androidx.activity:activity-compose")

# Device socket, QR scan, later vault unlock
# implementation("com.squareup.okhttp3:okhttp:5.5.1")
# implementation("androidx.camera:camera-camera2:1.7.0")
# implementation("androidx.camera:camera-lifecycle:1.7.0")
# implementation("androidx.camera:camera-view:1.7.0")
# implementation("com.google.mlkit:barcode-scanning:17.3.0")
# implementation("androidx.core:core-ktx:1.19.1")
# implementation("androidx.biometric:biometric:1.1.0")   # vault phase
# implementation("app.keemobile:kotpass:0.13.0")   # vault file
# implementation("com.google.ai.edge.litert:litert:1.4.2")   # voice lock

# testImplementation("junit:junit:4.13.2")
```

MCP clone, after the snapshot. Do not `npm install` the v2 SDK into this package as a drive-by. Add `qrcode` only.

```bash
cd mcp
npm ci
npm install qrcode@1.5.4
npm run build
```

Relay front door, only when the remote topology is built. These are added to the existing `showcase/server` package, which stays on Express 4. They are not added to the stdio clone's dependency list.

```bash
npm install @modelcontextprotocol/server@2.4.0 \
  @modelcontextprotocol/node@2.1.2 \
  @modelcontextprotocol/express@2.0.2 \
  oidc-provider@9.16.0
```

Do not install `@modelcontextprotocol/server-legacy`. npm marks it deprecated for production.

SDK install on a phone, later, is the clone's own installer, not a store:

```bash
node mcp/build/index.js install --phone
# adb install -r <signed apk>
# adb reverse tcp:7225 tcp:7225
# QR printed by qrcode, scanned by the app, ~60s, binding 60 days
```

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| Vendored snapshot of `mcp/` at `39dc1941` | Git submodule or fork of `fullselfbrowsing/FSB` | Never for this run. A fork is a second product. A submodule is a pointer the owner did not ask for. |
| Stay on `@modelcontextprotocol/sdk@1.29.0` for the clone | Bump to 1.32.2, the current v1 latest | Only if a phone change is blocked on a bug fixed after 1.29.0. A drive-by bump contaminates the owner's migration diff. |
| v2 packages as a relay front door only | Codemod the whole clone to `@modelcontextprotocol/server@2.4.0` | Not this milestone. The codemod rewrites every tool registration and forces Zod 4. Nearby stdio does not need 2026-07-28. |
| `oidc-provider@9.16.0` as the AS | `@modelcontextprotocol/server-legacy@2.4.0` auth | The legacy package is a frozen v1 copy and its own npm description says not to use it in production. Use it only if `oidc-provider` cannot advertise the MCP metadata Claude requires and a phase spike proves that. |
| OkHttp 5.5.1 WebSocket | Ktor client, or a Kotlin MCP SDK | Never for the phone hop. The phone is not an MCP peer. Ktor would be a second HTTP stack for one socket. |
| CameraX 1.7.0 + bundled ML Kit 17.3.0 | `play-services-mlkit-barcode-scanning`, or ZXing | Play Services ML Kit fails on emulators and GMS-less sideloads. ZXing is smaller but is not the camera stack Google documents against CameraX, and this QR is the only scan the app does. |
| `connectedDevice` foreground type | `specialUse` | If a device rejects `connectedDevice` for an outbound socket. Still not `dataSync`. |
| Compose for in-app screens, `View` for the overlay | Compose everywhere, or XML everywhere | XML is fine for four screens and worse for matching tokenized type and color in one theme object. Compose in the overlay window is the wrong trade. |
| Product + overlay tokens from PR #173 | Material3 dynamic color, or the shipped extension's older UI | Forbidden. The PR's designs are final even though the PR is open. |
| `adb` on `PATH` | `adbkit`, Appium, scrcpy, uiautomator dump | Those are different products. `adb reverse` is the nearby-phone path. The mirror spike may use `adb forward` and must not become the installer. |
| Node 24.23.0 | Node 20, Node 22, Node 26 | Node 20 is EOL. Node 22 still receives security releases but the image we already build with is 24. Node 26 is also LTS as of 2026-11-30; do not jump the live site to it in this milestone. |
| Express 4 stays | Rewrite the relay in Hono or Fastify because `@modelcontextprotocol/node` depends on Hono internally | That Hono dependency is the adapter's Node HTTP conversion. It is not an invitation to replatform `fsb-server`. |
| In-memory short retention on the relay | Persist trees in the existing SQLite volume | The architecture forbids persistence of screen content. `better-sqlite3` stays for the server that already uses it. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| A fork, submodule, or PR against `fullselfbrowsing/FSB` | Locked. This run does not touch that repo. | Read-only snapshot into this repo. `"private": true`. |
| The `while-we-were-here` branch as the server base | Unmerged. MCP 0.95.0 is not what npm `latest` is. The branch also carries a vault rewrite and a dashboard sunset. | Server from `main` @ `39dc1941`. Tokens only from the PR branch. |
| `@modelcontextprotocol/sdk@1.32.2` as a casual upgrade | Latest v1 is not the published server. Mixing it into the phone diff makes the owner's migration unreviewable. | Keep 1.29.0. |
| `npx @modelcontextprotocol/codemod v1-to-v2` on `mcp/src` | Rewrites tool registration and splits Zod major versions across the queue. | v2 packages only at the Fly HTTP front door, called with plain JSON. |
| `@modelcontextprotocol/server-legacy` | Deprecated on npm: "use StreamableHTTP and a dedicated OAuth server in production." | `@modelcontextprotocol/express@2.0.2` plus `oidc-provider@9.16.0`. |
| MCP WebSocket transport, or any Kotlin MCP SDK, on the phone | v2 removed `WebSocketClientTransport`. The phone hop is not MCP. The dumb-pipe design where the phone is the MCP server is out of scope. | OkHttp WebSocket, `{id, type, payload}`. |
| A new Fly app, Bun, Deno, or a second process group that is really a second app | Locked. The relay is `fsb-server`. | Add routes to the existing Express server. Raise the existing machine's memory if 256 MB is not enough. Do not split apps. |
| WebRTC, mediasoup, LiveKit | Locked out of scope. No coding-agent client embeds a WebRTC MCP transport. | WebSocket for the phone, Streamable HTTP for MCP clients. |
| `dataSync` foreground service | 6-hour cap on Android 15, and it cannot start from `BOOT_COMPLETED`. | `connectedDevice`, or `specialUse` if a device rejects that. |
| `isAccessibilityTool="true"` | Named Play and Play Protect enforcement trigger. This app is not an accessibility tool. | Omit the attribute. Sideload only. |
| `QUERY_ALL_PACKAGES` | Not a permitted automation use. | `queryIntentActivities(MAIN/LAUNCHER)` and `<queries>`. |
| Material3 dynamic color, Material You, or a new Material theme | The visual source is PR #173. A generated palette will not match `#ff6b35` / `#ff8c00`. | `FsbTokens` from the vendored CSS. `dynamicColor = false`. |
| The site palette, or `#ff6b35` on the overlay | Decision 0002 and 0003. | Product palette in-app. Overlay palette on the badge. |
| Space Mono, Google Fonts at runtime, Font Awesome Android | Space Mono is retired (decision 0012). The showcase CSP already refuses Google Fonts. | System sans, `Typeface.MONOSPACE`, vendored Poppins 100/900 for the wordmark only. |
| `androidx.security:security-crypto` / EncryptedSharedPreferences | The wrong vault shape, and the library has a history of being the wrong answer for Keystore-backed secrets. | `AndroidKeyStore` AES/GCM plus `BiometricPrompt.CryptoObject`. |
| `com.google.android.gms:play-services-mlkit-barcode-scanning` | Requires Play Services. Sideload and emulator installs must pair without it. | Bundled `com.google.mlkit:barcode-scanning:17.3.0`. |
| Appium, UI Automator, scrcpy, STF, Shizuku, `adbkit` | Different control planes. UI Automator dumps are the slow path the architecture measured against. | In-process `AccessibilityService`. `adb` only for install and `reverse`. |
| Playwright Android, a mirror page, as the product | The mirror page is a Phase 0 spike. Shipping it adds a hop and still needs the same accessibility service. | Kotlin projector emits the grammar directly after the spike. |
| AGP 9.6.0-alpha07, Kotlin 2.5.0-RC2, biometric 1.4.0-rc01, core-ktx 1.20.0-alpha01 | Alphas and RCs are on the registries as `latest`. They are not the release. | AGP 9.5.3, Kotlin 2.2.10, biometric 1.1.0, core-ktx 1.19.1. |
| compileSdk 37 while the Android 17 SDK is still labeled a preview | AGP 9.5 defaults build-tools to 36.0.0. A preview platform makes the build unreproducible. | compileSdk 36, targetSdk 36. Detect `AdvancedProtectionManager` at runtime. |
| Node 20 on the relay | EOL 2026-04-30. The existing server stage still says `node:20-alpine`. | `node:24-alpine` in that same stage. |
| Jest or Vitest in the clone | New test frameworks for a package that has no test script. The v2 SDK's Vitest is not ours. | `node --test`. |
| Play App Signing, a Play listing, `jarsigner` | No Play submission. jarsigner does not produce the v2/v3 signature scheme sideload should use. | `apksigner` from build-tools 36.0.0. Local upload keystore, not in git. |
| FCM as a required wake dependency in the first slice | High-priority FCM can be downgraded, and it pulls in Google Services. | Nearby phone uses `adb reverse`. Remote phone holds the socket in the accessibility process. Add FCM only if a measured cellular drop requires it. |
| A second snapshot grammar, a second envelope, or a phone-only tool namespace | Locked. Ten tools are hidden, not reimplemented under new names. | Existing names, existing `{id, type, payload}`. |

## Stack Patterns by Variant

**Nearby phone (topology C):**

- Use the vendored clone over stdio, hub still bound to loopback `ws://127.0.0.1:7225`.
- `adb reverse tcp:7225 tcp:7225`, then the phone dials its own loopback.
- QR from `qrcode` in the terminal. No OAuth.
- v1 SDK 1.29.0 is enough. Claude Code falls back if the server does not offer 2026-07-28.

**Cable-free LAN, still nearby:**

- Do not open the loopback hub. Add a separate TLS-pinned or token-gated listener that injects an already-authenticated device socket into the hub.
- Same envelope, same clone.

**Remote phone (topology B):**

- Same phone app, outbound WebSocket to `fsb-server`, foreground type `connectedDevice`.
- MCP clients hit the existing app over HTTPS. `@modelcontextprotocol/express@2.0.2` mounts the v2 handler on the existing Express 4 process.
- `isLegacyRequest` keeps 2025-03-26 through 2025-11-25 session HTTP working in front of `createMcpHandler`.
- OAuth 2.1 resource server on that same process. No `client_credentials`. PKCE S256.
- Screenshots leave the phone as JPEG, about 720 px wide. The relay does not store them.

**Mirror-page spike:**

- Throwaway serializer over `adb forward`, local HTML page, unmodified FSB. Not a Gradle product module. Not a dependency of the installer.

**If a device build rejects `connectedDevice` for a plain TCP socket:**

- Switch that service to `specialUse` and set `PROPERTY_SPECIAL_USE_FGS_SUBTYPE`.
- Do not switch to `dataSync`.

## Version Compatibility

| Package | Compatible With | Notes |
|---------|-----------------|-------|
| AGP 9.5.3 | Gradle 9.6.0, JDK 17, Kotlin 2.2.10, build-tools 36.0.0, compileSdk up to 37 | Do not pair it with Gradle 9.8 or Kotlin 2.5.0-RC2. compileSdk 37 is allowed by AGP and still the wrong choice while API 37 is a preview platform. |
| Kotlin 2.2.10 | `org.jetbrains.kotlin.plugin.compose` 2.2.10 | The compiler plugin version must equal the Kotlin version. |
| Compose BOM 2026.11.01 | Kotlin 2.2.10 | The BOM does not pin Kotlin. If a 2026.11 artifact refuses 2.2.10, bump Kotlin inside AGP 9.5's supported range (2.2.10 or newer stable, not a 2.5 RC) rather than dropping the BOM. |
| OkHttp 5.5.1 | minSdk 30 | OkHttp 5 is the current stable line. Do not stay on 4.12 out of habit. |
| CameraX 1.7.0 | minSdk 30 | Align `camera-core`, `camera-camera2`, `camera-lifecycle`, and `camera-view` on 1.7.0. |
| ML Kit barcode 17.3.0 | CameraX 1.7.0 | Old artifact, current latest. Do not wait for a 2026 release. |
| kotpass 0.13.0 | kotlin-stdlib 2.2.21, okio 3.18.1 | It asks for kotlin-stdlib 2.1.21 (2.2.21 wins) and okio 3.15.0 (3.18.1 from okhttp wins). Its jar bundles unrelocated `org.apache.commons.lang3` and `org.redundent.kotlin.xml` classes, a future duplicate-class risk. |
| `@modelcontextprotocol/sdk@1.29.0` | zod 3.25.76, Node >= 18, ws 8.19.0 | The clone. Do not resolve zod 4 into this package. |
| `@modelcontextprotocol/server@2.4.0` | `@modelcontextprotocol/node@2.1.2` (peer `server ^2.4.0`), `@modelcontextprotocol/express@2.0.2` (peer `server ^2.3.0`), zod ^4.2.0, Node >= 20 | Adapter versions are not 2.4.0. Pin each one. Install them on the Fly server package, not inside the stdio clone. |
| `@modelcontextprotocol/express@2.0.2` | Express ^4.18 or ^5 | The existing app is Express ^4.21. Stay there. |
| `oidc-provider@9.16.0` | Node, its own Koa 3 | Mount it as a sibling handler on the same port. Do not rewrite `server.js` into a Koa app. It depends on `jose@^6.2.17`; do not also add a direct `jose` dependency. |
| Node 24.23.0 | v2 SDK (`engines.node >= 20`), the clone (`engines.node >= 18`) | Node 20 satisfies the engines and is still the wrong runtime. It is EOL. |
| `qrcode@1.5.4` | Node >= 10 | Terminal output needs no `canvas` native module. Do not add `canvas` to print a QR. |
| Fly `fsb-server` | Existing `fly.toml`, port 3847, volume `/data` | Phone relay must not write snapshots into `fsb-data.db`. |

## Sources

- `fullselfbrowsing/FSB` `mcp/package.json` on `main` @ `39dc1941b3bfc28ce796c2fc23470765ae4c55e8` (2026-12-02) — clone pin, SDK 1.29.0, `ws` 8.19.0, zod 3.25.76. HIGH.
- npm registry `fsb-mcp-server` latest 0.11.5 — confirms the published package matches that pin. HIGH.
- npm registry `@modelcontextprotocol/sdk` 1.32.2, `@modelcontextprotocol/server` 2.4.0, `@modelcontextprotocol/client` 2.4.0, `@modelcontextprotocol/node` 2.1.2, `@modelcontextprotocol/express` 2.0.2, `@modelcontextprotocol/server-legacy` 2.4.0 (deprecated). HIGH.
- [Upgrading from v1 to v2](https://ts.sdk.modelcontextprotocol.io/v2/migration/upgrade-to-v2.html) — codemod scope, dual-stack `isLegacyRequest`, Zod 4 boundary, legacy AS deprecation. HIGH for the mechanism, and the "shared version number" sentence is contradicted by the registry. 
- [PR #173](https://github.com/fullselfbrowsing/FSB/pull/173) head `ca78f6fba74782114304987cebe52c1cae3b08fd`, branch `while-we-were-here` — design system location. HIGH.
- `DESIGN.md`, `design-system/README.md`, `design-system/tokens/product-surface.css`, `design-system/tokens/overlay.css` on that branch — palettes, decisions 0002, 0003, 0011, 0012, 0014, 0015, 0018. HIGH.
- `fly.toml` and `Dockerfile` on `main` — app name `fsb-server`, port 3847, `node:20-alpine` server stage, `node:24-alpine` Angular stage. HIGH.
- `showcase/server/package.json` on `main` — Express 4.21, `ws` 8.19, `better-sqlite3` 11. HIGH.
- `showcase/server/src/routes/pair.js` on `main` — 60-second pairing token shape. The phone binding is 60 days, not this route's 24-hour session. HIGH for the pattern, and the phone must not reuse the dashboard session semantics.
- [AGP 9.5 release notes](https://developer.android.com/build/releases/agp-9-5-0-release-notes) and Google Maven `com.android.tools.build:gradle` metadata (latest stable 9.5.3, 9.6.0-alpha07 is not a release). HIGH.
- [AGP 9.6 release notes](https://developer.android.com/build/releases/agp-9-6-0-release-notes) — confirms 9.0–9.5 default KGP is 2.2.10, and 9.6 is the line that moves the default to 2.4.20. HIGH.
- Kotlin Gradle plugin metadata — 2.4.21 stable, 2.5.0-RC2 latest. HIGH.
- [Android 17 SDK setup](https://developer.android.com/about/versions/17/setup-sdk) — API 37, still labeled Cinnamon Bun Preview in that doc. MEDIUM on whether a given machine already has a stable platform 37.
- [Foreground service types](https://developer.android.com/develop/background-work/services/fgs/service-types) — `connectedDevice` includes a network connection; `dataSync` is the wrong type. HIGH.
- Google Maven: Compose BOM 2026.11.01, CameraX 1.7.0, ML Kit barcode-scanning 17.3.0 (updated 2024-08-07), core-ktx 1.19.1, biometric 1.1.0 stable / 1.4.0-rc01 not stable. HIGH.
- Maven Central: OkHttp 5.5.1, JUnit 4.13.2. HIGH.
- npm: `qrcode` 1.5.4, `oidc-provider` 9.16.0, `jose` 6.2.19, `tsx` 4.23.15. HIGH.
- [Node.js release index](https://nodejs.org/dist/index.json) — 24.23.0 Krypton LTS (2026-11-30), 26.14.0 Lithium LTS, 22.23.5 still in security maintenance. Node 20 EOL 2026-04-30 is from the Node release schedule, corroborated by current secondary writeups. HIGH on 24.23.0 being current Krypton; HIGH on not targeting Node 20.
- `.planning/sources/architecture.md` and `.planning/PROJECT.md` — locked boundaries this stack must serve. HIGH as project constraints, not as version evidence.

---

*Stack research for: FSB for Android — AccessibilityService phone, cloned fsb-mcp-server, terminated relay on fsb-server*
*Researched: 2026-12-01*
