# Architecture Research

**Domain:** An on-phone UI automation runner for iPhone (an XCUITest bundle plus a SwiftUI app) that joins an existing MCP server as a second phone kind, `ios`, beside the shipped Android app
**Researched:** 2026-12-28
**Confidence:** HIGH for the server change and the module map (read and counted in this repository). MEDIUM for the runner's internal structure (built from the SDK headers on this Mac and from techniques read in iCTRL's source). LOW for everything that hangs on a Phase 1 device answer, which is named by its question number each time.

**What this document rests on.** Nothing here was run on an iPhone, a simulator or a build. Every statement about the server and the Android app was read from source and carries a `path:line`. Every statement about how iOS or XCUITest behaves at run time is a design assumption until Phase 1 answers the question named beside it (S1 to S16 in `ios/.planning/sources/architecture.md:137-154`). Where a choice depends on such an answer, the design for each outcome is given. Paths are relative to the repository root. `A/` stands for `android/app/src/main/java/com/fullselfbrowsing/phone/`.

This document describes structure. It records what each Android component does and where its work goes in Swift. It does not assess the Android app's safety code.

## Standard Architecture

### System Overview

```
 COMPUTER                                          IPHONE
┌──────────────────────────────────┐   ┌──────────────────────────────────────────────────────┐
│ agent (any MCP client)           │   │ FSB RUNNER  (Xcode's test host + FSB's UI-test bundle)│
│    │ stdio or HTTP               │   │                                                      │
│    ▼                             │   │  ┌────────────┐ frames ┌───────────────────────────┐ │
│ fsb-mcp-server                   │   │  │ Link       │◄──────►│ Agent                     │ │
│  tools ─► queue ─► bridge        │   │  │ (actor)    │        │ (actor: frame order,      │ │
│  hub            127.0.0.1:7225   │   │  │ NWConnection│       │  held calls, deadlines)   │ │
│  Wi-Fi listener 0.0.0.0:7227 ◄───┼───┼──┤ pings      │        └──────┬──────────┬─────────┘ │
│    TLS, pinned self-signed leaf  │wss│  └────────────┘   decides     │          │ one hop   │
│  cable listener :7228 (Android)  │   │        ┌──────────────────────▼───┐      │ per call  │
│  ~/.fsb/phone-auth.json          │   │        │ Safety state (locked     │      │ Sendable  │
│  ~/.fsb/phone-names.json         │   │        │ classes): supervisor,    │      │ values    │
│  ~/.fsb/phone-endings.json       │   │        │ gate, pause, lease       │      │ only      │
│  ~/.fsb/phone-kinds.json  (new)  │   │        └──────────────────────▲───┘      ▼           │
└──────────────────────────────────┘   │   reads the freeze latch      │  ┌────────────────┐  │
                                       │                               └──┤ UI lane        │  │
 MAC-SIDE SCRIPTS (ios/scripts)        │   Watchdog (off the main      ◄──┤ (@MainActor):  │  │
  build and sign, interop check,       │   thread) answers when the       │ executor,      │  │
  strings to catalog, tool wording,    │   lane does not                  │ settle, refs,  │  │
  tokens, import ban                   │                                  │ projector,     │  │
                                       │                                  │ FSBAutomation  │  │
                                       │                                  └───────┬────────┘  │
                                       │                                 XCUITest │           │
                                       │                                          ▼           │
                                       │                               the app in front       │
                                       ├──────────────────────────────────────────────────────┤
                                       │ SHARED STATE  design A: App Group folder + Keychain  │
                                       │               group + Darwin change signal           │
                                       │               design B: the runner owns everything,  │
                                       │               the app asks it over 127.0.0.1  (S12)   │
                                       ├──────────────────────────────────────────────────────┤
                                       │ FSB APP (SwiftUI): onboarding, QR camera, Overview,  │
                                       │ Safeguard, Vault, Sessions, Settings, microphone     │
                                       └──────────────────────────────────────────────────────┘
```

The arrows that matter:

- The phone dials the computer. Nothing on the phone listens on the network (`ios/AGENTS.md`, "Do not use").
- The server sends requests and the runner answers each one once. The runner also sends three unprompted frames (`device:interruption`, `device:unpaired`, and pings).
- The app never talks to the computer. It talks only to the runner, through shared state.
- XCUITest objects never leave the UI lane. Only plain values cross to the agent.

### Component Responsibilities

| Component | Owns | Does not own | Talks to |
|-----------|------|--------------|----------|
| **fsb-mcp-server, the `ios` kind** (`mcp/src`) | The slot for the phone, its key `ios-<id>`, its stored kind, the tool surface, the queue, per-kind wording, the 30 s wait | Any iPhone logic. No new tool, no second protocol | The runner, over the Wi-Fi listener (`mcp/src/lan-listener.ts`) |
| **FSBPhoneCore** (Swift package, no UIKit, no XCUIAutomation) | Everything that is a translation of platform-free Kotlin: envelope, pairing payload, frame order, projector, ref table, verifier, executor, result words, settle, lease, supervisor, gate, visual session, journal, storyboard, vault model, the voice loop. The protocols for every seam | Any call into iOS beyond Foundation in its main target. Any thread or actor of its own, except the link target | Called by the runner and the app. Tested on a Mac with `swift test` |
| **FSBAutomation** (Swift package, imports XCUIAutomation) | The two seam implementations: screen source and gesture sink. The element mapper, typing, screenshots, the front-app probe, the private fast paths with their public fallbacks, the start-up self-test | Decisions. It never decides whether a call may run | Called only by the runner's UI lane, on the main actor |
| **FSB Runner** (UI-test bundle) | The process that does the work: the never-ending test, the wiring of core to FSBAutomation, the link, the UI lane and its watchdog, approvals and the standing notification, vault fills, stills, triggers, the voice loop | Screens for the owner. It has no UI of its own beyond notifications | The server (wss), the front app (XCUITest), shared state |
| **FSB app** (SwiftUI) | What the owner sees and sets: onboarding, the QR camera, per-app rules, vault editing, session playback and export, settings, the microphone and transcription | The socket, the screen, any guardrail decision | Shared state only |
| **Shared state** | The pairing secret, rules, audit list, vault file and key, sessions and stills, status, a command inbox | Logic | Both processes, under a one-writer rule per item |
| **Mac-side scripts** (`ios/scripts`) | Build and sign (including the entitlement edit the runner template needs), the interop check against the real listener, strings to String Catalog, the autopilot tool wording table, token generation, the import ban for the core target | Anything on the phone at run time | Xcode, `mcp/build`, `android/` sources |

### Trust and process boundaries

| Boundary | What crosses | What holds it |
|----------|--------------|---------------|
| Computer to phone | JSON frames `{id, type, payload}` | TLS to a leaf certificate whose hash came in the QR (`fp`, `mcp/src/phone/pair-qr.ts:23-31`), then a secret minted at pairing. The Wi-Fi listener identifies a phone by its secret alone (`mcp/src/lan-listener.ts:329-337`, `:376-383`) |
| Runner to the app in front | Touches and keys out, element attributes and pixels in | The automation session iOS grants a development-signed UI test. Everything read is untrusted text |
| Runner to FSB app | Files and Keychain items (design A) or sealed requests on loopback (design B) | Same team and group (A), or a per-install key (B). See "App and Runner Sharing" |
| Public API to private API | Calls inside FSBAutomation only | Each private call sits behind a seam with a public fallback, is listed in `ios/docs/`, and is named by the start-up self-test when missing |
| Core to platform | Protocol calls | The core target imports only Foundation; a script fails the build on any other import |

## Recommended Project Structure

```
ios/
├── AGENTS.md  README.md  DEVICE-GAP.md
├── FSB.xcodeproj/                    # checked in: app target, UI-test target, shared schemes
├── FSB/                              # the app
│   ├── App/                          # entry point, tabs, navigation
│   ├── Onboarding/  Overview/  Safeguard/  Vault/  Sessions/  Settings/  Voice/
│   ├── RunnerLink/                   # the app's side of shared state: design A reader/writer or design B client
│   └── Resources/                    # String Catalog (generated), tokens (generated)
├── FSBRunner/                        # the UI-test bundle
│   ├── RunTest.swift                 # the one test that never returns
│   ├── RunnerAgent.swift             # composition root: builds core objects, hands them their seams
│   ├── UILane.swift                  # the main-actor lane: one call at a time
│   ├── Watchdog.swift                # deadlines, the stuck state
│   ├── Approvals.swift               # notification with Allow and Decline; the fallback through the app
│   ├── Standing.swift                # the standing notification, Pause, Stop
│   ├── Probes.swift                  # lock state, front app, diagnostics cache
│   └── Startup.swift                 # recording off, self-test, first dial in front
├── Packages/
│   ├── FSBPhoneCore/
│   │   ├── Package.swift
│   │   ├── Sources/
│   │   │   ├── FSBPhoneCore/         # Foundation only
│   │   │   │   ├── Bridge/  Project/  Act/  Safety/  Session/  Indicator/
│   │   │   │   └── Record/  Vault/  Autopilot/  Voice/  Trigger/  Telemetry/
│   │   │   ├── FSBVaultCodec/        # KDBX: CommonCrypto, CryptoKit, zlib
│   │   │   ├── FSBLink/              # NWConnection WebSocket with the pinned leaf
│   │   │   └── FSBStore/             # Keychain and shared-folder stores
│   │   └── Tests/
│   │       ├── FSBPhoneCoreTests/    # ported tests, the vector runner, source pins on mcp/src
│   │       ├── FSBVaultCodecTests/   # the existing KDBX fixtures
│   │       └── FSBLinkTests/         # frame and TLS-hash tests; the interop check drives this target
│   └── FSBAutomation/
│       ├── Package.swift
│       ├── Sources/FSBAutomation/    # SnapshotSource, ElementMapper, XCGestureSink, Typing,
│       │                             # StillCamera, FrontApp, Private/ (each with its fallback)
│       └── Tests/                    # mapper tests on recorded attribute values, no device
├── scripts/                          # build-and-sign, check-lan-interop, strings-to-catalog,
│                                     # autopilot tool wording, tokens, check-core-imports
├── docs/                             # every private call and its fallback
└── spike/                            # Phase 1 only
```

### Structure Rationale

- **Core is one package with four targets, not one target.** The source document says FSBPhoneCore "imports only Foundation" (`ios/.planning/sources/architecture.md:67`) and in the same sentence places the vault codec in it. The codec needs CommonCrypto, CryptoKit and zlib (`:89`), the socket needs Network (`:87`), and the pairing secret needs Security. So the rule that can be kept is narrower: the `FSBPhoneCore` target imports only Foundation, and the three sibling targets each import a named short list. All four build and test on a Mac. A script (`check-core-imports`) reads the import lines and fails on anything else, as `android/spike/check.mjs` does for the spike.
- **The folders inside the core target copy Android's package names.** A reviewer can open `A/act/Verifier.kt` and `Sources/FSBPhoneCore/Act/Verifier.swift` side by side. The same holds for tests.
- **The link is outside the runner.** If the socket lived in the UI-test target it could only be exercised on a phone. In its own target it is driven on a Mac against the real TLS listener, the way `android/scripts/check-lan-interop.mjs` drives the Kotlin client on the JVM.
- **FSBAutomation links only into the runner.** The app must never load XCUIAutomation. Whether a local package target can import XCUIAutomation without extra search-path settings was not compiled here. If it cannot, the same sources compile directly inside the UI-test target as a folder; nothing else in this document changes.
- **The app's `RunnerLink/` folder is the only place that knows which sharing design is in use.** Screens ask it for rules, status and sessions and never touch a file or a socket themselves, so the S12 answer changes one folder.
- **`FSBRunner/` stays small.** It holds wiring and the parts that need the runner's process (notifications, the test method). Anything that can be tested without a phone belongs in a package.

## The Server Change: A Second Phone Kind

### How many sites

Counted with `grep` over `mcp/src` at this commit (package version 1.1.0):

| Measure | Count |
|---------|-------|
| Lines that mention `android` in any case | 89, in 22 files |
| Lines of kind logic (a comparison, a literal kind, a key prefix, a type, the package pattern) | 49, in 11 files |
| Lines of wording an agent or a person reads | 22, in 12 files (7 of them not in the list above) |
| Lines that stay as they are (the adb installer, comments, "Android Studio") | the rest |

So the change touches about 71 lines in 18 files, plus one entry point that holds no literal (`mcp/src/lan-listener.ts`) and the storage file (`mcp/src/phone/phone-auth.ts`). The source document's "about 45 literal sites" (`ios/.planning/sources/architecture.md:189`) is close for kind logic and leaves out the wording.

### Kind logic, site by site

| File | Lines | What is there now | What it becomes |
|------|-------|-------------------|-----------------|
| `mcp/src/types.ts` | 161 | `BrowserKind = 'chrome' \| 'safari' \| 'android'` | Add `'ios'`. The file's sha256 is pinned (see "Pins") |
| `mcp/src/browser-routing.ts` | 18 | `BROWSER_KINDS` list, read by `matchBrowser` at `:231` | Add `'ios'`, so `browser: "ios"` resolves by kind alone |
| | 20, 40-43 | `PHONE_KEY_PREFIX = 'android-'`, used by `onlyPhonesConnected` | A list of phone kinds; the prefix test covers each |
| | 28 | `isBrowserKind` | Accept `'ios'` |
| | 186 | `pickDefaultBrowser` leaves out `kind !== 'android'` | Leave out every phone kind |
| `mcp/src/bridge.ts` | 507, 933, 989, 1165, 1204, 1281, 1592, 2246, 2717, 2723, 2731, 2763, 2973, 2991, 3068, 3077, 3164, 4135 | 18 comparisons of a slot's or roster entry's kind with `'android'` | One predicate, `isPhoneKind(kind)` |
| | 1294 | `_phoneRosterFields` returns `kind: 'android'` | Returns the slot's own kind |
| | 2581, 2590, 2623 | `_attachDevice` passes the literal to `_identityOf`, `_keyFor` and the slot | Takes the kind as a parameter |
| `mcp/src/phone/adapt.ts` | 29-31 | `isPhoneBrowser(key)` is `key.startsWith('android-')` | Delegates to the predicate in `browser-routing.ts`. Its callers in five other files then cover both kinds with no edit at the call |
| `mcp/src/phone/browser-entry.ts` | 33, 113-117 | `ANDROID_PACKAGE_PATTERN`, which refuses a hyphen | A pattern per kind (see "Diagnostics") |
| | 57, 77 | `kind: 'android'` in two entry types | The phone-kind type |
| | 145 | A diagnostics reply is dropped unless `reply.kind === 'android'` | Accepted when it equals the slot's kind |
| | 170, 192, 197, 201 | Entry literal; the roster filter; the key of an away phone built with `'android'` | The entry's or the stored pairing's kind |
| `mcp/src/phone/pairing-end.ts` | 149, 158, 160, 167, 236 | Names an away phone and matches `browser === 'android'` | The stored kind; either kind word |
| `mcp/src/phone/forget-phone.ts` | 17, 22 | `browserKeyStems('android', ...)`, `startsWith('android-')` | The stored kind; either prefix |
| `mcp/src/phone/call-roster.ts` | 13 | `name === 'android' \|\| isPhoneBrowser(name)` | Either kind word |
| `mcp/src/tools/browsers.ts` | 237, 241 | Chooses the phone's own entry shape by `kind === 'android'` | The predicate |
| `mcp/src/agent-bridge.ts` | 188 | Leaves phones out of last-focused | The predicate |
| `mcp/src/browser-wake.ts` | 208, 238 | "Is any non-phone attached" | The predicate |

The key itself needs no new code. `browserKeyStems(kind, ...)` builds `${kind}-${id}` (`mcp/src/browser-routing.ts:84-102`), `ios-1a2b3c4d` fits `BROWSER_KEY_PATTERN` (`:16`), and `_keyFor` takes the kind as an argument already (`mcp/src/bridge.ts:1321`).

### Wording, site by site

| File | Lines | Text | Change |
|------|-------|------|--------|
| `mcp/src/browser-routing.ts` | 36-37 | `PHONE_ONLY_HINT` says `browser: "android"` | Name the kind that is attached |
| `mcp/src/phone/browser-entry.ts` | 47-53 | `PHONE_USAGE`: Back, recents, "when Android allows them" | One text per kind |
| `mcp/src/phone/pairing-end.ts` | 76-78, 94, 110-115 | Recovery steps: Accessibility settings, Advanced Protection, the cable | One text per kind. Lines 76-78 and 110-115 hold no `android` literal and are still Android-only |
| `mcp/src/phone/forget-phone.ts`, `mcp/src/index.ts` | 61; 154 | Example `android-1a2b3c4d` | Show both shapes |
| `mcp/src/phone/pair-tool.ts` | 456-457 | `PAIR_PHONE_DESCRIPTION`: "the FSB Android app", kind `android` | Both apps, both kinds |
| `mcp/src/phone/phone-prompts.ts` | 14 | "Drive a nearby Android phone" | "a nearby phone" |
| `mcp/src/tools/browsers.ts` | 40 | `LIST_BROWSERS_DESCRIPTION` | Both kinds |
| `mcp/src/phone/observation-tools.ts` | 4, 10, 15, 61 | "Android package name", "Android accessibility ref or resource ID" | Kind-neutral: "app id (an Android package or an iPhone bundle id)" |
| `mcp/src/phone/capability-tools.ts` | 3, 9, 25 | "Android intents, deep links, app shortcuts" | Kind-neutral, or per kind if the registry allows |
| `mcp/src/phone/recording-tools.ts` | 9, 20, 31 | "recorded Android sessions" | "recorded phone sessions" |
| `mcp/src/phone/parity-tools.ts` | 23, 46, 66 | "Android snapshot field reference", "foreground Android app" | Kind-neutral |

These thirteen tool strings are registered once for the server, not once per phone, so they cannot say "Android" to an agent that is driving an iPhone. No tool is added or removed, so nothing that counts tools moves.

Staying as they are: `mcp/src/phone/install-phone.ts:43,48,71` and `mcp/src/index.ts:161` (the adb installer, which is Android's), and the comments at `mcp/src/phone/phone-name.ts:1` and `mcp/src/phone/interruption.ts:2`.

### How the phone states its kind

An optional key in the payload of the first frame:

```
{"id":"pair","type":"device:pair","payload":{"token":"...","kind":"ios"}}
{"id":"auth","type":"device:auth","payload":{"secret":"...","origin":"fsb-device://<id>","name":"...","kind":"ios"}}
```

- **Why the payload.** The Wi-Fi listener reads only the first frame's body: `body.token` at `mcp/src/lan-listener.ts:269` and `body.secret` at `:329`. It never reads the Origin header. Only the hub port does (`mcp/src/bridge.ts:2369-2376`), and an iPhone never uses the hub port, because that is the adb path.
- **Absent means `android`.** Today's Android app sends `{token}` and `{secret, origin, name?}` (`A/bridge/BridgeClient.kt:1180-1200`) and keeps working untouched.
- **A value that is neither `android` nor `ios` is refused** the way a malformed first frame is (`_reject`, `mcp/src/lan-listener.ts:385-389`), and before `consumePairingToken` runs, so a wrong kind does not burn the code. A wrong kind must not fall through to `android`, because the key is built from the kind and may not move afterwards.
- **One helper for all three ways in.** `_handleFirst` in the listener (`mcp/src/lan-listener.ts:255-341`), and `_acceptDevicePair` (`mcp/src/bridge.ts:2478`) and `_authenticateDevice` (`:2414`) on the hub port, read the kind through the same function, so the cable path cannot drift from the Wi-Fi path.
- **Optional, recommended:** the server echoes `kind` in `device:paired` (`mcp/src/lan-listener.ts:318`). A runner that gets no echo knows the server is too old to know iPhones and can tell the owner to update it. Without the echo the runner cannot tell (see the version table below).

### Where the kind is stored

`phone-auth.json` cannot take it. A binding is valid only with exactly its keys: `isDeviceRecord` allows `deviceId`, `secret`, `expiresAt` and `endedBy` (`mcp/src/phone/phone-auth.ts:188-197`), `isPhoneAuthState` allows four top-level keys (`:213-222`), and `serialize` writes three keys per binding (`:232-248`). The comment at `:87-93` gives the reason: fsb-mcp-server 1.0.0 opens the file only in that exact shape, so anything new goes in a file it never opens.

Two side files already follow that rule and are the model: `phone-endings.json` (`:404-469`) and `phone-names.json` (`:472-515`, written by `keepPhoneName` at `:696-709`).

**Design: a third side file, `~/.fsb/phone-kinds.json`.**

```
{"version": 1, "kinds": [{"deviceId": "<id>", "kind": "ios"}]}
```

1. Written only under the phone-file lock, as `keepPhoneName` is.
2. Holds only kinds other than `android`. No entry means `android`, so a computer that has only ever paired Android phones never gets the file.
3. Written in the same locked write as the binding. `consumePairingToken` (`mcp/src/phone/pair-qr.ts:125-156`) takes the kind as an argument and `writePhoneFile` (`mcp/src/phone/phone-auth.ts:574-584`) writes the kind before the phone file, so a binding never exists without its kind. The key is built from the kind inside `_attachDevice` (`mcp/src/bridge.ts:2590`), so the kind must be on disk before the attach.
4. Dropped with its binding, as `dropNamesOfOthers` does for names (`mcp/src/phone/phone-auth.ts:506-515`).
5. At sign-in the order is: the stored kind; else the kind the phone states, which is then stored, so a lost side file heals itself; else `android`. The stored kind wins, so a key never moves between `android-<id>` and `ios-<id>` once set.
6. `readPhonePairings()` (`:733-750`) returns the kind with each device.

**Why it must be stored and not only stated at each sign-in.** Three places name a phone that is not connected, from the stored pairing alone: the away list in `list_browsers` (`mcp/src/phone/browser-entry.ts:190-209`, key built at `:197`), `--forget` (`mcp/src/phone/forget-phone.ts:17-22`), and the pairing-end words (`mcp/src/phone/pairing-end.ts:149,167,236`). With no socket there is nobody to ask.

**Threading the kind through the attach.** `attachAuthenticatedDevice` takes `{authenticated, deviceId, link?}` (`mcp/src/bridge.ts:1079-1100`) and gains `kind?`. `_attachDevice(ws, deviceId, link, cameIn)` (`:2572-2577`) gains a kind parameter and uses it at `:2581`, `:2590` and `:2623`. The listener's `_identity()` (`mcp/src/lan-listener.ts:352-354`) passes it.

### Diagnostics

The iPhone answers `mcp:get-diagnostics` with the same keys Android uses (`A/Diagnostics.kt:13-26`) and its own kind:

```
{"success": true, "kind": "ios", "model": "...", "appVersion": "...",
 "foregroundPackage": "<bundle id>", "foregroundLabel": "...", "windowCount": 1}
```

Keeping the key name `foregroundPackage` means `readPhoneDetails` (`mcp/src/phone/browser-entry.ts:139-158`) changes in two places only:

- Line 145 compares `reply.kind` with the slot's kind, which its caller has (`mcp/src/tools/browsers.ts:241` holds the roster entry).
- `packageName()` (`:113-117`) picks the pattern by kind. The Android pattern (`:33`) requires each segment to start with a letter and allows underscores, and refuses hyphens. Apple's documented set for a bundle id is letters, digits, hyphen and period, so the iPhone pattern is `^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$` within the same 255 characters. The underscore is allowed on purpose: this is a shape check on text a phone sent, not a validity check. (The character set is from Apple's `CFBundleIdentifier` reference as recalled, not fetched today. Confirm it when the pattern is written.)

### What each mix of versions does

Read from the code, not run:

| Server | Phone | Result |
|--------|-------|--------|
| New | Today's Android app (no kind) | `android-<id>`, as now |
| New | iPhone (`kind: "ios"`) | `ios-<id>` |
| Old (1.1.0 or earlier) | iPhone | The unknown payload key is ignored, so the iPhone pairs and attaches as `android-<id>`. Its diagnostics reply is dropped at `browser-entry.ts:145`, so it lists with no model or front app, and every text calls it an Android phone. When the server is later updated, the first sign-in stores `ios` and the key changes once to `ios-<id>` |
| New hub, old relay process | iPhone | Several server processes can run and only one holds the ports. An older process reading the hub's roster drops every entry whose kind it does not know (`parseRoster`, `mcp/src/bridge.ts:490`), so an agent on that process does not see the iPhone until its client restarts |

Two consequences for the roadmap. First, ship the server change in an fsb-mcp-server release well before the iPhone app is given to anyone, so the "old server" and "old relay" rows are rare by then. An unused `ios` kind in a released server changes nothing for anyone. Second, the app's setup text should name the lowest server version that knows iPhones.

### Ordered change list

1. **One place for phone kinds.** In `browser-routing.ts` (it imports only `types.js`, so `phone/adapt.ts` can call it with no cycle): `PHONE_KINDS = ['android', 'ios']`, `isPhoneKind`, and a key test that covers each prefix. `BrowserKind` gains `'ios'` (`types.ts:161`). Roll the hash pin in the same commit.
2. **Replace the comparisons.** The 18 in `bridge.ts`, and `tools/browsers.ts:237,241`, `agent-bridge.ts:188`, `browser-wake.ts:208,238`, `browser-entry.ts:192`, `call-roster.ts:13`, `adapt.ts:30`. After this step behaviour is unchanged, because no slot of kind `ios` can exist yet. This is the step to land and test alone.
3. **Store the kind.** The side file in `phone-auth.ts`, the kind argument on `consumePairingToken`, `readPhonePairings` returning it.
4. **Read the kind on the wire.** The helper, used by `_handleFirst`, `_acceptDevicePair` and `_authenticateDevice`. Optionally the echo in `device:paired`.
5. **Thread it through the attach.** `attachAuthenticatedDevice`, `_attachDevice`, `_phoneRosterFields` (`bridge.ts:1294`).
6. **Keys and names of away phones.** `browser-entry.ts:197`, `pairing-end.ts:149,158,160,167,236`, `forget-phone.ts:17,22`.
7. **Diagnostics.** The kind check and the pattern per kind; the two entry types.
8. **Wording.** Per-kind `PHONE_USAGE` and pairing-end texts; the hint; the thirteen tool strings; the four descriptions and help lines.
9. **Tests.** A scripted iPhone beside the scripted Android phone (the fake phone in `mcp/test/phone-slot.test.ts` is the model): pairs with `kind: 'ios'`, lists as `ios-<id>`, answers diagnostics as `ios` with a hyphenated bundle id, is named while away, is forgotten by its id, appears in a relayed roster, is dropped by a roster parser that does not know it, and is refused with an unknown kind without burning the code. Every existing Android test stays as it is, apart from the pins below.
10. **Built files and version.** Rebuild and commit the six tracked `mcp/build` files (`config-writer.js`, `index.js`, `install.js`, `platforms.js`, `version.d.ts`, `version.js`); `index.ts:154` changes, so `index.js` does.

### Pins this change breaks

| Pin | Where | Why it breaks |
|-----|-------|---------------|
| sha256 of `mcp/src/types.ts` | `tests/extension-ui-locale.test.js:198-201` | Line 161 changes |
| Exact text of `bridge.ts:2731` | `android/app/src/test/java/com/fullselfbrowsing/phone/bridge/BridgeFindTest.kt:534` | The line holds `from?.kind === 'android'`. This is an Android unit test, so the server change fails the `android` CI job unless the pin is rolled with it. The source document does not list it |
| `PAIR_PHONE_DESCRIPTION` opening | `mcp/test/pair-phone.test.ts:1158` | If the first sentence changes |
| `LIST_BROWSERS_DESCRIPTION` and the hint | `mcp/test/phone-list-browsers.test.ts:1127,1235-1236` | They assert `browser: "android"` is present. Keep that phrase in the new wording and these hold |
| The CI `needs:` list | `tests/mcp-native-host-packaging.test.js:1082`, with `.github/workflows/ci.yml:324,335` | Not in Phase 2. It breaks when the `ios` job is added (Phase 3) |

Not broken, and worth knowing: twelve Android test files read server source (the source document says ten). Besides `BridgeFindTest.kt` they include `BridgeBindingEndedTest.kt:246-266` (the text of `_closeUnpairedPhone`, `_preparePhoneSend` and `_closeDeviceUnauthenticated`) and `HeldStartTest.kt:27-40` (the waits in `mcp/src/tools/manual.ts` and text in `adapt.ts`). Step 2 must leave those functions' pinned lines alone or roll each pin. Run `./gradlew :app:testDebugUnitTest` in `android/` after every step, since `npm test` does not run it.

## Module Map: Kotlin to Swift

Sizes are `wc -l` over `A/` (about 62,900 lines in 15 packages and four top-level files). Each file was classed by its imports: no Android or library import, a library import only (OkHttp, kotpass, okio), or an Android import. Three ways to carry a file over:

- **Translate**: platform-free. It goes to the core target line by line, with its test file.
- **Mapper**: the file is mostly calls into Android. Its job is done again on iPhone behind the same seam.
- **New**: no Kotlin worth following; the Android file is a reference for behaviour only.

### By package

| Android package | Files | Lines | Translate | Mapper or new | Not carried |
|-----------------|-------|-------|-----------|---------------|-------------|
| `act` | 24 | 3,938 | 2,226 | 1,712 | 0 |
| `project` | 11 | 2,088 | 1,397 | 691 | 0 |
| `safety` | 14 | 1,748 | 1,178, plus the rules half of `AppAccess.kt` (547) | the store half of `AppAccess.kt` | 23 |
| `session` | 18 | 3,711 | 265 | a lock-state probe | 3,446 |
| `bridge` | 8 | 2,112 | 1,573 | 539 | 0 |
| `indicator` | 21 | 4,644 | 621 | 348 | 3,675 |
| `record` | 16 | 2,486 | 1,393 | 1,093 | 0 |
| `vault` | 24 | 8,486 | 852, and 2,779 more once the codec exists | 4,855 | 0 |
| `autopilot` | 17 | 3,461 | 2,147 | 1,314 | 0 |
| `voice` | 8 | 1,481 | 976 | 505 | 0 |
| `trigger` | 2 | 344 | 235 | 109 | 0 |
| `capability` | 3 | 635 | 0 | 635 | 0 |
| `telemetry` | 11 | 988 | most of it | the sender | 0 |
| `update` | 11 | 1,005 | 0 | 0 | 1,005 |
| `shell` | 90 | 23,464 | 0 | 23,464 (SwiftUI, new) | 0 |
| top level | 4 | 2,268 | 33 | 2,191 | 44 |

About 13,000 lines translate directly and about 2,800 more translate against the new codec. That is roughly a quarter of the whole app, or about 40% of everything outside `shell/`. The source document's "about 36%" (`ios/.planning/sources/architecture.md:131`) was not reproduced; it is the same order of size.

### By file

**`act` to `FSBPhoneCore/Act` and FSBAutomation**

| File (lines) | Home | How |
|--------------|------|-----|
| `ActionExecutor.kt` (701) | Core | Translate. Its constructor takes the supervisor, the sink, the ref table, a badge and sixteen further parameters, most of them lookups (`A/act/ActionExecutor.kt:30-79`). The badge (`indicator.OverlayBadge`) becomes a small notice protocol |
| `ResultWords.kt` (522), `Verifier.kt` (165), `SettledWait.kt` (86), `ScrollPaths.kt` (97), `EdgeLoop.kt` (87), `ScreenshotAsk.kt` (83), `TextTarget.kt` (76), `ScreenshotGate.kt` (74), `HeldStart.kt` (67), `GestureSink.kt` (65), `GestureWait.kt` (49), `ScreenshotPolicy.kt` (48), `RecentApps.kt` (43), `WebTabs.kt` (27), `StuckWatch.kt` (20), `StaleRef.kt` (16) | Core | Translate |
| `PlatformGestureSink.kt` (830) | FSBAutomation `XCGestureSink` | Mapper |
| `ScreenshotGrab.kt` (405) | FSBAutomation `StillCamera` | Mapper |
| `Perception.kt` (206), `WindowParts.kt` (120) | Core for the answer shapes, FSBAutomation for the lookups | Mapper |
| `AppCatalog.kt` (67), `AppNames.kt` (40), `UrlHandlers.kt` (44) | Core `LearnedApps` plus FSBAutomation `AppOpener` | New. iOS does not let an app list the others (S16), so the catalog is what FSB has seen and opened |

**`project` to `FSBPhoneCore/Project` and FSBAutomation**

| File (lines) | Home | How |
|--------------|------|-----|
| `Projector.kt` (615) | Core | Translate, after two changes named under "Decisions the port forces" |
| `RefTable.kt` (254), `Scrollers.kt` (158), `VaultFieldRules.kt` (128), `ScreenCapture.kt` (114), `UiNode.kt` (78), `DomProjector.kt` (50) | Core | Translate |
| `WindowMapper.kt` (117) | FSBAutomation `ElementMapper` | Mapper. `A/project/WindowMapper.kt:31-78` is the model: one function that fills a `UiNode` from a platform node |
| `LiveTree.kt` (398), `ShownWindows.kt` (155), `WindowFilter.kt` (21) | FSBAutomation `SnapshotSource` | Mapper. "Windows" become the front app plus the system's own alerts |

**`safety` to `FSBPhoneCore/Safety`**

| File (lines) | Home | How |
|--------------|------|-----|
| `SafetySupervisor.kt` (263), `AuditLog.kt` (268), `ConfirmationGate.kt` (180), `PasswordMask.kt` (110), `InjectionHook.kt` (96), `EffectClassifier.kt` (60), `SensitiveApps.kt` (56), `TypedSecrets.kt` (51), `PillTouches.kt` (37), `RecorderPolicy.kt` (31), `PauseLatch.kt` (16), `DataMark.kt` (10) | Core | Translate. The decision order in `decide` (`A/safety/SafetySupervisor.kt:34-118`) is copied step for step and pinned by a shared vector |
| `AppAccess.kt` (547) | Core for the rules object (`:34`), FSBStore for the store (`:301`) | Translate the rules; mapper for the store, which is a file in shared state |
| `AdvancedProtectionProbe.kt` (23) | None | Android-only |

Platform data inside otherwise platform-free files needs an iPhone table beside the Android one: app id lists in `SensitiveApps.kt` and `record/PackageGuides.kt`, the system-screen names in `EffectClassifier.kt`, and smaller lists in `indicator/KillSwitch.kt`, `project/VaultFieldRules.kt` and `act/WebTabs.kt`. Keep each as data chosen by platform, with the logic shared.

**`session` to `FSBPhoneCore/Session` and the runner**

| File (lines) | Home | How |
|--------------|------|-----|
| `DriverLease.kt` (108), `CallClass.kt` (34), `SessionEnd.kt` (123) | Core | Translate |
| Lock state | Runner `Probes.swift` | New. The reply is the existing `locked` word (`A/act/ResultWords.kt:235`). What can be read while locked is S10 |
| `ProtectedSessionController.kt` (902), `PrivacyPixels.kt` (514), `KeyguardAutoUnlock.kt` (468), `AndroidProtectedSession.kt` (292), `LockFrameViews.kt` (277), `TouchToLockLayer.kt` (220), `PrivacyPainter.kt` (166), `PrivacyGrid.kt` (126), `WakeActivity.kt` (122), `LockFrame.kt` (91), `ProtectedSessionStore.kt` (80), `AndroidKeyguardUnlock.kt` (55), `WakeReady.kt` (50), `KeyguardUnlock.kt` (48), `FullRate.kt` (35) | None | An iPhone app cannot draw over other apps, take touches over them, or unlock the phone. Whether the iPhone ever sends `device:interruption` is a Phase 6 choice; the server accepts it from any phone kind once the comparisons are replaced (`mcp/src/bridge.ts:2717`) |

**`bridge` to `FSBPhoneCore/Bridge`, FSBLink, FSBStore**

| File (lines) | Home | How |
|--------------|------|-----|
| `BridgeClient.kt` (1,307) | Core | Translate against a socket protocol. The frame order in `handle` (`A/bridge/BridgeClient.kt:287-348`) and `handleAction` (`:355-405`) is the part to keep exact. The handler hooks (`:50-135`) become `async` closures |
| `PairingPayload.kt` (119), `PendingPair.kt` (57), `Envelope.kt` (55), `PairingEnd.kt` (35) | Core | Translate |
| `LanFinder.kt` (370) | Core for the order of attempts, FSBLink for the lookup | Translate the policy. Network.framework resolves a `.local` name itself |
| `TokenStore.kt` (103) | FSBStore | Mapper. Same fields (secret, device id, expiry, dial, purpose, fp, host), kept in the Keychain |
| `PinnedTls.kt` (66) and the OkHttp socket inside `BridgeClient.kt` | FSBLink | New: `NWConnection`, `NWProtocolWebSocket`, a verify block that hashes the leaf |

**`indicator` to `FSBPhoneCore/Indicator` and the runner**

| File (lines) | Home | How |
|--------------|------|-----|
| `VisualSession.kt` (448), `IconActivity.kt` (69), `KillSwitch.kt` (53), `ResumeAsk.kt` (26), `Attached.kt` (25) | Core | Translate. `VisualSession.kt` imports `org.json`, `record.PackageMemory` and `shell.NoticeCopy`; the last becomes a copy protocol |
| `AgentNotifier.kt` (237), `RequestNotifier.kt` (111) | Runner `Standing.swift`, `Approvals.swift` | New, on `UNUserNotificationCenter` |
| `OverlayBadge.kt` (831), the pill files (`PillPainter.kt` 905, `PillGeometry.kt` 177, `PillView.kt` 118, `PillReel.kt` 107, `PillLayers.kt` 65), `VoicePillPainter.kt` (615), `VoicePill.kt` (179), `VoicePillShape.kt` (65), `FeedbackPainter.kt` (212), `CssMotion.kt` (203), `GlowMath.kt` (100), `FirstFrameClock.kt` (37), `VolumeChord.kt` (61) | None | Drawing over other apps. If Phase 7 shows FSB's state in a Live Activity, these are the reference for its look, not code to port |

**`record` to `FSBPhoneCore/Record`, the runner and the app**

| File (lines) | Home | How |
|--------------|------|-----|
| `SessionRecording.kt` (304), `SessionJournal.kt` (236), `RecordingStore.kt` (189), `PackageMemory.kt` (164), `RecordingTimeline.kt` (145), `Storyboard.kt` (133), `SessionRecorder.kt` (60), `SessionGrace.kt` (51), `RecordingTools.kt` (50), `RunFollower.kt` (31), `PackageGuides.kt` (30) | Core | Translate. `SessionJournal.kt:168` writes `device: "android"`; the iPhone writes `"ios"`. No reader of that field was found outside `android/` |
| `VideoExport.kt` (278), `Gallery.kt` (64) | App | New: `AVAssetWriter`, add-only Photos |
| `UsageMeter.kt` (594), `UsageStore.kt` (37), `DebugLog.kt` (120) | Core for the counting rules, FSBStore for the store | Mapper. `UsageMeter.kt` needs a read during planning to split rules from storage |

**`vault` to `FSBPhoneCore/Vault`, FSBVaultCodec, FSBStore, the app**

| File (lines) | Home | How |
|--------------|------|-----|
| `CardReader.kt` (270), `VaultFillCheck.kt` (175), `VaultRewrap.kt` (146), `DevicePinStatus.kt` (111), `VaultRecovery.kt` (110), `CardNumbers.kt` (40) | Core | Translate |
| `VaultModel.kt` (805), `VaultSequence.kt` (387), `KdbxHeaderCheck.kt` (355), `VaultExport.kt` (302), `VaultFile.kt` (240), `VaultIndex.kt` (233), `VaultEdit.kt` (196), `DevicePinEntry.kt` (188), `VaultMigration.kt` (73) | Core, on top of FSBVaultCodec | Translate once the codec's types exist. These import kotpass or okio, so each needs its library types swapped for the codec's. `VaultModel.kt:188` holds `androidapp://`; `iosapp://<bundle id>` goes beside it |
| The KDBX codec itself | FSBVaultCodec | New. Android uses the kotpass library, so there is no Kotlin to translate. The fixtures under `android/app/src/test/resources/kdbx/` are the tests |
| `VaultImport.kt` (1,639), `VaultStore.kt` (1,163), `VaultLock.kt` (710), `LockPinVault.kt` (468), `VaultController.kt` (368), `VaultKeyWrap.kt` (264), `VaultTabKey.kt` (111), `PhoneVault.kt` (77), `VaultBiometric.kt` (55) | FSBStore, the runner (fills), the app (editing, import, unlock) | Mapper or new. Key wrapping moves to the Keychain. Which process may open the vault is set under "App and Runner Sharing" |

**`autopilot` and `voice` to `FSBPhoneCore/Autopilot`, `/Voice`, the runner and the app**

| File (lines) | Home | How |
|--------------|------|-----|
| `AutopilotLoop.kt` (651), `LoopHistory.kt` (272), `AutopilotTools.kt` (263), `LoopContext.kt` (222), `SpokenTasks.kt` (184), `VoiceFaces.kt` (183), `Messages.kt` (128), `BridgeHands.kt` (107), `StreamedReply.kt` (97), `TalkThreads.kt` (40) | Core | Translate. `BridgeHands.kt:1-40` is what makes a loop step the same frame a terminal sends |
| `VoiceHost.kt` (342), `VoiceSession.kt` (273), `SpeechText.kt` (220), `VoiceDetector.kt` (121), `Used.kt` (20) | Core | Translate |
| `OpenRouterChat.kt` (223), `OpenRouterSignIn.kt` (116), `OpenRouterApi.kt` (85) | Core `Autopilot`, behind an HTTP protocol; the client in the runner | Translate the request and reply shapes; the OkHttp calls become `URLSession`. The ban on `URLSession` in `ios/AGENTS.md` is for the pinned socket only |
| `VoiceAutopilot.kt` (384), `FsbTrial.kt` (238), `OpenRouterAccount.kt` (204), `OpenRouterConnect.kt` (64) | Runner (the loop's host), app (sign-in screens) | Mapper |
| `Transcription.kt` (238), `Microphone.kt` (193), `VoiceService.kt` (74) | App | New: the Speech framework and the microphone live in the app |

**The rest**

| File (lines) | Home | How |
|--------------|------|-----|
| `trigger/LiveTriggers.kt` (235) | Core | Translate. `:174` tests `className.endsWith("EditText")`; on iPhone the `editable` flag carries that |
| `trigger/TriggerCondition.kt` (109) | Core | Translate with its library import replaced. Triggers run by polling on iPhone (Phase 10), since there is no event stream |
| `capability/*` (635) | Core for the catalog shape, runner for links and Shortcuts | New |
| `telemetry/*` (988) | Core | Mostly translate |
| `update/*` (1,005) | None | An iPhone app cannot replace itself |
| `shell/*` (23,464) | The app | New SwiftUI. Android's screens and `strings.xml` are the reference |
| `PhoneAccessibilityService.kt` (2,191) | Runner: `RunnerAgent.swift` and `UILane.swift` | New wiring with the same hook shapes: `dispatchAction` (`:1243-1289`), `readWindows` (`:1123`), `projectSnapshot` (`:1138`), `dispatchPerception` (`:1544`), `listAppWindows` (`:1561`), `diagnostics` (`:1594`), `actionContext` (`:1829`), `showGate` (`:1845`), `stopAgent` (`:1973`), `unpair` (`:1424`) |
| `Diagnostics.kt` (33) | Core | Translate, with `kind: "ios"` |

### The seams and what each hides

| Seam (Swift protocol in core) | Kotlin model | Platform types it must hide | Implemented in |
|-------------------------------|--------------|------------------------------|----------------|
| Screen source | `ScreenCapture.Source<N>` (`A/project/ScreenCapture.kt:31-38`) | `XCUIElementSnapshot`, `XCUIElement`, `XCUIApplication`, `XCUIElement.ElementType`, `CGRect`, any private snapshot request | FSBAutomation |
| Gesture sink | `GestureSink` (`A/act/GestureSink.kt:5-65`) | `XCUICoordinate`, the touch and keyboard methods of `XCUIElement`, `XCUIDevice` buttons, any private touch record | FSBAutomation |
| Device socket | `DeviceSocket` and `SocketEvents` (`A/bridge/BridgeClient.kt:1254-1265`) | `NWConnection`, `NWProtocolWebSocket`, the TLS verify block. The Kotlin seam passes an `okhttp3.WebSocket` through; the Swift one passes only frames and close codes | FSBLink |
| Secret store | `TokenStore` | Keychain items and access groups | FSBStore |
| File store | `AppAccessStore`, `RecordingStore`, the vault file | A folder URL (the shared folder or the runner's own) | FSBStore |
| Notifier | `AgentNotifier`, `RequestNotifier`, `OverlayBadge` | `UNUserNotificationCenter`, categories, actions | Runner |
| Clock | `SettleClock` (`A/act/SettledWait.kt:3-25`) | How a wait passes time on the main thread | Core (`InstantSettle` for tests), runner (real) |
| Front app, lock state, app opener, still camera | lookups passed to `ActionExecutor`; `ScreenshotGrab` | `XCUIApplication` state, the lock-state signal, `XCUIScreen`, `XCUIScreenshot` | FSBAutomation, runner |
| HTTP for the model and the trial | OkHttp in `autopilot/` | `URLSession` | Runner |

The public snapshot gives each element: identifier, frame, value, title, label, element type, enabled, placeholder, selected and focus (`XCUIElementAttributes.h` in Xcode 27.3's SDK on this Mac). It has no visible, clickable, checked or password attribute. The mapper derives those: password from the `SecureTextField` type, clickable from the type, visible from the frame against the viewport, checked from the value of a switch-like type.

### Decisions the port forces

These are places where "translate the file" is not enough. Each should be settled when Phase 4 is planned.

**1. Role and region are read from Android class names.** `Projector.role` takes the role from the end of `className`: `EditText`, `Switch`, `RadioButton`, `CheckBox`, `Spinner`, `SeekBar`, `ProgressBar`, `Button`, `ImageView` (`A/project/Projector.kt:405-424`). `regionOf` looks for `dialog`, `toolbar`, `actionbar`, `appbarlayout`, `header`, `bottomnavigation`, `navigationbarview`, `navigationrail`, `sidebar` and `footer` in the class name and the resource id (`:441-455`). XCUITest's type names cannot be passed through as they are: `NavigationBar` and `TabBar` would match no region, `Alert`, `Sheet` and `Popover` would not be dialogs, and `Toolbar` would become Header where the plan wants Footer (`ios/.planning/sources/architecture.md:168`). There is also no class rule that yields `link`; that role comes only from `webRole` (`:427-439`).

- **Recommended: two optional hints on `UiNode`, in both languages.** `roleHint` and `regionHint`, absent by default. The projector uses a hint when present and its class rules otherwise. `webRole` is the precedent: a role the platform supplies that already wins over the class rule (`A/project/UiNode.kt:53`, `Projector.kt:406`). Android's mappers never set the hints, so Android's output cannot change, and the existing projector tests prove it. The iPhone mapper keeps the true type name in `className` and sets the hints from one table. `get_attribute` with `class` returns `className` to the agent (`A/act/Perception.kt:110`), so the true name matters. Cost: about ten lines in two shipped Kotlin files, and the owner's agreement to touch them.
- **Fallback, with no Kotlin edit: a closed list of class tokens.** The iPhone mapper writes Android-shaped names chosen to satisfy the existing rules (`Switch`, `CheckBox`, `Spinner`, `ActionBar`, `BottomNavigationView`, `Dialog`, `Footer`), sets `editable` and `heading` for text fields and titles, and sets `webRole` for links. It works unchanged, but `get_attribute class` then reports a made-up name.

Either way a shared vector file holds iPhone-shaped trees and their expected snapshot text, and the Kotlin projector must pass it too. `isKeyboard` needs nothing: the type name `Keyboard` already matches (`:457-460`). The resource-id half of `regionOf` will also fire on an app's accessibility identifier, since the identifier is what fills `resourceId` for the ref key; a vector should record that this is intended.

**2. The header's Activity field has no iPhone source.** The projector writes `| Activity: <activity> |` (`A/project/Projector.kt:88-98`) and builds `url = "app://<app>/<activity>"` (`:124`). The verifier reads the header back with a pattern that needs one token without spaces there, or it treats scroll, keyboard, viewport and focus as absent as well (`A/act/Verifier.kt:116-118`). The comment at `:114-115` says the text from the last ` | Activity: ` on must be the projector's own, so that an app's label cannot set those fields. The plan's mapping table does not mention this field. **Recommended:** one fixed token that the projector owns, the same for every iPhone screen, so `url` changes when the app changes and not otherwise. Do not put a navigation title or any other text from the app there.

**3. Window id and tab id.** The ref key starts with `windowId` (`A/project/RefTable.kt:113-118`) and the projector prints `tabId` from it (`Projector.kt:125`). iPhone has no window id. A small table in core gives each bundle id an integer for the life of the runner; the mapper writes it as `windowId`. `list_tabs` answers from the same table.

**4. Two Android imports in the projector.** `Projector.kt:3-4` imports `AccessibilityNodeInfo` and `AccessibilityWindowInfo` for constants (used at `:139`, `:283-288`, `:294`, `:391`). In Swift they are named integers in core with the same values, so vectors can carry them as plain numbers.

**5. Text rules differ between the two languages.** This is the largest hidden cost of a line-by-line port and is covered under "Shared Vectors".

## The Runner's Internal Structure

### What the SDK fixes

The headers of XCUIAutomation in Xcode 27.3 on this Mac mark these types as main-actor: `XCUIElement`, `XCUIApplication`, `XCUICoordinate`, `XCUIScreen`, `XCUIDevice`, `XCUIScreenshot`, and the `XCUIElementAttributes` protocol that `XCUIElementSnapshot` adopts (`XCUIAutomationDefines.h:56-57` defines the attribute; each class header applies it). `XCUIElementQuery` was not checked. Three facts follow, and the structure is built on them:

1. Every XCUITest call runs on the main thread and blocks it until it returns. A snapshot of a heavy screen takes seconds (S4 measures it). iCTRL's source notes a query against an app that has left the screen blocking for about 16 seconds.
2. A blocked XCUITest call cannot be cancelled. A timeout only stops the waiting.
3. So nothing that must answer promptly may need the main thread: pings, the watchdog, Pause, Stop, an approval answer, diagnostics, a change signal from the app.

### Units and their isolation

| Unit | Isolation | Holds | Blocks? |
|------|-----------|-------|---------|
| `Link` (FSBLink) | An actor | The `NWConnection`, the ping timer, the send order | Never. Answers `mcp:ping` itself |
| `Agent` (core `BridgeClient`, wired in `RunnerAgent.swift`) | An actor | The frame order, the list of calls it has been asked, the one call in flight and those waiting, a held action | Never. It awaits the lane |
| Safety state: supervisor, gate, pause latch, lease, visual session | Plain final classes guarded by a lock, `Sendable` | Decisions and latches | Never. Each method is short and pure |
| `UILane` | `@MainActor` | Every XCUITest object, the source and sink, the ref table, the last capture, the executor, settle, projector, verifier | Yes, for seconds |
| `Watchdog` | A timer off the main thread | One deadline per call, the lane's state | Never |
| Notification delegate, Darwin observers, the loopback listener in design B | Their own queues | Nothing | Never. They only set a latch or post to the `Agent` |

**Why the line between `Agent` and `UILane` is where it is.** Kotlin already has this line. `BridgeClient` handles the frame and the decision and then calls a hook (`A/bridge/BridgeClient.kt:50-135`); the hook lands in the service, which runs the executor (`A/PhoneAccessibilityService.kt:1243-1289`). In Swift the hooks are `async` and everything below them is synchronous code on the main actor. So the executor, settle, scrollers, ref table, projector and verifier translate line by line with synchronous seams, as their Kotlin tests expect, and an action crosses isolation twice: once to read the context for the decision and once to execute.

**Why the safety state is locked classes and not an actor.** The executor takes the supervisor as a constructor argument and calls it while acting (`A/act/ActionExecutor.kt:30`), and the lane must read the freeze latch immediately before every touch. Both are synchronous calls from the main actor. Pause, Stop and an approval answer arrive on other threads and must take effect while the main thread is blocked. A lock serves both; an actor would force an `await` into the middle of the executor.

**Two alternatives, and why not.** (a) Everything, decisions included, on the main actor: the simplest port, but then Pause, Stop and the approval answer wait behind a blocked call. (b) The executor on its own actor with `async` seams, hopping to the main actor for each XCUITest call: about 3,000 lines of executor, settle and scroll logic turn `async`, stop matching their Kotlin tests, and gain a re-entry point at every `await`.

### The never-ending test

A sketch of shape, not compiled:

```swift
final class RunTest: XCTestCase {
    @MainActor func testRun() async throws {
        let runner = try await RunnerAgent.start()   // recording off, self-test, state, first dial
        try await runner.runUntilTold()              // returns only when the owner turns FSB off
    }
}
```

While the test method is suspended in `await`, the main actor is free, and that is when the lane's work runs. The UI-test target keeps nonisolated default isolation (`ios/AGENTS.md`), so only `UILane` and this method are marked.

Start-up order, each step a named function in `Startup.swift`:

1. Turn off XCTest's screen recording and automatic screenshots. iCTRL sets these in its scheme and notes that a test that always ends by being killed otherwise fills the phone. A scheme setting applies only to a start from Xcode; what an icon start does is part of S2 ("Does storage grow?").
2. Run the self-test: each private call is probed and any missing one is reported by name. A missing call selects the public implementation behind that seam.
3. Load the pairing from the secret store. With none, wait for a pairing command.
4. Post the standing notification.
5. Dial while the runner is still in front. The Local Network alert shows only for a foreground app (S13).
6. Leave the foreground so the owner sees their own screen.
7. Run until told to stop.

### One request, end to end

```
server ──frame──► Link ──► Agent.handle                      (off the main thread)
                             │ 1. ping: answered by Link, never reaches here
                             │ 2. lease, call filter, own screen, self-disabled
                             │ 3. diagnostics: answered from a cache
                             │ 4. locked, screen guard
                             │ 5. a read  ──────────────────────────┐
                             │ 6. an action:                         │
                             │      context ◄── UILane.context ──────┤  hop 1
                             │      supervisor.decide(action)        │
                             │        refuse ──► result              │
                             │        confirmation_pending ──► hold, open the prompt
                             │        allow ─────────────────────────┤  hop 2
                             ▼                                       ▼
                        Watchdog.arm(deadline)            UILane (main actor), one call at a time
                             │                               front-app check
                             │                               freeze latch check (before any touch)
                             │                               executor ► sink ► XCUITest
                             │                               settle ► read ► project ► verify
                             │                               stills, journal
                             ▼                                       │
                   whichever comes first ◄──── Sendable result ──────┘
                             │
server ◄──mcp:result── Link ◄┘
```

The order inside `Agent.handle` is Kotlin's (`A/bridge/BridgeClient.kt:287-348`): ping, lease, call filter, icon activity, own screen, self-disabled, diagnostics, locked, screen guard, the phone tool handler, absent tools, execute-action, reads, then task status and routed types. `handleAction` (`:355-405`) reads the target and context, calls `supervisor.decide`, holds the reply on `confirmation_pending`, and otherwise calls the action hook.

**Ordering is explicit, not left to the actor.** Android runs every request on one thread named `fsb-phone` (`A/bridge/BridgeClient.kt:261-262`). A Swift actor does not give that: while `Agent` awaits the lane, another frame can enter. So `Agent` keeps one call in flight and a short first-in-first-out list behind it. Frames that never wait (lease refusals, diagnostics, Pause, Stop, an approval answer) are handled at once. A waiting call whose deadline passes is answered `not-ready` without reaching the lane.

### The watchdog and a hung call

- **Each call carries its own deadline:** the time the frame arrived, plus the server's wait for that tool, minus a margin. The server waits 30 s, or 150 s for the tools in `LONG_TIMEOUT_TOOLS` (`mcp/src/tools/manual.ts:190`), and 42 s for vault fills (`mcp/src/phone/parity-tools.ts:60,80`). A Swift test reads those numbers from `mcp/src`, as `HeldStartTest.kt:27-40` does.
- **An approval eats into it.** The prompt stays open up to 20 s (`A/safety/ConfirmationGate.kt:166`) and the action and its settle (up to 3 s, `A/act/SettledWait.kt:70-85`) must still fit in the 30 s. So the deadline is a budget passed down with the call, not one constant.
- **The race uses unstructured tasks.** A task group waits for all its children when its scope ends, so it would wait for the hung call. The watchdog instead resumes one continuation from whichever finishes first: the lane or the timer.
- **What is answered.** A read that hangs answers `not-ready` (`A/act/ResultWords.kt:87`). A gesture already handed to XCUITest answers `gesture_unconfirmed` (`:82`), whose meaning in the sink is "taken by the platform and never confirmed. It may have run" (`A/act/GestureSink.kt:46-47`). The runner never sends it again.
- **The lane is then marked stuck.** Every later lane call is refused at once until the hung call returns. Nothing queues behind it. When it returns, its result is dropped and the lane is free again.
- **Before any query, the lane checks that the app the ref belongs to is still in front** and refuses with the stale-ref word if not. This is the cheapest guard against the 16-second block. How the front app is known is S16.
- **Diagnostics never touch the lane.** The lane refreshes a cache after each call; `list_browsers` reads the cache.

### Where the approval gate freezes touches

Two layers, and the second is the one that is new on iPhone.

1. **At the decision.** `decide` answers `confirmation_pending` to a tool that changes the screen while a prompt is open (`A/safety/SafetySupervisor.kt:51`). This is the translated rule.
2. **At the lane.** One function in `UILane` is the only caller of the gesture sink. It reads a `touchesFrozen` latch on the main thread immediately before each XCUITest touch, key, launch or open-link call, and refuses when it is set. The gate sets the latch when a prompt opens and clears it when the prompt closes. This covers every path that could reach the sink without passing the decision again: a multi-step action already running, the voice loop, a trigger, a vault fill, a scroll made to bring a row into view.

The second layer exists because on iPhone the Allow button is on a screen that XCUITest itself could press. For the same reason the mapper should leave FSB's own notification out of every snapshot, so it never receives a ref. What that notification looks like in the system's tree is not known; record it under S11.

`Approvals.swift` posts the prompt as a notification with two actions. Allow is marked as needing an unlocked phone (`UNNotificationActionOptions.authenticationRequired`), which gives the plan's "Allow needs an unlocked phone" from a public option. The answer is bound to the tool, app and ref and used once (`A/safety/ConfirmationGate.kt:124-140`).

### What Phase 1 decides here

| Question | If yes | If no |
|----------|--------|-------|
| S3: can the automation session close and reopen without killing the runner? | `UILane` opens it at the first call and closes it 60 s after the visual session ends. The banner shows only while FSB works | The session stays open while FSB is on. The standing notification is the off switch |
| S4: is the private snapshot faster and within the bar? | `SnapshotSource` has two implementations; the self-test picks | Public only. If the public one misses the bar, reads are bounded harder (depth, node count) and the agent is told the screen was cut |
| S9: is a screenshot cheap next to a read? | Settle samples a small screenshot fingerprint every 100 ms | Settle samples a bounded read. If one sample costs more than 100 ms the sample interval is the cost, the 3 s ceiling stays, and there are fewer samples |
| S11: does a notification action reach the runner while another app is in front? | Approvals as above | The prompt moves into the FSB app (see "An approval" under Data Flow) |
| S16: is the front app's bundle id always known? | The front-app check uses it | Stop rule in the source document: every guardrail is keyed on the app in front |

Two measurements to add to S11, because the isolation design depends on them: on which thread the answer to a notification action arrives in the runner's process, and whether it arrives while the main thread is inside an XCUITest call. If it arrives only on the main thread, an Allow pressed during a long read waits for that read; reads would then be refused while a prompt is open.

## App and Runner Sharing

The app and the runner are two processes with two bundle ids on one team. S12 asks whether the runner can be signed with an App Group and a shared Keychain group. Apple's runner template grants only `get-task-allow`, and extra keys need an edit after the build and before signing (`ios/.planning/sources/architecture.md:97`), so this is a signing question first and a code question second.

**Take the S12 answer on the weakest signing identity the release supports.** Everyone but the owner signs the app themselves, some with a free Apple ID (`ios/.planning/sources/architecture.md:101-104`). If design A works only on the owner's paid team, design B is the one that ships to everyone, and building both is double work. What a free Apple ID can sign was not checked here. Add it to S12.

### Design A (S12 yes): shared folder, shared Keychain, change signal

```
<App Group folder>/
├── status.json            runner writes     connected, server name, last error, front app, lane state
├── rules.json             app writes        per-app modes, settings
├── audit/                 runner appends    one file per day
├── sessions/<id>/         runner writes     journal.json, stills
├── vault/fsb.kdbx         app writes        the runner opens it read-only for fills
├── vault/used.json        runner writes     what a fill touched, so the app can show "last used"
└── inbox/<uuid>.json      app writes        commands; the runner consumes and deletes each

Shared Keychain group:
  pairing   (secret, device id, expiry, dial, fp, host)   runner writes; the app may delete
  vault key                                               app writes; the runner reads
```

Rules that make this safe without file coordination:

- **One writer per item.** The table above names it. The other side only reads. The one exception is deletion of the pairing by the app, so Unpair works when the runner is dead.
- **Whole-file replacement.** Write a temporary file, then rename over the old one. A reader sees the old file or the new one, never half.
- **The Darwin notification carries no data.** It means "something changed, read again". Names are built from the group id: one each for rules, inbox, status, sessions. Observers register with their own queue, never the main one. A suspended process misses signals, so the app reads everything again when it comes to the front and the runner reads again on a slow timer.
- **Commands go through the inbox.** Pair with this code, Unpair, Pause, Resume, Stop, start this voice task, delete this session, lock the vault. The runner writes the outcome into `status.json`.
- **Group ids are never written in code** (`ios/AGENTS.md`). The build writes the App Group id into each bundle's Info.plist from one build setting, and the sign-it-yourself script rewrites the entitlement and that plist value together. The Keychain group's team prefix can be learned at run time from the access group of a probe item.
- **Files the runner needs while the phone is locked** (the pairing, the rules) must be readable after the first unlock. The vault file can stay closed while locked, since a locked phone answers `locked` to every action. S10 confirms what a locked phone allows.

### Design B (S12 no): the runner owns everything, the app asks over loopback

The runner keeps all state in its own folder and its own Keychain, and serves requests on `127.0.0.1` only. The app cannot be the server, because iOS suspends it when it leaves the screen. This listener is not on the network, so it stays inside the rule in `ios/AGENTS.md`; it must be bound to the loopback address and never to all interfaces.

- **Any app on the phone can dial a loopback port**, so every request is authenticated and every body is sealed with a per-install key.
- **How both sides get the key, with no shared storage.** Recommended: the build or signing script generates a random key and writes it into both bundles. Apps cannot read each other's bundles. The script must make a fresh key on every signing, so a published unsigned build carries none. Alternative, as iCTRL's app does: the app asks to pair, the runner posts a notification, the owner approves, and the app keeps the key in its own Keychain. That depends on S11.
- **The app's requests** are the same commands as the inbox, plus reads: status, rules, a page of the audit list, the session list, a still, vault entries for editing.
- **With the runner dead the app can show nothing and change nothing**, Unpair included. Its one screen in that state says "Tap FSB Runner".
- Add to the spike for this branch: that the app reaches the runner on `127.0.0.1` while the runner is in the background, and whether that needs the Local Network permission.

### Who owns what

| State | Android | Design A | Design B |
|-------|---------|----------|----------|
| Pairing secret and where to dial | `A/bridge/TokenStore.kt` (a file) | Shared Keychain. Runner writes, app may delete | Runner's Keychain. App asks |
| Scanned QR, not yet used | `A/bridge/PendingPair.kt` | App writes to the inbox | App sends a request |
| Per-app rules, settings | `AppAccessStore` (`A/safety/AppAccess.kt:301`) | `rules.json`. App writes, runner reads | Runner owns. App edits by request |
| Audit list | `A/safety/AuditLog.kt` | Runner appends, app reads | Runner owns. App pages through it |
| An open approval | `A/safety/ConfirmationGate.kt` (memory) | Runner's memory only | Same |
| Pause and Stop | `PauseLatch`, `stopAgent` | The standing notification acts in the runner directly. The app sends a command | Same, by request |
| Vault file | `A/vault/VaultStore.kt` | Shared folder. App writes, runner reads | Runner owns. The Vault tab works only while the runner is alive |
| Vault key | `A/vault/VaultKeyWrap.kt` | Shared Keychain. App writes, runner reads | Runner's Keychain |
| Sessions and stills | `A/record/RecordingStore.kt` | Runner writes, app reads and exports | Runner owns. The app fetches stills by request |
| Voice: audio and text | `A/voice/` | The app records and transcribes, then sends the task text as a command | Same, by request |
| Status for the Overview screen | The service's own state | `status.json` | A status request |

**One question this table does not settle: who may unlock the vault.** The runner cannot show a Face ID prompt from the background, and a fill happens while another app is in front. So either the vault key is readable by the runner whenever the phone is unlocked and the app's own unlock is a gate on its screens only, or the app unlocks and leaves a short-lived key for the runner. This is the main design question of Phase 8 and needs its own research. If S8 leaves paste as the only way to enter text into a password field, the fill design also needs the owner's decision, since the secret would pass through the system pasteboard.

## Architectural Patterns

The Swift below is a sketch of shape. None of it was compiled.

### Pattern 1: Two seams, each with a public and a fast implementation

**What:** Core defines the screen source and the gesture sink. FSBAutomation gives each a public-API implementation and, where Phase 1 shows a gain, a private one. The self-test picks at start.
**When to use:** For every call into XCUITest. No file outside FSBAutomation names an XCUITest type.
**Trade-offs:** Two code paths to keep in step. In return a broken private call on a new iOS degrades to slower, not to dead.

### Pattern 2: Synchronous core, run on the main actor

**What:** Core's seams are plain synchronous protocols, as in Kotlin. FSBAutomation's types are main-actor and conform to them. The lane calls core on the main actor.
**When to use:** For the executor and everything it calls.
**Trade-offs:** A main-actor type conforming to a nonisolated protocol needs either an isolated conformance (in the language since Swift 6.2; this Mac has 6.4) or, as the fallback, nonisolated methods whose bodies assert the main actor. Which one compiles cleanly in the UI-test target is the first thing to try in Phase 3.

```swift
// FSBPhoneCore: no isolation, no platform types
public protocol GestureSink {
    func click(_ ref: String) -> GestureEnd
    func setText(_ ref: String, _ text: String) -> GestureEnd
    // ... the rest of A/act/GestureSink.kt:5-65
}

// FSBAutomation
@MainActor final class XCGestureSink { /* holds XCUIApplication, XCUICoordinate */ }
extension XCGestureSink: @MainActor GestureSink { /* ... */ }

// FSBRunner
@MainActor final class UILane {
    func run(_ action: PhoneAction, budget: Budget) -> ActionOutcome {   // Sendable in, Sendable out
        guard !latches.touchesFrozen else { return .refused(.confirmationPending) }
        return executor.execute(action)
    }
}
```

### Pattern 3: Only values cross isolation

**What:** The lane returns immutable data: `UiNode` trees, snapshot text, image bytes and outcome structs. An `XCUIElement` or a snapshot object never appears in a return type.
**When to use:** At both hops between `Agent` and `UILane`.
**Trade-offs:** The tree is copied once per read. The copy is the walk that the capture limits already bound (`MAX_SCREEN_NODES = 4_096`, `A/project/UiNode.kt:4`).

### Pattern 4: One choke point for touches

**What:** One function in `UILane` is the sink's only caller, and it checks the freeze and pause latches before each touch.
**When to use:** Always. The voice loop, triggers and vault fills enter as frames through `Agent.handle` (`A/autopilot/BridgeHands.kt:1-40` is the model) and so reach the same function.
**Trade-offs:** A feature cannot take a shortcut to the screen. That is the point.

### Pattern 5: A budget travels with the call

**What:** `Budget(arrivedAt, serverWait, margin)` is made when the frame arrives and passed to every step. Each step asks how long is left.
**When to use:** For the watchdog, the approval hold, settle and any retry inside FSBAutomation.
**Trade-offs:** One more parameter everywhere. In return the runner answers before the server stops waiting, whatever the mix of approval and action.

### Pattern 6: One writer per shared item, and a signal with no payload

**What:** Each file or Keychain item has one process that writes it. Changes are announced by a Darwin notification that says only "read again".
**When to use:** Design A.
**Trade-offs:** A change by the app (a rule) and a change by the runner (a status) cannot be one transaction. Nothing in the product needs that.

### Pattern 7: Platform data beside shared logic

**What:** Where a platform-free Kotlin file holds Android app ids or class names, the Swift file keeps the logic and takes the list as data chosen by platform.
**When to use:** `SensitiveApps`, `PackageGuides`, `EffectClassifier`, `KillSwitch`, `VaultFieldRules`, `WebTabs`, the vault's app scheme.
**Trade-offs:** The iPhone lists must be written and reviewed; they cannot be translated.

### Pattern 8: Pins on the other side's source

**What:** Swift tests read `mcp/src` for the waits, close codes and frame names, and read the shared vectors under `android/`. They fail when the other side moves.
**When to use:** Every number or word the phone and the server must agree on: 30 s, 42 s, 25 s pings, the 90 s drop (`mcp/src/bridge.ts:728`), close code 1008 with "Pairing ended" (`A/bridge/BridgeClient.kt:1164-1166`), the first-frame limits.
**Trade-offs:** A server refactor can fail an iPhone test. That is the warning working, as it does today for twelve Android test files.

## Data Flow

### Request Flow

```
agent
  │ tool call (browser: "ios" or "ios-<id>")
  ▼
fsb-mcp-server:  tool ─► adaptForPhone ─► queue ─► bridge.sendAndWait ─► slot's socket
  │                                                         ▲
  │ wss, port 7227                                          │ mcp:result within 30 s
  ▼                                                         │
runner:  Link ─► Agent.handle ─► decide ─► UILane ─► XCUITest ─► the app in front
                     ▲                        │
                     └──── Sendable result ───┘
```

### State Management

| State | Lives in | Written by | Read by |
|-------|----------|------------|---------|
| Bindings, kinds, names, endings | `~/.fsb/phone-*.json` on the computer | The server, under the phone-file lock | The server |
| Slot, roster, queue, ownership | Server memory | The server | The server, relayed to other server processes |
| Refs, last capture | `UILane`, memory | The lane | The lane |
| Lease, pause, gate, visual session | Runner memory, locked classes | `Agent`, notification handlers | `Agent`, the lane |
| Pairing, rules, audit, vault, sessions | Shared state | See "Who owns what" | Both processes |
| What the owner sees | The app's view models | The app, from shared state | The app |

Refs, the lease and an open approval do not survive a restart of the runner, as they do not survive a restart of the Android service.

### Key Data Flows

Each flow lists direction explicitly. "Lane" means `UILane` on the main actor.

**1. Pairing**

1. Agent to server: `pair_phone`. The server issues a code that lasts 60 s and shows a QR holding `{v: 1, purpose, token, exp, dial, fp}` (`mcp/src/phone/pair-qr.ts:23-31`).
2. Owner to app: scans the QR. The app parses it with core's `PairingPayload` (private addresses only, a 43-character `fp`).
3. App to runner: a pair command with token, dial and fp (inbox and signal in design A, a request in design B). If the runner is not alive the app says so and stops.
4. Runner to server: dials `wss://<dial>:7227`. The verify block compares the leaf certificate's hash with `fp`.
5. Runner to server: the first frame, within 4 s and 4,096 bytes (`mcp/src/lan-listener.ts:39,238,244-248`): `device:pair` with `{token, kind: "ios"}`.
6. Server: checks the kind, consumes the code, mints the device id and secret, stores the kind with the binding, attaches the socket as `ios-<id>`.
7. Server to runner: `device:paired {deviceId, secret, expiresAt}` (`mcp/src/lan-listener.ts:318`), valid 60 days.
8. Runner: stores the pairing, writes status. App: shows Paired.
9. Every later socket: first frame `device:auth` with `{secret, origin, name, kind: "ios"}`. Then a ping every 25 s; the server drops a silent phone after 90 s.

Before the app has a QR screen, the code reaches the runner from the Mac at launch (`ios/.planning/sources/architecture.md:131`). The 60 s life of a code is the constraint: the script must issue it immediately before the launch. A launch through `xcodebuild test-without-building` over the cable can pass it as a test-runner environment variable (the `TEST_RUNNER_` prefix; not tried here); a launch over Wi-Fi depends on the second half of S1.

**2. A read**

1. Server to runner: a read frame (`mcp:get-page-snapshot`, `mcp:read-page`, `mcp:get-dom` or `mcp:capture-screenshot`, `A/bridge/BridgeClient.kt:336`).
2. `Agent`: lease, own-screen check, locked, screen guard, the read guard.
3. `Agent` to lane, with a budget: capture.
4. Lane: front-app check; take the snapshot; walk it through the mapper into `UiNode` values, within the node and depth limits (`A/project/ScreenCapture.kt:109-112`); mask; assign refs; project to text.
5. Lane to `Agent`: `SnapshotResult` (text, element count, `url`, `tabId`), a value.
6. `Agent` to server: `mcp:result`. The diagnostics cache is refreshed on the way.

**3. An action, with settle and a change report**

1. Server to runner: `mcp:execute-action {tool, params, visualSession}`.
2. `Agent`: lease; the visual session takes the reason, client and final flag and the standing notification's text follows.
3. `Agent` to lane: the context for this action (front app, the node the ref names). A ref that no longer resolves answers the stale-ref word here.
4. `Agent`: `supervisor.decide`. Refused: answer and stop. Pending: flow 4. Allowed: continue.
5. `Agent` to lane: execute, with the budget.
6. Lane: a still if recording allows; the freeze and pause latches; the executor calls the sink; the sink calls XCUITest and returns done, cancelled or unconfirmed (`A/act/GestureWait.kt`).
7. Lane: settle. First change within 1 s (2 s for navigation), then 150 ms of quiet, sampled every 100 ms, at most 3 s (`A/act/SettledWait.kt:70-85`). Android samples a snapshot string; what the iPhone samples is set by S9.
8. Lane: a full read, projected to text; `Verifier.diff(before, after)` builds the change report (`A/act/Verifier.kt:10-71`).
9. Lane: the journal entry, a still, the audit line.
10. Lane to `Agent` to server: `mcp:result` with the change report.

If step 6 does not return by the deadline, the watchdog answers `gesture_unconfirmed` and the lane is stuck until it does.

**4. An approval**

1. `decide` reaches the effect step and opens the gate with the tool, app, ref, details and effect (`A/safety/ConfirmationGate.kt:55-76`). It returns `confirmation_pending`.
2. `Agent` holds the reply (`hold` in `HandleResult`, `A/bridge/BridgeClient.kt:1247-1252`). The gate sets `touchesFrozen`.
3. Runner to owner: a notification with Allow and Decline.
4. Owner to runner: Allow, on an unlocked phone. The handler resolves the gate from its own queue.
5. Gate: clears the freeze; records an approval bound to tool, app and ref.
6. `Agent`: sends the held action through `decide` again; the approved match lets it through once (`A/safety/SafetySupervisor.kt:52-79`); flow 3 continues from step 5.
7. Decline, 20 s with no answer, or a cancel: the gate closes with that word, the freeze clears, the held reply is sent.

If S11 says the runner cannot receive a notification action: the runner posts a plain notification that opens the FSB app, the app shows Allow and Decline and sends the answer as a command. Twenty seconds may be too short for that path. The server's 30 s wait bounds it, so a longer window means adding the tool to the server's long-wait set, which is a server change to plan with Phase 6.

**5. A vault fill**

1. Agent to runner: list the saved logins for the app in front (`mcp/src/phone/parity-tools.ts:46`).
2. Runner: looks up entries by `iosapp://<bundle id>`. Runner to agent: opaque ids, titles, usernames. No secret.
3. Agent to runner: fill entry X into field `eN`.
4. `decide`; for a card, an approval with its own 40 s deadline (`A/safety/ConfirmationGate.kt:168-173`), inside the server's 42 s.
5. Runner: opens the KDBX file with the key, takes the secret, registers it with `TypedSecrets` so every later snapshot masks it.
6. Lane: types it into the field by the method S8 found for that kind of field. No still is taken while it is on screen.
7. Runner: checks the fill (`A/vault/VaultFillCheck.kt`). Runner to agent: filled or not, never the value.

Nothing secret crosses the bridge at any step. In design B the vault's contents do cross the loopback channel between FSB's two processes when the owner edits an entry, which is why that channel's bodies are sealed.

**6. A voice task**

1. Owner to app: speaks. The app records and transcribes.
2. App to runner: a voice-task command with the text.
3. Runner: the lease is pinned for the voice driver (`A/session/DriverLease.kt`).
4. Runner to the model service and back: the loop's HTTPS calls, off the main thread.
5. Loop to `Agent`: each step as the frame a terminal would send. Flows 2 to 5 apply unchanged.
6. Runner to owner: progress in the standing notification, since the app is no longer in front once the first step opens another app.
7. Loop ends: the lease is released and the journal closed.

Who holds the microphone for a follow-up question, and who speaks a reply, once the app is in the background, is not settled by the source document. Flag it for Phase 11.

**7. A session recording**

1. The first action of a visual session opens a journal of kind `fsb-phone-session/v1` with `source.device: "ios"` (`A/record/SessionJournal.kt:168,195`).
2. Around each action the recorder's policy says whether a still may be taken; the lane takes it; the runner writes the bytes to the session's folder.
3. After each dispatch the runner appends the journal entry, as `dispatchAction` does on Android (`A/PhoneAccessibilityService.kt:1243-1289`).
4. The visual session ends on the final flag or on quiet; after the grace time the journal is closed.
5. App: lists sessions, plays the stills back, builds an MP4 and adds it to Photos.
6. Agent to runner: the session tools (`mcp/src/phone/recording-tools.ts`) are answered from the journal.

## Shared Vectors

The aim: one set of cases that the Kotlin code and the Swift code must both pass, so a change on either side that moves a snapshot, a decision or a result word fails a test on the other.

### File layout

The source document puts them under `android/app/src/test/resources/vectors/` (`ios/.planning/sources/architecture.md:191`). No such folder exists yet. Android's tests then load them as classpath resources with no build change, and Swift reads them through the repository root.

```
android/app/src/test/resources/vectors/
├── index.json                    {"schema": 1, "suites": [{"name": "project/snapshot", "cases": 42}, ...]}
├── project/
│   ├── snapshot.json             a tree in; snapshot text, element count, url, tabId out
│   ├── snapshot-ios.json         iPhone-shaped trees (decision 1 in the module map)
│   ├── refs.json                 a series of captures; ref numbers and stale answers out
│   ├── capture.json              a tree and limits; the cut flag and node order out
│   ├── scrollers.json
│   └── vault-field-rules.json
├── act/
│   ├── change-report.json        before text and after text in; change_report out
│   ├── settle.json               a script of samples on a fake clock; the settled text out
│   ├── result-words.json         a code in; its words and fields out
│   ├── scroll-paths.json   edge-loop.json   text-target.json
├── safety/
│   ├── decide.json               supervisor state and an action in; the decision out
│   ├── gate.json                 a script of open, answer, time; closes and matches out
│   ├── app-access.json   effect.json   injection.json   mask.json   audit.json
├── session/
│   ├── lease.json   call-class.json
├── indicator/
│   └── visual-session.json       a script of calls and time; states out
├── bridge/
│   ├── envelope.json   pairing-payload.json   frames.json
├── record/
│   ├── journal.json   storyboard.json
└── vault/
    ├── model.json   kdbx-header.json          beside the binary fixtures already in resources/kdbx/
```

One file is `{"schema": 1, "suite": "...", "cases": [{"name": "...", "input": {...}, "expect": {...}}]}`. Machines that depend on time take `"script": [{"at": 0, "event": "..."}, ...]` and run on a fake clock; `InstantSettle` (`A/act/SettledWait.kt:8-16`) is the model. Tree input follows the format the spike fixtures already use (`android/spike/fixtures/*.json`, read by `FixtureLoader` in `ProjectorTest.kt`), extended with the `UiNode` fields those fixtures lack.

### Where the cases come from

Cases are lifted from assertions the Android tests already make, so the first version of each vector is known to pass in Kotlin. Sizes are the test files' line counts, as a guide to effort.

| Suite | Android tests to extract from (lines) |
|-------|---------------------------------------|
| `project/snapshot` | `ProjectorGrammarTest` (350), `ProjectorBelowTest` (291), `ProjectorReviewTest` (194), `ProjectorTest` (120) |
| `project/refs`, `capture`, `scrollers`, `vault-field-rules` | `RefTableTest` (159), `ScreenCaptureTest` (132), `ScrollersTest` (195), `VaultFieldRulesTest` (163) |
| `act/change-report`, `settle`, `result-words` | `VerifierTest` (225), `SettledWaitTest` (143), `ResultWordsTest` (387) |
| `act/scroll-paths`, `edge-loop`, `text-target` | `ScrollPathsTest` (130), `EdgeLoopTest` (160), `TextTargetTest` (97) |
| `safety/decide`, `gate`, `app-access` | `SafetySupervisorTest` (542), `ConfirmationGateTest` (228), `AppAccessTest` (693) |
| `safety/effect`, `injection`, `audit` | `EffectClassifierTest` (38), `InjectionHookTest` (128), `AuditLogTest` (260) |
| `session/lease`, `call-class` | `DriverLeaseTest` (222), `CallClassTest` (63) |
| `indicator/visual-session` | `VisualSessionTest` (725) |
| `record/journal`, `storyboard` | `SessionJournalTest` (259), `StoryboardTest` (139) |
| `vault/model`, `kdbx-header` | `VaultModelTest` (516), `KdbxHeaderCheckTest` (305) |

Start with `project/snapshot`, `act/change-report`, `safety/decide` and `safety/gate`. Those four pin the grammar the agent reads and the decisions that guard it.

### How each side loads them

- **Kotlin:** one test class walks `index.json` from the classpath and runs each suite through a table from suite name to runner. It fails on a suite name it has no runner for and on a case count that differs from the index.
- **Swift:** one test target in FSBPhoneCore finds the repository root by walking up from its own source path, as Android's `repoFile` helpers do (for example `PackageVisibilityTest.kt:61`), reads the same index, and fails by the same two rules. These tests run with `swift test` on a Mac, never on a phone, because the files are on the Mac.
- **The index is the guard against a silent skip.** A suite added on one side fails the other side until it has a runner.
- **Kotlin is the reference.** The Android app is the shipped one. Swift never writes a vector. A recording mode in the Kotlin test may write the `expect` of the text suites, and the change is then reviewed as a diff.
- **How results are compared.** Snapshot text and change-report text: byte for byte. JSON results: as parsed values, because Kotlin builds result JSON by hand in insertion order (`A/bridge/BridgeClient.kt:1207-1223`) and Swift's encoders do not keep key order.
- **CI.** The Android job's path filter already covers `android/` (`.github/workflows/ci.yml:311`). The `ios` job's filter must cover `ios/`, the vectors folder and `mcp/src`.

### Text rules that differ between Kotlin and Swift

A line-by-line translation gives different output on some text unless these are handled on purpose. Each needs cases in the vectors.

| Rule | Kotlin | Swift | Where it matters |
|------|--------|-------|------------------|
| Length and cutting | Counts UTF-16 units; `take(n)` can cut between the two halves of an emoji | `count` and `prefix` count whole characters | `clip` (`A/project/Projector.kt:558-561`), the 12,000-character cap (`:66`). The port must count UTF-16 units, and the case "an emoji on the cut" needs one agreed answer |
| `\s`, `\d`, `\w` in a pattern | ASCII only on the JVM, where the unit tests run. On an Android device the regex engine is ICU and, as recalled from Android's `Pattern` reference, these classes are Unicode-aware there | Unicode-aware by default in both `NSRegularExpression` and Swift `Regex` | `whitespace` and `numericPattern` (`A/project/Projector.kt:578-579`), `RefTable.normalize` (`A/project/RefTable.kt:247`), `TextTarget.normal` (`A/act/TextTarget.kt:72`). A no-break space or a non-ASCII digit is the test. Writing the sets out (`[0-9]`, the six ASCII spaces) on both sides removes the question. Confirm the Android behaviour with one case on an emulator before relying on it |
| Lower-casing | `lowercase()` is locale-free | `lowercased()` is locale-free | Equal in principle; add dotted and dotless I and sharp S as cases (`A/project/Projector.kt:442-443,458,487`) |
| Map order | `LinkedHashMap` keeps insertion order | `Dictionary` order changes from run to run | The change report walks such a map to list added and removed nodes and then keeps the first 3, 5 or 8 (`A/act/Verifier.kt:14-17,59-62,78-80`), so order decides which entries survive. The ref table keeps two (`A/project/RefTable.kt:20-21`). Use an ordered structure |
| Identity | `IdentityHashMap<UiNode, String>` keys a node by which object it is (`A/project/RefTable.kt:158`) | A struct has no identity | Make `UiNode` an immutable final class, which can still be `Sendable`, or key by position in the walk |
| Sort | `sortedBy` is stable | Stability is not a documented promise | Sort with an explicit tie-break (`A/project/Projector.kt:487`) |
| Hashes | `hashCode()` of a string is a fixed formula | `hashValue` is seeded per process | `A/project/Scrollers.kt:116` sums `hashCode()` values. Inside one run any stable hash serves; a vector that records the number needs the Java formula |
| Integers | `Int` is 32 bits | `Int` is 64 bits | Only where Kotlin relies on overflow, as the sum at `Scrollers.kt:116` does |

## Suggested Build Order

### The order, and what forces it

The source document's fourteen phases (`ios/.planning/sources/architecture.md:114-129`) are sound as a sequence. Below, each is checked against what it needs, with the changes I would make.

| # | Phase in the source | Components it builds | What it depends on | Change proposed |
|---|---------------------|----------------------|--------------------|-----------------|
| 1 | Device test | A throwaway runner in `ios/spike/` | Nothing | Keep first. Add four measurements (below). The owner's decision still comes before anything else |
| 2 | Second phone kind | The server change | Nothing on the phone | Keep. Start the vectors beside it (2V): both are phone-free and touch different files |
| 3 | Runner and bridge | Xcode project, both packages, link, pairing, ping, diagnostics, self-test, CI job | 2 (a server that knows `ios`), S1, S2, S12, S13 | Split in two. 3a on the Mac only; 3b on the phone. Move a stub app and the shared-state plumbing into 3b |
| 4 | Read | Source, mapper, projector, refs, masking, snapshot, text, screenshot, `list_tabs` | 3b, 2V, S4, S5, S6, S16 | Keep. Settle decisions 1 and 2 of the module map first |
| 5 | Act | Sink, typing, settle, change reports, stuck watch, lease, tabs, task tools | 4, S7, S8, S9 | Bring Pause, Stop, the standing notification, own-app refusal and the lock reply forward from 6 into 3b and 5 |
| 6 | Guardrails | Full decision order, approvals, per-app rules, one-time-code refusal, injection check, audit | 5, S10, S11 | Keeps the decisions; loses the parts moved forward |
| 7 | The app | Onboarding, QR, Overview, Safeguard, Settings, languages, tokens | 3b (the stub and its plumbing), 6 (rules to show) | Keep |
| 8 | Vault | Codec, key, model, fill, card approval, scan, import and export | 5 and S8 (typing), 6 (approvals), 7 (the Vault tab), S12 | Keep the phase. Start the codec earlier as Mac-only work |
| 9 | Sessions | Journal, stills, playback, MP4, session tools | 4 (stills), 5 (actions to record), 7 (the Sessions tab) | Keep. Turn the journal writer on in 5; it is platform-free and helps debugging |
| 10 | Remaining tools | Triggers by polling, memory, guides, logs, capabilities | 4, 6 (capabilities need approvals), S14 (what polling costs) | Keep |
| 11 | Voice | Microphone, speech, the loop, tool wording, trial | 5 (lease pin), 6, 7 | Keep. The loop's translation can start earlier as Mac-only work |
| 12 | Safari pages | A Safari extension | S5 says pages are thin | Keep conditional |
| 13 | Restart with no computer | On-phone pairing and image mount | S15 | Keep |
| 14 | Install, docs, site, release | Scripts, READMEs, site, release workflow | Everything; the S12 answer on a free Apple ID | Keep last |

### The changes, with reasons

1. **Extract the vectors before the Swift port starts (2V).** Phase 4's exit check is "Shared vectors pass in Swift and Kotlin". The Kotlin half needs no phone and no Swift. Done first, the translator of each file has a test to pass on day one, and decisions 1 and 2 of the module map surface as failing cases, not as surprises on a phone.
2. **Split Phase 3 into 3a (Mac only) and 3b (phone).** 3a: the core package with its import ban, the envelope, pairing payload and frame order, FSBLink, the interop check against the real TLS listener, and the CI job with its `all-green` pin (`tests/mcp-native-host-packaging.test.js:1082`, `.github/workflows/ci.yml:324,335`). 3b: the Xcode project, the never-ending test, the lane, the watchdog, the latches and the single caller of the sink, the standing notification with Stop, diagnostics from a cache, the self-test. The source document's exit check for Phase 3 belongs to 3b. The reason for the split: a link that only runs inside the runner can only be debugged on a phone.
3. **Put the supervisor in the path from the first frame.** In 3b `decide` may allow everything, but every frame already travels `Agent.handle`, `decide`, the lane's single sink caller. Phase 5's exit check ("no tool is reachable without the supervisor in the path") is then true by construction, and Phase 6 fills in decisions without rewiring.
4. **Move the floor forward: Pause, Stop, the standing notification, own-app refusal, the lock reply, the lease.** The first real gesture exists in Phase 5. The things that let the owner halt it, and that keep it off FSB's own screens, should exist when it does. Phase 6 keeps approvals, per-app rules, the one-time-code refusal, the injection check and the audit list. The source document's rule that nothing is used outside tests before Phase 6 is done stays.
5. **A stub app in 3b.** Three reasons. The Xcode project needs the app target for both products to be signed as a pair. The S12 answer decides the storage design, and proving the chosen design across two processes early is cheaper than finding a signing problem in Phase 7. And a QR screen in the stub removes the dependence on a launch from the Mac, which is reported to fail over Wi-Fi on iOS 27 (S1).
6. **Run phone-free work as a second track.** The server change, the vectors, the core translation, the vault codec, the loop translation, the strings and token scripts need a Mac and no phone. The runner, FSBAutomation, approvals and the shared-state plumbing need the owner's phone. Phases 4 to 6 can keep a codec plan and a loop plan running beside them.
7. **Publish the server change early.** See the version table under "The Server Change".

### Measurements to add to Phase 1

| Add to | Measure | Decides |
|--------|---------|---------|
| S11 | The thread a notification answer arrives on in the runner, and whether it arrives while the main thread is inside an XCUITest call | Whether reads may run while a prompt is open |
| S11 | What FSB's own notification looks like in the system's tree | How the mapper leaves it out |
| S12 | The same signing test with a free Apple ID | Which sharing design ships |
| S12, if no | Whether the app reaches the runner on `127.0.0.1` with the runner in the background | Whether design B works at all |

### What must be true before each phase starts

| Before | Must be true |
|--------|--------------|
| 2 | The owner has read `MEASUREMENTS.md` and said go. S1, S2, S8 and S16 passed their stop rules |
| 3a | `list_browsers` shows a scripted iPhone as `ios-<id>` in the server's tests |
| 3b | The Swift link pairs with the real listener on a Mac. The sharing design is chosen from S12 |
| 4 | The owner's iPhone lists in `list_browsers` and survives a lock, an app switch and a Wi-Fi change. The vector index exists and the Kotlin vector test passes. Decisions 1 and 2 of the module map are made |
| 5 | A read meets the S4 bar on the ten apps. Stop and Pause work from the standing notification with the main thread blocked |
| 6 | Each acting tool passes its device check. The lane's single sink caller is the only route to a touch |
| 7 | An agent finishes a task across two apps with one approval |
| 8 | Typing is exact for password fields by some method (S8). The vault-unlock question is answered |
| 11 | The lease pin and the full decision order are in place, since the loop's steps are ordinary frames |
| 14 | The signing script produces a working pair of apps on a second person's Apple ID |

## Scaling Considerations

This product has one owner and one phone per install, so the template's user counts do not apply. What grows is the weight of a screen, the length of a session, and the number of things attached to one server.

| Concern | A light screen, a short task | A heavy screen (long lists, web content) | Hours of use |
|---------|------------------------------|-------------------------------------------|--------------|
| Read time on the main thread | Well inside the bar | The limit of the design. Bound the walk by nodes and depth, report the cut, prefer the fast source (S4, S5) | Same |
| Settle | A few samples | Each sample costs what a read or a screenshot costs (S9); fewer samples fit in 3 s | Same |
| The deadline | Unused | A read plus an approval plus an action can meet 30 s. The budget decides what is refused early | Same |
| Storage | Small | Stills grow with actions | XCTest's own recording must be off (S2). Sessions need an age or size limit |
| Battery | Pings every 25 s | Same | Trigger polling is the cost to watch (S14) |
| The socket | Holds | Holds | Depends on S13: a ping every 25 s for hours with the runner in the background |

On the server, a phone takes one of 16 browser slots shared with browsers (`MAX_BROWSER_SLOTS`, `mcp/src/bridge.ts:233`). With an Android phone and an iPhone both attached, `browser: "android"` and `browser: "ios"` each resolve by kind. With two iPhones attached, the kind alone is ambiguous in the same way two Android phones are today, and the id is needed.

### Scaling Priorities

1. **First limit: the main thread.** One slow XCUITest call delays everything behind it. The structure answers with the watchdog, the stuck state and the front-app check. It does not make the call faster; only S4's fast source or a tighter bound does.
2. **Second limit: the 30 s wait.** It is the server's, shared with Android, and pinned by tests on both sides. Anything that needs longer (an approval answered inside the app, for instance) is a server change, not a phone change.

## Anti-Patterns

### Anti-Pattern 1: An XCUITest object in a return type

**What people do:** Return an `XCUIElement` from the lane "to tap later".
**Why it's wrong:** It is main-actor and not `Sendable`, and a stored element is re-queried when used, which can block.
**Do this instead:** Return a ref. The lane resolves it again at the moment of the touch.

### Anti-Pattern 2: A task group as the watchdog

**What people do:** Race the lane call against a sleep inside `withTaskGroup`.
**Why it's wrong:** The group waits for the hung child when its scope ends, so the answer is as late as the hang.
**Do this instead:** Unstructured tasks and one continuation resumed by whichever finishes first.

### Anti-Pattern 3: Trusting the actor for order

**What people do:** Assume `Agent` handles one frame at a time because it is an actor.
**Why it's wrong:** An actor lets another call in at every `await`.
**Do this instead:** One call in flight and an explicit list behind it.

### Anti-Pattern 4: Pause, Stop or an approval answer on the main actor

**What people do:** Mark the notification delegate `@MainActor` because it is convenient.
**Why it's wrong:** The answer waits behind a blocked XCUITest call.
**Do this instead:** Handlers on their own queue that set a locked latch.

### Anti-Pattern 5: A second route to the sink

**What people do:** Let the vault fill, a trigger or the voice loop call the gesture sink directly.
**Why it's wrong:** The freeze during an approval and the decision order no longer cover it.
**Do this instead:** Every act is a frame through `Agent.handle`, as `BridgeHands.kt` does for the loop.

### Anti-Pattern 6: Passing XCUITest type names to the projector unchanged

**What people do:** Write `"NavigationBar"` into `className` and expect a Header region.
**Why it's wrong:** The projector's rules read Android names (`A/project/Projector.kt:441-455`).
**Do this instead:** Decision 1 in the module map, pinned by `project/snapshot-ios.json`.

### Anti-Pattern 7: App text in the header's Activity field

**What people do:** Fill the field with the navigation title to make `url` more useful.
**Why it's wrong:** The verifier needs one token without spaces there (`A/act/Verifier.kt:116-118`), and the fields after it must be the projector's own.
**Do this instead:** One fixed token.

### Anti-Pattern 8: The kind inside `phone-auth.json`

**What people do:** Add `kind` to the binding.
**Why it's wrong:** The file is valid only with exactly its keys (`mcp/src/phone/phone-auth.ts:188-197`), and an older server sharing the folder would stop reading it.
**Do this instead:** The side file.

### Anti-Pattern 9: Sending an unconfirmed gesture again

**What people do:** Retry a tap that timed out.
**Why it's wrong:** It may have run. A second tap on a Send or Pay button is a second send.
**Do this instead:** Answer `gesture_unconfirmed` and let the agent read the screen.

### Anti-Pattern 10: Comparing JSON as bytes across the two languages

**What people do:** Assert that the Swift result string equals the Kotlin one.
**Why it's wrong:** Key order and slash escaping differ between a hand-built string and an encoder.
**Do this instead:** Compare parsed values. Compare bytes only for snapshot text.

### Anti-Pattern 11: Convenience imports in the core target

**What people do:** Import CryptoKit or Network in core "just for one function".
**Why it's wrong:** The rule that keeps core testable and reviewable beside Kotlin erodes one import at a time.
**Do this instead:** The sibling targets, and the import check in CI.

### Anti-Pattern 12: Two writers for one shared file

**What people do:** Let the app and the runner both update `rules.json`.
**Why it's wrong:** Whole-file replacement loses one side's change.
**Do this instead:** One writer per item; the other side sends a command.

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| fsb-mcp-server, Wi-Fi listener on 7227 | The runner dials out with `NWConnection` and `NWProtocolWebSocket`; a TLS verify block compares the leaf's hash with the `fp` from the QR | First frame within 4 s and 4,096 bytes. `URLSession` is not used for this socket (`ios/AGENTS.md`). The cable listener on 7228 is Android's |
| The model service and FSB's trial endpoint | HTTPS from the runner, off the main thread | The trial contract is `showcase/server/src/trial/contract.js`; the source document says the endpoints have no platform check |
| Telemetry | HTTPS from the runner | Same shapes as Android |
| XCUIAutomation | Only inside FSBAutomation, only on the main actor | Private calls listed in `ios/docs/` with their fallbacks |
| UserNotifications | The runner: standing notification, approvals | S11 |
| Security (Keychain), App Groups | FSBStore | S12 |
| Speech, AVFoundation, VisionKit, Photos | The app | Microphone and camera never in the runner |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| Server to runner | JSON frames over one socket; one result per request | The contract is Android's, plus the optional `kind` key |
| `Link` to `Agent` | Decoded frames in, encoded frames out | `Link` answers pings itself |
| `Agent` to `UILane` | Two `async` calls per action (context, execute), one per read; immutable data only | The hooks of `BridgeClient.kt:50-135` |
| `UILane` to FSBAutomation | Synchronous protocol calls on the main actor | The two seams |
| Anything to the safety state | Synchronous calls under a lock | From `Agent`, the lane, and notification handlers |
| Runner to app | Shared files, Keychain and a signal (A); sealed loopback requests (B) | One folder in each product knows which |
| Kotlin to Swift | Shared vectors; source pins | Kotlin is the reference |
| Swift to server source | Source pins read from `mcp/src` | Fail when a wait or a close code moves |

## Where the Source Document Is Wrong or Incomplete

Found while checking `ios/.planning/sources/architecture.md` against the code. None of these changes the decision to build; each changes a plan.

| # | The source says | What the code shows | Effect |
|---|-----------------|---------------------|--------|
| 1 | "About 45 literal sites" for the server change (`:189`) | 49 lines of kind logic in 11 files, and 22 lines of wording in 12 files. Thirteen tool strings in `observation-tools.ts`, `capability-tools.ts`, `recording-tools.ts` and `parity-tools.ts`, and the help line at `index.ts:154`, are not in its list. Its "about 22" for `bridge.ts` is right | Phase 2 is larger in wording than planned |
| 2 | Two pins to roll (`:190`) | A third: `BridgeFindTest.kt:534` pins a `bridge.ts` line holding `kind === 'android'`. Twelve Android test files read server source, not ten (`:78`) | The server change fails the `android` CI job unless that pin moves with it |
| 3 | `deploy.yml` needs an ignore for `ios/**` (`:192`) | Already there at `.github/workflows/deploy.yml:17`. The row in the root `AGENTS.md` and the "superseded" notes in `android/.planning/` are also done | Three first steps are complete |
| 4 | "The ported grammar needs no change" (`:160`) | The projector reads Android class names and resource ids for role, region and keyboard (`A/project/Projector.kt:405-460`) and imports two Android classes (`:3-4`). XCUITest type names give wrong or missing regions if passed through | Decision 1 of the module map must be made before Phase 4 |
| 5 | The mapping table (`:162-175`) has no row for the header's Activity field | The verifier needs one token there (`A/act/Verifier.kt:116-118`) | Decision 2 |
| 6 | "Later sockets: header `Origin`" (the appendix, `:254`) | The Wi-Fi listener never reads Origin; it identifies the phone by its secret (`mcp/src/lan-listener.ts:329-337`). Only the hub port reads it (`mcp/src/bridge.ts:2369-2376`) | The kind goes in the payload; the iPhone need not set an Origin header |
| 7 | FSBPhoneCore "imports only Foundation" and holds the vault codec (`:67`) | The codec needs CommonCrypto, CryptoKit and zlib by the same document's stack table (`:89`); the socket needs Network; the secret needs Security | Four targets in the package; the Foundation-only rule applies to one of them |
| 8 | "An absent kind means `android`, so today's Android app keeps working" (`:66`) | True. Not said: an old server takes an iPhone as `android-<id>` and drops its diagnostics (`browser-entry.ts:145`), and an old relay process drops `ios` entries from the roster (`bridge.ts:490`) | Publish the server change early; name the lowest server version in setup |
| 9 | "Until Phase 7 the pairing code reaches the runner from the Mac at launch" (`:131`) | A code lives 60 s, and the Wi-Fi launch is S1's open half | A stub app with a QR screen in Phase 3 |
| 10 | S12 asks whether the runner can be signed with the groups (`:150`) | The answer may differ between the owner's team and a free Apple ID, and the public signs for itself (`:101-104`) | Test both; choose the design from the weaker |
| 11 | `safety/*` "all but two files" port (`:199`) | By imports, `AdvancedProtectionProbe.kt` and `AppAccess.kt` are the two; `AppAccess.kt` holds both the rules and their store | Its rules translate; its store is a mapper |
| 12 | `bridge/*` ports (`:199`) | `BridgeClient.kt` and `PinnedTls.kt` are built on OkHttp, and the socket seam passes an OkHttp type (`A/bridge/BridgeClient.kt:1254-1265`) | The link is new work; the frame logic translates |

## Sources

All read in this repository on 2026-12-28 unless marked. Nothing was fetched from the web for this document.

- `ios/.planning/PROJECT.md`, `ios/.planning/sources/architecture.md`, `ios/AGENTS.md` (the approved plan and its rules)
- `android/.planning/research/ARCHITECTURE.md` (the model for this document's depth)
- Server: `mcp/src/types.ts`, `browser-routing.ts`, `bridge.ts`, `lan-listener.ts`, `agent-bridge.ts`, `browser-wake.ts`, `index.ts`, `tools/browsers.ts`, `tools/manual.ts`, `tools/screenshots.ts`, and `phone/` (`adapt.ts`, `browser-entry.ts`, `pairing-end.ts`, `forget-phone.ts`, `call-roster.ts`, `phone-auth.ts`, `phone-name.ts`, `pair-qr.ts`, `pair-tool.ts`, `phone-prompts.ts`, `tool-surface.ts`, `device-session.ts`, `lan-address.ts`, the four tool-definition files). HIGH confidence: counted and read
- Server tests: `mcp/test/*.ts` (44 files, 25 mention the phone kind), `tests/extension-ui-locale.test.js`, `tests/mcp-native-host-packaging.test.js`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`. HIGH
- Android: every file under `android/app/src/main/java/com/fullselfbrowsing/phone/` was sized and classed by imports; the two seams, the projector, ref table, verifier, settle, executor constructor, supervisor, gate, lease, visual session, bridge client, diagnostics and journal were read. HIGH for sizes and cited lines; MEDIUM for the destination of files that were classed but not read in full
- Android tests under `android/app/src/test/java/...` and `android/spike/fixtures/`, `android/scripts/check-lan-interop.mjs`. HIGH
- Xcode 27.3 SDK headers on this Mac: `XCUIAutomation.framework/Headers/XCUIAutomationDefines.h`, `XCUIElement.h`, `XCUIElementAttributes.h`, `XCUIApplication.h`, `XCUICoordinate.h`, `XCUIScreen.h`, `XCUIDevice.h`, `XCUIScreenshot.h`. HIGH for what the headers declare; nothing about run-time behaviour
- iCTRL source excerpts (Apache-2.0), read for techniques only and not copied: the never-ending test, the serial queue with a watchdog, the front-app check before a query, recording turned off, the app reaching its runner over loopback. MEDIUM: one project's notes, not run here
- From memory, not checked today, and marked where used: the character set of a bundle id; the default meaning of `\s` and `\d` on the JVM and on Android; isolated conformances in Swift 6.2; the `TEST_RUNNER_` environment prefix of `xcodebuild`; `UNNotificationActionOptions.authenticationRequired`. MEDIUM to LOW; each is one compile or one test away from certain

---
*Architecture research for: FSB for iPhone (an on-phone XCUITest runner, a SwiftUI app, and a second phone kind in fsb-mcp-server)*
*Researched: 2026-12-28*
