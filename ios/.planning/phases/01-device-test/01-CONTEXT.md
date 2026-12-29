# Phase 1: Device test - Context

**Gathered:** 2026-12-28
**Status:** Ready for planning

<domain>
## Phase Boundary

A throwaway runner and a throwaway fixture app, both under `ios/spike/`, answer the seventeen questions S1 to S17 on the owner's own iPhone. The answers go into `ios/spike/MEASUREMENTS.md`, one row per question, each an answer or an explicit "Not checked". A written go or no-go follows the stop rules in DT-GO, and the owner decides before Phase 2 starts.

The phase has two halves that are never in flight together:

- **Mac half, no phone.** Build the spike, run it on the iOS 27.3 simulator to shake out the code, build it for a device with signing off, write the measurement tooling and the owner's runbook. It ends at a stop for the owner.
- **Phone half, the owner's iPhone.** It starts only when the owner says the phone is ready. It fills the table, and ends in the go or no-go.

This phase does not build the product. It writes no server code, no `FSBPhoneCore`, no shipped app, no design, and no pairing with `fsb-mcp-server`. Nothing outside `ios/spike/` may import from it.

</domain>

<decisions>
## Implementation Decisions

Every decision below was taken in auto mode from the approved plan, the requirements and the research of 2026-12-28. Each can be rejected by the owner. The ones the owner must confirm are listed again under "For the owner" at the end of this section.

### What the spike is made of
- **D-01:** Everything lives in `ios/spike/`: one Xcode project with two targets, plus a Node harness. Target one is a fixture app ("FSB Spike") that the spike drives when it needs a known screen. Target two is a UI-test bundle ("FSB Spike Runner") that holds one test which never returns.
- **D-02:** The Xcode project file is written by hand and checked in. No project generator and no outside library is added: both need the owner's approval, and the spike does not need them.
- **D-03:** Swift 6 language mode with the isolation settings the product's runner will use (R11): the test is `@MainActor` and async, the socket client is an actor, and only `Sendable` values cross. Concurrency faults should show here and not in Phase 3.
- **D-04:** Deployment target iOS 26.0 for both targets, as the product will have.
- **D-05:** The fixture app carries the known targets the rows need, so that results can be compared exactly without any outside account or app: a UIKit button, a SwiftUI list of at least 500 recycled rows (S6), a draggable item, the four field kinds of S8 (plain, multi-line, secure, and an input inside a web view), a page with a link, and a screen that shows what each field received. The secure field's content is checked by the fixture app itself (it shows the length and a checksum of what arrived), so no sign-in to a third-party account is needed for S8. This replaces R3's "sign-in to a test account" with a stricter check.
- **D-06:** The fixture app is ugly on purpose. It follows no design tokens and is not a design surface.

### How the spike is driven and how answers come back
- **D-07:** The runner dials out to a small harness on the Mac and never listens on the network, the same direction the product will use. The harness sends a command, the runner answers with JSON, and the harness appends each answer to a results file as one JSON line with the evidence fields of D-12.
- **D-08:** The socket is the type the product will ship: `NWConnection` with `NWProtocolWebSocket`, TLS, and a check of the leaf certificate's SHA-256, against a throwaway self-signed certificate the harness makes. A plain socket is used only to isolate a failure. This makes S13 a measurement of the real thing.
- **D-09:** The runner also writes every answer to a file in its own container, so that the long rows (S2's eight hours, S14) survive a lost socket. The harness can fetch that file with `devicectl`.
- **D-10:** The harness is plain Node with no new dependency, written for Node 20. If a WebSocket server cannot be had without a new dependency, the planner may borrow the `ws` package that `mcp/` already installs, by path, and must say so in the plan. It adds nothing to a `package.json`.
- **D-11:** `MEASUREMENTS.md` is rendered from the results file by a script, and hand-written notes sit in a separate column. A row that no result backs reads "Not checked". The table is never edited to look complete.

### What counts as evidence
- **D-12:** Each row carries the phone model, the iOS build, the runner's build id, the start method, the cable state, the debugger state, and the minutes since the phone's last restart (R10).
- **D-13:** A row counts only for the build in the shape it will ship: built once, installed, and started from its Home Screen icon with no cable and no debugger. A row taken another way is kept and labelled with how it was taken.
- **D-14:** A simulator row is labelled "simulator, not evidence" and never satisfies a requirement. The simulator run exists to find bugs in the spike before the owner's time is spent.
- **D-15:** `ios/DEVICE-GAP.md` is created in this phase as a table with an ID column and a status column, so open checks can be counted (R10).

### Public and private calls
- **D-16:** Every row that can be answered by a public XCUITest call is answered that way first. A private call is added only where the row asks for it (S4's private read, S7's fast touch and path of several points, S16's front app and launch) or where the public call fails.
- **D-17:** Each private call sits behind a probe that checks the class and selector exist at run time and names what is missing. The spike starts and reports with every private call absent.
- **D-18:** Private calls are written from Apple's own headers and from what the runtime reports on the simulator. No source is copied from iCTRL or any other project: their code is read for techniques only, until the owner approves a copy (O10).

### The rows, as the research sharpened them
- **D-19:** S1 records five starts separately: the icon on the shipped-shape build, the icon on a build installed by Xcode, `devicectl` over Wi-Fi, a link opened from the fixture app, and whether the runner is still alive after its first move to the background (R4).
- **D-20:** S2 and S3 read free space before and after the eight hours and after the ten-minute loop, call into an app that is then closed, close and reopen the automation session ten times, and record what holding both volume buttons does (R9). XCTest's own screen recording is turned off at start, and storage growth is the proof.
- **D-21:** S7's bar for the stop rule: one tap path lands 20 of 20 on a UIKit button, a SwiftUI list row, a web link in Safari and a keyboard key (R2). S7 also tries a path of several points and the remaining `press_key` keys (R12).
- **D-22:** S8 runs four scripts (ASCII, accented, Korean, emoji) of 40 characters into the four field kinds, by each method (the XCTest text call, key taps, paste, and any private route), and reads each back. It is run within ten minutes of a restart and again more than thirty minutes after one, as DT-S08 requires, and a third time at the end of S2's eight hours as a note (R3). What autocorrection did is recorded. A marker typed into the secure field is searched for in the device's log from the Mac (R12).
- **D-23:** S11 records whether the runner may post a notification with Allow and Decline, the thread the answer arrives on, whether it arrives while an XCUITest call is running, what a stale notification does, and how FSB's own notification appears in the tree. The seconds from post to answer are taken by the owner as a person, in four conditions: phone in hand and unlocked, another app in front, phone locked, and phone face down on a desk (R6, O5).
- **D-24:** S12 has four parts: automatic signing with an App Group and a Keychain group, a file shared both ways, a key shared both ways, and the same after a re-sign and reinstall. The entitlements are tried by build setting first and by an edit after the build second (R7, D1). If sharing fails, the spike tests whether the fixture app reaches the runner on `127.0.0.1` with the runner in the background.
- **D-25:** S16 is a count: the right front app within a stated time in 50 of 50 switches, including an app the spike does not know, Home, the app switcher, a system alert and a share sheet. The cost of probing is measured with 50, 200 and 500 known ids (R8).
- **D-26:** S17 is its own row: what the runner can read and touch of a permission alert, a notification banner, the share sheet, Control Center, Notification Center and the keyboard, and whether an element call presses a system alert's button by itself (R1).
- **D-27:** S10 also records the signal by which the runner learns the phone is locked, and S15 records which pairing was used and whether a cable was needed (R12).

### The pairing-code route
- **D-28:** Phase 1 picks, and tries on the phone, how a code scanned in the app will reach the runner in Phases 3 to 6 (R5, D7). The candidates, in order of preference: shared state (if S12 passes), a link that carries only a one-time token, loopback. The choice is recorded as a row under S1. In the spike the Mac's address and the certificate hash reach the runner at build time; that is a stand-in and is labelled as one.

### How the phone half is run
- **D-29:** The rows are grouped so the owner's time is used once where it can be:
  - **Attended, first sitting.** Starts with a restart of the phone so that S8's first run falls inside ten minutes. Install, S1, S3, S7, S8 (early), S10, S11's timings, S12, S13's alert, S16, S17, S4 to S6 and S9.
  - **Unattended.** S2's eight hours with S13's socket hold and S14's idle battery. The owner leaves the phone on Wi-Fi, off the cable.
  - **Attended, second sitting.** S8's late runs, S14's ten-minute loop, S15's restart steps.
- **D-30:** Only one device plan is in flight at a time, and nothing else runs on the phone during it.
- **D-31:** S4's ten apps: the seven Apple ones are fixed (Settings, Messages, Mail, Maps, App Store, Photos, a Safari page). The SwiftUI app, the cross-platform app and the game are named by the owner from what is already on the phone. The spike installs no third-party app and signs in to nothing.

### Where the Mac half ends
- **D-32:** The Mac half is done when: the spike builds for the simulator and for a device with signing off; the whole command set has run on the iOS 27.3 simulator with every row labelled as not evidence; the harness, the renderer and the import check have tests that pass under Node 20 rules; `MEASUREMENTS.md` exists with seventeen "Not checked" rows; `ios/DEVICE-GAP.md` exists; and `ios/spike/RUNBOOK.md` tells the owner, step by step, what the phone half needs and what each sitting does.
- **D-33:** The import check is `ios/spike/check.mjs`, modelled on `android/spike/check.mjs`: it fails if any file under `ios/` outside `spike/` names the spike. It is proved by planting an import. It is not added to the root `npm test` chain in this phase; Phase 3's CI job runs it.
- **D-34:** Nothing is signed, installed or started on the owner's iPhone in the Mac half. No App ID is registered on the owner's team in the Mac half.

### The go or no-go
- **D-35:** The stop rules are DT-GO's, unchanged: S1 (the icon start), S2 (survival), S7 (acting), S8 (typing by every method), S16 (knowing the front app). Any other failure changes a later phase and is written against that phase.
- **D-36:** A failed S11 is not a stop in Phase 1: approvals move into the app, as the approved plan says. The research proposes a stop if no approval channel works at all; that is left to the owner (O2).
- **D-37:** On a no-go, the Mac-attached route is written up as a smaller product and brought to the owner. Nothing else starts.
- **D-38:** Auto-advance does not carry past this phase. Phase 2 starts only on the owner's written go.

### Corrections after the phase research (2026-12-28)
The phase research built and ran the risky parts on the iOS 27.3 simulator (`01-RESEARCH.md`). Where a decision above and a line here differ, this line wins.

- **D-39 (corrects D-10):** `mcp/node_modules` does not exist on this checkout, so `ws` cannot be borrowed. The harness's WebSocket server is written by hand on `node:tls`, and its certificate is made with `node:crypto`. No `npm ci` is planned and `openssl` is not needed.
- **D-40 (adds to D-03):** private calls go through one small Objective-C file with a try and catch, because an Objective-C exception under the async test ends the runner. Work that must stay live during an XCUITest call (the socket, pings, timers) runs on an actor with its own queue, never on the main actor.
- **D-41 (corrects D-17):** a probe has three outcomes: missing, raised (with the exception's name), returned. A selector that exists can still raise or return nothing.
- **D-42 (adds to D-05):** the fixture app also has one screen with 600 eager rows, so S4 and S9 have a large tree to read. The recycled list stays for S6.
- **D-43 (corrects D-14 and D-32):** "the command set has run on the simulator" means every command was sent and returned a value or a named "not possible on the simulator". App Group, Keychain, battery, the volume buttons, the Local Network alert and lock state can only return the second. A command that returns nothing fails the run.
- **D-44 (limits D-19 and D-28):** the runner's host app is Apple's template. Its `Info.plist` cannot be changed by the build, so it has no link scheme. A link start needs an edit after the build and a second signature with the owner's identity. It is tried in the phone half only as a named extra step, and only if the owner agrees; otherwise that start reads "Not checked". Shared state stays the first choice for the pairing-code route.
- **D-45 (notes on D-04):** deployment target 26.0 holds for the fixture app and the test bundle. The host app that iOS installs keeps Apple's own lowest version (17.0). It is recorded, and nothing is done about it.
- **D-46 (D-20):** screen recording is turned off by setting the `DisableDiagnosticScreenRecordings` default before the test starts, and every result records whether recording was active. Storage growth on the phone stays the proof.
- **D-47 (D-24):** no part of S12 can be rehearsed on the simulator: the runner process has no entitlements there. The Mac half checks only that the entitlements file is in the build.
- **D-48 (D-28):** the Mac's address and the certificate hash reach the runner as a generated Swift source, written by the harness before the build and ignored by git.
- **D-49 (D-07, D-11):** device results are checked in under `ios/spike/results/`. Simulator results are written under the repository's `.context/` and never checked in. The renderer's test proves a simulator row cannot fill a requirement.
- **D-50 (D-32):** this Mac has Node 24 only, and installing Node 20 is not allowed. The scripts keep to Node 20's API surface by rule (no global `WebSocket`; test files passed by name). The first real Node 20 run is Phase 3's CI job, and the plan says so.
- **D-51:** the spike builds one configuration (Debug), and each result records it.
- **D-52:** S3's "close and reopen the automation session" has no known call. If none is found on the phone, the row's answer is "no call found", which is an answer and not a gap.

### For the owner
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

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.** Paths are relative to `ios/` unless they start with `../`.

### Scope and rules
- `.planning/ROADMAP.md` - Phase 1: goal, five success criteria, what the research added, and the rules that hold in every phase
- `.planning/REQUIREMENTS.md` - "Device test": RD-SPIKE, DT-S01 to DT-S17, DT-GO
- `.planning/PROJECT.md` - constraints and key decisions
- `AGENTS.md` - binding rules: never touch the owner's iPhone unless asked, no outside library without approval, private calls only behind a named check, no network listener in the runner
- `../AGENTS.md` - repository rules: Node 20 in CI, how a new `npm test` command is added, source pins

### The plan and its research
- `.planning/sources/architecture.md` - the approved plan: "Phase 1 questions", stop rules, "How it is built", "Stack", and the evidence appendix on XCUITest and iCTRL. Where it differs from the research, the research and the requirements win
- `.planning/research/SUMMARY.md` - recommendations R1 to R12 (Phase 1), corrections C28 to C34, disagreements D1 and D7, owner decisions O1 to O6 and O9
- `.planning/research/PITFALLS.md` - the recorded ways a runner dies, fills a phone or mistypes; the source of most of R1 to R12
- `.planning/research/STACK.md` - Swift 6 settings for a UI-test target, `NWProtocolWebSocket` facts, the runner template's keys and entitlements
- `.planning/research/ARCHITECTURE.md` - the runner's isolation design and the two sharing designs that S11 and S12 choose between

### The phase research
- `.planning/phases/01-device-test/01-RESEARCH.md` - what was built and run on the simulator: the project file, the test form, the socket, private selectors, the phone half's commands, and the validation architecture (M1 to M9, P0 to P18)

### Models from the Android project
- `../android/spike/check.mjs` - the import ban to model `ios/spike/check.mjs` on
- `../android/spike/MEASUREMENTS.md` - a measurement table that states its method and its gaps
- `../android/.planning/phases/14-voice-autopilot/14-SPIKE.md` - the question-and-answer layout, with explicit "Not checked" rows
- `../android/.planning/phases/01-measurement-spike/01-CONTEXT.md` - the Android spike's context. Its lesson: it measured no phone, and later phases failed on a real one

### The contract the spike's socket stands in for
- `../mcp/src/lan-listener.ts` - the real TLS listener on 7227 (read only; the spike does not connect to it)
- `../mcp/src/phone/pair-qr.ts` - the QR payload and the certificate fingerprint
- `../android/scripts/check-lan-interop.mjs` - how a script starts a TLS listener with a throwaway certificate

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `../android/spike/check.mjs`: a Node import ban with symlink handling. Its structure carries over; the forbidden name and the roots change.
- `../android/scripts/check-lan-interop.mjs`: makes a self-signed certificate and serves TLS from Node with no new dependency. The harness can make its certificate the same way.
- `../safari/FSB/FSB.xcodeproj/project.pbxproj`: a hand-kept Xcode project in this repository, signed by team `36L722DZ7X` under the `com.fullselfbrowsing` prefix. It is a model for the project file's shape, not a file to edit.
- The phase research's throwaway builds under the repository's `.context/tmp/ios/research-01/` (ignored by git): a proven project file and scheme (`proj1/`), the runner's Swift and Objective-C sources (`proj2/Runner/`), and a plain-Node WSS server (`node/wss-server.mjs`). They are this Mac's own scratch, to be rewritten into `ios/spike/` and not imported.

### Established Patterns
- A spike is quarantined: its own folder, an import ban, and a measurements file that states what was not checked.
- Planning docs are committed; commits carry no Co-Authored-By trailer; no emoji in code, logs, copy or docs.
- CI runs Node 20, so scripts use no Node 22+ API.
- There is no iOS code, Xcode project or CI job in the repository yet. `ios/` holds only planning files and `AGENTS.md`.

### Integration Points
- None with shipped code. The spike touches nothing outside `ios/spike/` except two new files: `ios/DEVICE-GAP.md` and a row in `ios/AGENTS.md`'s tables for the spike's paths and commands.
- This Mac: Xcode 27.3 (27C47), Swift 6.4.4, the iOS 27.3 simulator runtime (24C64) with iPhone 18 Pro and iPhone 17 devices, no code-signing identity, no iPhone known to `devicectl`.

</code_context>

<specifics>
## Specific Ideas

- The owner's wording for the bar of evidence: every row runs on the owner's iPhone, because the Android spike measured only fixtures and its phases later failed on a real phone.
- S4's bar from the approved plan: median 1 s or less, 90th percentile 2.5 s or less, about 1,000 tokens or fewer after FSB's projection. The spike does not port the projector; it uses a stated estimate of the projected size and labels it as an estimate.
- The spike should make the owner's first sitting short: the runbook lists every prompt the owner will see, in order, and what to press.

</specifics>

<deferred>
## Deferred Ideas

- Pinning against the real `fsb-mcp-server` listener and the real pairing frames: Phase 3's interop check.
- The projector, refs and the snapshot grammar in Swift: Phase 4. The spike only measures raw reads and a size estimate.
- A mount of the developer disk image from the phone, and on-phone pairing as a feature: Phase 13. S15 only records what exists.
- Wiring an iOS job into CI: Phase 3.
- Whether the pause-on-owner-use idea (R32) is wanted: Phase 5's discussion.

</deferred>

---

*Phase: 1-Device test*
*Context gathered: 2026-12-28*
