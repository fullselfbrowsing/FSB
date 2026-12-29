# Roadmap: FSB for iPhone

## Overview

One milestone covers the whole plan. The owner approved fourteen phases on 2026-12-28, and their numbers and names are fixed: nothing here adds, drops, merges or renumbers a phase. Phase 1 is a test on the owner's own iPhone that ends in a go or no-go. Phases 2 to 14 all depend on that go.

Nothing has been run on an iPhone. Every statement below about how an iPhone behaves is an assumption until Phase 1 answers the question named beside it (S1 to S17). Where a success criterion names one of those questions, the answer in `spike/MEASUREMENTS.md` picks the branch that is built. No criterion is a claim that a device result is known.

Research on 2026-12-28 made 38 corrections to the approved plan (C1 to C38) and 41 recommendations (R1 to R41). The corrections are carried by `REQUIREMENTS.md` and by the notes under each phase. C3's items are already done and are not in this roadmap. The recommendations are applied as refinements inside the fourteen phases, and each one is listed under "Changes from the approved plan" so the owner can decline it.

Granularity is standard. Mode is mvp. Execution is sequential: one plan at a time, and one device plan at a time.

Rules that hold in every phase:

- A phase with "Device: yes" ends with numbered checks on the owner's iPhone, recorded in `ios/DEVICE-GAP.md` with an ID and a status. A simulator pass is not device evidence.
- Closing a phase with device checks open needs the owner's written leave, by check ID (O12). This is not repeated under each phase.
- A check that needs a second iPhone, an older iOS or a logged-in third-party app is logged in `ios/DEVICE-GAP.md` when that thing is absent. It does not delete the requirement.
- Phone-free plans are sequenced between device plans. They never run beside one.
- Nothing is used outside tests before Phase 6 is done.
- Nothing is installed on, started on, or otherwise done to the owner's iPhone until the owner says it is ready.
- The owner is asked before a library is added or outside code is copied.
- Nothing is pushed, published or tagged unless the owner asks.

## Milestones

- **v1.0 FSB for iPhone** - Phases 1 to 14 (planned, not started)

## Phases

**Phase Numbering:**

- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

- [ ] **Phase 1: Device test** - A throwaway runner on the owner's iPhone answers S1 to S17, and the owner decides go or no-go
- [ ] **Phase 2: Second phone kind** - The one server knows a phone of kind `ios`, with nothing changed for a browser or the Android app
- [ ] **Phase 3: Runner and bridge** - FSB Runner stays alive on the phone, pairs over Wi-Fi with a pinned certificate, and can be seen and stopped
- [ ] **Phase 4: Read** - An agent reads the iPhone in FSB's snapshot grammar, with the same words Android gives
- [ ] **Phase 5: Act** - An agent taps, scrolls, types and moves between apps, with Pause, the lease and the reply sentences in place first
- [ ] **Phase 6: Guardrails** - Approvals, per-app rules, the one-time-code refusal, the injection check and the audit list; after this FSB may be used outside tests
- [ ] **Phase 7: The app** - Onboarding, pairing, Overview, Safeguard, Settings and restart help, in 14 languages, to the owner's designs
- [ ] **Phase 8: Vault** - The KDBX vault, with fills typed on the phone and no secret on the socket
- [ ] **Phase 9: Sessions** - Recorded sessions play back look-only on the phone and export as MP4
- [ ] **Phase 10: Remaining tools** - Triggers by polling, memory, guides, logs, and capabilities as links, URL schemes and Shortcuts
- [ ] **Phase 11: Voice** - A spoken task runs with no computer, under the same rails as a terminal's
- [ ] **Phase 12: Safari pages** - Conditional: built only if DT-S05 finds web pages thin. It carries no v1 requirement
- [ ] **Phase 13: Restart with no computer** - FSB comes back after a restart through on-phone pairing and a mount from the app, under its own go or no-go
- [ ] **Phase 14: Install, docs, site, release** - Sign-it-yourself scripts, docs in 14 languages, the site's iPhone page, a release workflow

## Phase Details

### Phase 1: Device test

**Goal:** The owner has a written go or no-go on the on-phone route, from measurements taken on the owner's own iPhone by a throwaway runner that the product never imports.
**Mode:** mvp
**Depends on**: Nothing (first phase)
**Requirements**: RD-SPIKE, DT-S01, DT-S02, DT-S03, DT-S04, DT-S05, DT-S06, DT-S07, DT-S08, DT-S09, DT-S10, DT-S11, DT-S12, DT-S13, DT-S14, DT-S15, DT-S16, DT-S17, DT-GO
**Success Criteria** (what must be TRUE):

  1. A throwaway runner in `spike/` has produced `spike/MEASUREMENTS.md` with one row for each of S1 to S17, and every row is an answer taken on the owner's iPhone or an explicit "Not checked". A check fails if the app or a package imports anything from `spike/`.
  2. Every row carries the phone model, the iOS build, the runner build id, the start method, the cable and debugger state, and the minutes since restart. A row counts only for the build in the shape it will ship, started from its Home Screen icon with no cable. A simulator row is labelled as not evidence. The typing rows (S8) are taken both within ten minutes of a restart and more than thirty minutes after one.
  3. `spike/MEASUREMENTS.md` names the three choices that Phase 3 builds on: the sharing design (from S12), the route by which a pairing code reaches the runner (chosen and tried on the phone), and the lifetime of the automation session (from S3).
  4. A written go or no-go follows the stop rules as DT-GO states them. The on-phone route stops if the icon start (S1), survival (S2), acting (S7), typing by every method (S8) or knowing the front app (S16) fails. Any other failure changes a later phase and is recorded against it.
  5. The owner decides go or no-go before Phase 2 starts. Until the owner says go, no work on Phases 2 to 14 begins.

**Plans**: 12 plans, one after the other (01 to 07 need only the Mac; 08 to 12 need the owner and the iPhone)

- [ ] 01-01-PLAN.md - Harness, renderer, import ban and the hand-written project
- [ ] 01-02-PLAN.md - The script engine and the first command and tap, end to end on the simulator
- [ ] 01-03-PLAN.md - Reads, web content, stable keys and the front app
- [ ] 01-04-PLAN.md - Gestures, keys and typing
- [ ] 01-05-PLAN.md - Approvals, system surfaces, the session and the locked phone
- [ ] 01-06-PLAN.md - Survival, sharing, the socket hold and battery
- [ ] 01-07-PLAN.md - Device verbs, sitting scripts, stop rules, the runbook, and M1 to M9 in one pass: the Mac half ends here
- [ ] 01-08-PLAN.md - The owner's gate, the signed build, and the first sitting, part A
- [ ] 01-09-PLAN.md - The first sitting, part B
- [ ] 01-10-PLAN.md - The eight hours alone
- [ ] 01-11-PLAN.md - The second sitting and the other builds
- [ ] 01-12-PLAN.md - The written go or no-go, and the stop
**Device:** yes. The Mac half comes first and needs no phone. For the phone half the owner states the iPhone's model and iOS version, turns Developer Mode on, pairs it with this Mac once, signs an Apple ID in to Xcode, and is present for the passcode, notification and Local Network prompts. The owner also answers S11's timed approvals as a person in four conditions, and leaves the phone for the eight-hour and restart rows.
**Needs the owner:** O1 (the iPhone, ready and present). O2 (accept or decline the added stop rules: acting is already in DT-GO, the approval-channel stop is not). O3 (a signing identity on this Mac: none was found on 2026-12-28). O4 (which signing identities the release supports, so whether S12 is also run on a free Apple ID). O5 (S11's timings, taken by the owner). O6 (go or no-go, and the Mac-attached route if S1 or S2 fails). O9 (working bundle ids for the spike).
**Research:** standard. The device test is the research.

The Mac half builds the spike in Swift 6 mode with the runner's isolation settings (R11) and runs it on a simulator only to shake out the code. The phone half starts when the owner says the iPhone is ready.

What the research added, inside the rows the requirements already name:

- S1 records five starts separately: the icon on the shipped-shape build, the icon on a build installed by Xcode, `devicectl`, a link opened from another app, and whether the runner stays alive after its first move to the background (R4).
- S2 and S3 read free space before and after the eight hours and after a ten-minute loop, call into an app that then crashes, and close and reopen the session ten times (R9).
- S7 has a proposed bar for the stop rule: one tap path lands 20 of 20 on a UIKit button, a SwiftUI list row, a web link in Safari and a keyboard key (R2). The owner accepts or declines it with O2.
- S8 is also run once more at the end of S2's eight hours, a secure field is proved by a sign-in to a test account, and what autocorrection did is recorded (R3).
- S11 records the thread the answer arrives on, whether it arrives during an XCUITest call, what a stale notification does, and the seconds from post to answer in four conditions (R6).
- S12 has four parts: automatic signing with both entitlements, a file shared both ways, a key shared both ways, and the same after a re-sign and reinstall. The entitlements are tried by build setting first (R7, D1).
- S16 is a count: the right app in 50 of 50 switches, with the probe's cost at 50, 200 and 500 known ids (R8).
- The four small checks of R12: the signal that the phone is locked, a path of several points and the other `press_key` keys, which pairing was used, and a search of the device log for a marker typed into a secure field.

Phase 3 builds a plain QR screen in a stub app. What Phase 1 picks is how the scanned code crosses to the runner (shared state if S12 passes, a link that carries only the one-time token, or loopback), and what stands in for it during development (R5, D7). The choice is recorded as a row under S1.

`ios/DEVICE-GAP.md` is created here as a table with an ID column and a status column (R10). On a no-go the Mac-attached route is brought to the owner as a smaller product, and nothing else starts.

### Phase 2: Second phone kind

**Goal:** The one server knows a phone of kind `ios`. A scripted iPhone pairs, lists and routes as `ios` in the server's tests, and nothing changes for a browser or for the shipped Android app.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go)
**Requirements**: OS-KIND, OS-KIND-STORE, OS-SLOT, OS-LIST, OS-PHONE, OS-WORDS, OS-REFUSE, OS-ADAPT, OS-PAIR, OS-LAN-START, OS-NOFLAG, OS-RELAY, OS-UNCHANGED, TOOL-D28, TOOL-D29, TOOL-A16, TOOL-A17, TOOL-A18, TOOL-H01, TOOL-H02, TOOL-H03, TOOL-H04, TOOL-H05, TOOL-H06, TOOL-H07, TOOL-H08, TOOL-H09, TOOL-H10
**Success Criteria** (what must be TRUE):

  1. In the server's tests a scripted iPhone pairs with the same QR and the same 60-second single-use code as an Android phone, states kind `ios` in `device:pair` and `device:auth`, and answers diagnostics with a bundle id that has hyphens and a digit-leading segment. `list_browsers` lists it as key `ios-<first 8 characters of the device id>`, kind `ios`, connected or not, and `browser: "ios"` or that key routes a session to it and keeps later calls there.
  2. A phone that states no kind is `android`. The shipped Android app's pairing and reconnect tests pass with no change to the app, `./gradlew :app:testDebugUnitTest` passes, browser behaviour is unchanged, and the hash pin of `mcp/src/types.ts`, the CI needs line, the Kotlin test that pins the server's source and the six tracked `mcp/build` files are rolled in the same change. The server takes no phone flag and no iPhone flag, and opens the Wi-Fi listener with no flag when a binding of either kind exists or a code is issued.
  3. The ten browser-only tools, the two replay tools and the three task tools called on the scripted iPhone are refused by name with a hint, and no frame reaches the phone. The vault, trigger, memory, recording and capability tools take the same argument names for an iPhone as for an Android phone. Tool descriptions, hints and the usage note read correctly for both phones, and the tests that pin them pass.
  4. A second server process lists and reaches the scripted iPhone through the hub. The four mixes of old and new server and relay process are run with processes of both versions, and what each does with an `ios` phone is written down.
  5. Groundwork for STEP-VECTORS, which Phase 4 owns: the vector index and the Kotlin half of the first four suites (snapshot, change report, decide, gate) exist under `android/app/src/test/resources/vectors/`, and one Kotlin test passes them.

**Plans**: TBD
**Device:** no. The server change needs no phone. Its first check on a real iPhone is Phase 3's.
**Needs the owner:** O7 (publishing the `ios` kind in an `fsb-mcp-server` release ahead of the app). O8 (whether approvals may change the server's contract: a pending answer, or a longer wait).
**Research:** standard. The change is file-anchored, and `research/ARCHITECTURE.md` gives an ordered ten-step change list.

The first step gathers the phone kinds into one definition in `browser-routing.ts`, replaces the comparisons, and lands alone with behaviour unchanged. A test then fails on a stray kind literal (R13).

The scope is wider than the approved plan's file list (C1, C2): about 71 lines in 18 files, per-kind usage and pairing-end text, thirteen shared tool strings, and a third pin in the Android suite. The counts differ between research files and are taken again in planning (D4).

Settled in this phase's planning, before code: what the side file holds and what a mismatched kind does (D5), with the four version mixes written down first; the app-id pattern for each kind (D6); and whether approvals change the server's contract (D8, O8). The requirement already fixes that the kind lives in a side file and that `phone-auth.json` keeps its keys.

The Android unit tests run at every step, and the full `npm test` chain runs before any push. The vector groundwork is the last plan of the phase, after the server plans. It touches only the Android test resources and one Kotlin test.

### Phase 3: Runner and bridge

**Goal:** FSB Runner stays alive on the owner's iPhone, pairs with the server over Wi-Fi with a pinned certificate, and answers as an `ios` browser that the owner can see and stop, with the supervisor in the path of every frame.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 2
**Requirements**: TS-SERVICE, RUN-BUILD, RUN-ALIVE, RUN-SESSION, RUN-SELFTEST, RUN-RECORD-OFF, RUN-QUEUE, RUN-LOCALNET, RD-FGS, TS-ENVELOPE, TS-PING, TS-LAN, TS-QR, TS-BRIDGE, TS-TOOL-SURFACE, TS-SELF-DISABLE, TS-KILL, TS-INDICATOR, TOOL-D33, TOOL-D34, APP-STATE, APP-PAIR, STEP-PINS, RD-REMOTE, DIST-NOT-STORE
**Success Criteria** (what must be TRUE):

  1. Mac half, with no phone: the Swift link pairs with the real TLS listener on 7227, refuses a wrong fingerprint and a code that names any address but a private one, re-authenticates, sends `mcp:ping` every 25 s, answers the server's pings, and reconnects with backoff from 2 s to 30 s without replaying a gesture. Swift tests read `mcp/src` and pin the server's waits and close codes, and a CI job runs `swift test` with Xcode 27.3 selected.
  2. Phone half: the runner, built by one script and started from its Home Screen icon with no cable, is in front for its first dial so that iOS shows the Local Network alert. The owner scans the QR that `pair_phone` shows on a plain screen in a stub app, and the owner's iPhone appears in `list_browsers` as kind `ios`, answers diagnostics, and stays listed through a lock, an app switch, a Wi-Fi change and eight hours of pings. The app and the runner share the pairing by the one design S12 picked, with group and bundle ids read at run time.
  3. From its first run on a phone the owner can see and stop the runner. A standing FSB notification says who is driving whenever the runner is on, and follows the ported visual session: it changes 18 s after the agent's last call and ends at 60 s. Stop in that notification and in the stub app ends the session and deletes the pairing, also while the main thread is blocked. Holding both volume buttons ends the automation session, checked against what S3 recorded. iOS's banner follows the session lifetime S3 allowed: the always-open session is built first, with a switch to turn FSB off, and open-and-close is added only after it passes ten of ten on the phone.
  4. Every frame travels the supervisor, and one function is the only caller of the gesture sink, held by a source test written before any gesture exists. A tool with no route yet is refused by name, never answered with a fake success, and the two retired names answer `TOOL_REMOVED`. A hung XCUITest call is answered with a named error before the server's 30 s wait while pings continue, and a call against an app that left the screen is refused before it is made.
  5. At start the runner probes every private call it uses, names each missing one in diagnostics and in the stub app, and falls back to the public route, and `docs/` lists every private call with its fallback. XCTest's own screen recording is off, shown by storage not growing over an hour of use. The runner never listens on the network. By the end of the phase the CI job also runs the build and a small simulator suite, and a check fails the build on a distribution profile or on App Store, TestFlight or ad hoc settings.

**Plans**: TBD
**Device:** yes, for the phone half only. The owner has the iPhone on the same Wi-Fi with Developer Mode and UI Automation on, taps the runner's icon and enters the passcode, allows notifications and Local Network, scans the QR, then locks the phone, switches apps, changes Wi-Fi and leaves it for the eight-hour run.
**Needs the owner:** O9 (the two bundle identifiers and the two display names). O10 (any copy of iCTRL's source: techniques only until then). O11 (whether the owner's team id may stay in tracked files, D12). O17 (only if no pairing-code route worked in Phase 1: moving the app's QR camera ahead).
**Research:** targeted only. Three things are tried in the first days: whether a package target that imports XCUIAutomation builds, which form of main-actor conformance compiles in the UI-test target, and how `NWProtocolWebSocket` reports close 1013 and the close reason against the real listener.

The phase is planned in two halves that are never in flight together. The approved plan's exit check belongs to the phone half.

- **Mac half, no phone.** The core package as sibling targets with an import check (C9, D3); the envelope, the pairing payload and the frame order; the link on `NWConnection`; the interop check against the real listener, asserting each row of the socket table in `research/STACK.md` (C6, C7, D2); the source pins; the CI job, with `needs`, the skip rule and the pinned regex changed in one commit (C15, C38); the strings-format trial, a first converter, one lookup function that never uses `Bundle.main` in the runner, and the parity rules document (R25, D13).
- **Phone half, the owner's iPhone.** The Xcode project with Swift 6 set by hand (C12); the never-ending test with a failure-proof test case; an Objective-C target that catches exceptions around every XCUITest call; the one lane, the watchdog off the main thread, the latches and the single caller of the sink; diagnostics from a cache; the self-test; recording turned off at run time; the standing notification with Stop; the stub app with its plain QR screen and the sharing design; a first build-and-sign script (R24).

The supervisor allows everything at first. The causes that arrive here are "stopped" and "pairing lost". Phase 5 adds "paused" and "locked" before the first gesture. Phase 6 adds the Off and Ask apps, the injection flag, the open prompt, the one-time-code field, and the written decision on what takes the place of Advanced Protection.

The sharing plumbing carries only the pairing here. The rules, the audit list, the vault file and key, and sessions join it in the phases that create them. One sharing design is built, never both. Design B (the runner owns all state, the app asks over loopback) is built only if S12 failed, and then D10 is settled in planning. If `FSBAutomation` does not build as a package target, its sources are compiled into the runner target (C13). Every plan here is reviewed against the policy stop: nothing signs for other people with the owner's team, and CI holds no signing identity.

The stub's QR screen is plain on purpose. Phase 7 gives it the owner's design, so this phase needs no UI spec.

### Phase 4: Read

**Goal:** An agent reads the owner's iPhone in FSB's own snapshot grammar, with content-keyed refs and the same words Android gives for the same screen content, and the runner knows which app is in front.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 3
**Requirements**: TS-GRAMMAR, TS-DISPATCH-FIELDS, TS-REFS, TS-PASSWORD-MASK, TS-DATAMARK, TS-DEFECTS, TS-SCREENSHOT, TS-QUEUE-OWNERSHIP, APP-APPS, RAIL-OWN-APP, STEP-VECTORS, TOOL-D18, TOOL-D19, TOOL-D20, TOOL-D21, TOOL-A10, TOOL-A14, TOOL-A15
**Success Criteria** (what must be TRUE):

  1. For the same `UiNode` input the Swift projector and the Kotlin projector produce the same text, byte for byte, on the shared vectors. One Kotlin test and the Swift tests both pass them, including the cases for string length in UTF-16 against whole characters, regex classes, map order and string hashes.
  2. On the owner's iPhone `get_page_snapshot` with `browser: "ios"` returns the markdown projection of the front app and the system's own alerts, with `eN` refs, `url` as `app://<bundle id>/<screen>` and `tabId` as a window handle the runner minted. `read_page`, `get_text`, `get_attribute`, `get_dom_snapshot` and `capture_screenshot` answer. A read meets the approved plan's bar (median 1 s or less, 90th percentile 2.5 s or less) on the ten everyday apps of S4, or each miss is logged with its cause.
  3. A secure field's value never appears: it is masked in the first snapshot, in DOM JSON and in logs, and it stays masked after a "show password" swap. Strings taken from the screen are marked as untrusted content. The same row has the same ref after scroll-and-return, `selector:e5` resolves as a ref, and `get_dom_snapshot` honours its element cap.
  4. `list_tabs` returns the front app and the learned app list, which starts from the apps Apple ships and grows by each app the runner sees in front. The front app's identity comes from the system by the route S16 found, and an app that cannot be named reads as unknown, never as a guess.
  5. FSB's own app, its notifications and its prompts never appear in a read as targets.

**Plans**: TBD
**Device:** yes. The owner has the phone unlocked on Wi-Fi with the ten everyday apps of S4 on it, a test account for the fixtures captured on the phone, and opens apps and scrolls lists as the checks ask.
**Needs the owner:** all three before the phase is planned. O13 (two optional hint fields on `UiNode` in two shipped Kotlin files, or the fallback with no Kotlin edit). O14 (the fixed token for the header's `Activity` field). O15 (the app list: whether an app FSB has not seen is refused until the owner adds it, and what a shipped list holds).
**Research:** standard. These are ports behind two seams, once the projector decisions and S4 to S6 are in.

STEP-VECTORS is owned here, where the Swift projector first has to pass the vectors. Kotlin is the reference and Swift never writes a vector. Snapshot and change-report text is compared byte for byte, and JSON results as parsed values. The later suites (the lease, the vault model, the storyboard) are added by the phases that port them.

The projector decisions are a condition of starting (R30): role and region hints (C17, O13), the `Activity` token (C18, O14), and a table that gives each bundle id an integer for the runner's life (C19). The requirements as written carry a list learned from use with every app Auto. O15 lets the owner choose the other position in D11.

Added by the research (R31): the system's own alerts are read, the secret mark outlives a "show password" swap, fixtures are captured on an iPhone from a test account, and one function makes the bundle-id key (C4). Whether a "covered" mark may appear in snapshot text is settled in planning, because the grammar is shared with Android and must not fork.

The server half of TS-QUEUE-OWNERSHIP is shown on the scripted iPhone in Phase 2, and the mutation queue is first exercised in Phase 5. The screenshot fallback's "unchanged tree after an action" case is first exercised in Phase 5. If DT-S05 found web content thin, reads of Safari pages are logged as thin here and Phase 12 is switched on.

### Phase 5: Act

**Goal:** An agent taps, scrolls, types and moves between apps on the owner's iPhone. Every action is checked against a live ref and reported with what changed, and Pause, the lease and the reply sentences are in place before the first gesture.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 4
**Requirements**: TS-VERIFY, TS-STUCK, TS-RECORDER, TS-NORETAIN, RAIL-PAUSE, RAIL-LEASE, RAIL-WORDS, TOOL-D01, TOOL-D02, TOOL-D03, TOOL-D04, TOOL-D05, TOOL-D06, TOOL-D07, TOOL-D08, TOOL-D09, TOOL-D10, TOOL-D11, TOOL-D12, TOOL-D13, TOOL-D14, TOOL-D15, TOOL-D16, TOOL-D23, TOOL-D24, TOOL-D25, TOOL-A01, TOOL-A02, TOOL-A03, TOOL-A04, TOOL-A05, TOOL-A06, TOOL-A07, TOOL-A08, TOOL-A09, TOOL-A11, TOOL-A12, TOOL-A13
**Success Criteria** (what must be TRUE):

  1. Before the first gesture is sent on the phone: Pause is a notification action and a button in the stub app, a paused phone answers `paused` and does not resume by itself, a locked phone answers `locked`, one agent drives at a time by the 120 s lease, and every reply code Android sends has an iPhone sentence, with a test that fails when the two sets of codes differ.
  2. Each acting tool passes its numbered device check on the owner's iPhone: the pointer tools, the scroll tools, the text tools, `press_key`, `select_option`, `check_box`, `go_back`, `navigate`, `open_tab`, `switch_tab` and `close_tab`. `select_text_range` is refused by name. `drag_variable_speed` and any `press_key` key with no iPhone route are refused by name and never faked.
  3. `type_text`, `clear_input` and `insert_text` use the method Phase 1 found to deliver the exact text (S8), and each reads the field back. A field that does not hold the text asked for is reported, not hidden.
  4. A ref miss returns `refStale` and performs no gesture. Action tools return `hadEffect` and a `change_report` after a bounded wait on the change signal Phase 1 picked (S9), not a fixed sleep. The same snapshot hash three times stops the action and five forces a stop, and no gesture is sent again after a timeout or a dropped socket.
  5. No tool reaches the gesture sink except through the supervisor and its single caller, held by the source test. `complete_task`, `partial_task` and `fail_task` close a session with the existing fields and a journal whose `source.device` is `ios`. Neither the logs nor the journal hold a message body from a messaging app.

**Plans**: TBD
**Device:** yes. The owner has the phone unlocked and in hand for the numbered checks, gives a test account to type a sign-in into, and repeats the typing check more than thirty minutes after a restart. Nothing is used outside tests.
**Needs the owner:** O16, before the phase is planned (reply codes: whether `not-ready`, `gesture_unconfirmed` and `TOOL_ABSENT` are reused for conditions Android does not have, and whether any condition earns a new code).
**Research:** standard. These are ports behind two seams, once S7 to S9 are in.

Pause, the lock reply, the lease and the reply sentences are built first, then the gesture sink. The typing method is chosen at run time by the self-test from the methods S8 found, and S8 is run again on each new Xcode and iOS release.

Added by the research (R32): a check of what is at the point before a tap, queued calls behind a timeout answered "not run" and never run later, and the journal writer turned on. Pausing on signs that the owner is using the phone has no requirement, so it goes to this phase's discussion with the owner.

Who reads the journal's `source.device` is checked before the `ios` value is first written (D17). Carried from Android: never retry a gesture after a dropped socket, never tap the nearest node on a miss, never use index refs.

### Phase 6: Guardrails

**Goal:** The owner's rails are complete. An action that sends, pays, deletes, changes an account or grants a permission waits for the owner's answer on the phone, per-app rules hold, one-time codes are never read or filled, and the audit list records what happened. After this phase FSB may be used outside tests.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 5
**Requirements**: TS-NOGO, TS-GATES, TS-OTP, RAIL-AUDIT, RD-CLASSIFIER
**Success Criteria** (what must be TRUE):

  1. An agent finishes a task across two apps on the owner's iPhone with one approval, which the owner gives on the phone through the channel S11 found: a notification with Allow and Decline, or a screen in the app.
  2. While a prompt is open the runner sends no touches at all, coordinate taps included, enforced at the single caller of the gesture sink as well as in the decision order. There is one prompt at a time, bound to tool, app and ref, used once, with no argument a model can set, and Allow needs an unlocked phone. A stale notification, a gesture in flight and a restart each end as Decline.
  3. Every app is Auto out of the box and authenticator apps are Off. An Off app answers `app_off`, an Ask app asks, and rules are keyed by bundle id. The agent never reads or fills a one-time code.
  4. The injection check flags a fixture screen, stops the runner from acting and explains, and unsure means refuse. The audit list holds the last 200 rows with Android's closed vocabularies, across both processes.
  5. If no approval channel that only a person can use passes its checks on the owner's phone, the phase does not close and nothing is used outside tests. Until this phase is done, nothing is used outside tests.

**Plans**: TBD
**UI hint**: yes
**Device:** yes. The owner answers real approval prompts as a person, unlocked and in hand, locked, with a Focus on and with a Scheduled Summary on, and runs the cross-app task.
**Needs the owner:** O18 (whether a tap on one of the system's own alerts always asks). O19 (whether Apple's Passwords app starts Off, and the iPhone list of apps that start Off). O20 (what a screenshot does while another app's banner is on screen). O21 (the iPhone twin for the Advanced Protection step, or none). O22 (whether the iPhone ever sends `device:interruption`). O2's second half, if not yet answered (the approval-channel stop).
**Research:** needs research. The approval channel is new design, not a port: the rule set in Pitfall 21, the timings from S11, and the server change in D8.

Phase 3 put the supervisor in the path and Phase 5 added Pause, the lock reply and the lease. This phase fills in the rest of the decision order: the Off and Ask apps, the injection flag, the open prompt and the approved match, the one-time-code field, and the written decision on what takes the place of Android's Advanced Protection step (O21). The gate and the effect classifier are ported from what is on `main` when the phase starts.

An Allow counts only with the open prompt's id, with no input sent since it was posted, with no abandoned call in flight, and inside the window. Anything not understood is Decline. The UI hint covers the approval prompt and its in-app fallback.

### Phase 7: The app

**Goal:** The owner sets up, pairs, watches and rules FSB from the FSB app, in 14 languages, built from FSB's tokens and the owner's designs.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 6
**Requirements**: APP-ONBOARD, APP-OVERVIEW, APP-SAFEGUARD, APP-SETTINGS, APP-LANG, RD-DESIGN, BOOT-HELP, TEL-USAGE, TS-CONSENT, TOOL-S01
**Success Criteria** (what must be TRUE):

  1. On a fresh install the onboarding walks the iPhone's own setup in order: Developer Mode, UI Automation, the runner's first start and the passcode prompt, notifications and Local Network, then pairing by QR. It names what will run, that it works over the same Wi-Fi only, and how to stop it on an iPhone. The pairing screen from Phase 3 now follows the owner's design.
  2. Overview shows the connection, who is driving, and Pause and Stop. Safeguard shows the learned app list with Auto, Ask and Off for each app, and the audit list. A rule changed in Safeguard is in force before the agent's next action.
  3. Settings holds the connection card, the owner's choices and the keys the `settings` tool reads. `settings` reads and writes the keys that have an iPhone subject, a key with none answers `SETTING_UNKNOWN_KEY`, and the keys an agent may change are a named list. Telemetry, usage figures and the debug log use Android's endpoints and payloads with a client label the server accepts.
  4. Every word the app shows comes from a String Catalog generated from Android's `strings.xml` in 14 languages, and the check fails on a missing string, a placeholder mismatch or a missing plural category. Every surface uses tokens generated from `design-system/tokens/*.css`, with product accent and overlay accent not swapped, and `design/PROVENANCE.md` records where each comes from.
  5. After a restart the app and the standing notification say which step is missing: the disk image, the runner's start, or the passcode.

**Plans**: TBD
**UI hint**: yes
**Device:** yes. The owner walks a fresh install through onboarding, compares the screens with the designs, changes a rule while an agent works, and restarts the phone for the restart-help check.
**Needs the owner:** O23 (designs for the setup steps Android does not have, the restart help, and the practice approval prompt). O24 (the two Poppins font files for the wordmark). O25 (settings keys: whether a key with no iPhone subject is absent). O26 (whether the app has its own language picker beside iOS's per-app setting).
**Research:** standard. It needs the owner's designs, not research.

UI work cites the repository's `DESIGN.md` as the baseline and records only what differs. The screens in `android/design/` are the reference. The converter and the strings format come from Phase 3's trial. iPhone-only words live in a second catalog, and a list is kept of strings whose Android wording is wrong on an iPhone (R34).

The `settings` tool carries 13 of Android's 21 keys, and the keys an agent may change fall from five to two (C22). The client label is checked against the telemetry server before the first batch is sent (D17). The strings converter and the token generator are phone-free plans, sequenced between this phase's device plans.

### Phase 8: Vault

**Goal:** An agent fills a login or a card from FSB's KDBX vault on the iPhone with no secret crossing the socket, and the owner manages the vault in the app behind Face ID, Touch ID or the passcode.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 5 (typing), Phase 6 (approvals), Phase 7 (the app)
**Requirements**: RD-VAULT, VAULT-CODEC, VAULT-EXPORT, VAULT-IOSAPP, VAULT-TAB, VAULT-UNLOCK, TOOL-A23, TOOL-A24, TOOL-A25, TOOL-A26
**Success Criteria** (what must be TRUE):

  1. FSB's own codec, with no outside library, reads and writes the phone's vault file and passes the Android test files. A vault exported from Android or the extension opens on the iPhone, and an iPhone export opens there, by the Argon2d route the owner approved.
  2. `fill_credential` types the login on the phone and reads it back, and a test that scans every frame of a fill finds no raw secret. `list_credentials` and `list_payment_methods` return ids and masked details only.
  3. `use_payment_method` asks the owner on the phone every time and fills on the phone. A one-time code is never filled.
  4. Who may open the vault for a fill, when the runner cannot show Face ID from the background, is decided and written down before any fill ships. The vault key is in the Keychain and usable only while the phone is unlocked, so a locked phone refuses a fill.
  5. The Vault tab adds, edits, imports and exports logins and cards behind Face ID, Touch ID or the passcode, and scans a card with the camera without keeping a picture. An entry matches an app by an `iosapp://<bundle id>` value beside `androidapp://`, so one file serves both phones.

**Plans**: TBD
**UI hint**: yes
**Device:** yes. The owner gives a test account to sign in to, an export from Android or the extension, and a card to scan, and answers Face ID and the card approvals.
**Needs the owner:** all before the phase is planned. O28 (the vault's lock, and who may open the vault, D15). O29 (the Argon2 route: vendored reference C, a port of what the Android library runs, or our own from RFC 9106). O30 (whether paste may ever carry a secret, if S8 leaves paste as the only exact method for a password field). O31 (only if design B was built: whether vault edits may travel the loopback channel).
**Research:** needs research. Who may open the vault, how a secret is typed, and what a re-sign does to the key. All three wait on S8 and S12.

Argon2d is on this phase's critical path, because the file that moves between phones is the export (C24). The codec is this phase's first plan and needs only a Mac. One fixture is still missing: an own-format file with a known key.

The three Keychain items keep three classes (C26). The codec is checked by round trips with Android and with KeePassXC, and a search of the device log for a marker typed into a secure field shows whether XCTest logs typed text.

### Phase 9: Sessions

**Goal:** The owner watches a recorded session on the iPhone, look-only, and exports it as a video. An agent lists and reads sessions.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 5 (the journal), Phase 7 (the app)
**Requirements**: RD-REPLAY, RD-PLAYBACK, RD-PLAYBACK-NOPROMPT, RD-PLAYBACK-FPS, RD-PLAYBACK-GUARD, RD-PLAYBACK-CAPS, TOOL-D26, TOOL-D27
**Success Criteria** (what must be TRUE):

  1. A session recorded on the owner's iPhone plays in the Sessions tab look-only: a still at every agent action, with playback as a pure function of position. Playback cannot tap, type or send, and nothing re-executes a recorded action.
  2. A session exports as an MP4 to Photos. Playback renders at 30 fps or better, measured on the iPhone or logged as unmeasured.
  3. Recording shows no permission prompt and never causes a refused agent call. Stills come from XCTest's screenshot call in the runner, and a still is replaced by a named slate whenever FSB's own rules refuse a screenshot.
  4. `list_sessions` and `get_session_detail` read the recorder. Recordings stay in app storage, and only metadata crosses the bridge.
  5. A recording stops taking stills at a byte cap and at 200 actions. All recordings together stay under caps for size, count and age, oldest evicted first, with the byte caps derived again for JPEG or HEIC.

**Plans**: TBD
**UI hint**: yes
**Device:** yes. The owner runs a short task to record, watches it play, allows add-only Photos access and checks the exported video.
**Needs the owner:** O27 (whether the player draws a pill, highlights and ripples that were never on the live screen), with the player's part of O25.
**Research:** standard. A port of the journal and the storyboard, with a SwiftUI player and `AVAssetWriter`.

The journal writer has been on since Phase 5. The storyboard suite joins the shared vectors here. Session reads carry the untrusted-content marks from this phase on, though RD-DATAMARK closes in Phase 10.

### Phase 10: Remaining tools

**Goal:** Every tool on the phone surface answers on the iPhone or is refused by name: triggers by polling, memory, guides, logs, and capabilities as links, URL schemes and Shortcuts.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 4 (reads), Phase 6 (approvals)
**Requirements**: RD-TRIGGERS, RD-MEMORY, RD-CATALOG, RD-DATAMARK, TOOL-D22, TOOL-D30, TOOL-D31, TOOL-D32, TOOL-A19, TOOL-A20, TOOL-A21, TOOL-A22, TOOL-A27, TOOL-A28
**Success Criteria** (what must be TRUE):

  1. `trigger`, `stop_trigger`, `get_trigger_status` and `list_triggers` give Android's replies. A watch is polled on the runner's one queue while its app is in front. A pattern that could run without bound is refused or bounded, the same way on both phones.
  2. `search_memory`, `get_memory_stats` and `get_site_guide` are keyed by bundle id with Android's store limits, and guides exist for the dozen iPhone apps the owner chose.
  3. `search_capabilities` searches the existing descriptor format with the service as a bundle id. `invoke_capability` opens a link, a URL scheme or a Shortcut, and asks the owner first every time.
  4. `get_logs` returns logs without message bodies. Logs, session reads and capability echoes carry the same untrusted-content marks as live reads.
  5. Every tool on the phone surface answers on the owner's iPhone or is refused by name. None returns a fake success.

**Plans**: TBD
**Device:** yes. The owner has the dozen guide apps and one Shortcut on the phone, answers the capability prompts, and leaves a trigger watching so that its battery cost can be read against S14.
**Needs the owner:** O32 (the dozen iPhone apps that get guides). O33 (RE2 itself, only if the guarded matcher cannot keep the two phones alike; not recommended).
**Research:** targeted only. The trigger pattern guard and its shared vector file of patterns (C25).

Android compiles a trigger's pattern with an engine that runs in linear time, and the SDK's engines backtrack and accept more. The guard and a shared vector file of patterns keep the two phones alike. Every capability is treated as an approval (R37).

### Phase 11: Voice

**Goal:** The owner speaks a task to the iPhone and FSB carries it out with no computer, every step passing the same rails as a terminal's.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 5 (the lease), Phase 6 (the full decision order), Phase 7 (the app)
**Requirements**: VOICE-MIC, VOICE-LOOP, VOICE-TOOLS, VOICE-KEY, VOICE-TRIAL, VOICE-PRIVACY, VOICE-SURFACE, RD-LONGACTION
**Success Criteria** (what must be TRUE):

  1. The phase opens with its own device test on the owner's iPhone: how a voice session starts and stays on with another app in front, covering the microphone and the channel between the app and the runner. The design is fixed only after it.
  2. A spoken task runs on the owner's iPhone with no computer. The app records and transcribes, the runner runs the loop within 100 steps and 600 s, and the session starts without a typed task anywhere on the phone.
  3. The runner executes each step as the same frame a terminal would send, so approvals, per-app rules, Pause and the lease apply to it. There is no long-action pattern for a terminal, and voice is the only autopilot.
  4. With the owner's OpenRouter key, kept in the Keychain, speech and screens go to OpenRouter only. Without a key, voice runs on the FSB free trial under the existing contract, shown as "Complimentary Credits" with what is left as a percentage and no amount of money. Nobody is moved to the trial without turning voice on for it.
  5. What is said goes to the voice surface and to the speech service, never into a log, a recording or the audit list. The voice tool table is generated from FSB's registry with an iPhone wording table, and a test fails when it is stale. The voice surface follows the owner's design.

**Plans**: TBD
**UI hint**: yes
**Device:** yes. The owner speaks the tasks with real sound, with FSB in front and with another app in front, and provides an OpenRouter key for the keyed run.
**Needs the owner:** O34, before the phase is planned (what replaces the voice pill; a Live Activity held by the app needs its own design and research).
**Research:** needs research. The microphone when FSB is not in front, how the app and the runner talk then, and what replaces the pill. A device question comes before design.

The loop's translation from Kotlin needs only a Mac and is sequenced before the device plans. Speech uses the same cloud calls as Android for the first release, unless this phase's research finds otherwise (D14, C27). The source pins gain the trial contract here.

### Phase 12: Safari pages

**Goal:** If DT-S05 finds web pages thin in the accessibility tree, a page in Safari reads and acts through a Safari extension that reuses the extension's content scripts. If DT-S05 finds web content in the tree, the phase is not built and is closed with that finding.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 6
**Requirements**: SAF-01
**Success Criteria** (what must be TRUE):

  1. The decision to build or skip is written from the DT-S05 row and from Phase 4's reads of Safari and of web views inside apps, and the owner confirms it.
  2. If built: the phase's own research comes first, on an extension the app cannot message and that must poll. A page in Safari then reads and acts through the extension with FSB's snapshot grammar, refs and rails.
  3. If built: no tool that only the iPhone has is added, and no second snapshot grammar.

**Plans**: TBD
**Device:** yes, if built. The owner turns the Safari extension on in Settings and opens the test pages.
**Needs the owner:** no numbered decision. The owner confirms build or skip from DT-S05.
**Research:** needs research, if built.

This phase is conditional on a DT-S05 answer that web pages are thin. SAF-01 is a v2 item that the roadmap holds here, so the phase carries no v1 requirement and has no row in the traceability table. If it is skipped it is marked as skipped, with the DT-S05 row as the reason, and Phase 13 follows Phase 11.

### Phase 13: Restart with no computer

**Goal:** After an iPhone restart FSB comes back with no computer, through iOS 27's on-phone pairing and a disk image mount from the FSB app, or the owner has a written no-go for this route.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 7 (the app)
**Requirements**: BOOT-ALONE
**Success Criteria** (what must be TRUE):

  1. The phase opens with its own device questions on the owner's iPhone (whether the "Pair with app" row exists and pairs on this iOS build, whether the app can mount the disk image, and what the mount needs from the internet), and ends its first step with a written go or no-go that the owner decides.
  2. Every outside tool the mount would need is put to the owner first, with its licence, size and maintainer count. None is added without the owner's yes.
  3. On a go: after a restart with no computer nearby, the owner brings FSB back from the FSB app alone, and the iPhone lists in `list_browsers` again. The mount lives in FSB's own app and needs no third app.
  4. On a no-go: BOOT-ALONE is closed with the finding, restart help and the Mac's remount stay the documented way back, and no doc or screen promises a restart with no computer.

**Plans**: TBD
**UI hint**: yes
**Device:** yes. The owner restarts the iPhone away from the Mac and follows the steps in the app.
**Needs the owner:** O35 (each tool for mounting the disk image on the phone, and this phase's own go or no-go).
**Research:** needs research. On-phone pairing and the disk image mount: no Apple page was found, and reports conflict.

This is a second project inside the roadmap. It builds on the S15 row from Phase 1. No other phase depends on it: nothing in Phases 2 to 12 or in Phase 14 waits for it, and no text promises it before its go. A free Apple ID has three app slots and FSB fills two, which is why the mount cannot live in a third app (C32).

### Phase 14: Install, docs, site, release

**Goal:** A second person installs FSB for iPhone, signs it with their own Apple ID and pairs from the docs alone. The docs and the site say what it is and what it costs, and a release workflow builds the source release.
**Mode:** mvp
**Depends on**: Phase 1 (the owner's go), Phase 2, Phase 3, Phase 4, Phase 5, Phase 6, Phase 7, Phase 8, Phase 9, Phase 10, Phase 11
**Requirements**: DIST-SIGN, DIST-EXPIRY, DIST-DOCS, DIST-SITE, DIST-DECISION, DIST-RELEASE
**Success Criteria** (what must be TRUE):

  1. One script builds, and one script signs both apps for the signer's own team, the nested test bundle included, with the group ids rewritten for that team. It refuses a distribution profile. A second person, on their own Apple ID, installs and pairs from the docs alone.
  2. `README.md` exists in 14 languages, checked against each other, with docs for install and pair, what the phone can do, the private calls, and restart. They state the real costs: Developer Mode, the banner, the restart steps, and the signing limits taken from Apple's pages.
  3. The site has an iPhone page, the phone redirect sends an iPhone to it, and the support page, the privacy page and the assistant's facts no longer say there is no iPhone app. The checks that expected the old answer are rolled.
  4. A decision record that supersedes 0068 says why no Apple channel can carry the app and that the owner's team never signs for the public. The app says when its signature runs out, a week before for a paid account and a day before for a free one.
  5. A release workflow builds the source release, and publishes an unsigned IPA only if the owner decided so. No artifact signed by the owner's team leaves the owner's Mac, and CI holds no signing identity.

**Plans**: TBD
**UI hint**: yes
**Device:** yes. A second person's iPhone and Apple ID for the install from the docs, logged in `ios/DEVICE-GAP.md` if nobody is available, and the owner's iPhone for the expiry notice.
**Needs the owner:** O36 and O37 before the phase is planned (whether to publish an unsigned IPA, and whether Apple's test host program may be passed on inside an unsigned package; neither is legal advice). O38 (named testers, added by the owner as Authorized Developers). O39 (the notice before the signature runs out).
**Research:** standard. Documents and scripts, with two questions to the owner first (O36, O37).

This phase does not depend on Phase 13, and it depends on Phase 12 only if that phase was built.

Added by the research (R40): the ids are written by the signing script, the package is scanned for any identity, the signing tools tried are named with versions and dates, and the `.dockerignore` entries the site needs are added (C38). The site work follows the repository's `DESIGN.md` and the showcase's i18n checks. The docs name the lowest server version that knows iPhones, and say that FSB fills a free account's app slots.

## What must be true before each phase starts

From `research/SUMMARY.md`, adjusted for the placements above.

| Before | Must be true |
|---|---|
| 2 | The owner has read `spike/MEASUREMENTS.md` and said go. S1, S2, S7, S8 and S16 passed their stop rules |
| 3, Mac half | A scripted iPhone lists as `ios-<id>` in the server's tests. The sharing design is chosen from S12, and the pairing-code route from Phase 1 |
| 3, phone half | The Swift link pairs with the real listener on a Mac |
| 4 | The owner's iPhone lists in `list_browsers` and survives a lock, an app switch and a Wi-Fi change. The Kotlin vector test passes. The projector decisions are made (O13, O14, O15) |
| 5 | A read meets the S4 bar on the ten apps, or the misses are logged. Stop works with the main thread blocked. O16 is answered |
| 6 | Each acting tool passes its device check. The single sink caller is the only route to a touch |
| 7 | An agent finishes a task across two apps with one approval. The owner's designs are in (O23) |
| 8 | Typing is exact for password fields by some method. O28 and O29 are answered |
| 11 | The lease and the full decision order are in place. O34 is answered |
| 12 | DT-S05 says web pages are thin, and the owner confirms the build |
| 13 | The S15 row is read. O35 is put to the owner |
| 14 | The signing script produces a working pair of apps on a second person's Apple ID. O36 and O37 are answered |

## Changes from the approved plan

Each research recommendation, and what this roadmap does with it. The owner can decline any of them. "Decided" marks a placement the owner's brief for this roadmap fixed.

| # | Recommendation | Status | Where, and why |
|---|---|---|---|
| R1 | A row S17 for the system's own surfaces | Applied | Phase 1, as DT-S17. Reading, the one-time-code refusal and approvals depend on it |
| R2 | S7 as a stop rule, at 20 of 20 on four kinds of target | Applied | Phase 1. The stop is in DT-GO. The bar goes to the owner with O2 |
| R3 | S8 at three times after a restart | Applied in part | Phase 1. DT-S08 fixes two times (within ten minutes, more than thirty minutes). The third run is a note, not a requirement |
| R4 | S1 records five starts | Applied | Phase 1. A runner that works from Xcode can exit from its icon |
| R5 | Phase 1 picks and tests the pairing-code route | Applied | Phase 1. Decided. The approved plan's route is the one expected to fail on iOS 27 |
| R6 | S11 extended: thread, stale notification, timings by a person | Applied | Phase 1, with O5. The runner's isolation and the 20 s window rest on it |
| R7 | S12 in four parts, and on a free Apple ID | Applied | Phase 1. The free Apple ID run waits on O4 |
| R8 | S16 as a count, with the probe's cost | Applied | Phase 1. "Always known" cannot be checked as written |
| R9 | S2 and S3 extended | Applied | Phase 1. These are the recorded ways a runner dies or fills a phone |
| R10 | Evidence rules, and a counted `DEVICE-GAP.md` | Applied | Phase 1, criterion 2. Android's device log could not be counted |
| R11 | The spike in Swift 6 mode; check the signing identity first | Applied | Phase 1. The identity check found none on 2026-12-28 |
| R12 | Four small checks | Applied | Phase 1. Each costs minutes while the phone is in hand |
| R13 | One definition of phone kinds, landed alone, with a literal test | Applied | Phase 2, first step. Behaviour is unchanged after it |
| R14 | Wider server scope: wording, the third pin, Android tests at every step | Applied | Phase 2, as OS-WORDS and OS-UNCHANGED |
| R15 | Decide the kind's storage and a mismatch, test four version mixes | Applied | Phase 2, as OS-KIND-STORE and OS-RELAY, with D5 settled in planning |
| R16 | Publish the server change early; echo the kind; name the lowest server version | Applied in part | Publishing is the owner's call (O7). The echo in `device:paired` has no requirement and is left to Phase 2's planning. The version line goes into Phases 7 and 14 |
| R17 | Decide in Phase 2 whether approvals need a server change | Applied | Phase 2, with O8. It touches the server's contract |
| R18 | Begin the shared vectors beside Phase 2 | Applied | Phase 2, criterion 5. Decided. STEP-VECTORS stays owned by Phase 4 |
| R19 | Split Phase 3 into a Mac half and a phone half | Applied | Phase 3. Decided. Two halves, never in flight together, with no new phase number |
| R20 | A stub app and the sharing plumbing in Phase 3 | Applied | Phase 3, as APP-PAIR and APP-STATE. Decided. Phase 7 gives them the owner's design |
| R21 | The supervisor in the path from the first frame | Applied | Phase 3, as TS-SELF-DISABLE. Decided. Later phases fill in its causes |
| R22 | Pause, Stop, the standing notification, own-app refusal, the lock reply and the lease moved forward | Applied | Decided. Stop and the notification in Phase 3, own-app refusal in Phase 4, Pause, the lock reply and the lease in Phase 5 |
| R23 | A failure-proof test case, an exception catch, a blocked-main-actor test | Applied | Phase 3. Cheap proofs of the design's central claim |
| R24 | A first build-and-sign script in Phase 3, with run-time ids | Applied in part | Phase 3 has the script and the run-time ids, and DIST-NOT-STORE. DIST-SIGN closes in Phase 14. Where the team id lives waits on O11 |
| R25 | The strings format trial, the lookup function and the parity rules in Phase 3 | Applied | Phase 3, Mac half. APP-LANG stays owned by Phase 7 |
| R26 | The always-open session first | Applied | Phase 3, criterion 3. One product's behaviour is the only evidence for closing the session |
| R27 | Sibling targets with an import check, and the `FSBAutomation` fallback | Applied | Phase 3. D3 is settled in planning |
| R28 | The CI job's Xcode, simulator and pins | Applied | Phase 3, as RUN-BUILD |
| R29 | The app list with the read engine | Applied | Phase 4, as APP-APPS. Decided |
| R30 | The projector decisions before Phase 4 | Applied | Phase 4, with O13, O14 and O15 |
| R31 | System surfaces, the lasting secret mark, iPhone fixtures, one key function | Applied in part | Phase 4. Whether a "covered" mark may appear in snapshot text is left to planning, because the grammar is shared with Android |
| R32 | Point check, dropped queued calls, pause on owner use, the journal, reply sentences | Applied in part | Phase 5. Pausing on signs of the owner's use has no requirement and goes to the phase's discussion |
| R33 | Research for Phase 6, and the approval-channel stop | Applied | Phase 6, criterion 5 and the research line |
| R34 | Restart help, onboarding from the iPhone's list, a practice prompt | Applied | Phase 7, as BOOT-HELP and APP-ONBOARD. Decided for restart help. The practice prompt needs O23 |
| R35 | Argon2d on the vault's critical path; the codec started earlier | Applied in part | Phase 8 takes O29 before planning and puts the codec first. The codec is not moved into an earlier phase; the owner can ask for that |
| R36 | Research for Phase 8 | Applied | Phase 8's research line |
| R37 | Trigger pattern research, capabilities as approvals, a home for telemetry | Applied | Phase 10. Telemetry, usage and the debug log are homed in Phase 7 as TEL-USAGE, beside the Settings screens that show them |
| R38 | Phase 11 opens with a device question and uses the cloud speech calls | Applied | Phase 11, criterion 1. D14 stays open to the phase's research |
| R39 | Phase 13 has its own questions and go or no-go | Applied | Phase 13. Decided. No other phase depends on it |
| R40 | Signing-script ids, an identity scan, the tools tried, the expiry notice, `.dockerignore` | Applied | Phase 14, as DIST-SIGN, DIST-EXPIRY and DIST-SITE |
| R41 | Phone-free plans sequenced between device plans | Applied | Every phase. Decided. No second track |

No recommendation is declined outright. Six are applied in part: R3, R16, R24, R31, R32 and R35.

## Open disagreements

Where the research files disagree with each other, and the phase that must settle each. Both positions are in `research/SUMMARY.md`.

| # | Subject | Settled in | How |
|---|---|---|---|
| D1 | The runner's entitlements: by build setting, or by an edit after the build | Phase 1 | S12, part one. The build setting is tried first |
| D2 | `Origin` on the iPhone's sockets | Phase 3 | The interop check, Mac half. Recommended: send it |
| D3 | Targets in the core package: two or four | Phase 3 | Planning, Mac half. Recommended: four, with one name for the codec |
| D4 | Counts in `mcp/src` and in the Android tests | Phase 2 | A recount in planning |
| D5 | What the kind's side file holds, and a kind that does not match | Phase 2 | Planning, with the four version mixes written down first |
| D6 | The server's app-id pattern for an iPhone | Phase 2 | Planning. Apple's set is confirmed when the pattern is written |
| D7 | How the pairing code reaches the runner before the designed app | Phase 1 | S1 picks the route, and the hand-over depends on S12. Phase 3 builds it |
| D8 | An approval that needs longer than 20 s | Phase 2 | Planning, with O8 and S11's timings. Phase 6 builds it |
| D9 | The automation session's lifetime | Phase 3 | S3 answers. The always-open session is built first |
| D10 | Design B: how the app and the runner first trust each other | Phase 3 | Planning, and only if S12 failed |
| D11 | An app FSB has not seen: Auto, or refused until added | Phase 4 | O15, before planning. The requirements as written carry Auto and a learned list |
| D12 | The team id in tracked files | Phase 3 | O11 |
| D13 | The strings format: a String Catalog, or generated strings files | Phase 3 | The one-day trial, Mac half. APP-LANG as written carries the catalog |
| D14 | Speech: the cloud calls, or the Speech framework | Phase 11 | The phase's research. Recommended: the cloud calls |
| D15 | Who may open the vault | Phase 8 | S12, then the phase's research and O28 |
| D16 | Phone-free work beside device phases | Settled here | Sequenced between device plans, never beside one. It holds in every phase |
| D17 | Who reads the journal's `source.device` | Phase 5 | A check before the `ios` value is first written, and again in Phase 7 before telemetry is first sent |

## Coverage

All 190 v1 requirements are mapped, each to exactly one phase. None is unmapped and none is mapped twice.

| Phase | Name | v1 requirements | Device |
|---|---|---|---|
| 1 | Device test | 19 | yes |
| 2 | Second phone kind | 28 | no |
| 3 | Runner and bridge | 25 | yes, phone half |
| 4 | Read | 18 | yes |
| 5 | Act | 38 | yes |
| 6 | Guardrails | 5 | yes |
| 7 | The app | 10 | yes |
| 8 | Vault | 10 | yes |
| 9 | Sessions | 8 | yes |
| 10 | Remaining tools | 14 | yes |
| 11 | Voice | 8 | yes |
| 12 | Safari pages | 0 (SAF-01 is v2) | yes, if built |
| 13 | Restart with no computer | 1 | yes |
| 14 | Install, docs, site, release | 6 | yes |
| | Total | 190 | |

Placements that were a judgement, each of which can be moved:

- The fifteen refusals the server makes for any phone before anything is sent (TOOL-H01 to TOOL-H10, TOOL-D28, TOOL-D29, TOOL-A16 to TOOL-A18) are in Phase 2, where the scripted iPhone first shows them.
- TS-TOOL-SURFACE and the two retired names (TOOL-D33, TOOL-D34) are in Phase 3, because the runner refuses by name from its first frame. Phase 10's last criterion checks the whole surface.
- TS-BRIDGE, TS-LAN, STEP-PINS and RD-REMOTE are in Phase 3, where a real iPhone first authenticates. Their server half is shown in Phase 2, and the pins grow as later phases port more.
- DIST-NOT-STORE is in Phase 3, beside the first build and the CI job, as Android's own forbidden-flag scan shipped with its first app phase.
- TS-QUEUE-OWNERSHIP is in Phase 4, where the runner first mints window handles.
- TS-NORETAIN is in Phase 5, where the journal writer is turned on.
- TS-CONSENT, TOOL-S01 and TEL-USAGE are in Phase 7, with the onboarding and the Settings screens.
- RD-DATAMARK is in Phase 10, where the last of its three surfaces arrives.
- RD-LONGACTION is in Phase 11.

Two criteria rest on a decided placement and not on a requirement of their own phase: Phase 1's pairing-code route (criterion 3) and Phase 2's vector groundwork (criterion 5).

## Progress

**Execution Order:**
Phases execute in numeric order, 1 to 14. Phase 12 is skipped if DT-S05 finds web content in the tree. No phase after Phase 1 starts before the owner's go.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Device test | 0/TBD | Not started | - |
| 2. Second phone kind | 0/TBD | Not started | - |
| 3. Runner and bridge | 0/TBD | Not started | - |
| 4. Read | 0/TBD | Not started | - |
| 5. Act | 0/TBD | Not started | - |
| 6. Guardrails | 0/TBD | Not started | - |
| 7. The app | 0/TBD | Not started | - |
| 8. Vault | 0/TBD | Not started | - |
| 9. Sessions | 0/TBD | Not started | - |
| 10. Remaining tools | 0/TBD | Not started | - |
| 11. Voice | 0/TBD | Not started | - |
| 12. Safari pages | 0/TBD | Not started (conditional) | - |
| 13. Restart with no computer | 0/TBD | Not started | - |
| 14. Install, docs, site, release | 0/TBD | Not started | - |
