# Project Research Summary

**Project:** FSB for iPhone
**Domain:** An on-phone XCUITest runner and a SwiftUI app, sideloaded and development-signed, that join the existing `fsb-mcp-server` as a second phone kind, `ios`, beside the shipped Android app
**Researched:** 2026-12-28
**Confidence:** MEDIUM

Nothing has been run on an iPhone, on a simulator or in a build. No Xcode project exists yet. Every statement here about how an iPhone behaves is a design assumption taken from Apple's documentation and headers, other projects' source, or other people's reports, until Phase 1 answers the question named beside it.

How to read this file:

- "The plan" is `sources/architecture.md`, the document the owner approved on 2026-12-28. Its fourteen phases are the base of the roadmap.
- The four research files are `STACK.md`, `FEATURES.md`, `ARCHITECTURE.md` and `PITFALLS.md` in this folder.
- HIGH means read in this repository or in the Xcode 27.3 SDK on the owner's Mac. MEDIUM means read in a maintainer's source or documentation, or read and not built. LOW means one report, a recollection, or an inference nobody has reported.
- "Decided by S4" means the Phase 1 question S4 settles it. S1 to S16 are the plan's rows. S17 is a row this research proposes (recommendation R1).

## Executive Summary

FSB for iPhone is the second phone side of Full Self Browsing. A coding agent that already speaks FSB's MCP contract drives the owner's iPhone over the same Wi-Fi with the tool names, snapshot grammar, `eN` refs and guardrails it uses on Android. The projects that do this with no computer attached keep a UI-test bundle running on the phone, started from a Home Screen icon, and reach other apps through XCUITest. The plan takes that shape. FSB Runner, the UI-test bundle, owns the socket, the screen and every guardrail decision. The FSB app, plain SwiftUI, holds setup, rules, the vault, sessions and voice. The server gains one more phone kind, with no new protocol and no new tool. The stack is Apple's own frameworks and FSB's own code; one piece of outside code, Argon2, needs the owner's answer before the vault phase.

The research supports the plan and its phase order. It does not support starting anything after Phase 1 before the owner's iPhone has given a go. It corrects the plan in 38 places, collected below. The ones that move work: the server change is about 71 lines in 18 files once agent-facing wording is counted, and it breaks a third test pin, in the Android suite. Argon2d is on the vault phase's critical path, because the file that moves between phones is the export and not the phone's own vault file. The ported snapshot grammar does need a change, because the projector reads Android class names. "Foundation only" can hold for one target of `FSBPhoneCore`, not for the package. No working route is named for getting the pairing code into the runner before the app exists. Phase 1 has no row for the system's own surfaces. The research also gives the runner its internal structure: the socket and the frame order on actors of their own, the guardrail state in locked classes, every XCUITest call on one main-actor lane with a watchdog off the main thread, and one function as the only caller of the gesture sink.

The risks that can end the project are the plan's four stop rules: the icon start (S1), survival (S2), typing on iOS 27 (S8) and knowing the app in front (S16). The research recommends two more: acting (S7), and an approval channel that only a person can use (S11). The typing fault has no fix from Apple as of 2026-12-28, and one report says typing works for 10 to 25 minutes after a restart, so a single typing test can pass falsely. The lesson carried from Android is that its spike measured fixtures and its phases later failed on a real phone. The prevention is the same throughout: every Phase 1 row is measured on the build as it will ship, started from its icon with no cable, and no phase closes with device checks open.

## Key Findings

### Recommended Stack

Detail: [STACK.md](STACK.md). Overall MEDIUM: HIGH for what the SDK and the repository say, MEDIUM for how Xcode builds and signs the runner (read in source, not built), LOW for anything only a phone can show. Decisions already made in the plan were not reopened.

**Core technologies:**

- **Xcode 27.3 (build 27C47), Swift 6.4.4, iOS SDK 27.3, Swift 6 language mode.** The versions on the owner's Mac. A new Xcode project defaults `SWIFT_VERSION` to `5.0`, so `6.0` is set by hand. HIGH.
- **Deployment target iOS 26.0, both targets.** Every API named below exists at 26.0. One exception: the microphone tap is deprecated from 27.0 and its replacement exists only from 27.0. HIGH.
- **XCTest and XCUIAutomation for the runner.** The only public engine that reads and drives other apps. `XCUIAutomation` can be imported without `XCTest`. HIGH for the SDK. LOW for run-time behaviour, decided by S1 to S9.
- **`NWConnection` with `NWProtocolWebSocket` and a TLS verify block that hashes the leaf certificate.** `autoReplyPing` on, no subprotocol, Wi-Fi interface only, a 16 MiB message limit, first frame in the `.ready` handler. HIGH that the members exist; untested against the real listener, so the Phase 3 interop check must assert each row of STACK.md's socket table.
- **Keychain, three items in three classes.** Vault key: when-passcode-set, this device only. Pairing secret: after-first-unlock, this device only, because the runner redials while the phone is locked. OpenRouter key: when-unlocked, this device only. HIGH for the classes; the fit is reasoned. Decided by S10 and S12.
- **An own KDBX codec** on CommonCrypto, CryptoKit and system zlib, with own ChaCha20 (about 100 lines, RFC 8439 vectors) and own Salsa20 for KDBX 3.1 imports. Argon2d is needed for FSB's own export. HIGH.
- **`URLSession` for OpenRouter and the FSB trial server only**, with the same cloud speech calls Android makes. HIGH for the request shapes.
- **SwiftUI for the app**, with `DataScannerViewController` (QR), `RecognizeTextRequest` (card scan), `AVAssetWriter` (MP4), add-only Photos access, UserNotifications and LocalAuthentication. HIGH for the APIs.
- **A String Catalog generated from Android's `strings.xml`** by a Node script with a `--check` mode: 957 strings, 15 plurals, 14 languages. Node 20-compatible code. HIGH for the counts.
- **Swift Testing for the packages, XCTest for the never-ending test and the simulator suite.** HIGH that both ship; MEDIUM for the fit.
- **One CI job on the `xcode-27` hosted runner:** `swift test`, `build-for-testing` with signing off, a small simulator suite on iOS 27.2, the strings check. MEDIUM (one web fetch of the image's contents).

**Build settings that matter:** default actor isolation is `MainActor` in the app and `nonisolated` in the runner and both packages. The two upcoming-feature settings are set explicitly on the runner, not through the umbrella setting. Team and bundle prefix come from one settings file that a local, untracked file overrides.

**Do not use:** any Apple distribution channel; the owner's team for other people's phones; a network listener in the runner; `URLSession` for the pinned socket; `SecTrustEvaluateWithError` in the verify block; group ids named in code; `sed` on the runner's `Info.plist` (it is a binary plist); Apple's `XCTRunner.app` checked in; CryptoKit's `ChaChaPoly` or the Compression framework for KDBX; `JSONEncoder` defaults where text is compared; WebDriverAgent, Appium or Maestro; a project generator; an MCP SDK on the phone; an unguarded regex on an agent's pattern.

### Expected Features

Detail: [FEATURES.md](FEATURES.md). HIGH for the mapping against the plan and the Android code; MEDIUM for iOS behaviour; LOW for every item marked "proposed".

The target is parity with FSB for Android wherever iOS allows. Of Android's 137 requirements in scope:

| Mapping | Count | Meaning |
|---|---|---|
| same | 86 | Carries with at most a noun swapped. 69 of these are working behaviour with no change of route; 15 are refusals the server already makes; 2 are retired names |
| different mechanism | 25 | The outcome carries, the route changes something the owner or the agent can notice, and the requirement is reworded |
| decided by Phase 1 | 11 | A named question picks the route: S8 (typing), S9 (settle), S11 (approvals), S3 (indicator), S16 (apps) |
| not possible | 5 | The cable path, touch to pause, listing installed apps, a ready signed build, selecting a text range |
| no iPhone subject | 10 | Rules about Google's channels or the Android app's own history |

The phone surface has 55 live tools. FEATURES.md gives each one's iPhone mechanism, its refusal and the question that checks it.

**Must have (the first usable release, plan phases 1 to 7):**

- The device test and its go or no-go.
- The `ios` kind on the server, and tool wording that serves both phones.
- The runner: alive from its icon, self-tested, XCTest's recording off, one queue with a watchdog.
- Pairing and the bridge over Wi-Fi with a pinned certificate.
- The read engine, the six read tools, and shared vectors that Kotlin and Swift both pass.
- A per-app list learned from use, because iOS will not list installed apps.
- The gesture sink, typing with a read-back, settle and change reports, the lease, apps as tabs.
- Every guardrail of plan phase 6 before any use outside tests.
- The app: onboarding with the iPhone's own setup steps, pairing by QR, Overview, Safeguard, Settings, the `settings` tool with 13 of Android's 21 keys, 14 languages.
- Restart help, because any restart undoes the setup.

**Required in the same milestone (parity layer, plan phases 8 to 11, 13 and 14):** the KDBX vault with typed fills; sessions with playback and MP4 export; triggers by polling, memory, guides, logs, capabilities as links, URL schemes and Shortcuts; voice; restart with no computer; install scripts, docs, site and release. None of these is optional or a later version.

**iPhone-only features, each forced by a fact about iOS:** the start-up self-test of private calls; recording turned off; the automation session's lifetime; the watchdog; the learned app list; restart help; sign-it-yourself packaging; a notice before the signature runs out (proposed); `iosapp://<bundle id>` in the vault.

**Defer:** Safari pages through an extension, only if S5 finds web pages thin. Windows or Linux hosts, iPad layouts and iOS before 26 need a new owner decision. On-phone speech (`SpeechAnalyzer`) and Secure Enclave wrapping of the vault key are later options.

**Anti-features:** the fourteen items in PROJECT.md's Out of Scope, plus: an enterprise certificate, jailbreak or device-management route; an outside runner as a dependency; screen recording for sessions; text recognition as a second read engine; faking a tool that has no iPhone route; settings keys kept for things an iPhone has not; rails that live in the prompt.

**For the requirements step:** reuse an Android ID where the feature is the same. New prefixes: `DT-` (device test), `RUN-` (runner), `APP-`, `VOICE-`, `STEP-` (in step with Android), `BOOT-` (restart), `DIST-` (distribution). `settings` has no Android number: `TOOL-S01`.

### Architecture Approach

Detail: [ARCHITECTURE.md](ARCHITECTURE.md). HIGH for the server change and the module map; MEDIUM for the runner's internal structure; LOW for what hangs on a Phase 1 answer.

The phone dials the computer and nothing on the phone listens on the network. The app never talks to the computer; it talks only to the runner, through shared state. XCUITest objects never leave the main actor; only plain values cross.

**Major components:**

1. **The server's `ios` kind** (`mcp/src`). One definition of phone kinds, the kind as an optional key in the first frame's payload, the kind stored in a file an older server never opens, per-kind wording. No new tool.
2. **`FSBPhoneCore`** (Swift package). Everything translated from platform-free Kotlin, in folders that copy Android's package names, plus the protocols for every seam. About 13,000 Kotlin lines translate directly and about 2,800 more against the new codec.
3. **`FSBAutomation`.** The screen source and the gesture sink on XCUITest, the element mapper, typing, stills, the front-app probe, private fast paths with public fallbacks, the start-up self-test. It never decides whether a call may run.
4. **FSB Runner.** One test that never returns. Its units:

   | Unit | Isolation | Blocks? |
   |---|---|---|
   | `Link`: the socket, the ping timer | An actor | Never |
   | `Agent`: frame order, the one call in flight, held calls | An actor, with an explicit first-in-first-out list | Never |
   | Safety state: supervisor, gate, pause latch, lease, visual session | Final classes guarded by a lock | Never |
   | `UILane`: every XCUITest object, executor, settle, projector, verifier | `@MainActor` | Yes, for seconds |
   | `Watchdog` | A timer off the main thread | Never |

5. **The FSB app.** Screens only. One folder, `RunnerLink/`, knows which sharing design is in use.
6. **Shared state.** Design A if S12 passes: an App Group folder and a shared Keychain group, one writer per item, whole-file replacement, a Darwin notification that means only "read again". Design B if it fails: the runner owns all state and the app asks it over loopback. Build one, never both.

**Patterns to keep:** two seams, each with a public and a fast implementation; a synchronous core run on the main actor, so the ported executor matches its Kotlin tests; one choke point for touches, which also reads the freeze latch while an approval is open; a time budget that travels with each call; platform data kept beside shared logic; source pins on `mcp/src`.

**Shared vectors.** New JSON under `android/app/src/test/resources/vectors/` with an index that both sides walk. Kotlin is the reference and Swift never writes a vector. Snapshot and change-report text is compared byte for byte; JSON results as parsed values. Eight text rules differ between Kotlin and Swift (length in UTF-16 units, regex classes, map order, identity, sort stability, hashes, integer width, lower-casing) and each needs cases in the vectors. MEDIUM: several are recalled, so each is a test to write.

### Critical Pitfalls

Detail: [PITFALLS.md](PITFALLS.md), 38 pitfalls in eleven groups, each mapped to a phase. MEDIUM overall. The ones a roadmap must be built around:

1. **A Phase 1 that measures the wrong thing (Pitfall 1).** A simulator, a run from Xcode with a debugger, or a phone that has just restarted all give rows that look like answers. Avoid: every row carries the phone model, iOS build, runner build, start method, cable state and minutes since restart, and counts only for the shipped-shape build started from its icon. HIGH for the Android history behind it.
2. **Typing on iOS 27 (Pitfalls 15 and 16; stop rule; decided by S8).** No fix from Apple as of 2026-12-28. Two reports disagree on whether characters are lost. Avoid: four methods, each tested at three times after a restart, each read back character for character; the method is chosen at run time by the self-test. MEDIUM.
3. **The app in front is unknown, late or wrong (Pitfalls 10 and 14; stop rule; decided by S16).** On iOS 27 the runner is reported to have no direct lookup and no list of installed apps. Avoid: identity only from the system, re-read before every decision, and "unknown" as a value that refuses. MEDIUM, one project's source.
4. **An approval the agent can press, or the owner never sees (Pitfalls 21 and 22; recommended stop; decided by S11).** The prompt and the agent's touches share one screen. Avoid: an Allow counts only with the open prompt's id, no input sent since it was posted, no abandoned call in flight, inside the window; anything not understood is Decline; timings are taken by the owner as a person. HIGH that Allow can require an unlocked phone; the rest is reasoned.
5. **The runner dies quietly, a hung call cannot be cancelled, and XCTest's recording fills the phone (Pitfalls 6, 7 and 8; stop rule; decided by S2).** Avoid: a failure-proof test case, an Objective-C exception catch in its own target, recording turned off at run time and not only in a scheme, a watchdog off the main actor, queued calls answered "not run" and never run later, no retry of a gesture. MEDIUM.
6. **A gesture that reports success and does nothing (Pitfall 17; recommended stop; decided by S7).** Reported on a second display, on SwiftUI lists, and for Home. Avoid: two tap paths, success judged by the screen changing, a self-tap at start. MEDIUM.
7. **Signing for other people, and the owner's developer account (Pitfalls 26, 33 and 34; policy stop).** Group ids and bundle ids differ on every signer's phone; two free-account tools mishandle a nested test bundle today. Avoid: ids written at signing time and read at run time; no signing identity in CI; no artifact signed by the owner's team leaves the owner's Mac. MEDIUM.
8. **The second phone kind added in most places, and the repository's own tripwires (Pitfalls 35 and 36).** A missed comparison fails closed and quiet. Avoid: one definition, a test that fails on a stray literal, four version mixes tested, every pin rolled in the same commit, the Android unit tests run before the push. HIGH.

## Corrections to the Source Document

Every correction the four research files make to `sources/architecture.md`, de-duplicated. "Plan" names the section of the source. "From" names the research file and its section. Each row says what the roadmap or the requirements must do with it.

| # | Plan says (section) | Research found | From | Confidence, decided by | Acts on |
|---|---|---|---|---|---|
| C1 | Server kind: "about 45 literal sites, 150 to 250 lines" (Critical files) | 49 lines of kind logic in 11 files and 22 lines of agent-facing wording in 12 files: about 71 lines in 18 files, plus `lan-listener.ts` and `phone-auth.ts`. The changed-file list leaves out `observation-tools.ts`, `capability-tools.ts`, `recording-tools.ts`, `parity-tools.ts` (thirteen tool strings), the hints in `adapt.ts`, `PHONE_USAGE` in `browser-entry.ts`, the recovery text in `pairing-end.ts`, and `index.ts:154`. PITFALLS counts the quoted literal 50 times in 11 files, plus three key-prefix tests | ARCHITECTURE, "Where the Source Document Is Wrong or Incomplete" row 1 and "Wording, site by site"; FEATURES, "Gaps" item 3; PITFALLS, "Where the source document needs correcting" item 8 | HIGH | Phase 2 scope; a wording requirement (`OS-WORDS`) |
| C2 | Two pins to roll; "ten Android tests" read `mcp/src` (Critical files; How it is built) | A third pin: `BridgeFindTest.kt:534` holds a `bridge.ts` line with `kind === 'android'`, so the server change fails the `android` CI job unless it is rolled. Two description pins hold only if the phrase `browser: "android"` stays. The file count is twelve by ARCHITECTURE and nine by PITFALLS | ARCHITECTURE, same section row 2 and "Pins this change breaks"; PITFALLS, same section item 8 | HIGH for the third pin; the count is unsettled (D4) | Phase 2 tasks; run `./gradlew :app:testDebugUnitTest` at each step |
| C3 | `deploy.yml` needs an ignore for `ios/**`; scaffolding is a first step (Critical files; First steps) | Already there at `deploy.yml:17`. The row in the root `AGENTS.md` and the "superseded" notes in `android/.planning/` are done too | ARCHITECTURE, same section row 3 | HIGH | Remove from the roadmap |
| C4 | "The package pattern rejects hyphens" (Critical files) | It also rejects a segment that starts with a digit, and accepts underscores. Apple's bundle ids use letters, digits, hyphens and periods and are case-insensitive. The server needs a pattern per kind and the phone one key function | PITFALLS, same section item 7 and Pitfall 23; ARCHITECTURE, "Diagnostics" | HIGH | Phase 2 (pattern), Phase 4 (key function) |
| C5 | "An absent kind means `android`, so today's Android app keeps working" (How it is built) | True, and incomplete. An older server takes an iPhone as `android-<id>` and drops its diagnostics. An older relay process drops `ios` roster entries with no message | ARCHITECTURE, same section row 8 and "What each mix of versions does"; PITFALLS, Pitfall 35 | HIGH, read from code and not run | Phase 2: test the version mixes; publish early; setup names the lowest server version |
| C6 | "Later sockets: header `Origin: fsb-device://<deviceId>`" (appendix, wire contract) | The Wi-Fi listener never reads `Origin`. It identifies a phone by the secret in its first frame. Only the hub port reads it, and an iPhone never uses that port. So the kind travels in the payload of `device:pair` and `device:auth` | STACK, "What this research changes in the plan" item 3 and "The socket"; ARCHITECTURE, same section row 6 | HIGH | Phase 2 (where the kind is read), Phase 3 (the link) |
| C7 | Only the 25 s `mcp:ping` and the 90 s drop are named (appendix, wire contract) | The server also sends a WebSocket ping every 30 s and ends the socket when no pong returns. `autoReplyPing` must be on or the phone is dropped within a minute. Android also sends its own WebSocket ping every 25 s | STACK, same section item 4 and "The socket" | HIGH for the server's side; the iPhone side is untested | Phase 3 interop check |
| C8 | One WebSocket API is named (Stack, Socket row) | iOS 26 added an async one in the same framework, `NetworkConnection<WebSocket>`. Start with the older form; take the new one only if the callbacks fight Swift 6 isolation | STACK, same section item 10 and "Alternatives Considered" | HIGH for the SDK | Phase 3 |
| C9 | `FSBPhoneCore` "imports only Foundation" and holds the vault codec (How it is built) | The codec needs CommonCrypto, CryptoKit and zlib; the socket needs Network; the secret store needs Security. The rule holds for one target, checked by an import scan | STACK, same section item 8 and "Project shape"; ARCHITECTURE, same section row 7 and "Structure Rationale" | HIGH | Phase 3 package layout (D3 for the split) |
| C10 | "Extra keys need an edit after the build and before signing" (Stack) | For entitlements they should not: name an entitlements file in the UI-test target's `CODE_SIGN_ENTITLEMENTS` and the runner is signed with it. Only `Info.plist` needs the post-build edit and a second signature | STACK, same section item 2 and "The runner's Info.plist and entitlements" | MEDIUM, read in the build system's source and not built. Decided by S12 | Phase 1 tries this first (D1) |
| C11 | The runner template sets three keys and grants `get-task-allow` (Stack) | Also: `Info.plist` is a binary plist; `MinimumOSVersion` is 17.0; it carries usage descriptions for the camera, the microphone, adding photos, speech recognition and Face ID, each reading "Access is necessary for automated testing." The display name, the Local Network sentence, the App Group key and translated strings all need the post-build edit | STACK, "The runner's Info.plist and entitlements"; PITFALLS, Pitfall 29 | HIGH | Phase 3 build script |
| C12 | "Swift 6 mode" (Stack, Language row) | A new Xcode project sets `SWIFT_VERSION = 5.0`. Set `6.0` by hand, set the two concurrency features explicitly on the runner, and keep default isolation `nonisolated` for the runner and both packages | STACK, same section item 9 and "Build settings"; PITFALLS, Pitfall 30 | HIGH for the names; MEDIUM for the effect | Phase 1 spike and Phase 3 |
| C13 | `FSBAutomation` is a local package (Stack, Project row) | Unproven. A target that imports XCUIAutomation needs a testing search-path setting that Xcode may not give a package library. Fallback: compile the sources into the runner target. An Objective-C target is also needed for the exception catch | STACK, "Project shape"; ARCHITECTURE, "Structure Rationale"; PITFALLS, Pitfalls 6 and 30 | LOW; the first Phase 3 build decides | Phase 3 |
| C14 | "Group ids are derived from the team at build time" (How it is built) | That cannot hold for an unsigned build that others sign. Ids are written into both `Info.plist` files at signing time and read at run time; the Keychain group is the default access group and is never named in code; FSB's own bundle ids are read at run time too. The same line in `ios/AGENTS.md` needs the same change | PITFALLS, same section item 3 and Pitfalls 23 and 26; STACK, "Keychain"; ARCHITECTURE, "Design A" | MEDIUM. Decided by S12 | Phase 3 (run-time ids), Phase 14 (signing script) |
| C15 | "Hosted simulators exist for 26 and 27"; the runner "has Xcode 27.3" (Stack) | The image lists iOS 27.0, 27.1 and 27.2 only. Xcode 27.3 is installed and is not the default (27.1 is). The 26.0 floor is checked by compiling only | STACK, same section item 6 and "Tests and CI" | MEDIUM, one web fetch | Phase 3 CI job |
| C16 | One code-signing identity; no simulator runtime (appendix, This Mac) | `security find-identity` printed 0 valid identities in that shell; `simctl` lists iOS 27.3 | STACK, "Development Tools" | LOW for the identity (it may be that shell's keychain view) | Check before Phase 1's first signed build |
| C17 | "The ported grammar needs no change" (How the read engine maps) | The projector takes role and region from Android class names and resource ids and imports two Android classes for constants. XCUITest type names passed through give wrong or missing regions, and no class rule yields `link`. A decision is forced: two optional hints on `UiNode` in both languages, or Android-shaped class tokens from the iPhone mapper | ARCHITECTURE, same section row 4 and "Decisions the port forces" 1 and 4 | HIGH | Before Phase 4; owner decision O13 |
| C18 | No row for the header's `Activity` field (How the read engine maps) | The projector always writes it and builds `url` from it, and the verifier needs one token without spaces there. Recommended: one fixed token the projector owns | ARCHITECTURE, same section row 5 and decision 2; FEATURES, "Gaps" item 4 | HIGH | Before Phase 4 |
| C19 | Ref key "without window id or unique id" (How the read engine maps) | The Kotlin ref key starts with `windowId` and the projector prints `tabId` from it, so core needs a table that gives each bundle id an integer for the runner's life. "uniqueId wins when present" does not carry | ARCHITECTURE, "Decisions the port forces" 3; FEATURES, TS-REFS row | HIGH. Decided by S6 | Phase 4 |
| C20 | `safety/*` (all but two files) and `bridge/*` port file by file (Reuse) | The two are `AdvancedProtectionProbe.kt` (not carried) and `AppAccess.kt` (its rules translate, its store is new work). `BridgeClient.kt` and `PinnedTls.kt` are built on OkHttp: the link is new work and only the frame logic translates | ARCHITECTURE, same section rows 11 and 12 | HIGH | Phase 3 and Phase 6 sizing |
| C21 | "About 36% of its Kotlin is platform-free" (Roadmap) | Not reproduced. About 13,000 lines translate directly and about 2,800 more against the new codec: about a quarter of the app, or about 40% outside `shell/` | ARCHITECTURE, "Module Map, By package" | HIGH for the counts | Sizing only |
| C22 | The `settings` tool is "Same" (How close it gets) | Same contract, fewer keys: 13 of 21 carry, 8 have no iPhone subject, and the keys an agent may change fall from five to two | FEATURES, "Gaps" item 2 | HIGH | Phase 7 requirement |
| C23 | The decision order includes Advanced Protection (appendix) | No iPhone twin is named. Lockdown Mode is the nearest setting; one search found nothing on whether a runner works under it | FEATURES, "Gaps" item 5 | LOW | Owner decision O21, by Phase 6 |
| C24 | "Only imports of other apps' files need Argon2"; Phase 8 exit "the Android vault file opens on iPhone and back" (Stack; Roadmap) | The phone's own vault file is locked by a key that never leaves the phone that made it. The file that moves is the export: KDBX 4.0, AES-256, Argon2d at 64 MiB and 2 lanes. No Apple framework has Argon2 or BLAKE2. One fixture is missing: an own-format file with a known key | STACK, same section item 1 and "KDBX"; FEATURES, "Gaps" item 1 | HIGH | Owner approval O29 before Phase 8 |
| C25 | The trigger engine ports (Reuse) | Android compiles a trigger's pattern with RE2/J, which runs in linear time and has no backreferences. The SDK's engines backtrack and accept more, so one pattern could pass on one phone and fail on the other | STACK, same section item 7 and "Trigger patterns" | HIGH for the gap; LOW to MEDIUM for the fix | Phase 10 research |
| C26 | The vault key is "in the Keychain", usable only while unlocked (Roadmap; appendix) | Three items need three classes; the pairing secret must be readable after the first unlock or the runner cannot redial on a locked phone | STACK, same section item 5 and "Keychain" | HIGH for the classes. Decided by S10 and S12 | Phase 3 (pairing), Phase 8 (vault) |
| C27 | The 26.0 target gives "one code path for speech" (Stack) | The microphone tap call is deprecated from 27.0 and its replacement exists only from 27.0. To stay identical to Android, speech is the same cloud calls, because the silence rules read Whisper's own fields; `SpeechAnalyzer` is a later option | STACK, same section item 11 and "Speech" | HIGH | Phase 11 (D14) |
| C28 | S8: one pass per method (Phase 1 questions) | A reply in Apple's thread reports 10 to 25 minutes of correct typing after a restart before the fault returns, so S8 can pass falsely. The two reports also disagree on whether characters are lost | PITFALLS, same section item 1 and "Rechecks" (a) | MEDIUM, one report with one confirmation. Decided by S8 | R3 |
| C29 | "Until Phase 7 the pairing code reaches the runner from the Mac at launch" (Roadmap) | No route is named that is expected to work. The Mac-side launch that carries environment variables is `devicectl`, which Appium turned off on iOS 27, and a code lives 60 s | PITFALLS, same section item 2 and Pitfall 3; ARCHITECTURE, same section row 9 | HIGH for Appium's statement; the route is decided by S1 | R5 (D7 for the two proposed routes) |
| C30 | Stop rules name S1, S2, S8 and S16 only (Phase 1 questions) | Acting is left out: if S7 fails on every path on the owner's phone there is no product. A second recommended stop: no approval channel that only a person can use | PITFALLS, same section item 4 and "Stop conditions" | A recommendation. S7, S11 | R2, R33; owner decision O2 |
| C31 | First setup: one cable connection (Setup and restart) | Xcode 27's notes describe pairing an iPhone on iOS 27 from the Mac "without requiring a cable". This is not the on-phone "Pair with app" row, for which no Apple page was found | PITFALLS, same section item 5 | HIGH that the note exists; untested. S15 | S15 records which pairing was used |
| C32 | A free Apple ID gives "three app slots (FSB needs two)" (Distribution) | True and tight: a signing tool that is itself sideloaded takes the third. Phase 13's mount must live in FSB's own app, and the docs must say FSB fills the account. Two free-account tools refuse or mishandle a nested test bundle today | PITFALLS, same section item 6, "Rechecks" (b) and Pitfall 33 | MEDIUM | Phase 13 design, Phase 14 docs |
| C33 | The banner "cannot be hidden" (appendix) | One report says it never appeared on a foldable iPhone. No design may assume either answer | PITFALLS, same section item 9 and Pitfall 9 | LOW. Decided by S3 | The standing notification is FSB's signal, not the banner |
| C34 | Sixteen Phase 1 rows (Phase 1 questions) | No row asks what the runner can read of the system's own surfaces: a permission alert, a notification banner, the share sheet, the keyboard's suggestion bar, Control Centre. PROJECT.md's "sixteen questions" becomes seventeen | PITFALLS, same section item 10 and Pitfalls 12, 13 and 18 | A gap | R1 |
| C35 | S12: one signing test (Phase 1 questions) | The answer may differ between the owner's team and a free Apple ID, and after a re-sign. Take the sharing design from the weakest identity the release supports | ARCHITECTURE, same section row 10; PITFALLS, Pitfall 26 | Unknown until S12 | R7; owner decision O4 |
| C36 | S1 to S16 (Phase 1 questions) | Not covered: a path of several points for `drag_variable_speed`; the keys of `press_key` other than Home and the app switcher; how the runner learns the phone is locked; the microphone while another app is in front; whether a link from the app starts the runner as an icon tap does; how long a trigger's poll may hold the session; the thread a notification answer arrives on; what FSB's own notification looks like in the system's tree; loopback reach if S12 fails | FEATURES, "Not covered by S1 to S16"; ARCHITECTURE, "Measurements to add to Phase 1" | Gaps | R4, R6, R7, R12; Phase 11 for the microphone |
| C37 | The appendix's evidence on typing, iCTRL and Appium | New on 2026-12-28: a Mac-side screen-mirror workaround for typing (a diagnostic only); iCTRL v1.98.26 lists "`double_tap` may not register" and fixed a crash on infinite or null frames; an open report of touches doing nothing on a second display; Appium's guide says a runner must not carry embedded XCTest frameworks and says nothing about an icon start; `launch()` terminates a running app | PITFALLS, "Rechecks made on 2026-12-28" and Pitfalls 17 and 19 | MEDIUM | Phase 1 rows; Phase 5 rules |
| C38 | CI: a path filter, an `ios` job, `all-green` (Critical files) | `all-green` lets only `android` be skipped, so a path-filtered `ios` job needs the skip rule, the `needs` list and the pinned regex changed in one commit. `.dockerignore` re-admits named paths only, so anything the site reads from `ios/` is absent in production until added | PITFALLS, Pitfall 36 | HIGH | Phase 3 (the job), Phase 14 (the site) |

### Where the research files disagree with each other

Both positions are given. Each row says what settles it.

| # | Subject | Position one | Position two | Settled by |
|---|---|---|---|---|
| D1 | The runner's entitlements | STACK: set them before the build through `CODE_SIGN_ENTITLEMENTS`; automatic signing makes the profile (MEDIUM, not built) | ARCHITECTURE and PITFALLS carry the plan's line: an edit after the build and before signing; whether Xcode will sign a runner with them is unknown | S12, part one. Try STACK's way first: it is one build |
| D2 | `Origin` on the iPhone's sockets | STACK: send it for parity, and log the upgrade request once, since Network.framework may add its own | ARCHITECTURE: the iPhone need not set it | Phase 3 interop check. Recommended: send it |
| D3 | Targets in the core package | STACK: two, `FSBPhoneCore` and `FSBKdbx` | ARCHITECTURE: four, `FSBPhoneCore`, `FSBVaultCodec`, `FSBLink`, `FSBStore`, so the link is driven on a Mac against the real listener | Phase 3 planning. Recommended: ARCHITECTURE's four, one name for the codec |
| D4 | Counts in `mcp/src` and the Android tests | ARCHITECTURE: 49 lines of kind logic, 22 of them in `bridge.ts`; twelve Android test files read server source | PITFALLS: 50 quoted literals, 24 in `bridge.ts`; nine Kotlin test files name `mcp/src` directly | A recount in Phase 2 planning. The measures differ (lines against literals). Both say: run the Android unit tests |
| D5 | Where the kind is stored, and a kind that does not match | ARCHITECTURE: a side file, `phone-kinds.json`, holding only kinds other than `android`. The stored kind wins; a stated kind heals a lost file | PITFALLS: store an iPhone's pairing where an older server does not look at all, so a downgraded server sees no phone and not an Android phone with an iPhone's id. A later sign-in that states another kind, or none where one was stored, is refused | Phase 2 planning, with the four version mixes written down first |
| D6 | The server's app-id pattern for an iPhone | ARCHITECTURE: letters, digits, hyphen and underscore per segment; the underscore is allowed on purpose, as a shape check | PITFALLS: Apple's alphabet, with one lower-casing key function on the phone | Phase 2 planning; confirm Apple's set when the pattern is written |
| D7 | How the pairing code reaches the runner before the app's QR screen | ARCHITECTURE: a stub app with a QR screen in Phase 3; a test-run environment variable over the cable for development | PITFALLS: first a link that carries only the one-time token, then the runner reading the QR itself, then the environment variable for development; if none works, the app and its camera move ahead of Phase 3. STACK still carries the plan's "from the Mac at launch" | S1 picks the route. The stub's handover to the runner also depends on S12 |
| D8 | An approval that needs longer than 20 s | ARCHITECTURE: add the tool to the server's long-wait set; plan it with Phase 6 | PITFALLS: a pending answer, where the held call returns "waiting for the owner" and the approval is used by the agent's next identical call; decide it in Phase 2's planning | S11's timings. Either way it is a server change |
| D9 | The automation session's lifetime | The plan and ARCHITECTURE: if S3 passes, open at the first call and close 60 s after the visual session ends | PITFALLS: build the always-open lifetime first; add open-and-close only after ten of ten on the owner's phone | S3 |
| D10 | Design B: how the app and the runner first trust each other | ARCHITECTURE: the signing script writes a fresh random key into both bundles (recommended); the alternative is an owner-approved pairing | PITFALLS: first contact is confirmed by the owner with a short code typed once; no fixed port; nothing in a container is secret unless wrapped by a Keychain key | Only if S12 fails; then Phase 3 planning |
| D11 | The app list, and an app FSB has not seen | FEATURES and ARCHITECTURE: a list learned from use, starting from Apple's apps and the apps seen in front; every app Auto out of the box, as on Android | PITFALLS: FSB ships a dated catalogue with categories; an app outside it is "unknown" and FSB does not act in it until the owner adds it | S16 says whether the app in front can be named without a list to probe. Then owner decision O15 |
| D12 | The team id in tracked files | STACK: one checked-in settings file holds the owner's team as the default; an untracked local file overrides it | PITFALLS: team and prefix live only in a local, untracked file with a checked-in example; a team id in a diff is a warning sign | Owner decision O11, by Phase 3. The id is already in the Safari project file and in this folder's planning documents |
| D13 | The strings format | STACK: a String Catalog is decided and `xcstringstool compile` validates it | PITFALLS: Xcode rewrites catalogs; make `--check` compare meaning and not bytes, and if that is not stable generate `.strings` and `.stringsdict` files. Decide with a one-day trial in Phase 3 | The Phase 3 trial |
| D14 | Speech | STACK: the same cloud calls as Android for the first release | ARCHITECTURE's module map places "the Speech framework" in the app | Phase 11 research. Recommended: STACK's position |
| D15 | Who may open the vault | STACK: a Keychain item alone; the runner reads the key with no prompt; `LocalAuthentication` guards the Vault tab only | ARCHITECTURE: open, and the main design question of Phase 8. PITFALLS: the key design waits for S12, because a re-sign may lose Keychain items | S12, then Phase 8 research |
| D16 | Phone-free work beside device phases | ARCHITECTURE: run the codec, the loop translation and the scripts as a second track beside phases 4 to 6 | PITFALLS, and the owner's GSD setting of no parallel plans: one device plan at a time, never two phases side by side | R41: sequence Mac-only plans between device plans |
| D17 | Who reads the journal's `source.device` | ARCHITECTURE: no reader was found outside `android/` | PITFALLS: list every consumer; project notes say an unknown label can make the telemetry server drop a batch (not re-read) | A check before the `ios` value is first sent |

## Owner Decisions and Approvals

Every item the research says needs the owner, with the phase by which it is needed. "Before N" means before that phase is planned.

| # | Decision or approval | Needed by | From |
|---|---|---|---|
| O1 | The iPhone for Phase 1: its model and iOS version, Developer Mode on, one connection to the Mac, and the owner present for the passcode, notification and Local Network prompts. Nothing is installed until the owner says the phone is ready | Phase 1 | The plan |
| O2 | Accept or decline two added stop rules: acting (S7), and an approval channel only a person can use | Before Phase 1 | PITFALLS |
| O3 | A usable signing identity on the Mac, if the check finds none | Phase 1 | STACK |
| O4 | Which signing identities the release supports. If a free Apple ID is in scope, S12 is also run with one, the weaker answer picks the sharing design, and Time Sensitive notifications cannot be assumed | Phase 1 | ARCHITECTURE, PITFALLS |
| O5 | The owner runs S11's timed approvals as a person: unlocked and in hand, locked, with a Focus on, with a Scheduled Summary on | Phase 1 | PITFALLS |
| O6 | Go or no-go on `MEASUREMENTS.md`. If S1 or S2 fails, whether to take the Mac-attached route | End of Phase 1 | The plan |
| O7 | Publishing the `ios` kind in an `fsb-mcp-server` release ahead of the app | Phase 2 | ARCHITECTURE |
| O8 | Whether approvals may change the server's contract (a pending answer, or a longer wait) | Phase 2 planning | PITFALLS, ARCHITECTURE |
| O9 | The two bundle identifiers (`<prefix>.phone` and `<prefix>.phone.runner` are proposed) and the two display names | Phase 3; the spike needs working ids in Phase 1 | STACK |
| O10 | Any copy of iCTRL's source. Techniques only until then | Whenever first proposed; Phase 3 at the earliest | STACK, the plan |
| O11 | Whether the owner's team id may stay in tracked files (D12) | Phase 3 | STACK, PITFALLS |
| O12 | Written leave, by check ID, to close a phase with device checks open | Every phase | PITFALLS |
| O13 | Agreement to add two optional hint fields to `UiNode` in two shipped Kotlin files, or to take the fallback with no Kotlin edit | Before Phase 4 | ARCHITECTURE |
| O14 | The fixed token for the header's `Activity` field | Before Phase 4 | ARCHITECTURE, FEATURES |
| O15 | The app list (D11): whether an app FSB has not seen is refused until the owner adds it, and which apps a shipped list holds | Before Phase 4 | FEATURES, PITFALLS |
| O16 | Reply codes: the proposals to reuse `not-ready`, `gesture_unconfirmed` and `TOOL_ABSENT` for conditions Android does not have, and whether any condition earns a new code | Before Phase 5 | FEATURES |
| O17 | If no pairing-code route works in Phase 1: moving the app's QR camera ahead of Phase 3 | Before Phase 3 | PITFALLS |
| O18 | Whether a tap on one of the system's own alerts always asks for approval | Phase 6 | FEATURES |
| O19 | Whether Apple's Passwords app starts Off, and the iPhone list of apps that start Off | Phase 6 | FEATURES |
| O20 | What a screenshot does while another app's banner is on screen | Phase 6 | PITFALLS |
| O21 | The iPhone twin for the Advanced Protection step, or none | Phase 6 | FEATURES |
| O22 | Whether the iPhone ever sends `device:interruption` | Phase 6 | ARCHITECTURE |
| O23 | Designs for the setup steps Android does not have, the restart help, and the practice approval prompt | Phase 7 | FEATURES, PITFALLS |
| O24 | The two Poppins font files (100 and 900, OFL) for the wordmark | Phase 7 | STACK |
| O25 | Settings keys: whether a key with no iPhone subject is absent and answers `SETTING_UNKNOWN_KEY`, and whether highlights and ripples are kept for the session player | Phase 7; the player in Phase 9 | FEATURES |
| O26 | Whether the app has its own language picker beside iOS's per-app setting | Phase 7 | FEATURES |
| O27 | Whether the session player draws a pill, highlights and ripples that were never on the live screen | Phase 9 | FEATURES |
| O28 | The vault's lock: the Vault tab's PIN with Face ID or Touch ID (proposed), who may open the vault (D15), and Secure Enclave wrapping as later hardening | Before Phase 8 | STACK, FEATURES, ARCHITECTURE |
| O29 | Argon2: vendor the reference C (recommended by STACK), port the code the Android library runs, or write it from RFC 9106, which needs no approval | Before Phase 8 | STACK, FEATURES |
| O30 | Whether paste may ever carry a secret, if S8 leaves paste as the only exact method for a password field | Before Phase 8 | ARCHITECTURE, PITFALLS |
| O31 | If design B is built: whether vault edits may travel the sealed loopback channel between FSB's two processes | Before Phase 8 | PITFALLS |
| O32 | The dozen iPhone apps that get guides | Phase 10 | FEATURES |
| O33 | RE2 itself, only if the guarded matcher cannot keep the phones alike. Not recommended | Phase 10 | STACK |
| O34 | What replaces the voice pill. A Live Activity held by the app needs its own design and research | Phase 11 | FEATURES |
| O35 | Each tool for mounting the disk image on the phone, with its licence, size and maintainer count, and Phase 13's own go or no-go | Phase 13 | STACK, PITFALLS |
| O36 | Whether to publish an unsigned IPA (licence section 7.6), or source and a build script only. Not legal advice | Before Phase 14 | The plan, PITFALLS |
| O37 | Whether Apple's test host program may be passed on inside an unsigned package. Not legal advice | Before Phase 14 | PITFALLS |
| O38 | Named testers, added by the owner as Authorized Developers | Phase 14 | The plan, PITFALLS |
| O39 | A notice before the signature runs out (proposed, not in the plan) | Phase 14 | FEATURES |

## Implications for Roadmap

### The base: the owner's fourteen phases

The research finds the order sound. Keep the numbers. The split and the added work below fit inside the numbered phases as plan groups (or as decimal phases); nothing is renumbered and no phase is added or dropped.

| # | Phase | Decided by | Features (FEATURES.md) | Pitfalls to design against | Recommendations |
|---|---|---|---|---|---|
| 1 | Device test | S1 to S17 | `DT-` | 1, 3 to 7, 9 to 13, 15 to 18, 21, 22, 26, 27, 30, 37 | R1 to R12 |
| 2 | Second phone kind | none on the phone | `OS-KIND`, `OS-WORDS`, the nine `OS-` that carry | 22, 23, 35, 36 | R13 to R18 |
| 3 | Runner and bridge | S1, S2, S3, S12, S13 | `RUN-`, TS-ENVELOPE, TS-PING, TS-LAN, TS-QR, TS-BRIDGE | 3 to 9, 25 to 34, 36 | R19 to R28 |
| 4 | Read | S4, S5, S6, S16, S17 | TS-GRAMMAR, TS-REFS, the six read tools, the app list, `STEP-` | 10 to 14, 23, 24, 31 | R29 to R31 |
| 5 | Act | S7, S8, S9 | The pointer, scroll, text and tab tools, TS-VERIFY, TS-STUCK, the lease | 8, 12, 15 to 21, 31 | R32 |
| 6 | Guardrails | S10, S11, S16, S17 | TS-GATES, TS-NOGO, TS-OTP, TS-SELF-DISABLE, TS-KILL, the audit list | 10, 13, 14, 18, 21 to 25, 29 to 31 | R33 |
| 7 | The app | S12 | `APP-`, `TOOL-S01`, restart help | 4, 9, 14, 20, 22, 25, 28, 29, 32 | R34 |
| 8 | Vault | S8, S12 | RD-VAULT, TOOL-A23 to A26 | 13, 15, 16, 23, 26, 28, 31, 34, 38 | R35, R36 |
| 9 | Sessions | S9, S12 | RD-REPLAY, RD-PLAYBACK, TOOL-D26, D27 | 35 (the journal's value), storage | none |
| 10 | Remaining tools | S4, S14 | RD-TRIGGERS, RD-MEMORY, RD-CATALOG | 19, 35 | R37 |
| 11 | Voice | its own device question | `VOICE-` | the microphone in the background | R38 |
| 12 | Safari pages | S5 | built only if S5 says so | 11 | none |
| 13 | Restart with no computer | S15 | `BOOT-` | 5, 27, 37 | R39 |
| 14 | Install, docs, site, release | S12 on a second person's Apple ID | `DIST-` | 5, 20, 23, 26, 32, 33, 34, 36 | R40 |

### Numbered recommendations

Each can be accepted or declined on its own. "Kind" says what it does to the plan.

**Phase 1: device test**

| # | Recommended change | Kind | Reason | Source |
|---|---|---|---|---|
| R1 | Add a row S17: what the runner can read of a permission alert, a notification banner, the share sheet, the keyboard's suggestion bar and Control Centre, and whether an element call presses a button on a system alert by itself | Added question | Reading, the one-time-code refusal and approvals all depend on it, and no row asks | PITFALLS (C34) |
| R2 | Make S7 a stop rule at its own bar of 20 of 20: one tap path must land on a UIKit button, a SwiftUI list row, a web link in Safari and a keyboard key | Changed stop rule | With no working touch there is no product, and the plan's stop rules leave acting out | PITFALLS (C30) |
| R3 | Run S8 three times: within 5 minutes of a restart, at least 40 minutes after, and at the end of S2's eight hours. Four methods, each read back. A secure field is proved by a sign-in to a test account. Record what autocorrection did | Changed question | One report says typing works for 10 to 25 minutes after a restart, so one pass proves nothing | PITFALLS (C28) |
| R4 | S1 records five starts separately: the icon on the shipped-shape build, the icon on an Xcode-installed build, `devicectl`, a link opened from another app, and whether the runner stays alive after its first move to the background | Changed question | A runner that works from Xcode can exit from its icon. If a link starts it, the app can offer a Start button | PITFALLS, FEATURES |
| R5 | Phase 1 chooses and tests the route by which the pairing code reaches the runner in Phases 3 to 6 | Added question | The plan's route is the one expected to fail on iOS 27 (C29). The two candidates are in D7 | PITFALLS, ARCHITECTURE |
| R6 | Extend S11: the thread a notification answer arrives on and whether it arrives while the main thread is inside an XCUITest call; what FSB's own notification looks like in the system's tree; what a stale notification does; seconds from post to answer, taken by the owner in four conditions | Changed question | The runner's isolation design and the 20 s window both rest on these | ARCHITECTURE, PITFALLS |
| R7 | Extend S12 to four parts (automatic signing with both entitlements, a file shared both ways, a key shared both ways, the same after a re-sign and reinstall), try the entitlements by build setting first, repeat with a free Apple ID if O4 says so, and if the answer is no, test that the app reaches the runner on `127.0.0.1` with the runner in the background | Changed question | The answer picks one of two state designs before Phase 3, and it may differ by signer | ARCHITECTURE, PITFALLS, STACK |
| R8 | Make S16's bar countable: the right app within a stated time in 50 of 50 switches, including an app FSB does not know, Home, the app switcher, a system alert and a share sheet. Measure the probe's cost with 50, 200 and 500 known ids | Changed question | "Always known" cannot be checked as written, and the probe runs before every decision | PITFALLS |
| R9 | Extend S2 and S3: use the shipped-shape build; read free space before and after eight hours and after a ten-minute loop; ask whether a test that returns normally frees its recording; call into an app that then crashes; hold both volume buttons and read the standing notification; close and reopen the session ten times | Changed question | These are the recorded ways a runner dies or fills a phone | PITFALLS |
| R10 | Evidence rules: each `MEASUREMENTS.md` row carries phone model, iOS build, runner build id, start method, cable and debugger state, and minutes since restart. A simulator row is labelled as not evidence. `ios/DEVICE-GAP.md` is a table with a status column from its first commit | Added rule | Android's device log cannot be counted, and its spike measured no phone | PITFALLS |
| R11 | Build the spike in Swift 6 mode with the runner's isolation settings, and check the Mac's signing identity before the first signed build | Added scope | The concurrency faults then show in the first week, not in Phase 3 | PITFALLS, STACK |
| R12 | Add four small checks: the signal by which the runner learns the phone is locked (S10); a path of several points and the remaining `press_key` keys (S7); which pairing was used and whether a cable was needed (S15); a search of the device's log from the Mac for a marker typed into a secure field (S8) | Added questions | Each feeds a later phase and costs minutes while the phone is in hand | FEATURES, PITFALLS |

**Phase 2: second phone kind**

| # | Recommended change | Kind | Reason | Source |
|---|---|---|---|---|
| R13 | Start with one definition of phone kinds in `browser-routing.ts`, replace the comparisons, and land that step alone. Add a test that fails on a stray kind literal | Ordering | After that step behaviour is unchanged, so it can be tested by itself | ARCHITECTURE, PITFALLS |
| R14 | Widen the scope: per-kind usage and pairing-end text, the thirteen shared tool strings made kind-neutral, the third pin, and the Android unit tests run at every step | Added scope | C1 and C2 | ARCHITECTURE, FEATURES |
| R15 | Decide where the kind is stored and what a mismatch does (D5), then test four version mixes with processes of both versions and write down the expected result of each | Added scope | Mixed versions are the normal state, and a missed case fails quietly | ARCHITECTURE, PITFALLS |
| R16 | Publish the server change in a server release well before the app is given to anyone; echo the kind in `device:paired`; have setup name the lowest server version that knows iPhones | Added scope | An unused `ios` kind changes nothing for anyone, and makes the "old server" rows rare | ARCHITECTURE |
| R17 | Decide in Phase 2's planning whether approvals need a server change (D8) | Moved decision | It touches the server's contract, and S11's timings are known by then | PITFALLS; ARCHITECTURE would plan it with Phase 6 |
| R18 | Begin the shared vectors beside Phase 2: the index, and the Kotlin half of the first four suites (snapshot, change report, decide, gate), lifted from assertions the Android tests already make | Moved item, from Phase 4 | The translator of each file then has a test on day one, and the projector decisions surface as failing cases | ARCHITECTURE |

**Phase 3: runner and bridge**

| # | Recommended change | Kind | Reason | Source |
|---|---|---|---|---|
| R19 | Split Phase 3 in two. 3a, on the Mac only: the core package and its import check, envelope, pairing payload, frame order, the link, the interop check against the real listener, the CI job. 3b, on the phone: the Xcode project, the never-ending test, the lane, the watchdog, the latches, diagnostics from a cache, the self-test. The plan's exit check belongs to 3b | Split phase | A link that runs only inside the runner can be debugged only on a phone | ARCHITECTURE |
| R20 | Put a stub app and the chosen shared-state plumbing in 3b | Moved item, from Phase 7 | Both products are signed as a pair, and a signing problem found here is cheaper than one found in Phase 7. Whether the stub holds a QR screen follows R5 | ARCHITECTURE |
| R21 | Put the supervisor in the path from the first frame, allowing everything at first, with one function as the only caller of the gesture sink and a source test for it written before the first gesture exists | Moved item, from Phases 5 and 6 | Phase 5's exit check is then true by construction | ARCHITECTURE, PITFALLS, FEATURES |
| R22 | Move forward from Phase 6 into 3b and 5: Pause, Stop, the standing notification, own-app refusal, the lock reply and the lease. Phase 6 keeps approvals, per-app rules, the one-time-code refusal, the injection check and the audit list. The rule that nothing is used outside tests before Phase 6 stays | Moved items | What lets the owner halt a gesture should exist when the first gesture does | ARCHITECTURE |
| R23 | Add to Phase 3: a failure-proof test case, an Objective-C target that catches exceptions around every XCUITest call, and a Mac test that blocks the main actor for 20 seconds and checks that pings continue, the watchdog answers and Stop is handled | Added scope | These are the cheap proofs of the design's central claim | PITFALLS |
| R24 | Add to Phase 3 a small part of Phase 14: build unsigned, sign with the script, install, start from the icon. Team and prefix come from a local settings file; group and bundle ids are read at run time | Moved item, from Phase 14 | S1 needs that build shape anyway, and constant ids fail for every signer but the owner | PITFALLS, STACK |
| R25 | Add to Phase 3: the strings format decision by a one-day trial and a first converter; one lookup function that never uses `Bundle.main` in the runner; the parity rules document and its helpers; both test suites run under a non-English locale | Moved item, from Phase 7 | Phase 6's prompts need text, and text rules are cheaper to fix before 3,000 lines are ported | PITFALLS |
| R26 | Build the always-open session first. Add open-and-close only after S3 passes ten of ten | Ordering | The evidence that a runner survives closing its session is one product's behaviour | PITFALLS (D9) |
| R27 | Lay the core package out as sibling targets with an import check, and plan the fallback of compiling `FSBAutomation` into the runner target | Changed structure | C9 and C13 | STACK, ARCHITECTURE (D3) |
| R28 | The CI job selects Xcode 27.3 by build number, runs the simulator suite on iOS 27.2, checks iOS 26.0 by compiling only, holds no signing identity, and enters `needs`, the skip rule and the pinned regex in one commit | Changed scope | C15 and C38 | STACK, PITFALLS |

**Phases 4 to 14**

| # | Recommended change | Kind | Reason | Source |
|---|---|---|---|---|
| R29 | Put the app list in Phase 4 with the read engine and `list_tabs`, not with the Safeguard screen that later shows it | Moved item, from Phase 7 | Per-app rules, `list_tabs`, `open_tab` and the front-app probe all read it | FEATURES, PITFALLS |
| R30 | Make the projector decisions a condition of starting Phase 4: role and region hints (O13), the `Activity` token (O14), the window-id table | Added precondition | C17 to C19 | ARCHITECTURE, FEATURES |
| R31 | Add to Phase 4: a second snapshot of the system's surfaces with a "covered" mark; a secret mark that outlives a "show password" swap; fixtures captured on an iPhone from a test account; one bundle-id key function | Added scope | The vectors prove the port of the logic and say nothing about the mapper that feeds it | PITFALLS |
| R32 | Add to Phase 5: a check of what is at the point before a tap; queued calls dropped on a timeout; pause on signs that the owner is using the phone; the journal writer turned on; iPhone sentences for every reply code with a check that both phones send the same set of codes | Added scope | S9's cheap change signal must exist before settle can work at all | PITFALLS, ARCHITECTURE, FEATURES |
| R33 | Flag Phase 6 for research and add the stop: if no approval channel passes the checks on the owner's phone, nothing is used outside tests | Research flag, stop rule | The approval channel is new design, not a port | PITFALLS |
| R34 | Add to Phase 7: restart help; onboarding written from the iPhone's setup list, with a practice approval prompt; a list of strings whose Android wording is wrong on an iPhone | Added scope | Any restart undoes the setup, and approval buttons sit behind a long press | FEATURES, PITFALLS |
| R35 | Put Argon2d on Phase 8's critical path, take O29 before the phase is planned, and start the codec earlier as a Mac-only plan | Changed scope | C24 | STACK, FEATURES, ARCHITECTURE |
| R36 | Flag Phase 8 for research: who may open the vault, how a secret is typed, what a re-sign does to the key | Research flag | D15; all three wait on S8 and S12 | ARCHITECTURE, PITFALLS |
| R37 | Phase 10: targeted research on the trigger pattern guard, with a shared vector file of patterns; treat every capability as an approval; name a home for telemetry, usage figures and the debug log, which the plan's roadmap does not place | Research flag, added scope | C25; FEATURES places these stores in phases 7 to 10 | STACK, PITFALLS, FEATURES |
| R38 | Phase 11 opens with its own device question (the microphone and the app-to-runner channel while another app is in front) and uses the cloud speech calls for the first release | Added question | The plan calls a background start contested, and no S row covers it | FEATURES, PITFALLS, STACK |
| R39 | Phase 13 opens with its own device questions and its own go or no-go. Nothing in Phases 3 to 12 depends on it and no text promises it. The mount lives in FSB's own app | Research flag | The one project that does this needs a large library, a VPN app, a pairing file and a mirror of Apple's files | PITFALLS |
| R40 | Add to Phase 14: ids written by the signing script; a scan of the package for any identity; the signing tools tried, named with versions and dates; the expiry notice; the `.dockerignore` entries | Added scope | A second person's install is the real test of Pitfalls 23, 26 and 33 | PITFALLS, FEATURES |
| R41 | Sequence phone-free plans (the codec, the loop translation, the strings and token scripts) between device plans. Do not run them as a parallel track | Ordering | ARCHITECTURE proposes a second track; the owner's settings and Android's history say one device plan at a time (D16) | ARCHITECTURE, PITFALLS |

### What must be true before each phase starts

From ARCHITECTURE.md, "What must be true before each phase starts", adjusted for the recommendations above.

| Before | Must be true |
|---|---|
| 2 | The owner has read `MEASUREMENTS.md` and said go. S1, S2, S8 and S16 passed their stop rules, and S7 if R2 is accepted |
| 3 (Mac half) | A scripted iPhone lists as `ios-<id>` in the server's tests. The sharing design is chosen from S12. The pairing-code route is chosen from S1 |
| 3 (phone half) | The Swift link pairs with the real listener on a Mac |
| 4 | The owner's iPhone lists in `list_browsers` and survives a lock, an app switch and a Wi-Fi change. The Kotlin vector test passes. The projector decisions are made |
| 5 | A read meets the S4 bar on the ten apps. Stop and Pause work with the main thread blocked |
| 6 | Each acting tool passes its device check. The lane's one sink caller is the only route to a touch |
| 7 | An agent finishes a task across two apps with one approval |
| 8 | Typing is exact for password fields by some method. The vault-unlock question is answered. O29 is answered |
| 11 | The lease pin and the full decision order are in place |
| 14 | The signing script produces a working pair of apps on a second person's Apple ID |

### Phase Ordering Rationale

- **Phase 1 gates everything.** Four answers end or pause the project, and S12 picks one of two state designs. No Swift beyond the spike is worth writing first.
- **The server kind comes before the runner.** The listener, the roster and diagnostics accept only `android` today, so a runner has nothing to pair with. The change needs no phone, and released early it makes mixed versions rare.
- **Read before act, and the supervisor before both.** The executor resolves refs against a read, the change report compares two reads, and every rule is keyed on the app that a read names. With the supervisor in the path from the first frame, no later phase rewires.
- **Guardrails before the app.** The app's screens show rules, an audit list and a status that Phase 6 makes real. Until then the pairing code reaches the runner by the route Phase 1 chose.
- **The vault after typing, approvals and the app.** A fill is typed, a card asks, and the Vault tab needs a screen.
- **Restart with no computer and release last.** Phase 13 is a second project with its own go or no-go, and nothing may depend on it. Phase 14 records what the earlier phases built.

### Research Flags

Phases that need `/gsd:plan-phase --research-phase <N>`:

- **Phase 6:** the approval channel is new design. The rule set in Pitfall 21, the timings from S11, and the server change in D8 all have to be settled.
- **Phase 8:** who may open the vault (D15), typed secrets and the pasteboard, key survival across a re-sign, and the Argon2 route (O29).
- **Phase 11:** the microphone when FSB is not in front, how the app and the runner talk then, and what replaces the pill. It needs a device question before design.
- **Phase 12, if S5 calls for it:** a Safari extension the app cannot message; it must poll.
- **Phase 13:** on-phone pairing and the disk image mount. Its own device questions and its own go or no-go.

Targeted research only:

- **Phase 3:** three things to try in the first days, not a research pass: whether a package target that imports XCUIAutomation builds, which form of main-actor conformance compiles in the UI-test target, and how `NWProtocolWebSocket` reports close 1013 and the close reason against the real listener.
- **Phase 10:** the trigger pattern guard and its shared vectors.

Standard patterns, no research phase:

- **Phase 1:** the device test is the research.
- **Phase 2:** file-anchored; ARCHITECTURE.md gives an ordered ten-step change list.
- **Phase 4 and Phase 5:** ports behind two seams, once the projector decisions and S4 to S9 are in.
- **Phase 7:** needs the owner's designs, not research.
- **Phase 9:** a port of the journal and storyboard, with a SwiftUI player and `AVAssetWriter`.
- **Phase 14:** documents and scripts; two questions go to the owner first (O36, O37).

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | MEDIUM | HIGH for the SDK and the repository, each read on the owner's Mac. MEDIUM for how Xcode builds and signs the runner: read in the build system's source, not built. The hosted image's contents rest on one web fetch |
| Features | HIGH for the mapping, MEDIUM for iOS behaviour | The 137 requirements, the 57 tool names, the reply codes and the settings keys were read in code. Every iPhone mechanism is the plan's design or a proposal. Items marked "proposed" are LOW |
| Architecture | HIGH for the server change and the module map, MEDIUM for the runner | Server sites were counted and Kotlin files classed by imports. The runner's structure comes from SDK headers and one project's techniques; none of the Swift was compiled. Everything on a Phase 1 answer is LOW |
| Pitfalls | MEDIUM | Apple's pages and the repository are solid. The facts that decide the project rest on one project's source and a handful of reports. Several platform rules are recalled and marked to re-read |

**Overall confidence:** MEDIUM. The plan is sound as a sequence, and the server and porting work is well understood. Whether the product exists is not known until S1, S2, S8 and S16 are answered on the owner's iPhone.

### Gaps to Address

- **Every device behaviour.** Handled by Phase 1, with the evidence rules in R10. A failed stop rule goes to the owner, not into a later phase.
- **Typing on iOS 27.** No Apple statement and no fix; two reports disagree. Re-run S8 on each new Xcode and iOS release and keep the row dated.
- **Whether Xcode will sign a UI-test runner with an App Group and a Keychain group.** No source either way. S12.
- **Whether an icon-started runner can close and reopen its automation session.** One product's behaviour. S3.
- **Battery and heat.** No source. S14 gives the first numbers; trigger polling is the cost to watch.
- **Whether XCTest logs typed text where a paired Mac can read it.** No source. The marker test in R12.
- **What the keyboard does to typed text** (autocorrection, capitalization) when keys arrive as hardware events. Not established by any source. S8.
- **Lockdown Mode.** Nothing found on whether a runner works under it or how an app can tell. O21.
- **The on-phone "Pair with app" row.** No Apple page found; reports conflict. S15, then Phase 13.
- **How `NWProtocolWebSocket` reports close 1013, and whether Network.framework adds its own `Origin`.** Phase 3 interop check.
- **Rules recalled and not re-read on 2026-12-28:** XCTest's built-in handling of interruptions; the `0xdead10cc` termination; the limit on declared URL schemes; bundle lookup rules; one VPN at a time; the backup flag lost on a file replace; `devicectl` copying a container; the regex class and rounding differences between Kotlin and Swift. Each is one page or one test away from certain; re-read it in the phase that relies on it.
- **Counts that differ between research files** (D4). Recount in Phase 2 planning.
- **Android moves daily.** Each ported file records the Kotlin file and commit it came from, and a check lists the Kotlin files changed since.

## Sources

### Primary (HIGH confidence)

- This repository, read on 2026-12-28: `ios/.planning/PROJECT.md`, `ios/.planning/sources/architecture.md`, `ios/AGENTS.md`; `mcp/src` (`types.ts`, `browser-routing.ts`, `bridge.ts`, `lan-listener.ts`, `bridge-auth.ts`, `agent-bridge.ts`, `browser-wake.ts`, `index.ts`, `tools/`, `phone/`); the server's tests and the root tests that pin it; `.github/workflows/`, `.dockerignore`.
- The Android app: every file under its main source tree sized and classed by imports; the projector, ref table, verifier, settle, executor, supervisor, gate, lease, visual session, bridge client, vault and voice files read for facts; its tests, fixtures, `strings.xml` in 14 languages, and its planning documents for process lessons only.
- Xcode 27.3 on the owner's Mac: the iPhoneOS 27.3 SDK's interfaces and headers (Network, Security, CryptoKit, CommonCrypto, zlib, Speech, Vision, VisionKit, AVFoundation, Photos, UserNotifications, LocalAuthentication, XCUIAutomation), the build specifications, the project templates, and the runner template's `Info.plist` and entitlements.
- kotpass 0.13.0, bytecode read with `javap`.
- Apple, read on 2026-12-28: Xcode 27 to 27.3 release notes; technote TN3179 on local network privacy; the notification action and interruption-level references; `UIPasteboard`'s local-only option; `XCUIApplication.launch()`; `CFBundleIdentifier`.

### Secondary (MEDIUM confidence)

- iCTRL v1.98.26 (Apache-2.0): README, release notes, source comments, issues and pull requests. One project's statements about itself. Read for techniques; nothing was built, run or copied.
- Appium and WebDriverAgent: the "Run Preinstalled WebDriverAgentRunner" guide (dated 2026-10-28) and issues 23140, 23139 and 22636.
- The Swift forum thread on `XCTestCase` and default main-actor isolation, with the two compiler issues it cites.
- `swift-build` and SwiftPM sources for how the runner is copied and signed, and the hosted runner image's contents. Each was one fetch, summarised by a model.
- Apple forum thread 849249 on typing: one report with one confirmation, no reply from Apple.

### Tertiary (LOW confidence)

- Single reports: the banner missing on a foldable iPhone; a session closed after 60 s idle; the on-phone pairing row working on one iOS build and failing on another.
- Platform rules recalled from training and not re-read, listed under Gaps.
- Inferences nobody has reported, marked in PITFALLS.md: the stale approval prompt, a touch in flight landing on a prompt, a hand on the Mac, the loopback attacks.

### Not found

- An Apple statement on the typing fault; an Apple page for on-phone pairing; battery or heat figures; whether XCTest logs typed text; whether Xcode signs a UI-test runner with group entitlements.

---
*Research completed: 2026-12-28*
*Ready for roadmap: yes. Phase 1 on the owner's iPhone gates every later phase, and nothing is committed by this step.*
