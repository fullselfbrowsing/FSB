# Roadmap: FSB for Android

## Overview

One milestone covers the whole architecture. Seven phases split owner slices 0–4. They do not drop parity or distribution, and they do not add an eighth phase for design, safety, or Play. There is no v2. The nearby-phone release is Phase 3, and that release includes the on-device safety rails. Design tokens from FSB PR #173 ship with the surface that draws them. The owner dropped the remote phone and the task runner on the phone on 2026-12-15, and Phase 4's relay code was removed. This run does not `fly deploy` and does not push or open a pull request against `fullselfbrowsing/FSB`.

Granularity is standard. Mode is mvp. Execution is sequential and YOLO: log a missing Pixel, Samsung, logged-in third-party app, or Fly credential, and continue.

## Milestones

- 🚧 **v1.0 Whole architecture** — Phases 1-7 (in progress)

## Phases

**Phase Numbering:**

- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

- [x] **Phase 1: Measurement spike** - Measure tokens, fidelity, latency, and ref stability; the spike is not the product (completed 2026-12-02)
- [ ] **Phase 2: Hub seam** - Vendor the server and accept an authenticated device socket on loopback only (open after integration audit)
- [x] **Phase 3: Nearby phone** - Drive a nearby phone over stdio with the safety rails in this release (completed 2026-12-11)
- [x] **Phase 4: Remote phone** - Dropped 2026-12-15: no remote phone and no task runner on the phone. Quick task 261215-v1r removed its code
- [x] **Phase 5: Vault, triggers, memory** - Keystore vault, live-observe triggers, and package-keyed memory (completed 2026-12-11)
- [x] **Phase 6: Capabilities, replay, classifier** - Intents, signed replay, and a classifier that can unbind (completed 2026-12-11; Phase 9 replaced the replay with look-only playback)
- [x] **Phase 7: Distribution record** - Signed APK, ADB as the documented default, Play left as a written decision (completed 2026-12-11)
- [x] **Phase 8: Wi-Fi pairing** - Pair and drive a phone on the same Wi-Fi with no cable, over a pinned TLS listener (completed 2026-12-11)
- [x] **Phase 9: Session playback** - Watch a recorded session on the phone: a still at every agent action with FSB's overlay re-drawn live, in place of the action replay (completed 2026-12-11)
- [ ] **Phase 10: One server** - One MCP server where a paired phone is another browser, on the vendored server moved to upstream 0.95.0
- [ ] **Phase 11: Redesign** - The whole app rebuilt to the owner's design of 21 December 2026, with its new features and in 14 languages
- [ ] **Phase 12: Onboarding** - The first screens rebuilt as the owner's five-step onboarding of 22 December 2026, which every later pairing goes through too
- [ ] **Phase 13: Settings** - The Settings tab rebuilt 1:1 to the owner's design of 22 December 2026: a home with a live connection card, and one page per topic

## Phase Details

### Phase 1: Measurement spike

**Goal:** A throwaway harness records tokens, fidelity, latency, and RecyclerView ref stability, or a logged device gap, and is not imported by android/ or vendor/fsb/.
**Mode:** mvp
**Depends on**: Nothing (first phase)
**Requirements**: RD-SPIKE
**Success Criteria** (what must be TRUE):

  1. The measurement table of tokens, fidelity, latency, and RecyclerView ref stability exists, or the device gap is logged, and neither android/ nor vendor/fsb/ imports the spike.
  2. Any grammar change is written in MEASUREMENTS.md before Phase 2 freezes tool-result fixtures and before Phase 3 commits the projector.
  3. The spike does not declare isAccessibilityTool and is not the product; it may be ugly.
  4. The repo-boundary check starts here and is re-checked in Phase 2, where TS-REPO is mapped: this phase does not push or open a pull request against fullselfbrowsing/FSB.

**Plans:** 1/1 plans complete

Plans:

- [x] 01-01-PLAN.md — Throwaway spike harness: fixture serializer, ugly local page, measurement table, and import check

**Research:** skip — the spike is the research. Do not give it a product architecture.

TS-REPO maps to Phase 2 only. The boundary check starts in this phase and is re-checked later. The spike stays off the install path.

### Phase 2: Hub seam

**Goal:** Vendored fsb-mcp-server 0.11.5 at vendor/fsb/ stays on SDK 1.29.0, accepts an authenticated device socket on loopback only, keeps the queue and ownership rules, fixes the selector and element-cap defects, and proves the server half of QR pairing plus a separate LAN listener.
**Mode:** mvp
**Depends on**: Phase 1
**Requirements**: TS-BRIDGE, TS-LAN, TS-SDK-PIN, TS-REPO, TS-QUEUE-OWNERSHIP, TS-TOOL-SURFACE, TS-DEFECTS
**Success Criteria** (what must be TRUE):

  1. new WebSocketBridge({ host: '0.0.0.0' }) still throws BRIDGE_NON_LOOPBACK_BIND.
  2. A fake device socket with the wrong secret receives no forward mcp:* traffic, no snapshots, and no relay state that names other devices; a correct socket receives a server-stamped device, and a client-supplied device is ignored.
  3. The ten hidden tools and the Phase 4-6 tools are absent from the --phone advertisement, not registered as fake successes.
  4. vendor/fsb/ has no .git, no upstream remote, no publish workflow, and private true; the SDK pin is still 1.29.0; a repo-root check fails if a plan would push or open a pull request against fullselfbrowsing/FSB.
  5. The LAN listener is a separate authenticated listener that injects a socket, it is finished in this phase and not moved to Phase 4, and adb reverse remains the path Phase 3 must ship.

**Plans:** 3/3 plans complete

Plans:
**Wave 1**

- [x] 02-01-PLAN.md — Vendor the pinned server and accept an authenticated device socket on loopback

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 02-02-PLAN.md — Prove the server half of QR pairing and the separate LAN listener

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 02-03-PLAN.md — Filter the --phone tool surface and fix selector, element-cap, and ownership defects

**Research:** skip — the seam is file-anchored. Do not codemod the SDK.

The server half of TS-QR and TS-NEARBY is proven here: a terminal QR a fake socket can complete, and the authenticated listener. Those two requirement IDs close in Phase 3, when the phone scans the QR and install --phone can run the cross-app task. Do not cut the listener. The hub itself stays loopback-only.

### Phase 3: Nearby phone

**Goal:** A coding agent completes a cross-app task on a nearby phone over stdio, the consent screen and on-device rails ship with that release, and run_task, stop_task, and get_task_status stay hidden.
**Mode:** mvp
**Depends on**: Phase 2
**Requirements**: TS-SERVICE, TS-GRAMMAR, TS-DISPATCH-FIELDS, TS-REFS, TS-VERIFY, TS-STUCK, TS-PASSWORD-MASK, TS-SCREENSHOT, TS-NEARBY, TS-QR, TS-PING, TS-ENVELOPE, TS-RECORDER, TS-NOGO, TS-SELF-DISABLE, TS-PAUSE, TS-GATES, TS-OTP, TS-INDICATOR, TS-KILL, TS-CONSENT, TS-DATAMARK, TS-NORETAIN, TS-NOT-TOOL, TS-VISIBILITY, RD-DESIGN, TOOL-D01, TOOL-D02, TOOL-D03, TOOL-D04, TOOL-D05, TOOL-D06, TOOL-D07, TOOL-D08, TOOL-D09, TOOL-D10, TOOL-D11, TOOL-D12, TOOL-D13, TOOL-D14, TOOL-D15, TOOL-D16, TOOL-D17, TOOL-D18, TOOL-D19, TOOL-D20, TOOL-D21, TOOL-D23, TOOL-D24, TOOL-D25, TOOL-D33, TOOL-D34, TOOL-A01, TOOL-A02, TOOL-A03, TOOL-A04, TOOL-A05, TOOL-A06, TOOL-A07, TOOL-A08, TOOL-A09, TOOL-A10, TOOL-A11, TOOL-A12, TOOL-A13, TOOL-A14, TOOL-A15, TOOL-H01, TOOL-H02, TOOL-H03, TOOL-H04, TOOL-H05, TOOL-H06, TOOL-H07, TOOL-H08, TOOL-H09, TOOL-H10
**Success Criteria** (what must be TRUE):

  1. Manifest and service XML do not contain isAccessibilityTool, and CI grep fails the build if that string, QUERY_ALL_PACKAGES, SMS permissions, notification-listener, device-admin, dataSync, android:process, or FLAG_REQUEST_FILTER_KEY_EVENTS appears.
  2. Password nodes are masked in the first snapshot, in DOM JSON, and in anything the recorder writes, and a ref miss returns refStale and performs no gesture.
  3. There is no confirmed parameter; while a gate is open, click, click_at, press_enter, press_key, navigate, global actions, and IME commits perform nothing, and confirmation UI is absent from the snapshot.
  4. install --phone uses ADB and an explicit serial, prints a single-use QR that expires in 60 seconds, does not log the payload, and does not claim ADB skips Restricted Settings; product accent is #ff6b35 and overlay accent is #ff8c00, and they are not swapped.
  5. JVM tests for grammar, hash, envelope, tool classification, and the safety rules pass without a device; the cross-app demo runs if an emulator can run it, otherwise the gap is logged; run_task, stop_task, and get_task_status are not advertised and not faked.

**Plans:** 10/10 plans complete

Plans:
**Wave 1**

- [x] 03-01-PLAN.md — Consent shell, locked tokens, and the forbidden-flag scan

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 03-02-PLAN.md — Indicator, overlay badge, and kill switch

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 03-03-PLAN.md — Safety supervisor, confirmation freeze, and hidden-tool refusals

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 03-04-PLAN.md — QR scan and the loopback envelope client

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 03-05-PLAN.md — Snapshot grammar, refs, and password mask

**Wave 6** *(blocked on Wave 5 completion)*

- [x] 03-06-PLAN.md — Direct actions, verifier, and stuck stop

**Wave 7** *(blocked on Wave 6 completion)*

- [x] 03-07-PLAN.md — Coordinate, scroll, and app-switch tools

**Wave 8** *(blocked on Wave 7 completion)*

- [x] 03-08-PLAN.md — Reads, screenshot fallback, recorder, and absent tools

**Wave 9** *(blocked on Wave 8 completion)*

- [x] 03-09-PLAN.md — install --phone and the cross-app gap log

**Wave 10**

- [x] 03-10-PLAN.md — Device-only routing, native confirmation, and Android read and window corrections

**UI hint**: yes
**Research:** targeted only — the confirmation control the frozen executor cannot reach, and the API 30-32 path when ACTION_SET_TEXT fails. Do not re-research whether the rails exist.

This is the safety-rail release. TOOL-A16, TOOL-A17, and TOOL-A18 are mapped to Phase 4. Phase 3 must not advertise them and must not fake them. RD-DESIGN closes here, on every Phase 3 surface. Later surfaces reuse these tokens; they do not get a design phase. Fixtures may be read from spike/. android/ must not import the spike.

### Phase 4: Remote phone

**Status (2026-12-15):** dropped. The owner said there is no relay server and no autopilot on the app, and chose to remove the code. Quick task 261215-v1r removed `deploy/fsb-server`, `vendor/fsb/mcp/src/relay/`, the `remotes[]` entry, the phone's relay pairing and placeholder task handles, and the FCM wake policy. RD-REMOTE, RD-LONGACTION, and TOOL-A16 to TOOL-A18 were rewritten as refusals; the other eight remote IDs are out of scope. RD-FGS stays: the foreground service holds the cable and Wi-Fi socket too. What follows is the phase as it was planned.

**Goal:** The same cross-app task runs through the existing Fly app fsb-server, the consent screen names the remote agent, and this run does not fly deploy.
**Mode:** mvp
**Depends on**: Phase 3
**Requirements**: RD-REMOTE, RD-OAUTH, RD-WIRES, RD-DISCONNECT, RD-IDEMPOTENT, RD-LONGACTION, RD-FGS, RD-FCM, RD-DASHBOARD, RD-DIRECTORY, RD-DUMBPIPE-DOC, TOOL-A16, TOOL-A17, TOOL-A18
**Success Criteria** (what must be TRUE):

  1. A local relay harness proves an in-flight call becomes device_disconnected when the socket drops, inside the client timeout, and a retry with the same handle does not gesture twice.
  2. Logs from that harness contain no snapshot body and no image bytes, and the relay does not write screen content to /data.
  3. Tool descriptions state that the operator can see trees and screenshots and that nothing is persisted; MOUNT.md names the new paths, forbids /ws, /api/pair, /dashboard, and screen writes, and there is no second fly.toml app name.
  4. OAuth tokens not issued for this server are rejected, sessions are not authentication, and the phone's device credential is not the client's MCP access token.
  5. The manifest forbids dataSync; if a phone or Fly credential is absent the gap is logged, and this run does not fly deploy.

**Plans:** 7/7 plans complete

- [x] 04-01-PLAN.md
- [x] 04-02-PLAN.md
- [x] 04-03-PLAN.md
- [x] 04-04-PLAN.md
- [x] 04-05-PLAN.md
- [x] 04-06-PLAN.md
- [x] 04-07-PLAN.md
- [x] 04-02-PLAN.md
- [x] 04-03-PLAN.md
- [x] 04-04-PLAN.md
- [x] 04-05-PLAN.md
- [x] 04-06-PLAN.md
- [x] 04-02-PLAN.md
- [x] 04-03-PLAN.md
- [x] 04-04-PLAN.md
- [x] 04-05-PLAN.md
- [x] 04-06-PLAN.md
- [x] 04-02-PLAN.md
- [x] 04-03-PLAN.md
- [x] 04-04-PLAN.md
- [x] 04-05-PLAN.md
- [x] 04-06-PLAN.md
**UI hint**: yes
**Research:** yes — OAuth 2.1 on the existing Express 4 process, both wire shapes, the idempotency handle, and the Fly mount. Do not research a new Fly app.

TS-CONSENT stays mapped to Phase 3. This phase names the remote agent on that same screen. RD-DESIGN stays mapped to Phase 3; the dashboard and remote consent use those tokens. The dumb-pipe alternative is a document, not a build. Do not create a Fly app.

### Phase 5: Vault, triggers, memory

**Goal:** The agent fills a Keystore credential on the phone screen, runs live-observe triggers, and reads package-keyed memory, and raw secrets never cross the socket.
**Mode:** mvp
**Depends on**: Phase 4
**Requirements**: RD-VAULT, RD-TRIGGERS, RD-MEMORY, TOOL-A19, TOOL-A20, TOOL-A21, TOOL-A22, TOOL-A23, TOOL-A24, TOOL-A25, TOOL-A26, TOOL-D22, TOOL-D31, TOOL-D32
**Success Criteria** (what must be TRUE):

  1. A test asserts the socket payload for a fill has ids and masked metadata only, and fill_credential has no password or otp field.
  2. If the node is sensitivity-hidden and the action is denied, the phone stops and hands over to the human; it does not OCR and it does not add isAccessibilityTool.
  3. An absent vault is an honest "not unlocked / none saved," not a success with empty secrets.
     - 2026-12-16 note (quick 261216-11l): a list with nothing saved is now an empty list with the status "none saved for this app". No secret, and no fill, is ever faked: a fill with nothing saved still fails with vault_empty.
  4. refresh-poll is not implemented and not advertised, and memory is keyed by package; the web catalog is not copied in as phone capabilities.
  5. Phase 3 masking, datamark, and confirmation freeze still pass; this phase does not weaken them.

**Plans:** 2/2 plans complete

- [x] 05-01-PLAN.md
- [x] 05-02-PLAN.md
- [x] 05-02-PLAN.md
- [x] 05-02-PLAN.md
- [x] 05-02-PLAN.md
**UI hint**: yes
**Research:** skip — Keystore plus BiometricPrompt, and the existing condition engine. Planning picks the dozen guide packages. Do not drop that row.

RD-DESIGN stays mapped to Phase 3. Vault surfaces use those tokens. This phase does not add the rails.

### Phase 6: Capabilities, replay, classifier

**Goal:** The agent invokes an intent capability through the existing gate, replays a session only after one approval screen, and a classifier can flag a fixture and unbind the service.
**Mode:** mvp
**Depends on**: Phase 5
**Requirements**: RD-CATALOG, RD-REPLAY, RD-CLASSIFIER, RD-DATAMARK, TOOL-A27, TOOL-A28, TOOL-D26, TOOL-D27, TOOL-D28, TOOL-D29, TOOL-D30
**Success Criteria** (what must be TRUE):

  1. invoke_capability resolves the package, then classifies, immediately before launch, and a RemoteInput reply is a send that hits the Phase 3 gate.
  2. EXECUTE_APP_FUNCTIONS is not called and not requested.
  3. Replay of a messaging step stores "opened chat, tapped Send," not the text, and the one approval card is excluded from the snapshot.
  4. The classifier flags at least one fixture the Phase 3 hook was built to accept; on a flag the service unbinds and explains, and if unsure it self-disables.
  5. Datamark on logs, replay, and capability results does not regress Phase 3 marking, and isAccessibilityTool is still absent.

Phase 9 removed the action replay on 2026-12-11. RD-REPLAY, TOOL-D28 and TOOL-D29 now describe look-only playback and two replay tools that are absent on the phone. Criterion 3 holds for the journal and the logs; the approval card no longer exists.

**Plans:** 2/2 plans complete

- [x] 06-01-PLAN.md
- [x] 06-02-PLAN.md
- [x] 06-02-PLAN.md
- [x] 06-02-PLAN.md
**UI hint**: yes
**Research:** yes — classifier model, threshold, and dataset. Capability descriptors are specified enough that research stays on the classifier.

RD-DESIGN stays mapped to Phase 3. The approval card uses those tokens. This phase replaces the Phase 3 classifier hook; it does not add the rails, and it must not declare isAccessibilityTool.

### Phase 7: Distribution record

**Goal:** A signed release APK exists, install --phone is the documented default, and the autonomous agent stays off Play as a written decision.
**Mode:** mvp
**Depends on**: Phase 6
**Requirements**: RD-RELEASE, RD-ADB-DEFAULT, RD-LIMITED, RD-PILOT-NOTE, RD-PLAY-DECISION
**Success Criteria** (what must be TRUE):

  1. A signed APK exists, produced with apksigner v2+v3; the keystore is not in git; there is no Play App Signing, no Play listing, and no Accessibility declaration workflow.
  2. Docs name the Restricted Settings tap and do not claim ADB skips it, and they do not tell ADB users to complete the advanced flow.
  3. Pilot markets are named and re-checked rather than baked into code, verification countries are a different list, and docs state that ADB installs are not subject to developer verification.
  4. The limited-distribution device cap is re-read from the official FAQ at planning time and is not hardcoded as 20, and the Play-SKU text is a decision record with no scripted-SKU code and no isAccessibilityTool.
  5. If the verified-developer account cannot be created, that gap is logged and the signed APK still exists; the Phase 2 repo-boundary check still passes.

**Plans:** 2/2 plans complete

- [x] 07-01-PLAN.md
- [x] 07-02-PLAN.md
**Research:** skip — documentation and a FAQ re-check at planning time. Not a Play phase.

### Phase 8: Wi-Fi pairing

**Goal:** A phone and a computer on the same Wi-Fi pair by QR and work with no cable. The phone dials a separate TLS listener and trusts only the certificate fingerprint carried in the QR. The hub stays loopback-only.
**Mode:** mvp
**Depends on**: Phase 7
**Requirements**: TS-LAN
**Success Criteria** (what must be TRUE):

  1. fsb-mcp-server --phone starts the separate listener with TLS on port 7227 unless --no-lan is passed, and new WebSocketBridge({ host: '0.0.0.0' }) still throws BRIDGE_NON_LOOPBACK_BIND.
  2. The listener refuses to start on a non-loopback host without TLS, and it drops a peer whose address is not private or loopback before the upgrade.
  3. pair --phone prints a 60-second QR with purpose fsb-device-lan, a wss:// dial on a private IPv4 address, and the certificate's SHA-256 fingerprint; --usb still prints the loopback QR.
  4. The phone accepts that QR only for a private IPv4 wss:// dial with a well-formed fingerprint, completes TLS only when the server certificate matches the fingerprint, and never opens a Wi-Fi dial without one.
  5. A phone attached through the listener receives calls when another process owns port 7225, and it reconnects with device:auth over the same pinned TLS after the server restarts.
  6. If no phone or emulator is available for the end-to-end check, that gap is logged in android/DEVICE-GAP.md and the automated checks still pass.

**Plans:** 3/3 plans complete

Plans:
**Wave 1**

- [x] 08-01-PLAN.md — Certificate, TLS listener, phone-mode startup, and the Wi-Fi code from pair --phone

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 08-02-PLAN.md — Phone allowlist for the Wi-Fi dial, pinned TLS, stored fingerprint, and the failure message

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 08-03-PLAN.md — Installer ends on the Wi-Fi code, documentation, full verification, and the device record

**Research:** skip — the approved implementation plan names the files, the QR format, and the tests.

Relay fallback when Wi-Fi fails, automatic discovery after an address change, and a cable-free first install are not in this phase.

### Phase 9: Session playback

**Goal:** The Sessions tab plays back what the agent did, look-only: a still of the screen at every agent action, with FSB's overlay animation drawn again by the player at the display's frame rate. Recording never shows a permission prompt. The Phase 6 action replay is removed.
**Mode:** mvp
**Depends on**: Phase 8
**Requirements**: RD-PLAYBACK, RD-PLAYBACK-NOPROMPT, RD-PLAYBACK-FPS, RD-PLAYBACK-GUARD, RD-PLAYBACK-CAPS
**Success Criteria** (what must be TRUE):

  1. Recording a session shows no permission prompt: stills come from AccessibilityService.takeScreenshot, the manifest gains no permission and no service, and the forbidden scan fails on any reference to MediaProjection.
  2. In playback the overlay is drawn by the same painter as the live overlay, from playback time, at the display's frame rate. The 90th-percentile frame time is under 33 ms on a device or emulator, or the gap is logged in android/DEVICE-GAP.md and the figure is reported as unmeasured.
  3. A recorded session has a still at its first action and after every action. A screen where a screenshot would be refused for privacy is a named slate, and no still carries a frozen glow bead.
  4. Recordings stay in app-private storage within the caps: 16 MiB or 200 actions per recording, 256 MiB total, 30 sessions, 30 days. Only metadata crosses the bridge, and recording never causes a refused agent capture_screenshot.
  5. replay_session and get_session_replay are absent on the phone (TOOL_ABSENT), the approve-and-execute replay code is gone, and list_sessions, get_session_detail, and get_logs still work, including for rows written before this phase.
  6. Each Sessions row offers Watch and Delete. Playback cannot tap, type, or send, and the same playback time shows the same frame after a seek or a speed change.

**Plans:** 3/3 plans complete

Plans:

- [x] 09-01-PLAN.md — Remove the action replay from the phone and take the two replay tools off the phone surface
- [x] 09-02-PLAN.md — Capture and store: shared overlay painter, quiet capture frame, screenshot gate, recording store with caps, recorder wired into the service
- [x] 09-03-PLAN.md — Storyboard, the look-only player, the Sessions rows, requirements and documents

**UI hint**: yes
**Research:** skip — the approved implementation plan names the files and the tests, and the screenshot rate limit and capability were checked against the Android source and reference on 2026-12-11.

Screen video, MediaProjection, fetching a recording from the terminal, export to the gallery, and motion inside the app between stills are not in this phase.

**After the merge with Phase 10 (quick task 261212-li5, 2026-12-12):** on the one server, get_session_replay and replay_session are in the tool list, because the list is the browser's too. Called on a phone, either is refused with TOOL_NOT_ON_PHONE and a hint, and nothing is sent. That replaces the TOOL_ABSENT of success criterion 5; the rest of that criterion stands.

### Phase 10: One server

**Goal:** One MCP server. The vendored server moves to upstream 0.95.0, a paired phone is a third browser kind (android) beside chrome and safari, the agent picks it with the same browser argument, and an agent can pair a phone from chat by showing the QR as an image. The --phone flag is only for install and pairing.
**Mode:** mvp
**Depends on**: Phase 8
**Requirements**: OS-BASE, OS-NOFLAG, OS-SLOT, OS-LIST, OS-REFUSE, OS-ADAPT, OS-PAIR, OS-LAN-START, OS-RELAY, OS-DIFF, OS-PHONE
**Success Criteria** (what must be TRUE):

  1. vendor/fsb/mcp is upstream 0.95.0 at 1a9abc52db57d1365b9d6318aa908f20d24afc82, recorded in vendor/fsb/UPSTREAM.md, plus the phone work, and a hub test with a fake extension socket shows stock browser behaviour unchanged.
  2. The running server takes no phone flag. stdio --phone is accepted and ignored with one stderr line. install --phone and pair --phone still work.
  3. An authenticated phone socket is a slot of kind android. list_browsers lists it, browser: "android" or its key routes a session to it, later calls in that session stay on it, and a phone is never the default target.
  4. A browser-only tool called on a phone is refused with TOOL_NOT_ON_PHONE and nothing is sent. The extra back tool is gone.
  5. pair_phone returns the QR as a PNG image block, the path of a saved PNG, and a text QR. The code works once, lasts 60 seconds, and a second code voids the first.
  6. A second server process lists and reaches the phone through the hub, and a phone attached to this process is still reachable when a stock FSB server owns port 7225.
  7. runtime.ts, tools/manual.ts, and tools/read-only.ts differ from upstream by a few lines at most.
  8. If no phone is available for the by-hand check, that gap is logged in android/DEVICE-GAP.md and the automated checks still pass.

**Plans:** 7/7 plans complete

Plans:
**Wave 1**

- [x] 10-01-PLAN.md — Move the vendored server to upstream 0.95.0, re-apply the small edits, and show stock hub behaviour with a fake extension

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 10-02-PLAN.md — The android kind and the never-default rule, a phone socket as a slot after it authenticates, liveness, accepted frames, and the pin exemption

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 10-03-PLAN.md — Sends to a phone with the bridge answering agent:register, the phone through a relay, and a local phone reachable in every bridge mode

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 10-04-PLAN.md — The phone adapter and its hook, TOOL_NOT_ON_PHONE, the vault arguments, the phone prompt, and the remaining red tests

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 10-05-PLAN.md — The phone in list_browsers, pair_phone from chat, the Wi-Fi listener with no flag, and the ignored --phone flag

**Wave 6** *(blocked on Wave 5 completion)*

- [x] 10-06-PLAN.md — Phone diagnostics and recents, the relay harness, records, full verification, and the device gap

**Wave 7** *(blocked on Wave 6 completion)*

- [x] 10-07-PLAN.md — Gap closure for OS-BASE and OS-RELAY: phone state in ~/.fsb/phone-auth.json, bridge-auth.ts and the native-host bootstrap back to upstream text, the one-time migration, and the tests that show the browser pairing file untouched

**Research:** skip — the owner-approved plan and its research file name the files, the routing model, and the tests.

**Status after 10-06:** all six plans are executed and the phase is not marked complete. Success criteria 1 and 6 are not fully shown: OS-BASE and OS-RELAY are left open in REQUIREMENTS.md with the reason under each. Nothing was run on a phone or against a stock FSB server; see android/DEVICE-GAP.md. The code review and the phase verification are still to come.

**Gap closure planned (10-07):** one plan in wave 7 is planned to close the two gaps behind OS-BASE and OS-RELAY. Both trace to phone state in the shared ~/.fsb/bridge-auth.json (10-CONTEXT.md D-46 to D-50, deferred-items.md items 1 and 6). It was executed on 2026-12-11; see the next paragraph. No step in it starts a real stock FSB server; that check stays in android/DEVICE-GAP.md.

**Status after 10-07:** all seven plans are executed and the phase is not marked complete. Plan 10-07 closed the two gaps behind success criteria 1 and 6. Phone bindings, pairing codes, and the agent cap are in ~/.fsb/phone-auth.json. bridge-auth.ts and native-host/bootstrap.ts are upstream's bytes again. A ~/.fsb/bridge-auth.json that still holds phone keys from an earlier build is moved once, at the start of every command, before the command reads it. OS-BASE and OS-RELAY are ticked in REQUIREMENTS.md by the evidence rule in 10-07-PLAN.md, with what was not run under each. The vendored suite ended at 321 tests with 0 fail, 0 cancelled, and 0 skipped, and the relay harness at 34 of 34. Still not run: a real stock FSB server beside this build, a phone, an emulator, and a real MCP client. The tick on OS-RELAY reached a phone on this process's Wi-Fi listener and no further. The step to run by hand is in android/DEVICE-GAP.md.

**Status after the code review (2026-12-12):** the deep review found 48 issues (5 critical, 22 warnings, 21 info) and a re-review of the fixes found 5 more. All critical and warning findings are fixed; 16 of 21 info items are fixed and 5 are left with a reason (10-REVIEW-FIX.md, 10-REVIEW-FIX-2.md). The cable link no longer tunnels the hub port: `adb reverse tcp:7225 tcp:7228` ends at a loopback listener that takes only a phone (D-51 to D-55), so no app on the phone can reach the hub's relay role, and a cable phone attaches whatever owns port 7225. The vendored suite is 431 tests with 0 fail, the relay harness 34 of 34, the Android unit tests 120 with 0 failures and 1 skipped by design, and the Wi-Fi interop check passes. Phase verification (10-VERIFICATION.md) is human_needed: every success criterion holds in the code, and the checks that need a phone or a real stock FSB server are in 10-HUMAN-UAT.md. The phase stays unmarked until the owner approves.

RD-LONGACTION and RD-FCM stay open and are not in this phase. (2026-12-15: both were closed by dropping the task runner and the remote phone in quick task 261215-v1r.) Session playback (Phase 9) removes get_session_replay and replay_session; this phase builds nothing new on those two tools.

## Coverage

145/145 v1 requirements mapped to exactly one phase. Unmapped: 0. No v2. Phase 8 was added after the integration audit to close TS-LAN. Phase 9 was added on 2026-12-11 to replace the Phase 6 action replay with look-only playback; it adds the five RD-PLAYBACK requirements. Phase 10 was added on 2026-12-11 with eleven OS requirements for the one-server work.

| Phase | Count | Closes |
|-------|------:|--------|
| 1. Measurement spike | 1/1 | Complete | 2026-12-02 |
| 2. Hub seam | 3/3 | Audit gaps | - |
| 3. Nearby phone | 10/10 | Complete | 2026-12-11 |
| 4. Remote phone | 7/7 | Dropped | 2026-12-15 |
| 5. Vault, triggers, memory | 2/2 | Complete | 2026-12-11 |
| 6. Capabilities, replay, classifier | 2/2 | Complete | 2026-12-11 |
| 7. Distribution record | 2/2 | Complete | 2026-12-11 |
| 8. Wi-Fi pairing | 3/3 | Complete    | 2026-12-11 |
| 9. Session playback | 3/3 | Complete    | 2026-12-11 |
| 10. One server | 7/7 | In Progress | - |
| 11. Redesign | 12/12 | In Progress | - |
| 12. Onboarding | 10/10 | In Progress | - |
| 13. Settings | 16/16 | In Progress | - |
| 14. Voice autopilot | 7/7 | In Progress | - |
| 15. Voice lock | 2/3 | In Progress | - |

Split work, not a second mapping: The separate listener for TS-LAN is proven in Phase 2; that ID closes in Phase 8, when the listener starts in production and the phone dials it. TS-REPO closes in Phase 2 and is re-checked in Phase 1 and Phase 7. The server half of TS-QR and TS-NEARBY is proven in Phase 2; those IDs close in Phase 3. TOOL-A16, TOOL-A17, and TOOL-A18 stay unadvertised in Phase 3, and were closed on 2026-12-15 as refusals on every phone. RD-DESIGN closes in Phase 3; later surfaces reuse those tokens.

### Open integration gaps

The GSD integration audit reopened Phase 2 for the cable-free LAN entry point and Phase 4 for provider-backed tasks and FCM wiring. The Phase 4 gaps were closed on 2026-12-15 by dropping both: there is no task runner on the phone and no remote phone (quick task 261215-v1r). The ADB release candidate and the Phase 5–7 features are complete within the recorded device and account limits. [Milestone audit](v1.0-MILESTONE-AUDIT.md)

### Phase 11: Redesign
**Goal**: Every screen of the phone app matches the owner's design of 21 December 2026, light and dark, with the new features it draws and without the ones it drops
**Depends on**: Phase 10
**Requirements**: none new; the owner's design and the approved plan are the contract (11-CONTEXT.md)
**Success Criteria** (what must be TRUE):
  1. Overview, Sessions, Safeguard, Vault, Settings, Help, pairing, the splash, the player, the approval sheets and the notifications match the design on a 384 x 832 dp screen in light and dark
  2. The owner can read tokens, cost and success rate per day, delete a session and undo it, save a recording to the gallery, scan a card, and export a debug log that holds no screen text and no secret
  3. The agent can use every saved login, and never sees or fills the lock screen PIN
  4. The test lock screen, Auto-Login, the test PIN and the vault groups are gone from the app
  5. The app reads in English and 13 more languages, chosen in Settings
**Plans**: 12 plans

Plans:
**Wave 1**
- [x] 11-01-PLAN.md — Foundation: the design vendored, strings in resources, shared pieces, test lock and Auto-Login removed
- [x] 11-02-PLAN.md — Splash, pairing, stopped
- [x] 11-03-PLAN.md — Overview and its graphs
- [x] 11-04-PLAN.md — Sessions and the player
- [x] 11-05-PLAN.md — Save to gallery
- [x] 11-06-PLAN.md — Safeguard
- [x] 11-07-PLAN.md — Settings and Help
- [x] 11-08-PLAN.md — Vault
- [x] 11-09-PLAN.md — Card types and the card scan
- [x] 11-10-PLAN.md — Over other apps and notifications
- [x] 11-11-PLAN.md — Languages
- [x] 11-12-PLAN.md — Review, documents and the device record

### Phase 12: Onboarding
**Goal**: A new install opens on the owner's onboarding of 22 December 2026, built 1:1: Welcome, Access, Pair, Allow and Done on one z-axis, in light and dark, and every later pairing goes through the same steps
**Depends on**: Phase 11
**Requirements**: none new; the owner's design (`design/fsb/onboarding/`) and their four answers of 2026-12-22 are the contract (12-CONTEXT.md)
**Success Criteria** (what must be TRUE):
  1. Each step and state matches the design's picture on a 384 x 832 dp screen in light and dark, and all five steps fit a 360 x 640 dp phone without scrolling
  2. The steps move by their buttons, a vertical swipe and the step rail, flying through what was pressed or scanned as the extension's onboarding does; with Reduce Motion they fade
  3. Access holds until FSB is on in Accessibility; Pair reads the code with the camera inside the step; Allow pairs and shows Paired, a computer out of reach, or an expired code; Done shows the setup, or that it was skipped
  4. The onboarding shows until it is done or skipped, and after that the app opens on Overview; Overview's Pair, Pair again and Guided setup open the onboarding, and the old scan screen and review page are gone
  5. Every word is in English and 13 more languages
**Plans**: 10 plans

Plans:
**Wave 1**
- [x] 12-01-PLAN.md — Foundation: the palettes, the icons, the state machine, the onboarded flag and its migration, fit values
- [x] 12-06-PLAN.md — Languages: every onboarding word in English and 13 more languages, and OnboardingCopy

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 12-02-PLAN.md — The flight engine and the stage's motions, as plain functions with golden tests

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 12-03-PLAN.md — The stage: planes, rail, cue, swipe, keys, Reduce Motion

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 12-04-PLAN.md — Welcome, Access and Done, and the shared parts

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 12-05-PLAN.md — Pair: the finder with the camera inside it, and the onboarding's model

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 12-07-PLAN.md — Allow, and the five steps on one stage

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 12-08-PLAN.md — The onboarding as the one pairing path: routing, the guard move, the old scanner removed

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 12-09-PLAN.md — The old pages' copy and its 25 strings deleted

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 12-10-PLAN.md — Emulator check against the owner's pictures, and the records

### Phase 13: Settings
**Goal**: The Settings tab matches the owner's design of 22 December 2026, 1:1, in light and dark: a home with a live connection card and a short list, one page per topic, and every choice applied as it is tapped
**Depends on**: Phase 11. It is built beside Phase 12, in its own worktree, and merged after Phase 12's last plan (D-01)
**Requirements**: none new; the owner's design (`design/fsb/settings/`) and their answers of 2026-12-22 are the contract (13-CONTEXT.md)
**Success Criteria** (what must be TRUE):
  1. The Settings home, every page, menu and confirm, and each connection state match the design's picture on a 384 dp wide screen in light and dark
  2. A choice applies when it is tapped, and there is no Save bar. Unpair, Delete all recordings, Reset usage metrics and Clear app memory ask first
  3. The connection card shows the round trip to the computer, measured about every 2 s while Settings shows, and its trace is orange while bound, grey while reconnecting and red once disconnected, still with Reduce Motion
  4. Screenshot detail and Install ID are kept in the new style; Background agents and Blocked services are not shown
  5. Every word is in English and 13 more languages
**Plans**: 16 plans

Plans:
**Wave 1**
- [x] 13-01-PLAN.md — Words: the 26 new keys in English and 13 more languages, and SettingsCopy
- [x] 13-02-PLAN.md — Round trip: BridgeClient times one ping at a time against the hub's pong, fast pings on request, HandsetState publishes it
- [x] 13-03-PLAN.md — The 11 ic_st_ icons, the Settings palette and motion, with SettingsParityTest
- [x] 13-04-PLAN.md — Writes on tap (SettingsWrites) and the page stack (SettingsStack)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 13-05-PLAN.md — Parts: page scaffold, card, rows, FsbSwitch, menus and the confirm
- [x] 13-06-PLAN.md — The connection trace, against the design's dot tables

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 13-07-PLAN.md — The connection card and its six states
- [x] 13-09-PLAN.md — Agent and safety, Session replay and Price as
- [x] 13-10-PLAN.md — Privacy and data, Developer and Legal

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 13-08-PLAN.md — Nearby terminal, Appearance and Language
- [x] 13-11-PLAN.md — Help, Open-source licences and Licence text, and the Font Awesome credit

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 13-12-PLAN.md — The switch: the new home and its host, no Save bar, every old pin moved

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 13-13-PLAN.md — Clean-up: the licences dialog, the old Help screen and pill picker, then the old tab's words in code and in 14 languages

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 13-14-PLAN.md — Emulator check against the owner's pictures, dark then light, with a throwaway local terminal

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 13-15-PLAN.md — Records: DEVICE-GAP, PROVENANCE, ROADMAP and STATE

**Wave 9** *(blocked on Wave 8 completion; and on Phase 12's last plan)*
- [x] 13-16-PLAN.md — Merge Phase 12's branch in, resolve the clashes, run every check, stop before merging back

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10. Phase 9 and Phase 10 were built at the same time in two workspaces, both after Phase 8, and merged by quick task 261212-li5.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Measurement spike | 1/1 | Complete | 2026-12-02 |
| 2. Hub seam | 3/3 | Audit gaps | - |
| 3. Nearby phone | 10/10 | Complete | 2026-12-02 |
| 4. Remote phone | 7/7 | Dropped | 2026-12-15 |
| 5. Vault, triggers, memory | 2/2 | Complete | 2026-12-11 |
| 6. Capabilities, replay, classifier | 2/2 | Complete | 2026-12-11 |
| 7. Distribution record | 2/2 | Complete | 2026-12-11 |
| 8. Wi-Fi pairing | 3/3 | Complete | 2026-12-11 |
| 9. Session playback | 3/3 | Complete | 2026-12-11 |
| 10. One server | 7/7 | In Progress | - |
| 11. Redesign | 12/12 | In Progress | - |
| 12. Onboarding | 10/10 | In Progress | - |
| 13. Settings | 16/16 | In Progress | - |

### Phase 14: Voice autopilot
**Goal**: The owner taps the waveform on FSB's notification, says a task, and FSB does it on the phone and listens on, with no terminal paired
**Depends on**: Phase 13
**Requirements**: none new; the owner's design (`design/voice/`), their answers of 2026-12-24 and FSB PR 228 are the contract (14-CONTEXT.md)
**Success Criteria** (what must be TRUE):
  1. A task spoken after a tap on the waveform runs on an unpaired phone, can be corrected while it runs, and one Stop ends it and the voice
  2. Every call it makes passes the safety supervisor, the app rules, the approval sheet and the password mask, as a terminal's does
  3. It never works beside a terminal agent, on a locked phone, or after Kill
  4. The key leaves the phone to OpenRouter only, and spoken words are in no log and no recording
  5. `run_task`, `stop_task` and `get_task_status` stay refused on a phone
**Plans**: 7 plans

Plans:
- [x] 14-01-PLAN.md — Spike: the microphone from the notification, words, a tool call (real words and the S24 wait for the owner)
- [x] 14-02-PLAN.md — Voice: detector, transcripts, session
- [x] 14-03-PLAN.md — Engine: tool table, prompts, loop
- [x] 14-04-PLAN.md — The bridge's local session and the controller
- [x] 14-05-PLAN.md — OpenRouter in Settings
- [x] 14-06-PLAN.md — Notification and pill
- [x] 14-07-PLAN.md — Docs, phone checks, review

### Phase 15: Voice lock
**Goal**: While voice is on, FSB does what the person who started it says, and passes over other voices near the phone
**Depends on**: Phase 14
**Requirements**: none new; [issue 250](https://github.com/fullselfbrowsing/FSB/issues/250) and the owner's answers of 2026-12-30 are the contract (15-CONTEXT.md)
**Success Criteria** (what must be TRUE):
  1. In Whoever starts, once a first sentence with 0.6 s of voice is over, a sentence of 1 s or more that is clearly somebody else's changes and stops nothing, does not show on the pill, and is not sent, but for a part that passed for the known voice while it was being spoken (about 2 in 100 in the recordings). A task begun on such words is dropped when the sentence ends
  2. The voice that started a talk is kept in memory only and is gone when the talk ends
  3. Anyone's short "stop" still ends a task
  4. A lock that cannot tell says so. In Whoever starts it lets everybody through, and in Only me nobody
  5. With "Everyone", voice works as it did in Phase 14
  6. In Only me nothing but the saved voice is heard from the first word on, and only the fingerprint or the PIN saves, replaces, deletes or loosens it
**Plans**: 3 plans

Plans:
- [x] 15-01-PLAN.md — Whoever starts, up to the owner's phone (the first phone test failed; 15-02 fixes it)
- [x] 15-02-PLAN.md — One command is enough, a still pill, and Only me (the owner tried both on the S24 Ultra, and they work)
- [ ] 15-03 — The model's licence, the documents and the default, after that test
