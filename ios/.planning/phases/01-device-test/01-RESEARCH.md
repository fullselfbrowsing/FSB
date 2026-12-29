# Phase 1: Device test - Research

**Researched:** 2026-12-28
**Domain:** A throwaway XCUITest runner, a fixture app and a Node harness that answer seventeen device questions (S1 to S17)
**Confidence:** HIGH for the Mac half (built and run on this Mac). LOW for anything that only a phone can answer, which is listed in the Assumptions Log.

<user_constraints>
## User Constraints (from CONTEXT.md)

Copied from `01-CONTEXT.md`. The only change is that its `###` headings are one level deeper here.

### Locked Decisions

Every decision below was taken in auto mode from the approved plan, the requirements and the research of 2026-12-28. Each can be rejected by the owner. The ones the owner must confirm are listed again under "For the owner" at the end of this section.

#### What the spike is made of
- **D-01:** Everything lives in `ios/spike/`: one Xcode project with two targets, plus a Node harness. Target one is a fixture app ("FSB Spike") that the spike drives when it needs a known screen. Target two is a UI-test bundle ("FSB Spike Runner") that holds one test which never returns.
- **D-02:** The Xcode project file is written by hand and checked in. No project generator and no outside library is added: both need the owner's approval, and the spike does not need them.
- **D-03:** Swift 6 language mode with the isolation settings the product's runner will use (R11): the test is `@MainActor` and async, the socket client is an actor, and only `Sendable` values cross. Concurrency faults should show here and not in Phase 3.
- **D-04:** Deployment target iOS 26.0 for both targets, as the product will have.
- **D-05:** The fixture app carries the known targets the rows need, so that results can be compared exactly without any outside account or app: a UIKit button, a SwiftUI list of at least 500 recycled rows (S6), a draggable item, the four field kinds of S8 (plain, multi-line, secure, and an input inside a web view), a page with a link, and a screen that shows what each field received. The secure field's content is checked by the fixture app itself (it shows the length and a checksum of what arrived), so no sign-in to a third-party account is needed for S8. This replaces R3's "sign-in to a test account" with a stricter check.
- **D-06:** The fixture app is ugly on purpose. It follows no design tokens and is not a design surface.

#### How the spike is driven and how answers come back
- **D-07:** The runner dials out to a small harness on the Mac and never listens on the network, the same direction the product will use. The harness sends a command, the runner answers with JSON, and the harness appends each answer to a results file as one JSON line with the evidence fields of D-12.
- **D-08:** The socket is the type the product will ship: `NWConnection` with `NWProtocolWebSocket`, TLS, and a check of the leaf certificate's SHA-256, against a throwaway self-signed certificate the harness makes. A plain socket is used only to isolate a failure. This makes S13 a measurement of the real thing.
- **D-09:** The runner also writes every answer to a file in its own container, so that the long rows (S2's eight hours, S14) survive a lost socket. The harness can fetch that file with `devicectl`.
- **D-10:** The harness is plain Node with no new dependency, written for Node 20. If a WebSocket server cannot be had without a new dependency, the planner may borrow the `ws` package that `mcp/` already installs, by path, and must say so in the plan. It adds nothing to a `package.json`.
- **D-11:** `MEASUREMENTS.md` is rendered from the results file by a script, and hand-written notes sit in a separate column. A row that no result backs reads "Not checked". The table is never edited to look complete.

#### What counts as evidence
- **D-12:** Each row carries the phone model, the iOS build, the runner's build id, the start method, the cable state, the debugger state, and the minutes since the phone's last restart (R10).
- **D-13:** A row counts only for the build in the shape it will ship: built once, installed, and started from its Home Screen icon with no cable and no debugger. A row taken another way is kept and labelled with how it was taken.
- **D-14:** A simulator row is labelled "simulator, not evidence" and never satisfies a requirement. The simulator run exists to find bugs in the spike before the owner's time is spent.
- **D-15:** `ios/DEVICE-GAP.md` is created in this phase as a table with an ID column and a status column, so open checks can be counted (R10).

#### Public and private calls
- **D-16:** Every row that can be answered by a public XCUITest call is answered that way first. A private call is added only where the row asks for it (S4's private read, S7's fast touch and path of several points, S16's front app and launch) or where the public call fails.
- **D-17:** Each private call sits behind a probe that checks the class and selector exist at run time and names what is missing. The spike starts and reports with every private call absent.
- **D-18:** Private calls are written from Apple's own headers and from what the runtime reports on the simulator. No source is copied from iCTRL or any other project: their code is read for techniques only, until the owner approves a copy (O10).

#### The rows, as the research sharpened them
- **D-19:** S1 records five starts separately: the icon on the shipped-shape build, the icon on a build installed by Xcode, `devicectl` over Wi-Fi, a link opened from the fixture app, and whether the runner is still alive after its first move to the background (R4).
- **D-20:** S2 and S3 read free space before and after the eight hours and after the ten-minute loop, call into an app that is then closed, close and reopen the automation session ten times, and record what holding both volume buttons does (R9). XCTest's own screen recording is turned off at start, and storage growth is the proof.
- **D-21:** S7's bar for the stop rule: one tap path lands 20 of 20 on a UIKit button, a SwiftUI list row, a web link in Safari and a keyboard key (R2). S7 also tries a path of several points and the remaining `press_key` keys (R12).
- **D-22:** S8 runs four scripts (ASCII, accented, Korean, emoji) of 40 characters into the four field kinds, by each method (the XCTest text call, key taps, paste, and any private route), and reads each back. It is run within ten minutes of a restart and again more than thirty minutes after one, as DT-S08 requires, and a third time at the end of S2's eight hours as a note (R3). What autocorrection did is recorded. A marker typed into the secure field is searched for in the device's log from the Mac (R12).
- **D-23:** S11 records whether the runner may post a notification with Allow and Decline, the thread the answer arrives on, whether it arrives while an XCUITest call is running, what a stale notification does, and how FSB's own notification appears in the tree. The seconds from post to answer are taken by the owner as a person, in four conditions: phone in hand and unlocked, another app in front, phone locked, and phone face down on a desk (R6, O5).
- **D-24:** S12 has four parts: automatic signing with an App Group and a Keychain group, a file shared both ways, a key shared both ways, and the same after a re-sign and reinstall. The entitlements are tried by build setting first and by an edit after the build second (R7, D1). If sharing fails, the spike tests whether the fixture app reaches the runner on `127.0.0.1` with the runner in the background.
- **D-25:** S16 is a count: the right front app within a stated time in 50 of 50 switches, including an app the spike does not know, Home, the app switcher, a system alert and a share sheet. The cost of probing is measured with 50, 200 and 500 known ids (R8).
- **D-26:** S17 is its own row: what the runner can read and touch of a permission alert, a notification banner, the share sheet, Control Center, Notification Center and the keyboard, and whether an element call presses a system alert's button by itself (R1).
- **D-27:** S10 also records the signal by which the runner learns the phone is locked, and S15 records which pairing was used and whether a cable was needed (R12).

#### The pairing-code route
- **D-28:** Phase 1 picks, and tries on the phone, how a code scanned in the app will reach the runner in Phases 3 to 6 (R5, D7). The candidates, in order of preference: shared state (if S12 passes), a link that carries only a one-time token, loopback. The choice is recorded as a row under S1. In the spike the Mac's address and the certificate hash reach the runner at build time; that is a stand-in and is labelled as one.

#### How the phone half is run
- **D-29:** The rows are grouped so the owner's time is used once where it can be:
  - **Attended, first sitting.** Starts with a restart of the phone so that S8's first run falls inside ten minutes. Install, S1, S3, S7, S8 (early), S10, S11's timings, S12, S13's alert, S16, S17, S4 to S6 and S9.
  - **Unattended.** S2's eight hours with S13's socket hold and S14's idle battery. The owner leaves the phone on Wi-Fi, off the cable.
  - **Attended, second sitting.** S8's late runs, S14's ten-minute loop, S15's restart steps.
- **D-30:** Only one device plan is in flight at a time, and nothing else runs on the phone during it.
- **D-31:** S4's ten apps: the seven Apple ones are fixed (Settings, Messages, Mail, Maps, App Store, Photos, a Safari page). The SwiftUI app, the cross-platform app and the game are named by the owner from what is already on the phone. The spike installs no third-party app and signs in to nothing.

#### Where the Mac half ends
- **D-32:** The Mac half is done when: the spike builds for the simulator and for a device with signing off; the whole command set has run on the iOS 27.3 simulator with every row labelled as not evidence; the harness, the renderer and the import check have tests that pass under Node 20 rules; `MEASUREMENTS.md` exists with seventeen "Not checked" rows; `ios/DEVICE-GAP.md` exists; and `ios/spike/RUNBOOK.md` tells the owner, step by step, what the phone half needs and what each sitting does.
- **D-33:** The import check is `ios/spike/check.mjs`, modelled on `android/spike/check.mjs`: it fails if any file under `ios/` outside `spike/` names the spike. It is proved by planting an import. It is not added to the root `npm test` chain in this phase; Phase 3's CI job runs it.
- **D-34:** Nothing is signed, installed or started on the owner's iPhone in the Mac half. No App ID is registered on the owner's team in the Mac half.

#### The go or no-go
- **D-35:** The stop rules are DT-GO's, unchanged: S1 (the icon start), S2 (survival), S7 (acting), S8 (typing by every method), S16 (knowing the front app). Any other failure changes a later phase and is written against that phase.
- **D-36:** A failed S11 is not a stop in Phase 1: approvals move into the app, as the approved plan says. The research proposes a stop if no approval channel works at all; that is left to the owner (O2).
- **D-37:** On a no-go, the Mac-attached route is written up as a smaller product and brought to the owner. Nothing else starts.
- **D-38:** Auto-advance does not carry past this phase. Phase 2 starts only on the owner's written go.

#### For the owner
These are the decisions above that only the owner can make. None blocks the Mac half.

- **O1:** The iPhone: its model and iOS version, Developer Mode on, paired with this Mac once, and the owner present for the passcode, notification and Local Network prompts.
- **O2:** Accept or change S7's bar (D-21), and say whether "no approval channel works" is a stop (D-36).
- **O3:** An Apple ID on the paid team signed in to Xcode on this Mac. `security find-identity -v -p codesigning` listed 0 valid identities on 2026-12-28.
- **O4:** Whether a free Apple ID is a supported signer. If yes, S12 is repeated with one; if not said, that part reads "Not checked".
- **O5:** The owner takes S11's four timings.
- **O6:** Go or no-go.
- **O9:** The working bundle ids. Proposed for the spike only: `com.fullselfbrowsing.phone.spike` and `com.fullselfbrowsing.phone.spike.runner`. Automatic signing registers them on the owner's team, so they are not registered until the owner agrees.
- The three third-party apps for S4 (D-31).

### Claude's Discretion

- The layout of the Xcode project and of the Swift files, the command names, and the JSON shape of a result, as long as D-07 to D-13 hold.
- The language of the fixture app's screens (SwiftUI with one UIKit screen is enough).
- How private selectors are discovered and probed, as long as D-16 to D-18 hold.
- The column layout of `MEASUREMENTS.md`, as long as D-11 to D-14 hold and no gap reads as a success.
- Whether the harness's WebSocket server is hand-written or borrows `ws` by path (D-10).
- The order of commands inside a sitting.

### Deferred Ideas (OUT OF SCOPE)

- Pinning against the real `fsb-mcp-server` listener and the real pairing frames: Phase 3's interop check.
- The projector, refs and the snapshot grammar in Swift: Phase 4. The spike only measures raw reads and a size estimate.
- A mount of the developer disk image from the phone, and on-phone pairing as a feature: Phase 13. S15 only records what exists.
- Wiring an iOS job into CI: Phase 3.
- Whether the pause-on-owner-use idea (R32) is wanted: Phase 5's discussion.

</user_constraints>

<phase_requirements>
## Phase Requirements

"Mac half" means what can be planned and checked with no phone. "Phone half" means what only the owner's iPhone can answer. No simulator result satisfies any row (D-14).

| ID | Description (short form of REQUIREMENTS.md) | Research support |
|----|----------------------------------------------|------------------|
| RD-SPIKE | Throwaway runner in `spike/` produces `MEASUREMENTS.md`, one row per question; nothing imports from `spike/`; a check fails if something does | Q1 (project file proven), Q5 (harness with no dependency proven), "Recommended Project Structure", Validation Architecture checks M1 to M9. Model: `android/spike/check.mjs` and `android/spike/test/*.test.mjs` |
| DT-S01 | Icon start with no cable; start from the Mac over Wi-Fi | Q2 (bare start: what the runner needs, synthesized configuration), Q8 (`devicectl device process launch`), Pitfall 8 (no URL scheme on the runner host) |
| DT-S02 | Stays alive through cable removal, switches, lock, Low Power Mode, eight hours; storage growth | Q2 (long runs on the simulator), Q4 (screen recording off), Q9 (free space, container size, uptime), Pitfall 6 |
| DT-S03 | Banner, phone usable under it, close and reopen the automation session, both volume buttons | Q4 (no "disable automation mode" selector exists; session selectors; invalidation handler), Assumption A6 |
| DT-S04 | Read time (median, p90) and projected size on ten apps, public and private | Q3 (`snapshot()`, `dictionaryRepresentation`), Q4 (`snapshotWithParameters:error:` and its four keys, run on the simulator), Pitfall 10 |
| DT-S05 | Web content in the tree for Safari and web views | Q3 (public read is the whole method). Phone only: the simulator answer is not evidence |
| DT-S06 | Content-keyed ref stable after scroll-and-return in a recycled list | Q3 (snapshot attributes available for a key), Pitfall 10 (a SwiftUI `List` shows about 90 nodes for 600 rows) |
| DT-S07 | 20 of 20 for tap by element, by point, long press, swipe, drag, Home, app switcher, link; a path of several points; other keys | Q3 (public gestures and buttons), Q4 (`XCPointerEventPath`, `XCSynthesizedEventRecord`, device events; a private tap ran on the simulator) |
| DT-S08 | Four field kinds by four scripts by each typing method, early and late after a restart | Q3 (`typeText`, secure field reads back as bullets), Q4 (`typeText:atOffset:typingSpeed:shouldRedact:`), Q9 (minutes since restart), Q8 (`log collect --device-udid` for the marker search) |
| DT-S09 | Cost of a screenshot against a full read | Q3 (`XCUIScreen.main.screenshot()`), Q4 (encoded screenshot selectors), simulator numbers in Q4 |
| DT-S10 | What can be read when locked, wake, how the runner knows the phone is locked | Q4 (`pressLockButton`, user-presence selectors), Q8 (`devicectl device info lockState` as the Mac-side cross-check). Phone only |
| DT-S11 | Notification with Allow and Decline from the runner, thread, during an XCUITest call, own notification in the tree | Q6 (ran end to end on the simulator) |
| DT-S12 | App Group and Keychain group on the runner, paid team and free Apple ID, loopback if not | Q7 (where the runner host's entitlements come from; the simulator cannot answer at all) |
| DT-S13 | Local Network alert; socket holds for hours with a ping every 25 s | Q5 (socket, pin, pings, close codes proven against a plain Node server) |
| DT-S14 | Battery per hour idle and under a ten-minute loop; heat | Q9 (`UIDevice` battery reads -1 on the simulator; `thermalState`) |
| DT-S15 | Steps and time to bring the runner back after a restart; remount with no cable; "Pair with app"; link start | Q8 (`devicectl` verbs incl. `reboot`, `list preferredDDI`, `device info ddiServices`), Pitfall 8 |
| DT-S16 | Bundle id of the front app; open by bundle id; any list of apps | Q4 (`activeForegroundApplications` gives `XCUIApplication` objects with a bundle id; launch selectors; no listing selector found) |
| DT-S17 | Which system surfaces can be read and touched | Q3 (springboard as an `XCUIApplication`, interruption monitors), Q6 (permission alert and banner were read and pressed on the simulator) |
| DT-GO | Written go or no-go by the stop rules | Q10 (what the findings contradict), Open Questions. The decision is the owner's (D-35 to D-38) |
</phase_requirements>

## Summary

The Mac half was built and run today, as a throwaway, on this Mac (Xcode 27.3 build 27C47, Swift 6.4.4, iOS 27.3 simulator runtime 24C64, iPhone 17 simulator). A project file written by hand (`objectVersion = 77`, two `PBXFileSystemSynchronizedRootGroup` folders, one configuration, one hand-written shared scheme, about 280 lines) builds an app target and a UI-test bundle target in Swift 6 mode at deployment target 26.0, for the simulator and for a device with signing off. A test of the form `@MainActor func testRun() async throws` drove a fixture app with public calls, reached every private class and selector the rows name, connected to a WSS server written in plain Node with a pinned self-signed certificate, posted a two-action notification and received the answer, and ran for three minutes started by `simctl launch` with no Xcode attached. Everything in that sentence is a simulator result and is not device evidence.

Six findings change the plan. (1) `mcp/node_modules` does not exist on this checkout, so D-10's fallback (`ws` by path) is not available; a WebSocket server in about 110 lines of `node:tls` plus a certificate made with `node:crypto` works and needs neither `ws` nor `openssl`. (2) While the test is inside any XCUITest call, no main-actor job runs at all; a plain `Task {}` created in the test does not even start until the call returns. Everything that must stay live belongs to an actor on its own queue. (3) An Objective-C exception raised under the async test kills the runner with a misleading Swift message and no exception trace, so the private calls need a ten-line Objective-C try/catch shim. (4) The runner host app is Apple's template: its `Info.plist` is copied after the target's own build phases, keeps `MinimumOSVersion` 17.0, has no URL scheme, and cannot be changed by a build setting or a build phase. (5) On the simulator the runner process has no entitlements in effect: the App Group container is `nil` and every Keychain call returns -34018, so S12 cannot be rehearsed there and the spike must not depend on the Keychain there. (6) Under `xcodebuild` XCTest records the screen by default; setting the user default `DisableDiagnosticScreenRecordings` before the test starts turned it off on the simulator, and a bare start synthesizes a configuration that asks for screen recording with attachments kept always.

The phone half cannot be rehearsed past this point. Signing with a team, the developer disk image, the Local Network alert, lock state, battery, the volume buttons, the icon start and App Group sharing are all unverified, and are listed as assumptions A1 to A17.

**Primary recommendation:** Copy the proven throwaway shape (hand-written project with synchronized folders, `@MainActor` async test that only executes commands, an actor on its own serial queue for the socket, one Objective-C try/catch file, a plain-Node WSS harness with its own certificate), keep every private call behind an exists-and-does-not-throw probe, and write `RUNBOOK.md` from the exact commands in Q8.

### How findings are labelled

Every finding carries one of four evidence labels, as the task requires, and one provenance tag.

| Evidence label | Meaning | Provenance tag used |
|----------------|---------|---------------------|
| confirmed on the simulator | Built and run today on the iPhone 17 simulator, iOS 27.3 (24C64). Never device evidence | `[VERIFIED: simulator]` |
| read in the SDK on this Mac | Read from headers, binaries (`otool -ov`, `nm -U`, `strings`), build logs, `xcodebuild -showBuildSettings`, a device build with signing off, or a tool's own help on this Mac | `[VERIFIED: SDK]` |
| from the project research | Taken from the files under `ios/.planning/research/` or `ios/.planning/sources/`, cited by path | `[CITED: path]` |
| from the web | No web request was made in this session. Web facts appear only through the project research | n/a |

A claim that rests on training knowledge alone is tagged `[ASSUMED]` and listed in the Assumptions Log. All times were measured on a Mac shared with other sessions (load average between 4 and 73), so they are upper bounds and not benchmarks.

## Architectural Responsibility Map

This phase has no web tiers. The tiers are the three programs of the spike, the Mac's tools, and the owner.

| Capability | Primary tier | Secondary tier | Rationale |
|------------|--------------|----------------|-----------|
| Reading the screen, acting, typing, buttons, front app, screenshots | Runner (UI-test bundle hosted in Apple's runner app, on the phone) | - | Only a UI-test process may call XCUITest and the private automation classes |
| Staying reachable (socket, pings, stop command, answers to notifications) | Runner, on an actor with its own serial queue | - | The main actor is blocked during every XCUITest call (Q2) |
| Known targets and exact readback (button, lists, four field kinds, link page, length and checksum of the secure field) | Fixture app | Runner (reads the readback screen) | D-05: results must be comparable with no outside account |
| Commands, results file, evidence fields supplied by the Mac (cable state, start method as launched, wall-clock time) | Harness (plain Node on the Mac) | Runner (also writes each answer to a file in its container, D-09) | D-07: the runner dials out and never listens |
| Evidence fields only the phone knows (model, iOS build, runner build id, debugger state, minutes since restart, start method as seen from inside) | Runner | Harness (copies them into each JSON line) | Q9: all are readable inside the runner |
| Rendering `MEASUREMENTS.md`, "Not checked" rows | Harness script (`render.mjs`) | - | D-11: never edited by hand |
| Building, installing, starting, fetching the container file, restarting the phone | Mac tools (`xcodebuild`, `devicectl`; `simctl` for the rehearsal) | Owner (signing in to Xcode, trusting the developer, Developer Mode) | Q8 |
| Timings a person takes, prompts a person must answer, heat, what the banner looks like | Owner | - | Q9, D-23, O1, O5 |
| The import ban | `ios/spike/check.mjs` | Its `node:test` file | D-33 |

## Standard Stack

No package is added in this phase. Everything is in Xcode or in Node's standard library.

### Core
| Piece | Version on this Mac | Purpose | Why |
|-------|---------------------|---------|-----|
| Xcode | 27.3 (27C47) `[VERIFIED: SDK]` | Build, simulator, `devicectl`, `simctl` | The only supported toolchain for a UI-test bundle |
| Swift, language mode 6 | compiler 6.4.4, `SWIFT_VERSION = 6.0` `[VERIFIED: simulator]` | Runner and fixture app | D-03 |
| XCTest and XCUIAutomation | XCUIAutomation `CFBundleVersion` 25517, `MinimumOSVersion` 17.0 `[VERIFIED: SDK]` | Reads, gestures, typing, buttons, interruption monitors | D-16: public first |
| Network.framework (`NWConnection`, `NWProtocolWebSocket`, `NWProtocolTLS`) | iOS 27.3 SDK `[VERIFIED: simulator]` | The socket of D-08 | The type the product will ship |
| CryptoKit (`SHA256`), Security (`SecTrustCopyCertificateChain`, `SecCertificateCopyData`) | iOS 27.3 SDK `[VERIFIED: simulator]` | The pin check | No hand-written hashing |
| UserNotifications | iOS 27.3 SDK `[VERIFIED: simulator]` | S11 | |
| Node | 24.14.1 locally; CI runs Node 20 `[VERIFIED: SDK]` (root `AGENTS.md`) | Harness, renderer, check, tests | D-10 |
| `node:tls`, `node:crypto`, `node:fs`, `node:test`, `node:assert/strict` | built in | WSS server, certificate, results, tests | No dependency |
| `devicectl` | 699.4 `[VERIFIED: SDK]` | Install, launch, copy from the container, device details, lock state, restart | Q8 |
| `/usr/bin/log collect --device-udid` | macOS 27.2.1 `[VERIFIED: SDK]` | The secure-field marker search of D-22 | `devicectl` has no log verb |

### Supporting
| Piece | Purpose | When |
|-------|---------|------|
| One Objective-C file (`SpikeTry.h`, `SpikeTry.m`) and a bridging header | `@try/@catch` around private calls | Always: see Pitfall 2 |
| `xcrun simctl` (`boot`, `bootstatus`, `install`, `launch`, `get_app_container`, `openurl`, `push`, `privacy`, `terminate`, `uninstall`, `shutdown`) | The simulator rehearsal | Mac half only |
| `/usr/libexec/PlistBuddy`, `plutil`, `codesign -d --entitlements -` | Reading built products in checks; the post-build edit of Pitfall 8 | Checks and the runbook |

### Alternatives Considered
| Instead of | Could use | Tradeoff |
|------------|-----------|----------|
| Hand-written WSS server on `node:tls` | `ws` 8.23.0 borrowed from `mcp/node_modules` (D-10's fallback) | Not available: `mcp/node_modules` does not exist on this checkout and installing is not allowed. It would also tie the spike to an `npm ci` in `mcp/` `[VERIFIED: SDK]` |
| Certificate made in JS with `node:crypto` | `openssl req -x509` (`/opt/homebrew/bin/openssl` 4.0.3 is present) | A tool the owner's other machines and CI may lack. `android/scripts/check-lan-interop.mjs` does not use `openssl` either: it calls `mcp/src/phone/self-signed.ts` `[VERIFIED: SDK]` |
| Importing `mcp/src/phone/self-signed.ts` | - | Needs `tsx`, which is not installed here. Carry a plain-JS copy of the same DER steps (about 25 lines) |
| `PBXFileSystemSynchronizedRootGroup` | Classic `PBXFileReference` + `PBXBuildFile` entries (as `safari/FSB/FSB.xcodeproj` does) | Every new file would need four hand-written lines and two new ids. Synchronized folders need none `[VERIFIED: simulator]` |
| A project generator | - | Forbidden by D-02 |

**Installation:** none. Do not run `npm install`, `npm ci`, `brew` or `gem` for this phase.

## Package Legitimacy Audit

No external package is installed or recommended in this phase, so slopcheck was not run and there is nothing to gate.

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| (none) | - | - | - | - | - | - |

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

`ws` is named only as the fallback that is not taken. If a later plan does take it, it is already pinned at 8.23.0 in `mcp/package.json`; it would still need `npm ci` in `mcp/`, which this phase does not do.

## Architecture Patterns

### System Architecture Diagram

```
 Mac                                                        iPhone (or, for the rehearsal, the simulator)
 ---                                                        --------------------------------------------
 harness/run.mjs
   | makes a self-signed P-256 certificate (node:crypto)
   | prints its SHA-256  ------------------------------->  reaches the runner at build time (D-28 stand-in)
   | listens: node:tls + RFC 6455 (hand-written)
   |                                                        Runner process = Apple's host app + PlugIns/<bundle>.xctest
   |                                                          |
   |   <== WSS, runner dials out, leaf SHA-256 pinned ====    |  actor Wire (own serial queue; never the main actor)
   |                                                          |     - connect, pin check, pings, receive loop
   |  command (JSON text frame)  ======================>      |     - queue of commands  -->  main actor
   |                                                          |
   |                                                          |  @MainActor testRun() async: the only caller of XCUITest
   |                                                          |     loop: take a command -> probe -> public call
   |                                                          |            (or private call inside the ObjC shim)
   |                                                          |            -> answer (Sendable struct)
   |                                                          |     acts on: fixture app, SpringBoard, other apps
   |                                                          |
   |  <====================== answer (JSON text frame)        |  every answer also appended to
   |                                                          |  Documents/results.jsonl in the runner's container (D-09)
   v
 results/results.jsonl  (one line per answer + D-12 fields)
   |                         ^
   |                         |  devicectl device copy from --domain-type appDataContainer   (lost-socket rows)
   v
 render.mjs  -->  MEASUREMENTS.md  (rows with no result read "Not checked")

 Owner: prompts (passcode, Local Network, notifications), S11's four timings, heat, what the banner looks like
        -> typed into a notes file that render.mjs shows in its own column (D-11)
```

### Recommended Project Structure

```
ios/spike/
├── FSBSpike.xcodeproj/
│   ├── project.pbxproj                 # hand-written, objectVersion 77, two synchronized folders
│   └── xcshareddata/xcschemes/
│       └── FSBSpikeRunner.xcscheme     # hand-written; Xcode creates none for a UI-test target
├── App/                                # fixture app sources (synchronized folder)
├── Runner/                             # UI-test bundle sources (synchronized folder)
│   ├── RunTest.swift                   # the one test that never returns
│   ├── Wire.swift                      # actor on its own serial queue
│   ├── Probes.swift                    # class and selector probes, private calls
│   ├── SpikeTry.h / SpikeTry.m         # @try/@catch
│   └── Runner-Bridging-Header.h
├── harness/                            # plain Node, no dependency
│   ├── cert.mjs                        # self-signed certificate (node:crypto)
│   ├── wss.mjs                         # node:tls + RFC 6455
│   ├── run.mjs                         # command script, results.jsonl
│   └── render.mjs                      # results.jsonl -> MEASUREMENTS.md
├── test/*.test.mjs                     # node:test
├── check.mjs                           # the import ban (D-33)
├── MEASUREMENTS.md
└── RUNBOOK.md
ios/DEVICE-GAP.md                       # D-15
```

Use product names without spaces (`FSBSpike`, `FSBSpikeRunner`). The host app is named `<product name>-Runner.app` and that name is what iOS shows: the notification prompt on the simulator read "SpikeRunner-Runner Would Like to Send You Notifications" `[VERIFIED: simulator]`. A space in the name would put a space in the `.xctestrun` file name and in every path the runbook quotes.

### Pattern 1: A hand-written project with synchronized folders
**What:** `objectVersion = 77` and one `PBXFileSystemSynchronizedRootGroup` per target. Each target lists its folder in `fileSystemSynchronizedGroups`. No file reference and no build file is written for any source. `[VERIFIED: simulator]`
**What was seen:** Swift files, an Objective-C `.m` and its header were compiled from the folder with no project edit. A `.entitlements` file in the folder was not copied into the bundle. `xcodebuild -list` shows a scheme for the app target only, so the UI-test scheme must be written by hand and shared.
**Smaller still:** the Frameworks and Resources phases can be left out (248 lines, builds). Keep all three phases anyway, because the owner will open the project in Xcode to sign in, and that is the shape Xcode writes. `[VERIFIED: simulator]`

### Pattern 2: The test only executes; everything that must stay live is off the main actor
**What:** `@MainActor func testRun() async throws` is a loop: take the next command, make the XCUITest calls, return the answer. The socket, the pings, the watchdog and the file log live on an actor with its own serial queue.
**Why:** measured on the simulator, during `waitForExistence`, `snapshot()`, `tap()` and `screenshot()` a main-actor `Task` made zero progress, a `Timer` on the main run loop kept firing, and an off-main actor kept its 20 ms rhythm (largest gap 26 ms). `[VERIFIED: simulator]`

### Pattern 3: A private call is a probe, a shim and a fallback
**What:** (1) `NSClassFromString` and `class_getInstanceMethod` or `class_getClassMethod`, naming what is missing (D-17). (2) The call itself inside `SpikeTry.catching { }`. (3) The public call as the answer when either step fails, with the failure named in the result.
**Why:** existence does not prove the call is safe. Key-value coding on the wrong class raised an exception that ended the runner (Pitfall 2). `[VERIFIED: simulator]`

### Pattern 4: The runner states how it was started
**What:** each result carries what the runner can see of its own start: `XCTestConfiguration.activeTestConfiguration.sessionIdentifier` (a UUID under `xcodebuild`, `nil` in a bare start), `reportResultsToIDE` (1 under `xcodebuild`, 0 bare), the `XCTestSessionIdentifier` environment variable (present only under `xcodebuild`), and the `P_TRACED` flag. `[VERIFIED: simulator]`
**Why:** D-12 and D-13 need the start method on every row, and a row typed by hand can be wrong. The harness adds what only the Mac knows (which command it ran, cable state as the owner reports it).

### Anti-Patterns to Avoid
- **`Task { }` inside the test for anything that must run now.** It inherits the main actor and does not start until the current XCUITest call returns. A run hung on this until it was stopped after about five minutes: the permission prompt was requested only after the wait for it had expired. Use `Task.detached` or an actor. `[VERIFIED: simulator]`
- **`DispatchQueue.main` or `@MainActor` for socket callbacks, timers or delegates that must answer in time.**
- **Calling a private selector straight from Swift.** Use the shim.
- **Key-value coding on a private object without `responds(to:)` first.**
- **Trusting `UserDefaults(suiteName:)` read back in the same process as proof of sharing.** It read back its own write with no entitlement at all. `[VERIFIED: simulator]`
- **Treating a simulator "pass" for S12, S13's alert, S10, S14 or the volume buttons as meaningful.** The simulator cannot run them (Pitfall 13).

## Findings by question

The ten questions the planner asked, in order. Throwaway sources and logs are under `.context/tmp/ios/research-01/ at the repository root` (called `<scratch>` below).

### Q1. The smallest hand-written project

**Shape that builds** `[VERIFIED: simulator]` (file: `<scratch>/proj1/Spike.xcodeproj/project.pbxproj`, 282 lines; `plutil -lint` accepts it):

| Object | Count | Notes |
|--------|-------|-------|
| `PBXProject` | 1 | `objectVersion = 77` at the top of the file; `preferredProjectObjectVersion = 77`; `LastUpgradeCheck = 2730`; `minimizedProjectReferenceProxies = 1`; `mainGroup`, `productRefGroup`, two targets |
| `PBXFileSystemSynchronizedRootGroup` | 2 | `path = App;` and `path = Runner;`, `sourceTree = "<group>"` |
| `PBXFileReference` | 2 | Only the products: `explicitFileType = wrapper.application` and `wrapper.cfbundle`, `sourceTree = BUILT_PRODUCTS_DIR` |
| `PBXGroup` | 2 | Main group (two folders and Products) and Products |
| `PBXNativeTarget` | 2 | `productType = "com.apple.product-type.application"` and `"com.apple.product-type.bundle.ui-testing"`; each has `fileSystemSynchronizedGroups = ( <its folder> );` |
| `PBXContainerItemProxy` + `PBXTargetDependency` | 1 + 1 | The runner target depends on the app target, so one scheme builds both |
| Build phases | 6 | Empty Sources, Frameworks and Resources per target. Frameworks and Resources may be omitted |
| `XCBuildConfiguration` + `XCConfigurationList` | 3 + 3 | One configuration (Debug) at project level and per target |

Object ids are any unique 24 hex digits; readable ones (`F5B000000000000000000A01`) work.

**Build settings that matter** `[VERIFIED: simulator]`:

| Level | Settings |
|-------|----------|
| Project | `IPHONEOS_DEPLOYMENT_TARGET = 26.0; SDKROOT = iphoneos; SWIFT_VERSION = 6.0; TARGETED_DEVICE_FAMILY = 1; ENABLE_USER_SCRIPT_SANDBOXING = YES; ONLY_ACTIVE_ARCH = YES; ENABLE_TESTABILITY = YES; CLANG_ENABLE_MODULES = YES;` plus the usual debug optimisation settings |
| App target | `GENERATE_INFOPLIST_FILE = YES; INFOPLIST_KEY_UIApplicationSceneManifest_Generation = YES; INFOPLIST_KEY_UILaunchScreen_Generation = YES; PRODUCT_BUNDLE_IDENTIFIER = ...; PRODUCT_NAME = "$(TARGET_NAME)"; SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor; CODE_SIGN_STYLE = Automatic; LD_RUNPATH_SEARCH_PATHS = ("$(inherited)", "@executable_path/Frameworks");` |
| Runner target | `GENERATE_INFOPLIST_FILE = YES; PRODUCT_BUNDLE_IDENTIFIER = ...; PRODUCT_NAME = "$(TARGET_NAME)"; SWIFT_DEFAULT_ACTOR_ISOLATION = nonisolated; SWIFT_UPCOMING_FEATURE_INFER_ISOLATED_CONFORMANCES = NO; SWIFT_UPCOMING_FEATURE_NONISOLATED_NONSENDING_BY_DEFAULT = NO; CODE_SIGN_STYLE = Automatic; SWIFT_OBJC_BRIDGING_HEADER = "Runner/Runner-Bridging-Header.h";` and, for S12, `CODE_SIGN_ENTITLEMENTS = Runner/Runner.entitlements;` |

No `TEST_TARGET_NAME` and no `TestTargetID` is set: the runner has no target application and opens apps by bundle id. `DEVELOPMENT_TEAM` is left out of the file and passed on the command line in the phone half, so that no team id is checked in.

**The scheme** `[VERIFIED: simulator]` (file: `<scratch>/proj1/Spike.xcodeproj/xcshareddata/xcschemes/SpikeRunner.xcscheme`): `version = "1.7"`, one `BuildActionEntry` for the app with `buildForTesting = "YES"`, and a `TestAction` with `buildConfiguration = "Debug"`, `selectedDebuggerIdentifier = ""`, `selectedLauncherIdentifier = "Xcode.IDEFoundation.Launcher.PosixSpawn"` and one `TestableReference` whose `BlueprintIdentifier` is the runner target's id and whose `BuildableName` is `<name>.xctest`. With the empty debugger identifier, `P_TRACED` read false inside the runner under `xcodebuild`.

**Commands and measured times.** Load average was about 49 for the first row and 4 to 8 for the others.

| Command | Result | Wall time |
|---------|--------|-----------|
| `xcodebuild build-for-testing -project Spike.xcodeproj -scheme SpikeRunner -destination 'generic/platform=iOS Simulator' -derivedDataPath <dir>` (clean, minimal sources, Mac under heavy load) | `** TEST BUILD SUCCEEDED **` | 25.9 s |
| Same, clean, full experiment sources (seven Swift files and one `.m`) | succeeded | 6.1 to 7.7 s |
| Same, incremental after a one-file edit | succeeded | 1.8 to 3.4 s |
| `xcodebuild build-for-testing ... -destination 'generic/platform=iOS' -derivedDataPath <dir> CODE_SIGNING_ALLOWED=NO` (clean) | succeeded | 6.2 to 10.8 s |
| `xcodebuild test-without-building -xctestrun <dir>/Build/Products/SpikeRunner_iphonesimulator27.3-arm64-x86_64.xctestrun -destination 'platform=iOS Simulator,id=<udid>' -resultBundlePath <path>` (install, start, a 4 s test) | `** TEST EXECUTE SUCCEEDED **` | 12 to 17 s |
| `xcrun simctl boot <udid>` then `xcrun simctl bootstatus <udid> -b` (Mac under heavy load) | booted | 3.5 s + 42 s |

**Product layout** `[VERIFIED: simulator]` for the simulator, `[VERIFIED: SDK]` for the device build with signing off:

```
<dir>/Build/Products/
├── SpikeRunner_iphonesimulator27.3-arm64-x86_64.xctestrun     (device: SpikeRunner_iphoneos27.3-arm64.xctestrun)
└── Debug-iphonesimulator/                                      (device: Debug-iphoneos/)
    ├── SpikeApp.app
    └── SpikeRunner-Runner.app
        ├── Info.plist            XML. CFBundleIdentifier = <runner id>.xctrunner, MinimumOSVersion = 17.0
        ├── SpikeRunner-Runner    a copy of Apple's XCTRunner
        └── PlugIns/SpikeRunner.xctest/{Info.plist, SpikeRunner}     MinimumOSVersion = 26.0, XCTContainsUITests = true
```

- **No `Frameworks/` folder.** `SKIP_COPYING_TEST_FRAMEWORKS` resolves to `YES` by default in Xcode 27.3 for a UI-test target, for both SDKs and for deployment targets 15.0, 16.4, 17.0, 18.0 and 26.0 (`xcodebuild -showBuildSettings`). The runner is 324 KB for the simulator and 1.4 MB for a device. `[VERIFIED: SDK]`
- With `SKIP_COPYING_TEST_FRAMEWORKS = NO` the host gains `Frameworks/` with `XCTest.framework`, `XCTestCore.framework`, `XCUIAutomation.framework`, `XCTAutomationSupport.framework`, `XCTestSupport.framework`, `Testing.framework`, `_Testing_Foundation.framework`, `libXCTestSwiftSupport.dylib` and `lib_TestingInterop.dylib`, and grows to 21 to 22 MB. `[VERIFIED: SDK]`
- The host binary's run paths are `@executable_path/Frameworks`, `/System/Developer/Library/Frameworks`, `/System/Developer/usr/lib`, `/Developer/Library/Frameworks` and `/Developer/usr/lib`. It links `@rpath/XCTest.framework/XCTest`. So with the default build, a phone must supply the frameworks from its developer disk image. `[VERIFIED: SDK]` Whether a phone does so for an icon start is assumption A2.
- The `.xctestrun` carries `IsUITestBundle`, `IsXCTRunnerHostedTestBundle`, `TestHostBundleIdentifier = <runner id>.xctrunner`, `TestBundlePath = __TESTHOST__/PlugIns/SpikeRunner.xctest`, `PreferredScreenCaptureFormat = screenRecording`, `SystemAttachmentLifetime = deleteOnSuccess`, `UserAttachmentLifetime = deleteOnSuccess`, `TestTimeoutsEnabled = false` and `DefaultTestExecutionTimeAllowance = 600`. `[VERIFIED: SDK]`
- Resolved settings worth knowing: `USES_XCTRUNNER = YES`, `XCTRUNNER_PRODUCT_NAME = SpikeRunner-Runner.app`, `ENTITLEMENTS_REQUIRED = YES`, `PROVISIONING_PROFILE_REQUIRED = YES`, `CODE_SIGN_IDENTITY = Apple Development`, `TARGET_BUILD_DIR = .../SpikeRunner-Runner.app/PlugIns`. `[VERIFIED: SDK]`

**Do synchronized folders make it shorter and safer?** Yes. The file never changes when a source file is added, so the hand-written part is written once. The classic form in `safari/FSB/FSB.xcodeproj` (also `objectVersion = 77`) needs a `PBXFileReference`, a `PBXBuildFile`, a group child and a phase entry per file.

**Side effects.** `xcodebuild` creates empty folders `Spike.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/configuration`. Git does not track empty folders, and the root `.gitignore` already ignores `xcuserdata/` and `build/`. Always pass `-derivedDataPath` and `-resultBundlePath` under `.context/` so nothing lands in the tree.

### Q2. The test that never returns

**Form that compiles in Swift 6 mode** `[VERIFIED: simulator]`:

```swift
import XCTest

final class RunTest: XCTestCase {
    @MainActor func testRun() async throws {
        // loop over commands; every XCUITest call is made here
    }
}
```

with `SWIFT_DEFAULT_ACTOR_ISOLATION = nonisolated` on the runner target. `XCTestCase` itself is not main-actor in the 27.3 SDK; the test method is, by its own annotation. Helpers called from the test must be `@MainActor`, `static`, or free functions: a `nonisolated` async instance method cannot be called from the test ("sending 'self' risks causing data races"), because `XCTestCase` is not `Sendable`.

**Isolation in the 27.3 SDK** `[VERIFIED: SDK]`: `XCUI_SWIFT_MAIN_ACTOR` marks `XCUIElement` and all its categories, `XCUIApplication`, `XCUICoordinate`, `XCUIDevice`, `XCUISystem`, `XCUIScreen`, `XCUIScreenshot` and the protocols `XCUIElementAttributes`, `XCUIElementSnapshot`, `XCUIElementSnapshotProviding`, `XCUIScreenshotProviding` and `XCUIElementTypeQueryProvider`. The `@interface` of `XCUIElementQuery` carries no such mark (its provider protocol does). `XCTestCase (XCUIInterruptionMonitoring)` is `XCT_SWIFT_MAIN_ACTOR`. `XCUIDevice.hinge` is `NS_SWIFT_NONISOLATED`. A snapshot is therefore a main-actor value: turn it into a plain `Sendable` struct before it leaves the main actor.

**What runs while an XCUITest call is in progress** `[VERIFIED: simulator]`. Three tickers at 20 ms: an actor off the main thread, a `Task { @MainActor }`, and a `Timer` on the main run loop.

| While the test was inside | Off-main actor | Main-actor `Task` | Main run-loop `Timer` |
|---------------------------|----------------|-------------------|-----------------------|
| `try await Task.sleep` 2 s (baseline) | 85 ticks, largest gap 25.6 ms | 86 ticks, 25.8 ms | 101 ticks |
| `Thread.sleep` 3 s | 126 ticks, 26.1 ms | no tick | no tick |
| `waitForExistence(timeout: 3)` on a missing element | 132 ticks, 25.5 ms | no tick | 154 ticks |
| five `snapshot()` calls (155 ms) | ran | no tick | ran |
| five `tap()` calls (1.7 s) | 74 ticks, 25.2 ms | no tick | 87 ticks |
| one screenshot (100 ms) | ran | no tick | ran |

So XCTest turns the main run loop during its waits, which serves timers and run-loop sources, but the main dispatch queue, and with it every main-actor job, waits until the call returns. In a second test a socket actor exchanged 20 of 20 echo messages with the Mac while the main actor was blocked for 3.0 s.

**Under `xcodebuild` and bare** `[VERIFIED: simulator]`:

| | `xcodebuild test-without-building` | `xcrun simctl launch <udid> <runner id>.xctrunner` |
|---|---|---|
| Starts and runs `testRun` | yes | yes, once the frameworks can be found (below) |
| Environment the runner sees | `XCTestBundlePath=PlugIns/SpikeRunner.xctest`, `XCTestSessionIdentifier=<uuid>`, `XCTestConfigurationFilePath=` (empty), `XCTestBundleInjectPath`, `DYLD_FRAMEWORK_PATH`, `DYLD_LIBRARY_PATH`, `__XCODE_BUILT_PRODUCTS_DIR_PATHS`, `XCODE_SCHEME_NAME` | none of those. Only what the caller passes with a `SIMCTL_CHILD_` prefix |
| Launch arguments | none | none |
| Configuration | from Xcode | synthesized for the bundle in `PlugIns` (`-[XCTestConfigurationLoader _synthesizedConfigurationForTestBundle:]` and `_mostRecentTestBundle` exist in XCTestCore) |
| `sessionIdentifier` / `reportResultsToIDE` | a UUID / 1 | `nil` / 0 |
| `testsMustRunOnMainThread` | 1 | 0 (the test still ran on the main thread, because it is `@MainActor`) |
| Screen capture policy | `screenRecording`, `deleteOnSuccess` | `screenRecording`, `keepAlways` |
| `isScreenRecordingSupported` / `isScreenRecordingActive` | 1 / 1 | 0 / 0 on the simulator |
| Environment for the test's own use | `TEST_RUNNER_<NAME>=value xcodebuild ...` arrives as `<NAME>` | `SIMCTL_CHILD_<NAME>=value xcrun simctl launch ...` arrives as `<NAME>` |
| Output | `xcodebuild`'s log | `--console-pty` prints the test log, including "Test Case ... passed" |
| When the test returns | `xcodebuild` reports and exits | the runner process exits |

**What a bare start needs on the simulator.** With the default build it dies at once: `dyld: Library not loaded: @rpath/XCTest.framework/XCTest`. The simulator runtime holds only `XCTAutomationSupport` and `XCTestSupport`; `XCTest`, `XCUIAutomation` and `XCTestCore` live in Xcode's `iPhoneSimulator.platform`. Two ways to start bare, both run:

```bash
PF=/Applications/Xcode.app/Contents/Developer/Platforms/iPhoneSimulator.platform/Developer
SIMCTL_CHILD_DYLD_FRAMEWORK_PATH=$PF/Library/Frameworks SIMCTL_CHILD_DYLD_LIBRARY_PATH=$PF/usr/lib \
  xcrun simctl launch --console-pty --terminate-running-process <udid> <runner id>.xctrunner
```

or build with `SKIP_COPYING_TEST_FRAMEWORKS=NO`, after which no environment is needed (the run is described at the end of Q7). On a phone the run paths point into the developer disk image, so neither should be needed; that is assumption A2 and is the heart of S1.

`xcrun simctl install <udid> <path>` of the two built apps took 0.3 s each and replaces `xcodebuild`'s own install step.

**Minutes.** A bare run was observed for 179 s (130 loops of tap, read, one-second sleep; off-main ticker's largest gap 29.6 ms) until the next experiment replaced it. Under `xcodebuild test-without-building` one test ran for 665.6 s and passed (487 loops; the off-main ticker's largest gap was 41.2 ms). That is past the 600 s `DefaultTestExecutionTimeAllowance`, which is not enforced because `TestTimeoutsEnabled` is false. Screen recording was active for the whole run, and the result bundle was 2.3 MB afterwards (the recording is deleted on success).

**What Apple's host app does** `[VERIFIED: SDK]` (`strings` of `XCTRunner`): it implements `applicationDidEnterBackground:` with `beginBackgroundTaskWithExpirationHandler:` and logs "Continuing to run tests in the background with task ID %lu" and "background task expired!!!". Its `Info.plist` has `UIBackgroundModes = ["continuous"]` and `SBIsLaunchableDuringSetup = true`. It accepts `--run-as-tool` and `-XCTest <Class/method>` arguments (not tried). What iOS does with that background task after the grace period is S2, and is assumption A3.

### Q3. Public calls by row

All of these are in the 27.3 SDK headers `[VERIFIED: SDK]`. "Ran" means it was called on the simulator today `[VERIFIED: simulator]`. Every one is main-actor unless noted.

| Need | Public call | Ran | Notes |
|------|-------------|-----|-------|
| Open an app by bundle id | `XCUIApplication(bundleIdentifier:)`, `.launch()`, `.activate()`, `.terminate()`, `.launchArguments`, `.launchEnvironment` | yes | `launch()` of a running app terminates it first. `activate()` took 127 ms |
| App state | `.state` (`unknown` 0, `notRunning` 1, `runningBackgroundSuspended` 2, `runningBackground` 3, `runningForeground` 4), `.wait(for:timeout:)` | yes | Stale just after a switch (Pitfall 11) |
| Tree read | `try app.snapshot()` gives `XCUIElementSnapshot` | yes | 33 ms for 90 nodes; 3.2 s for 1,215 nodes |
| Tree as a dictionary | `snapshot.dictionaryRepresentation` (`[XCUIElement.AttributeName: Any]`) | yes | 2 to 5 ms after the snapshot. Keys seen: `children`, `displayID`, `elementType`, `enabled`, `frame`, `hasFocus`, `horizontalSizeClass`, `identifier`, `label`, `selected`, `title`, `verticalSizeClass`, `windowContextID` |
| Snapshot fields | `identifier`, `frame`, `value`, `title`, `label`, `elementType`, `isEnabled`, `placeholderValue`, `isSelected`, `hasFocus`, `children` | yes | |
| Other reads | `descendants(matching:)`, `.count`, `debugDescription` | yes | Slower than a snapshot: 5.2 s and 4.3 s on the 1,215-node screen |
| Existence | `exists`, `waitForExistence(timeout:)`, `waitForNonExistence(timeout:)`, `isHittable` | yes | A miss costs the whole timeout and collects a debug snapshot |
| Tap by element | `element.tap()`, `doubleTap()`, `tap(withNumberOfTaps:numberOfTouches:)`, `twoFingerTap()` | yes | About 350 ms each, of which about 290 ms is the "Synthesize event" step in XCTest's own log |
| Tap by point | `app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx:dy:)).tap()` | yes | 359 ms |
| Long press | `press(forDuration:)` on an element or a coordinate | yes (on a notification banner) | |
| Drag | `press(forDuration:thenDragTo:)`, `press(forDuration:thenDragTo:withVelocity:thenHoldForDuration:)` | no | Two points only. A path of several points has no public call |
| Swipe | `swipeUp()` and the three others, and `swipeUp(velocity:)` | no | On elements only. Coordinate swipes are unavailable on iOS |
| Pinch, rotate | `pinch(withScale:velocity:)`, `rotate(_:withVelocity:)` | no | |
| Typing | `element.typeText(_:)` (needs focus), `typeKey(_:modifierFlags:)`, `XCUIKeyboardKey` constants | yes | 11 characters in 0.83 s into a text field, 12 in 0.47 s into a secure field |
| Secure field read-back | `element.value` | yes | Returns bullets ("••••••••••••"), never the text. D-05's length-and-checksum screen is the only read-back |
| Hardware buttons | `XCUIDevice.shared.press(.home)`, `.action`, `.camera`; `hasHardwareButton(_:)` | yes (`.home`, 475 ms) | `.volumeUp` and `.volumeDown` are marked unavailable in the Simulator. No public lock button |
| Open a URL | `XCUIDevice.shared.system.open(_:)`, `XCUIApplication.open(_:)` (iOS 16.4) | yes (`system.open`, 498 ms, Safari came to the front) | |
| SpringBoard | `XCUIApplication(bundleIdentifier: "com.apple.springboard")` | yes | `icons.count` 25, the fixture's icon found by name, alerts and banners read and pressed |
| Screenshot | `XCUIScreen.main.screenshot()`, `.pngRepresentation`, `.image` | yes | 75 to 100 ms for PNG (386 KB, 1206 by 2622 px); JPEG at 0.6 was 312 KB in 56 ms |
| Alerts | `springboard.alerts`, `.buttons["Allow"]` | yes | Button labels on iOS 27.3: "Don’t Allow" (curly apostrophe) and "Allow" |
| Interruption monitors | `addUIInterruptionMonitor(withDescription:handler:)`, `removeUIInterruptionMonitor(_:)` | no | |
| Permissions | `app.resetAuthorizationStatus(for:)` | no | |
| Orientation, appearance | `XCUIDevice.shared.orientation`, `.appearance` | no | |

### Q4. Private calls

**Method.** Names were read from the iPhoneOS platform copies of `XCUIAutomation`, `XCTestCore`, `XCTAutomationSupport`, `XCTest` and `XCTestSupport` in Xcode 27.3 with `otool -arch arm64 -ov` (class, selector and type encoding of every method: 1,873 methods in XCUIAutomation, 2,428 in XCTestCore, 929 in XCTAutomationSupport), `nm -U` (exported classes) and `strings -a` (keys and messages). The simulator copies carry the same names. Then 38 of them were probed inside a running test on the simulator with `NSClassFromString` and `class_getInstanceMethod` or `class_getClassMethod`: all 38 exist. A deliberately wrong class and a deliberately wrong selector were reported as missing by name. The dumps are in `<scratch>/dump/`. No source from any other project was used (D-18).

On a phone the frameworks come from the developer disk image and can differ from the Xcode 27.3 copies, so every name below must still be probed at run time on the phone (assumption A4).

| Purpose | Class and selector | Static | On the simulator at run time | Public fallback |
|---------|--------------------|--------|------------------------------|-----------------|
| Bounded read (S4) | `-[XCUIElement snapshotWithParameters:error:]` (`@32@0:8@16^@24`) | otool | Called with `perform(_:with:with:)`; returns an `XCElementSnapshot` that casts to `XCUIElementSnapshot` | `snapshot()` |
| Read parameters | `-[XCAXClient_iOS defaultParameters]`, reached through `-[XCUIDevice accessibilityInterface]` | otool | Returned `maxArrayCount`, `maxChildren`, `maxDepth` (each 2147483647) and `traverseFromParentsToChildren = 1`. `snapshotKeyHonorModalViews` also exists as a string | - |
| Lower-level read | `-[XCAXClient_iOS requestSnapshotForElement:attributes:parameters:error:]`, `-[XCUIElementQuery snapshotForElement:attributes:parameters:timeoutControls:error:]`, `-[XCTRunnerDaemonSession snapshotForElement:attributes:parameters:reply:]` | otool | Exist; not called | the row above |
| Touch path (S7) | `-[XCPointerEventPath initForTouchAtPoint:offset:]`, `-moveToPoint:atOffset:`, `-pressDownAtOffset:`, `-pressDownWithPressure:atOffset:`, `-liftUpAtOffset:` | otool | A tap was built from `initForTouchAtPoint:offset:` and `liftUpAtOffset:` and landed | coordinate `tap()`, `press(forDuration:thenDragTo:)` |
| Event record | `-[XCSynthesizedEventRecord initWithName:interfaceOrientation:]`, `-addPointerEventPath:`, `-synthesizeWithError:` (`B24@0:8^@16`), `-setTargetProcessID:` | otool | `synthesizeWithError:` returned true; 280 to 287 ms against 358 ms for the public coordinate tap | - |
| Event through the daemon | `-[XCTRunnerDaemonSession synthesizeEvent:completion:]`, `-[XCUIDevice eventSynthesizer]`, daemon `_XCT_synthesizeEvent:completion:` | otool, strings | Exist; not called | - |
| Private typing (S8) | `-[XCPointerEventPath initForTextInput]`, `-typeText:atOffset:typingSpeed:shouldRedact:` (`v44@0:8@16d24Q32B40`), `-typeKey:modifiers:atOffset:` | otool | Exist; not called. `shouldRedact` is the flag to try for the secure-field log check of D-22 | `typeText(_:)` |
| Other keys, lock, wake (S7, S10) | `+[XCDeviceEvent deviceEventWithPage:usage:duration:]`, `-[XCUIDevice performDeviceEvent:error:]`, `-[XCUIDevice pressLockButton]`, `-[XCUIDevice holdHomeButtonForDuration:]`, `-[XCUIDevice simulateUserPresent]`, `-[XCTRunnerDaemonSession acquireUserPresenceAssertionWithReply:]` | otool | Exist; not called | `XCUIDevice.shared.press(_:)` for Home, action, camera, volume |
| Front app (S16) | `-[XCAXClient_iOS activeForegroundApplications]` | otool | Returns an array of `XCUIApplication`. Their private `-bundleID` and `-processID` gave `com.example.research.spike` and its pid in 1.6 to 2.0 ms | `XCUIApplication(bundleIdentifier:).state == .runningForeground` over known ids |
| Front app, other route | `-[XCAXClient_iOS activeApplications]` | otool | Returns `XCAccessibilityElement` objects with `-processIdentifier` in 1.4 to 1.7 ms | - |
| Bundle id for a pid | `+[XCTProcessInfoUtilities bundleIdentifierForPID:]` (`@20@0:8i16`) | otool | Exists and returned `nil` on the simulator for a valid pid | daemon `_XCT_requestBundleIDForPID:reply:` exists and was not called |
| Pid of a known app | `-[XCUIApplication processID]`, `-[XCUIApplication bundleID]` | otool | Returned the pid; 0 for an app that is not running | `.state` |
| Launch by bundle id | `-[XCTRunnerDaemonSession launchApplicationWithPath:bundleID:arguments:environment:completion:]`, daemon `_XCT_launchApplicationWithBundleID:arguments:environment:completion:`, `-[XCTRunnerDaemonSession openDefaultApplicationForURL:completion:]`, `-terminateApplicationWithBundleID:pid:completion:` | otool, strings | Exist; not called | `activate()`, `launch()`, `XCUIDevice.shared.system.open(_:)` |
| List of apps | none found. `-[XCUIApplicationRegistry recordForApplicationWithBundleIdentifier:error:]` looks up one id | otool | - | `devicectl device info apps` from the Mac |
| Screen recording state | `-[XCUIDevice isScreenRecordingSupported]`, `-isScreenRecordingActive` | otool | 1 and 1 under `xcodebuild`; 0 and 0 in a bare start | - |
| Screen recording off | User defaults `DisableDiagnosticScreenRecordings` and `DisableDiagnosticScreenshots` (strings in XCUIAutomation, with the reasons "system attachments are disabled", "DisableDiagnosticScreenRecordings is set", "the configuration prefers screenshots") | strings | Set in `class func setUp()`: `isScreenRecordingActive` went from 1 to 0 under `xcodebuild` | In the `.xctestrun`: `PreferredScreenCaptureFormat` and `SystemAttachmentLifetime` (not tried) |
| Recording control | `-[XCUIDevice startDiagnosticScreenRecordingWithCompletion:]`, `-stopDiagnosticScreenRecordingWithCompletion:`, `-[XCTRunnerDaemonSession stopScreenRecordingWithUUID:withReply:]` | otool | Exist; not called | - |
| The active configuration | `+[XCTestConfiguration activeTestConfiguration]`, then `-preferredScreenCaptureFormat`, `-systemAttachmentLifetime`, `-effectiveScreenCapturePolicy`, `-sessionIdentifier`, `-reportResultsToIDE`, `-testTimeoutsEnabled` | otool | Read with key-value coding under both starts (table in Q2) | - |
| Encoded screenshot (S9) | `-[XCUIScreen screenshotWithEncoding:options:]`, `-[XCTRunnerDaemonSession requestScreenshotWithRequest:withReply:]` | otool | Exist; not called | `screenshot().pngRepresentation`, or `image.jpegData` |
| Skipping the idle wait | `-[XCUIApplicationProcess waitForQuiescenceIncludingAnimationsIdle:isPreEvent:]`, `-shouldSkipPreEventQuiescence`, `-shouldSkipPostEventQuiescence` | otool | Exist; not called | none |
| System alerts (S17) | `+[XCUIInterruptionMonitor defaultInterruptionHandler_iOS_watchOS]`, `-[XCUIApplication setDoesNotHandleUIInterruptions:]`, `-[XCUIElement hasUIInterruptions]` | otool | Exist; not called. The first is the built-in handler that `PITFALLS.md` Pitfall 18 only recalled | `addUIInterruptionMonitor` |
| Automation session (S3) | `+[XCTRunnerDaemonSession sharedSession]`, `-registerInvalidationHandler:`, `-requestBackgroundAssertionForPID:reply:`, `-enableAutomationModeWithError:`, `-[XCUIDevice enableAutomationMode:]` | otool | Exist; not called | none |
| Turning automation mode off | **No such selector exists** in the five frameworks. The only related text is "Automation Mode has been disabled, existing connections will be invalidated." | otool, strings | `-[XCUIDevice disableAutomationMode]` reported missing, as expected | none |

**What this means for the rows.**
- S3's "close and reopen the automation session" has no named close call. The candidates are to invalidate the daemon connection and start it again, and to watch `registerInvalidationHandler:` when the owner holds both volume buttons. Both are untested (assumption A6).
- S4: the private read took the four keys. On a screen of 1,215 nodes the public read took 3.2 s; `maxDepth = 4` returned 4 nodes in 1.55 s; `maxChildren = 20` returned 35 nodes in 1.55 s; `maxArrayCount = 50` changed nothing. The bound halves the time and does not remove a floor of about 1.5 s on that screen. Simulator numbers, not evidence.
- S16: the answer on the simulator is `activeForegroundApplications` plus `bundleID`, with no list of known ids. Directly after `system.open(url)` brought Safari forward, it still named the previous app (Pitfall 11).

### Q5. The socket

**Runner side** `[VERIFIED: simulator]` (source: `<scratch>/proj2/Runner/Wire.swift`). `NWConnection(to: .url(URL("wss://host:port/path")), using: params)` with `NWParameters(tls:)`, `NWProtocolWebSocket.Options` inserted at index 0 of `defaultProtocolStack.applicationProtocols`, and `sec_protocol_options_set_verify_block` on the TLS options. In the verify block: `sec_trust_copy_ref(trust).takeRetainedValue()`, `SecTrustCopyCertificateChain`, first certificate, `SecCertificateCopyData`, `SHA256.hash`, compare, `complete(ok)`. This compiles in Swift 6 mode with no captured mutable state.

| Observation | Value |
|-------------|-------|
| TLS | 1.3, `TLS_AES_256_GCM_SHA384`, against a self-signed P-256 X.509 v1 certificate of 289 bytes with no extensions. The verify block is called off the main thread |
| Right pin | `.ready` in 80 ms the first time, 5 to 10 ms after |
| Wrong pin | The state becomes **`.waiting(-9808: bad certificate format)`, not `.failed`**. A client that only handles `.failed` waits forever. The server sees `ERR_SSL_SSL/TLS_ALERT_CERTIFICATE_UNKNOWN` |
| Upgrade request the server receives | `GET /spike HTTP/1.1`, `Host: 127.0.0.1` (no port), `Sec-WebSocket-Version: 13`, `Upgrade: WebSocket` (capital W), `Sec-WebSocket-Key`, `Connection: Upgrade`. No `Origin`, no `User-Agent` |
| Text both ways | 5-character and 300,000-character messages arrived whole (`maximumMessageSize` was raised to 8 MB; the default was not measured) |
| Server ping with `autoReplyPing = true` | The pong is sent without code, **and the ping is still delivered to `receiveMessage`** with opcode `.ping`. The receive loop must expect it and arm the next receive |
| Client ping | `NWProtocolWebSocket.Metadata(opcode: .ping)` with `setPongHandler(queue)`: handler called in 0.3 ms on loopback. The pong is also delivered to `receiveMessage` |
| Server closes with 1013 and reason "busy" | `metadata.closeCode` is **`.protocolCode(.noStatusReceived)`**. The real code is the first two bytes of the message's data (big-endian 1013) and the reason is the rest. Then the state goes to `.failed(POSIX 22)` |
| Client close | `Metadata(opcode: .close)` with `closeCode = .applicationCode(4001)`: the server received 4001 and the reason bytes |
| While the main actor was blocked 3 s | 20 of 20 request and echo pairs completed |
| Reaching the Mac | `127.0.0.1` and the LAN address `<the Mac's LAN address>` both connected. The simulator shares the Mac's network, so no Local Network alert appears there |

The actor pattern that worked: `actor Wire` with `private let queue = DispatchSerialQueue(label:)` and `nonisolated var unownedExecutor: UnownedSerialExecutor { queue.asUnownedSerialExecutor() }`. The connection is started on the same queue, so every Network callback is already on the actor and enters it with `assumeIsolated`.

**Harness side** `[VERIFIED: simulator]` (source: `<scratch>/node/wss-server.mjs`, 110 lines, run under Node 24.14.1 using only APIs that exist in Node 20 `[ASSUMED]` for the Node 20 part: Node 20 is not installed here).
- `mcp/node_modules` does not exist in this worktree, nor in the main checkout, and there is no root `node_modules`. `mcp/package.json` pins `ws` at 8.23.0. So D-10's fallback needs `npm ci` in `mcp/`, which this phase may not run. `[VERIFIED: SDK]`
- Node has no WebSocket server in its standard library. The global `WebSocket` client is not available without a flag before Node 22 `[ASSUMED]`, so the harness tests need a client of about 40 lines on `node:tls` too (masked frames).
- Server: `tls.createServer({ key, cert, minVersion: 'TLSv1.2' })`, read the request up to the blank line, find `Sec-WebSocket-Key` without regard to case, answer `101` with `Sec-WebSocket-Accept = base64(sha1(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))`, then parse frames (FIN, opcode, mask bit, 7-bit, 16-bit and 64-bit lengths, unmask). Client frames are always masked; server frames are not.
- Certificate: `android/scripts/check-lan-interop.mjs` needs no `openssl`. It calls `loadOrCreateLanIdentity()`, which calls `createSelfSignedCert()` in `mcp/src/phone/self-signed.ts`: `generateKeyPairSync('ec', { namedCurve: 'prime256v1' })`, a hand-written DER `TBSCertificate` (serial, ecdsa-with-SHA256, name, validity, name, SPKI), `sign('sha256', tbs, privateKey)`, and the outer sequence. The fingerprint in `mcp/src/phone/lan-identity.ts` is `createHash('sha256').update(new X509Certificate(certPem).raw).digest('base64url')`. `[VERIFIED: SDK]` A plain-JS copy of those steps made the certificate Apple's TLS accepted today. Use base64url for the pin, as the server does, so Phase 3 changes nothing.
- That file is TypeScript and `tsx` is not installed here, so the harness cannot import it and must carry its own copy.

### Q6. Local notifications from the runner (S11)

All `[VERIFIED: simulator]` (source: `<scratch>/proj2/Runner/Notes.swift`).

| Step | What happened |
|------|---------------|
| `UNUserNotificationCenter.current().notificationSettings()` before | `authorizationStatus` 0 (not determined) |
| `requestAuthorization(options: [.alert, .sound])` from a detached task, while the runner was in front | SpringBoard showed an alert labelled "“SpikeRunner-Runner” Would Like to Send You Notifications" with buttons "Don’t Allow" and "Allow". It was read and pressed through `XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts` |
| The returned boolean | **`false`**, although the settings read immediately after said `authorizationStatus` 2 (authorized) and `alertSetting` 2 (enabled). Read the settings; do not trust the boolean |
| Category | `UNNotificationCategory("APPROVE", actions: [UNNotificationAction("ALLOW", ...), UNNotificationAction("DECLINE", ..., options: [.destructive])])`, both without `.foreground` |
| Post with the fixture app in front | `UNTimeIntervalNotificationTrigger(timeInterval: 1)`. A banner appeared about 2 s later: element type 83, identifier `NotificationShortLookView`, label "SPIKERUNNER-RUNNER, now, Approve step first, Tap Buy on the checkout page" |
| Showing the actions | `banner.press(forDuration: 1.0)`, then `springboard.buttons["Decline step"]` existed and was tapped |
| The answer | `userNotificationCenter(_:didReceive:withCompletionHandler:)` was called with `actionIdentifier` `DECLINE` (and `ALLOW` on the second round), **on the main thread**, about one second before the `tap()` call that pressed the button returned. So it arrived during an XCUITest call |
| The fixture app | stayed `runningForeground`: the runner answered from the background |
| `willPresent` | not called, as expected with the runner in the background |

Compile facts: the delegate can be a `nonisolated` `NSObject` subclass marked `@unchecked Sendable`. `UNUserNotificationCenter` is not `Sendable` in this SDK, so a detached task must call `.current()` itself.

What `simctl` offers `[VERIFIED: SDK]`: `simctl privacy` has services for calendar, contacts, location, photos, media library, microphone, motion, reminders and Siri, and **none for notifications**, so the prompt must be pressed through SpringBoard in the rehearsal. `simctl push <device> <bundle id> <json>` delivers a simulated remote push (an `aps` object, 4096 bytes at most), which could carry a `category`; not tried.

Not answerable on the simulator: the locked phone, face down on a desk, Focus modes, a stale notification after a restart, and all four of the owner's timings (D-23).

### Q7. App Group and Keychain group on the runner (S12)

**Where the host app's entitlements come from** `[VERIFIED: SDK]` (simulator build log, `<scratch>/build3-sim.log`). With `CODE_SIGN_ENTITLEMENTS = Runner/Runner.entitlements` on the UI-test target, Xcode writes `SpikeRunner.xctest.xcent` and then signs the **host app** with it:

```
CodeSign .../SpikeRunner-Runner.app (in target 'SpikeRunner')
/usr/bin/codesign --force --sign - --entitlements .../SpikeRunner.build/SpikeRunner.xctest.xcent ... SpikeRunner-Runner.app
```

So the build setting on the UI-test target is the route by which the host app is signed, which is what D-24 tries first. The template's own `RunnerEntitlements.plist` holds only `get-task-allow` (device) or `com.apple.security.get-task-allow` (simulator). `$(AppIdentifierPrefix)` in the file was expanded (to `FAKETEAMID.` for the simulator). The `.entitlements` file in a synchronized folder is not copied into the bundle.

**What the simulator does with them** `[VERIFIED: simulator]`. For the simulator Xcode puts the real values in a "simulated" file and embeds it as a `__TEXT,__entitlements` section. For the fixture app that section is in the app's executable. For the UI-test target it is in the `.xctest` bundle's binary, and the host executable (Apple's `XCTRunner`) has none; the signature's own entitlements are an empty dictionary. A process takes its entitlements from its main executable, so the runner process has none:

| Call in the runner on the simulator | No entitlements file | With the entitlements file |
|--------------------------------------|----------------------|----------------------------|
| `containerURL(forSecurityApplicationGroupIdentifier:)` | `nil` | `nil` |
| `SecItemAdd`, default access group | -34018 (`errSecMissingEntitlement`) | -34018 |
| `SecItemAdd`, named access group | -34018 | -34018 |
| `UserDefaults(suiteName:)` write then read in the same process | reads back its own value | reads back its own value |

Consequences: S12 cannot be rehearsed on the simulator in any form; the simulator run of that command must report "not possible on the simulator" and not "failed"; and the spike must not need the Keychain to start (take the pin from the environment or a build-time file, as D-28 already says).

**A device build with signing off** (`CODE_SIGNING_ALLOWED=NO`) builds with the entitlements file present and processes no entitlements at all (no `.xcent`, no `CodeSign` step). It proves the file parses into the build and nothing about what a team will grant. An ad hoc signature for a device was refused ("requires a provisioning profile"), so no signed device product can be made on this Mac without the owner's team. `[VERIFIED: SDK]`

**What must wait for the phone:** whether automatic signing grants an App Group and a Keychain group to the `<id>.xctrunner` App ID (paid team, and free Apple ID per O4), what the signed host's entitlements read as (`codesign -d --entitlements - <host app>`), and the sharing itself. From the Mac, `xcrun devicectl device info apps --device <id> --include-app-group-identifiers --include-container-paths` is a second witness of what was granted.

**The frameworks-embedded build and the link start** `[VERIFIED: simulator]`: with `SKIP_COPYING_TEST_FRAMEWORKS = NO` on the runner target, `xcrun simctl install` of the two apps and a plain `xcrun simctl launch <udid> <runner id>.xctrunner` with no environment ran the test (3.3 s, passed). This is the closest rehearsal of an icon start that the simulator offers. A copy of that host whose `Info.plist` was given a `CFBundleURLTypes` entry after the build, and which was then signed again ad hoc (`codesign --force --sign - --timestamp=none --generate-entitlement-der`, 0.03 s, and `codesign --verify --deep --strict` accepts it), installed. `xcrun simctl openurl <udid> researchspike://start?token=abc123` then made SpringBoard ask "Open in “SpikeRunner-Runner”?" with Cancel and Open. Nobody pressed Open (no test process existed to press it), so what the runner does after that was not seen. The same edit made by a script build phase in the UI-test target was lost, because `CopyPlistFile` for the host runs after the phase. The host's Home Screen label read "SpikeRunner-R..." (cut short).

### Q8. The phone half's commands (for the runbook; none was run)

Spelling was read from `xcrun devicectl --help` pages (devicectl 699.4) and `xcodebuild -help` on this Mac `[VERIFIED: SDK]`. No device was listed, contacted or touched. The help pages are saved in `<scratch>/devicectl/`. Every behaviour on a phone is unverified (assumption A1).

**Signed build.** `-allowProvisioningUpdates` lets `xcodebuild` "create and update profiles, app IDs, and certificates" for automatically signed targets; `-allowProvisioningDeviceRegistration` registers the destination device and only takes effect together with it. Both act on the owner's team, so they need O3 and O9 first.

```bash
xcodebuild build-for-testing -project ios/spike/FSBSpike.xcodeproj -scheme FSBSpikeRunner \
  -destination 'platform=iOS,id=<udid>' -derivedDataPath <dir> \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration \
  DEVELOPMENT_TEAM=<TEAMID> CODE_SIGN_STYLE=Automatic CURRENT_PROJECT_VERSION=<build id>
codesign -d --entitlements - --xml "<dir>/Build/Products/Debug-iphoneos/FSBSpikeRunner-Runner.app"   # what the team granted
```

`CURRENT_PROJECT_VERSION` lands in the `.xctest` bundle's `Info.plist` as `CFBundleVersion` (the host's own stays "1"), so the runner can report its build id from `Bundle(for: RunTest.self)` `[VERIFIED: SDK]`.

**What the owner must do in Xcode first** `[CITED: ios/.planning/research/PITFALLS.md, Pitfalls 4 and 34; ios/.planning/research/STACK.md "Installation"]` and `[ASSUMED]` for the exact menu names in Xcode 27.3: add the Apple ID under Settings, Accounts; confirm the team appears; let Xcode make an "Apple Development" certificate. `security find-identity -v -p codesigning` listed 0 identities on 2026-12-28 (`ios/.planning/STATE.md`). On the phone: Developer Mode on, trust this Mac, and after the first install trust the developer under Settings, General, VPN & Device Management.

**Device verbs** (all take `--device <uuid|ecid|serial_number|udid|name|dns_name>`; all accept `--json-output <path>`, `--timeout <seconds>`, `--verbose`):

| Purpose | Command |
|---------|---------|
| List devices | `xcrun devicectl list devices` (also `--filter "Name CONTAINS 'iPhone'"`, `--columns`) |
| Model, iOS build, connection | `xcrun devicectl device info details --device <id> --json-output <file>` |
| Locked or not (Mac-side witness for S10) | `xcrun devicectl device info lockState --device <id>` |
| Developer disk image state (S15) | `xcrun devicectl device info ddiServices --device <id> [--no-auto-mount-ddis]` and `xcrun devicectl list preferredDDI` |
| Pair | `xcrun devicectl manage pair --device <id>` |
| Install | `xcrun devicectl device install app --device <id> <path to .app>` (twice: fixture app, then `...-Runner.app`). The JSON result carries a `launchServicesIdentifier` |
| Installed apps, their groups and containers (S12, S16) | `xcrun devicectl device info apps --device <id> --include-app-group-identifiers --include-container-paths` |
| Start by bundle id (S1, over Wi-Fi) | `xcrun devicectl device process launch --device <id> --terminate-existing [--console] [--environment-variables '{"SPIKE_MODE":"..."}'] <runner id>.xctrunner [-- <arguments>]`. Environment can also be passed as `DEVICECTL_CHILD_<NAME>` in the caller's environment. `--no-activate` starts in the background ("not supported on all platforms") |
| Open a link (S1, S15) | `xcrun devicectl device process openURL --device <id> ...` (options not read) |
| Running processes | `xcrun devicectl device info processes --device <id>` |
| Stop | `xcrun devicectl device process terminate --device <id> --pid <pid> [--kill]`; `signal --pid <pid> --signal <signal>` |
| List the runner's files | `xcrun devicectl device info files --device <id> --domain-type appDataContainer --domain-identifier <runner id>.xctrunner [--subdirectory Documents]` |
| Fetch the results file (D-09) | `xcrun devicectl device copy from --device <id> --domain-type appDataContainer --domain-identifier <runner id>.xctrunner --source Documents/results.jsonl --destination <local path>` |
| Fetch from the App Group (S12) | same with `--domain-type appGroupDataContainer --domain-identifier <group id>` |
| Restart (S8, S15) | `xcrun devicectl device reboot --device <id> [--style full\|userspace] [--wait-for-device]`. `--wait-for-device` is "supported only for devices which are physically connected" |
| Uninstall | `xcrun devicectl device uninstall app --device <id> <bundle id>` |
| Screenshot from the Mac | `xcrun devicectl device capture screenshot --device <id> ...` (options not read) |
| Sysdiagnose | `xcrun devicectl device sysdiagnose --device <id> [--destination <dir>]` |

**Logs.** `devicectl` has no log verb. `--console` on `process launch` attaches the runner's standard streams and waits for it to exit. For the secure-field marker search of D-22: `/usr/bin/log collect --device-udid <UDID> --last 10m --output <path>.logarchive`, then `/usr/bin/log show <path>.logarchive --predicate 'eventMessage CONTAINS "<marker>"'`. In zsh `log` is a builtin, so the full path is needed. `[VERIFIED: SDK]` for the options; the predicate form is `[ASSUMED]`.

**Running under `xcodebuild` on the phone** (the "installed by Xcode" start of D-19):

```bash
xcodebuild test-without-building -xctestrun <dir>/Build/Products/FSBSpikeRunner_iphoneos27.3-arm64.xctestrun \
  -destination 'platform=iOS,id=<udid>' -resultBundlePath <path> -collect-test-diagnostics never
```

`-collect-test-diagnostics on-failure|never` exists in this `xcodebuild`. When a simulator run here was stopped, `xcodebuild` started `simctl diagnose` on its own; on a phone the equivalent is a sysdiagnose. Pass `never` on every long run. `-test-timeouts-enabled NO` is the default the `.xctestrun` already carries.

### Q9. Measuring honestly inside the runner

All calls below compiled in Swift 6 mode and ran `[VERIFIED: simulator]` (source: `<scratch>/proj2/Runner/Measure.swift`). The last column says what the simulator value was, because several are the Mac's values there.

| Quantity | Call | On the simulator |
|----------|------|------------------|
| Duration of a call | `ContinuousClock().now` before and after, on the main actor around the XCUITest call | `ContinuousClock`, `SuspendingClock` and `ProcessInfo.systemUptime` agreed to 0.01 ms over 250 ms |
| Elapsed time across lock and sleep (S2) | `ContinuousClock` (keeps counting while the device sleeps `[ASSUMED]`); wall clock `Date()` as the second witness | not testable |
| Minutes since the last restart (D-12, D-22) | `sysctlbyname("kern.boottime")` into a `timeval`, subtracted from `Date()` | 887.6 min, which is the Mac's; agreed with `systemUptime` (887.8 min) |
| Phone model | `sysctlbyname("hw.machine")` | "arm64" (the Mac's). The simulated model is in the `SIMULATOR_MODEL_IDENTIFIER` environment variable ("iPhone18,3") |
| iOS build | `ProcessInfo.processInfo.operatingSystemVersionString` | "Version 27.3 (Build 24C64)", correct. `kern.osversion` gave the Mac's build (26B131), so do not use it |
| Runner build id | `Bundle(for: RunTest.self).infoDictionary["CFBundleVersion"]` | "1" (from `CURRENT_PROJECT_VERSION`) |
| Start method | Pattern 4 (`sessionIdentifier`, `reportResultsToIDE`, `XCTestSessionIdentifier`) | told the two starts apart |
| Debugger state | `sysctl` with `[CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]` into `kinfo_proc`, then `kp_proc.p_flag & P_TRACED` | false under `xcodebuild` with the scheme's empty debugger identifier |
| Free space (S2, D-20) | `URL(fileURLWithPath: NSHomeDirectory()).resourceValues(forKeys:)` with `.volumeAvailableCapacityKey`, `.volumeAvailableCapacityForImportantUsageKey`, `.volumeAvailableCapacityForOpportunisticUsageKey`, `.volumeTotalCapacityKey`; `statfs` as a second witness | all four returned; the three "available" values and `statfs` were equal (the Mac's disk) |
| The runner's own storage | Enumerate `NSHomeDirectory()` with `.totalFileAllocatedSizeKey`, per subfolder (`tmp`, `Library`, `Library/Caches`, `Documents`) | 45 KB in `Documents` |
| Memory | `task_info(mach_task_self_, TASK_VM_INFO)` then `phys_footprint`; `os_proc_available_memory()` | 49.5 MB; the second returned 0 |
| Battery (S14) | `UIDevice.current.isBatteryMonitoringEnabled = true`, then `.batteryLevel` and `.batteryState` (main actor) | -1.0 and "unknown": cannot be rehearsed |
| Heat (S14) | `ProcessInfo.processInfo.thermalState`, and `ProcessInfo.thermalStateDidChangeNotification` | 0 (nominal) |
| Low Power Mode (S2) | `ProcessInfo.processInfo.isLowPowerModeEnabled` | false |
| Screen recording running | `XCUIDevice.shared` `isScreenRecordingActive` (private, Q4) | 1 or 0 as in Q2 |

Medians and 90th percentiles (S4) are computed in the harness from the raw durations in the results file, not in the runner, so the arithmetic has a Node test.

Free space on a phone is noisy: iOS frees purgeable space on its own, so D-20's "storage growth is the proof" needs the three volume numbers, `statfs`, and the runner's own container size, before and after `[ASSUMED]`. The battery level's step size on current iPhones is not known to this research `[ASSUMED: coarse]`; an idle hour may move it by one step or none, so the owner's reading in Settings, Battery is the second witness for S14.

**Rows, or parts of rows, that only a person can observe:**

| Row | What the person does or sees |
|-----|------------------------------|
| S1 | Taps the icon with the cable out; says what appeared |
| S2 | Pulls the cable, locks and unlocks, turns Low Power Mode on, leaves the phone for eight hours |
| S3 | Describes the banner, uses the phone by hand under it, holds both volume buttons |
| S8 | Restarts the phone at the start of the sitting (or the harness does, with `devicectl device reboot`) and enters the passcode |
| S10 | Locks the phone; says whether the display woke |
| S11 | Takes the four timings of D-23 (in hand, another app in front, locked, face down) |
| S12 | Signs in to Xcode; on a free Apple ID repeats it (O4) |
| S13 | Answers the Local Network alert and says what it said |
| S14 | Notes heat by touch; reads Settings, Battery |
| S15 | Restarts, enters the passcode, looks for the "Pair with app" row in Settings, times the steps |
| D-12 | States the cable state for each sitting. Everything else in D-12 is read by the runner |

### Q10. What the findings contradict or make impossible in D-01 to D-38

Stated plainly. None of these stops the phase. Each needs a sentence in the plan.

| Decision | Finding | Evidence | What the plan should do |
|----------|---------|----------|-------------------------|
| **D-10** ("may borrow the `ws` package that `mcp/` already installs, by path") | **Not available.** `mcp/node_modules` does not exist on this checkout or the main one. The "Reusable Assets" line in `01-CONTEXT.md` that says it is already installed is wrong here | `ls` on this Mac | Write the server by hand (proven, 110 lines). Do not plan an `npm ci` |
| **D-04** ("Deployment target iOS 26.0 for both targets") | **Holds for the fixture app and the `.xctest` bundle. Does not hold for the app that iOS installs and starts**: the host keeps Apple's `MinimumOSVersion = 17.0`, and no build setting or build phase changes its `Info.plist` | built products on this Mac | Record it; nothing to do in the spike. The product inherits the same fact |
| **D-03** (Swift 6, test `@MainActor` and async, socket an actor) | **Holds, with one addition**: private calls need a ten-line Objective-C `@try/@catch` file, because an Objective-C exception under the async test ends the runner | a run that died, and the shim catching `NSUnknownKeyException` | Add `SpikeTry.h`, `SpikeTry.m` and a bridging header to the runner target |
| **D-05** ("a SwiftUI list of at least 500 recycled rows (S6)") | **Right for S6, and by itself no load for S4 or S9**: a SwiftUI `List` of 600 rows shows about 90 nodes | simulator | Keep the list; add one screen with 600 eager rows (`ScrollView` and `VStack`), which gave 1,215 nodes and a 3.2 s read |
| **D-14, D-32** ("the whole command set has run on the iOS 27.3 simulator") | **Some commands cannot run there at all**: App Group and Keychain (always refused), battery (-1), the volume buttons (marked unavailable in the Simulator), the Local Network alert (never shown), lock state, a bare start without framework paths, and screen recording in a bare start (reported unsupported) | simulator | Define "run" as: every command was sent and returned either a value or a named "not possible on the simulator". A test should fail if a command returns nothing |
| **D-19** (a start by "a link opened from the fixture app") and **D-28** (the link route for the pairing code) | **The runner host has no URL scheme and cannot be given one by the build.** Xcode copies Apple's `Info.plist` over the host after the target's own phases, so a script phase's edit is lost. The only route is an edit after the build followed by signing the host again | build log order; an ad hoc re-sign on the simulator | Try the link start in the phone half only as an explicit extra step (edit, `codesign` with the owner's identity and the build's `.xcent`, install). If the owner does not want a manual signing step, that start reads "Not checked". How the runner would read the link's payload is Open Question 2 |
| **D-20** ("XCTest's own screen recording is turned off at start") | **A way exists and worked under `xcodebuild` on the simulator** (the `DisableDiagnosticScreenRecordings` default, set before the test starts). In a bare start the simulator reports recording as unsupported, so the icon-start case cannot be rehearsed. The bare start's configuration asks for recording with attachments kept always | simulator | Set both defaults in `class func setUp()`, read `isScreenRecordingActive` into every result, and keep storage growth as the proof on the phone |
| **D-24** ("the entitlements are tried by build setting first") | **Supported**: the build setting on the UI-test target is what the host is signed with. **But no part of S12 can be rehearsed**: on the simulator the host process has no entitlements whatever the file says | build log; simulator | Plan S12 as phone-only. The Mac half checks only that the entitlements file is in the build |
| **D-32** ("tests that pass under Node 20 rules") | **Node 20 is not installed on this Mac** (only 24.14.1) and installing is not allowed. D-33 keeps the check out of CI in this phase. So nothing actually runs these tests on Node 20 in Phase 1 | `node -v`, `ls /opt/homebrew/opt` | Keep to Node 20's API surface by rule (no global `WebSocket`, pass test files and not a folder to `node --test`), and say in the plan that the first real Node 20 run is Phase 3's CI job |
| **D-09** ("the harness can fetch that file with `devicectl`") | **The verb exists** (`device copy from --domain-type appDataContainer`). Untested on a phone | help text | First step of the first sitting |
| **D-17** ("checks the class and selector exist at run time") | **Not enough by itself**: a selector can exist and still raise, or return `nil` (as `bundleIdentifierForPID:` did) | simulator | The probe is three-valued: missing, raised (with the exception's name), returned |
| **D-12** (evidence fields) | **All readable inside the runner except the cable state**, which the owner states. The start method can be read and need not be typed | simulator | Pattern 4 |

Nothing found contradicts D-01, D-02, D-06 to D-08, D-11, D-13, D-15, D-16, D-18, D-21 to D-23, D-25 to D-27, D-29 to D-31 or D-33 to D-38.

## Don't Hand-Roll

| Problem | Don't build | Use instead | Why |
|---------|-------------|-------------|-----|
| WebSocket framing on the phone | Frames over a raw `NWConnection` | `NWProtocolWebSocket` | It is the type the product ships (D-08), and S13 must measure that type |
| TLS, on either side | Anything | `NWProtocolTLS` with a verify block; `node:tls` | Never hand-write a handshake |
| The pin | Parsing certificate fields | SHA-256 of the whole leaf DER: `SecCertificateCopyData` + `CryptoKit.SHA256`; in Node `new X509Certificate(pem).raw` + `createHash('sha256')` | Same bytes on both sides; matches `mcp/src/phone/lan-identity.ts` |
| Keys and signatures for the certificate | Any arithmetic | `generateKeyPairSync('ec', ...)` and `sign('sha256', ...)` from `node:crypto` | Only the DER wrapping is written by hand |
| JSON | String building | `JSONEncoder` / `JSONSerialization`; `JSON.stringify` | Results are compared exactly |
| A test runner for the harness | A script with `console.assert` | `node:test` and `node:assert/strict`, as `android/spike/test/` does | Built in; no dependency |
| Talking to the phone from the Mac | `libimobiledevice`, `pymobiledevice3`, `ios-deploy` | `xcrun devicectl` | Installing a tool needs the owner's approval, and `devicectl` has every verb Q8 needs |
| Searching the phone's log | A syslog relay | `/usr/bin/log collect --device-udid` | Built in |
| Reading built products in checks | Regular expressions over binary plists | `plutil -p`, `/usr/libexec/PlistBuddy`, `codesign -d --entitlements -` | The host's `Info.plist` is XML after the build, and the template in Xcode is binary |
| The project file | A generator | By hand (D-02). This is the one place hand-writing is the rule | Proven in Q1 |

**Hand-written on purpose, because no dependency is allowed:** the RFC 6455 server (about 110 lines) and the DER certificate (about 25 lines). Both are throwaway, both worked against Apple's client today, and both need a Node test (a client on `node:tls` that completes a handshake, echoes, pings, and sees a 1013 close).

**Key insight:** in this phase the risk is not in the code that is written but in what is assumed about the phone. Spend the hand-writing budget on probes and labels, not on infrastructure.

## Common Pitfalls

Each of these was met today on this Mac unless it says otherwise. The project research's own pitfalls (`ios/.planning/research/PITFALLS.md`, Pitfalls 1 to 11, 15 to 18, 21, 22 and 26 to 30) still apply and are not repeated.

### Pitfall 1: The main actor is blocked during every XCUITest call
**What goes wrong:** a heartbeat, a stop command or a permission request written as `Task { }`, `@MainActor` or `DispatchQueue.main.async` does not run until the current call returns. A missed element costs its whole timeout.
**Why it happens:** the test is a main-actor job. XCTest turns the run loop inside its waits, which serves timers but not the main queue.
**How to avoid:** Pattern 2. Give every wait a short timeout and loop in the test, so commands interleave.
**Warning signs:** a ping answered late by exactly the length of a `waitForExistence`; a system prompt that appears only after the code that was waiting for it gave up.

### Pitfall 2: An Objective-C exception ends the runner with a Swift message
**What goes wrong:** the runner aborts with "freed pointer was not the last allocation", the crash report shows only `XCTSwiftErrorObservation._observeErrors(in:)` and `swift_task_dealloc_specific`, and there is no exception backtrace. `xcodebuild` reports "Crash: ... at _XCTRunnerRunTests".
**Why it happens:** the exception unwinds through the async test's frames. Today it was `value(forKey: "processIdentifier")` on an `XCUIApplication`, which has no such key.
**How to avoid:** every private call and every key-value read on a private object goes through `SpikeTry.catching { }`, after a `responds(to:)` check. The shim reported `NSUnknownKeyException` with its reason when the same mistake was made inside it.
**Warning signs:** that message; a run that ends with no "Test Case ... failed" line.

### Pitfall 3: `ws` is not there, and Node 20 has no WebSocket of its own
**What goes wrong:** a plan step that imports `../../mcp/node_modules/ws` fails at once on this checkout; a test that uses the global `WebSocket` passes on this Mac (Node 24) and fails in a Node 20 job.
**How to avoid:** the hand-written server, and a hand-written test client. Pass test files to `node --test`, not a folder: `node --test android/spike/test/` fails on Node 24 here, while naming the files passes.
**Warning signs:** `ERR_MODULE_NOT_FOUND`; `WebSocket is not defined`.

### Pitfall 4: Swift 6 traps in a UI-test target
All four are compile errors seen today.
- `Thread.isMainThread` and `Thread.sleep` are "unavailable from asynchronous contexts". Reach them through small synchronous helper functions.
- A `nonisolated` async instance method of the test case cannot be called from the `@MainActor` test ("sending 'self' risks causing data races"). Use `static` or free functions.
- `UNUserNotificationCenter` cannot be captured by a detached task ("sending value of non-Sendable type"). Call `.current()` inside.
- `_dyld_image_count` needs `import MachO`; `String(cString:)` on an array is deprecated (a warning).

### Pitfall 5: The socket's three surprises
A wrong pin is `.waiting(-9808)`, not `.failed`. A 1013 close reads as `.noStatusReceived`, with the code in the payload. Pings reach the receive loop even with `autoReplyPing`. See Q5. A client written from the documentation alone gets all three wrong, and S13's eight-hour hold would then record a hang as "connected".

### Pitfall 6: Screen recording, and a default that persists
**What goes wrong:** under `xcodebuild`, XCTest records the screen for the whole test (`isScreenRecordingActive` 1 for all 665 s today). A bare start's configuration asks for recording with attachments kept always.
**How to avoid:** set `DisableDiagnosticScreenRecordings` and `DisableDiagnosticScreenshots` in `UserDefaults.standard` in `override class func setUp()`. That turned recording off under `xcodebuild` on the simulator.
**Second trap:** the default is stored in the runner's container and outlives the run. A later run that wants the default behaviour must remove the keys. Log both keys and `isScreenRecordingActive` in every result.
**Not known:** whether the same default works on a phone in an icon start (assumption A5). Storage growth stays the proof (D-20).

### Pitfall 7: The simulator's runner has no entitlements
App Group container `nil`, Keychain -34018 for every access group, with or without an entitlements file. A `UserDefaults(suiteName:)` round trip in one process "passes" and proves nothing. See Q7. Never read a simulator result for S12, and test sharing only from the other process.

### Pitfall 8: The runner host is Apple's app, not ours
Its `Info.plist` is Apple's template with three names filled in. `MinimumOSVersion` is 17.0. It has about fifty usage descriptions that all read "Access is necessary for automated testing.", including `NSLocalNetworkUsageDescription`, and `NSAllowsArbitraryLoads = true`. `INFOPLIST_KEY_*` settings on the UI-test target reach the `.xctest` bundle's plist only. A script build phase cannot edit the host's plist, because the copy happens afterwards. Anything the host's plist must gain (a URL scheme) is an edit after the build plus a new signature. Its name on the Home Screen and in prompts is `<product name>-Runner`. A link to it raises SpringBoard's "Open in ...?" prompt.

### Pitfall 9: A bare start cannot find XCTest on the simulator
`SKIP_COPYING_TEST_FRAMEWORKS` is `YES` by default, so the host carries no frameworks, and `simctl launch` dies in `dyld`. Pass the two `SIMCTL_CHILD_DYLD_*` paths, or build with the setting at `NO`. Decide which build the phone half uses for the icon start and say so in the row: the default build depends on the developer disk image being mounted, and the embedded build (21 MB) may not. Both are worth one row each under S1.

### Pitfall 10: A lazy list is a small tree, and a bounded read has a floor
A SwiftUI `List` of 600 rows gave 90 nodes at depth 16. An eager `VStack` of 600 rows gave 1,215 nodes at depth 8 and a 3.2 s read; `descendants(matching: .any).count` took 5.2 s and `debugDescription` 4.3 s on it. Bounding the read to 4 nodes still took 1.55 s. So S4's fixture needs an eager screen, S6's needs the lazy one, and the spike should never use `count` or `debugDescription` as a cheap check.

### Pitfall 11: The front app is stale just after a switch
Directly after `XCUIDevice.shared.system.open(url)` returned with Safari in front, `activeForegroundApplications` still named the fixture app, and both apps read `runningForeground`. S16's "within a stated time" needs a poll with a deadline, and the row should record the time to the first correct answer. `+[XCTProcessInfoUtilities bundleIdentifierForPID:]` returned `nil` on the simulator: do not build the row on it alone.

### Pitfall 12: Runs that end badly, and paths that move
- When a test run is stopped or crashes, `xcodebuild` starts a diagnose step on its own (`simctl diagnose` here). Pass `-collect-test-diagnostics never`.
- The runner's data container path changed between installs (three different paths today). Resolve it each time (`simctl get_app_container <udid> <id> data`; on a phone use `devicectl`'s domain options, which take the bundle id).
- `requestAuthorization` returned `false` while the settings said authorized. Read `notificationSettings()`.
- `launch()` on a running app terminates it first. Use `activate()` to return to an app without losing its state.
- `zsh` does not split `$PIDS` into words, and `log` is a shell builtin. Use `/usr/bin/log`, and loop over pids with `while read`.

### Pitfall 13: What the simulator cannot say at all
Volume buttons (marked unavailable in the Simulator), battery (-1), lock state, the Local Network alert, the automation banner, Developer Mode, the developer disk image, signing, App Group and Keychain, screen recording in a bare start, heat, and `hw.machine` and `kern.osversion` (the Mac's values). The simulator's `kern.boottime` is the Mac's, so "minutes since restart" is meaningless there. Every such command must answer "not possible on the simulator" by name.

### Pitfall 14: Small facts about the project file
`xcodebuild -list` shows no scheme for a UI-test target: write and share one. `xcodebuild` creates empty workspace folders inside the `.xcodeproj`. With only a Debug configuration, the scheme's `TestAction` must name Debug. Set `selectedDebuggerIdentifier = ""` in the scheme so that a run under `xcodebuild` has no debugger. Keep the team id out of the file and pass `DEVELOPMENT_TEAM` on the command line.

## Code Examples

Each example is condensed from a file that was compiled in Swift 6 mode and run on the simulator today, or run under Node 24.14.1. Where the condensed text differs from the file that ran, the file in `<scratch>` is the reference. All of it was written for this research and copies no outside source.

### The two targets in `project.pbxproj` (the parts that are not boilerplate)

```
// Source: <scratch>/proj1/Spike.xcodeproj/project.pbxproj (builds for simulator and device)
	objectVersion = 77;
...
/* Begin PBXFileSystemSynchronizedRootGroup section */
		F5B000000000000000000D02 /* Runner */ = {
			isa = PBXFileSystemSynchronizedRootGroup;
			path = Runner;
			sourceTree = "<group>";
		};
/* End PBXFileSystemSynchronizedRootGroup section */
...
		F5B000000000000000000A02 /* SpikeRunner */ = {
			isa = PBXNativeTarget;
			buildConfigurationList = F5B000000000000000000E20;
			buildPhases = ( F5B000000000000000000B11 /* Sources */, F5B000000000000000000B12 /* Frameworks */, F5B000000000000000000B13 /* Resources */, );
			buildRules = ( );
			dependencies = ( F5B000000000000000000C02 /* PBXTargetDependency */, );
			fileSystemSynchronizedGroups = ( F5B000000000000000000D02 /* Runner */, );
			name = SpikeRunner;
			productName = SpikeRunner;
			productReference = F5B000000000000000000F02 /* SpikeRunner.xctest */;
			productType = "com.apple.product-type.bundle.ui-testing";
		};
```

### The test, the synchronous helpers and the recording switch

```swift
// Source: <scratch>/proj2/Runner/RunTest.swift and Log.swift
import XCTest

func onMainThread() -> Bool { Thread.isMainThread }                 // not callable directly from async code
func blockThread(seconds: Double) { Thread.sleep(forTimeInterval: seconds) }

final class RunTest: XCTestCase {
    override class func setUp() {
        super.setUp()
        // Runs before the test case starts. On the simulator under xcodebuild this turned recording off.
        UserDefaults.standard.set(true, forKey: "DisableDiagnosticScreenRecordings")
        UserDefaults.standard.set(true, forKey: "DisableDiagnosticScreenshots")
    }

    @MainActor func testRun() async throws {
        let app = XCUIApplication(bundleIdentifier: "com.example.research.spike")
        app.launch()
        let snapshot = try app.snapshot()          // main-actor value: convert before it leaves
        app.buttons["tapButton"].tap()
        _ = snapshot.children.count
    }
}
```

### The Objective-C shim and a three-valued probe

```objc
// Source: <scratch>/proj2/Runner/SpikeTry.m  (SpikeTry.h declares it; Runner-Bridging-Header.h imports SpikeTry.h)
@implementation SpikeTry
+ (NSString *)catching:(void (NS_NOESCAPE ^)(void))block {
    @try { block(); return nil; }
    @catch (NSException *e) { return [NSString stringWithFormat:@"%@: %@", e.name, e.reason]; }
    @catch (id other) { return @"a non-NSException object was thrown"; }
}
@end
```

```swift
// Source: <scratch>/proj2/Runner/Probes.swift
import ObjectiveC

func probe(_ cls: String, _ selector: String, classMethod: Bool = false) -> String {
    guard let c: AnyClass = NSClassFromString(cls) else { return "MISSING-CLASS \(cls)" }
    let s = NSSelectorFromString(selector)
    let found = classMethod ? class_getClassMethod(c, s) != nil : class_getInstanceMethod(c, s) != nil
    return "\(found ? "OK" : "MISSING-SELECTOR") \(classMethod ? "+" : "-")[\(cls) \(selector)]"
}

// The front app (S16), on the main actor.
var answer = ""
let raised = SpikeTry.catching {
    let device = XCUIDevice.shared as NSObject
    guard let ax = device.perform(NSSelectorFromString("accessibilityInterface"))?.takeUnretainedValue() as? NSObject,
          ax.responds(to: NSSelectorFromString("activeForegroundApplications")),
          let apps = ax.perform(NSSelectorFromString("activeForegroundApplications"))?.takeUnretainedValue() as? [NSObject]
    else { answer = "unavailable"; return }
    answer = apps.compactMap { $0.responds(to: NSSelectorFromString("bundleID")) ? $0.value(forKey: "bundleID") as? String : nil }
                 .joined(separator: ",")
}
// raised == nil and answer == "com.example.research.spike" on the simulator, in about 2 ms
```

### The bounded read and a private tap

```swift
// Source: <scratch>/proj2/Runner/Probes.swift  (both run inside SpikeTry.catching in the spike)
let raw = (app as NSObject).perform(NSSelectorFromString("snapshotWithParameters:error:"),
                                    with: ["maxDepth": 4] as NSDictionary, with: nil)?.takeUnretainedValue()
let bounded = raw as? XCUIElementSnapshot          // XCElementSnapshot conforms

typealias InitTouch = @convention(c) (AnyObject, Selector, CGPoint, Double) -> Unmanaged<AnyObject>?
typealias Lift = @convention(c) (AnyObject, Selector, Double) -> Void
typealias InitRecord = @convention(c) (AnyObject, Selector, NSString, Int) -> Unmanaged<AnyObject>?
typealias Synthesize = @convention(c) (AnyObject, Selector, UnsafeMutablePointer<Unmanaged<NSError>?>?) -> Bool

let pathClass = NSClassFromString("XCPointerEventPath") as! NSObject.Type        // guard and probe in real code
let recordClass = NSClassFromString("XCSynthesizedEventRecord") as! NSObject.Type
let mInit = class_getInstanceMethod(pathClass, NSSelectorFromString("initForTouchAtPoint:offset:"))!
let mLift = class_getInstanceMethod(pathClass, NSSelectorFromString("liftUpAtOffset:"))!
let mRecord = class_getInstanceMethod(recordClass, NSSelectorFromString("initWithName:interfaceOrientation:"))!
let mSynth = class_getInstanceMethod(recordClass, NSSelectorFromString("synthesizeWithError:"))!

let path = unsafeBitCast(method_getImplementation(mInit), to: InitTouch.self)(
    pathClass.perform(NSSelectorFromString("alloc"))!.takeUnretainedValue(),
    NSSelectorFromString("initForTouchAtPoint:offset:"), point, 0)!.takeRetainedValue()
unsafeBitCast(method_getImplementation(mLift), to: Lift.self)(path, NSSelectorFromString("liftUpAtOffset:"), 0.05)
let record = unsafeBitCast(method_getImplementation(mRecord), to: InitRecord.self)(
    recordClass.perform(NSSelectorFromString("alloc"))!.takeUnretainedValue(),
    NSSelectorFromString("initWithName:interfaceOrientation:"), "spike tap", 1)!.takeRetainedValue()
_ = (record as? NSObject)?.perform(NSSelectorFromString("addPointerEventPath:"), with: path)
var error: Unmanaged<NSError>?
let ok = unsafeBitCast(method_getImplementation(mSynth), to: Synthesize.self)(record, NSSelectorFromString("synthesizeWithError:"), &error)
// ok == true on the simulator; the fixture's tap count went from 1 to 2
```

A path of several points adds `moveToPoint:atOffset:` (`v40@0:8{CGPoint=dd}16d32`) calls between the first and the lift; that was not run.

### The socket actor

```swift
// Source: <scratch>/proj2/Runner/Wire.swift (trimmed)
import Network
import CryptoKit
import Security

actor Wire {
    private let queue = DispatchSerialQueue(label: "spike.wire")
    nonisolated var unownedExecutor: UnownedSerialExecutor { queue.asUnownedSerialExecutor() }
    private var conn: NWConnection?
    private var ready: CheckedContinuation<String, Never>?

    func connect(host: String, port: UInt16, pinHex: String) async -> String {
        let tls = NWProtocolTLS.Options()
        sec_protocol_options_set_min_tls_protocol_version(tls.securityProtocolOptions, .TLSv12)
        sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { _, trust, complete in
            let secTrust = sec_trust_copy_ref(trust).takeRetainedValue()
            guard let chain = SecTrustCopyCertificateChain(secTrust) as? [SecCertificate], let leaf = chain.first else {
                complete(false); return
            }
            let der = SecCertificateCopyData(leaf) as Data
            complete(SHA256.hash(data: der).map { String(format: "%02x", $0) }.joined() == pinHex)
        }, queue)
        let params = NWParameters(tls: tls)
        let ws = NWProtocolWebSocket.Options()
        ws.autoReplyPing = true
        ws.maximumMessageSize = 8 * 1024 * 1024
        params.defaultProtocolStack.applicationProtocols.insert(ws, at: 0)
        let c = NWConnection(to: .url(URL(string: "wss://\(host):\(port)/spike")!), using: params)
        conn = c
        c.stateUpdateHandler = { [weak self] state in self?.assumeIsolated { $0.onState(state) } }
        return await withCheckedContinuation { k in ready = k; c.start(queue: queue) }
    }

    private func onState(_ state: NWConnection.State) {
        switch state {
        case .ready: ready?.resume(returning: "ready"); ready = nil; receiveNext()
        case .failed(let e): ready?.resume(returning: "failed(\(e))"); ready = nil
        case .waiting(let e): ready?.resume(returning: "waiting(\(e))"); ready = nil; conn?.cancel()   // a wrong pin lands here
        default: break
        }
    }

    private func receiveNext() {
        conn?.receiveMessage { [weak self] data, context, _, error in
            self?.assumeIsolated { $0.onMessage(data, context, error) }
        }
    }

    private func onMessage(_ data: Data?, _ context: NWConnection.ContentContext?, _ error: NWError?) {
        guard error == nil,
              let meta = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata
        else { return }
        switch meta.opcode {
        case .text: break                      // hand the command to the test
        case .close:                           // meta.closeCode is .noStatusReceived for 1013
            if let d = data, d.count >= 2 { _ = (UInt16(d[d.startIndex]) << 8) | UInt16(d[d.startIndex + 1]) }
            return
        default: break                         // .ping and .pong arrive here too
        }
        receiveNext()
    }

    func send(text: String) async -> Bool {
        guard let conn else { return false }
        let ctx = NWConnection.ContentContext(identifier: "text", metadata: [NWProtocolWebSocket.Metadata(opcode: .text)])
        return await withCheckedContinuation { k in
            conn.send(content: Data(text.utf8), contentContext: ctx, isComplete: true,
                      completion: .contentProcessed { k.resume(returning: $0 == nil) })
        }
    }

    func ping() async -> Bool {
        guard let conn else { return false }
        let meta = NWProtocolWebSocket.Metadata(opcode: .ping)
        return await withCheckedContinuation { k in
            meta.setPongHandler(queue) { k.resume(returning: $0 == nil) }
            conn.send(content: Data("ping".utf8), contentContext: NWConnection.ContentContext(identifier: "ping", metadata: [meta]),
                      isComplete: true, completion: .idempotent)
        }
    }
}
```

The trimmed `onState` starts the receive loop from `.ready`; the run version started it after `connect` returned. A ping whose pong never comes leaves `ping()` waiting, so the spike needs its own deadline around it.

### The harness: certificate, handshake, frames

```js
// Source: <scratch>/node/wss-server.mjs (run under Node 24.14.1; only node:tls, node:crypto, node:fs)
import tls from 'node:tls';
import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto';

const tlv = (tag, ...parts) => {
  const body = Buffer.concat(parts);
  const n = body.length;
  let len;
  if (n < 0x80) len = Buffer.from([n]);
  else { const b = []; let r = n; while (r > 0) { b.unshift(r & 0xff); r = Math.floor(r / 256); } len = Buffer.from([0x80 | b.length, ...b]); }
  return Buffer.concat([Buffer.from([tag]), len, body]);
};
const two = (v) => String(v).padStart(2, '0');
const utc = (d) => tlv(0x17, Buffer.from(`${two(d.getUTCFullYear() % 100)}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}Z`, 'ascii'));

function selfSigned() {                       // same steps as mcp/src/phone/self-signed.ts
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const alg = tlv(0x30, tlv(0x06, Buffer.from([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02])));      // ecdsa-with-SHA256
  const name = tlv(0x30, tlv(0x31, tlv(0x30, tlv(0x06, Buffer.from([0x55, 0x04, 0x03])), tlv(0x0c, Buffer.from('fsb-spike', 'utf8')))));
  const serial = randomBytes(16); serial[0] = (serial[0] & 0x7f) | 0x40;
  const now = Date.now();
  const tbs = tlv(0x30, tlv(0x02, serial), alg, name, tlv(0x30, utc(new Date(now - 864e5)), utc(new Date(now + 30 * 864e5))), name,
    publicKey.export({ type: 'spki', format: 'der' }));
  const der = tlv(0x30, tbs, alg, tlv(0x03, Buffer.from([0]), sign('sha256', tbs, privateKey)));
  const cert = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), cert };
}
const { key, cert } = selfSigned();
const pin = createHash('sha256').update(new X509Certificate(cert).raw).digest('hex');     // base64url in the spike

const frame = (opcode, payload = Buffer.alloc(0)) => {                                    // server frames are not masked
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, payload]);
};

tls.createServer({ key, cert, minVersion: 'TLSv1.2' }, (sock) => {
  let buf = Buffer.alloc(0), open = false;
  sock.on('error', () => {});
  sock.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    if (!open) {
      const end = buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      const m = /sec-websocket-key:\s*(\S+)/i.exec(buf.subarray(0, end).toString('latin1'));
      buf = buf.subarray(end + 4);
      if (!m) { sock.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
      const accept = createHash('sha1').update(m[1] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      open = true;
    }
    for (;;) {
      if (buf.length < 2) return;
      const opcode = buf[0] & 0x0f, masked = (buf[1] & 0x80) !== 0;
      let n = buf[1] & 0x7f, off = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); off = 4; }
      else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); off = 10; }
      const need = off + (masked ? 4 : 0) + n;
      if (buf.length < need) return;
      let payload = buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) { const k = buf.subarray(off, off + 4); payload = Buffer.from(payload.map((b, i) => b ^ k[i % 4])); }
      buf = buf.subarray(need);
      if (opcode === 0x1) sock.write(frame(0x1, Buffer.from(`echo:${payload.toString('utf8')}`)));
      else if (opcode === 0x9) sock.write(frame(0xA, payload));                 // ping -> pong
      else if (opcode === 0x8) { sock.write(frame(0x8, payload.subarray(0, 2))); sock.end(); }
    }
  });
}).listen(18443, '0.0.0.0');
```

This server does not handle fragmented messages (continuation frames). Apple's client sent its short texts (5 to 10 characters) unfragmented; whether it fragments large sends was not tested, so the spike's server should either reassemble or reject a frame without FIN by name.

### The rehearsal on the simulator

```bash
# Source: commands run today. <dd> is a derived-data folder under .context/
xcrun simctl boot <udid> && xcrun simctl bootstatus <udid> -b
xcodebuild build-for-testing -project Spike.xcodeproj -scheme SpikeRunner \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath <dd>
TEST_RUNNER_SPIKE_PIN=<pin> TEST_RUNNER_SPIKE_LAN=<mac lan address> TEST_RUNNER_SPIKE_MODE=wire \
  xcodebuild test-without-building -xctestrun <dd>/Build/Products/SpikeRunner_iphonesimulator27.3-arm64-x86_64.xctestrun \
  -destination 'platform=iOS Simulator,id=<udid>' -resultBundlePath <path> -collect-test-diagnostics never
# bare start
xcrun simctl install <udid> <dd>/Build/Products/Debug-iphonesimulator/SpikeApp.app
xcrun simctl install <udid> <dd>/Build/Products/Debug-iphonesimulator/SpikeRunner-Runner.app
PF=/Applications/Xcode.app/Contents/Developer/Platforms/iPhoneSimulator.platform/Developer
SIMCTL_CHILD_DYLD_FRAMEWORK_PATH=$PF/Library/Frameworks SIMCTL_CHILD_DYLD_LIBRARY_PATH=$PF/usr/lib SIMCTL_CHILD_SPIKE_MODE=bare \
  xcrun simctl launch --console-pty --terminate-running-process <udid> com.example.research.spike.runner.xctrunner
cat "$(xcrun simctl get_app_container <udid> com.example.research.spike.runner.xctrunner data)/Documents/spike-log.txt"
xcrun simctl uninstall <udid> com.example.research.spike.runner.xctrunner && xcrun simctl shutdown <udid>
```

## State of the Art

| Old approach | Current approach | When changed | Impact |
|--------------|------------------|--------------|--------|
| A `PBXFileReference` and `PBXBuildFile` per source file | `PBXFileSystemSynchronizedRootGroup`, `objectVersion = 77` | Introduced with Xcode 16 `[ASSUMED]`; what Xcode 27.3 accepts `[VERIFIED: simulator]` | A hand-written project file is practical and never changes when files are added |
| Bundling the XCTest frameworks in the runner, then deleting some of them by script (the practice `ios/.planning/research/STACK.md` describes for other runners) | `SKIP_COPYING_TEST_FRAMEWORKS` resolves to `YES` by default; the host carries none | True in Xcode 27.3 `[VERIFIED: SDK]`; when the default changed is not known | No delete step. The runner depends on the developer disk image's copies, so private names must be probed at run time |
| Screenshots as XCTest's automatic attachments | Screen recording (`PreferredScreenCaptureFormat = screenRecording`) | True in Xcode 27.3 `[VERIFIED: SDK]` | Storage growth on long runs (S2); turn it off |
| `ios-deploy`, `idevice*` tools | `xcrun devicectl` | `[ASSUMED]` Xcode 15 | No extra tool |
| Strict-concurrency warnings as a setting | Swift 6 language mode with `SWIFT_DEFAULT_ACTOR_ISOLATION` per target | `[VERIFIED: simulator]` for the settings used | Faults show at compile time, as D-03 wants |

**Corrections to the project research, from today's checks:**
- `STACK.md` "The runner's Info.plist and entitlements": the host's plist is a binary plist only as a template inside Xcode; the built product's is XML.
- `STACK.md`: the `.xctrunner` suffix was marked from the web at medium confidence. It is confirmed by a build here.
- `STACK.md`: `SKIP_COPYING_TEST_FRAMEWORKS` was "unset until Phase 1 decides". Xcode 27.3 already resolves it to `YES`.
- `STACK.md`: "the built runner may keep 17.0" was reasoned at low confidence. Confirmed for both SDKs.
- `PITFALLS.md` Pitfall 18: XCTest's built-in interruption handler was "recalled". The symbol `+[XCUIInterruptionMonitor defaultInterruptionHandler_iOS_watchOS]` exists in 27.3.
- `PITFALLS.md` Pitfall 7 ("the scheme setting does not reach an icon start") is consistent with what was read here: the bare start's configuration is synthesized, and it says `screenRecording` with `keepAlways`.
- `01-CONTEXT.md` "Reusable Assets": `../mcp/node_modules/ws` is not installed on this checkout.

## Assumptions Log

Everything here is unverified until the phone half, or rests on training knowledge. None may become a locked decision without the owner or a device result.

| # | Claim | Section | Risk if wrong |
|---|-------|---------|---------------|
| A1 | `devicectl`'s verbs behave on the owner's iPhone as their help text says: install, start by bundle id over Wi-Fi, pass environment, copy a file out of the `<id>.xctrunner` app's data container, restart | Q8 | The runbook's steps fail in the first sitting. D-09's file fetch has no route |
| A2 | On a phone, the default build (no frameworks bundled) started from its icon finds XCTest through the developer disk image. If the image is not mounted it fails in `dyld`, as on the simulator | Q1, Q2, Pitfall 9 | S1 fails for a reason that is a build choice. Mitigation: take one S1 row with `SKIP_COPYING_TEST_FRAMEWORKS=NO` |
| A3 | The runner stays alive in the background after the host's background task ends | Q2 | S2 fails: a stop rule |
| A4 | The private classes and selectors on the phone's developer disk image match Xcode 27.3's copies | Q4 | Probes report them missing; rows fall back to public calls, which D-17 already allows |
| A5 | The `DisableDiagnosticScreenRecordings` default stops recording on a phone, in an icon start too; and the synthesized `keepAlways` policy applies there | Q4, Pitfall 6 | Storage fills during S2's eight hours |
| A6 | The automation session can be closed and reopened by invalidating and re-initiating the daemon session; `registerInvalidationHandler:` fires when both volume buttons are held | Q4 | S3's "close and reopen" has no method and reads "Not checked" or "no call found" |
| A7 | Automatic signing on the paid team grants an App Group and a Keychain group to the App ID `<runner id>.xctrunner` when `CODE_SIGN_ENTITLEMENTS` is set on the UI-test target | Q7 | S12 falls to the post-build edit, then to loopback (D-24) |
| A8 | The Local Network alert appears for the runner on first connect to the Mac's LAN address, shows the template's text "Access is necessary for automated testing.", and the connection sits in `.waiting` until it is allowed | Q5, Pitfall 8 | S13's alert step is described wrongly in the runbook |
| A9 | The harness as written runs unchanged on Node 20, and Node 20 has no unflagged global `WebSocket` | Q5, Pitfall 3 | A Phase 3 CI job fails on first run |
| A10 | `ContinuousClock` keeps counting while the phone sleeps and `ProcessInfo.systemUptime` may not | Q9 | S2's elapsed times are short by the sleep time |
| A11 | On a phone `hw.machine` gives the model identifier and `kern.boottime` and the `P_TRACED` read are allowed in the runner's sandbox | Q9 | D-12's model, restart and debugger fields must come from `devicectl device info details` and the owner |
| A12 | The battery level moves in steps too coarse for one idle hour | Q9 | S14's idle number needs a longer window or the owner's reading |
| A13 | Notifications from the runner behave on a phone as on the simulator, including the banner's identifier `NotificationShortLookView` and delivery to a background runner; and they work with the phone locked | Q6 | S11 changes; approvals move into the app (D-36) |
| A14 | The menu names for adding an Apple ID and making a certificate in Xcode 27.3, and the trust steps on the phone | Q8 | The runbook's wording is off; the owner finds the screens anyway |
| A15 | `log collect --device-udid` works for a phone paired over Wi-Fi, and the `eventMessage CONTAINS` predicate finds typed text if it was logged | Q8 | D-22's marker search needs a cable or Console.app |
| A16 | A host app whose `Info.plist` was edited after the build and signed again with the owner's identity and the build's `.xcent` installs and starts; after "Open" is pressed, the runner runs its test | Q7, Pitfall 8 | The link start of D-19 and the link route of D-28 read "Not checked" |
| A17 | Xcode 16 introduced synchronized folders, and `devicectl` arrived with Xcode 15 | State of the Art | None for this phase: both exist in 27.3 |

Simulator timings (reads, taps, typing, screenshots) are not assumptions about the phone at all. They are only proof that the code path runs.

## Open Questions

1. **How the Mac's address and the certificate hash reach a runner started from its icon.**
   - What we know: under `xcodebuild` and `simctl`, environment variables reach the test. An icon start has no environment. D-28 says they reach the runner "at build time".
   - What is unclear: the carrier. A generated Swift file works by construction. A JSON file in the synchronized `Runner/` folder would need to be copied into the `.xctest` bundle as a resource, and that was not tested (only that a `.entitlements` file is not copied).
   - Recommendation: have the harness write a small generated Swift source (ignored by git) before the build, and read it as a constant.

2. **How the runner would read a link's payload.**
   - What we know: the host's scene delegate is Apple's `_XCTRunnerAppDelegate`. The link start needs a post-build edit (Pitfall 8) and raises "Open in ...?".
   - What is unclear: whether test code can receive the URL at all, at launch or while running.
   - Recommendation: in Phase 1 record only whether a link starts the runner. Prefer shared state for D-28 if S12 passes, as D-28 already orders.

3. **Where the 1.5 s floor of the bounded read comes from.**
   - What we know: on the eager 600-row screen, 4 nodes took 1.55 s and 1,215 nodes took 3.2 s.
   - What is unclear: whether the floor is the app's accessibility work or XCTest's, and whether a phone has it.
   - Recommendation: S4 records both reads with `maxDepth` at 4, 12 and unbounded, so the floor is visible in the table.

4. **Whether a Release build is wanted for "the shape it will ship" (D-13).**
   - What we know: the proven project has only Debug. The product's runner will be development-signed either way.
   - Recommendation: keep Debug only in the spike and write the configuration into each result.

5. **Where the results file lives.**
   - What we know: D-07 and D-11 need one results file that `MEASUREMENTS.md` is rendered from. Simulator rows must never satisfy a requirement (D-14).
   - Recommendation: device results checked in under `ios/spike/results/`; simulator results written under `.context/` and never checked in, so a simulator row cannot reach the table by accident. The renderer's test should prove that a row labelled simulator renders as "Not checked" for the requirement.

6. **What "close and reopen the automation session" means in a command (S3).** See A6. If no call is found on the phone, the row's honest answer is "no call found", not "Not checked".

7. **The `requestAuthorization` boolean.** It was `false` once while the settings said authorized. Whether that repeats on a phone is unknown; the spike reads the settings either way.

## Environment Availability

Probed on this Mac on 2026-12-28.

| Dependency | Required by | Available | Version | Fallback |
|------------|-------------|-----------|---------|----------|
| Xcode | everything on the Swift side | yes | 27.3 (27C47) | - |
| iPhoneOS and iPhoneSimulator SDKs | builds | yes | 27.3 | - |
| iOS simulator runtime | the rehearsal | yes | 27.3 (24C64); devices include iPhone 17, iPhone 18 Pro | - |
| Swift | builds | yes | 6.4.4 | - |
| macOS | host | yes | 27.2.1 (26B131), 16 cores | - |
| Node | harness, tests | yes, but not the CI version | 24.14.1 at `/opt/homebrew/bin/node` | Keep to Node 20's API surface by rule |
| Node 20 | "Node 20 rules" (D-10, D-32) | **no** | - | None on this Mac. First real run is Phase 3's CI |
| `mcp/node_modules/ws` | D-10's fallback | **no** | pinned 8.23.0, not installed | Hand-written server (proven) |
| `tsx` | importing `mcp/src/phone/*.ts` | **no** | - | Plain-JS copy of the certificate steps |
| `openssl` | not needed | yes | 4.0.3 (Homebrew) | - |
| `xcrun devicectl` | phone half | yes | 699.4 | - |
| `xcrun simctl` | the rehearsal | yes | with Xcode 27.3 | - |
| `/usr/bin/log` | D-22's marker search | yes | macOS 27.2.1 | Console.app |
| Code signing identity | phone half | **no** (0 identities, per `STATE.md`) | - | None. Needs the owner (O3) |
| The owner's iPhone, Developer Mode, pairing | phone half | not checked, by rule | - | None. Needs the owner (O1) |
| Free disk space | builds | yes | 147 GiB free | - |

**Missing dependencies with no fallback:** a signing identity and the phone. Both are the owner's, and both block only the phone half.

**Missing dependencies with fallback:** `ws` (hand-written server), `tsx` (own copy), Node 20 (rule now, CI later).

Other sessions share this Mac. Load averages ran from 4 to 73 during the day, and a clean simulator build took 6 s at the low end and 26 s at the high end. Timing assertions in tests must not depend on the Mac being idle.

## Validation Architecture

`workflow.nyquist_validation` is `true` in `ios/.planning/config.json`. The phase has two kinds of check, and they must never be confused: automated checks on the Mac, which prove the spike is sound, and numbered checks on the owner's iPhone, which are the only things that answer a requirement.

### Test Framework

| Property | Value |
|----------|-------|
| Framework | `node:test` with `node:assert/strict` (built into Node; the model is `android/spike/test/*.test.mjs`), plus `xcodebuild` builds and one simulator run |
| Config file | none |
| Quick run command | `node ios/spike/check.mjs && node --test ios/spike/test/*.test.mjs` (from the repository root) |
| Full suite command | the quick run, then M3 to M9 below |

Nothing is added to the root `npm test` chain in this phase (D-33), so `REFINEMENT_ROOT_TEST_COMMANDS` is not touched.

### Automated checks on the Mac

Durations are from today's throwaway equivalents on this Mac, under a load that varied widely; where no equivalent was run it says so. Paths are the planned ones.

| # | What it proves | Command | Measured |
|---|----------------|---------|----------|
| M1 | Nothing under `ios/` outside `spike/` names the spike (D-33) | `node ios/spike/check.mjs` (exit 0); its test plants an import in a temporary root and expects exit 1 | 0.1 s (`node android/spike/check.mjs`) |
| M2 | Harness, renderer and import check behave: handshake, masked frames, ping and pong, a 1013 close, the pin printed is the SHA-256 of the certificate's DER, each answer appended as one JSON line with every D-12 field, 17 rows render as "Not checked" from an empty file, a simulator row never fills a requirement | `node --test ios/spike/test/*.test.mjs` | 0.4 s for two of the Android spike's files; the new files were not run |
| M3 | The project file is well formed, has two targets and a shared runner scheme, and carries no team id | `plutil -lint ios/spike/FSBSpike.xcodeproj/project.pbxproj && xcodebuild -list -project ios/spike/FSBSpike.xcodeproj` and a `grep` that fails on `DEVELOPMENT_TEAM` | not timed; a few seconds |
| M4 | It builds for the simulator in Swift 6 mode | `xcodebuild build-for-testing -project ios/spike/FSBSpike.xcodeproj -scheme FSBSpikeRunner -destination 'generic/platform=iOS Simulator' -derivedDataPath .context/tmp/ios/spike-dd-sim` | 6 to 26 s clean; 2 to 3 s incremental |
| M5 | It builds for a device with signing off (D-32) | the same with `-destination 'generic/platform=iOS'`, another derived-data path, and `CODE_SIGNING_ALLOWED=NO` | 6 to 11 s clean |
| M6 | The products have the expected shape: host id ends in `.xctrunner`, the `.xctest` bundle's `MinimumOSVersion` is 26.0, the bundle's `CFBundleVersion` is the build id, `Frameworks/` is absent (or present, for the embedded variant) | `plutil -p` on the two `Info.plist` files; `test ! -d .../Frameworks` | under 1 s |
| M7 | The whole command set runs on the simulator: every command returns a value or a named "not possible on the simulator", every line is labelled simulator, and the runner's own file in its container matches what the harness received | boot the simulator, start the harness, then `TEST_RUNNER_...=... xcodebuild test-without-building -xctestrun <M4's .xctestrun> -destination 'platform=iOS Simulator,id=<udid>' -resultBundlePath .context/... -collect-test-diagnostics never`; then a Node assertion over the results file | boot 3.5 s plus up to 42 s; today's four command sets took 12 s, 17 s, about 30 s and 41 s |
| M8 | The runner starts with no Xcode attached and reports a bare start (Pattern 4) | `xcrun simctl install` twice, then `SIMCTL_CHILD_DYLD_FRAMEWORK_PATH=... SIMCTL_CHILD_DYLD_LIBRARY_PATH=... xcrun simctl launch ...` and a Node assertion that a line with `sessionIdentifier` null arrived | install 0.3 s each; the run about 25 s |
| M9 | `MEASUREMENTS.md` is what the renderer produces and nothing else | `node ios/spike/harness/render.mjs --check` (re-render to memory and compare with the file; exit 1 on any difference) | not run; under 1 s expected |

M7 and M8 boot a simulator. Shut down only the simulator the check booted, and uninstall the two apps afterwards.

### Device checks (only the owner's iPhone can pass these)

Each is a row or part of a row in `MEASUREMENTS.md`, taken with the D-12 fields. None can be passed by a simulator, by a build, or by a test on the Mac. Until taken, each reads "Not checked" and has an open line in `ios/DEVICE-GAP.md`.

| # | Requirement | The check |
|---|-------------|-----------|
| P0 | RD-SPIKE | The signed spike installs on the iPhone and its results file comes back with `devicectl device copy from` |
| P1 | DT-S01 | Five starts recorded separately (D-19): icon on the shipped-shape build, icon on an Xcode-installed build, `devicectl` over Wi-Fi, a link, alive after the first move to the background. The route for the pairing code (D-28) |
| P2 | DT-S02 | Alive and answering through cable removal, switches, lock and unlock, Low Power Mode and eight hours; free space and container size before and after |
| P3 | DT-S03 | The banner; the phone used by hand under it; session closed and reopened ten times; both volume buttons |
| P4 | DT-S04 | Read time (median, 90th percentile) and projected size on the ten apps of D-31, public and private |
| P5 | DT-S05 | Web content in the tree: Safari and a web view inside an app |
| P6 | DT-S06 | The same key for the same row after scroll-and-return |
| P7 | DT-S07 | 20 of 20 for each gesture and button (D-21); a path of several points; the other keys |
| P8 | DT-S08 | Four field kinds by four scripts by each method, within ten minutes of a restart and more than thirty minutes after; the secure-field marker searched for in the log |
| P9 | DT-S09 | Screenshot cost against a full read |
| P10 | DT-S10 | What is readable when locked; wake; the lock signal |
| P11 | DT-S11 | Notification with two actions, the thread, during an XCUITest call, stale notification, own notification in the tree; the owner's four timings |
| P12 | DT-S12 | Signed with an App Group and a Keychain group; a file and a key shared both ways; again after a re-sign; free Apple ID if O4 says so; loopback if sharing fails |
| P13 | DT-S13 | The Local Network alert; the socket held for hours with a ping every 25 s |
| P14 | DT-S14 | Battery per hour idle and under the ten-minute loop; heat |
| P15 | DT-S15 | Steps and time back after a restart; remount with no cable; "Pair with app"; link start |
| P16 | DT-S16 | The right front app in 50 of 50 switches; the launch call; any list of apps; probe cost at 50, 200 and 500 ids |
| P17 | DT-S17 | System alerts, permission prompts, share sheet, Control Center, Notification Center, keyboard: read and touched |
| P18 | DT-GO | The owner's written go or no-go against the stop rules (S1, S2, S7, S8, S16) |

### Phase Requirements → Test Map

| Req ID | Behaviour | Test type | Automated command (Mac half) | File exists? |
|--------|-----------|-----------|------------------------------|--------------|
| RD-SPIKE | Import ban holds; table has one row per question; gaps read "Not checked" | unit + device | M1, M2, M9; then P0 | no, Wave 0 |
| DT-S01 | Start methods | device | M8 rehearses a bare start only (not evidence); P1 | no, Wave 0 |
| DT-S02 | Survival and storage | device | M7 runs the free-space and container-size commands (not evidence); P2 | no, Wave 0 |
| DT-S03 | Banner and session | device, by a person | none beyond M7's probe of the session selectors; P3 | no, Wave 0 |
| DT-S04 | Read time and size | device | M2 tests the median and percentile arithmetic; M7 runs both reads on the fixture; P4 | no, Wave 0 |
| DT-S05 | Web content | device | M7 runs the read on the fixture's web view; P5 | no, Wave 0 |
| DT-S06 | Stable key | device | M2 tests the key function; M7 runs scroll-and-return on the fixture; P6 | no, Wave 0 |
| DT-S07 | Acting | device | M7 runs each gesture against the fixture and compares the fixture's counters; P7 | no, Wave 0 |
| DT-S08 | Typing | device | M7 types the four scripts into the four fields and compares length and checksum; P8 | no, Wave 0 |
| DT-S09 | Screenshot cost | device | M7; P9 | no, Wave 0 |
| DT-S10 | Locked phone | device, by a person | M7 must return "not possible on the simulator"; P10 | no, Wave 0 |
| DT-S11 | Notification approval | device, by a person for timings | M7 runs the two-action flow through SpringBoard; P11 | no, Wave 0 |
| DT-S12 | Shared group | device | M5 proves the entitlements file is in the build; M7 must return "not possible on the simulator"; P12 | no, Wave 0 |
| DT-S13 | Local Network and hold | device | M2 tests the server; M7 connects with the right and the wrong pin and exchanges pings; P13 | no, Wave 0 |
| DT-S14 | Battery and heat | device | M7 must return "not possible on the simulator" for battery; P14 | no, Wave 0 |
| DT-S15 | After a restart | device, by a person | none; P15 | n/a |
| DT-S16 | Front app | device | M7 runs the switch loop among the fixture, Safari and SpringBoard; P16 | no, Wave 0 |
| DT-S17 | System surfaces | device | M7 reads and presses a permission alert and a banner; P17 | no, Wave 0 |
| DT-GO | Go or no-go | manual only: the owner decides (D-35 to D-38) | none; P18 | n/a |

### Sampling Rate

- **After every task:** `node ios/spike/check.mjs && node --test ios/spike/test/*.test.mjs` (M1, M2). Add M3 if the project file or scheme changed, and M4 if any Swift or Objective-C file changed.
- **After every plan:** M1 to M6, then M7. Add M8 if the start path, the build settings or the runner's entry changed. M9 whenever the results file or the renderer changed.
- **Before phase verification, Mac half (D-32):** M1 to M9 all green in one pass; `MEASUREMENTS.md` shows seventeen "Not checked" rows; `ios/DEVICE-GAP.md` lists P0 to P18 as open; `git status` shows no change outside `ios/`.
- **Before phase verification, phone half:** every P row has a result line with all D-12 fields or reads "Not checked" with a reason, M9 is green on the final results file, and P18 is written by the owner. `/gsd:verify-work` must not treat any M check as closing a P row.

### Wave 0 Gaps

Nothing exists yet under `ios/spike/`. Before any measuring code:

- [ ] `ios/spike/check.mjs` and `ios/spike/test/check.test.mjs` (plants an import): RD-SPIKE
- [ ] `ios/spike/harness/cert.mjs`, `wss.mjs` and `ios/spike/test/wss.test.mjs` (a `node:tls` client; handshake, frames, ping, 1013): DT-S13, D-08
- [ ] `ios/spike/harness/render.mjs` and `ios/spike/test/render.test.mjs` (seventeen "Not checked" rows; simulator rows never count; `--check`): RD-SPIKE, D-11, D-14
- [ ] `ios/spike/harness/run.mjs` and `ios/spike/test/results.test.mjs` (D-12 fields on every line; median and 90th percentile): D-07, D-12
- [ ] `ios/spike/FSBSpike.xcodeproj` with its shared scheme, and the two source folders with one file each, so M3 to M6 can run from the first plan
- [ ] `ios/DEVICE-GAP.md` with an id column and a status column (D-15)
- [ ] Framework install: none

## Security Domain

`security_enforcement` is not disabled in `ios/.planning/config.json`, so this section applies. The spike is throwaway, but it is a process that can read and press anything on the owner's phone, so the controls below are real.

### Applicable ASVS Categories

| ASVS category | Applies | Standard control |
|---------------|---------|------------------|
| V2 Authentication | partly | The runner authenticates the Mac by the pinned leaf hash (D-08). The harness should also ask the runner for a one-time token made at build time, so that another machine on the Wi-Fi cannot feed false answers into the results file |
| V3 Session Management | no | One socket, one run; no accounts |
| V4 Access Control | yes | The runner accepts a fixed list of command names. No command takes a bundle id or a URL from the socket except in the rows that need one (S4, S7, S16), and those are limited to the apps of D-31 |
| V5 Input Validation | yes | Commands are decoded with `Codable` into a closed enum; unknown names are answered by name and not executed. The harness parses frames with length checks and a size limit |
| V6 Cryptography | yes | Nothing hand-written: TLS by Network.framework and `node:tls`, SHA-256 by CryptoKit and `node:crypto`, keys and signature by `node:crypto`. Only DER wrapping is by hand |
| V8 Data Protection | yes | See the threat table: results hold counts and times, not screen content |
| V9 Communications | yes | TLS 1.2 or later with a pinned leaf; the runner never listens (D-07); the plain socket of D-08 is for isolating a fault and must not carry results |
| V14 Configuration | yes | No team id, no private key and no device identifier in the repository |

### Known Threat Patterns for this spike

| Pattern | STRIDE | Standard mitigation |
|---------|--------|---------------------|
| Another machine on the Wi-Fi poses as the harness and drives the phone | Spoofing, Elevation | The pin. A wrong pin was refused on the simulator today (`.waiting(-9808)`); the client must treat `.waiting` as a refusal and stop |
| Another machine connects to the harness and writes false results | Spoofing, Tampering | A build-time token in the first frame; bind the server to one address and only for the length of a sitting; the runner's own file in its container (D-09) is the second witness |
| Results or logs carry the owner's private screen content. S4 reads Messages, Mail and Photos | Information disclosure | Store node counts, depths, byte sizes and durations only. Never store labels, values, snapshots or screenshots from apps other than the fixture. `MEASUREMENTS.md` and the results file are checked in, so a test should fail on any result line holding a field outside an allowed list |
| A real secret typed into the secure field reaches the device log | Information disclosure | Type a random marker, never a real secret (D-22), and search the log for it. Try `shouldRedact` on the private route |
| The throwaway certificate's private key is checked in | Information disclosure | Make it in memory or under `.context/` at each harness start; the hash is not secret |
| The spike is left on the phone after the phase, able to press anything | Elevation of privilege | It only dials an address fixed at build time and trusts one certificate hash; the runbook ends with `devicectl device uninstall app` for both bundle ids |
| XCTest's built-in handler presses a system alert's button without being asked (S17, `PITFALLS.md` Pitfall 18) | Elevation of privilege | S17 measures it; `setDoesNotHandleUIInterruptions:` exists as the candidate switch |
| The host's `Info.plist` allows arbitrary loads and carries fifty usage descriptions | Information disclosure | It is Apple's template and cannot be changed by the build (Pitfall 8). Record it; the runner requests none of those permissions except notifications and Local Network |
| A team id or a registered App ID appears without the owner's consent | Repudiation | Pass `DEVELOPMENT_TEAM` on the command line in the phone half only, after O3 and O9 |

## Project Constraints (from AGENTS.md)

There is no `CLAUDE.md` in the working directory. The directives below come from `ios/AGENTS.md` (which wins inside `ios/`), the repository's `AGENTS.md`, and the owner's global rule on commits. The planner should treat them as locked.

**From `ios/AGENTS.md`**
- Never install on, start anything on, or otherwise touch the owner's iPhone unless asked. The Mac half touches no phone (also D-34).
- No outside library. Ask the owner before adding a library or copying outside code. iCTRL is read for techniques only.
- No project generator (XcodeGen, Tuist): the Xcode project is checked in and written by hand.
- No WebDriverAgent, Appium or Maestro as a dependency.
- The pinned socket is `NWConnection` with `NWProtocolWebSocket` and a TLS verify block, not `URLSession`. The runner dials out and never listens on the network.
- A private Apple call is allowed only where a public call cannot do the job; each sits behind a check that names what is missing and has a fallback.
- App Group and Keychain group ids are not written into the code: they are written at signing for the signer's team and read at run time. In the spike, use `$(AppIdentifierPrefix)` in the entitlements file and read ids from the bundle or a build-time constant.
- Development signing only; the owner's team signs the owner's own phones. Sideload only.
- Swift 6 language mode; the UI-test target keeps `nonisolated` default isolation; deployment target iOS 26.0; Xcode 27.3.
- Every phase ends with numbered checks on a real iPhone. A simulator pass is not device evidence. Never run two device plans at once.
- Tests are written beside the code. Nyquist and the verifier; no TDD gate. Deep code review after the phase.
- No emoji in code, logs, copy or docs.
- Planning docs are committed. No Co-Authored-By trailer, ever.
- Run GSD with `ios/` as the working directory.
- When `spike/` and `DEVICE-GAP.md` land, add them to the "What lives where" table, and add each working command to "Commands", in the same change.

**From the repository's `AGENTS.md`**
- CI runs Node 20: no Node 22+ APIs in scripts or tests.
- A new `npm test` command must be added to the chain exactly once and mirrored in `REFINEMENT_ROOT_TEST_COMMANDS`. D-33 adds none in this phase, so neither file is touched.
- Many tests pin exact source text. Before editing any shipped file outside `ios/`, find its pins with `grep -rl "<file name>" tests/`. This phase should need no such edit.
- `npm test` binds port 7226 in one suite. The spike's harness must pick another port (18443 was free today) and must not use 7225, 7226 or 7227.
- UI rules (tokens, `npm run test:design`) apply to shipped surfaces. The fixture app is not one (D-06), but it still uses no emoji.
- Collect commits into one push: a new push cancels the CI run before it.

**From the owner's global instructions**
- Never add a "Co-Authored-By" line or any AI attribution to commits, pull requests or pushes.

**Working habits that today's session confirmed**
- Other sessions share this Mac: never stop processes by name pattern; stop only what you started, by pid; shut down only the simulator you booted.
- Scratch goes under `.context/tmp/ios/` (ignored by git), never `/tmp` for anything to keep.

## Sources

### Primary (HIGH confidence): this Mac, today
- Xcode 27.3 (27C47) SDK headers: `XCUIAutomation.framework/Headers`, `XCTest.framework/Headers` (iPhoneOS platform). Public names and isolation in Q2 and Q3.
- `otool -arch arm64 -ov`, `nm -U`, `strings -a` on `XCUIAutomation`, `XCTestCore`, `XCTAutomationSupport`, `XCTest`, `XCTestSupport` (both platforms) and on `XCTRunner`. Dumps in `<scratch>/dump/`. Private names in Q4.
- Builds and runs of the throwaway projects `<scratch>/proj1` to `proj5` on the iPhone 17 simulator, iOS 27.3 (24C64), and device builds with signing off. Logs in `<scratch>/*.log`. Q1, Q2, Q5, Q6, Q7, Q9.
- `xcodebuild -showBuildSettings`, `xcodebuild -help`, `xcrun devicectl ... --help` (pages in `<scratch>/devicectl/`), `xcrun simctl help`, `/usr/bin/log help collect`. Q1, Q8.
- Repository files: `mcp/package.json`, `mcp/src/phone/self-signed.ts`, `mcp/src/phone/lan-identity.ts`, `android/scripts/check-lan-interop.mjs`, `android/spike/check.mjs`, `android/spike/test/*.test.mjs`, `safari/FSB/FSB.xcodeproj/project.pbxproj`, `.gitignore`.

### Secondary (MEDIUM confidence): the project research, written 2026-12-28
- `ios/.planning/research/SUMMARY.md`, `STACK.md`, `PITFALLS.md`, `ARCHITECTURE.md`, and `ios/.planning/sources/architecture.md`. These hold the web research (Apple's documentation and release notes, other runners' practice). Not repeated here; cited where used.
- `ios/.planning/phases/01-device-test/01-CONTEXT.md`, `ios/.planning/REQUIREMENTS.md`, `ios/.planning/ROADMAP.md`, `ios/.planning/STATE.md`.

### Tertiary (LOW confidence)
- Training knowledge, used only where tagged `[ASSUMED]` and listed in the Assumptions Log.

No web request was made in this session, and no tool, package or library was installed.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. No package; every tool was run here.
- Architecture (project shape, test form, socket actor, shim, harness): HIGH for the Mac half. Built and run today.
- Private call names: HIGH that they exist in Xcode 27.3; LOW that the phone's developer disk image matches.
- Pitfalls: HIGH. Each was met today, except where it says otherwise.
- Phone half (signing, entitlements, icon start, survival, Local Network, battery, lock): LOW. Nothing could be tried.

**State left on this Mac:** the iPhone 17 simulator that was booted for this work (`700A772B-8903-40F2-9E60-54EA6C3DDA6D`) was shut down again and the two throwaway apps were uninstalled from it. The Node server started for Q5 was stopped by pid. No tracked file was edited. Nothing was signed with a team, no App ID was registered, no account was signed in to, and no phone was contacted.

**Scratch worth keeping** (ignored by git): `.context/tmp/ios/research-01/ at the repository root` holds `proj1/` (the minimal project), `proj2/` (all experiments), `proj3/` (entitlements), `proj4/` (no empty phases), `proj5/` (script phase and embedded frameworks), `node/wss-server.mjs`, `dump/` (method indexes), `devicectl/` (help pages), `tools/objc_index.py` and the run logs. Derived data was deleted.

**Research date:** 2026-12-28
**Valid until:** 2027-01-27 for the Mac half, or until Xcode is updated, whichever is first. The private names should be re-read after any Xcode update.
